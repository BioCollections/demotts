import { toFacility } from '../facilities/db-facilities';
import { itemsFromLabRows, labRows } from './classic-lab-rows';
import {
  codeGroups,
  couponScope,
  referralCode,
  toCoupon,
  type MedicalFlags,
} from './db-order-data';

const CLEAR: MedicalFlags = {
  hcvReactive: false,
  hbsagReactive: false,
  hivFollowUp: false,
};
const rows = (
  itemIds: string[],
  extra: Partial<Parameters<typeof labRows>[0]> = {},
) =>
  labRows({
    site: 'tts',
    region: 'us',
    itemIds,
    flags: CLEAR,
    gender: null,
    facilityId: 4,
    ...extra,
  });
const tubes = (lab: ReturnType<typeof labRows>) =>
  lab.tubes.map((tube) => `${tube.idtp}x${tube.amount}`);

describe('lab rows for an order (classic requestproc.asp)', () => {
  it('matches a real classic order of panel, swabs and MGEN', () => {
    // cttest and cttp of an order placed on the classic site on 2026-12-16.
    const lab = rows(['gsp', 'ctgc-swabs', 'mgen']);
    expect(lab.panels).toEqual([7, 44, 45, 46]);
    expect(lab.tests).toEqual([119, 13, 222, 227, 302]);
    expect(tubes(lab)).toEqual(['12x1', '15x2', '19x1', '20x1']);
    expect(lab.gsp).toBe(1);
  });

  it('changes the panel for results on file', () => {
    const lab = rows(['gsp'], {
      flags: { hcvReactive: true, hbsagReactive: true, hivFollowUp: true },
    });
    expect(lab.panels).toEqual([7, 65]);
    expect(lab.tests).toEqual([20, 13, 222, 227, 115]);
  });

  it('gives MGEN its own urine tube only when no urine is collected already', () => {
    expect(tubes(rows(['mgen']))).toEqual(['6x1']);
    expect(tubes(rows(['mgen'], { site: 'ikms' }))).toEqual(['12x1']);
    expect(tubes(rows(['ctgc-urine', 'mgen']))).toEqual(['6x1']);
  });

  it('maps the single swabs and the IKMS Bliss Panel', () => {
    expect(rows(['ctgc-rectal']).panels).toEqual([45]);
    expect(rows(['ctgc-throat']).panels).toEqual([46]);
    const bliss = rows(['bliss'], { site: 'ikms', facilityId: 1166 });
    expect(bliss.gsp).toBe(3);
    expect(bliss.panels).toEqual([44, 46, 49]);
    expect(tubes(bliss)).toEqual(['15x2', '20x1', '18x2']);
    expect(rows(['bliss'], { site: 'ikms', gender: '1' }).panels).toEqual([
      7, 44, 46,
    ]);
  });

  it('maps the European panel, which already includes MGEN', () => {
    const lab = rows(['eu-gsp'], { region: 'eu', facilityId: 775 });
    expect(lab.panels).toEqual([81, 78, 83, 140]);
    expect(tubes(lab)).toEqual(['33x1', '34x1', '35x1', '36x2']);
    expect(rows(['mgen'], { region: 'eu' }).panels).toEqual([101]);
  });

  it('reads the items back from the rows', () => {
    for (const items of [
      ['gsp', 'ctgc-swabs', 'mgen'],
      ['ctgc-urine'],
      ['gsp', 'ctgc-rectal'],
      ['mgen'],
    ]) {
      const lab = rows(items);
      expect(
        itemsFromLabRows(
          [
            ...lab.panels.map((idpanel) => ({ idpanel, idtest: null })),
            ...lab.tests.map((idtest) => ({ idpanel: null, idtest })),
          ],
          lab.gsp,
        ),
      ).toEqual(items);
    }
  });
});

describe('coupons from ttscoupon', () => {
  const row = {
    idttscoupon: 1,
    coupon: ' SPRING ',
    discount: 10,
    fixed_amount: null,
    expiration: '2026/07/03',
    start_date: '6/1/2026',
    type: 2,
    iddp: 0,
    alladf: 0,
    onlineuse: 1,
    applies_to: 'test',
    service_scope: null,
    branches: 'americas',
    new_dp_only: false,
    max_redemptions: 1,
    redemption_count: null,
    site: 2,
  };

  it('maps the classic columns', () => {
    expect(toCoupon(row)).toEqual({
      code: 'SPRING',
      percent: 10,
      appliesTo: 'tests',
      items: null,
      startsOn: '2026-06-01',
      expiresOn: '2026-07-03',
      region: 'us',
      site: 'tts',
      onlineUse: true,
      ownedFacilitiesOnly: true,
      accountId: null,
      newCustomersOnly: false,
      maxRedemptions: 1,
      redemptions: 0,
      usage: 'once-per-person',
    });
  });

  it('treats an unreadable expiry as expired, and reads fixed amounts', () => {
    const coupon = toCoupon({
      ...row,
      discount: 0,
      fixed_amount: 12.5,
      expiration: 'soon',
      branches: 'europe',
      type: 1,
    });
    expect(coupon.expiresOn).toBe('1900-01-01');
    expect(coupon.fixedCents).toBe(1250);
    expect(coupon.percent).toBeUndefined();
    expect(coupon.region).toBe('eu');
    expect(coupon.usage).toBe('once');
  });

  it('maps service scopes to items', () => {
    expect(couponScope('')).toEqual({ items: null });
    expect(couponScope('1, 3')).toEqual({ items: ['gsp', 'eu-gsp', 'mgen'] });
    expect(couponScope('5')).toEqual({
      items: ['gsp', 'eu-gsp', 'ctgc-swabs', 'mgen'],
      itemsNeedOneOf: ['gsp', 'eu-gsp'],
    });
  });
});

describe('referral codes', () => {
  it('ignores a missing code and one too short for the classic check', () => {
    expect(referralCode(null)).toBeNull();
    expect(referralCode('  ')).toBeNull();
    expect(referralCode('AB12')).toBeNull();
    expect(referralCode(' AMBASSADOR7 ')).toBe('AMBASSADOR7');
  });
});

describe('producer code groups', () => {
  it('splits sixteen digits and refuses anything else', () => {
    expect(codeGroups('1234 5678-9012 3456')).toEqual([
      '1234',
      '5678',
      '9012',
      '3456',
    ]);
    expect(codeGroups('1234')).toBeNull();
    expect(codeGroups("1234567890123456' OR 1=1")).toBeNull();
  });
});

describe('facilities from vctfac', () => {
  const base = {
    idctfac: 9999,
    company: ' Sample Draw Site ',
    facilitystreet1: '1 Main St',
    facilitystreet2: '',
    facilitycity: 'Phoenix',
    statecondensed: 'AZ',
    facilitystatecondensed: null,
    facilityzipcode: '85018',
    facilitycountrycondensed: 'US',
    facilitylatitude: 33.4,
    facilitylongitude: -111.9,
    telephone: '555',
    officehours: '8-3',
    fee: 25,
    sfee: 35,
    status: 2,
    swabs: 1,
    tts: 1,
    ikms: 0,
    europesite: 0,
  };

  it('maps an associated facility in the United States', () => {
    expect(toFacility(base)).toMatchObject({
      id: 9999,
      name: 'Sample Draw Site',
      addressLines: ['1 Main St'],
      state: 'AZ',
      sites: ['tts'],
      region: 'us',
      owned: false,
      drawFeeCents: 2500,
      collectsSwabs: true,
      kitsOnSite: false,
      shipping: { nextBusinessDayCents: 3500, saturdayDeliveryCents: 6500 },
      calendar: { weekdays: [1, 2, 3, 4, 5] },
    });
  });

  it('applies the rules the classic pages hard-code by facility', () => {
    expect(toFacility({ ...base, idctfac: 4, sfee: 0 })).toMatchObject({
      owned: true,
      calendar: { weekdays: [1, 2, 3, 4, 5, 6] },
    });
    expect(
      toFacility({ ...base, idctfac: 4, sfee: 0 }).shipping,
    ).toBeUndefined();
    expect(
      toFacility({ ...base, idctfac: 753, facilitycountrycondensed: 'CO' })
        .shipping,
    ).toEqual({ nextBusinessDayCents: 9500 });
    const utrecht = toFacility({
      ...base,
      idctfac: 1161,
      europesite: 1,
      facilitycountrycondensed: 'NL',
      sfee: 0,
    });
    expect(utrecht.region).toBe('eu');
    expect(utrecht.prices).toEqual({ 'eu-gsp': 17500 });
    expect(utrecht.appointment?.url).toContain('appointmentType');
    expect(utrecht.shipping).toBeUndefined();
  });
});
