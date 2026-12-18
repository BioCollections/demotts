import { readFileSync } from 'fs';
import { resolve } from 'path';
import { addDays, todayIn, type IsoDate } from '../common/dates';
import type { DashboardSource, ResultEntry } from '../dashboard/dashboard';
import { newCreditCode } from './credits';
import {
  ProducerSource,
  type AgencyTalent,
  type Credit,
  type CreditPanel,
  type CreditPurchase,
  type CreditState,
  type IpLocation,
  type OrderedTest,
  type ProducerCounts,
  type ProducerProfile,
  type QueuedOrder,
  type QueueState,
  type ReportDay,
  type SearchLogEntry,
  type TalentCard,
  type TalentMatch,
} from './producer';
import { readSearch } from './search';

/*
 * Sample producers for development (ORDER_DATA_DRIVER=memory), read from
 * DEV_PRODUCER_DATA_FILE. The people are the invented ones of the other
 * sample files. Dates are written as "days ago" so the lists never go stale.
 * Everything a producer does here is forgotten when the backend restarts.
 */

type SeedProducer = ProducerProfile & {
  previousSignIn?: { daysAgo: number; time: string; ip: string };
};

interface SeedTalent {
  id: number;
  title: string;
  firstName: string;
  lastName: string;
  birthDate: IsoDate | null;
  stageNames: string[];
  crew: boolean;
  nickname: string;
  /** Every producer and agent, or only the ones in `pickedBy`. */
  visibleTo: 'all' | 'selected';
  /** Producers (user ids) the person picked. */
  pickedBy: number[];
  /** The agency on the person's profile, if any. */
  agencyId: number | null;
  /** Companies that own a venue the person named on an order. */
  venueCompanies: number[];
}

type SeedResult = Omit<ResultEntry, 'drawDate' | 'scannedAt'> & {
  talentId: number;
  drawDaysAgo: number | null;
  scannedAtTime?: string;
  /** Results that are not final yet: only some producers may open them. */
  preliminary?: boolean;
};

interface SeedCredit {
  id: number;
  companyId: number;
  userId: number;
  panel: CreditPanel;
  code: string;
  purchasedBy: string;
  purchasedDaysAgo: number;
  purchasedTime: string;
  transactionId: string;
  state: CreditState;
  free?: boolean;
  usedBy?: {
    talentId: number;
    firstName: string;
    lastName: string;
    daysAgo: number;
    time: string;
  };
}

type SeedOrderedTest = Omit<OrderedTest, 'orderedOn' | 'drawDate'> & {
  userId: number;
  orderedDaysAgo: number;
  drawDaysAgo: number | null;
};

interface SeedQueued {
  orderId: number;
  talentId: number;
  createdDaysAgo: number;
  createdTime: string;
  facility: string;
  state: QueueState;
  scannedAtTime?: string;
  trackingNumber?: string;
}

export interface ProducerSeed {
  producers: SeedProducer[];
  talents: SeedTalent[];
  results: SeedResult[];
  credits: SeedCredit[];
  testsOrdered: SeedOrderedTest[];
  queue: SeedQueued[];
  recent: { userId: number; talentId: number }[];
  reportDays: { agencyId: number; days: ReportDay[] }[];
}

export const EMPTY_PRODUCER_SEED: ProducerSeed = {
  producers: [],
  talents: [],
  results: [],
  credits: [],
  testsOrdered: [],
  queue: [],
  recent: [],
  reportDays: [],
};

export function loadProducerSeed(file: string): ProducerSeed {
  const path = resolve(process.cwd(), file);
  const parsed = JSON.parse(
    readFileSync(path, 'utf8'),
  ) as Partial<ProducerSeed>;
  for (const key of Object.keys(
    EMPTY_PRODUCER_SEED,
  ) as (keyof ProducerSeed)[]) {
    if (!Array.isArray(parsed[key])) {
      throw new Error(`${path}: "${key}" must be an array`);
    }
  }
  return parsed as ProducerSeed;
}

/** States a producer never sees an order in (classic pdash.asp 796). */
const HIDDEN_STATES = ['unsuitable', 'refund-processing', 'refunded'];
const LATEST_RESULTS = 8;
const RECENT = 15;

const byName = (a: TalentMatch, b: TalentMatch) =>
  a.lastName.localeCompare(b.lastName) ||
  a.firstName.localeCompare(b.firstName);

export class MemoryProducers extends ProducerSource {
  readonly available = true;
  readonly writable = true;

  /* Kept for the tests, and so a sample producer's actions show on the pages. */
  readonly searches: SearchLogEntry[] = [];
  readonly views: { userId: number; talentId: number; at: Date }[] = [];
  readonly addresses: { userId: number; location: IpLocation }[] = [];
  readonly disabled = new Set<number>();
  private readonly bought: Credit[] = [];
  private readonly boughtFor = new Map<number, number>();
  private readonly removed = new Set<string>();
  private readonly schedules = new Map<number, ReportDay[]>();
  private nextCreditId = 990001;

  /**
   * @param dashboard the sample talent dashboard, whose results and status
   *   are shown here too, so both dashboards tell the same story
   */
  constructor(
    private readonly seed: ProducerSeed,
    private readonly timeZone: string,
    private readonly dashboard: Pick<
      DashboardSource,
      'results' | 'clearance'
    > | null = null,
    private readonly today: () => IsoDate = () => todayIn(timeZone),
  ) {
    super();
  }

  /** Producers and agents only exist on Talent Testing Service. */
  private otherResults(talentId: number): Promise<ResultEntry[]> {
    return this.dashboard?.results('tts', talentId) ?? Promise.resolve([]);
  }

  private ago(days: number | null | undefined): IsoDate | null {
    return typeof days === 'number' ? addDays(this.today(), -days) : null;
  }

  private at(days: number, time: string): string {
    return `${addDays(this.today(), -days)}T${time}`;
  }

  profile(userId: number): Promise<ProducerProfile | null> {
    const found = this.seed.producers.find((each) => each.userId === userId);
    if (!found || this.disabled.has(userId)) return Promise.resolve(null);
    const { previousSignIn, ...profile }: SeedProducer = found;
    void previousSignIn;
    return Promise.resolve(profile);
  }

  previousSignIn(userId: number): Promise<{ at: string; ip: string } | null> {
    const seen = this.seed.producers.find(
      (each) => each.userId === userId,
    )?.previousSignIn;
    return Promise.resolve(
      seen ? { at: this.at(seen.daysAgo, seen.time), ip: seen.ip } : null,
    );
  }

  private agencyPeople(agencyId: number): SeedTalent[] {
    return this.seed.talents.filter(
      (talent) =>
        talent.agencyId === agencyId &&
        !this.removed.has(`${agencyId}:${talent.id}`),
    );
  }

  async counts(profile: ProducerProfile): Promise<ProducerCounts> {
    const credits = await this.credits(profile);
    const agency = profile.agencyId;
    return {
      creditsAvailable: credits.filter((credit) => credit.state === 'available')
        .length,
      testsOrdered: this.seed.testsOrdered.filter(
        (test) => test.userId === profile.userId,
      ).length,
      agencyTalents: agency === null ? 0 : this.agencyPeople(agency).length,
      agencyQueued:
        agency === null
          ? 0
          : new Set(
              (await this.agencyQueue(agency)).map((each) => each.talentId),
            ).size,
    };
  }

  private visible(profile: ProducerProfile, talent: SeedTalent): boolean {
    return (
      talent.visibleTo === 'all' ||
      talent.pickedBy.includes(profile.userId) ||
      (talent.agencyId !== null &&
        talent.agencyId === profile.agencyId &&
        !this.removed.has(`${talent.agencyId}:${talent.id}`)) ||
      talent.venueCompanies.includes(profile.companyId)
    );
  }

  private match(talent: SeedTalent): TalentMatch {
    return {
      id: talent.id,
      title: talent.title,
      firstName: talent.firstName,
      lastName: talent.lastName,
      birthDate: talent.birthDate,
      stageNames: talent.stageNames,
    };
  }

  search(profile: ProducerProfile, query: string): Promise<TalentMatch[]> {
    const term = readSearch(query);
    if (!term) return Promise.resolve([]);
    const starts = (value: string, text: string) =>
      value.toLowerCase().startsWith(text.toLowerCase());
    // The classic "date of birth + initials" key, e.g. 19940318DR.
    const key = (talent: SeedTalent) =>
      `${(talent.birthDate ?? '').replace(/-/g, '')}${talent.firstName.charAt(0)}${talent.lastName.charAt(0)}`;
    return Promise.resolve(
      this.seed.talents
        .filter((talent) => this.visible(profile, talent))
        .filter((talent) => {
          if (term.kind === 'birth-date') return talent.birthDate === term.date;
          if (term.kind === 'number') {
            return (
              String(talent.id).startsWith(term.text) ||
              starts(key(talent), term.text)
            );
          }
          return [
            talent.firstName,
            talent.lastName,
            ...talent.stageNames,
            key(talent),
          ].some((value) => starts(value, term.text));
        })
        .sort((a, b) => a.id - b.id)
        .map((talent) => this.match(talent)),
    );
  }

  recent(userId: number): Promise<TalentMatch[]> {
    const ids: number[] = [];
    const add = (talentId: number) => {
      if (!ids.includes(talentId)) ids.push(talentId);
    };
    [...this.views]
      .reverse()
      .filter((view) => view.userId === userId)
      .forEach((view) => add(view.talentId));
    this.seed.recent
      .filter((entry) => entry.userId === userId)
      .forEach((entry) => add(entry.talentId));
    return Promise.resolve(
      ids
        .slice(0, RECENT)
        .map((id) => this.seed.talents.find((talent) => talent.id === id))
        .filter((talent): talent is SeedTalent => !!talent)
        .map((talent) => this.match(talent))
        .sort(byName),
    );
  }

  talent(
    profile: ProducerProfile,
    talentId: number,
  ): Promise<TalentCard | null> {
    const found = this.seed.talents.find((talent) => talent.id === talentId);
    if (!found) return Promise.resolve(null);
    return Promise.resolve({
      ...this.match(found),
      crew: found.crew,
      nickname: found.nickname,
      visible: this.visible(profile, found),
    });
  }

  private own(talentId: number, preliminary: boolean): ResultEntry[] {
    return this.seed.results
      .filter((result) => result.talentId === talentId)
      .filter((result) => preliminary || !result.preliminary)
      .map(
        ({ drawDaysAgo, scannedAtTime, panels, state, orderId, ...rest }) => ({
          orderId,
          drawDate: this.ago(drawDaysAgo),
          panels,
          state,
          ...(scannedAtTime
            ? { scannedAt: `${this.today()}T${scannedAtTime}` }
            : {}),
          ...(rest.trackingNumber
            ? { trackingNumber: rest.trackingNumber }
            : {}),
        }),
      );
  }

  private async allResults(
    profile: ProducerProfile,
    talentId: number,
  ): Promise<ResultEntry[]> {
    const own = this.own(talentId, profile.preliminaryResults);
    const others = (await this.otherResults(talentId)).filter(
      (result) => !own.some((each) => each.orderId === result.orderId),
    );
    return [...own, ...others]
      .filter((result) => !HIDDEN_STATES.includes(result.state))
      .sort((a, b) => (b.drawDate ?? '').localeCompare(a.drawDate ?? ''));
  }

  async talentResults(
    profile: ProducerProfile,
    talentId: number,
  ): Promise<ResultEntry[]> {
    return (await this.allResults(profile, talentId)).slice(0, LATEST_RESULTS);
  }

  async talentResult(
    profile: ProducerProfile,
    talentId: number,
    orderId: number,
  ): Promise<ResultEntry | null> {
    return (
      (await this.allResults(profile, talentId)).find(
        (result) => result.orderId === orderId,
      ) ?? null
    );
  }

  logSearch(entry: SearchLogEntry): Promise<void> {
    this.searches.push(entry);
    return Promise.resolve();
  }

  logView(userId: number, talentId: number, at: Date): Promise<void> {
    this.views.push({ userId, talentId, at });
    return Promise.resolve();
  }

  knownAddress(userId: number, ip: string): Promise<boolean> {
    return Promise.resolve(
      this.addresses.some(
        (each) => each.userId === userId && each.location.ip === ip,
      ),
    );
  }

  rememberAddress(userId: number, location: IpLocation): Promise<void> {
    this.addresses.push({ userId, location });
    return Promise.resolve();
  }

  disable(userId: number): Promise<void> {
    this.disabled.add(userId);
    return Promise.resolve();
  }

  credits(profile: ProducerProfile): Promise<Credit[]> {
    const seeded = this.seed.credits
      .filter((credit) => credit.companyId === profile.companyId)
      .map(
        ({
          companyId,
          userId,
          purchasedDaysAgo,
          purchasedTime,
          usedBy,
          free,
          ...credit
        }): Credit => {
          void companyId;
          void userId;
          return {
            ...credit,
            free: free === true,
            purchasedAt: this.at(purchasedDaysAgo, purchasedTime),
            ...(usedBy
              ? {
                  usedBy: {
                    talentId: usedBy.talentId,
                    firstName: usedBy.firstName,
                    lastName: usedBy.lastName,
                    at: this.at(usedBy.daysAgo, usedBy.time),
                  },
                }
              : {}),
          };
        },
      );
    const bought = this.bought.filter(
      (credit) => this.boughtFor.get(credit.id) === profile.companyId,
    );
    const order: CreditState[] = [
      'available',
      'expired',
      'used-awaiting-samples',
      'used',
    ];
    return Promise.resolve(
      [...bought, ...seeded].sort(
        (a, b) =>
          order.indexOf(a.state) - order.indexOf(b.state) || b.id - a.id,
      ),
    );
  }

  addCredits(purchase: CreditPurchase): Promise<string[]> {
    const buyer = this.seed.producers.find(
      (each) => each.userId === purchase.userId,
    );
    if (!buyer) return Promise.reject(new Error('Unknown producer'));
    const taken = new Set(
      [...this.seed.credits, ...this.bought].map((credit) => credit.code),
    );
    const now = new Intl.DateTimeFormat('sv-SE', {
      timeZone: this.timeZone,
      dateStyle: 'short',
      timeStyle: 'short',
    })
      .format(purchase.at)
      .replace(' ', 'T');
    const codes: string[] = [];
    for (const { panel, quantity } of purchase.quantities) {
      for (let made = 0; made < quantity; made += 1) {
        let code = newCreditCode();
        while (taken.has(code)) code = newCreditCode();
        taken.add(code);
        codes.push(code);
        const id = this.nextCreditId;
        this.nextCreditId += 1;
        this.bought.push({
          id,
          panel,
          code,
          purchasedBy: buyer.email,
          purchasedAt: now,
          transactionId: purchase.transactionId,
          state: 'available',
          free: false,
        });
        this.boughtFor.set(id, buyer.companyId);
      }
    }
    return Promise.resolve(codes);
  }

  testsOrdered(userId: number): Promise<OrderedTest[]> {
    return Promise.resolve(
      this.seed.testsOrdered
        .filter((test) => test.userId === userId)
        .map(({ userId: owner, orderedDaysAgo, drawDaysAgo, ...test }) => {
          void owner;
          return {
            ...test,
            orderedOn: this.ago(orderedDaysAgo),
            drawDate: this.ago(drawDaysAgo),
          };
        })
        .sort((a, b) => b.orderId - a.orderId),
    );
  }

  async agencyTalents(agencyId: number): Promise<AgencyTalent[]> {
    const people = this.agencyPeople(agencyId);
    const lists = await Promise.all(
      people.map(async (talent) => {
        const results = [
          ...this.own(talent.id, false),
          ...(await this.otherResults(talent.id)),
        ]
          .filter((result) => result.state === 'ready')
          .sort((a, b) => (b.drawDate ?? '').localeCompare(a.drawDate ?? ''));
        const clearance = await this.dashboard?.clearance(talent.id);
        return {
          id: talent.id,
          firstName: talent.firstName,
          lastName: talent.lastName,
          stageNames: talent.stageNames,
          windows: clearance?.windows ?? [],
          latest: results[0]
            ? { orderId: results[0].orderId, drawDate: results[0].drawDate }
            : null,
        };
      }),
    );
    return lists.sort(
      (a, b) =>
        a.lastName.localeCompare(b.lastName) ||
        a.firstName.localeCompare(b.firstName),
    );
  }

  agencyQueue(agencyId: number): Promise<QueuedOrder[]> {
    const people = this.agencyPeople(agencyId);
    return Promise.resolve(
      this.seed.queue
        .map((entry): QueuedOrder | null => {
          const talent = people.find((each) => each.id === entry.talentId);
          if (!talent) return null;
          return {
            orderId: entry.orderId,
            talentId: talent.id,
            firstName: talent.firstName,
            lastName: talent.lastName,
            stageNames: talent.stageNames,
            createdAt: this.at(entry.createdDaysAgo, entry.createdTime),
            facility: entry.facility,
            state: entry.state,
            ...(entry.scannedAtTime
              ? { scannedAt: `${this.today()}T${entry.scannedAtTime}` }
              : {}),
            ...(entry.trackingNumber
              ? { trackingNumber: entry.trackingNumber }
              : {}),
          };
        })
        .filter((entry): entry is QueuedOrder => !!entry)
        .sort(
          (a, b) =>
            a.lastName.localeCompare(b.lastName) ||
            a.firstName.localeCompare(b.firstName),
        ),
    );
  }

  removeFromAgency(agencyId: number, talentId: number): Promise<boolean> {
    const mine = this.agencyPeople(agencyId).some(
      (talent) => talent.id === talentId,
    );
    if (mine) this.removed.add(`${agencyId}:${talentId}`);
    return Promise.resolve(mine);
  }

  reportDays(agencyId: number): Promise<ReportDay[]> {
    return Promise.resolve(
      this.schedules.get(agencyId) ??
        this.seed.reportDays.find((each) => each.agencyId === agencyId)?.days ??
        [],
    );
  }

  setReportDays(agencyId: number, days: ReportDay[]): Promise<void> {
    this.schedules.set(agencyId, [...days].sort());
    return Promise.resolve();
  }
}
