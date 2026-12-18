import { todayIn } from '../common/dates';
import { classicDate } from '../db/classic-dates';
import type { Database, Queryable } from '../db/database';
import type { SiteId } from '../site/sites';
import type { ItemId } from './catalogue';
import {
  CouponBook,
  DiscountRules,
  OrderProfiles,
  ProducerCodes,
  type Agent,
  type AutomaticDiscount,
  type Coupon,
  type OrderProfile,
  type ProducerCode,
} from './sources';

/*
 * Order data read from the DPMSS database with the classic sites' own
 * queries (the comments name the page each comes from), always with
 * parameters. Everything is scoped to one person or one code: nothing here
 * scans results or orders across customers.
 */

const PROFILE_TTL_MS = 60_000;
const AGENTS_TTL_MS = 10 * 60_000;

/** Results on file that change what the lab runs (request.asp 44-82, requestproc.asp 944-956). */
export interface MedicalFlags {
  /** Latest HCV antibody reactive, or latest HCV NAT positive. */
  hcvReactive: boolean;
  /** HBsAg reactive with no later negative: HBV Viral Load is added. */
  hbsagReactive: boolean;
  /** The HIV line of the panel uses test 20 in place of 119. */
  hivFollowUp: boolean;
}

const MEDICAL_COLUMNS = `
  (SELECT TOP 1 v.idresult FROM vdpdiagnostics v
    WHERE v.isrc = 0 AND v.iddp = d.iddp AND v.idtest = 3
    ORDER BY v.iddpdiagnostics DESC) AS hcvAntibody,
  (SELECT TOP 1 v.idresult FROM vdpdiagnostics v
    WHERE v.isrc = 0 AND v.iddp = d.iddp AND v.idtest = 122
    ORDER BY v.iddpdiagnostics DESC) AS hcvNat,
  (SELECT TOP 1 m.response FROM vmhq2r m
    WHERE m.expired = 0 AND m.idmhq2 = 19 AND m.iddp = d.iddp
    ORDER BY CONVERT(datetime, m.mhq2rdatetime) DESC) AS mhqHiv,
  (SELECT COUNT(*) FROM (SELECT TOP 1 v.iddpdiagnostics FROM vdpdiagnostics v
    WHERE v.idresult IN (1, 3) AND v.idtest IN (2, 16, 119, 146, 213) AND v.iddp = d.iddp) q) AS hivResult,
  (SELECT COUNT(*) FROM (SELECT TOP 1 wiw.iddpdiagnostics FROM vdpdiagnostics wiw
    WHERE wiw.idtest = 4 AND wiw.iddp = d.iddp AND wiw.idresult IN (3, 146)
      AND NOT EXISTS (SELECT 1 FROM vdpdiagnostics n
        WHERE n.idtest = 4 AND n.iddp = wiw.iddp AND n.idresult = 4
          AND CONVERT(datetime, n.testdate, 101) >= CONVERT(datetime, wiw.testdate, 101)
          AND n.iddpdiagnostics > wiw.iddpdiagnostics)) q) AS hbsag`;

interface MedicalRow {
  hcvAntibody: number | null;
  hcvNat: number | null;
  mhqHiv: string | null;
  hivResult: number;
  hbsag: number;
}

function toMedicalFlags(row: MedicalRow): MedicalFlags {
  return {
    hcvReactive:
      row.hcvAntibody === 3 || row.hcvAntibody === 146 || row.hcvNat === 1,
    hbsagReactive: row.hbsag > 0,
    hivFollowUp: String(row.mhqHiv ?? '').trim() === '16' || row.hivResult > 0,
  };
}

/** Read again when an order is written, so the lab rows match the results on file then. */
export async function medicalFlags(
  db: Queryable,
  accountId: number,
): Promise<MedicalFlags | null> {
  const [row] = await db.query<MedicalRow>(
    `SELECT ${MEDICAL_COLUMNS} FROM dp d WHERE d.iddp = @id`,
    { id: accountId },
  );
  return row ? toMedicalFlags(row) : null;
}

/**
 * Retests a membership does not pay for: an order drawn in the last 7 days
 * whose result for these tests was positive and has no later negative, when
 * the retest has not been ordered yet (request.asp 328-362).
 */
const RETESTS: {
  positiveTests: number[];
  retestMarker: number;
  items: ItemId[];
}[] = [
  {
    positiveTests: [92, 93],
    retestMarker: 999,
    items: ['gsp', 'bliss', 'ctgc-urine'],
  },
  {
    positiveTests: [218, 220],
    retestMarker: 8181,
    items: ['ctgc-swabs', 'ctgc-throat'],
  },
  {
    positiveTests: [219, 221],
    retestMarker: 8282,
    items: ['ctgc-swabs', 'ctgc-rectal'],
  },
  { positiveTests: [302], retestMarker: 111, items: ['mgen'] },
];

// The numbers are the constants above, never input.
const retestSql = (positiveTests: number[], retestMarker: number) => `
  SELECT TOP 1 wiw.idct FROM vct AS wiw
  WHERE DATEDIFF(d, CONVERT(datetime, wiw.drawdate, 101), GETDATE()) < 8
    AND CONVERT(datetime, wiw.drawdate, 101) >= CONVERT(datetime, '08/18/2023', 101)
    AND wiw.completed IN (1, 3, 4) AND wiw.cttype IN (0, 2) AND wiw.iddp = @id
    AND EXISTS (SELECT 1 FROM cttest WHERE idpanel IN (7) AND idct = wiw.idct)
    AND EXISTS (SELECT 1 FROM cttest WHERE idpanel IN (44, 65, 75) AND idct = wiw.idct)
    AND EXISTS (SELECT 1 FROM cttest WHERE idtest = 13 AND idct = wiw.idct)
    AND EXISTS (SELECT 1 FROM cttest WHERE idtest = 227 AND idct = wiw.idct)
    AND EXISTS (SELECT 1 FROM vdpdiagnostics AS waw
      WHERE waw.cttype IN (0, 2)
        AND CONVERT(datetime, waw.collectiondate, 101) = CONVERT(datetime, wiw.drawdate, 101)
        AND waw.iddp = wiw.iddp AND waw.idresult = 1
        AND waw.idtest IN (${positiveTests.join(', ')})
        AND NOT EXISTS (SELECT 1 FROM vdpdiagnostics AS wxw
          WHERE wxw.cttype IN (0, 2)
            AND CONVERT(datetime, wxw.collectiondate, 101) >= CONVERT(datetime, wiw.drawdate, 101)
            AND wxw.iddpdiagnostics > waw.iddpdiagnostics AND wxw.iddp = wiw.iddp
            AND wxw.idresult = 2 AND wxw.idtest = waw.idtest))
    AND NOT EXISTS (SELECT 1 FROM ct AS wyw
      WHERE wyw.refund = 0 AND wyw.todelete = 0 AND wyw.completed = 0 AND wyw.cttype IN (0, 2)
        AND wyw.iddp = wiw.iddp AND wyw.idct > wiw.idct AND wyw.panelselected = ${retestMarker})
  ORDER BY wiw.idct DESC`;

interface ProfileRow extends MedicalRow {
  iddp: number;
  accactivated: number | null;
  ttsreminder: number | null;
  ttsagent: number | null;
  passkitstatus_tts: number | null;
  passkitstatus_ikms: number | null;
  mhq: number;
  id1expdate: unknown;
  ordered: number;
  lastFacility: number | null;
  member: number;
  referralCode: string | null;
}

/**
 * Classic referralcode.asp refuses a code shorter than six characters, so an
 * ambassador with one is not credited.
 */
export function referralCode(value: string | null): string | null {
  const code = (value ?? '').trim();
  return code.length >= 6 ? code : null;
}

export class DbProfiles extends OrderProfiles {
  private readonly cache = new Map<
    string,
    { at: number; profile: Promise<OrderProfile | null> }
  >();
  private agentCache: { at: number; agents: Promise<Agent[]> } | null = null;

  constructor(
    private readonly db: Database,
    private readonly timeZone = 'America/New_York',
  ) {
    super();
  }

  /** A questionnaire or an ID was just saved: read the person again. */
  forget(accountId: number): void {
    for (const key of this.cache.keys()) {
      if (key.endsWith(`:${accountId}`)) this.cache.delete(key);
    }
  }

  /**
   * Kept for a minute per person: the order form asks again on every change
   * of selection, and none of this changes that fast.
   */
  get(site: SiteId, accountId: number): Promise<OrderProfile | null> {
    const key = `${site}:${accountId}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit.profile;
    const entry = { at: Date.now(), profile: this.read(site, accountId) };
    this.cache.set(key, entry);
    entry.profile.catch(() => {
      if (this.cache.get(key) === entry) this.cache.delete(key);
    });
    if (this.cache.size > 5000) {
      for (const [old, value] of this.cache) {
        if (Date.now() - value.at >= PROFILE_TTL_MS) this.cache.delete(old);
      }
    }
    return entry.profile;
  }

  private async read(
    site: SiteId,
    accountId: number,
  ): Promise<OrderProfile | null> {
    const [row] = await this.db.query<ProfileRow>(
      `SELECT d.iddp, d.accactivated, d.ttsreminder, d.ttsagent, d.passkitstatus_tts, d.passkitstatus_ikms,
         d.id1expdate,
         (SELECT COUNT(*) FROM (SELECT TOP 1 m.iddp FROM vmhq2r m
           WHERE m.iddp = d.iddp AND m.expired = 0) q) AS mhq,
         (SELECT COUNT(*) FROM (SELECT TOP 1 c.idct FROM ct c
           WHERE c.todelete = 0 AND c.refund = 0 AND c.iddp = d.iddp) q) AS ordered,
         (SELECT TOP 1 c.idctfac FROM ct c
           WHERE c.iddp = d.iddp AND c.todelete = 0 ORDER BY c.idct DESC) AS lastFacility,
         (SELECT COUNT(*) FROM (SELECT TOP 1 ms.id FROM memberships ms
           WHERE ms.iddp = d.iddp AND ms.status <> 'canceled') q) AS member,
         (SELECT TOP 1 a.ikmsrefcode FROM dp a
           WHERE d.ttsambassador <> 0 AND a.iddp = d.ttsambassador AND a.iddp <> d.iddp
             AND EXISTS (SELECT 1 FROM ct c WHERE c.iddp = a.iddp AND c.cttype = 0
                           AND c.todelete = 0 AND c.refund = 0)) AS referralCode,
         ${MEDICAL_COLUMNS}
       FROM dp d WHERE d.iddp = @id`,
      { id: accountId },
    );
    if (!row) return null;
    const medical = toMedicalFlags(row);
    const clearId =
      site === 'ikms' ? row.passkitstatus_ikms : row.passkitstatus_tts;
    return {
      accountId: row.iddp,
      // Classic talent.asp: 1 and 2 are activated.
      activated: row.accactivated === 1 || row.accactivated === 2,
      mhqValid: row.mhq > 0,
      // Classic tdash.asp 37-46: missing, unreadable or past is not valid.
      governmentIdValid:
        (classicDate(row.id1expdate) ?? '') >= todayIn(this.timeZone),
      hbsagReactive: medical.hbsagReactive,
      hcvReactive: medical.hcvReactive,
      clearId: clearId === 1 || clearId === 3,
      hasOrderedBefore: row.ordered > 0,
      // Only a member can be refused cover for a retest, so only they are checked.
      retestItems: row.member > 0 ? await this.retestItems(accountId) : [],
      reminderDays: row.ttsreminder ?? 0,
      agentId: row.ttsagent && row.ttsagent > 0 ? row.ttsagent : null,
      lastFacilityId: row.lastFacility ?? null,
      referralCode: referralCode(row.referralCode),
    };
  }

  private async retestItems(accountId: number): Promise<ItemId[]> {
    const found = await Promise.all(
      RETESTS.map(async (retest) => {
        const rows = await this.db.query(
          retestSql(retest.positiveTests, retest.retestMarker),
          { id: accountId },
        );
        return rows.length > 0 ? retest.items : [];
      }),
    );
    return [...new Set(found.flat())];
  }

  /** Classic request.asp 1454. The IKMS form has no agent list. */
  agents(site: SiteId): Promise<Agent[]> {
    if (site !== 'tts') return Promise.resolve([]);
    if (!this.agentCache || Date.now() - this.agentCache.at > AGENTS_TTL_MS) {
      const agents = this.db
        .query<{ idctaccept: number; name: string | null }>(
          `SELECT idctaccept, name FROM vctaccept
           WHERE deactivated = 0 AND idctaccepttype = 1 AND iduser <> 0
           ORDER BY name`,
        )
        .then((rows) =>
          rows.map((row) => ({
            id: row.idctaccept,
            name: (row.name ?? '').trim(),
          })),
        );
      const entry = { at: Date.now(), agents };
      this.agentCache = entry;
      agents.catch(() => {
        if (this.agentCache === entry) this.agentCache = null;
      });
    }
    return this.agentCache.agents;
  }

  /**
   * Classic requestproc.asp 917 (TTS: reminder and agent) and IKMS
   * requestproc.asp 900 (reminder only). The last facility is not stored: it
   * is read from the person's latest order.
   */
  async savePreferences(
    site: SiteId,
    accountId: number,
    preferences: {
      reminderDays: number;
      agentId: number | null;
      lastFacilityId: number;
    },
  ): Promise<void> {
    this.cache.delete(`tts:${accountId}`);
    this.cache.delete(`ikms:${accountId}`);
    if (!this.db.writable) return;
    await this.db.write((tx) =>
      site === 'tts'
        ? tx.execute(
            'UPDATE dp SET ttsreminder = @reminder, ttsagent = @agent WHERE iddp = @id',
            {
              reminder: preferences.reminderDays,
              agent: preferences.agentId ?? 0,
              id: accountId,
            },
          )
        : tx.execute('UPDATE dp SET ttsreminder = @reminder WHERE iddp = @id', {
            reminder: preferences.reminderDays,
            id: accountId,
          }),
    );
  }
}

interface CouponRow {
  idttscoupon: number;
  coupon: string | null;
  discount: number | null;
  fixed_amount: number | null;
  expiration: string | null;
  start_date: string | null;
  type: number | null;
  iddp: number | null;
  alladf: number | null;
  onlineuse: number | null;
  applies_to: string | null;
  service_scope: string | null;
  branches: string | null;
  new_dp_only: number | boolean | null;
  max_redemptions: number | null;
  redemption_count: number | null;
  site: number | null;
}

/** Classic coupon scope numbers to items (request.asp 2776-2786). */
const SCOPE_ITEMS: Record<string, ItemId[]> = {
  '1': ['gsp', 'eu-gsp'],
  '2': ['ctgc-swabs'],
  '3': ['mgen'],
  '4': ['ctgc-urine'],
  '6': ['bliss'],
};
const PANELS: ItemId[] = ['gsp', 'eu-gsp'];

export function couponScope(
  scope: string | null,
): Pick<Coupon, 'items' | 'itemsNeedOneOf'> {
  const parts = (scope ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return { items: null };
  // Scope 5: the panel with its add-ons, and only when the panel is ordered.
  if (parts.includes('5')) {
    return {
      items: [...PANELS, 'ctgc-swabs', 'mgen'],
      itemsNeedOneOf: PANELS,
    };
  }
  return { items: [...new Set(parts.flatMap((p) => SCOPE_ITEMS[p] ?? []))] };
}

export function toCoupon(row: CouponRow): Coupon {
  const percent = row.discount ?? 0;
  const fixed = row.fixed_amount ?? 0;
  const appliesTo = (row.applies_to ?? '').trim().toLowerCase();
  const startsOn = classicDate(row.start_date);
  const expiresOn = classicDate(row.expiration);
  return {
    code: (row.coupon ?? '').trim(),
    ...(percent > 0
      ? { percent }
      : fixed > 0
        ? { fixedCents: Math.round(fixed * 100) }
        : {}),
    appliesTo:
      appliesTo === 'shipping'
        ? 'shipping'
        : appliesTo === 'both'
          ? 'both'
          : 'tests',
    ...couponScope(row.service_scope),
    ...(startsOn ? { startsOn } : {}),
    // A coupon whose expiry cannot be read is treated as expired, not open-ended.
    expiresOn: expiresOn ?? '1900-01-01',
    region:
      (row.branches ?? '').trim().toLowerCase() === 'europe' ? 'eu' : 'us',
    // Classic site: 1 = not valid on TTS, 2 = not valid on IKMS.
    site: row.site === 1 ? 'ikms' : row.site === 2 ? 'tts' : null,
    onlineUse: row.onlineuse === 1,
    ownedFacilitiesOnly: row.alladf === 0,
    accountId: row.iddp && row.iddp > 0 ? row.iddp : null,
    newCustomersOnly: row.new_dp_only === true || row.new_dp_only === 1,
    maxRedemptions: row.max_redemptions ?? null,
    redemptions: row.redemption_count ?? 0,
    usage:
      row.type === 1
        ? 'once'
        : row.type === 3
          ? 'unlimited'
          : 'once-per-person',
  };
}

/**
 * Coupons from ttscoupon (couponcode.asp). There is no redemption table: a
 * coupon is "used" when an order that was not deleted or refunded carries its
 * id, and the count lives on the coupon row. Both are written with the order,
 * in the order's own transaction (see DbOrders), so redeem() has nothing
 * left to do.
 */
export class DbCoupons extends CouponBook {
  constructor(private readonly db: Database) {
    super();
  }

  private async row(code: string, today?: string): Promise<CouponRow | null> {
    const entered = code.trim();
    if (!entered || entered.length > 50) return null;
    const rows = await this.db.query<CouponRow>(
      `SELECT TOP 20 idttscoupon, coupon, discount, fixed_amount, expiration, start_date,
              type, iddp, alladf, onlineuse, applies_to,
              CAST(service_scope AS varchar(200)) AS service_scope,
              CAST(branches AS varchar(50)) AS branches,
              new_dp_only, max_redemptions, redemption_count, site
       FROM ttscoupon WHERE coupon = @code ORDER BY idttscoupon DESC`,
      { code: entered },
    );
    if (rows.length === 0) return null;
    // A code can have been issued more than once; prefer one still running.
    const now = today ?? new Date().toISOString().slice(0, 10);
    return (
      rows.find((row) => (classicDate(row.expiration) ?? '') >= now) ?? rows[0]
    );
  }

  async find(code: string): Promise<Coupon | null> {
    const row = await this.row(code);
    return row ? toCoupon(row) : null;
  }

  async usedBy(code: string, accountId: number): Promise<boolean> {
    const row = await this.row(code);
    if (!row) return false;
    const used = await this.db.query(
      `SELECT TOP 1 idct FROM ct
       WHERE todelete = 0 AND refund = 0 AND iddp = @id AND idttscoupon = @coupon`,
      { id: accountId, coupon: row.idttscoupon },
    );
    return used.length > 0;
  }

  /** The id an order row stores (ct.idttscoupon). */
  async idOf(code: string): Promise<number | null> {
    return (await this.row(code))?.idttscoupon ?? null;
  }

  redeem(): Promise<void> {
    return Promise.resolve();
  }
}

/**
 * What a producer credit code pays for, by classic paneltype, and the value
 * recorded on the order (requestproc.asp 1081-1084). Type 5 included a
 * COVID test that is no longer sold, so it cannot be redeemed here.
 */
const CODE_PANELS: Record<number, { itemIds: ItemId[]; valueCents: number }> = {
  2: { itemIds: ['gsp'], valueCents: 19000 },
  6: { itemIds: ['gsp', 'ctgc-swabs'], valueCents: 24000 },
  7: { itemIds: ['gsp', 'ctgc-swabs', 'mgen'], valueCents: 26500 },
};

/** '1234567812345678' to the four groups the table stores. */
export const codeGroups = (code: string): string[] | null => {
  const digits = code.replace(/[\s-]/g, '');
  return /^\d{16}$/.test(digits) ? [...(digits.match(/\d{4}/g) ?? [])] : null;
};

/**
 * Producer credit codes from ttspc (promocode.asp). A code is spent in the
 * order's own transaction (see DbOrders), which fails if someone else spent
 * it first; claim() only stops two orders in this process racing for it.
 */
export class DbProducerCodes extends ProducerCodes {
  private readonly claimed = new Set<string>();

  constructor(private readonly db: Database) {
    super();
  }

  async find(code: string): Promise<ProducerCode | null> {
    const groups = codeGroups(code);
    if (!groups) return null;
    const [row] = await this.db.query<{
      status: number | null;
      type: number | null;
      paneltype: number | null;
      expired: number;
    }>(
      `SELECT TOP 1 status, type, paneltype,
              CASE WHEN freecode = 1 AND code1 = '9666'
                        AND GETDATE() >= DATEADD(day, 30, CONVERT(datetime, buydatetime, 101))
                   THEN 1 ELSE 0 END AS expired
       FROM ttspc
       WHERE code1 = @a AND code2 = @b AND code3 = @c AND code4 = @d
       ORDER BY idttspc`,
      { a: groups[0], b: groups[1], c: groups[2], d: groups[3] },
    );
    if (!row) return null;
    const panel = CODE_PANELS[row.paneltype ?? -1];
    return {
      code: groups.join(''),
      itemIds: panel?.itemIds ?? [],
      valueCents: panel?.valueCents ?? 0,
      used: row.status !== 0,
      // Type 1 codes are percentage discounts, which the website never took.
      redeemable: !!panel && row.type !== 1 && row.expired === 0,
    };
  }

  async claim(code: string): Promise<boolean> {
    const found = await this.find(code);
    if (!found || found.used || this.claimed.has(found.code)) return false;
    this.claimed.add(found.code);
    return true;
  }

  release(code: string): Promise<void> {
    this.claimed.delete(code.replace(/[\s-]/g, ''));
    return Promise.resolve();
  }

  burn(code: string): Promise<void> {
    this.claimed.delete(code.replace(/[\s-]/g, ''));
    return Promise.resolve();
  }
}

/**
 * Promotions applied without a code. The classic sites hard-code one at a
 * time in request.asp; the last one (10% for Clear ID holders ordering the
 * panel, swabs and MGEN together) ended on 2026-12-05. Add the next one here.
 */
const PROMOTIONS: AutomaticDiscount[] = [];

export class StaticDiscounts extends DiscountRules {
  active(
    site: SiteId,
    region: AutomaticDiscount['region'],
    on: string,
  ): Promise<AutomaticDiscount[]> {
    return Promise.resolve(
      PROMOTIONS.filter(
        (rule) =>
          (rule.site === null || rule.site === site) &&
          rule.region === region &&
          rule.from <= on &&
          on <= rule.to,
      ),
    );
  }
}
