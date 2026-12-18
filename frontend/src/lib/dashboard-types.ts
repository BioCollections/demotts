/** What GET /api/dashboard answers (backend/src/dashboard/dashboard.service.ts). */

export type ClearanceWindow = {
  days: 7 | 14 | 30;
  cleared: boolean;
  expiresOn: string | null;
  regions: ("us" | "eu")[];
};

export type ResultState =
  | "ready"
  | "unsuitable"
  | "in-testing"
  | "collected"
  | "scanned"
  | "pending"
  | "refund-processing"
  | "refunded";

export type ResultEntry = {
  orderId: number;
  drawDate: string | null;
  panels: string[];
  state: ResultState;
  scannedAt?: string;
  trackingNumber?: string;
};

export type DashboardPerson = {
  accountId: number;
  title: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  sex: string;
  stageNames: string[];
  twitter: string | null;
  address: {
    lines: string[];
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  phone: string;
  email: string;
  /** False until the account is activated with its code (classic accact.asp). */
  activated: boolean;
  mhq: { status: "valid" | "expired" | "none"; date: string | null };
  governmentIdExpiresOn: string | null;
  phiRevokedOn: string | null;
  reminderDays: number;
  smsAlerts: boolean;
  photoOnResults: boolean;
  agent: { state: "unspecified" | "none" | "named"; name?: string };
  resultsVisibleTo: "all" | "selected";
  referralCode: string | null;
  picture: "none" | "review" | "approved";
  clearId: "none" | "requested" | "ready" | "installed";
};

export type PhiAuthorizationText = {
  title: string;
  paragraphs: string[];
  noticeTitle: string;
  notice: string[];
  revocationTitle: string;
  revocation: string[];
};

export type MembershipState =
  | "join"
  | "covered"
  | "not-covered"
  | "retry"
  | "unknown"
  | "not-offered";

/**
 * What has to be done before a test can be ordered. Nothing else on the
 * account waits for these.
 */
export type DashboardNeed = "activation" | "mhq" | "mhq-expired" | "government-id";

export type DashboardView = {
  person: DashboardPerson;
  phi: "authorized" | "needed" | "revoked";
  phiAuthorization?: PhiAuthorizationText;
  canAuthorize: boolean;
  needs: DashboardNeed[];
  clearance: { windows: ClearanceWindow[]; tags: string[] } | null;
  results: ResultEntry[];
  membership: { state: MembershipState; planName?: string };
  reports: boolean;
};

/** "Dec 17, 2026": the month spelled, so it reads the same in every country. */
export const shortDate = (date: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

/** Lab wall-clock time 'YYYY-MM-DDTHH:mm' as "Dec 17, 2026, 9:42 AM". */
export const labTime = (stamp: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(`${stamp}:00Z`));
