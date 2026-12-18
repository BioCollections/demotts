import { readFileSync } from 'fs';
import { resolve } from 'path';
import { addDays, todayIn, type IsoDate } from '../common/dates';
import { SampleState } from '../common/sample-state';
import type { SiteId } from '../site/sites';
import {
  CLEARANCE_DAYS,
  DashboardSource,
  type Clearance,
  type DashboardPerson,
  type ResultEntry,
} from './dashboard';

/*
 * Sample dashboards for development (ORDER_DATA_DRIVER=memory), read from
 * DEV_DASHBOARD_DATA_FILE. Dates in the file are written as "days ago" so
 * the sample people stay cleared, or expired, whenever the file is used.
 */

type SeedPerson = Omit<
  DashboardPerson,
  'governmentIdExpiresOn' | 'mhq' | 'phiRevokedOn' | 'activated'
> & {
  /** Left out: activated. */
  activated?: boolean;
  /** Days from today; negative is already expired. Null: no ID on file. */
  governmentIdExpiresInDays: number | null;
  mhq: { status: DashboardPerson['mhq']['status']; inDays: number | null };
  phiRevokedDaysAgo?: number;
};

interface SeedClearance {
  accountId: number;
  /** The latest visit that carried the whole panel. */
  drawDaysAgo: number;
  regions: ('us' | 'eu')[];
  tags: string[];
  /** An unresolved abnormal result: not cleared whatever the visit says. */
  blocked?: boolean;
}

type SeedResult = Omit<ResultEntry, 'drawDate' | 'scannedAt'> & {
  accountId: number;
  site: SiteId;
  drawDaysAgo: number | null;
  /** Lab time of day the QR code was scanned, 'HH:mm'. */
  scannedAtTime?: string;
};

export interface DashboardSeed {
  people: SeedPerson[];
  clearance: SeedClearance[];
  results: SeedResult[];
}

export const EMPTY_DASHBOARD_SEED: DashboardSeed = {
  people: [],
  clearance: [],
  results: [],
};

export function loadDashboardSeed(file: string): DashboardSeed {
  const path = resolve(process.cwd(), file);
  const parsed = JSON.parse(
    readFileSync(path, 'utf8'),
  ) as Partial<DashboardSeed>;
  for (const key of Object.keys(
    EMPTY_DASHBOARD_SEED,
  ) as (keyof DashboardSeed)[]) {
    if (!Array.isArray(parsed[key])) {
      throw new Error(`${path}: "${key}" must be an array`);
    }
  }
  return parsed as DashboardSeed;
}

export class MemoryDashboard extends DashboardSource {
  readonly available = true;
  readonly writable = true;
  /** Authorizations given since the backend started. */
  private readonly authorized = new Set<number>();

  constructor(
    private readonly seed: DashboardSeed,
    private readonly timeZone: string,
    private readonly today: () => IsoDate = () => todayIn(timeZone),
    /** What the sample people did on the other pages since the start. */
    private readonly state: SampleState = new SampleState(),
  ) {
    super();
  }

  private ago(days: number | null | undefined): IsoDate | null {
    return typeof days === 'number' ? addDays(this.today(), -days) : null;
  }

  /**
   * Demo build: someone who signed up since the backend started. A new
   * account, as classic signup.asp leaves it: activated, with nothing else
   * on file yet (no questionnaire, ID, picture, results or authorization).
   */
  private signedUp(accountId: number): DashboardPerson | null {
    const person = this.state.signup(accountId);
    if (!person) return null;
    const done = this.state.get(accountId);
    const { agent, ...rest } = person;
    delete (rest as Partial<typeof person>).language;
    return {
      ...rest,
      activated: true,
      mhq: done.mhqValidUntil
        ? { status: 'valid', date: done.mhqValidUntil }
        : { status: 'none', date: null },
      governmentIdExpiresOn: done.governmentIdExpiresOn ?? null,
      phiAuthorized: this.authorized.has(accountId),
      phiRevoked: false,
      phiRevokedOn: null,
      reminderDays: 14,
      smsAlerts: false,
      photoOnResults: false,
      agent: agent ? { state: 'named', name: agent.name } : { state: 'none' },
      resultsVisibleTo: 'all',
      referralCode: null,
      picture: done.picture ?? 'none',
      clearId: done.clearId ?? 'none',
    };
  }

  person(_site: SiteId, accountId: number): Promise<DashboardPerson | null> {
    const found = this.seed.people.find(
      (person) => person.accountId === accountId,
    );
    if (!found) return Promise.resolve(this.signedUp(accountId));
    const {
      governmentIdExpiresInDays,
      mhq,
      phiRevokedDaysAgo,
      ...rest
    }: SeedPerson = found;
    const done = this.state.get(accountId);
    return Promise.resolve({
      ...rest,
      activated: (rest.activated ?? true) || done.activated === true,
      picture: done.picture ?? rest.picture,
      clearId: done.clearId ?? rest.clearId,
      phiAuthorized: rest.phiAuthorized || this.authorized.has(accountId),
      phiRevokedOn: rest.phiRevoked ? this.ago(phiRevokedDaysAgo) : null,
      governmentIdExpiresOn:
        done.governmentIdExpiresOn ??
        (governmentIdExpiresInDays === null
          ? null
          : addDays(this.today(), governmentIdExpiresInDays)),
      mhq: done.mhqValidUntil
        ? { status: 'valid', date: done.mhqValidUntil }
        : {
            status: mhq.status,
            date:
              mhq.inDays === null ? null : addDays(this.today(), mhq.inDays),
          },
    });
  }

  clearance(accountId: number): Promise<Clearance> {
    const found = this.seed.clearance.find(
      (entry) => entry.accountId === accountId,
    );
    const draw = found && !found.blocked ? this.ago(found.drawDaysAgo) : null;
    const windows = CLEARANCE_DAYS.map((days) => {
      const cleared = !!found && !!draw && found.drawDaysAgo <= days;
      return {
        days,
        cleared,
        expiresOn: cleared && draw ? addDays(draw, days) : null,
        regions: cleared && found ? found.regions : [],
      };
    });
    const thirty = windows.find((window) => window.days === 30);
    return Promise.resolve({
      windows,
      tags: thirty?.cleared && found ? found.tags : [],
    });
  }

  private entry(result: SeedResult): ResultEntry {
    const { drawDaysAgo, scannedAtTime, ...rest } = result;
    const entry: ResultEntry & { accountId?: number; site?: SiteId } = {
      ...rest,
      drawDate: this.ago(drawDaysAgo),
      ...(scannedAtTime
        ? { scannedAt: `${this.today()}T${scannedAtTime}` }
        : {}),
    };
    delete entry.accountId;
    delete entry.site;
    return entry;
  }

  results(site: SiteId, accountId: number): Promise<ResultEntry[]> {
    return Promise.resolve(
      this.seed.results
        .filter(
          (result) => result.accountId === accountId && result.site === site,
        )
        .map((result) => this.entry(result))
        .sort((a, b) => (b.drawDate ?? '').localeCompare(a.drawDate ?? ''))
        .slice(0, 8),
    );
  }

  result(
    site: SiteId,
    accountId: number,
    orderId: number,
  ): Promise<ResultEntry | null> {
    const found = this.seed.results.find(
      (result) =>
        result.accountId === accountId &&
        result.site === site &&
        result.orderId === orderId,
    );
    return Promise.resolve(found ? this.entry(found) : null);
  }

  authorizePhi(accountId: number): Promise<void> {
    this.authorized.add(accountId);
    return Promise.resolve();
  }
}
