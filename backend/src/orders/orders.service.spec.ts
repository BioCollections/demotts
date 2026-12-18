import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AttemptLimiter } from '../auth/attempt-limiter';
import type { SessionUser } from '../auth/session.types';
import type { Facility } from '../facilities/facility';
import type { Mailer, OutgoingMail } from '../mail/mailer';
import type { Site } from '../site/sites';
import { StaticCatalogue } from './catalogues';
import type { PlaceOrderDto } from './dto/order.dto';
import {
  EMPTY_SEED,
  MemoryCoupons,
  MemoryDiscounts,
  MemoryFacilities,
  MemoryHolidays,
  MemoryMemberships,
  MemoryOrders,
  MemoryProducerCodes,
  MemoryProfiles,
  type OrderSeed,
} from './memory-order-data';
import { OrdersService, invoiceNumber } from './orders.service';
import {
  FAKE_TOKENS,
  FakePaymentGateway,
  PaymentGateway,
  PaymentUnconfirmedError,
  type BrowserPayment,
  type ChargeRequest,
  type ChargeResult,
} from './payment';
import type { OrderProfile } from './sources';

const site: Site = {
  id: 'tts',
  name: 'Talent Testing Service',
  loginKinds: ['talent', 'producer'],
  sessionCookie: 'tts_session',
  origins: ['http://localhost:3021'],
};
const talent: SessionUser = {
  kind: 'talent',
  accountId: 1,
  email: 'talent@example.test',
  firstName: 'Dana',
  lastName: 'Rivera',
};
const member: SessionUser = { ...talent, accountId: 2 };

const lab: Facility = {
  id: 10,
  name: 'Own lab',
  addressLines: ['1 Main St'],
  city: 'Miami',
  state: 'FL',
  postalCode: '33101',
  country: 'US',
  latitude: 0,
  longitude: 0,
  phone: '(305) 555-0100',
  sites: ['tts', 'ikms'],
  region: 'us',
  owned: true,
  drawFeeCents: 0,
  collectsSwabs: true,
  kitsOnSite: true,
  calendar: { weekdays: [1, 2, 3, 4, 5, 6] },
};
const profile = (accountId: number, over = {}): OrderProfile => ({
  accountId,
  activated: true,
  mhqValid: true,
  governmentIdValid: true,
  hbsagReactive: false,
  hcvReactive: false,
  clearId: true,
  hasOrderedBefore: false,
  retestItems: [],
  reminderDays: 14,
  agentId: null,
  lastFacilityId: null,
  referralCode: null,
  ...over,
});
const CODE = '7100000000004321';

const seed = (): OrderSeed => ({
  ...EMPTY_SEED,
  facilities: [lab],
  profiles: [
    profile(1),
    profile(2),
    profile(3, { mhqValid: false }),
    profile(4, { referralCode: 'AMBASSADOR7', clearId: false }),
    profile(5, { activated: false, governmentIdValid: false }),
  ],
  agents: [{ site: 'tts', id: 801, name: 'Sample Agency' }],
  coupons: [
    {
      code: 'SAVE10',
      percent: 10,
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
    },
  ],
  producerCodes: [
    {
      code: CODE,
      itemIds: ['gsp'],
      valueCents: 19000,
      used: false,
      redeemable: true,
    },
  ],
  memberships: [
    {
      accountId: 2,
      hasMembership: true,
      covered: true,
      reasons: [],
      planName: 'Unlimited Pass',
      shippingIncluded: false,
      period: { id: 5001, start: '2026-12-01', end: '2027-01-01' },
    },
  ],
});

// Wednesday. "Today" is pinned to the Monday before it.
const VISIT = '2026-12-16';
let key = 0;
const order = (over: Partial<PlaceOrderDto> = {}): PlaceOrderDto => ({
  facilityId: 10,
  visitDate: VISIT,
  items: ['gsp'],
  expectedTotalCents: 15500,
  consent: true,
  idempotencyKey: `test-key-${String(++key).padStart(8, '0')}`,
  paymentToken: FAKE_TOKENS.approve,
  reminderDays: 7,
  agentId: 801,
  ...over,
});

/** Stands in for a real provider: remembers what it was asked and answers as told. */
class StubGateway extends PaymentGateway {
  readonly provider = 'authorizenet';
  readonly available = true;
  readonly requests: ChargeRequest[] = [];
  answer: ChargeResult | Error = {
    status: 'approved',
    transactionId: '60012345678',
    cardBrand: 'Visa',
    cardLast4: '1111',
  };
  browser(): BrowserPayment {
    return { provider: this.provider, available: true };
  }
  charge(request: ChargeRequest): Promise<ChargeResult> {
    this.requests.push(request);
    return this.answer instanceof Error
      ? Promise.reject(this.answer)
      : Promise.resolve(this.answer);
  }
  void(): Promise<void> {
    return Promise.resolve();
  }
}

function setup<G extends PaymentGateway = FakePaymentGateway>(custom?: G) {
  const data = seed();
  const gateway = (custom ?? new FakePaymentGateway()) as G;
  const charge = jest.spyOn(gateway as PaymentGateway, 'charge');
  const orders = new MemoryOrders();
  const memberships = new MemoryMemberships(data);
  const profiles = new MemoryProfiles(data);
  const sent: OutgoingMail[] = [];
  const mailer: Mailer = {
    send: (mail) => {
      sent.push(mail);
      return Promise.resolve();
    },
  };
  const service = new OrdersService(
    true,
    new MemoryFacilities(data),
    new MemoryHolidays(data),
    new StaticCatalogue(),
    profiles,
    new MemoryCoupons(data),
    new MemoryProducerCodes(data),
    memberships,
    new MemoryDiscounts(data),
    orders,
    gateway,
    new AttemptLimiter(),
    mailer,
    new ConfigService(),
  );
  jest.spyOn(service, 'today').mockReturnValue('2026-12-14');
  return { service, gateway, charge, orders, memberships, profiles, sent };
}

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpException) {
      return {
        status: error.getStatus(),
        ...(error.getResponse() as { code: string; message: string }),
      };
    }
    throw error;
  }
  throw new Error('expected the call to be refused');
};

describe('OrdersService', () => {
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('only lets talents with a valid questionnaire order', async () => {
    const { service } = setup();
    expect(
      await failure(service.quote(site, { ...talent, kind: 'producer' }, {})),
    ).toMatchObject({ status: 403, code: 'NOT_FOR_ACCOUNT_TYPE' });
    expect(
      await failure(service.quote(site, { ...talent, accountId: 3 }, {})),
    ).toMatchObject({ status: 403, code: 'MHQ_REQUIRED' });
    expect(
      await service.options(site, { ...talent, accountId: 3 }),
    ).toMatchObject({ blocker: { code: 'MHQ_REQUIRED' } });
  });

  it('waits for an activated account, and lists everything missing', async () => {
    const { service } = setup();
    expect(
      await failure(service.quote(site, { ...talent, accountId: 5 }, {})),
    ).toMatchObject({ status: 403, code: 'ACCOUNT_NOT_ACTIVATED' });
    const options = await service.options(site, { ...talent, accountId: 5 });
    expect(
      'blockers' in options ? (options.blockers ?? []).map((b) => b.code) : [],
    ).toEqual(['ACCOUNT_NOT_ACTIVATED', 'GOVERNMENT_ID_REQUIRED']);
  });

  it('prices a partial selection without failing', async () => {
    const { service } = setup();
    const none = await service.quote(site, talent, {});
    expect(none.problems.map((p) => p.code)).toEqual(['NO_FACILITY']);
    const noDate = await service.quote(site, talent, {
      facilityId: 10,
      items: ['gsp'],
    });
    expect(noDate.totalCents).toBe(15500);
    expect(noDate.problems.map((p) => p.code)).toEqual(['NO_DATE']);
  });

  it('places a paid order and does the bookkeeping', async () => {
    const { service, charge, profiles, sent } = setup();
    const placed = await service.place(
      site,
      talent,
      order({ couponCode: 'save10', expectedTotalCents: 13900 }),
    );
    expect(placed).toMatchObject({
      reference: `CT-${placed.id}`,
      status: 'confirmed',
      totalCents: 13900,
      settlement: 'card',
      couponCode: 'SAVE10',
      visitDate: VISIT,
      card: { last4: '0000' },
    });
    expect(placed).not.toHaveProperty('idempotencyKey');
    expect(charge).toHaveBeenCalledTimes(1);
    expect(charge.mock.calls[0][0]).toMatchObject({ amountCents: 13900 });
    expect(await profiles.get('tts', 1)).toMatchObject({
      reminderDays: 7,
      agentId: 801,
      lastFacilityId: 10,
    });
    expect(sent[0].subject).toBe(
      `Purchase Order Confirmation # CT-${placed.id}`,
    );
    expect(sent[0].text).toContain('Coupon SAVE10: -$16.00');

    // The coupon is once per person.
    const again = await service.quote(site, talent, {
      facilityId: 10,
      visitDate: VISIT,
      items: ['gsp'],
      couponCode: 'SAVE10',
    });
    expect(again.problems[0]).toMatchObject({ code: 'COUPON_ALREADY_USED' });
    expect(await service.list(site, talent)).toHaveLength(1);
    expect(await failure(service.get(site, member, placed.id))).toMatchObject({
      status: 404,
    });
  });

  it('charges its own price, never the one the browser sends', async () => {
    const { service, charge, orders } = setup();
    const refused = await failure(
      service.place(site, talent, order({ expectedTotalCents: 100 })),
    );
    expect(refused).toMatchObject({ status: 409, code: 'PRICE_CHANGED' });
    expect(charge).not.toHaveBeenCalled();
    expect(await orders.list('tts', 1)).toEqual([]);
  });

  it('refuses an order with problems before taking any money', async () => {
    const { service, charge } = setup();
    expect(
      await failure(
        service.place(site, talent, order({ visitDate: '2026-12-20' })),
      ),
    ).toMatchObject({ status: 422, code: 'ORDER_NOT_READY' });
    expect(
      await failure(
        service.place(
          site,
          talent,
          order({ couponCode: 'NOPE', expectedTotalCents: 15500 }),
        ),
      ),
    ).toMatchObject({ status: 422, message: 'Invalid or expired Coupon Code' });
    expect(
      await failure(service.place(site, talent, order({ agentId: 999 }))),
    ).toMatchObject({ status: 400, code: 'UNKNOWN_AGENT' });
    expect(
      await failure(
        service.place(site, talent, order({ paymentToken: undefined })),
      ),
    ).toMatchObject({ status: 400, code: 'PAYMENT_REQUIRED' });
    expect(charge).not.toHaveBeenCalled();
  });

  it('creates no order when the card is declined', async () => {
    const { service, orders } = setup();
    expect(
      await failure(
        service.place(
          site,
          talent,
          order({ paymentToken: FAKE_TOKENS.decline }),
        ),
      ),
    ).toMatchObject({ status: 402, code: 'PAYMENT_DECLINED' });
    expect(await orders.list('tts', 1)).toEqual([]);
  });

  it('returns the same order, with one charge, when the same submit arrives twice', async () => {
    const { service, charge } = setup();
    const dto = order();
    const first = await service.place(site, talent, dto);
    const second = await service.place(site, talent, dto);
    expect(second.id).toBe(first.id);
    expect(charge).toHaveBeenCalledTimes(1);
  });

  it('holds an order whose payment is under review and does not count the coupon yet', async () => {
    const { service, sent } = setup();
    const placed = await service.place(
      site,
      talent,
      order({
        couponCode: 'SAVE10',
        expectedTotalCents: 13900,
        paymentToken: FAKE_TOKENS.hold,
      }),
    );
    expect(placed.status).toBe('held');
    expect(sent[0].subject).toContain('Payment Held for Review');
    const again = await service.quote(site, talent, {
      facilityId: 10,
      visitDate: VISIT,
      items: ['gsp'],
      couponCode: 'SAVE10',
    });
    expect(again.applied.coupon).toBeDefined();
  });

  it('redeems a producer code once, without a payment', async () => {
    const { service, charge } = setup();
    const dto = order({
      producerCode: '7100 0000 0000 4321',
      items: [],
      expectedTotalCents: 0,
      paymentToken: undefined,
    });
    const placed = await service.place(site, talent, dto);
    expect(placed).toMatchObject({
      settlement: 'producer-code',
      totalCents: 0,
      itemIds: ['gsp'],
      producerCodeLast4: '4321',
      producerCodeValueCents: 19000,
    });
    expect(placed).not.toHaveProperty('producerCode');
    expect(charge).not.toHaveBeenCalled();
    expect(
      await failure(
        service.place(site, member, {
          ...dto,
          idempotencyKey: 'another-key-00000001',
        }),
      ),
    ).toMatchObject({ status: 422, message: 'Code already used' });
  });

  it('gives the code back and voids the charge when the order cannot be saved', async () => {
    const { service, gateway, orders } = setup();
    jest.spyOn(orders, 'create').mockRejectedValueOnce(new Error('db down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const refused = await failure(service.place(site, talent, order()));
    expect(refused).toMatchObject({ status: 500, code: 'ORDER_FAILED' });
    expect(refused.message).toContain('payment has been reversed');
    expect(gateway.voided).toHaveLength(1);

    const code = order({
      producerCode: CODE,
      expectedTotalCents: 0,
      paymentToken: undefined,
    });
    jest.spyOn(orders, 'create').mockRejectedValueOnce(new Error('db down'));
    await failure(service.place(site, talent, code));
    // The code was released, so the retry goes through.
    const retried = await service.place(site, talent, {
      ...code,
      idempotencyKey: 'retry-key-0000000001',
    });
    expect(retried.settlement).toBe('producer-code');
  });

  it('counts a covered order against the membership period', async () => {
    const { service, charge, memberships } = setup();
    const placed = await service.place(
      site,
      member,
      order({
        items: ['gsp', 'mgen'],
        expectedTotalCents: 0,
        paymentToken: undefined,
        agentId: null,
      }),
    );
    expect(placed).toMatchObject({
      settlement: 'membership',
      membershipPeriodId: 5001,
      totalCents: 0,
    });
    expect(charge).not.toHaveBeenCalled();
    expect(memberships.recorded).toEqual([
      { periodId: 5001, orderId: placed.id },
    ]);
  });

  it('prices without a membership, and says so, when the membership service is down', async () => {
    const { service, memberships } = setup();
    jest.spyOn(memberships, 'status').mockRejectedValue(new Error('timeout'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const quote = await service.quote(site, member, {
      facilityId: 10,
      visitDate: VISIT,
      items: ['gsp'],
    });
    expect(quote.totalCents).toBe(15500);
    expect(quote.notices[0]).toContain('could not check for a membership');
  });

  it('stops code guessing after ten wrong codes', async () => {
    const { service } = setup();
    const attempt = (couponCode: string) =>
      service.quote(site, talent, { facilityId: 10, couponCode });
    for (let i = 0; i < 10; i++) {
      expect((await attempt(`WRONG${i}`)).problems[0].code).toBe(
        'COUPON_INVALID',
      );
    }
    // Even a real code is refused while locked out.
    expect((await attempt('SAVE10')).problems[0].code).toBe(
      'TOO_MANY_ATTEMPTS',
    );
  });

  describe('with a real payment provider', () => {
    const billing = {
      firstName: 'Ana',
      lastName: 'Pérez',
      address: '12 Ocean Dr',
      zip: '33139',
      country: 'US',
    };

    it('needs the name, billing address and ZIP code with a typed card', async () => {
      const { service, gateway } = setup(new StubGateway());
      for (const incomplete of [
        undefined,
        { ...billing, address: ' ' },
        { ...billing, zip: undefined },
        { ...billing, lastName: '' },
      ]) {
        expect(
          await failure(
            service.place(
              site,
              talent,
              order({ paymentToken: 'nonce', billing: incomplete }),
            ),
          ),
        ).toMatchObject({ status: 400, code: 'BILLING_REQUIRED' });
      }
      expect(gateway.requests).toHaveLength(0);
    });

    it('charges a card with the classic invoice number and records who paid', async () => {
      const { service, gateway, orders } = setup(new StubGateway());
      const placed = await service.place(
        site,
        talent,
        order({ paymentToken: 'nonce', billing }),
        '203.0.113.9',
      );
      const [request] = gateway.requests;
      expect(request).toMatchObject({
        site: 'tts',
        method: 'card',
        token: 'nonce',
        amountCents: 15500,
        currency: 'USD',
        description: 'Blood Drawing and Processing Fee (Talent ID # 1)',
        customer: { id: 1, email: talent.email },
        billing,
        ip: '203.0.113.9',
      });
      // 0 for a card, the time as yyMMddHHmmss, then the account number.
      expect(request.reference).toMatch(/^0\d{12}1$/);
      expect(placed.card).toEqual({
        brand: 'Visa',
        last4: '1111',
        method: 'card',
      });
      const [saved] = await orders.list('tts', 1);
      expect(saved.payment).toEqual({
        transactionId: '60012345678',
        method: 'card',
        cardBrand: 'Visa',
        cardLast4: '1111',
        reference: request.reference,
        payerFirstName: 'Ana',
        payerLastName: 'Pérez',
      });
    });

    it('charges a wallet without typed billing details, under the account name', async () => {
      const { service, gateway } = setup(new StubGateway());
      const placed = await service.place(
        site,
        talent,
        order({ paymentMethod: 'apple-pay', paymentToken: '{"data":"x"}' }),
      );
      const [request] = gateway.requests;
      expect(request.method).toBe('apple-pay');
      expect(request.reference).toMatch(/^1\d{12}1$/);
      expect(request.billing).toEqual({
        firstName: talent.firstName,
        lastName: talent.lastName,
      });
      expect(placed.card?.method).toBe('apple-pay');
    });

    it('does not say "not charged" when the provider never answers', async () => {
      const gateway = new StubGateway();
      gateway.answer = new PaymentUnconfirmedError('no answer');
      const { service, orders } = setup(gateway);
      const refused = await failure(
        service.place(site, talent, order({ paymentToken: 'nonce', billing })),
      );
      expect(refused).toMatchObject({
        status: 502,
        code: 'PAYMENT_UNCONFIRMED',
      });
      expect(refused.message).not.toMatch(/not been charged/);
      expect(await orders.list('tts', 1)).toEqual([]);
    });

    it('says "not charged" when the provider refuses the request itself', async () => {
      const gateway = new StubGateway();
      gateway.answer = new Error('E00007 User authentication failed');
      const { service } = setup(gateway);
      const refused = await failure(
        service.place(site, talent, order({ paymentToken: 'nonce', billing })),
      );
      expect(refused).toMatchObject({ status: 500, code: 'ORDER_FAILED' });
      expect(refused.message).toMatch(/not been charged/);
    });
  });

  describe('invoice numbers', () => {
    it('are numbered as the classic pages number them, in the lab time zone', () => {
      const at = new Date('2026-12-16T21:05:09Z'); // 4:05:09 PM in Florida
      expect(invoiceNumber('card', 123456, at, 'America/New_York')).toBe(
        '0261216160509123456',
      );
      expect(invoiceNumber('google-pay', 7, at, 'America/New_York')).toBe(
        '12612161605097',
      );
    });
  });

  describe('on IKMS', () => {
    const ikms: Site = {
      ...site,
      id: 'ikms',
      name: 'I Know My Status',
      sessionCookie: 'ikms_session',
    };
    const referred: SessionUser = { ...talent, accountId: 4 };

    it("records the ambassador's referral code with the order", async () => {
      const { service } = setup();
      const options = await service.options(ikms, referred);
      expect(options).toMatchObject({ referralCode: 'AMBASSADOR7' });
      expect(
        (options as { catalogues: { referralCodes: boolean }[] }).catalogues,
      ).toEqual([expect.objectContaining({ referralCodes: true })]);

      const placed = await service.place(
        ikms,
        referred,
        order({ agentId: undefined }),
      );
      expect(placed).toMatchObject({ referralCode: 'AMBASSADOR7' });
      // Nothing is taken off the price for it.
      expect(placed.totalCents).toBe(15500);
    });

    it('leaves the referral code out of a TTS order', async () => {
      const { service } = setup();
      const options = await service.options(site, referred);
      expect(
        (options as { catalogues: { referralCodes: boolean }[] }).catalogues,
      ).toEqual([expect.objectContaining({ referralCodes: false })]);
      const placed = await service.place(
        site,
        referred,
        order({ agentId: undefined }),
      );
      expect(placed).not.toHaveProperty('referralCode');
    });

    it('asks for a Clear ID before taking a coupon, as on TTS', async () => {
      const { service } = setup();
      for (const each of [ikms, site]) {
        const quote = await service.quote(each, referred, {
          facilityId: 10,
          visitDate: VISIT,
          items: ['gsp'],
          couponCode: 'SAVE10',
        });
        expect(quote.problems).toEqual([
          expect.objectContaining({ code: 'COUPON_NEEDS_CLEAR_ID' }),
        ]);
        expect(quote.totalCents).toBe(15500);
      }
    });

    it('offers the panel with swabs and MGEN as a combination', async () => {
      const { service } = setup();
      const options = (await service.options(ikms, referred)) as {
        catalogues: { bundles: { itemIds: string[] }[] }[];
      };
      expect(
        options.catalogues[0].bundles.map((bundle) => bundle.itemIds),
      ).toEqual([
        ['gsp', 'ctgc-swabs'],
        ['gsp', 'ctgc-swabs', 'mgen'],
      ]);
      const quote = await service.quote(ikms, referred, {
        facilityId: 10,
        visitDate: VISIT,
        items: ['gsp', 'ctgc-swabs', 'mgen'],
      });
      expect(quote.problems).toEqual([]);
      expect(quote.totalCents).toBe(23000);
    });
  });

  it('answers 503 when no order data is configured', async () => {
    const data = EMPTY_SEED;
    const service = new OrdersService(
      false,
      new MemoryFacilities(data),
      new MemoryHolidays(data),
      new StaticCatalogue(),
      new MemoryProfiles(data),
      new MemoryCoupons(data),
      new MemoryProducerCodes(data),
      new MemoryMemberships(data),
      new MemoryDiscounts(data),
      new MemoryOrders(),
      new FakePaymentGateway(),
      new AttemptLimiter(),
      { send: () => Promise.resolve() },
      new ConfigService(),
    );
    expect(await service.options(site, talent)).toEqual({ available: false });
    expect(await failure(service.quote(site, talent, {}))).toMatchObject({
      status: 503,
      code: 'ORDERING_UNAVAILABLE',
    });
  });
});
