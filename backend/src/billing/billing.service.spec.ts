import { ConfigService } from '@nestjs/config';
import type { SessionUser } from '../auth/session.types';
import {
  loadDashboardSeed,
  MemoryDashboard,
} from '../dashboard/memory-dashboard';
import { Mailer, type OutgoingMail } from '../mail/mailer';
import { loadOrderSeed, MemoryMemberships } from '../orders/memory-order-data';
import {
  FAKE_CARDS,
  FakePaymentGateway,
  PaymentGateway,
  PaymentUnconfirmedError,
} from '../orders/payment';
import { Memberships, type MembershipStatus } from '../orders/sources';
import type { Site, SiteId } from '../site/sites';
import {
  BillingSource,
  NoBillingSource,
  type MembershipRecord,
} from './billing';
import {
  billingStatus,
  BillingService,
  cardBrandName,
} from './billing.service';
import {
  loadBillingSeed,
  MemoryBilling,
  monthStart,
  type BillingSeed,
} from './memory-billing';

const TODAY = '2026-12-17';
const MEMBER = 900005;
const NOT_A_MEMBER = 900001;
const ABROAD = 900007;
const site = (id: 'tts' | 'ikms') =>
  ({
    id,
    name: id === 'tts' ? 'Talent Testing Service' : 'iKnowMyStatus',
    origins: [`https://${id}.example.test`],
    loginKinds: ['talent'],
    sessionCookie: `sample_${id}`,
  }) satisfies Site;
const talent = (accountId: number): SessionUser => ({
  kind: 'talent',
  accountId,
  email: 'someone@example.test',
  firstName: 'Sample',
  lastName: 'Person',
});

class FixedMembership extends Memberships {
  constructor(private readonly answer: MembershipStatus | Error) {
    super();
  }
  status() {
    return this.answer instanceof Error
      ? Promise.reject(this.answer)
      : Promise.resolve(this.answer);
  }
  recordOrder() {
    return Promise.resolve();
  }
}

/** The sample billing with one membership swapped for another state. */
class Edited extends MemoryBilling {
  constructor(private readonly change: Partial<MembershipRecord>) {
    super(loadBillingSeed('dev-billing-data.json'), () => TODAY);
  }
  async membership(accountId: number, today: string) {
    const record = await super.membership(accountId, today);
    return record ? { ...record, ...this.change } : null;
  }
}

class Outbox extends Mailer {
  readonly sent: OutgoingMail[] = [];
  send(mail: OutgoingMail) {
    this.sent.push(mail);
    return Promise.resolve();
  }
}

const people = () =>
  new MemoryDashboard(
    loadDashboardSeed('dev-dashboard-data.json'),
    'America/New_York',
    () => TODAY,
  );

function setup(
  options: {
    source?: BillingSource;
    memberships?: Memberships;
    gateway?: PaymentGateway;
    mailer?: Mailer;
  } = {},
) {
  return new BillingService(
    options.source ??
      new MemoryBilling(loadBillingSeed('dev-billing-data.json'), () => TODAY),
    people(),
    options.memberships ??
      new MemoryMemberships(loadOrderSeed('dev-order-data.json')),
    options.gateway ?? new FakePaymentGateway(),
    options.mailer ?? new Outbox(),
    new ConfigService({
      BUSINESS_TIME_ZONE: 'America/New_York',
      MEMBERSHIP_REVIEW_EMAIL: 'finance@example.test',
    }),
  );
}

describe('billing page (classic membership.asp)', () => {
  beforeAll(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(new Date(`${TODAY}T15:00:00Z`));
  });
  afterAll(() => jest.useRealTimers());

  it('shows a member their plan, renewal date, cards and payments', async () => {
    const view = await setup().view(site('tts'), talent(MEMBER));
    expect(view.offered).toBe(true);
    expect(view.membership).toMatchObject({
      planName: 'TTS Unlimited Pass',
      status: 'active',
      priceCents: 39900,
      memberSince: '2026-10-01',
      renewsOn: '2027-01-01',
      periodPaid: true,
      amountDueCents: null,
      orders: { used: 1, limit: null },
      covers: true,
    });
    // A member is not offered plans to join.
    expect(view.plans).toEqual([]);
    expect(view.cards.map((card) => [card.last4, card.isDefault])).toEqual([
      ['1111', true],
      ['4444', false],
    ]);
    expect(view.payments).toHaveLength(3);
    expect(view.payments[0]).toMatchObject({
      periodStart: '2026-12-01',
      periodEnd: '2027-01-01',
      planName: 'TTS Unlimited Pass',
      status: 'paid',
      card: { brand: 'Visa', last4: '1111' },
    });
  });

  it('names the plans after the site', async () => {
    const view = await setup().view(site('ikms'), talent(MEMBER));
    expect(view.membership?.planName).toBe('IKMS Unlimited Pass');
  });

  it('offers the plans, cheapest first, to someone with no membership', async () => {
    const view = await setup().view(site('tts'), talent(NOT_A_MEMBER));
    expect(view.membership).toBeNull();
    expect(view.plans.map((plan) => plan.name)).toEqual([
      'TTS Monthly Pass',
      'TTS Twice Monthly Pass',
      'TTS Unlimited Pass',
    ]);
    expect(view.plans[0].ordersPerPeriod).toBe(1);
    expect(view.cards).toEqual([]);
    expect(view.payments).toEqual([]);
  });

  it('offers no plans outside the US and Canada', async () => {
    class Abroad extends MemoryDashboard {
      async person(siteId: SiteId, accountId: number) {
        const found = await super.person(siteId, accountId);
        return found ? { ...found, countryId: 77 } : null;
      }
    }
    const service = new BillingService(
      new MemoryBilling(loadBillingSeed('dev-billing-data.json'), () => TODAY),
      new Abroad(
        loadDashboardSeed('dev-dashboard-data.json'),
        'America/New_York',
        () => TODAY,
      ),
      new MemoryMemberships(loadOrderSeed('dev-order-data.json')),
      new FakePaymentGateway(),
      new Outbox(),
      new ConfigService({}),
    );
    const view = await service.view(site('tts'), talent(NOT_A_MEMBER));
    expect(view.offered).toBe(false);
    expect(view.plans).toEqual([]);
  });

  it('says what a failed renewal owes, and stops promising a renewal date', async () => {
    const view = await setup({
      source: new Edited({
        status: 'past_due',
        currentPeriod: {
          end: '2027-01-01',
          paid: false,
          amountCents: 39900,
          inReview: false,
        },
      }),
    }).view(site('tts'), talent(MEMBER));
    expect(view.membership).toMatchObject({
      status: 'payment-failed',
      renewsOn: null,
      periodPaid: false,
      amountDueCents: 39900,
    });
  });

  it('tells a payment under review from one that failed', () => {
    const record = (change: Partial<MembershipRecord>) =>
      ({
        status: 'active',
        currentPeriod: {
          end: '2027-01-01',
          paid: false,
          amountCents: 1,
          inReview: true,
        },
        ...change,
      }) as MembershipRecord;
    expect(billingStatus(record({ status: 'pending_payment' }))).toBe(
      'first-payment-review',
    );
    expect(billingStatus(record({ status: 'past_due' }))).toBe(
      'renewal-payment-review',
    );
    expect(
      billingStatus(record({ status: 'past_due', currentPeriod: null })),
    ).toBe('payment-failed');
    expect(billingStatus(record({ status: 'pending_cancel' }))).toBe(
      'canceled',
    );
  });

  it('keeps the end date and the reason of a canceled membership', async () => {
    const view = await setup({
      source: new Edited({
        status: 'pending_cancel',
        endsOn: '2027-01-01',
        cancelReason: 'Too expensive',
      }),
    }).view(site('tts'), talent(MEMBER));
    expect(view.membership).toMatchObject({
      status: 'canceled',
      renewsOn: null,
      endsOn: '2027-01-01',
      cancelReason: 'Too expensive',
    });
  });

  it('stands without the membership service', async () => {
    const view = await setup({
      memberships: new FixedMembership(new Error('timeout')),
    }).view(site('tts'), talent(MEMBER));
    expect(view.membership).toMatchObject({
      status: 'active',
      orders: null,
      covers: null,
    });
  });

  it('answers 503 when billing cannot be read', async () => {
    await expect(
      setup({ source: new NoBillingSource() }).view(
        site('tts'),
        talent(MEMBER),
      ),
    ).rejects.toMatchObject({ status: 503 });
    class Broken extends MemoryBilling {
      cards(): Promise<never> {
        return Promise.reject(new Error('SELECT permission was denied'));
      }
    }
    await expect(
      setup({
        source: new Broken(
          loadBillingSeed('dev-billing-data.json'),
          () => TODAY,
        ),
      }).view(site('tts'), talent(MEMBER)),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('is for talent accounts only', async () => {
    await expect(
      setup().view(site('tts'), { ...talent(MEMBER), kind: 'producer' }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('counts months across a year end', () => {
    expect(monthStart('2026-12-17', 1)).toBe('2027-01-01');
    expect(monthStart('2027-01-31', -2)).toBe('2026-11-01');
  });
});

const ADDRESS = {
  firstName: 'Sample',
  lastName: 'Person',
  address: '1 Main St',
  city: 'Miami',
  state: 'FL',
  zip: '33101',
  country: 'US',
  phone: '3055550100',
};

/** A billing service over the sample data, with every part in reach. */
function world(change: (seed: BillingSeed) => void = () => undefined) {
  const seed = loadBillingSeed('dev-billing-data.json');
  change(seed);
  const source = new MemoryBilling(seed, () => TODAY);
  const gateway = new FakePaymentGateway();
  const mailer = new Outbox();
  const service = setup({ source, gateway, mailer });
  return { source, gateway, mailer, service };
}

const tts = site('tts');

/** Someone who agreed to the terms and keeps one card. */
async function withCard(
  service: BillingService,
  token: string = FAKE_CARDS.approves,
  accountId = NOT_A_MEMBER,
) {
  await service.acceptTerms(tts, talent(accountId), 'signup', '203.0.113.9');
  return service.addCard(tts, talent(accountId), { token, billing: ADDRESS });
}

const pastDue = (seed: BillingSeed) => {
  seed.memberships[0].status = 'past_due';
  seed.memberships[0].unpaid = true;
};

describe('billing actions (classic membership.asp)', () => {
  beforeAll(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(new Date(`${TODAY}T15:00:00Z`));
  });
  afterAll(() => jest.useRealTimers());

  it('says what the person may do', async () => {
    const { service } = world();
    const visitor = await service.view(tts, talent(NOT_A_MEMBER));
    expect(visitor.can).toEqual({
      join: true,
      addCard: true,
      changeCards: true,
      retry: false,
      cancel: false,
    });
    expect(visitor.terms?.content).toContain('Sample membership terms');
    expect(visitor.cancelReasons).toEqual([]);
    expect(visitor.payment).toMatchObject({
      provider: 'fake',
      available: true,
    });

    const member = await service.view(tts, talent(MEMBER));
    expect(member.can).toMatchObject({
      join: false,
      retry: false,
      cancel: true,
    });
    // The sample member has agreed already.
    expect(member.terms).toBeNull();
    expect(member.cancelReasons.map((reason) => reason.description)).toEqual([
      'Too expensive',
      'Not testing as often',
      'Moving away',
      'Other',
    ]);
  });

  it('never sends where a card is kept at the processor', async () => {
    const { service } = world();
    await withCard(service);
    const view = await service.view(tts, talent(NOT_A_MEMBER));
    expect(JSON.stringify(view)).not.toMatch(/FAKE-C|ProfileId/);
  });

  describe('terms', () => {
    it('must be agreed to before a card is kept, a plan joined or the default changed', async () => {
      const { service, source } = world();
      const someone = talent(NOT_A_MEMBER);
      const refused = { status: 409, response: { code: 'TERMS_REQUIRED' } };
      await expect(
        service.addCard(tts, someone, {
          token: FAKE_CARDS.approves,
          billing: ADDRESS,
        }),
      ).rejects.toMatchObject(refused);
      await expect(
        service.join(
          tts,
          someone,
          { planId: 1, expectedPriceCents: 13900 },
          '',
        ),
      ).rejects.toMatchObject(refused);
      await expect(
        service.setDefaultCard(tts, someone, 7001),
      ).rejects.toMatchObject(refused);
      expect(await source.cards(NOT_A_MEMBER)).toEqual([]);
    });

    it('records one agreement, with where it was given and from which address', async () => {
      const { service, source } = world();
      const someone = talent(NOT_A_MEMBER);
      await service.acceptTerms(
        tts,
        someone,
        'add_payment_method',
        '203.0.113.9',
      );
      await service.acceptTerms(tts, someone, 'signup', '203.0.113.10');
      expect(source.acceptances).toEqual([
        {
          accountId: NOT_A_MEMBER,
          versionId: 1,
          context: 'add_payment_method',
          ip: '203.0.113.9',
          username: `T_${NOT_A_MEMBER}`,
        },
      ]);
      expect((await service.view(tts, someone)).terms).toBeNull();
    });

    it('has nothing to accept when no terms are in force', async () => {
      const { service } = world((seed) => delete seed.terms);
      const someone = talent(NOT_A_MEMBER);
      await expect(
        service.acceptTerms(tts, someone, 'signup', ''),
      ).rejects.toMatchObject({ status: 400 });
      // And nothing stands in the way of a card.
      await expect(
        service.addCard(tts, someone, {
          token: FAKE_CARDS.approves,
          billing: ADDRESS,
        }),
      ).resolves.toMatchObject({ status: 'done' });
    });
  });

  describe('cards', () => {
    it('keeps a card; the first is the default', async () => {
      const { service } = world();
      const someone = talent(NOT_A_MEMBER);
      const first = await withCard(service);
      expect(first.message).toMatch(
        /^Your card ending in \d{4} has been saved\.$/,
      );
      await service.addCard(tts, someone, {
        token: FAKE_CARDS.approves,
        billing: ADDRESS,
      });
      const { cards } = await service.view(tts, someone);
      expect(cards.map((card) => card.isDefault)).toEqual([true, false]);
      expect(cards.every((card) => card.addedOn === TODAY)).toBe(true);
    });

    it('says so when the processor will not keep the card', async () => {
      const { service, source } = world();
      await expect(withCard(service, FAKE_CARDS.refused)).rejects.toMatchObject(
        {
          status: 400,
          response: {
            message: expect.stringMatching(
              /^We could not save this card: /,
            ) as string,
          },
        },
      );
      expect(await source.cards(NOT_A_MEMBER)).toEqual([]);
    });

    it('moves the default to another card of the same person only', async () => {
      const { service } = world();
      const member = talent(MEMBER);
      await expect(
        service.setDefaultCard(tts, member, 7002),
      ).resolves.toMatchObject({ message: 'Default payment method updated.' });
      const { cards } = await service.view(tts, member);
      expect(cards.map((card) => [card.id, card.isDefault])).toEqual([
        [7002, true],
        [7001, false],
      ]);
      // Someone else's card is not found.
      await service.acceptTerms(tts, talent(NOT_A_MEMBER), 'signup', '');
      await expect(
        service.setDefaultCard(tts, talent(NOT_A_MEMBER), 7001),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        service.removeCard(tts, talent(NOT_A_MEMBER), 7001),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('promotes the next card when the default is removed, and keeps a member’s last card', async () => {
      const { service } = world();
      const member = talent(MEMBER);
      await expect(
        service.removeCard(tts, member, 7001),
      ).resolves.toMatchObject({ message: 'The card has been removed.' });
      expect((await service.view(tts, member)).cards).toMatchObject([
        { id: 7002, isDefault: true },
      ]);
      await expect(service.removeCard(tts, member, 7002)).rejects.toMatchObject(
        {
          status: 409,
          response: { code: 'CARD_IN_USE' },
        },
      );
    });

    it('lets someone with no membership remove their only card', async () => {
      const { service } = world();
      const someone = talent(NOT_A_MEMBER);
      await withCard(service);
      const [card] = (await service.view(tts, someone)).cards;
      await service.removeCard(tts, someone, card.id);
      expect((await service.view(tts, someone)).cards).toEqual([]);
    });

    it('files brands the way the classic pages do', () => {
      expect(cardBrandName('MasterCard')).toBe('Mastercard');
      expect(cardBrandName('American Express')).toBe('AmericanExpress');
      expect(cardBrandName('Visa')).toBe('Visa');
      expect(cardBrandName(' ')).toBeNull();
    });
  });

  describe('joining a plan', () => {
    const plan = { planId: 1, expectedPriceCents: 13900 };

    it('charges the default card and starts the membership', async () => {
      const { service, mailer } = world();
      const someone = talent(NOT_A_MEMBER);
      await withCard(service);
      const outcome = await service.join(tts, someone, plan, '203.0.113.9');
      expect(outcome.status).toBe('done');
      expect(outcome.message).toMatch(
        /^Welcome! You are now enrolled in the TTS Monthly Pass plan\. Your card ending in \d{4} was charged \$139\.00\.$/,
      );
      const view = await service.view(tts, someone);
      expect(view.membership).toMatchObject({
        planName: 'TTS Monthly Pass',
        status: 'active',
        periodPaid: true,
      });
      expect(view.plans).toEqual([]);
      expect(view.payments).toMatchObject([
        { status: 'paid', amountCents: 13900 },
      ]);
      expect(view.can).toMatchObject({ join: false, cancel: true });
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0].subject).toBe(
        'Welcome to your Talent Testing Service membership',
      );
      expect(mailer.sent[0].text).toContain(`Customer ID: ${NOT_A_MEMBER}`);
    });

    it('refuses before charging: a second membership, an unknown plan, a changed price, no card, the wrong country', async () => {
      const { service, gateway } = world();
      const charged = jest.spyOn(gateway, 'chargeStored');
      await expect(
        service.join(tts, talent(MEMBER), plan, ''),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'ALREADY_MEMBER' },
      });

      const someone = talent(NOT_A_MEMBER);
      await service.acceptTerms(tts, someone, 'signup', '');
      await expect(
        service.join(tts, someone, { planId: 99, expectedPriceCents: 1 }, ''),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        service.join(tts, someone, { planId: 1, expectedPriceCents: 9900 }, ''),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'PRICE_CHANGED' },
      });
      await expect(service.join(tts, someone, plan, '')).rejects.toMatchObject({
        status: 409,
        response: { code: 'NO_CARD' },
      });

      await withCard(service, FAKE_CARDS.approves, ABROAD);
      await expect(
        service.join(tts, talent(ABROAD), plan, ''),
      ).rejects.toMatchObject({ status: 403 });
      expect(charged).not.toHaveBeenCalled();
    });

    it('starts nothing when the card is declined', async () => {
      const { service, mailer } = world();
      const someone = talent(NOT_A_MEMBER);
      await withCard(service, FAKE_CARDS.declines);
      await expect(service.join(tts, someone, plan, '')).rejects.toMatchObject({
        status: 402,
        response: {
          message: 'We could not process the payment: The card was declined.',
        },
      });
      expect((await service.view(tts, someone)).membership).toBeNull();
      expect(mailer.sent).toEqual([]);
    });

    it('waits for approval when the processor holds the payment', async () => {
      const { service, source, mailer } = world();
      const someone = talent(NOT_A_MEMBER);
      await withCard(service, FAKE_CARDS.held);
      const outcome = await service.join(tts, someone, plan, '');
      expect(outcome.status).toBe('review');
      expect(outcome.message).toMatch(
        /being reviewed .* Transaction ID: FAKE-/,
      );
      const view = await service.view(tts, someone);
      expect(view.membership).toMatchObject({
        status: 'first-payment-review',
        periodPaid: false,
      });
      expect(view.payments).toMatchObject([{ status: 'review' }]);
      // Nothing more can be paid or joined while it is looked at.
      expect(view.can).toMatchObject({
        join: false,
        retry: false,
        cancel: false,
      });
      expect(source.reviews).toHaveLength(1);
      expect(source.reviews[0]).toMatchObject({
        accountId: NOT_A_MEMBER,
        kind: 'MEMBERSHIP_JOIN',
        charge: { amountCents: 13900, username: `T_${NOT_A_MEMBER}` },
      });
      expect(source.reviews[0].charge.refId).toMatch(/^IKMSM0\d+$/);
      expect(source.reviews[0].charge.refId.length).toBeLessThanOrEqual(20);
      // The customer is told to wait, and finance to look.
      expect(mailer.sent.map((mail) => mail.to)).toEqual([
        expect.stringMatching(/@example\.test$/),
        'finance@example.test',
      ]);
    });

    it('reverses the charge when the membership cannot be written down', async () => {
      class Full extends MemoryBilling {
        join(): Promise<void> {
          return Promise.reject(new Error('disk full'));
        }
      }
      const source = new Full(
        loadBillingSeed('dev-billing-data.json'),
        () => TODAY,
      );
      const gateway = new FakePaymentGateway();
      const service = setup({ source, gateway });
      await withCard(service);
      await expect(
        service.join(tts, talent(NOT_A_MEMBER), plan, ''),
      ).rejects.toMatchObject({
        status: 500,
        response: {
          message: expect.stringContaining('has been reversed') as string,
        },
      });
      expect(gateway.voided).toHaveLength(1);
    });

    it('promises nothing when the processor does not answer', async () => {
      class Silent extends FakePaymentGateway {
        chargeStored(): Promise<never> {
          return Promise.reject(new PaymentUnconfirmedError('no answer'));
        }
      }
      const source = new MemoryBilling(
        loadBillingSeed('dev-billing-data.json'),
        () => TODAY,
      );
      const service = setup({ source, gateway: new Silent() });
      await withCard(service);
      await expect(
        service.join(tts, talent(NOT_A_MEMBER), plan, ''),
      ).rejects.toMatchObject({
        status: 502,
        response: { code: 'PAYMENT_UNCONFIRMED' },
      });
      expect(await source.membership(NOT_A_MEMBER, TODAY)).toBeNull();
    });

    it('takes one payment for two clicks', async () => {
      const { service, gateway } = world();
      const someone = talent(NOT_A_MEMBER);
      await withCard(service);
      const charged = jest.spyOn(gateway, 'chargeStored');
      const results = await Promise.allSettled([
        service.join(tts, someone, plan, ''),
        service.join(tts, someone, plan, ''),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(charged).toHaveBeenCalledTimes(1);
    });
  });

  describe('paying a failed renewal again', () => {
    it('charges the default card and makes the membership active again', async () => {
      const { service, mailer } = world(pastDue);
      const member = talent(MEMBER);
      const before = await service.view(tts, member);
      expect(before.membership?.status).toBe('payment-failed');
      expect(before.can).toMatchObject({ retry: true, cancel: true });
      const outcome = await service.retry(tts, member, '203.0.113.9');
      expect(outcome).toEqual({
        status: 'done',
        message:
          'Thank you! Your payment went through and your TTS Unlimited Pass membership is active again. Your card ending in 1111 was charged $399.00.',
      });
      const after = await service.view(tts, member);
      expect(after.membership).toMatchObject({
        status: 'active',
        periodPaid: true,
      });
      expect(after.can.retry).toBe(false);
      expect(mailer.sent).toEqual([]);
    });

    it('has nothing to pay when the membership is paid up', async () => {
      const { service, gateway } = world();
      const charged = jest.spyOn(gateway, 'chargeStored');
      await expect(
        service.retry(tts, talent(MEMBER), ''),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'NOTHING_TO_PAY' },
      });
      expect(charged).not.toHaveBeenCalled();
    });

    it('does not pay twice while a payment is under review', async () => {
      const { service, source, gateway } = world((seed) => {
        pastDue(seed);
        seed.cards[0].charge = 'held';
      });
      const member = talent(MEMBER);
      const outcome = await service.retry(tts, member, '');
      expect(outcome.status).toBe('review');
      expect(source.reviews).toMatchObject([{ kind: 'MEMBERSHIP_RENEWAL' }]);
      expect(source.reviews[0].charge.refId).toMatch(/^IKMSR0/);
      expect((await service.view(tts, member)).membership?.status).toBe(
        'renewal-payment-review',
      );
      const charged = jest.spyOn(gateway, 'chargeStored');
      await expect(service.retry(tts, member, '')).rejects.toMatchObject({
        status: 409,
        response: { code: 'PAYMENT_IN_REVIEW' },
      });
      expect(charged).not.toHaveBeenCalled();
    });

    it('leaves the membership past due when the card is declined again', async () => {
      const { service } = world((seed) => {
        pastDue(seed);
        seed.cards[0].charge = 'declines';
      });
      const member = talent(MEMBER);
      await expect(service.retry(tts, member, '')).rejects.toMatchObject({
        status: 402,
      });
      expect((await service.view(tts, member)).membership?.status).toBe(
        'payment-failed',
      );
    });
  });

  describe('canceling', () => {
    it('keeps the benefits to the end of the paid period', async () => {
      const { service } = world();
      const member = talent(MEMBER);
      await expect(
        service.cancel(tts, member, { reasonId: 1 }),
      ).resolves.toEqual({
        status: 'done',
        message:
          'Your membership has been canceled. You will keep your benefits until the end of your paid period.',
      });
      const view = await service.view(tts, member);
      expect(view.membership).toMatchObject({
        status: 'canceled',
        renewsOn: null,
        endsOn: '2027-01-01',
        cancelReason: 'Too expensive',
      });
      expect(view.can).toMatchObject({ cancel: false, join: false });
      // It cannot be canceled twice.
      await expect(
        service.cancel(tts, member, { reasonId: 1 }),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('needs a reason from the list, and a membership', async () => {
      const { service } = world();
      await expect(
        service.cancel(tts, talent(MEMBER), { reasonId: 99 }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        service.cancel(tts, talent(NOT_A_MEMBER), { reasonId: 1 }),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'NO_MEMBERSHIP' },
      });
    });
  });

  describe('when nothing can be changed', () => {
    class ReadOnly extends MemoryBilling {
      readonly writable = false;
    }
    const readOnly = () =>
      setup({
        source: new ReadOnly(
          loadBillingSeed('dev-billing-data.json'),
          () => TODAY,
        ),
      });

    it('still shows the page, with nothing to press', async () => {
      const view = await readOnly().view(tts, talent(NOT_A_MEMBER));
      expect(Object.values(view.can)).toEqual([
        false,
        false,
        false,
        false,
        false,
      ]);
      expect(view.terms).toBeNull();
      expect(view.plans).toHaveLength(3);
    });

    it('refuses every action', async () => {
      const service = readOnly();
      const member = talent(MEMBER);
      const refused = { status: 503, response: { code: 'BILLING_READ_ONLY' } };
      await expect(
        service.acceptTerms(tts, member, 'signup', ''),
      ).rejects.toMatchObject(refused);
      await expect(
        service.addCard(tts, member, {
          token: FAKE_CARDS.approves,
          billing: ADDRESS,
        }),
      ).rejects.toMatchObject(refused);
      await expect(
        service.setDefaultCard(tts, member, 7002),
      ).rejects.toMatchObject(refused);
      await expect(service.removeCard(tts, member, 7002)).rejects.toMatchObject(
        refused,
      );
      await expect(service.retry(tts, member, '')).rejects.toMatchObject(
        refused,
      );
      await expect(
        service.cancel(tts, member, { reasonId: 1 }),
      ).rejects.toMatchObject(refused);
    });
  });

  it('is for talent accounts only', async () => {
    const { service } = world();
    const producer: SessionUser = { ...talent(MEMBER), kind: 'producer' };
    await expect(
      service.cancel(tts, producer, { reasonId: 1 }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(service.retry(tts, producer, '')).rejects.toMatchObject({
      status: 403,
    });
  });
});
