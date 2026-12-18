/* What the backend's /api/order routes send. Keep in step with backend/src/orders. */

import type { BrowserPayment, PaymentMethod } from "./payments";

export type Region = "us" | "eu";
export type Currency = "USD" | "EUR";
export type ShippingMethod = "next-business-day" | "saturday-delivery";

export type Facility = {
  id: number;
  name: string;
  addressLines: string[];
  city: string;
  state: string;
  postalCode: string;
  country: string;
  latitude: number;
  longitude: number;
  phone: string;
  hours?: string;
  region: Region;
  owned: boolean;
  drawFeeCents: number;
  collectsSwabs: boolean;
  kitsOnSite: boolean;
  prices?: Record<string, number>;
  appointment?: { note: string; url?: string };
  notice?: string;
};

export type CatalogueItem = {
  id: string;
  name: string;
  description?: string;
  kind: "panel" | "test";
  priceCents: number;
  /** Extra testing this customer's earlier results require. */
  extraCents: number;
  notes: string[];
  requiresSwabs: boolean;
  conflicts: string[];
};

export type Catalogue = {
  region: Region;
  currency: Currency;
  producerCodes: boolean;
  referralCodes: boolean;
  membership: boolean;
  /** Ways to pay online at facilities in this region. */
  payment: BrowserPayment;
  bundles: {
    id: string;
    name: string;
    description: string;
    itemIds: string[];
  }[];
  items: CatalogueItem[];
};

export type OrderOptions =
  | { available: false }
  | {
      available: true;
      /** The first of blockers, kept for callers that show one message. */
      blocker: { code: string; message: string };
      /** Everything that has to be on file before a test can be ordered. */
      blockers?: { code: string; message: string }[];
    }
  | {
      available: true;
      blocker?: undefined;
      blockers?: undefined;
      today: string;
      lastDate: string;
      facilities: Facility[];
      catalogues: Catalogue[];
      agents: { id: number; name: string }[];
      /** The referral code of the ambassador who referred this customer. */
      referralCode: string | null;
      preferences: {
        reminderDays: number;
        agentId: number | null;
        lastFacilityId: number | null;
      };
      membership: {
        planName: string;
        covered: boolean;
        shippingIncluded: boolean;
        /** Exclusive: the day the next period starts. */
        periodEnd: string | null;
        /** Covered orders used this period; limit null is unlimited. */
        orders: { used: number; limit: number | null } | null;
        /** The renewal payment failed and is being retried. */
        paymentFailed: boolean;
        /** The last order is neither finished nor refunded, so this one is not covered. */
        previousOrderOpen: boolean;
        /** Canceled: benefits last until this date. */
        endsOn: string | null;
      } | null;
    };

export type ReadyOptions = Extract<OrderOptions, { today: string }>;

export type DayAvailability = {
  date: string;
  open: boolean;
  reason?: string;
  shipping: ShippingMethod[];
};

export type ProblemField =
  "facility" | "date" | "items" | "shipping" | "coupon" | "producerCode" | "payment";

export type Problem = { field: ProblemField; code: string; message: string };

export type QuoteLine = {
  kind: "item" | "adjustment" | "shipping" | "discount";
  id: string;
  label: string;
  amountCents: number;
  note?: string;
};

export type Quote = {
  currency: Currency;
  itemIds: string[];
  shippingMethod: ShippingMethod | null;
  shippingOptions: {
    method: ShippingMethod;
    label: string;
    priceCents: number;
    note?: string;
  }[];
  lines: QuoteLine[];
  listCents: number;
  discountCents: number;
  totalCents: number;
  settlement: "card" | "producer-code" | "membership" | "none";
  applied: {
    coupon?: { code: string; amountCents: number };
    producerCode?: { last4: string };
    membership?: { planName: string; periodId: number; amountCents: number };
    automatic?: { id: string; label: string; amountCents: number };
  };
  notices: string[];
  problems: Problem[];
  drawFeeCents: number;
};

export type Selection = {
  facilityId?: number;
  visitDate?: string;
  items: string[];
  shippingMethod?: ShippingMethod;
  couponCode?: string;
  producerCode?: string;
};

export type Order = {
  id: number;
  reference: string;
  placedAt: string;
  status: "confirmed" | "held";
  facility: {
    id: number;
    name: string;
    addressLines: string[];
    city: string;
    state: string;
    postalCode: string;
    country: string;
    phone: string;
    hours?: string;
    drawFeeCents: number;
    appointment?: { note: string; url?: string };
  };
  visitDate: string;
  currency: Currency;
  lines: QuoteLine[];
  totalCents: number;
  settlement: Quote["settlement"];
  card?: { brand?: string; last4?: string; method?: PaymentMethod };
  producerCodeLast4?: string;
  referralCode?: string;
};

export const money = (cents: number, currency: Currency) =>
  `${cents < 0 ? "-" : ""}${currency === "EUR" ? "€" : "$"}${(Math.abs(cents) / 100).toFixed(2)}`;

/** 'YYYY-MM-DD' as a readable date. Calendar dates carry no time zone. */
export const longDate = (date: string) =>
  new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

export const addressLine = (facility: Pick<Facility, "city" | "state" | "postalCode">) =>
  [facility.city, [facility.state, facility.postalCode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
