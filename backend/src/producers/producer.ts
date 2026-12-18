import type { IsoDate } from '../common/dates';
import type { ClearanceWindow, ResultEntry } from '../dashboard/dashboard';

/*
 * What the Producer/Agent dashboard shows and does (classic pdash.asp and the
 * pages it links to on talenttestingservice.com), as data. The classic pages
 * read all of it inline; here it comes from a ProducerSource so the pages can
 * be developed against sample data.
 *
 * A producer or agent is a user (classic `users`, read through `vproducer`)
 * who belongs to a company (`idclientcompany`). Testing credits and the agency
 * lists belong to the company; searches and views are logged per user.
 */

export interface ProducerProfile {
  /** Classic users.iduser. */
  userId: number;
  /** Classic idclientcompany: the company credits and agency lists belong to. */
  companyId: number;
  title: string;
  firstName: string;
  lastName: string;
  company: string;
  addressLines: string[];
  phone: string;
  fax: string;
  email: string;
  /** What the card form starts with when buying credits. */
  billing: { address: string; city: string; state: string };
  /** May open results that are still preliminary (classic status3access). */
  preliminaryResults: boolean;
  /** May use the site from any country (classic users.globalip). */
  anyCountry: boolean;
  /**
   * The agency talents pick as their agent of record (classic vctaccept with
   * idctaccepttype 1, for the company). Null for a company that is not one.
   */
  agencyId: number | null;
}

export interface ProducerCounts {
  /** Unused credit codes this user bought. */
  creditsAvailable: number;
  /** Orders this user placed for talents (classic ct.pa_iduser). */
  testsOrdered: number;
  /** Talents who chose the agency and ordered in the last six months. */
  agencyTalents: number;
  /** Their orders of the last six months that are still on their way. */
  agencyQueued: number;
}

/** One line of the search, and of "recent searches". */
export interface TalentMatch {
  id: number;
  title: string;
  firstName: string;
  lastName: string;
  birthDate: IsoDate | null;
  stageNames: string[];
}

/** The person a producer looked up, as pdash.asp shows them. */
export interface TalentCard extends TalentMatch {
  crew: boolean;
  /** Crew members have a nickname instead of stage names. */
  nickname: string;
  /**
   * The person lets this producer see their status and results: they show
   * them to every producer, picked this one, have this company as their
   * agency, or named one of the company's venues on an order.
   */
  visible: boolean;
}

/** Classic ttspc.paneltype of a testing credit. */
export type CreditPanel = 2 | 3 | 4 | 5 | 6 | 7;

export type CreditState =
  | 'available'
  | 'expired'
  /** Redeemed on an order whose samples have not reached the lab. */
  | 'used-awaiting-samples'
  | 'used'
  /** Withdrawn by staff (any other classic status). */
  | 'unavailable';

export interface Credit {
  id: number;
  panel: CreditPanel;
  /** The sixteen digits the talent types on the order page. */
  code: string;
  purchasedBy: string;
  /** Lab time, 'YYYY-MM-DDTHH:mm', or null when the row has none. */
  purchasedAt: string | null;
  transactionId: string;
  state: CreditState;
  /** A complimentary code: listed, but not counted as an available credit. */
  free: boolean;
  usedBy?: {
    talentId: number;
    firstName: string;
    lastName: string;
    at: string | null;
  };
}

/** What a credit purchase writes, once the payment is approved. */
export interface CreditPurchase {
  userId: number;
  /** How many of each panel type. */
  quantities: { panel: CreditPanel; quantity: number }[];
  /** The whole payment: classic writes it on every code of the purchase. */
  amountCents: number;
  transactionId: string;
  cardBrand?: string;
  cardLast4?: string;
  payerFirstName: string;
  payerLastName: string;
  at: Date;
}

/** An order the producer placed for a talent (classic testingpurchases.asp). */
export interface OrderedTest {
  orderId: number;
  orderedOn: IsoDate | null;
  talentId: number;
  firstName: string;
  lastName: string;
  drawDate: IsoDate | null;
  facility: string;
  transactionId: string;
  paymentMethod: string;
  shippingMethod: string;
  trackingNumber: string;
  tests: string[];
  status: string;
}

/** One talent of the agency (classic agentlist.asp). */
export interface AgencyTalent {
  id: number;
  firstName: string;
  lastName: string;
  stageNames: string[];
  /** Cleared or not for 7, 14 and 30 days, by the talent dashboard's own rule. */
  windows: ClearanceWindow[];
  /**
   * The newest order with results. Left out, as classic does, while the
   * person has an unresolved abnormal result.
   */
  latest: { orderId: number; drawDate: IsoDate | null } | null;
}

export type QueueState = 'in-testing' | 'collected' | 'scanned' | 'pending';

/** An order of one of the agency's talents that has no results yet (agentqlist.asp). */
export interface QueuedOrder {
  orderId: number;
  talentId: number;
  firstName: string;
  lastName: string;
  stageNames: string[];
  /** Lab time, 'YYYY-MM-DDTHH:mm'. */
  createdAt: string | null;
  facility: string;
  state: QueueState;
  scannedAt?: string;
  trackingNumber?: string;
}

/** One search, as classic ttslogsearch keeps it. */
export interface SearchLogEntry {
  userId: number;
  query: string;
  ip: string;
  userAgent: string;
  referer: string;
  at: Date;
}

/** Where an address on the internet is (classic ttslogip). */
export interface IpLocation {
  ip: string;
  country: string;
  region: string;
  city: string;
  postalCode: string;
  latitude: string;
  longitude: string;
}

/** Classic weekday numbers: 1 is Sunday, 7 is Saturday. */
export type ReportDay = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export abstract class ProducerSource {
  /** False when no data source is configured: the dashboard answers 503. */
  abstract readonly available: boolean;
  /** False when nothing can be changed here (a read-only database). */
  abstract readonly writable: boolean;

  abstract profile(userId: number): Promise<ProducerProfile | null>;
  abstract counts(profile: ProducerProfile): Promise<ProducerCounts>;
  /** The sign-in before the current one, as text for the page. */
  abstract previousSignIn(
    userId: number,
  ): Promise<{ at: string; ip: string } | null>;

  /** People who match and whom this producer may see. */
  abstract search(
    profile: ProducerProfile,
    query: string,
  ): Promise<TalentMatch[]>;
  /** The fifteen people this producer opened last, by name. */
  abstract recent(userId: number): Promise<TalentMatch[]>;
  abstract talent(
    profile: ProducerProfile,
    talentId: number,
  ): Promise<TalentCard | null>;
  /** The person's latest orders, as far as a producer may see them. */
  abstract talentResults(
    profile: ProducerProfile,
    talentId: number,
  ): Promise<ResultEntry[]>;

  /** One order of the person, when a producer may see it. */
  abstract talentResult(
    profile: ProducerProfile,
    talentId: number,
    orderId: number,
  ): Promise<ResultEntry | null>;

  /* Audit and protection. None of these may fail the request they are part of. */
  abstract logSearch(entry: SearchLogEntry): Promise<void>;
  abstract logView(userId: number, talentId: number, at: Date): Promise<void>;
  /** True when this user has been seen at this address before. */
  abstract knownAddress(userId: number, ip: string): Promise<boolean>;
  abstract rememberAddress(
    userId: number,
    location: IpLocation,
    at: Date,
  ): Promise<void>;
  /** Stops the account from signing in (classic users.logindisabled). */
  abstract disable(userId: number, ip: string, at: Date): Promise<void>;

  /* Testing credits. */
  abstract credits(profile: ProducerProfile): Promise<Credit[]>;
  /** Creates the codes of a paid purchase, all or none, and returns them. */
  abstract addCredits(purchase: CreditPurchase): Promise<string[]>;

  abstract testsOrdered(userId: number): Promise<OrderedTest[]>;

  /* The agency's talents. */
  abstract agencyTalents(agencyId: number): Promise<AgencyTalent[]>;
  abstract agencyQueue(agencyId: number): Promise<QueuedOrder[]>;
  /** Takes the agency off a talent's profile. False when it was not theirs. */
  abstract removeFromAgency(
    agencyId: number,
    talentId: number,
  ): Promise<boolean>;

  /* The days the Talent Status Report is emailed to the agency. */
  abstract reportDays(agencyId: number): Promise<ReportDay[]>;
  abstract setReportDays(agencyId: number, days: ReportDay[]): Promise<void>;
}

const none = () =>
  Promise.reject(new Error('No producer data source is configured'));

/** Stands in when no source is configured. */
export class NoProducerSource extends ProducerSource {
  readonly available = false;
  readonly writable = false;
  profile(): Promise<ProducerProfile | null> {
    return Promise.resolve(null);
  }
  counts(): Promise<ProducerCounts> {
    return none();
  }
  previousSignIn(): Promise<null> {
    return Promise.resolve(null);
  }
  search(): Promise<TalentMatch[]> {
    return none();
  }
  recent(): Promise<TalentMatch[]> {
    return none();
  }
  talent(): Promise<TalentCard | null> {
    return none();
  }
  talentResults(): Promise<ResultEntry[]> {
    return none();
  }
  talentResult(): Promise<ResultEntry | null> {
    return none();
  }
  logSearch(): Promise<void> {
    return Promise.resolve();
  }
  logView(): Promise<void> {
    return Promise.resolve();
  }
  knownAddress(): Promise<boolean> {
    return Promise.resolve(true);
  }
  rememberAddress(): Promise<void> {
    return Promise.resolve();
  }
  disable(): Promise<void> {
    return Promise.resolve();
  }
  credits(): Promise<Credit[]> {
    return none();
  }
  addCredits(): Promise<string[]> {
    return none();
  }
  testsOrdered(): Promise<OrderedTest[]> {
    return none();
  }
  agencyTalents(): Promise<AgencyTalent[]> {
    return none();
  }
  agencyQueue(): Promise<QueuedOrder[]> {
    return none();
  }
  removeFromAgency(): Promise<boolean> {
    return none();
  }
  reportDays(): Promise<ReportDay[]> {
    return none();
  }
  setReportDays(): Promise<void> {
    return none();
  }
}
