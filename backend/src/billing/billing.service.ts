import {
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
import type { SessionUser } from '../auth/session.types';
import { todayIn } from '../common/dates';
import { DashboardSource, type DashboardPerson } from '../dashboard/dashboard';
import { Mailer } from '../mail/mailer';
import { invoiceNumber } from '../orders/orders.service';
import {
  PaymentGateway,
  PaymentUnconfirmedError,
  type BillingDetails,
  type ChargeResult,
  type SaveCardResult,
} from '../orders/payment';
import { Memberships, type MembershipStatus } from '../orders/sources';
import type { Site } from '../site/sites';
import {
  BillingSource,
  MEMBERSHIP_COUNTRIES,
  PLAN_PREFIX,
  type BillingMembershipStatus,
  type BillingOutcome,
  type BillingView,
  type ChargeableCard,
  type MembershipRecord,
  type TakenCharge,
  type TermsContext,
} from './billing';

const UNAVAILABLE = {
  code: 'BILLING_UNAVAILABLE',
  message: 'Billing is not available right now.',
};

const usd = (amountCents: number) => `$${(amountCents / 100).toFixed(2)}`;

/**
 * The card's brand as the classic pages file it (membership.asp 147-154), so
 * one card reads the same whoever saved it. Authorize.net says "MasterCard".
 */
export function cardBrandName(brand: string | null | undefined): string | null {
  const name = brand?.trim();
  if (!name) return null;
  const known: Record<string, string> = {
    visa: 'Visa',
    mastercard: 'Mastercard',
    americanexpress: 'AmericanExpress',
    amex: 'AmericanExpress',
    discover: 'Discover',
  };
  return known[name.toLowerCase().replace(/\s+/g, '')] ?? name.slice(0, 50);
}

/** Classic membership.asp 1430-1480: which of its banners applies. */
export function billingStatus(
  record: MembershipRecord,
): BillingMembershipStatus {
  switch (record.status) {
    case 'pending_payment':
      return 'first-payment-review';
    case 'pending_cancel':
      return 'canceled';
    case 'past_due':
      return record.currentPeriod?.inReview
        ? 'renewal-payment-review'
        : 'payment-failed';
    default:
      return 'active';
  }
}

/** Whoever is acting, checked and looked up. */
interface Actor {
  person: DashboardPerson;
  accountId: number;
  /** How the tables name who did it (classic "T_" & iddp). */
  username: string;
  offered: boolean;
}

/**
 * The Billing page (classic membership.asp, "Manage Billing"): the person's
 * membership, the plans on offer, their cards on file and their payments,
 * and what they can do there: agree to the terms, keep or remove a card,
 * choose the default card, join a plan, pay a failed renewal again, cancel.
 *
 * Every action is for the signed-in person only, and answers with the words
 * the classic page shows. Money moves in two of them (join, pay again): the
 * card is charged first and the tables are written after, like classic, but
 * a charge that cannot be written down is reversed.
 */
@Injectable()
export class BillingService {
  private readonly logger = new Logger('Billing');
  private readonly timeZone: string;
  /** Where staff are told of a membership payment held for review. */
  private readonly reviewEmail: string | null;
  /** Accounts with an action under way: a second click waits its turn. */
  private readonly busy = new Set<number>();

  constructor(
    private readonly source: BillingSource,
    private readonly people: DashboardSource,
    private readonly memberships: Memberships,
    private readonly gateway: PaymentGateway,
    private readonly mailer: Mailer,
    config: ConfigService,
  ) {
    this.timeZone =
      config.get<string>('BUSINESS_TIME_ZONE')?.trim() || 'America/New_York';
    this.reviewEmail =
      config.get<string>('MEMBERSHIP_REVIEW_EMAIL')?.trim() || null;
  }

  async view(site: Site, user: SessionUser): Promise<BillingView> {
    const { accountId, offered } = await this.actor(site, user, 'read');
    try {
      const [record, cards, payments, terms, status] = await Promise.all([
        this.source.membership(accountId, todayIn(this.timeZone)),
        this.source.cards(accountId),
        this.source.payments(accountId),
        this.source.terms(accountId),
        // The membership service says how many orders the period has left.
        // The page stands without it.
        this.memberships.status(accountId).catch((error): null => {
          this.logger.warn(`Membership status not read: ${String(error)}`);
          return null;
        }),
      ]);
      // Classic membership.asp 1484: plans are offered in the US and Canada.
      const plans = !record && offered ? await this.source.plans() : [];
      const prefix = PLAN_PREFIX[site.id];
      const membership = record
        ? this.membership(prefix, record, status)
        : null;
      const payment = this.gateway.browser(site.id, 'USD');
      const writable = this.source.writable;
      const canPay = writable && this.gateway.available && payment.available;
      const canCancel =
        writable &&
        (record?.status === 'active' || record?.status === 'past_due');
      return {
        offered,
        membership,
        plans: plans.map((plan) => ({
          ...plan,
          name: `${prefix} ${plan.name}`,
        })),
        cards,
        payments: payments.map((each) => ({
          ...each,
          planName: `${prefix} ${each.planName}`,
        })),
        can: {
          join: canPay && offered && !record,
          addCard: canPay,
          changeCards: writable,
          retry: canPay && membership?.status === 'payment-failed',
          cancel: canCancel,
        },
        terms:
          writable && terms && !terms.accepted
            ? { content: terms.content }
            : null,
        cancelReasons: canCancel ? await this.source.cancelReasons() : [],
        payment,
      };
    } catch (error) {
      // Most likely the database login lacks a grant
      // (db/public-sites-login.sql) or the database is down.
      this.logger.error(`Billing not read: ${String(error)}`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
  }

  /** membership.asp 360-404. Agreeing twice changes nothing. */
  async acceptTerms(
    site: Site,
    user: SessionUser,
    context: TermsContext,
    ip: string | undefined,
  ): Promise<{ accepted: true }> {
    const { accountId, username } = await this.actor(site, user, 'write');
    return this.oneAtATime(accountId, async () => {
      const terms = await this.source.terms(accountId);
      if (!terms) {
        throw new BadRequestException({
          code: 'NO_CURRENT_TERMS',
          message: 'There are no terms to accept right now.',
        });
      }
      if (!terms.accepted) {
        await this.source.acceptTerms(
          accountId,
          terms.versionId,
          context,
          ip?.trim() || null,
          username,
        );
      }
      return { accepted: true };
    });
  }

  /**
   * membership.asp 572-695, except that the card arrives as a one-time token
   * from the processor's own script in the browser: no card number reaches
   * this server. The card is validated and kept at the processor, then filed.
   */
  async addCard(
    site: Site,
    user: SessionUser,
    card: { token: string; billing: BillingDetails; last4?: string },
  ): Promise<BillingOutcome> {
    const { accountId, username, person } = await this.actor(site, user, 'pay');
    return this.oneAtATime(accountId, async () => {
      await this.requireTerms(accountId);
      let kept: SaveCardResult;
      try {
        kept = await this.gateway.saveCard({
          site: site.id,
          token: card.token,
          customer: { id: accountId, email: person.email || user.email },
          billing: card.billing,
          customerProfileId:
            (await this.source.customerProfileId(accountId)) ?? undefined,
        });
      } catch (error) {
        this.logger.error(
          `Card not kept for account ${accountId}: ${String(error)}`,
        );
        throw new HttpException(
          {
            code: 'CARD_NOT_SAVED',
            message:
              'We could not reach the card processor, so the card was not saved. Please try again.',
          },
          HttpStatus.BAD_GATEWAY,
        );
      }
      if (kept.status === 'refused') {
        throw new BadRequestException({
          code: 'CARD_REFUSED',
          message: `We could not save this card: ${kept.message}`,
        });
      }
      const last4 = kept.last4 ?? card.last4 ?? '';
      try {
        const saved = await this.source.addCard(
          accountId,
          {
            ref: {
              customerProfileId: kept.customerProfileId,
              paymentProfileId: kept.paymentProfileId,
            },
            brand: cardBrandName(kept.brand),
            last4,
          },
          username,
        );
        return {
          status: 'done',
          message: `Your card ending in ${saved.last4} has been saved.`,
        };
      } catch (error) {
        this.logger.error(
          `Card kept at the processor but not filed for account ${accountId}: ${String(error)}`,
        );
        throw new HttpException(
          {
            code: 'CARD_NOT_SAVED',
            message: `The card was validated but could not be saved. Please contact ${site.name}.`,
          },
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
    });
  }

  /** membership.asp 477-512. */
  async setDefaultCard(
    site: Site,
    user: SessionUser,
    cardId: number,
  ): Promise<BillingOutcome> {
    const { accountId, username } = await this.actor(site, user, 'write');
    return this.oneAtATime(accountId, async () => {
      await this.requireTerms(accountId);
      if (!(await this.source.setDefaultCard(accountId, cardId, username))) {
        throw new NotFoundException({
          code: 'CARD_NOT_FOUND',
          message: 'Card not found.',
        });
      }
      return { status: 'done', message: 'Default payment method updated.' };
    });
  }

  /** membership.asp 517-567. Removing a card needs no agreement to the terms. */
  async removeCard(
    site: Site,
    user: SessionUser,
    cardId: number,
  ): Promise<BillingOutcome> {
    const { accountId, username } = await this.actor(site, user, 'write');
    return this.oneAtATime(accountId, async () => {
      const result = await this.source.removeCard(accountId, cardId, username);
      if (result === 'not-found') {
        throw new NotFoundException({
          code: 'CARD_NOT_FOUND',
          message: 'Card not found.',
        });
      }
      if (result === 'only-card') {
        throw new ConflictException({
          code: 'CARD_IN_USE',
          message:
            'This card is used for your membership renewals and it is your only card. Please add another card before removing this one.',
        });
      }
      return { status: 'done', message: 'The card has been removed.' };
    });
  }

  /**
   * membership.asp 700-935: charges the default card for the first month and
   * starts the membership.
   */
  async join(
    site: Site,
    user: SessionUser,
    choice: { planId: number; expectedPriceCents: number },
    ip: string | undefined,
  ): Promise<BillingOutcome> {
    const actor = await this.actor(site, user, 'pay');
    const { accountId } = actor;
    return this.oneAtATime(accountId, async () => {
      await this.requireTerms(accountId);
      if (!actor.offered) {
        throw new ForbiddenException({
          code: 'MEMBERSHIP_NOT_OFFERED',
          message: 'Memberships are not available where you live.',
        });
      }
      const today = todayIn(this.timeZone);
      if (await this.source.membership(accountId, today)) {
        throw new ConflictException({
          code: 'ALREADY_MEMBER',
          message:
            'You already have a membership. It must fully end before you can join a new plan.',
        });
      }
      const plan = (await this.source.plans()).find(
        (each) => each.id === choice.planId,
      );
      if (!plan) {
        throw new BadRequestException({
          code: 'PLAN_UNAVAILABLE',
          message: 'The selected plan is not available.',
        });
      }
      if (plan.priceCents !== choice.expectedPriceCents) {
        throw new ConflictException({
          code: 'PRICE_CHANGED',
          message:
            'The price of this plan has changed. You have not been charged. Please review it and try again.',
        });
      }
      const card = await this.defaultCard(
        accountId,
        'Please add a payment method before joining a plan.',
      );
      const planName = `${PLAN_PREFIX[site.id]} ${plan.name}`;
      const taken = await this.charge(site, actor, card, {
        amountCents: plan.priceCents,
        refPrefix: 'IKMSM',
        description: `${PLAN_PREFIX[site.id]} Membership - ${planName} (Customer ID # ${accountId})`,
        ip,
        notStarted: 'your membership was not started',
      });
      await this.record(site, taken, 'your membership', () =>
        this.source.join(accountId, plan.id, taken, today),
      );
      if (taken.status === 'held') {
        await this.tellOfReview(site, actor, taken, planName, 'join');
        return {
          status: 'review',
          message: `Your payment is being reviewed by our payment processor. Please do not retry it. Your membership will become active after the payment is approved. Transaction ID: ${taken.transactionId}`,
        };
      }
      await this.welcome(site, actor, planName, taken, today);
      return {
        status: 'done',
        message: `Welcome! You are now enrolled in the ${planName} plan. Your card ending in ${card.last4} was charged ${usd(taken.amountCents)}.`,
      };
    });
  }

  /** membership.asp 940-1140: pays the failed renewal with the default card. */
  async retry(
    site: Site,
    user: SessionUser,
    ip: string | undefined,
  ): Promise<BillingOutcome> {
    const actor = await this.actor(site, user, 'pay');
    const { accountId } = actor;
    return this.oneAtATime(accountId, async () => {
      await this.requireTerms(accountId);
      const target = await this.source.retryTarget(
        accountId,
        todayIn(this.timeZone),
      );
      if (target === 'in-review') {
        throw new ConflictException({
          code: 'PAYMENT_IN_REVIEW',
          message:
            'Your membership payment is already being reviewed. Please do not retry it.',
        });
      }
      if (!target) {
        throw new ConflictException({
          code: 'NOTHING_TO_PAY',
          message: 'There is no membership payment to retry right now.',
        });
      }
      const card = await this.defaultCard(
        accountId,
        'Please add a payment method before retrying the payment.',
      );
      const planName = `${PLAN_PREFIX[site.id]} ${target.planName}`;
      const taken = await this.charge(site, actor, card, {
        amountCents: target.amountCents,
        refPrefix: 'IKMSR',
        description: `${PLAN_PREFIX[site.id]} Membership Renewal - ${planName} (Customer ID # ${accountId})`,
        ip,
        notStarted: 'your membership was not renewed',
      });
      await this.record(site, taken, 'your renewal', () =>
        this.source.recordRetry(accountId, target, taken),
      );
      if (taken.status === 'held') {
        await this.tellOfReview(site, actor, taken, planName, 'renewal');
        return {
          status: 'review',
          message: `Your renewal payment is being reviewed by our payment processor. Please do not retry it. Your membership will reactivate after the payment is approved. Transaction ID: ${taken.transactionId}`,
        };
      }
      return {
        status: 'done',
        message: `Thank you! Your payment went through and your ${planName} membership is active again. Your card ending in ${card.last4} was charged ${usd(taken.amountCents)}.`,
      };
    });
  }

  /** membership.asp 429-472. */
  async cancel(
    site: Site,
    user: SessionUser,
    choice: { reasonId: number; notes?: string },
  ): Promise<BillingOutcome> {
    const { accountId, username } = await this.actor(site, user, 'write');
    return this.oneAtATime(accountId, async () => {
      const result = await this.source.cancel(
        accountId,
        choice.reasonId,
        choice.notes?.trim() || null,
        username,
        todayIn(this.timeZone),
      );
      if (result === 'unknown-reason') {
        throw new BadRequestException({
          code: 'REASON_REQUIRED',
          message: 'Please select a cancellation reason.',
        });
      }
      if (result === 'no-membership') {
        throw new ConflictException({
          code: 'NO_MEMBERSHIP',
          message: 'No active membership was found to cancel.',
        });
      }
      return {
        status: 'done',
        message:
          'Your membership has been canceled. You will keep your benefits until the end of your paid period.',
      };
    });
  }

  /**
   * Who is asking, and whether what they ask can be done at all: `write`
   * needs a database that takes writes, `pay` a payment provider as well.
   */
  private async actor(
    site: Site,
    user: SessionUser,
    need: 'read' | 'write' | 'pay',
  ): Promise<Actor> {
    if (user.kind !== 'talent') {
      throw new ForbiddenException({
        code: 'NOT_FOR_ACCOUNT_TYPE',
        message: 'Billing is not available for this type of account.',
      });
    }
    if (!this.source.available || !this.people.available) {
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    if (
      (need !== 'read' && !this.source.writable) ||
      (need === 'pay' &&
        !(
          this.gateway.available &&
          this.gateway.browser(site.id, 'USD').available
        ))
    ) {
      throw new ServiceUnavailableException({
        code: 'BILLING_READ_ONLY',
        message: `Billing cannot be changed right now. Please contact ${site.name}.`,
      });
    }
    const person = await this.people.person(site.id, user.accountId);
    if (!person) {
      throw new NotFoundException({
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Account not found',
      });
    }
    return {
      person,
      accountId: person.accountId,
      username: `T_${person.accountId}`,
      offered:
        person.countryId !== null &&
        MEMBERSHIP_COUNTRIES.includes(person.countryId),
    };
  }

  /**
   * One action per account at a time, so two clicks cannot charge a card
   * twice or file one card twice. (One backend process serves the sites; the
   * tables' own unique indexes are the last word.)
   */
  private async oneAtATime<T>(
    accountId: number,
    work: () => Promise<T>,
  ): Promise<T> {
    if (this.busy.has(accountId)) {
      throw new ConflictException({
        code: 'BILLING_BUSY',
        message:
          'Your last request is still being processed. Please wait a moment and check this page before trying again.',
      });
    }
    this.busy.add(accountId);
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `Billing action failed for account ${accountId}: ${String(error)}`,
      );
      throw new ServiceUnavailableException(UNAVAILABLE);
    } finally {
      this.busy.delete(accountId);
    }
  }

  /** membership.asp 315-340: the gate on joining, paying and card changes. */
  private async requireTerms(accountId: number): Promise<void> {
    const terms = await this.source.terms(accountId);
    if (terms && !terms.accepted) {
      throw new ConflictException({
        code: 'TERMS_REQUIRED',
        message: 'Please review and accept the Terms & Conditions to continue.',
      });
    }
  }

  private async defaultCard(
    accountId: number,
    otherwise: string,
  ): Promise<ChargeableCard> {
    const card = await this.source.defaultCard(accountId);
    if (!card) {
      throw new ConflictException({ code: 'NO_CARD', message: otherwise });
    }
    return card;
  }

  /** Charges the card on file; answers only when the money was taken or held. */
  private async charge(
    site: Site,
    actor: Actor,
    card: ChargeableCard,
    what: {
      amountCents: number;
      refPrefix: string;
      description: string;
      ip: string | undefined;
      notStarted: string;
    },
  ): Promise<TakenCharge> {
    const invoice = invoiceNumber(
      'card',
      actor.accountId,
      new Date(),
      this.timeZone,
    );
    const refId = `${what.refPrefix}${invoice}`.slice(0, 20);
    let result: ChargeResult;
    try {
      result = await this.gateway.chargeStored({
        site: site.id,
        amountCents: what.amountCents,
        reference: invoice,
        refId,
        description: what.description,
        card: card.ref,
        ip: what.ip,
      });
    } catch (error) {
      if (error instanceof PaymentUnconfirmedError) {
        // Nobody knows whether the card was charged, so nothing is promised.
        throw new HttpException(
          {
            code: 'PAYMENT_UNCONFIRMED',
            message: `We could not confirm your payment, and ${what.notStarted}. Please do not pay again yet: check your card for a charge, or contact ${site.name}.`,
          },
          HttpStatus.BAD_GATEWAY,
        );
      }
      this.logger.error(
        `Membership charge ${invoice} for account ${actor.accountId} failed: ${String(error)}`,
      );
      throw new HttpException(
        {
          code: 'PAYMENT_FAILED',
          message:
            'We could not process the payment right now. You have not been charged. Please try again later.',
        },
        HttpStatus.BAD_GATEWAY,
      );
    }
    if (result.status === 'declined') {
      throw new HttpException(
        {
          code: 'PAYMENT_DECLINED',
          message: `We could not process the payment: ${result.message}`,
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    return {
      site: site.id,
      status: result.status,
      transactionId: result.transactionId,
      amountCents: what.amountCents,
      invoice,
      refId,
      ...(result.note ? { note: result.note } : {}),
      card: { id: card.id, brand: card.brand, last4: card.last4 },
      payer: {
        firstName: actor.person.firstName,
        lastName: actor.person.lastName,
      },
      username: actor.username,
    };
  }

  /**
   * Writes down a charge that was taken. Classic leaves the customer charged
   * with nothing to show when this fails (membership.asp 826); here the
   * charge is reversed, and only if that fails too are they told to call.
   */
  private async record(
    site: Site,
    taken: TakenCharge,
    what: string,
    write: () => Promise<void>,
  ): Promise<void> {
    try {
      await write();
      return;
    } catch (error) {
      this.logger.error(
        `Charge ${taken.transactionId} taken but ${what} was not recorded: ${String(error)}`,
      );
    }
    let reversed = true;
    await this.gateway.void(site.id, taken.transactionId).catch((error) => {
      reversed = false;
      this.logger.error(
        `Charge ${taken.transactionId} could not be reversed either: ${String(error)}`,
      );
    });
    throw new HttpException(
      {
        code: 'BILLING_NOT_RECORDED',
        message: reversed
          ? `We could not record ${what}, so your payment has been reversed. Please try again.`
          : `Your card was charged (Transaction ID: ${taken.transactionId}) but we could not record ${what}. Please contact ${site.name} so we can fix it.`,
      },
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  }

  /** The enrollment confirmation (membership.asp 161-174). Never fails the join. */
  private async welcome(
    site: Site,
    actor: Actor,
    planName: string,
    taken: TakenCharge,
    today: string,
  ): Promise<void> {
    const origin = site.origins[0];
    await this.send(site, actor.person.email, {
      subject: `Welcome to your ${site.name} membership`,
      text: [
        `Dear ${actor.person.firstName},`,
        '',
        `Welcome to ${site.name}! You are now enrolled in the ${planName} membership plan.`,
        '',
        `Customer ID: ${actor.accountId}`,
        `Order number: ${taken.transactionId}`,
        `Order date: ${today}`,
        `Amount: ${usd(taken.amountCents)} (card ending in ${taken.card.last4})`,
        '',
        'Please note: your default payment method will be charged automatically every month until you cancel your membership. All payments are final and non-refundable.',
        '',
        `You can see your membership, your cards and your payments at ${origin}/account/billing`,
        '',
        `If you have any questions or need help, please contact us: ${origin}/contact`,
        '',
        'Thank you for your membership!',
      ].join('\n'),
    });
  }

  /** A held payment: the customer is told to wait, and staff to look. */
  private async tellOfReview(
    site: Site,
    actor: Actor,
    taken: TakenCharge,
    planName: string,
    kind: 'join' | 'renewal',
  ): Promise<void> {
    const { person, accountId } = actor;
    await this.send(site, person.email, {
      subject: `Membership Payment Held for Review - Transaction ${taken.transactionId}`,
      text: [
        `Dear ${person.firstName} ${person.lastName},`,
        '',
        'We have placed your membership order on hold because your credit card payment requires additional review.',
        '',
        'Please do not submit another payment. Contact us first.',
        '',
        `Membership: ${planName} (${kind})`,
        `Amount: ${usd(taken.amountCents)}`,
        `Transaction ID: ${taken.transactionId}`,
        '',
        '- If the transaction is not approved within 48 hours, it will be voided automatically.',
        '- Any authorization hold will be released by your bank or card issuer, typically within 72 hours.',
        '',
        `Contact us: ${site.origins[0]}/contact`,
      ].join('\n'),
    });
    if (this.reviewEmail) {
      await this.send(site, this.reviewEmail, {
        subject: `${PLAN_PREFIX[site.id]} MEMBERSHIP PAYMENT HELD FOR REVIEW - TID-${accountId} - ${usd(taken.amountCents)}`,
        text: [
          'Authorize.Net membership transaction held for review',
          '',
          `Customer ID: ${accountId}`,
          `Membership: ${planName} (${kind})`,
          `Amount: ${usd(taken.amountCents)}`,
          `Transaction ID: ${taken.transactionId}`,
          `Invoice: ${taken.invoice}`,
          `Card: ${taken.card.brand} ending in ${taken.card.last4}`,
          ...(taken.note ? [`Processor: ${taken.note}`] : []),
        ].join('\n'),
      });
    }
  }

  private async send(
    site: Site,
    to: string,
    mail: { subject: string; text: string },
  ): Promise<void> {
    if (!to.trim()) return;
    await this.mailer.send({ site: site.id, to, ...mail }).catch((error) => {
      this.logger.error(`"${mail.subject}" not sent: ${String(error)}`);
    });
  }

  private membership(
    prefix: string,
    record: MembershipRecord,
    status: MembershipStatus | null,
  ): NonNullable<BillingView['membership']> {
    const state = billingStatus(record);
    const period = record.currentPeriod;
    return {
      planName: `${prefix} ${record.planName}`,
      status: state,
      priceCents: record.priceCents,
      shippingIncluded: record.shippingIncluded,
      memberSince: record.startedOn,
      // Classic shows "Renews on" for an active membership only.
      renewsOn: state === 'active' ? (period?.end ?? null) : null,
      periodPaid: period ? period.paid : true,
      amountDueCents:
        state === 'payment-failed'
          ? (period?.amountCents ?? record.priceCents)
          : null,
      endsOn: record.endsOn,
      cancelReason: record.cancelReason,
      orders: status?.hasMembership ? (status.orders ?? null) : null,
      covers: status ? status.covered : null,
      previousOrderOpen: !!status?.reasons.includes('unresolved_ct'),
      allowanceUsed: !!status?.reasons.includes('ct_cap_reached'),
    };
  }
}
