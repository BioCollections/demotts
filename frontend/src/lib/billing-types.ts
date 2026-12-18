/** What GET /api/billing answers (backend/src/billing/billing.ts). */

import type { BrowserPayment } from "./payments";

export type BillingMembershipStatus =
  "active" | "payment-failed" | "first-payment-review" | "renewal-payment-review" | "canceled";

export type BillingPlan = {
  id: number;
  name: string;
  priceCents: number;
  shippingIncluded: boolean;
  /** Orders the plan covers in one month; null is unlimited. */
  ordersPerPeriod: number | null;
};

export type BillingCard = {
  id: number;
  brand: string;
  last4: string;
  isDefault: boolean;
  addedOn: string | null;
};

export type BillingPayment = {
  periodStart: string;
  /** Exclusive: the day the next period starts. */
  periodEnd: string;
  planName: string;
  amountCents: number;
  status: "paid" | "pending" | "failed" | "refunded" | "review";
  paidOn: string | null;
  card: { brand: string; last4: string } | null;
};

export type BillingView = {
  /** False where memberships are not sold. */
  offered: boolean;
  membership: {
    planName: string;
    status: BillingMembershipStatus;
    priceCents: number;
    shippingIncluded: boolean;
    memberSince: string;
    renewsOn: string | null;
    periodPaid: boolean;
    amountDueCents: number | null;
    endsOn: string | null;
    cancelReason: string | null;
    orders: { used: number; limit: number | null } | null;
    covers: boolean | null;
    /** The last order is neither finished nor refunded. */
    previousOrderOpen: boolean;
    /** This period's covered orders are used up. */
    allowanceUsed: boolean;
  } | null;
  plans: BillingPlan[];
  cards: BillingCard[];
  payments: BillingPayment[];
  /** What the person may do on the page now. All false when billing is read-only. */
  can: {
    join: boolean;
    addCard: boolean;
    /** Choose the default card, remove a card. */
    changeCards: boolean;
    /** Pay the failed renewal again. */
    retry: boolean;
    cancel: boolean;
  };
  /**
   * The membership terms (HTML written by staff) still to agree to before
   * joining, paying again, adding a card or changing the default card.
   */
  terms: { content: string } | null;
  cancelReasons: CancelReason[];
  payment: BrowserPayment;
};

export type CancelReason = {
  id: number;
  description: string;
  freeText: boolean;
};

/** Where the terms were agreed to; kept with the agreement. */
export type TermsContext =
  "signup" | "renewal" | "add_payment_method" | "set_default_payment_method";

/** What an action answers. `review`: the payment is held by the processor. */
export type BillingOutcome = { status: "done" | "review"; message: string };

/** The fake payment provider's cards (backend/src/orders/payment.ts). Development only. */
export const TEST_CARDS = [
  {
    token: "fake-card-approves",
    label: "A card that is approved when charged",
  },
  {
    token: "fake-card-held",
    label: "A card whose payments are held for review",
  },
  {
    token: "fake-card-declines",
    label: "A card that is declined when charged",
  },
  { token: "fake-card-refused", label: "A card the processor will not keep" },
];

/** The day before a 'YYYY-MM-DD' date: the last day of a period. */
export const dayBefore = (date: string) => {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() - 1);
  return utc.toISOString().slice(0, 10);
};

/** Classic membership.asp spells the brands the way the processor does. */
export const cardBrand = (brand: string) =>
  ({ AmericanExpress: "American Express", MasterCard: "Mastercard" })[brand] ?? brand;
