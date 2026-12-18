import type { IsoDate } from '../common/dates';
import type { BrowserPayment, StoredCardRef } from '../orders/payment';
import type { SiteId } from '../site/sites';

/*
 * The Billing page of a talent (IKMS: a customer): the classic membership.asp
 * ("Manage Billing"). What it shows, and what it does there: join a plan,
 * add or remove a card, choose the default card, pay a failed renewal again,
 * cancel, and agree to the membership terms.
 */

/** memberships.status, plus pending_payment, which the classic join writes. */
export type MembershipRecordStatus =
  'active' | 'past_due' | 'pending_cancel' | 'pending_payment';

/** The person's one membership that is not canceled (classic membership.asp 1152). */
export interface MembershipRecord {
  id: number;
  status: MembershipRecordStatus;
  /** Without the site's prefix, as plans.name holds it. */
  planName: string;
  /** The plan's price today, in cents. */
  priceCents: number;
  shippingIncluded: boolean;
  startedOn: IsoDate;
  /** Set once canceled: the end of the paid period. */
  endsOn: IsoDate | null;
  cancelReason: string | null;
  /** The period today falls in (classic membership.asp 1170). */
  currentPeriod: {
    /** Exclusive: the day the next period starts and is charged. */
    end: IsoDate;
    paid: boolean;
    amountCents: number;
    /** A charge for it is held for review by the payment processor. */
    inReview: boolean;
  } | null;
}

/** A plan that can be joined (classic membership.asp 1192). */
export interface BillingPlan {
  id: number;
  name: string;
  priceCents: number;
  shippingIncluded: boolean;
  /** Orders the plan covers in one period; null is unlimited. */
  ordersPerPeriod: number | null;
}

/** A card on file (payment_methods). Only what can be shown: never the tokens. */
export interface BillingCard {
  id: number;
  brand: string;
  last4: string;
  isDefault: boolean;
  addedOn: IsoDate | null;
}

/** One billing period and what became of its charge (vmembership_periods). */
export interface BillingPayment {
  periodStart: IsoDate;
  /** Exclusive. */
  periodEnd: IsoDate;
  planName: string;
  amountCents: number;
  status: 'paid' | 'pending' | 'failed' | 'refunded' | 'review';
  paidOn: IsoDate | null;
  card: { brand: string; last4: string } | null;
}

/** The membership terms in force (terms_versions) and whether the person agreed. */
export interface BillingTerms {
  versionId: number;
  /** HTML, written by staff in V2. Shown in a sandboxed frame. */
  content: string;
  accepted: boolean;
}

/** Where an agreement was given (terms_acceptances.acceptance_context). */
export const TERMS_CONTEXTS = [
  'signup',
  'renewal',
  'add_payment_method',
  'set_default_payment_method',
] as const;
export type TermsContext = (typeof TERMS_CONTEXTS)[number];

export interface CancelReason {
  id: number;
  description: string;
  /** The reason asks for a few words ("Other"). */
  freeText: boolean;
}

/** A card on file with where it lives at the provider. Never leaves the server. */
export interface ChargeableCard {
  id: number;
  brand: string;
  last4: string;
  ref: StoredCardRef;
}

/** A charge the provider took, or is holding for review, to be written down. */
export interface TakenCharge {
  site: SiteId;
  /** 'held': taken, but under review at the provider. */
  status: 'approved' | 'held';
  transactionId: string;
  amountCents: number;
  /** Invoice number and reference id sent with the charge. */
  invoice: string;
  refId: string;
  /** What the provider said about a held charge. */
  note?: string;
  card: Pick<ChargeableCard, 'id' | 'brand' | 'last4'>;
  payer: { firstName: string; lastName: string };
  /** Who did it, as the tables record it: T_<account id>. */
  username: string;
}

/** The failed renewal a member may pay again (classic membership.asp 954). */
export interface RetryTarget {
  membershipId: number;
  periodId: number;
  amountCents: number;
  planName: string;
}

export abstract class BillingSource {
  /** False when there is nowhere to read from: the page answers 503. */
  abstract readonly available: boolean;
  /** False when nothing can be changed here (the database is read-only). */
  abstract readonly writable: boolean;
  /** `today` decides which period is the current one. */
  abstract membership(
    accountId: number,
    today: IsoDate,
  ): Promise<MembershipRecord | null>;
  /** Cheapest first. Both sites sell the same plans. */
  abstract plans(): Promise<BillingPlan[]>;
  abstract cards(accountId: number): Promise<BillingCard[]>;
  /** Newest first. */
  abstract payments(accountId: number): Promise<BillingPayment[]>;

  /** Null when no terms are in force: nothing to agree to. */
  abstract terms(accountId: number): Promise<BillingTerms | null>;
  /** Records the agreement once; a second call changes nothing. */
  abstract acceptTerms(
    accountId: number,
    versionId: number,
    context: TermsContext,
    ip: string | null,
    username: string,
  ): Promise<void>;
  /** The reasons a member can pick; never the system's own. */
  abstract cancelReasons(): Promise<CancelReason[]>;

  /** The card renewals are charged to. */
  abstract defaultCard(accountId: number): Promise<ChargeableCard | null>;
  /** The person's profile at the provider, from any card they ever stored. */
  abstract customerProfileId(accountId: number): Promise<string | null>;
  /**
   * Files a card the provider now keeps. The first card becomes the default.
   * A card that was removed before comes back instead of being filed twice.
   */
  abstract addCard(
    accountId: number,
    card: { ref: StoredCardRef; brand: string | null; last4: string },
    username: string,
  ): Promise<BillingCard>;
  /** False when the card is not this person's. */
  abstract setDefaultCard(
    accountId: number,
    cardId: number,
    username: string,
  ): Promise<boolean>;
  /**
   * 'only-card': the default card of a member with no other card stays,
   * because renewals are charged to it.
   */
  abstract removeCard(
    accountId: number,
    cardId: number,
    username: string,
  ): Promise<'removed' | 'not-found' | 'only-card'>;

  /**
   * Starts a membership whose first month was just charged: the membership,
   * its first period and the payment attempt, all or nothing. A held charge
   * starts it as pending_payment and files it for review.
   */
  abstract join(
    accountId: number,
    planId: number,
    charge: TakenCharge,
    today: IsoDate,
  ): Promise<void>;
  /** 'in-review': a charge for it is already held at the provider. */
  abstract retryTarget(
    accountId: number,
    today: IsoDate,
  ): Promise<RetryTarget | 'in-review' | null>;
  /** Marks the failed renewal paid (or under review), all or nothing. */
  abstract recordRetry(
    accountId: number,
    target: RetryTarget,
    charge: TakenCharge,
  ): Promise<void>;
  /** A paid membership keeps its benefits until the paid period ends. */
  abstract cancel(
    accountId: number,
    reasonId: number,
    notes: string | null,
    username: string,
    today: IsoDate,
  ): Promise<'canceled' | 'no-membership' | 'unknown-reason'>;
}

export class NoBillingSource extends BillingSource {
  readonly available = false;
  readonly writable = false;
  private unavailable(): Promise<never> {
    return Promise.reject(new Error('No billing source is configured'));
  }
  membership = () => this.unavailable();
  plans = () => this.unavailable();
  cards = () => this.unavailable();
  payments = () => this.unavailable();
  terms = () => this.unavailable();
  acceptTerms = () => this.unavailable();
  cancelReasons = () => this.unavailable();
  defaultCard = () => this.unavailable();
  customerProfileId = () => this.unavailable();
  addCard = () => this.unavailable();
  setDefaultCard = () => this.unavailable();
  removeCard = () => this.unavailable();
  join = () => this.unavailable();
  retryTarget = () => this.unavailable();
  recordRetry = () => this.unavailable();
  cancel = () => this.unavailable();
}

export type BillingMembershipStatus =
  /** Paid up and renewing. */
  | 'active'
  /** The renewal charge failed and is being retried. */
  | 'payment-failed'
  /** The first payment, or a renewal, is held for review by the processor. */
  | 'first-payment-review'
  | 'renewal-payment-review'
  /** Canceled by the member; benefits last until endsOn. */
  | 'canceled';

/** What GET /api/billing answers. */
export interface BillingView {
  /** False where memberships are not sold: the page shows cards only. */
  offered: boolean;
  membership: {
    planName: string;
    status: BillingMembershipStatus;
    priceCents: number;
    shippingIncluded: boolean;
    memberSince: IsoDate;
    /** The day the next period is charged. Null when it will not renew. */
    renewsOn: IsoDate | null;
    /** False while the current period's payment is not complete. */
    periodPaid: boolean;
    /** What a retry of the failed payment would charge. */
    amountDueCents: number | null;
    endsOn: IsoDate | null;
    cancelReason: string | null;
    /**
     * Orders counted against this period and the plan's limit (null is
     * unlimited). Null when the membership service did not answer.
     */
    orders: { used: number; limit: number | null } | null;
    /** Whether the next order is covered; null when that is not known. */
    covers: boolean | null;
    /**
     * Why not, as V2 says it: the last order is neither finished nor
     * refunded (unresolved_ct), or this period's allowance is used up
     * (ct_cap_reached). The classic order page explains both.
     */
    previousOrderOpen: boolean;
    allowanceUsed: boolean;
  } | null;
  /**
   * Plans on offer, when there is no membership and the person lives where
   * memberships are sold (the US and Canada).
   */
  plans: BillingPlan[];
  cards: BillingCard[];
  payments: BillingPayment[];
  /**
   * What the person may do here now. All false when billing cannot be changed
   * (a read-only database, or no payment provider).
   */
  can: {
    /** Join a plan (needs a card on file first). */
    join: boolean;
    addCard: boolean;
    /** Choose the default card, remove a card. */
    changeCards: boolean;
    /** Pay the failed renewal again. */
    retry: boolean;
    cancel: boolean;
  };
  /**
   * The terms to agree to before joining, paying again, adding a card or
   * changing the default card. Null when there are none or they are agreed.
   */
  terms: { content: string } | null;
  cancelReasons: CancelReason[];
  /** What the browser needs to hand a card to the provider. */
  payment: BrowserPayment;
}

/** What an action answers: words for the person, and how they turned out. */
export interface BillingOutcome {
  status: 'done' | 'review';
  message: string;
}

export const PLAN_PREFIX: Record<SiteId, string> = { tts: 'TTS', ikms: 'IKMS' };

/** Classic idcountry of the countries memberships are sold in (US, Canada). */
export const MEMBERSHIP_COUNTRIES = [3, 46];
