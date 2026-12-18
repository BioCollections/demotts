import { ConfigService } from '@nestjs/config';
import type { SessionService } from '../auth/session.service';
import type { SessionUser } from '../auth/session.types';
import {
  loadDashboardSeed,
  MemoryDashboard,
} from '../dashboard/memory-dashboard';
import { Mailer, type OutgoingMail } from '../mail/mailer';
import { FAKE_TOKENS, FakePaymentGateway } from '../orders/payment';
import type { Site } from '../site/sites';
import type { BuyCreditsDto } from './dto/producer.dto';
import { IpLocator, NoIpLocator, type LocatedAddress } from './ip-locator';
import { loadProducerSeed, MemoryProducers } from './memory-producers';
import {
  NoProducerReports,
  ProducerReports,
  SampleProducerReports,
} from './producer-reports';
import { ProducersService } from './producers.service';

const TODAY = '2026-12-17';
const tts = { id: 'tts', name: 'Talent Testing Service' } as Site;
const producer = (extra: Partial<SessionUser> = {}): SessionUser => ({
  kind: 'producer',
  accountId: 900101,
  email: 'producer@example.test',
  firstName: 'Tomas',
  lastName: 'Varga',
  ...extra,
});
const from = (ip = '203.0.113.7') => ({
  ip,
  userAgent: 'jest',
  referer: 'http://localhost:3021/account/producer',
});

class Outbox extends Mailer {
  sent: OutgoingMail[] = [];
  send(mail: OutgoingMail) {
    this.sent.push(mail);
    return Promise.resolve();
  }
}

class FixedLocator extends IpLocator {
  readonly available = true;
  asked: string[] = [];
  constructor(private readonly answer: Partial<LocatedAddress> | null) {
    super();
  }
  locate(ip: string) {
    this.asked.push(ip);
    return Promise.resolve(
      this.answer && {
        ip,
        countryCode: 'US',
        country: 'United States',
        region: 'California',
        city: 'Los Angeles',
        postalCode: '90001',
        latitude: '34.05',
        longitude: '-118.24',
        ...this.answer,
      },
    );
  }
}

function setup(
  options: {
    locator?: IpLocator;
    reports?: ProducerReports;
    gateway?: FakePaymentGateway;
    alertsTo?: string;
  } = {},
) {
  const dashboard = new MemoryDashboard(
    loadDashboardSeed('dev-dashboard-data.json'),
    'America/New_York',
    () => TODAY,
  );
  const source = new MemoryProducers(
    loadProducerSeed('dev-producer-data.json'),
    'America/New_York',
    dashboard,
    () => TODAY,
  );
  const gateway = options.gateway ?? new FakePaymentGateway();
  const mailer = new Outbox();
  const ended: number[] = [];
  const sessions = {
    endAllFor: (user: { accountId: number }) => {
      ended.push(user.accountId);
      return Promise.resolve();
    },
  } as unknown as SessionService;
  const service = new ProducersService(
    source,
    dashboard,
    options.reports ?? new SampleProducerReports(),
    gateway,
    options.locator ?? new NoIpLocator(),
    sessions,
    mailer,
    new ConfigService({
      BUSINESS_TIME_ZONE: 'America/New_York',
      PRODUCER_ALERTS_EMAIL: options.alertsTo ?? 'alerts@example.test',
    }),
  );
  return { service, source, gateway, mailer, ended };
}

const purchase = (extra: Partial<BuyCreditsDto> = {}): BuyCreditsDto => ({
  quantities: [
    { panel: 2, quantity: 2 },
    { panel: 7, quantity: 1 },
  ],
  expectedTotalCents: 2 * 19000 + 26500,
  idempotencyKey: 'test-key-0000000001',
  paymentToken: FAKE_TOKENS.approve,
  ...extra,
});

describe('producer dashboard (classic pdash.asp)', () => {
  beforeAll(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  });
  beforeEach(() => jest.setSystemTime(new Date(`${TODAY}T15:00:00Z`)));
  afterAll(() => jest.useRealTimers());

  it('shows the producer, the counters and the people opened last', async () => {
    const view = await setup().service.view(producer());
    expect(view.profile.company).toBe('Example Studio');
    expect(view.previousSignIn).toEqual({
      at: '2026-12-15T14:05',
      ip: '203.0.113.7',
    });
    expect(view.counts).toEqual({
      creditsAvailable: 3,
      testsOrdered: 2,
      agencyTalents: 2,
      agencyQueued: 2,
    });
    expect(view.agency).toBe(true);
    expect(view.recent.map((each) => each.lastName)).toEqual([
      'Nair',
      'Rivera',
    ]);
  });

  it('is for producers only', async () => {
    await expect(
      setup().service.view(producer({ kind: 'talent', accountId: 900001 })),
    ).rejects.toMatchObject({ response: { code: 'NOT_FOR_ACCOUNT_TYPE' } });
  });

  describe('search (classic jsonpdash.asp)', () => {
    it('finds people by the start of a name, stage name, id or date of birth', async () => {
      const { service } = setup();
      const find = async (q: string) =>
        (await service.search(tts, producer(), q, from())).matches.map(
          (match) => match.id,
        );
      jest.setSystemTime(new Date(`${TODAY}T15:00:00Z`));
      expect(await find('riv')).toEqual([900001]);
      jest.setSystemTime(new Date(`${TODAY}T15:01:00Z`));
      expect(await find('Dana V')).toEqual([900001]);
      jest.setSystemTime(new Date(`${TODAY}T15:02:00Z`));
      expect(await find('9000')).toEqual([
        900001, 900004, 900005, 900006, 900007, 900008,
      ]);
      jest.setSystemTime(new Date(`${TODAY}T15:03:00Z`));
      expect(await find('11/02/1991')).toEqual([900005]);
      jest.setSystemTime(new Date(`${TODAY}T15:04:00Z`));
      expect(await find('19940318DR')).toEqual([900001]);
    });

    it('never lists someone who has not let this producer see them', async () => {
      const { service, source } = setup();
      const { matches } = await service.search(
        tts,
        producer(),
        'Ellis',
        from(),
      );
      expect(matches).toEqual([]);
      // The search is on record all the same.
      expect(source.searches).toHaveLength(1);
      expect(source.searches[0]).toMatchObject({
        userId: 900101,
        query: 'Ellis',
        ip: '203.0.113.7',
      });
    });

    it('refuses a search that could list everyone', async () => {
      const { service, source } = setup();
      for (const q of ['ab', '%%%', 'a%b', ' x ']) {
        await expect(
          service.search(tts, producer(), q, from()),
        ).rejects.toMatchObject({ response: { code: 'SEARCH_INVALID' } });
      }
      expect(source.searches).toHaveLength(0);
    });

    it('disables an account that searches too fast, and tells staff', async () => {
      const { service, source, mailer, ended } = setup();
      jest.setSystemTime(new Date(`${TODAY}T16:00:00Z`));
      await service.search(tts, producer(), 'riv', from());
      await service.search(tts, producer(), 'riv', from());
      // The third search within five seconds.
      await expect(
        service.search(tts, producer(), 'riv', from()),
      ).rejects.toMatchObject({ response: { code: 'ACCOUNT_DISABLED' } });
      expect(source.disabled.has(900101)).toBe(true);
      expect(ended).toEqual([900101]);
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0].to).toBe('alerts@example.test');
      expect(mailer.sent[0].subject).toContain('too many searches');
      // Nothing works for the account afterwards.
      await expect(service.view(producer())).rejects.toMatchObject({
        response: { code: 'ACCOUNT_DISABLED' },
      });
    });

    it('disables an account that searches from a country it may not be in', async () => {
      const locator = new FixedLocator({
        countryCode: 'HU',
        country: 'Hungary',
      });
      const { service, source, mailer } = setup({ locator });
      await expect(
        service.search(tts, producer(), 'riv', from('198.51.100.20')),
      ).rejects.toMatchObject({ response: { code: 'ACCOUNT_DISABLED' } });
      expect(source.disabled.has(900101)).toBe(true);
      expect(source.addresses).toHaveLength(1);
      expect(mailer.sent[0].subject).toContain('foreign IP address');
      expect(mailer.sent[0].text).toContain('Country: Hungary');
    });

    it('looks an address up once, and lets the allowed countries search', async () => {
      const locator = new FixedLocator({
        countryCode: 'CA',
        country: 'Canada',
      });
      const { service, source } = setup({ locator });
      jest.setSystemTime(new Date(`${TODAY}T17:00:00Z`));
      await service.search(tts, producer(), 'riv', from('198.51.100.20'));
      jest.setSystemTime(new Date(`${TODAY}T17:01:00Z`));
      await service.search(tts, producer(), 'riv', from('198.51.100.20'));
      // A private address is never looked up.
      jest.setSystemTime(new Date(`${TODAY}T17:02:00Z`));
      await service.search(tts, producer(), 'riv', from('10.0.0.9'));
      expect(locator.asked).toEqual(['198.51.100.20']);
      expect(source.addresses).toHaveLength(1);
      expect(source.disabled.size).toBe(0);
    });

    it('carries on when the lookup does not answer', async () => {
      const { service, source } = setup({ locator: new FixedLocator(null) });
      const { matches } = await service.search(
        tts,
        producer(),
        'riv',
        from('198.51.100.20'),
      );
      expect(matches).toHaveLength(1);
      expect(source.disabled.size).toBe(0);
    });
  });

  describe('one talent', () => {
    it('shows status and results of someone who picked this producer', async () => {
      const { service, source } = setup();
      const view = await service.talent(producer(), 900005);
      expect(view.talent).toMatchObject({ id: 900005, lastName: 'Nair' });
      expect(view.talent).not.toHaveProperty('visible');
      // Drawn 10 days ago: not cleared for 7 days, cleared for 14 and 30.
      expect(view.clearance?.windows.map((each) => each.cleared)).toEqual([
        false,
        true,
        true,
      ]);
      expect(view.results.map((each) => each.orderId)).toEqual([
        880020, 880015,
      ]);
      expect(view.reports).toBe(true);
      expect(source.views).toEqual([
        expect.objectContaining({ userId: 900101, talentId: 900005 }),
      ]);
    });

    it('answers the same for someone unknown and someone who did not pick this producer', async () => {
      const { service, source } = setup();
      for (const id of [900009, 123456]) {
        await expect(service.talent(producer(), id)).rejects.toMatchObject({
          status: 404,
          response: { code: 'TALENT_NOT_SHARED' },
        });
      }
      expect(source.views).toHaveLength(0);
    });

    it('leaves out refunded and unsuitable orders, and preliminary results', async () => {
      const { service } = setup();
      const dana = await service.talent(producer(), 900001);
      expect(dana.results.map((each) => each.state)).not.toContain('refunded');
      const jordan = await service.talent(producer(), 900006);
      expect(jordan.results.map((each) => each.state)).not.toContain(
        'unsuitable',
      );
      // Reached through the agency; 880038 is preliminary.
      const riley = await service.talent(producer(), 900008);
      expect(riley.results.map((each) => each.orderId)).toEqual([
        880041, 880035,
      ]);
    });

    it('shows a crew member without status or results', async () => {
      const view = await setup().service.talent(producer(), 900004);
      expect(view.talent.crew).toBe(true);
      expect(view.clearance).toBeNull();
      expect(view.results).toEqual([]);
      expect(view.reports).toBe(false);
    });

    it('opens reports only for people and orders the producer may see', async () => {
      const { service } = setup();
      const pdf = await service.resultsReport(producer(), 900005, 880015);
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(
        (await service.statusReport(producer(), 900005)).length,
      ).toBeGreaterThan(100);
      // Not ready yet, someone else's order, and someone not shared.
      await expect(
        service.resultsReport(producer(), 900005, 880020),
      ).rejects.toMatchObject({ response: { code: 'REPORT_NOT_FOUND' } });
      await expect(
        service.resultsReport(producer(), 900005, 880009),
      ).rejects.toMatchObject({ response: { code: 'REPORT_NOT_FOUND' } });
      await expect(
        service.statusReport(producer(), 900009),
      ).rejects.toMatchObject({ response: { code: 'TALENT_NOT_SHARED' } });
    });

    it('says so when no report can be produced', async () => {
      const { service } = setup({ reports: new NoProducerReports() });
      expect((await service.talent(producer(), 900005)).reports).toBe(false);
      await expect(
        service.statusReport(producer(), 900005),
      ).rejects.toMatchObject({ response: { code: 'REPORTS_UNAVAILABLE' } });
    });
  });

  describe('testing credits (classic testingcredits.asp, testingcreditsbuy.asp)', () => {
    it('lists the company codes and counts them by type', async () => {
      const view = await setup().service.credits(tts, producer());
      expect(view.canBuy).toBe(true);
      expect(view.credits).toHaveLength(6);
      expect(view.credits[0].state).toBe('available');
      // The expired complimentary code is listed but never counted.
      expect(view.totals).toEqual([
        expect.objectContaining({ panel: 2, available: 1, used: 2 }),
        expect.objectContaining({ panel: 6, available: 1, used: 0 }),
        expect.objectContaining({ panel: 7, available: 1, used: 0 }),
      ]);
    });

    it('offers the three panels at the classic prices', async () => {
      const options = await setup().service.creditOptions(tts, producer());
      expect(
        options.products.map((each) => [each.panel, each.priceCents]),
      ).toEqual([
        [2, 19000],
        [6, 24000],
        [7, 26500],
      ]);
      expect(options.payment).toEqual({ provider: 'fake', available: true });
      expect(options.billing).toMatchObject({
        firstName: 'Tomas',
        city: 'Los Angeles',
      });
    });

    it('charges through the order gateway and creates one code per credit', async () => {
      const { service, gateway } = setup();
      const charge = jest.spyOn(gateway, 'charge');
      const bought = await service.buyCredits(
        tts,
        producer(),
        purchase(),
        '203.0.113.7',
      );
      expect(charge).toHaveBeenCalledTimes(1);
      expect(charge.mock.calls[0][0]).toMatchObject({
        site: 'tts',
        amountCents: 64500,
        currency: 'USD',
        method: 'card',
        description: 'Testing Credits (P/A ID # 900101)',
        customer: { id: 900101, email: 'producer@example.test' },
        ip: '203.0.113.7',
      });
      // 1 + yyMMddHHmmss (lab time) + the user id, as the classic page numbers it.
      expect(charge.mock.calls[0][0].reference).toBe('1261217100000900101');
      expect(bought.count).toBe(3);
      expect(bought.totalCents).toBe(64500);
      expect(bought.codes).toHaveLength(3);
      for (const code of bought.codes) expect(code).toMatch(/^7\d{15}$/);
      expect(new Set(bought.codes).size).toBe(3);

      const after = await service.credits(tts, producer());
      expect(after.credits).toHaveLength(9);
      expect(
        after.credits.filter(
          (credit) => credit.transactionId === bought.transactionId,
        ),
      ).toHaveLength(3);
      expect((await service.view(producer())).counts.creditsAvailable).toBe(6);
    });

    it('never charges twice for a repeated submit', async () => {
      const { service, gateway } = setup();
      const charge = jest.spyOn(gateway, 'charge');
      const first = await service.buyCredits(tts, producer(), purchase());
      const again = await service.buyCredits(tts, producer(), purchase());
      expect(again).toEqual(first);
      expect(charge).toHaveBeenCalledTimes(1);
    });

    it('refuses a total that is not the one priced here', async () => {
      const { service, gateway } = setup();
      const charge = jest.spyOn(gateway, 'charge');
      await expect(
        service.buyCredits(
          tts,
          producer(),
          purchase({ expectedTotalCents: 100 }),
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'PRICE_CHANGED', totalCents: 64500 },
      });
      await expect(
        service.buyCredits(
          tts,
          producer(),
          purchase({
            quantities: [{ panel: 5, quantity: 1 }],
            expectedTotalCents: 22500,
          }),
        ),
      ).rejects.toMatchObject({ response: { code: 'CREDITS_INVALID' } });
      expect(charge).not.toHaveBeenCalled();
    });

    it('creates nothing when the card is declined', async () => {
      const { service } = setup();
      await expect(
        service.buyCredits(
          tts,
          producer(),
          purchase({ paymentToken: FAKE_TOKENS.decline }),
        ),
      ).rejects.toMatchObject({
        status: 402,
        response: { code: 'PAYMENT_DECLINED' },
      });
      expect((await service.credits(tts, producer())).credits).toHaveLength(6);
    });

    it('cancels a payment held for review instead of handing out codes', async () => {
      const { service, gateway } = setup();
      await expect(
        service.buyCredits(
          tts,
          producer(),
          purchase({ paymentToken: FAKE_TOKENS.hold }),
        ),
      ).rejects.toMatchObject({
        status: 402,
        response: { code: 'PAYMENT_HELD' },
      });
      expect(gateway.voided).toHaveLength(1);
      expect((await service.credits(tts, producer())).credits).toHaveLength(6);
    });

    it('reverses the payment when the codes cannot be created', async () => {
      const { service, source, gateway } = setup();
      jest
        .spyOn(source, 'addCredits')
        .mockRejectedValueOnce(new Error('database went away'));
      await expect(
        service.buyCredits(tts, producer(), purchase()),
      ).rejects.toMatchObject({
        status: 500,
        response: { code: 'PURCHASE_FAILED' },
      });
      expect(gateway.voided).toHaveLength(1);
      // The same key may try again: nothing was bought.
      const retry = await service.buyCredits(tts, producer(), purchase());
      expect(retry.codes).toHaveLength(3);
    });

    it('promises nothing when a failed purchase could not be reversed', async () => {
      const { service, source, gateway } = setup();
      jest.spyOn(source, 'addCredits').mockRejectedValueOnce(new Error('down'));
      jest.spyOn(gateway, 'void').mockRejectedValueOnce(new Error('down too'));
      await expect(
        service.buyCredits(tts, producer(), purchase()),
      ).rejects.toMatchObject({
        status: 502,
        response: { code: 'PAYMENT_UNCONFIRMED' },
      });
    });
  });

  describe('the agency (classic agentlist.asp, agentqlist.asp, pdays.asp)', () => {
    it('lists its talents with their status, cleared ones first', async () => {
      const { talents } = await setup().service.agency(producer());
      expect(talents.map((each) => each.lastName)).toEqual(['Chen', 'Rivera']);
      const dana = talents.find((each) => each.id === 900001);
      expect(dana?.windows.map((each) => each.cleared)).toEqual([
        true,
        true,
        true,
      ]);
      expect(dana?.latest).toEqual({ orderId: 880009, drawDate: '2026-12-14' });
    });

    it('lists the orders still on their way', async () => {
      const { orders } = await setup().service.agencyQueue(producer());
      expect(orders.map((each) => [each.orderId, each.state])).toEqual([
        [880041, 'pending'],
        [880012, 'scanned'],
      ]);
      expect(orders[1]).toMatchObject({
        createdAt: '2026-12-16T16:20',
        scannedAt: '2026-12-17T09:42',
        trackingNumber: '794600000000',
      });
    });

    it('takes a talent off the list, and with it the access the agency gave', async () => {
      const { service } = setup();
      await service.removeFromAgency(producer(), 900008);
      expect(
        (await service.agency(producer())).talents.map((each) => each.id),
      ).toEqual([900001]);
      await expect(service.talent(producer(), 900008)).rejects.toMatchObject({
        response: { code: 'TALENT_NOT_SHARED' },
      });
      await expect(
        service.removeFromAgency(producer(), 900005),
      ).rejects.toMatchObject({ response: { code: 'TALENT_NOT_IN_AGENCY' } });
    });

    it('keeps the days the status report is emailed', async () => {
      const { service } = setup();
      expect((await service.reportSchedule(producer())).days).toEqual([2, 5]);
      expect(
        (await service.setReportSchedule(producer(), [7, 1, 3])).days,
      ).toEqual([1, 3, 7]);
      expect((await service.setReportSchedule(producer(), [])).days).toEqual(
        [],
      );
    });
  });
});
