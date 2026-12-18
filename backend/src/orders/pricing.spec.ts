import { availability } from '../facilities/availability';
import type { Facility, Holiday } from '../facilities/facility';
import { StaticCatalogue } from './catalogues';
import { price, type PricingInput } from './pricing';
import type { Coupon, MembershipStatus, OrderProfile } from './sources';

const catalogues = new StaticCatalogue();
const TTS = catalogues.get('tts', 'us')!;
const IKMS = catalogues.get('ikms', 'us')!;
const EU = catalogues.get('tts', 'eu')!;

const owned: Facility = {
  id: 1,
  name: 'Own lab',
  addressLines: ['1 Main St'],
  city: 'Miami',
  state: 'FL',
  postalCode: '33101',
  country: 'US',
  latitude: 0,
  longitude: 0,
  phone: '',
  sites: ['tts', 'ikms'],
  region: 'us',
  owned: true,
  drawFeeCents: 0,
  collectsSwabs: true,
  kitsOnSite: true,
  calendar: { weekdays: [1, 2, 3, 4, 5, 6] },
};
const partner: Facility = {
  ...owned,
  id: 2,
  name: 'Partner site',
  owned: false,
  drawFeeCents: 2500,
  collectsSwabs: false,
  shipping: { nextBusinessDayCents: 3500, saturdayDeliveryCents: 6500 },
  calendar: { weekdays: [1, 2, 3, 4, 5] },
};
const budapest: Facility = {
  ...owned,
  id: 3,
  country: 'HU',
  region: 'eu',
  collectsSwabs: false,
};

const profile: OrderProfile = {
  accountId: 1,
  activated: true,
  mhqValid: true,
  governmentIdValid: true,
  hbsagReactive: false,
  hcvReactive: false,
  clearId: true,
  hasOrderedBefore: true,
  retestItems: [],
  reminderDays: 14,
  agentId: null,
  lastFacilityId: null,
  referralCode: null,
};

const coupon = (over: Partial<Coupon>): Coupon => ({
  code: 'TEST',
  appliesTo: 'tests',
  items: null,
  region: 'us',
  site: null,
  onlineUse: true,
  ownedFacilitiesOnly: false,
  accountId: null,
  newCustomersOnly: false,
  maxRedemptions: null,
  redemptions: 0,
  usage: 'once-per-person',
  ...over,
});

const member: MembershipStatus = {
  hasMembership: true,
  covered: true,
  reasons: [],
  planName: 'Unlimited Pass',
  shippingIncluded: false,
  period: { id: 77, start: '2026-12-01', end: '2027-01-01' },
};

const TODAY = '2026-12-14'; // a Monday
const dayAt = (
  facility: Facility,
  date: string,
  options: { labHolidays?: Holiday[]; codeOnly?: boolean } = {},
) =>
  availability({
    facility,
    today: TODAY,
    from: date,
    days: 1,
    holidays: [],
    labHolidays: options.labHolidays ?? [],
    nextBusinessDayShippingOnly: options.codeOnly,
  })[0];

const quote = (over: Partial<PricingInput> = {}) => {
  const facility = over.facility ?? owned;
  return price({
    siteName: 'Talent Testing Service',
    catalogue: TTS,
    facility,
    day: dayAt(facility, '2026-12-16'),
    profile,
    itemIds: ['gsp'],
    membership: null,
    discounts: [],
    ...over,
  });
};
const codes = (q: ReturnType<typeof quote>) => q.problems.map((p) => p.code);

describe('visit dates', () => {
  const days = (facility: Facility, from: string, count: number, extra = {}) =>
    availability({
      facility,
      today: TODAY,
      from,
      days: count,
      holidays: [],
      labHolidays: [],
      ...extra,
    });

  it('closes past days and days the facility does not collect', () => {
    const [sunday, monday] = days(owned, '2026-12-13', 2);
    expect(sunday.open).toBe(false);
    expect(monday.open).toBe(true);
    expect(days(partner, '2026-12-19', 1)[0]).toMatchObject({
      open: false,
      reason: 'Does not collect on Saturdays',
    });
  });

  it('gives a facility without kits three working days of lead time', () => {
    const open = days({ ...partner, kitsOnSite: false }, TODAY, 5).map(
      (day) => day.open,
    );
    // Mon 14 (today), Tue, Wed closed; Thu 17 is the third working day.
    expect(open).toEqual([false, false, false, true, true]);
  });

  it('closes holidays, but our own labs only on the ones they observe', () => {
    const holiday = {
      date: '2026-12-16',
      name: 'Sample Day',
      ownedFacilitiesClose: false,
    };
    const at = (facility: Facility) =>
      days(facility, '2026-12-16', 1, { holidays: [holiday] })[0];
    expect(at(partner)).toMatchObject({
      open: false,
      reason: 'Closed for Sample Day',
    });
    expect(at(owned).open).toBe(true);
  });

  it('honours one-off closures, permanent closure and the booking horizon', () => {
    const facility: Facility = {
      ...owned,
      calendar: {
        weekdays: [1, 2, 3, 4, 5],
        closedDates: ['2026-12-15'],
        closedFrom: '2026-12-17',
      },
    };
    expect(days(facility, '2026-12-15', 3).map((day) => day.open)).toEqual([
      false,
      true,
      false,
    ]);
    expect(
      days(owned, '2026-12-16', 1, { lastDate: '2026-12-15' })[0].open,
    ).toBe(false);
  });

  it('offers Saturday delivery for Thursday and Friday visits only', () => {
    expect(dayAt(owned, '2026-12-16').shipping).toEqual([]);
    expect(dayAt(partner, '2026-12-16').shipping).toEqual([
      'next-business-day',
    ]);
    expect(dayAt(partner, '2026-12-18').shipping).toEqual([
      'next-business-day',
      'saturday-delivery',
    ]);
  });

  it('ships a Friday sample by Saturday delivery only before a Monday the lab is closed', () => {
    const labHolidays = [
      { date: '2026-12-21', name: 'Sample Day', ownedFacilitiesClose: true },
    ];
    expect(dayAt(partner, '2026-12-18', { labHolidays }).shipping).toEqual([
      'saturday-delivery',
    ]);
    // A producer code pays for next-business-day only, so that Friday is out.
    expect(
      dayAt(partner, '2026-12-18', { labHolidays, codeOnly: true }).open,
    ).toBe(false);
  });
});

describe('pricing', () => {
  it('prices a panel at a company lab with no shipping', () => {
    const q = quote();
    expect(q.totalCents).toBe(15500);
    expect(q.shippingOptions).toEqual([]);
    expect(q.settlement).toBe('card');
    expect(q.problems).toEqual([]);
  });

  it('adds shipping at a partner facility and defaults to the cheapest method', () => {
    const friday = dayAt(partner, '2026-12-18');
    const q = quote({ facility: partner, day: friday });
    expect(q.shippingMethod).toBe('next-business-day');
    expect(q.totalCents).toBe(15500 + 3500);
    expect(q.drawFeeCents).toBe(2500);
    expect(
      quote({
        facility: partner,
        day: friday,
        shippingMethod: 'saturday-delivery',
      }).totalCents,
    ).toBe(15500 + 6500);
  });

  it('refuses a shipping method the day does not offer', () => {
    const q = quote({
      facility: partner,
      day: dayAt(partner, '2026-12-16'),
      shippingMethod: 'saturday-delivery',
    });
    expect(codes(q)).toEqual(['SHIPPING_NOT_OFFERED']);
  });

  it('charges the modified panel and viral load a previous result requires', () => {
    const q = quote({
      profile: { ...profile, hcvReactive: true, hbsagReactive: true },
    });
    expect(q.lines.map((line) => [line.label, line.amountCents])).toEqual([
      ['Modified Gold Standard Panel (GSPm)', 19000],
      ['HBV Viral Load', 3500],
    ]);
    expect(q.totalCents).toBe(22500);
  });

  it('refuses tests that cannot be combined, are unknown, or need swabs the facility lacks', () => {
    expect(codes(quote({ itemIds: ['gsp', 'ctgc-urine'] }))).toEqual([
      'ITEMS_CONFLICT',
    ]);
    expect(codes(quote({ itemIds: ['ctgc-throat', 'ctgc-rectal'] }))).toEqual([
      'ITEMS_CONFLICT',
    ]);
    expect(codes(quote({ itemIds: ['nope'] }))).toEqual([
      'UNKNOWN_ITEM',
      'NO_ITEMS',
    ]);
    expect(
      codes(
        quote({
          facility: partner,
          day: dayAt(partner, '2026-12-16'),
          itemIds: ['gsp', 'ctgc-swabs'],
        }),
      ),
    ).toEqual(['SWABS_NOT_COLLECTED']);
    expect(codes(quote({ itemIds: [] }))).toEqual(['NO_ITEMS']);
  });

  it('needs an open date', () => {
    expect(codes(quote({ day: null }))).toEqual(['NO_DATE']);
    expect(codes(quote({ day: dayAt(owned, '2026-12-20') }))).toEqual([
      'DATE_CLOSED',
    ]);
  });

  it('lets the IKMS Bliss panel combine only with the rectal swab', () => {
    const q = (itemIds: string[]) => quote({ catalogue: IKMS, itemIds });
    expect(q(['bliss', 'ctgc-rectal']).totalCents).toBe(20500 + 2500);
    expect(codes(q(['bliss', 'mgen']))).toEqual(['ITEMS_CONFLICT']);
  });

  describe('coupons', () => {
    it('takes a percentage off the tests, rounded to whole dollars as the classic site does', () => {
      const q = quote({ coupon: coupon({ percent: 10 }) });
      // 10% of $155 is $15.50, which rounds to $16.
      expect(q.applied.coupon).toEqual({ code: 'TEST', amountCents: 1600 });
      expect(q.totalCents).toBe(13900);
    });

    it('never discounts shipping unless the coupon covers it', () => {
      const day = dayAt(partner, '2026-12-16');
      const tests = quote({
        facility: partner,
        day,
        coupon: coupon({ percent: 100 }),
      });
      expect(tests.totalCents).toBe(3500);
      const both = quote({
        facility: partner,
        day,
        coupon: coupon({ percent: 100, appliesTo: 'both' }),
      });
      expect(both.totalCents).toBe(0);
      expect(both.settlement).toBe('none');
    });

    it('caps a fixed amount at what it applies to', () => {
      const q = quote({
        itemIds: ['mgen'],
        coupon: coupon({ fixedCents: 5000 }),
      });
      expect(q.applied.coupon?.amountCents).toBe(2500);
      expect(q.totalCents).toBe(0);
    });

    it('only discounts the items in its scope', () => {
      const scoped = coupon({ percent: 50, items: ['mgen'] });
      expect(
        quote({ itemIds: ['gsp', 'mgen'], coupon: scoped }).applied.coupon
          ?.amountCents,
      ).toBe(1300); // half of $25, rounded
      expect(codes(quote({ coupon: scoped }))).toEqual([
        'COUPON_NOT_APPLICABLE',
      ]);
    });

    it('keeps a company-lab coupon to company labs', () => {
      const q = quote({
        facility: partner,
        day: dayAt(partner, '2026-12-16'),
        coupon: coupon({ percent: 10, ownedFacilitiesOnly: true }),
      });
      expect(codes(q)).toEqual(['COUPON_OWNED_FACILITIES_ONLY']);
      expect(q.discountCents).toBe(0);
    });
  });

  describe('automatic discounts', () => {
    const event = {
      id: 'event',
      label: '10% event discount',
      site: null,
      region: 'us' as const,
      from: '2026-12-01',
      to: '2026-12-31',
      percent: 10,
      requiresClearId: true,
      itemsExactly: ['gsp', 'ctgc-swabs', 'mgen'],
    };
    const full = ['gsp', 'ctgc-swabs', 'mgen'];

    it('applies without a code when the order matches', () => {
      const q = quote({ itemIds: full, discounts: [event] });
      expect(q.applied.automatic?.amountCents).toBe(2300);
      expect(q.totalCents).toBe(23000 - 2300);
    });

    it('does not apply to other selections or without a Clear ID', () => {
      expect(quote({ discounts: [event] }).discountCents).toBe(0);
      expect(
        quote({
          itemIds: full,
          discounts: [event],
          profile: { ...profile, clearId: false },
        }).discountCents,
      ).toBe(0);
    });

    it('is worked out on standard prices, not on extra testing', () => {
      const q = quote({
        itemIds: full,
        discounts: [event],
        profile: { ...profile, hcvReactive: true },
      });
      expect(q.applied.automatic?.amountCents).toBe(2300);
    });

    it('does not stack with a coupon: the larger one applies', () => {
      const smaller = quote({
        itemIds: full,
        discounts: [event],
        coupon: coupon({ percent: 5 }),
      });
      expect(smaller.applied.automatic).toBeDefined();
      expect(smaller.applied.coupon).toBeUndefined();
      expect(codes(smaller)).toEqual(['COUPON_NOT_COMBINABLE']);

      const larger = quote({
        itemIds: full,
        discounts: [event],
        coupon: coupon({ percent: 50 }),
      });
      expect(larger.applied.coupon?.amountCents).toBe(11500);
      expect(larger.applied.automatic).toBeUndefined();
      expect(larger.problems).toEqual([]);
    });
  });

  describe('membership', () => {
    it('pays for the tests', () => {
      const q = quote({ itemIds: ['gsp', 'mgen'], membership: member });
      expect(q.totalCents).toBe(0);
      expect(q.settlement).toBe('membership');
      expect(q.applied.membership).toEqual({
        planName: 'Unlimited Pass',
        periodId: 77,
        amountCents: 18000,
      });
    });

    it('leaves the member to pay for extra testing their results require', () => {
      const q = quote({
        membership: member,
        profile: { ...profile, hcvReactive: true, hbsagReactive: true },
      });
      expect(q.totalCents).toBe(7000);
      expect(q.settlement).toBe('membership');
    });

    it('does not pay for retests', () => {
      const q = quote({
        itemIds: ['gsp', 'mgen'],
        membership: member,
        profile: { ...profile, retestItems: ['mgen'] },
      });
      expect(q.totalCents).toBe(2500);
      expect(q.notices.join(' ')).toContain('retest');
    });

    it('pays for shipping only when the plan includes it', () => {
      const day = dayAt(partner, '2026-12-16');
      expect(
        quote({ facility: partner, day, membership: member }).totalCents,
      ).toBe(3500);
      expect(
        quote({
          facility: partner,
          day,
          membership: { ...member, shippingIncluded: true },
        }).totalCents,
      ).toBe(0);
    });

    it('does not combine with a coupon', () => {
      const q = quote({ membership: member, coupon: coupon({ percent: 10 }) });
      expect(codes(q)).toEqual(['COUPON_NOT_COMBINABLE']);
    });

    it('charges full price, with the reason, when the membership does not cover the order', () => {
      const q = quote({
        membership: { ...member, covered: false, reasons: ['ct_cap_reached'] },
      });
      expect(q.totalCents).toBe(15500);
      expect(q.settlement).toBe('card');
      expect(q.notices[0]).toContain('every order your membership includes');
    });

    it('says a payment under review before any other reason', () => {
      const q = quote({
        membership: {
          ...member,
          covered: false,
          reasons: ['period_not_paid', 'payment_pending'],
        },
      });
      expect(q.totalCents).toBe(15500);
      expect(q.notices[0]).toContain('under review');
    });

    it('warns when the visit falls outside the paid period', () => {
      const q = quote({
        membership: {
          ...member,
          period: { id: 77, start: '2026-11-01', end: '2026-12-01' },
        },
      });
      expect(q.notices.join(' ')).toContain('outside your current membership');
    });

    it('is ignored where the catalogue has no membership', () => {
      const q = quote({
        catalogue: EU,
        facility: budapest,
        day: dayAt(budapest, '2026-12-16'),
        itemIds: ['eu-gsp'],
        membership: member,
      });
      expect(q.totalCents).toBe(10000);
      expect(q.currency).toBe('EUR');
    });
  });

  describe('producer codes', () => {
    const code = {
      code: '7000000000001234',
      itemIds: ['gsp', 'ctgc-swabs'],
      valueCents: 24000,
      used: false,
      redeemable: true,
    };

    it('pays for its own tests and next-business-day shipping, whatever was selected', () => {
      const facility = { ...partner, collectsSwabs: true };
      const q = quote({
        facility,
        day: dayAt(facility, '2026-12-18'),
        itemIds: ['mgen'],
        shippingMethod: 'saturday-delivery',
        producerCode: code,
      });
      expect(q.itemIds).toEqual(['gsp', 'ctgc-swabs']);
      expect(q.shippingMethod).toBe('next-business-day');
      expect(q.totalCents).toBe(0);
      expect(q.settlement).toBe('producer-code');
      expect(q.applied.producerCode).toEqual({ last4: '1234' });
      expect(q.problems).toEqual([]);
    });

    it('shuts out coupons, membership and automatic discounts', () => {
      const q = quote({
        producerCode: code,
        membership: member,
        coupon: coupon({ percent: 10 }),
      });
      expect(q.applied.membership).toBeUndefined();
      expect(codes(q)).toEqual(['COUPON_NOT_COMBINABLE']);
    });

    it('is refused outside the US, without swabs, for reactive customers and on IKMS', () => {
      const toronto = { ...partner, country: 'CA', collectsSwabs: true };
      const refused = (over: Partial<PricingInput>) => {
        const q = quote({ producerCode: code, ...over });
        // A refused code leaves the order priced as the customer selected it.
        expect(q.applied.producerCode).toBeUndefined();
        expect(q.totalCents).toBeGreaterThan(0);
        return codes(q)[0];
      };
      expect(
        refused({ facility: toronto, day: dayAt(toronto, '2026-12-16') }),
      ).toBe('CODE_US_ONLY');
      expect(
        refused({ facility: partner, day: dayAt(partner, '2026-12-16') }),
      ).toBe('CODE_NEEDS_SWABS');
      expect(refused({ profile: { ...profile, hcvReactive: true } })).toBe(
        'CODE_NOT_FOR_ACCOUNT',
      );
      expect(refused({ catalogue: IKMS })).toBe('CODE_NOT_ACCEPTED');
    });
  });

  describe('Europe', () => {
    const eu = (over: Partial<PricingInput> = {}) =>
      quote({
        catalogue: EU,
        facility: budapest,
        day: dayAt(budapest, '2026-12-16'),
        itemIds: ['eu-gsp'],
        ...over,
      });

    it('prices in euros with no shipping and facility prices', () => {
      expect(eu()).toMatchObject({ currency: 'EUR', totalCents: 10000 });
      const prague = { ...budapest, owned: false, prices: { mgen: 5000 } };
      expect(
        eu({
          facility: prague,
          day: dayAt(prague, '2026-12-16'),
          itemIds: ['mgen'],
        }).totalCents,
      ).toBe(5000);
    });

    it('does not sell MGEN on top of the panel that includes it', () => {
      expect(codes(eu({ itemIds: ['eu-gsp', 'mgen'] }))).toEqual([
        'ITEMS_CONFLICT',
      ]);
    });

    it('refuses a total below the smallest card charge, but not a free order', () => {
      const cheap = eu({
        itemIds: ['mgen'],
        coupon: coupon({ fixedCents: 2000, region: 'eu' }),
      });
      expect(cheap.totalCents).toBe(1000);
      expect(codes(cheap)).toEqual(['BELOW_MINIMUM']);
      expect(
        eu({
          itemIds: ['mgen'],
          coupon: coupon({ percent: 100, region: 'eu' }),
        }).problems,
      ).toEqual([]);
    });
  });
});
