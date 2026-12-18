import { readFileSync } from 'fs';
import { resolve } from 'path';
import type { IsoDate } from '../common/dates';
import { fakeStoredCard, type StoredCardRef } from '../orders/payment';
import {
  BillingSource,
  type BillingCard,
  type BillingPayment,
  type BillingPlan,
  type BillingTerms,
  type CancelReason,
  type ChargeableCard,
  type MembershipRecord,
  type MembershipRecordStatus,
  type RetryTarget,
  type TakenCharge,
  type TermsContext,
} from './billing';

/*
 * Sample billing for development (ORDER_DATA_DRIVER=memory), read from
 * DEV_BILLING_DATA_FILE and changed in memory only: a restart puts it back.
 * Periods are written as "months so far", so the sample member's current
 * period is always this calendar month, like the one in the sample order
 * data. It keeps the rules the real tables enforce (one membership that is
 * not canceled, one default card, a member always has a default card).
 *
 * The sample order pricing (dev-order-data.json) has its own list of members:
 * joining here does not make the sample order page cover an order.
 */

interface SeedMembership {
  accountId: number;
  id: number;
  status: MembershipRecordStatus;
  planId: number;
  /** Billing periods so far, the current one included. */
  months: number;
  /** The current period's charge did not go through. */
  unpaid?: boolean;
  inReview?: boolean;
  cancelReason?: string;
}

interface SeedCard {
  accountId: number;
  id: number;
  brand: string;
  last4: string;
  isDefault: boolean;
  addedMonthsAgo: number;
  /**
   * What the fake payment gateway does when this card is charged. A card
   * without it approves.
   */
  charge?: 'approves' | 'held' | 'declines';
}

export interface BillingSeed {
  plans: BillingPlan[];
  memberships: SeedMembership[];
  cards: SeedCard[];
  /** The membership terms in force, as HTML. None: nothing to agree to. */
  terms?: { versionId: number; content: string };
  /** Who has agreed to them already. */
  termsAcceptedBy?: number[];
  cancelReasons?: CancelReason[];
}

export const EMPTY_BILLING_SEED: BillingSeed = {
  plans: [],
  memberships: [],
  cards: [],
};

export function loadBillingSeed(file: string): BillingSeed {
  const path = resolve(process.cwd(), file);
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<BillingSeed>;
  for (const key of ['plans', 'memberships', 'cards'] as const) {
    if (!Array.isArray(parsed[key])) {
      throw new Error(`${path}: "${key}" must be an array`);
    }
  }
  return parsed as BillingSeed;
}

/** The first day of the month `offset` months from the month of `today`. */
export function monthStart(today: IsoDate, offset: number): IsoDate {
  const date = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

interface Card extends Omit<SeedCard, 'addedMonthsAgo' | 'charge'> {
  addedMonthsAgo: number;
  active: boolean;
  ref: StoredCardRef;
}

export class MemoryBilling extends BillingSource {
  readonly available = true;
  readonly writable: boolean = true;

  private readonly planList: BillingPlan[];
  private readonly members: SeedMembership[];
  private readonly cardList: Card[];
  private readonly accepted: Set<number>;
  /** What was filed for finance to review; tests read it. */
  readonly reviews: { accountId: number; kind: string; charge: TakenCharge }[] =
    [];
  /** Every agreement recorded, in order; tests read it. */
  readonly acceptances: {
    accountId: number;
    versionId: number;
    context: TermsContext;
    ip: string | null;
    username: string;
  }[] = [];

  constructor(
    private readonly seed: BillingSeed,
    private readonly today: () => IsoDate,
  ) {
    super();
    this.planList = seed.plans.map((plan) => ({ ...plan }));
    this.members = seed.memberships.map((entry) => ({ ...entry }));
    this.cardList = seed.cards.map(({ charge, ...card }) => ({
      ...card,
      active: true,
      ref: fakeStoredCard(card.accountId, charge ?? 'approves', card.id),
    }));
    this.accepted = new Set(seed.termsAcceptedBy ?? []);
  }

  /** The person's membership; an ended one is not kept here. */
  private find(accountId: number) {
    const membership = this.members.find(
      (entry) => entry.accountId === accountId,
    );
    const plan = this.planList.find((entry) => entry.id === membership?.planId);
    return membership && plan ? { membership, plan } : null;
  }

  private active(accountId: number): Card[] {
    return this.cardList.filter(
      (card) => card.accountId === accountId && card.active,
    );
  }

  private nextId(list: { id: number }[], floor: number): number {
    return Math.max(floor, ...list.map((entry) => entry.id)) + 1;
  }

  membership(
    accountId: number,
    today: IsoDate,
  ): Promise<MembershipRecord | null> {
    const found = this.find(accountId);
    if (!found) return Promise.resolve(null);
    const { membership, plan } = found;
    const end = monthStart(today, 1);
    return Promise.resolve({
      id: membership.id,
      status: membership.status,
      planName: plan.name,
      priceCents: plan.priceCents,
      shippingIncluded: plan.shippingIncluded,
      startedOn: monthStart(today, 1 - membership.months),
      // Benefits last as far as what was paid for.
      endsOn:
        membership.status !== 'pending_cancel'
          ? null
          : membership.unpaid
            ? today
            : end,
      cancelReason: membership.cancelReason ?? null,
      currentPeriod: {
        end,
        paid: !membership.unpaid,
        amountCents: plan.priceCents,
        inReview: !!membership.inReview,
      },
    });
  }

  plans(): Promise<BillingPlan[]> {
    return Promise.resolve(
      [...this.planList].sort((a, b) => a.priceCents - b.priceCents),
    );
  }

  cards(accountId: number): Promise<BillingCard[]> {
    const today = this.today();
    return Promise.resolve(
      this.active(accountId)
        .sort(
          (a, b) => Number(b.isDefault) - Number(a.isDefault) || b.id - a.id,
        )
        .map((card) => ({
          id: card.id,
          brand: card.brand,
          last4: card.last4,
          isDefault: card.isDefault,
          addedOn:
            card.addedMonthsAgo === 0
              ? today
              : monthStart(today, -card.addedMonthsAgo),
        })),
    );
  }

  payments(accountId: number): Promise<BillingPayment[]> {
    const found = this.find(accountId);
    if (!found) return Promise.resolve([]);
    const { membership, plan } = found;
    const today = this.today();
    const card =
      this.active(accountId).find((entry) => entry.isDefault) ?? null;
    return Promise.resolve(
      Array.from({ length: membership.months }, (_, index): BillingPayment => {
        const periodStart = monthStart(today, -index);
        const open = index === 0 && !!membership.unpaid;
        return {
          periodStart,
          periodEnd: monthStart(today, 1 - index),
          planName: plan.name,
          amountCents: plan.priceCents,
          status: !open ? 'paid' : membership.inReview ? 'review' : 'failed',
          paidOn: open ? null : periodStart,
          card: open || !card ? null : { brand: card.brand, last4: card.last4 },
        };
      }),
    );
  }

  terms(accountId: number): Promise<BillingTerms | null> {
    const terms = this.seed.terms;
    return Promise.resolve(
      terms ? { ...terms, accepted: this.accepted.has(accountId) } : null,
    );
  }

  acceptTerms(
    accountId: number,
    versionId: number,
    context: TermsContext,
    ip: string | null,
    username: string,
  ): Promise<void> {
    if (!this.accepted.has(accountId)) {
      this.accepted.add(accountId);
      this.acceptances.push({ accountId, versionId, context, ip, username });
    }
    return Promise.resolve();
  }

  cancelReasons(): Promise<CancelReason[]> {
    return Promise.resolve(
      (this.seed.cancelReasons ?? []).map((reason) => ({ ...reason })),
    );
  }

  defaultCard(accountId: number): Promise<ChargeableCard | null> {
    const card = this.active(accountId).find((entry) => entry.isDefault);
    return Promise.resolve(
      card
        ? { id: card.id, brand: card.brand, last4: card.last4, ref: card.ref }
        : null,
    );
  }

  customerProfileId(accountId: number): Promise<string | null> {
    const card = this.cardList.find((entry) => entry.accountId === accountId);
    return Promise.resolve(card?.ref.customerProfileId ?? null);
  }

  async addCard(
    accountId: number,
    card: { ref: StoredCardRef; brand: string | null; last4: string },
  ): Promise<BillingCard> {
    const hasDefault = this.active(accountId).some((entry) => entry.isDefault);
    let kept = this.cardList.find(
      (entry) =>
        entry.accountId === accountId &&
        entry.ref.paymentProfileId === card.ref.paymentProfileId,
    );
    if (kept) {
      kept.isDefault = (kept.active && kept.isDefault) || !hasDefault;
      kept.active = true;
    } else {
      kept = {
        accountId,
        id: this.nextId(this.cardList, 7000),
        brand: card.brand ?? 'Card',
        last4: card.last4,
        isDefault: !hasDefault,
        addedMonthsAgo: 0,
        active: true,
        ref: card.ref,
      };
      this.cardList.push(kept);
    }
    const id = kept.id;
    const saved = (await this.cards(accountId)).find((each) => each.id === id);
    if (!saved) throw new Error('The saved card was not found again');
    return saved;
  }

  setDefaultCard(accountId: number, cardId: number): Promise<boolean> {
    const cards = this.active(accountId);
    if (!cards.some((card) => card.id === cardId)) {
      return Promise.resolve(false);
    }
    for (const card of cards) card.isDefault = card.id === cardId;
    return Promise.resolve(true);
  }

  removeCard(
    accountId: number,
    cardId: number,
  ): Promise<'removed' | 'not-found' | 'only-card'> {
    const cards = this.active(accountId);
    const card = cards.find((entry) => entry.id === cardId);
    if (!card) return Promise.resolve('not-found');
    if (card.isDefault) {
      const next = cards
        .filter((entry) => entry.id !== cardId)
        .sort((a, b) => b.id - a.id)[0];
      if (!next && this.find(accountId)) return Promise.resolve('only-card');
      if (next) next.isDefault = true;
    }
    card.active = false;
    card.isDefault = false;
    return Promise.resolve('removed');
  }

  join(accountId: number, planId: number, charge: TakenCharge): Promise<void> {
    if (this.find(accountId)) {
      // The real table refuses a second membership with a unique index.
      return Promise.reject(new Error('This account has a membership'));
    }
    const held = charge.status === 'held';
    this.members.push({
      accountId,
      id: this.nextId(this.members, 4000),
      status: held ? 'pending_payment' : 'active',
      planId,
      months: 1,
      ...(held ? { unpaid: true, inReview: true } : {}),
    });
    if (held) {
      this.reviews.push({ accountId, kind: 'MEMBERSHIP_JOIN', charge });
    }
    return Promise.resolve();
  }

  retryTarget(accountId: number): Promise<RetryTarget | 'in-review' | null> {
    const found = this.find(accountId);
    if (!found || found.membership.status !== 'past_due') {
      return Promise.resolve(null);
    }
    const { membership, plan } = found;
    if (membership.inReview) return Promise.resolve('in-review');
    if (!membership.unpaid) return Promise.resolve(null);
    return Promise.resolve({
      membershipId: membership.id,
      periodId: membership.id * 100 + membership.months,
      amountCents: plan.priceCents,
      planName: plan.name,
    });
  }

  recordRetry(
    accountId: number,
    target: RetryTarget,
    charge: TakenCharge,
  ): Promise<void> {
    const found = this.find(accountId);
    if (!found || found.membership.id !== target.membershipId) {
      return Promise.reject(new Error('Not this account’s period'));
    }
    if (charge.status === 'held') {
      found.membership.inReview = true;
      this.reviews.push({ accountId, kind: 'MEMBERSHIP_RENEWAL', charge });
    } else {
      found.membership.status = 'active';
      found.membership.unpaid = false;
    }
    return Promise.resolve();
  }

  cancel(
    accountId: number,
    reasonId: number,
  ): Promise<'canceled' | 'no-membership' | 'unknown-reason'> {
    const reason = (this.seed.cancelReasons ?? []).find(
      (entry) => entry.id === reasonId,
    );
    if (!reason) return Promise.resolve('unknown-reason');
    const found = this.find(accountId);
    if (!found || !['active', 'past_due'].includes(found.membership.status)) {
      return Promise.resolve('no-membership');
    }
    found.membership.status = 'pending_cancel';
    found.membership.cancelReason = reason.description;
    return Promise.resolve('canceled');
  }
}
