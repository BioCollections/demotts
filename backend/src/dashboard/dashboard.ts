import type { IsoDate } from '../common/dates';
import type { SiteId } from '../site/sites';

/*
 * What the talent dashboard shows (classic tdash.asp on both sites), as data.
 * The classic page reads all of it inline; here it comes from a
 * DashboardSource so the page can be developed against sample data.
 */

/** The three windows producers and agents choose from. */
export const CLEARANCE_DAYS = [7, 14, 30] as const;
export type ClearanceDays = (typeof CLEARANCE_DAYS)[number];

export interface ClearanceWindow {
  days: ClearanceDays;
  cleared: boolean;
  /** The clearing visit's draw date plus the window. Null when not cleared. */
  expiresOn: IsoDate | null;
  /** Which panels the clearing visit carried (the classic flag icons). */
  regions: ('us' | 'eu')[];
}

export interface Clearance {
  windows: ClearanceWindow[];
  /** What the 30-day clearance covers, e.g. GSP, CT/GC-SWABS, MGEN. */
  tags: string[];
}

/**
 * Where an order stands, in the classic page's own order of checks:
 *   ready               results can be opened
 *   unsuitable          the samples could not be tested
 *   in-testing          on a testing run
 *   collected           samples collected
 *   scanned             the order's QR code was scanned at the facility
 *   pending             nothing has happened yet
 *   refund-processing, refunded
 */
export type ResultState =
  | 'ready'
  | 'unsuitable'
  | 'in-testing'
  | 'collected'
  | 'scanned'
  | 'pending'
  | 'refund-processing'
  | 'refunded';

export interface ResultEntry {
  orderId: number;
  drawDate: IsoDate | null;
  /** GSP, CT/GC-URINE, COVID, CT/GC-SWABS, MGEN. Empty means individual tests. */
  panels: string[];
  state: ResultState;
  /** Lab time, 'YYYY-MM-DDTHH:mm'. Only with state scanned. */
  scannedAt?: string;
  /** FedEx tracking number of the samples. Only with state scanned. */
  trackingNumber?: string;
}

export type MhqStatus = 'valid' | 'expired' | 'none';

/** One person's record as the dashboard needs it (classic view vdp). */
export interface DashboardPerson {
  accountId: number;
  title: string;
  firstName: string;
  lastName: string;
  birthDate: IsoDate | null;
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
  /** Classic idcountry. Memberships are sold in 3 (US) and 46 (Canada) only. */
  countryId: number | null;
  phone: string;
  email: string;
  /** The account was activated with its code (classic dp.accactivated 1 or 2). */
  activated: boolean;
  /**
   * Medical History Questionnaire. `date` is when a valid one expires, or
   * when an expired one ran out.
   */
  mhq: { status: MhqStatus; date: IsoDate | null };
  /** Expiry of the government ID on file. Null: none on file, or unreadable. */
  governmentIdExpiresOn: IsoDate | null;
  /** The PHI authorization was given (classic dp.hipaadatetime). */
  phiAuthorized: boolean;
  /** The authorization was revoked (classic dp.hipaarevdatetime). */
  phiRevoked: boolean;
  phiRevokedOn: IsoDate | null;
  reminderDays: number;
  smsAlerts: boolean;
  photoOnResults: boolean;
  agent: { state: 'unspecified' | 'none' | 'named'; name?: string };
  /** TTS: every producer and agent, or only the ones the talent picked. */
  resultsVisibleTo: 'all' | 'selected';
  /** The person's own ambassador referral code, when one was issued. */
  referralCode: string | null;
  /** Profile picture: none, waiting for approval, approved (classic ttspicture). */
  picture: 'none' | 'review' | 'approved';
  /** Clear ID wallet pass (classic passkitstatus_tts / _ikms). */
  clearId: 'none' | 'requested' | 'ready' | 'installed';
}

export abstract class DashboardSource {
  /** False when no data source is configured: the dashboard answers 503. */
  abstract readonly available: boolean;
  /** False when the PHI authorization cannot be recorded here. */
  abstract readonly writable: boolean;

  abstract person(
    site: SiteId,
    accountId: number,
  ): Promise<DashboardPerson | null>;

  abstract clearance(accountId: number): Promise<Clearance>;

  /** The latest orders of this site, newest draw date first. */
  abstract results(site: SiteId, accountId: number): Promise<ResultEntry[]>;

  /** One order, only when it is this person's and this site's. */
  abstract result(
    site: SiteId,
    accountId: number,
    orderId: number,
  ): Promise<ResultEntry | null>;

  /** Records the PHI authorization. Does nothing when one is on file. */
  abstract authorizePhi(accountId: number, at: Date): Promise<void>;
}

/** Stands in when no source is configured. */
export class NoDashboardSource extends DashboardSource {
  readonly available = false;
  readonly writable = false;
  person(): Promise<DashboardPerson | null> {
    return Promise.resolve(null);
  }
  clearance(): Promise<Clearance> {
    return Promise.resolve({ windows: [], tags: [] });
  }
  results(): Promise<ResultEntry[]> {
    return Promise.resolve([]);
  }
  result(): Promise<ResultEntry | null> {
    return Promise.resolve(null);
  }
  authorizePhi(): Promise<void> {
    return Promise.reject(new Error('No dashboard data source is configured'));
  }
}
