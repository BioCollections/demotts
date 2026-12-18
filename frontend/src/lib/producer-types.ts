/** What /api/producer/* answers (backend/src/producers/producers.service.ts). */

import type { ClearanceWindow, ResultEntry } from "./dashboard-types";
import type { Billing, BrowserPayment } from "./payments";

export type TalentMatch = {
  id: number;
  title: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  stageNames: string[];
};

export type ProducerDashboardView = {
  profile: {
    title: string;
    firstName: string;
    lastName: string;
    company: string;
    addressLines: string[];
    phone: string;
    fax: string;
    email: string;
  };
  previousSignIn: { at: string; ip: string } | null;
  counts: {
    creditsAvailable: number;
    testsOrdered: number;
    agencyTalents: number;
    agencyQueued: number;
  };
  agency: boolean;
  recent: TalentMatch[];
  searchMinLength: number;
};

export type TalentView = {
  talent: TalentMatch & { crew: boolean; nickname: string };
  clearance: { windows: ClearanceWindow[]; tags: string[] } | null;
  results: ResultEntry[];
  reports: boolean;
};

export type CreditState =
  | "available"
  | "expired"
  | "used-awaiting-samples"
  | "used"
  | "unavailable";

export type Credit = {
  id: number;
  panel: number;
  code: string;
  purchasedBy: string;
  purchasedAt: string | null;
  transactionId: string;
  state: CreditState;
  free: boolean;
  usedBy?: { talentId: number; firstName: string; lastName: string; at: string | null };
};

export type CreditsView = {
  totals: { panel: number; name: string; available: number; used: number }[];
  credits: Credit[];
  canBuy: boolean;
};

export type CreditProduct = { panel: number; name: string; short: string; priceCents: number };

export type CreditOptionsView = {
  products: CreditProduct[];
  maxPerPanel: number;
  currency: "USD";
  payment: BrowserPayment;
  billing: Billing;
  email: string;
};

export type CreditPurchaseView = {
  transactionId: string;
  totalCents: number;
  count: number;
  lines: { panel: number; name: string; quantity: number; unitCents: number; totalCents: number }[];
  codes: string[];
};

export type OrderedTest = {
  orderId: number;
  orderedOn: string | null;
  talentId: number;
  firstName: string;
  lastName: string;
  drawDate: string | null;
  facility: string;
  transactionId: string;
  paymentMethod: string;
  shippingMethod: string;
  trackingNumber: string;
  tests: string[];
  status: string;
};

export type AgencyTalent = {
  id: number;
  firstName: string;
  lastName: string;
  stageNames: string[];
  windows: ClearanceWindow[];
  latest: { orderId: number; drawDate: string | null } | null;
};

export type AgencyView = { talents: AgencyTalent[]; reports: boolean; canRemove: boolean };

export type QueuedOrder = {
  orderId: number;
  talentId: number;
  firstName: string;
  lastName: string;
  stageNames: string[];
  createdAt: string | null;
  facility: string;
  state: "in-testing" | "collected" | "scanned" | "pending";
  scannedAt?: string;
  trackingNumber?: string;
};

export type ReportScheduleView = { days: number[]; canChange: boolean };

/** "7105-4202-7742-5504": the way the code is read out and typed. */
export const creditCode = (code: string) => code.match(/.{1,4}/g)?.join("-") ?? code;

export const fullName = (person: { title?: string; firstName: string; lastName: string }) =>
  [person.title, person.firstName, person.lastName].filter(Boolean).join(" ");

export const fedexTracking = (trackingNumber: string) =>
  `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(trackingNumber)}`;
