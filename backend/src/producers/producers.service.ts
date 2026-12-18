import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SessionService } from '../auth/session.service';
import type { SessionUser } from '../auth/session.types';
import {
  DashboardSource,
  type Clearance,
  type ResultEntry,
} from '../dashboard/dashboard';
import {
  ReportBridgeError,
  ReportNotFoundError,
} from '../dashboard/report-bridge';
import { Mailer } from '../mail/mailer';
import { invoiceNumber } from '../orders/orders.service';
import {
  PaymentGateway,
  PaymentUnconfirmedError,
  type BillingDetails,
  type BrowserPayment,
} from '../orders/payment';
import type { Site } from '../site/sites';
import {
  CREDIT_PRODUCTS,
  creditTotals,
  MAX_CREDITS_PER_PANEL,
  quoteCredits,
  type CreditLine,
  type CreditTotals,
} from './credits';
import type { BuyCreditsDto } from './dto/producer.dto';
import {
  ALLOWED_COUNTRIES,
  IpLocator,
  isPrivateAddress,
  type LocatedAddress,
} from './ip-locator';
import {
  ProducerSource,
  type AgencyTalent,
  type Credit,
  type CreditPanel,
  type OrderedTest,
  type ProducerCounts,
  type ProducerProfile,
  type QueuedOrder,
  type ReportDay,
  type TalentCard,
  type TalentMatch,
} from './producer';
import { ProducerReports } from './producer-reports';
import {
  readSearch,
  SEARCH_LIMIT_EXEMPT,
  SEARCH_MIN_LENGTH,
  SearchThrottle,
} from './search';

export interface ProducerDashboardView {
  profile: Pick<
    ProducerProfile,
    | 'title'
    | 'firstName'
    | 'lastName'
    | 'company'
    | 'addressLines'
    | 'phone'
    | 'fax'
    | 'email'
  >;
  /** The sign-in before this one, lab time 'YYYY-MM-DDTHH:mm'. */
  previousSignIn: { at: string; ip: string } | null;
  counts: ProducerCounts;
  /** The company is an agency: its talent lists and report schedule exist. */
  agency: boolean;
  recent: TalentMatch[];
  searchMinLength: number;
}

export interface TalentView {
  talent: Omit<TalentCard, 'visible'>;
  /** Null for a crew member, who has no status. */
  clearance: Clearance | null;
  results: ResultEntry[];
  /** False when no report can be produced: the page hides the buttons. */
  reports: boolean;
}

export interface CreditsView {
  totals: CreditTotals[];
  credits: Credit[];
  /** False when credits cannot be bought here right now. */
  canBuy: boolean;
}

export interface CreditOptionsView {
  products: {
    panel: CreditPanel;
    name: string;
    short: string;
    priceCents: number;
  }[];
  maxPerPanel: number;
  currency: 'USD';
  payment: BrowserPayment;
  /** What the card form starts with. */
  billing: BillingDetails;
  email: string;
}

export interface CreditPurchaseView {
  transactionId: string;
  totalCents: number;
  count: number;
  lines: CreditLine[];
  codes: string[];
}

/** What the search route knows about the request, for the classic logs. */
export interface SearchRequest {
  ip: string;
  userAgent: string;
  referer: string;
}

const CURRENCY = 'USD' as const;
/** Purchases remembered so a repeated submit never charges twice. */
const REMEMBERED_PURCHASES = 2000;

@Injectable()
export class ProducersService {
  private readonly logger = new Logger('Producers');
  private readonly timeZone: string;
  private readonly alertsTo: string;
  private readonly throttle = new SearchThrottle();
  /** Accounts disabled since the start, whatever the data source could record. */
  private readonly locked = new Set<number>();
  private readonly buying = new Set<number>();
  private readonly purchases = new Map<string, CreditPurchaseView>();
  /** Reports being produced, so a second click joins the first. */
  private readonly running = new Map<string, Promise<Buffer>>();

  constructor(
    private readonly source: ProducerSource,
    private readonly dashboard: DashboardSource,
    private readonly reports: ProducerReports,
    private readonly gateway: PaymentGateway,
    private readonly locator: IpLocator,
    private readonly sessions: SessionService,
    private readonly mailer: Mailer,
    config: ConfigService,
  ) {
    this.timeZone =
      config.get<string>('BUSINESS_TIME_ZONE')?.trim() || 'America/New_York';
    this.alertsTo = config.get<string>('PRODUCER_ALERTS_EMAIL')?.trim() ?? '';
  }

  /* ---- The dashboard (classic pdash.asp) ---- */

  async view(user: SessionUser): Promise<ProducerDashboardView> {
    const profile = await this.profile(user);
    const [previousSignIn, counts, recent] = await Promise.all([
      this.source.previousSignIn(profile.userId).catch(() => null),
      this.source.counts(profile),
      this.source.recent(profile.userId),
    ]);
    return {
      profile: {
        title: profile.title,
        firstName: profile.firstName,
        lastName: profile.lastName,
        company: profile.company,
        addressLines: profile.addressLines,
        phone: profile.phone,
        fax: profile.fax,
        email: profile.email,
      },
      previousSignIn,
      counts,
      agency: profile.agencyId !== null,
      recent,
      searchMinLength: SEARCH_MIN_LENGTH,
    };
  }

  /**
   * The talent search (classic jsonpdash.asp), with its protections in the
   * classic order: the search is logged, a new address is located and must
   * be in an allowed country, and the account may not search too often.
   */
  async search(
    site: Site,
    user: SessionUser,
    query: string,
    request: SearchRequest,
  ): Promise<{ matches: TalentMatch[] }> {
    const profile = await this.profile(user);
    if (!readSearch(query)) {
      throw new BadRequestException({
        code: 'SEARCH_INVALID',
        message: `Type at least ${SEARCH_MIN_LENGTH} characters of a name, a date of birth or a TTS ID #.`,
      });
    }
    const now = new Date();
    await this.source
      .logSearch({
        userId: profile.userId,
        query: query.trim(),
        ip: request.ip,
        userAgent: request.userAgent,
        referer: request.referer,
        at: now,
      })
      .catch((error) =>
        this.logger.error(`Search not logged: ${String(error)}`),
      );

    const abroad = await this.locate(profile, request.ip, now);
    if (abroad) {
      await this.lock(site, profile, request.ip, now, {
        subject: `Producer/Agent access from foreign IP address. Access Disabled - ${profile.company} - ${abroad.country}`,
        lines: [
          `IP Address: ${abroad.ip}`,
          `Country: ${abroad.country}`,
          `Region: ${abroad.region}`,
          `City: ${abroad.city}`,
          `Zip Code: ${abroad.postalCode}`,
        ],
      });
    }
    if (
      !SEARCH_LIMIT_EXEMPT.includes(profile.userId) &&
      this.throttle.record(profile.userId, now.getTime())
    ) {
      await this.lock(site, profile, request.ip, now, {
        subject: `Producer/Agent access disabled due too many searches - ${profile.company}`,
        lines: [`IP Address: ${request.ip}`],
      });
    }
    return { matches: await this.source.search(profile, query) };
  }

  /** The address's location when it is new and somewhere producers may not be. */
  private async locate(
    profile: ProducerProfile,
    ip: string,
    now: Date,
  ): Promise<LocatedAddress | null> {
    if (!this.locator.available || isPrivateAddress(ip)) return null;
    try {
      if (await this.source.knownAddress(profile.userId, ip)) return null;
      const located = await this.locator.locate(ip);
      if (!located) return null;
      await this.source
        .rememberAddress(profile.userId, located, now)
        .catch((error) =>
          this.logger.error(`Address not recorded: ${String(error)}`),
        );
      return !profile.anyCountry &&
        !ALLOWED_COUNTRIES.includes(located.countryCode)
        ? located
        : null;
    } catch (error) {
      // As in classic, a lookup that fails never stops the search.
      this.logger.warn(`Address not checked: ${String(error)}`);
      return null;
    }
  }

  /** Disables the account, ends its sessions and tells staff. Always throws. */
  private async lock(
    site: Site,
    profile: ProducerProfile,
    ip: string,
    now: Date,
    alert: { subject: string; lines: string[] },
  ): Promise<never> {
    this.locked.add(profile.userId);
    this.throttle.forget(profile.userId);
    await this.source
      .disable(profile.userId, ip, now)
      .catch((error) =>
        this.logger.error(
          `Producer ${profile.userId} could not be disabled in the data source: ${String(error)}`,
        ),
      );
    await this.sessions
      .endAllFor({ kind: 'producer', accountId: profile.userId })
      .catch((error) =>
        this.logger.error(`Sessions not ended: ${String(error)}`),
      );
    this.logger.warn(`Producer ${profile.userId} disabled: ${alert.subject}`);
    if (this.alertsTo) {
      await this.mailer
        .send({
          site: site.id,
          to: this.alertsTo,
          subject: alert.subject,
          text: [
            alert.subject,
            '',
            `User ID #: ${profile.userId}`,
            `Company: ${profile.company}`,
            ...alert.lines,
          ].join('\n'),
        })
        .catch((error) =>
          this.logger.error(`Alert not sent: ${String(error)}`),
        );
    }
    throw this.disabled(site);
  }

  private disabled(site?: Site): ForbiddenException {
    return new ForbiddenException({
      code: 'ACCOUNT_DISABLED',
      message: `Your access has been disabled. Please contact ${site?.name ?? 'us'}.`,
    });
  }

  /** One talent or crew member, when they let this producer see them. */
  async talent(user: SessionUser, talentId: number): Promise<TalentView> {
    const profile = await this.profile(user);
    const card = await this.visibleTalent(profile, talentId);
    // Every look at a person is on record (classic ttslog type 4).
    await this.source
      .logView(profile.userId, card.id, new Date())
      .catch((error) => this.logger.error(`View not logged: ${String(error)}`));
    const [clearance, results] = card.crew
      ? [null, []]
      : await Promise.all([
          this.dashboard.clearance(card.id),
          this.source.talentResults(profile, card.id),
        ]);
    const { visible, ...talent } = card;
    void visible;
    return {
      talent,
      clearance,
      results,
      reports: this.reports.available && !card.crew,
    };
  }

  /**
   * Someone who does not exist and someone who has not picked this producer
   * get the same answer, so ids cannot be tried out one by one.
   */
  private async visibleTalent(
    profile: ProducerProfile,
    talentId: number,
  ): Promise<TalentCard> {
    const card = await this.source.talent(profile, talentId);
    if (!card || !card.visible) {
      throw new NotFoundException({
        code: 'TALENT_NOT_SHARED',
        message:
          'This talent or crew member was not found, or has not selected you to view their status and results. Please contact them to enable access for you.',
      });
    }
    return card;
  }

  async resultsReport(
    user: SessionUser,
    talentId: number,
    orderId: number,
  ): Promise<Buffer> {
    const profile = await this.profile(user);
    const card = await this.reportable(profile, talentId);
    const order = await this.source.talentResult(profile, card.id, orderId);
    if (!order || order.state !== 'ready') {
      throw new NotFoundException({
        code: 'REPORT_NOT_FOUND',
        message: 'These results are not available.',
      });
    }
    return this.once(`results:${profile.userId}:${card.id}:${orderId}`, () =>
      this.reports.results(profile.userId, card.id, orderId),
    );
  }

  async statusReport(user: SessionUser, talentId: number): Promise<Buffer> {
    const profile = await this.profile(user);
    const card = await this.reportable(profile, talentId);
    return this.once(`status:${profile.userId}:${card.id}`, () =>
      this.reports.statusReport(profile.userId, card.id),
    );
  }

  private async reportable(profile: ProducerProfile, talentId: number) {
    const card = await this.visibleTalent(profile, talentId);
    if (card.crew || !this.reports.available) {
      throw new ServiceUnavailableException({
        code: 'REPORTS_UNAVAILABLE',
        message: 'Reports are not available right now.',
      });
    }
    return card;
  }

  private once(key: string, make: () => Promise<Buffer>): Promise<Buffer> {
    const running = this.running.get(key);
    if (running) return running;
    const report = make()
      .catch((error: unknown) => {
        if (error instanceof ReportNotFoundError) {
          throw new NotFoundException({
            code: 'REPORT_NOT_FOUND',
            message: 'This report is not available.',
          });
        }
        if (!(error instanceof ReportBridgeError)) {
          this.logger.error(`Report failed: ${String(error)}`);
        }
        throw new BadGatewayException({
          code: 'REPORT_FAILED',
          message:
            'The report could not be created. Please try again in a few minutes.',
        });
      })
      .finally(() => this.running.delete(key));
    this.running.set(key, report);
    return report;
  }

  /* ---- Testing credits (classic testingcredits.asp, testingcreditsbuy.asp) ---- */

  async credits(site: Site, user: SessionUser): Promise<CreditsView> {
    const profile = await this.profile(user);
    const credits = await this.source.credits(profile);
    return {
      totals: creditTotals(credits),
      credits,
      canBuy:
        this.source.writable &&
        this.gateway.browser(site.id, CURRENCY).available,
    };
  }

  async creditOptions(
    site: Site,
    user: SessionUser,
  ): Promise<CreditOptionsView> {
    const profile = await this.profile(user);
    return {
      products: CREDIT_PRODUCTS.filter((product) => product.onSale).map(
        ({ panel, name, short, priceCents }) => ({
          panel,
          name,
          short,
          priceCents,
        }),
      ),
      maxPerPanel: MAX_CREDITS_PER_PANEL,
      currency: CURRENCY,
      payment: this.source.writable
        ? this.gateway.browser(site.id, CURRENCY)
        : { provider: this.gateway.provider, available: false },
      billing: {
        firstName: profile.firstName,
        lastName: profile.lastName,
        address: profile.billing.address,
        city: profile.billing.city,
        state: profile.billing.state,
        country: 'US',
      },
      email: profile.email,
    };
  }

  /**
   * Buys credits. The money goes through the same payment gateway, and so
   * the same Authorize.net account, as a talent's order (orders/payment.ts).
   */
  async buyCredits(
    site: Site,
    user: SessionUser,
    dto: BuyCreditsDto,
    ip?: string,
  ): Promise<CreditPurchaseView> {
    const profile = await this.profile(user);
    // A repeated submit (double click, retry after a timeout) gets the
    // purchase it already made instead of a second charge.
    const key = `${profile.userId}:${dto.idempotencyKey}`;
    const repeat = this.purchases.get(key);
    if (repeat) return repeat;
    if (this.buying.has(profile.userId)) {
      throw new ConflictException({
        code: 'PURCHASE_IN_PROGRESS',
        message: 'Your purchase is already being processed.',
      });
    }
    this.buying.add(profile.userId);
    try {
      const purchase = await this.buyLocked(site, profile, dto, ip);
      this.purchases.set(key, purchase);
      if (this.purchases.size > REMEMBERED_PURCHASES) {
        const [oldest] = this.purchases.keys();
        this.purchases.delete(oldest);
      }
      return purchase;
    } finally {
      this.buying.delete(profile.userId);
    }
  }

  private async buyLocked(
    site: Site,
    profile: ProducerProfile,
    dto: BuyCreditsDto,
    ip?: string,
  ): Promise<CreditPurchaseView> {
    // Priced here. Nothing the browser says about money is used except the
    // total it showed, to catch a price that changed in between.
    const quote = quoteCredits(dto.quantities);
    if (!quote.ok) {
      throw new BadRequestException({
        code: 'CREDITS_INVALID',
        message: quote.message,
      });
    }
    if (quote.totalCents !== dto.expectedTotalCents) {
      throw new ConflictException({
        code: 'PRICE_CHANGED',
        message:
          'The total changed while you were ordering. Please review it and try again.',
        totalCents: quote.totalCents,
      });
    }
    // Checked before any money moves: a paid purchase must be recordable.
    if (
      !this.source.writable ||
      !this.gateway.browser(site.id, CURRENCY).available
    ) {
      throw new ServiceUnavailableException({
        code: 'PAYMENT_UNAVAILABLE',
        message:
          'Testing credits cannot be bought online right now. You have not been charged.',
      });
    }
    const method = dto.paymentMethod ?? 'card';
    // A typed card is checked against its billing address by the bank. A
    // wallet has already identified its owner.
    if (
      method === 'card' &&
      this.gateway.provider !== 'fake' &&
      !(
        dto.billing?.firstName.trim() &&
        dto.billing.lastName.trim() &&
        dto.billing.address?.trim() &&
        dto.billing.zip?.trim()
      )
    ) {
      throw new BadRequestException({
        code: 'BILLING_REQUIRED',
        message:
          'Enter the name on the card, its billing address and ZIP code.',
      });
    }
    const billing: BillingDetails = {
      ...dto.billing,
      firstName: dto.billing?.firstName.trim() || profile.firstName,
      lastName: dto.billing?.lastName.trim() || profile.lastName,
    };
    const now = new Date();
    // The classic page numbers every credit purchase 1 + time + user id
    // (testingcreditsbuy.asp 57), whatever the way of paying.
    const reference = `1${invoiceNumber('card', profile.userId, now, this.timeZone).slice(1)}`;

    let transactionId: string | null = null;
    try {
      const result = await this.gateway.charge({
        site: site.id,
        amountCents: quote.totalCents,
        currency: CURRENCY,
        method,
        token: dto.paymentToken,
        reference,
        // The wording staff already know from the classic site.
        description: `Testing Credits (P/A ID # ${profile.userId})`,
        customer: { id: profile.userId, email: profile.email },
        billing,
        ip,
      });
      if (result.status === 'declined') {
        throw new HttpException(
          {
            code: 'PAYMENT_DECLINED',
            message: `${result.message} You have not been charged. Check your details or use another card.`,
          },
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
      transactionId = result.transactionId;
      if (result.status === 'held') {
        // Codes are as good as money, so none are handed out for a payment
        // the processor has not accepted yet. Classic does the same.
        throw new HttpException(
          {
            code: 'PAYMENT_HELD',
            message:
              'Your payment was held for review by the card processor, so no credits were added and the payment was cancelled. Please use another card or contact us.',
          },
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
      const codes = await this.source.addCredits({
        userId: profile.userId,
        quantities: quote.lines.map(({ panel, quantity }) => ({
          panel,
          quantity,
        })),
        amountCents: quote.totalCents,
        transactionId: result.transactionId,
        cardBrand: result.cardBrand,
        cardLast4: result.cardLast4,
        payerFirstName: billing.firstName,
        payerLastName: billing.lastName,
        at: now,
      });
      this.logger.log(
        `Producer ${profile.userId} bought ${quote.count} credit(s), transaction ${result.transactionId}`,
      );
      return {
        transactionId: result.transactionId,
        totalCents: quote.totalCents,
        count: quote.count,
        lines: quote.lines,
        codes,
      };
    } catch (error) {
      const taken = transactionId;
      let reversed = true;
      if (taken) {
        // The classic page has no void: a failure after the charge leaves the
        // producer paid with no credits.
        await this.gateway.void(site.id, taken).catch((voidError) => {
          reversed = false;
          this.logger.error(
            `Charge ${taken} of producer ${profile.userId} could not be voided after a failed credit purchase: ${String(voidError)}`,
          );
        });
      }
      const unsure = `We could not confirm what happened to your payment, and no credits were added. Please do not pay again yet: check your card for a charge, or contact ${site.name}.`;
      if (error instanceof HttpException) {
        if (reversed) throw error;
        throw new HttpException(
          { code: 'PAYMENT_UNCONFIRMED', message: unsure },
          HttpStatus.BAD_GATEWAY,
        );
      }
      if (error instanceof PaymentUnconfirmedError || !reversed) {
        // Nobody knows whether the card was charged, so nothing is promised.
        throw new HttpException(
          { code: 'PAYMENT_UNCONFIRMED', message: unsure },
          HttpStatus.BAD_GATEWAY,
        );
      }
      this.logger.error(
        `Credit purchase failed for producer ${profile.userId}: ${String(error)}`,
      );
      throw new HttpException(
        {
          code: 'PURCHASE_FAILED',
          message: taken
            ? 'Your credits could not be created, and your payment has been reversed. Please try again.'
            : 'Your purchase could not be completed. You have not been charged. Please try again.',
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /** Apple's merchant session, which the Apple Pay sheet needs before it opens. */
  async applePaySession(
    site: Site,
    user: SessionUser,
    validationUrl: string,
  ): Promise<unknown> {
    const profile = await this.profile(user);
    try {
      return await this.gateway.applePaySession(site.id, validationUrl);
    } catch (error) {
      this.logger.error(
        `Apple Pay could not start for producer ${profile.userId}: ${String(error)}`,
      );
      throw new ServiceUnavailableException({
        code: 'APPLE_PAY_UNAVAILABLE',
        message:
          'Apple Pay could not be started. You have not been charged. Please pay another way.',
      });
    }
  }

  /* ---- Tests ordered (classic testingpurchases.asp) ---- */

  async testsOrdered(user: SessionUser): Promise<{ orders: OrderedTest[] }> {
    const profile = await this.profile(user);
    return { orders: await this.source.testsOrdered(profile.userId) };
  }

  /* ---- The agency's talents (classic agentlist.asp, agentqlist.asp, pdays.asp) ---- */

  async agency(user: SessionUser): Promise<{
    talents: AgencyTalent[];
    reports: boolean;
    canRemove: boolean;
  }> {
    const { agencyId } = await this.agencyOf(user);
    return {
      talents: await this.source.agencyTalents(agencyId),
      reports: this.reports.available,
      canRemove: this.source.writable,
    };
  }

  async agencyQueue(user: SessionUser): Promise<{ orders: QueuedOrder[] }> {
    const { agencyId } = await this.agencyOf(user);
    return { orders: await this.source.agencyQueue(agencyId) };
  }

  /** Takes the agency off a talent's profile (classic agentlist_remove.asp). */
  async removeFromAgency(
    user: SessionUser,
    talentId: number,
  ): Promise<{ removed: true }> {
    const { agencyId } = await this.agencyOf(user);
    this.requireWritable();
    if (!(await this.source.removeFromAgency(agencyId, talentId))) {
      throw new NotFoundException({
        code: 'TALENT_NOT_IN_AGENCY',
        message: 'This talent is not on your list.',
      });
    }
    return { removed: true };
  }

  async reportSchedule(
    user: SessionUser,
  ): Promise<{ days: ReportDay[]; canChange: boolean }> {
    const { agencyId } = await this.agencyOf(user);
    return {
      days: await this.source.reportDays(agencyId),
      canChange: this.source.writable,
    };
  }

  async setReportSchedule(
    user: SessionUser,
    days: ReportDay[],
  ): Promise<{ days: ReportDay[]; canChange: boolean }> {
    const { agencyId } = await this.agencyOf(user);
    this.requireWritable();
    await this.source.setReportDays(agencyId, days);
    return { days: await this.source.reportDays(agencyId), canChange: true };
  }

  private requireWritable(): void {
    if (!this.source.writable) {
      throw new ServiceUnavailableException({
        code: 'DASHBOARD_READ_ONLY',
        message: 'Changes cannot be saved right now. Please try again later.',
      });
    }
  }

  private async agencyOf(
    user: SessionUser,
  ): Promise<ProducerProfile & { agencyId: number }> {
    const profile = await this.profile(user);
    if (profile.agencyId === null) {
      throw new NotFoundException({
        code: 'NOT_AN_AGENCY',
        message: 'This page is for talent agencies.',
      });
    }
    return { ...profile, agencyId: profile.agencyId };
  }

  /** The signed-in producer's own record. The id never comes from the request. */
  private async profile(user: SessionUser): Promise<ProducerProfile> {
    if (user.kind !== 'producer') {
      throw new ForbiddenException({
        code: 'NOT_FOR_ACCOUNT_TYPE',
        message: 'This dashboard is for producers and agents.',
      });
    }
    if (this.locked.has(user.accountId)) throw this.disabled();
    if (!this.source.available) {
      throw new ServiceUnavailableException({
        code: 'DASHBOARD_UNAVAILABLE',
        message: 'Your dashboard is not available right now.',
      });
    }
    const profile = await this.source.profile(user.accountId);
    if (!profile) {
      throw new NotFoundException({
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Account not found',
      });
    }
    return profile;
  }
}
