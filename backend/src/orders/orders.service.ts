import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BookingNotices } from '../adf/booking-notices';
import { ConfigService } from '@nestjs/config';
import { AttemptLimiter } from '../auth/attempt-limiter';
import type { SessionUser } from '../auth/session.types';
import { addDays, isIsoDate, todayIn, type IsoDate } from '../common/dates';
import { availability, type DayAvailability } from '../facilities/availability';
import {
  FacilityDirectory,
  HolidayCalendar,
  type Facility,
} from '../facilities/facility';
import { Mailer } from '../mail/mailer';
import type { Site } from '../site/sites';
import {
  CatalogueSource,
  type Currency,
  type RegionCatalogue,
} from './catalogue';
import type { PlaceOrderDto, SelectionDto } from './dto/order.dto';
import { OrderStore, type Order } from './order';
import {
  PaymentGateway,
  PaymentUnconfirmedError,
  type BillingDetails,
  type ChargeResult,
  type PaymentMethod,
} from './payment';
import { price, type Problem, type Quote } from './pricing';
import {
  CouponBook,
  DiscountRules,
  Memberships,
  OrderProfiles,
  ProducerCodes,
  type Coupon,
  type MembershipStatus,
  type OrderProfile,
  type ProducerCode,
} from './sources';

/** True when the order data sources are real or seeded; false for ORDER_DATA_DRIVER=none. */
export const ORDERING_AVAILABLE = 'ORDERING_AVAILABLE';

/** Visits can be booked this many days ahead. The classic calendar has no limit. */
export const BOOKING_DAYS_AHEAD = 180;

const MINUTE = 60_000;
/** Wrong coupon and producer codes per account. Slows guessing a 16-digit code. */
const WRONG_CODES = { limit: 10, windowMs: 15 * MINUTE };

const INVALID_COUPON = 'Invalid or expired Coupon Code';
const INVALID_PRODUCER_CODE =
  'Invalid code, expired code or cannot be used on website, call us for setup';

export const formatMoney = (cents: number, currency: Currency) =>
  `${currency === 'EUR' ? '€' : '$'}${(Math.abs(cents) / 100).toFixed(2)}`;

/** An order as the customer may see it. */
export type OrderView = Omit<
  Order,
  'idempotencyKey' | 'producerCode' | 'payment' | 'accountId'
> & {
  reference: string;
  producerCodeLast4?: string;
  card?: { brand?: string; last4?: string; method?: PaymentMethod };
};

const toView = (order: Order): OrderView => {
  const { idempotencyKey, producerCode, payment, accountId, ...rest } = order;
  void idempotencyKey;
  void accountId;
  return {
    ...rest,
    reference: `CT-${order.id}`,
    ...(producerCode ? { producerCodeLast4: producerCode.slice(-4) } : {}),
    ...(payment
      ? {
          card: {
            brand: payment.cardBrand,
            last4: payment.cardLast4,
            method: payment.method,
          },
        }
      : {}),
  };
};

interface Priced {
  quote: Quote;
  facility: Facility | null;
  profile: OrderProfile;
  coupon: Coupon | null;
  producerCode: ProducerCode | null;
  /** Set when this site records referrals and the customer has an ambassador. */
  referralCode: string | null;
}

/**
 * The invoice number sent to the payment provider, numbered as the classic
 * pages do so finance reads both the same way: 0 for a card or 1 for a
 * wallet, the time as yyMMddHHmmss, then the account number.
 */
export function invoiceNumber(
  method: PaymentMethod,
  accountId: number,
  now: Date,
  timeZone: string,
): string {
  const part = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: '2-digit',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((each) => [each.type, each.value]),
  );
  const stamp = `${part.year}${part.month}${part.day}${part.hour}${part.minute}${part.second}`;
  return `${method === 'card' ? '0' : '1'}${stamp}${accountId}`.slice(0, 20);
}

const emptyQuote = (problems: Problem[]): Quote => ({
  currency: 'USD',
  itemIds: [],
  shippingMethod: null,
  shippingOptions: [],
  lines: [],
  listCents: 0,
  discountCents: 0,
  totalCents: 0,
  settlement: 'none',
  applied: {},
  notices: [],
  problems,
  drawFeeCents: 0,
});

export interface OrderBlocker {
  code: string;
  message: string;
}

/**
 * What has to be on file before a test can be ordered. The dashboard and
 * the rest of the account stay open without them; only ordering waits.
 */
export function orderBlockers(profile: OrderProfile): OrderBlocker[] {
  const blockers: OrderBlocker[] = [];
  if (!profile.activated) {
    blockers.push({
      code: 'ACCOUNT_NOT_ACTIVATED',
      message:
        'Your account has not been activated yet. Activate it with the code we send to your email address or mobile phone before you order.',
    });
  }
  if (!profile.mhqValid) {
    blockers.push({
      code: 'MHQ_REQUIRED',
      message:
        'Your Medical History Questionnaire is missing or has expired. It has to be completed before you can order.',
    });
  }
  if (!profile.governmentIdValid) {
    blockers.push({
      code: 'GOVERNMENT_ID_REQUIRED',
      message:
        'A valid, unexpired government issued photo ID has to be on file before you can order.',
    });
  }
  return blockers;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);
  /** Accounts with an order being placed right now. One at a time each. */
  private readonly placing = new Set<string>();
  private readonly timeZone: string;

  constructor(
    @Inject(ORDERING_AVAILABLE) private readonly available: boolean,
    private readonly facilities: FacilityDirectory,
    private readonly holidays: HolidayCalendar,
    private readonly catalogues: CatalogueSource,
    private readonly profiles: OrderProfiles,
    private readonly coupons: CouponBook,
    private readonly producerCodes: ProducerCodes,
    private readonly memberships: Memberships,
    private readonly discounts: DiscountRules,
    private readonly orders: OrderStore,
    private readonly gateway: PaymentGateway,
    private readonly limiter: AttemptLimiter,
    private readonly mailer: Mailer,
    config: ConfigService,
    @Optional() private readonly bookingNotices?: BookingNotices,
  ) {
    this.timeZone =
      config.get<string>('BUSINESS_TIME_ZONE')?.trim() || 'America/New_York';
  }

  /** Today where the lab is. The classic sites use the server's date, in Florida. */
  today(): IsoDate {
    return todayIn(this.timeZone);
  }

  /** Everything the order page needs before the customer chooses anything. */
  async options(site: Site, user: SessionUser) {
    this.requireTalent(user);
    if (!this.available) return { available: false as const };

    const profile = await this.profiles.get(site.id, user.accountId);
    const blockers = profile
      ? orderBlockers(profile)
      : [
          {
            code: 'PROFILE_UNAVAILABLE',
            message: `We could not load your account. Please contact ${site.name}.`,
          },
        ];
    if (!profile || blockers.length > 0) {
      // blocker is the first of them, for callers that show one message.
      return { available: true as const, blocker: blockers[0], blockers };
    }

    const facilities = await this.facilities.list(site.id);
    const regions = [...new Set(facilities.map((facility) => facility.region))];
    const catalogues = regions.flatMap((region) => {
      const catalogue = this.catalogues.get(site.id, region);
      if (!catalogue) return [];
      return [
        {
          region,
          currency: catalogue.currency,
          producerCodes: catalogue.producerCodes,
          referralCodes: catalogue.referralCodes,
          membership: catalogue.membership,
          // Ways to pay online at facilities in this region.
          payment: this.gateway.browser(site.id, catalogue.currency),
          bundles: catalogue.bundles,
          // Priced for this customer: a previous result can change a panel.
          items: catalogue.items.map((item) => {
            const applies = (item.adjustments ?? []).filter(
              (adjustment) =>
                (adjustment.when === 'hcv-reactive' && profile.hcvReactive) ||
                (adjustment.when === 'hbsag-reactive' && profile.hbsagReactive),
            );
            return {
              id: item.id,
              name: applies.find((each) => each.rename)?.rename ?? item.name,
              description: item.description,
              kind: item.kind,
              priceCents: item.priceCents,
              extraCents: applies.reduce((a, each) => a + each.extraCents, 0),
              notes: applies.map((each) => each.note),
              requiresSwabs: !!item.requiresSwabs,
              conflicts: item.conflicts ?? [],
            };
          }),
        },
      ];
    });

    const today = this.today();
    return {
      available: true as const,
      today,
      lastDate: addDays(today, BOOKING_DAYS_AHEAD),
      facilities: facilities.filter((facility) =>
        catalogues.some((catalogue) => catalogue.region === facility.region),
      ),
      catalogues,
      agents: await this.profiles.agents(site.id),
      referralCode: catalogues.some((catalogue) => catalogue.referralCodes)
        ? profile.referralCode
        : null,
      preferences: {
        reminderDays: profile.reminderDays,
        agentId: profile.agentId,
        lastFacilityId: profile.lastFacilityId,
      },
      membership: await this.membershipSummary(user.accountId),
    };
  }

  /** Open and closed days at a facility, for the calendar. */
  async availability(
    site: Site,
    user: SessionUser,
    facilityId: number,
    from: IsoDate,
    days: number,
    nextBusinessDayShippingOnly: boolean,
  ): Promise<DayAvailability[]> {
    this.requireTalent(user);
    this.requireAvailable();
    const facility = await this.facilities.get(site.id, facilityId);
    if (!facility || !isIsoDate(from)) {
      throw new NotFoundException({
        code: 'FACILITY_NOT_FOUND',
        message: 'Facility not found',
      });
    }
    return this.days(facility, from, days, nextBusinessDayShippingOnly);
  }

  /** Prices what the customer has chosen so far. Never charges or saves anything. */
  async quote(
    site: Site,
    user: SessionUser,
    selection: SelectionDto,
  ): Promise<Quote> {
    return (await this.priced(site, user, selection)).quote;
  }

  async place(
    site: Site,
    user: SessionUser,
    dto: PlaceOrderDto,
    ip?: string,
  ): Promise<OrderView> {
    this.requireTalent(user);
    this.requireAvailable();
    // A repeated submit (double click, retry after a timeout) gets the order
    // it already made instead of a second charge.
    const repeat = await this.orders.findByKey(
      site.id,
      user.accountId,
      dto.idempotencyKey,
    );
    if (repeat) return toView(repeat);

    const lock = `${site.id}:${user.accountId}`;
    if (this.placing.has(lock)) {
      throw new ConflictException({
        code: 'ORDER_IN_PROGRESS',
        message: 'Your order is already being placed.',
      });
    }
    this.placing.add(lock);
    try {
      return toView(await this.placeLocked(site, user, dto, ip));
    } finally {
      this.placing.delete(lock);
    }
  }

  /** Apple's merchant session, which the Apple Pay sheet needs before it opens. */
  async applePaySession(
    site: Site,
    user: SessionUser,
    validationUrl: string,
  ): Promise<unknown> {
    this.requireTalent(user);
    this.requireAvailable();
    try {
      return await this.gateway.applePaySession(site.id, validationUrl);
    } catch (error) {
      this.logger.error(
        `Apple Pay could not start for account ${user.accountId}: ${String(error)}`,
      );
      throw new ServiceUnavailableException({
        code: 'APPLE_PAY_UNAVAILABLE',
        message:
          'Apple Pay could not be started. You have not been charged. Please pay another way.',
      });
    }
  }

  async get(site: Site, user: SessionUser, id: number): Promise<OrderView> {
    this.requireTalent(user);
    const order = await this.orders.get(site.id, user.accountId, id);
    if (!order) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order not found',
      });
    }
    return toView(order);
  }

  async list(site: Site, user: SessionUser): Promise<OrderView[]> {
    this.requireTalent(user);
    return (await this.orders.list(site.id, user.accountId)).map(toView);
  }

  private async placeLocked(
    site: Site,
    user: SessionUser,
    dto: PlaceOrderDto,
    ip?: string,
  ): Promise<Order> {
    // Priced again from scratch. Nothing the browser says about money is used
    // except the total it showed, to catch a price that changed in between.
    const { quote, facility, coupon, producerCode, referralCode } =
      await this.priced(site, user, dto);
    if (!facility || !dto.visitDate || quote.problems.length > 0) {
      throw new HttpException(
        {
          code: 'ORDER_NOT_READY',
          message:
            quote.problems[0]?.message ?? 'This order cannot be placed yet.',
          quote,
        },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    if (quote.totalCents !== dto.expectedTotalCents) {
      throw new ConflictException({
        code: 'PRICE_CHANGED',
        message:
          'The total changed while you were ordering. Please review it and place the order again.',
        quote,
      });
    }
    if (dto.agentId != null) {
      const agents = await this.profiles.agents(site.id);
      if (!agents.some((agent) => agent.id === dto.agentId)) {
        throw new BadRequestException({
          code: 'UNKNOWN_AGENT',
          message: 'Choose an agent from the list.',
        });
      }
    }
    const method = dto.paymentMethod ?? 'card';
    if (quote.totalCents > 0) {
      if (!this.gateway.browser(site.id, quote.currency).available) {
        throw new ServiceUnavailableException({
          code: 'PAYMENT_UNAVAILABLE',
          message:
            'Online payment is not available right now. You have not been charged.',
        });
      }
      if (!dto.paymentToken) {
        throw new BadRequestException({
          code: 'PAYMENT_REQUIRED',
          message: 'Enter your payment details.',
        });
      }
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
    }
    const billing: BillingDetails = {
      ...dto.billing,
      firstName: dto.billing?.firstName.trim() || user.firstName,
      lastName: dto.billing?.lastName.trim() || user.lastName,
    };

    // From here on things are taken (a code, money) and must be given back
    // if a later step fails.
    const code = quote.applied.producerCode ? producerCode : null;
    if (code && !(await this.producerCodes.claim(code.code))) {
      throw new ConflictException({
        code: 'CODE_USED',
        message: 'Code already used',
      });
    }
    const reference = invoiceNumber(
      method,
      user.accountId,
      new Date(),
      this.timeZone,
    );
    let charge: Exclude<ChargeResult, { status: 'declined' }> | null = null;
    try {
      if (quote.totalCents > 0) {
        const result = await this.gateway.charge({
          amountCents: quote.totalCents,
          currency: quote.currency,
          site: site.id,
          method,
          token: dto.paymentToken as string,
          reference,
          // The wording staff already know from the classic sites.
          description: `Blood Drawing and Processing Fee (${site.id === 'ikms' ? 'Customer' : 'Talent'} ID # ${user.accountId})`,
          customer: { id: user.accountId, email: user.email },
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
        charge = result;
      }

      const now = new Date().toISOString();
      const order = await this.orders.create({
        site: site.id,
        accountId: user.accountId,
        placedAt: now,
        status: charge?.status === 'held' ? 'held' : 'confirmed',
        facility: {
          id: facility.id,
          name: facility.name,
          addressLines: facility.addressLines,
          city: facility.city,
          state: facility.state,
          postalCode: facility.postalCode,
          country: facility.country,
          phone: facility.phone,
          hours: facility.hours,
          drawFeeCents: facility.drawFeeCents,
          appointment: facility.appointment,
        },
        visitDate: dto.visitDate,
        itemIds: quote.itemIds,
        shippingMethod: quote.shippingMethod,
        currency: quote.currency,
        lines: quote.lines,
        listCents: quote.listCents,
        totalCents: quote.totalCents,
        settlement: quote.settlement,
        ...(charge
          ? {
              payment: {
                transactionId: charge.transactionId,
                method,
                cardBrand: charge.cardBrand,
                cardLast4: charge.cardLast4,
                reference,
                payerFirstName: billing.firstName,
                payerLastName: billing.lastName,
              },
            }
          : {}),
        ...(quote.applied.coupon && coupon ? { couponCode: coupon.code } : {}),
        ...(code
          ? { producerCode: code.code, producerCodeValueCents: code.valueCents }
          : {}),
        ...(referralCode ? { referralCode } : {}),
        ...(quote.applied.membership
          ? { membershipPeriodId: quote.applied.membership.periodId }
          : {}),
        ...(quote.applied.automatic
          ? { automaticDiscountId: quote.applied.automatic.id }
          : {}),
        consentAt: now,
        reminderDays: dto.reminderDays,
        agentId: dto.agentId ?? null,
        idempotencyKey: dto.idempotencyKey,
      });
      await this.afterPlaced(site, user, order);
      return order;
    } catch (error) {
      if (code) await this.producerCodes.release(code.code);
      const taken = charge;
      if (taken) {
        // The classic flow has no void: a failure after the charge leaves the
        // customer paid with no order.
        await this.gateway
          .void(site.id, taken.transactionId)
          .catch((voidError) => {
            this.logger.error(
              `Charge ${taken.transactionId} for account ${user.accountId} could not be voided after a failed order: ${String(voidError)}`,
            );
          });
      }
      if (error instanceof HttpException) throw error;
      if (error instanceof PaymentUnconfirmedError) {
        // Nobody knows whether the card was charged, so nothing is promised.
        throw new HttpException(
          {
            code: 'PAYMENT_UNCONFIRMED',
            message: `We could not confirm your payment, and your order was not placed. Please do not pay again yet: check your card for a charge, or contact ${site.name}.`,
          },
          HttpStatus.BAD_GATEWAY,
        );
      }
      this.logger.error(
        `Order failed for account ${user.accountId}: ${String(error)}`,
      );
      throw new HttpException(
        {
          code: 'ORDER_FAILED',
          message: taken
            ? 'Your order could not be saved, and your payment has been reversed. Please try again.'
            : 'Your order could not be saved. You have not been charged. Please try again.',
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Bookkeeping once the order exists. A failure here must not undo a paid
   * order, so each step is logged and the customer still gets their order.
   */
  private async afterPlaced(
    site: Site,
    user: SessionUser,
    order: Order,
  ): Promise<void> {
    const steps: [string, () => Promise<void>][] = [
      [
        'producer code',
        async () => {
          if (order.producerCode) {
            await this.producerCodes.burn(order.producerCode, order.id);
          }
        },
      ],
      [
        'coupon',
        async () => {
          // A held payment may still be refused, so, like the classic flow,
          // the coupon is only counted once the order is confirmed.
          if (order.couponCode && order.status === 'confirmed') {
            await this.coupons.redeem(
              order.couponCode,
              order.accountId,
              order.id,
            );
          }
        },
      ],
      [
        'membership',
        async () => {
          if (order.membershipPeriodId !== undefined) {
            await this.memberships.recordOrder(
              order.membershipPeriodId,
              order.id,
            );
          }
        },
      ],
      [
        'preferences',
        () =>
          this.profiles.savePreferences(site.id, order.accountId, {
            reminderDays: order.reminderDays,
            agentId: order.agentId,
            lastFacilityId: order.facility.id,
          }),
      ],
      [
        'confirmation email',
        () =>
          this.mailer.send({
            site: site.id,
            to: user.email,
            subject:
              order.status === 'held'
                ? `Payment Held for Review - CT-${order.id}`
                : `Purchase Order Confirmation # CT-${order.id}`,
            text: confirmationText(site, order),
          }),
      ],
      [
        'facility notification',
        async () => {
          await this.bookingNotices?.send(order);
        },
      ],
    ];
    for (const [name, step] of steps) {
      await step().catch((error) => {
        this.logger.error(
          `Order CT-${order.id}: ${name} step failed: ${String(error)}`,
        );
      });
    }
  }

  private async priced(
    site: Site,
    user: SessionUser,
    selection: SelectionDto,
  ): Promise<Priced> {
    this.requireTalent(user);
    this.requireAvailable();
    const profile = await this.profiles.get(site.id, user.accountId);
    const [blocker] = profile ? orderBlockers(profile) : [];
    if (!profile || blocker) {
      throw new ForbiddenException({
        code: blocker?.code ?? 'PROFILE_UNAVAILABLE',
        message: 'You cannot order right now.',
      });
    }

    const facility =
      selection.facilityId === undefined
        ? null
        : await this.facilities.get(site.id, selection.facilityId);
    const catalogue = facility && this.catalogues.get(site.id, facility.region);
    if (!facility || !catalogue) {
      const quote = emptyQuote([
        {
          field: 'facility',
          code: facility ? 'FACILITY_NOT_OFFERED' : 'NO_FACILITY',
          message: facility
            ? 'Ordering is not available at this facility.'
            : 'Choose a drawing facility.',
        },
      ]);
      return {
        quote,
        profile,
        facility: null,
        coupon: null,
        producerCode: null,
        referralCode: null,
      };
    }

    const problems: Problem[] = [];
    const today = this.today();
    const producerCode = selection.producerCode
      ? await this.findProducerCode(
          site,
          user,
          selection.producerCode,
          problems,
        )
      : null;
    const coupon = selection.couponCode
      ? await this.findCoupon(
          site,
          user,
          selection.couponCode,
          { catalogue, profile, today },
          problems,
        )
      : null;

    let day: DayAvailability | null = null;
    if (selection.visitDate) {
      day = isIsoDate(selection.visitDate)
        ? (await this.days(facility, selection.visitDate, 1, !!producerCode))[0]
        : {
            date: selection.visitDate,
            open: false,
            reason: 'That is not a valid date',
            shipping: [],
          };
    }

    let membership: MembershipStatus | null = null;
    const notices: string[] = [];
    if (catalogue.membership) {
      try {
        membership = await this.memberships.status(user.accountId);
      } catch (error) {
        this.logger.warn(`Membership status unavailable: ${String(error)}`);
        notices.push(
          'We could not check for a membership right now. If you are a member, please try again in a few minutes before paying.',
        );
      }
    }

    const quote = price({
      siteName: site.name,
      catalogue,
      facility,
      day,
      profile,
      itemIds: selection.items ?? [],
      shippingMethod: selection.shippingMethod,
      ...(coupon ? { coupon } : {}),
      ...(producerCode ? { producerCode } : {}),
      membership,
      discounts: await this.discounts.active(site.id, facility.region, today),
    });
    quote.problems.unshift(...problems);
    quote.notices.unshift(...notices);
    return {
      quote,
      facility,
      profile,
      coupon,
      producerCode,
      referralCode: catalogue.referralCodes ? profile.referralCode : null,
    };
  }

  private async days(
    facility: Facility,
    from: IsoDate,
    days: number,
    nextBusinessDayShippingOnly: boolean,
  ): Promise<DayAvailability[]> {
    const to = addDays(from, days - 1);
    const today = this.today();
    const ships = !facility.owned && !!facility.shipping;
    return availability({
      facility,
      today,
      from,
      days,
      lastDate: addDays(today, BOOKING_DAYS_AHEAD),
      holidays: await this.holidays.between(facility.country, from, to),
      // The lab and its courier follow the US holidays everyone observes.
      labHolidays: ships
        ? (await this.holidays.between('US', from, addDays(to, 3))).filter(
            (holiday) => holiday.ownedFacilitiesClose,
          )
        : [],
      nextBusinessDayShippingOnly,
    });
  }

  private async findProducerCode(
    site: Site,
    user: SessionUser,
    entered: string,
    problems: Problem[],
  ): Promise<ProducerCode | null> {
    const fail = (code: string, message: string) => {
      problems.push({ field: 'producerCode', code, message });
      return null;
    };
    const limited = this.tooManyWrongCodes(site, user);
    if (limited) return fail('TOO_MANY_ATTEMPTS', limited);

    const digits = entered.replace(/[\s-]/g, '');
    if (!/^\d{16}$/.test(digits)) return fail('CODE_INVALID', 'Invalid code');
    const found = await this.producerCodes.find(digits);
    if (!found || !found.redeemable) {
      this.wrongCode(site, user);
      return fail('CODE_INVALID', INVALID_PRODUCER_CODE);
    }
    if (found.used) return fail('CODE_USED', 'Code already used');
    return found;
  }

  private async findCoupon(
    site: Site,
    user: SessionUser,
    entered: string,
    context: {
      catalogue: RegionCatalogue;
      profile: OrderProfile;
      today: IsoDate;
    },
    problems: Problem[],
  ): Promise<Coupon | null> {
    const fail = (code: string, message: string) => {
      problems.push({ field: 'coupon', code, message });
      return null;
    };
    const limited = this.tooManyWrongCodes(site, user);
    if (limited) return fail('TOO_MANY_ATTEMPTS', limited);

    const { catalogue, profile, today } = context;
    const coupon = await this.coupons.find(entered.trim());
    // Everything that would tell a guesser a code exists gets the same answer.
    if (
      !coupon ||
      !coupon.onlineUse ||
      (coupon.percent ?? 0) > 100 ||
      (coupon.percent === undefined && coupon.fixedCents === undefined) ||
      (coupon.expiresOn && today > coupon.expiresOn) ||
      (coupon.startsOn && today < coupon.startsOn) ||
      coupon.region !== catalogue.region ||
      (coupon.site !== null && coupon.site !== site.id) ||
      (coupon.accountId !== null && coupon.accountId !== user.accountId)
    ) {
      this.wrongCode(site, user);
      return fail('COUPON_INVALID', INVALID_COUPON);
    }
    if (
      coupon.maxRedemptions !== null &&
      coupon.redemptions >= coupon.maxRedemptions
    ) {
      return fail('COUPON_USED_UP', 'This coupon is no longer available.');
    }
    if (
      (coupon.usage === 'once' && coupon.redemptions > 0) ||
      (coupon.usage === 'once-per-person' &&
        (await this.coupons.usedBy(coupon.code, user.accountId)))
    ) {
      return fail('COUPON_ALREADY_USED', 'Coupon Code already used');
    }
    if (coupon.newCustomersOnly && profile.hasOrderedBefore) {
      return fail(
        'COUPON_NEW_CUSTOMERS',
        'This coupon is for a first order only.',
      );
    }
    if (catalogue.couponsRequireClearId && !profile.clearId) {
      return fail(
        'COUPON_NEEDS_CLEAR_ID',
        `Coupons need an active ${site.id.toUpperCase()} Clear ID.`,
      );
    }
    return coupon;
  }

  private wrongCodeKey(site: Site, user: SessionUser): string {
    return `codes:${site.id}:${user.accountId}`;
  }

  private tooManyWrongCodes(site: Site, user: SessionUser): string | null {
    const wait = this.limiter.retryAfterMs(
      this.wrongCodeKey(site, user),
      WRONG_CODES.limit,
    );
    return wait > 0
      ? `Too many attempts. Try again in ${Math.ceil(wait / MINUTE)} minutes.`
      : null;
  }

  private wrongCode(site: Site, user: SessionUser): void {
    this.limiter.hit(this.wrongCodeKey(site, user), WRONG_CODES.windowMs);
  }

  private async membershipSummary(accountId: number) {
    try {
      const status = await this.memberships.status(accountId);
      return status.hasMembership
        ? {
            planName: status.planName ?? 'Membership',
            covered: status.covered,
            shippingIncluded: !!status.shippingIncluded,
            periodEnd: status.period?.end ?? null,
            // Covered orders used this period, and the plan's limit.
            orders: status.orders ?? null,
            // The renewal payment failed: the Billing page retries it.
            paymentFailed: !!status.inRetryPeriod,
            // The last order is neither finished nor refunded, so V2 will
            // not cover another (request.asp 1858).
            previousOrderOpen: status.reasons.includes('unresolved_ct'),
            // Canceled, with benefits until this date.
            endsOn: status.endsOn ?? null,
          }
        : null;
    } catch {
      return null;
    }
  }

  private requireTalent(user: SessionUser): void {
    if (user.kind !== 'talent') {
      throw new ForbiddenException({
        code: 'NOT_FOR_ACCOUNT_TYPE',
        message: 'Ordering is not available for this type of account.',
      });
    }
  }

  private requireAvailable(): void {
    if (!this.available) {
      throw new ServiceUnavailableException({
        code: 'ORDERING_UNAVAILABLE',
        message: 'Online ordering is not available right now.',
      });
    }
  }
}

function confirmationText(site: Site, order: Order): string {
  const money = (cents: number) => formatMoney(cents, order.currency);
  const { facility } = order;
  const cityLine =
    `${facility.city}, ${facility.state} ${facility.postalCode}`.trim();
  return [
    order.status === 'held'
      ? `Your payment for order CT-${order.id} is being reviewed. Please do not pay again. We will email you when it clears.`
      : `Thank you. Your order CT-${order.id} is confirmed.`,
    '',
    `Date of visit: ${order.visitDate}`,
    `Drawing facility: ${facility.name}`,
    [...facility.addressLines, cityLine].join(', '),
    facility.phone ? `Phone: ${facility.phone}` : '',
    facility.hours ? `Hours: ${facility.hours}` : '',
    facility.appointment ? `Appointment: ${facility.appointment.note}` : '',
    facility.drawFeeCents > 0
      ? `Collection fee payable at the facility: ${money(facility.drawFeeCents)}`
      : '',
    '',
    ...order.lines.map(
      (line) =>
        `${line.label}: ${line.amountCents < 0 ? '-' : ''}${money(line.amountCents)}`,
    ),
    `Total: ${money(order.totalCents)}`,
    '',
    site.name,
  ]
    .filter((line, index, all) => line !== '' || all[index - 1] !== '')
    .join('\n');
}
