import { readFileSync } from 'fs';
import { resolve } from 'path';
import type { IsoDate } from '../common/dates';
import { SampleState } from '../common/sample-state';
import {
  FacilityDirectory,
  HolidayCalendar,
  type Facility,
  type Holiday,
  type Region,
} from '../facilities/facility';
import type { SiteId } from '../site/sites';
import { OrderStore, type NewOrder, type Order } from './order';
import {
  CouponBook,
  DiscountRules,
  Memberships,
  OrderProfiles,
  ProducerCodes,
  type Agent,
  type AutomaticDiscount,
  type Coupon,
  type MembershipStatus,
  type OrderProfile,
  type ProducerCode,
} from './sources';

/*
 * Development and test stand-ins for the database and for V2, filled from a
 * seed file (dev-order-data.json). Orders, redemptions and preferences last
 * until the process restarts. Never used in production; OrdersModule refuses.
 */

export interface OrderSeed {
  facilities: Facility[];
  holidays: (Holiday & { country: string })[];
  /** governmentIdValid and activated may be left out: they are then true. */
  profiles: (Omit<OrderProfile, 'governmentIdValid' | 'activated'> & {
    governmentIdValid?: boolean;
    activated?: boolean;
  })[];
  agents: (Agent & { site: SiteId })[];
  coupons: Coupon[];
  producerCodes: ProducerCode[];
  memberships: (MembershipStatus & { accountId: number })[];
  discounts: AutomaticDiscount[];
}

export const EMPTY_SEED: OrderSeed = {
  facilities: [],
  holidays: [],
  profiles: [],
  agents: [],
  coupons: [],
  producerCodes: [],
  memberships: [],
  discounts: [],
};

export function loadOrderSeed(file: string): OrderSeed {
  const path = resolve(process.cwd(), file);
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<OrderSeed>;
  for (const key of Object.keys(EMPTY_SEED) as (keyof OrderSeed)[]) {
    if (!Array.isArray(parsed[key])) {
      throw new Error(`${path}: "${key}" must be an array`);
    }
  }
  return parsed as OrderSeed;
}

export class MemoryFacilities extends FacilityDirectory {
  constructor(private readonly seed: OrderSeed) {
    super();
  }

  list(site: SiteId): Promise<Facility[]> {
    return Promise.resolve(
      this.seed.facilities.filter((facility) => facility.sites.includes(site)),
    );
  }

  async get(site: SiteId, id: number): Promise<Facility | null> {
    return (
      (await this.list(site)).find((facility) => facility.id === id) ?? null
    );
  }
}

export class MemoryHolidays extends HolidayCalendar {
  constructor(private readonly seed: OrderSeed) {
    super();
  }

  between(country: string, from: IsoDate, to: IsoDate): Promise<Holiday[]> {
    return Promise.resolve(
      this.seed.holidays.filter(
        (holiday) =>
          holiday.country === country &&
          holiday.date >= from &&
          holiday.date <= to,
      ),
    );
  }
}

export class MemoryProfiles extends OrderProfiles {
  private readonly profiles: OrderProfile[];

  constructor(
    private readonly seed: OrderSeed,
    /** What the sample people did on the account pages since the start. */
    private readonly state: SampleState = new SampleState(),
  ) {
    super();
    this.profiles = seed.profiles.map((profile) => ({
      ...profile,
      activated: profile.activated ?? true,
      governmentIdValid: profile.governmentIdValid ?? true,
      referralCode: profile.referralCode ?? null,
    }));
  }

  /**
   * A sample person's profile; for someone who signed up since the backend
   * started (demo build), a new one is added: activated, never ordered.
   */
  private find(accountId: number): OrderProfile | undefined {
    const profile = this.profiles.find((each) => each.accountId === accountId);
    if (profile) return profile;
    const person = this.state.signup(accountId);
    if (!person) return undefined;
    const added: OrderProfile = {
      accountId,
      activated: true,
      mhqValid: false,
      governmentIdValid: false,
      hbsagReactive: false,
      hcvReactive: false,
      clearId: false,
      hasOrderedBefore: false,
      retestItems: [],
      reminderDays: 14,
      agentId: person.agent?.id ?? null,
      lastFacilityId: null,
      referralCode: null,
    };
    this.profiles.push(added);
    return added;
  }

  get(_site: SiteId, accountId: number): Promise<OrderProfile | null> {
    const profile = this.find(accountId);
    if (!profile) return Promise.resolve(null);
    const done = this.state.get(accountId);
    return Promise.resolve({
      ...profile,
      activated: profile.activated || done.activated === true,
      mhqValid: profile.mhqValid || done.mhqValidUntil !== undefined,
      governmentIdValid:
        profile.governmentIdValid || done.governmentIdExpiresOn !== undefined,
      clearId: profile.clearId || done.clearId !== undefined,
    });
  }

  forget(): void {
    // Nothing is remembered here.
  }

  agents(site: SiteId): Promise<Agent[]> {
    return Promise.resolve(
      this.seed.agents
        .filter((agent) => agent.site === site)
        .map(({ id, name }) => ({ id, name })),
    );
  }

  savePreferences(
    _site: SiteId,
    accountId: number,
    preferences: {
      reminderDays: number;
      agentId: number | null;
      lastFacilityId: number;
    },
  ): Promise<void> {
    const profile = this.find(accountId);
    if (profile)
      Object.assign(profile, preferences, { hasOrderedBefore: true });
    return Promise.resolve();
  }
}

const sameCode = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();

export class MemoryCoupons extends CouponBook {
  private readonly coupons: Coupon[];
  private readonly uses: { code: string; accountId: number }[] = [];

  constructor(seed: OrderSeed) {
    super();
    this.coupons = seed.coupons.map((coupon) => ({ ...coupon }));
  }

  find(code: string): Promise<Coupon | null> {
    const coupon = this.coupons.find((each) => sameCode(each.code, code));
    return Promise.resolve(coupon ? { ...coupon } : null);
  }

  usedBy(code: string, accountId: number): Promise<boolean> {
    return Promise.resolve(
      this.uses.some(
        (use) => sameCode(use.code, code) && use.accountId === accountId,
      ),
    );
  }

  redeem(code: string, accountId: number): Promise<void> {
    const coupon = this.coupons.find((each) => sameCode(each.code, code));
    if (coupon) coupon.redemptions += 1;
    this.uses.push({ code, accountId });
    return Promise.resolve();
  }
}

export class MemoryProducerCodes extends ProducerCodes {
  private readonly codes: ProducerCode[];
  private readonly claimed = new Set<string>();

  constructor(seed: OrderSeed) {
    super();
    this.codes = seed.producerCodes.map((code) => ({ ...code }));
  }

  find(code: string): Promise<ProducerCode | null> {
    const found = this.codes.find((each) => each.code === code);
    return Promise.resolve(found ? { ...found } : null);
  }

  claim(code: string): Promise<boolean> {
    const found = this.codes.find((each) => each.code === code);
    if (!found || found.used || this.claimed.has(code)) {
      return Promise.resolve(false);
    }
    this.claimed.add(code);
    return Promise.resolve(true);
  }

  release(code: string): Promise<void> {
    this.claimed.delete(code);
    return Promise.resolve();
  }

  burn(code: string): Promise<void> {
    const found = this.codes.find((each) => each.code === code);
    if (found) found.used = true;
    this.claimed.delete(code);
    return Promise.resolve();
  }
}

export class MemoryMemberships extends Memberships {
  readonly recorded: { periodId: number; orderId: number }[] = [];

  constructor(private readonly seed: OrderSeed) {
    super();
  }

  status(accountId: number): Promise<MembershipStatus> {
    const found = this.seed.memberships.find(
      (membership) => membership.accountId === accountId,
    );
    if (!found) {
      return Promise.resolve({
        hasMembership: false,
        covered: false,
        reasons: ['no_membership'],
      });
    }
    const status: MembershipStatus & { accountId?: number } = { ...found };
    delete status.accountId;
    // Orders placed since the start count against the period, as V2 counts.
    if (status.orders && status.period) {
      const periodId = status.period.id;
      const used =
        status.orders.used +
        this.recorded.filter((entry) => entry.periodId === periodId).length;
      status.orders = { ...status.orders, used };
      const limit = status.orders.limit;
      if (limit !== null && used >= limit) {
        status.covered = false;
        status.reasons = [...status.reasons, 'ct_cap_reached'];
      }
    }
    return Promise.resolve(status);
  }

  recordOrder(periodId: number, orderId: number): Promise<void> {
    this.recorded.push({ periodId, orderId });
    return Promise.resolve();
  }
}

export class MemoryDiscounts extends DiscountRules {
  constructor(private readonly seed: OrderSeed) {
    super();
  }

  active(
    site: SiteId,
    region: Region,
    on: IsoDate,
  ): Promise<AutomaticDiscount[]> {
    return Promise.resolve(
      this.seed.discounts.filter(
        (rule) =>
          (rule.site === null || rule.site === site) &&
          rule.region === region &&
          rule.from <= on &&
          on <= rule.to,
      ),
    );
  }
}

export class MemoryOrders extends OrderStore {
  private readonly orders: Order[] = [];
  private nextId = 700001;

  create(order: NewOrder): Promise<Order> {
    const created: Order = { ...order, id: this.nextId++ };
    this.orders.unshift(created);
    return Promise.resolve(created);
  }

  findByKey(
    site: SiteId,
    accountId: number,
    idempotencyKey: string,
  ): Promise<Order | null> {
    return Promise.resolve(
      this.mine(site, accountId).find(
        (order) => order.idempotencyKey === idempotencyKey,
      ) ?? null,
    );
  }

  get(site: SiteId, accountId: number, id: number): Promise<Order | null> {
    return Promise.resolve(
      this.mine(site, accountId).find((order) => order.id === id) ?? null,
    );
  }

  list(site: SiteId, accountId: number): Promise<Order[]> {
    return Promise.resolve(this.mine(site, accountId));
  }

  private mine(site: SiteId, accountId: number): Order[] {
    return this.orders.filter(
      (order) => order.site === site && order.accountId === accountId,
    );
  }
}
