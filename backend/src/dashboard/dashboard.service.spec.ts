import { ConfigService } from '@nestjs/config';
import type { SessionUser } from '../auth/session.types';
import { Mailer, type OutgoingMail } from '../mail/mailer';
import { loadOrderSeed, MemoryMemberships } from '../orders/memory-order-data';
import { Memberships, type MembershipStatus } from '../orders/sources';
import type { Site } from '../site/sites';
import { DashboardService } from './dashboard.service';
import { loadDashboardSeed, MemoryDashboard } from './memory-dashboard';
import {
  ReportBridge,
  ReportBridgeError,
  ReportNotFoundError,
  SampleReportBridge,
} from './report-bridge';

const TODAY = '2026-12-17';
const site = (id: 'tts' | 'ikms') => ({ id }) as Site;
const talent = (accountId: number, extra: Partial<SessionUser> = {}) =>
  ({
    kind: 'talent',
    accountId,
    email: 'someone@example.test',
    firstName: 'Sample',
    lastName: 'Person',
    ...extra,
  }) satisfies SessionUser;

class Outbox extends Mailer {
  sent: OutgoingMail[] = [];
  send(mail: OutgoingMail) {
    this.sent.push(mail);
    return Promise.resolve();
  }
}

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

function setup(
  options: { memberships?: Memberships; bridge?: ReportBridge } = {},
) {
  const source = new MemoryDashboard(
    loadDashboardSeed('dev-dashboard-data.json'),
    'America/New_York',
    () => TODAY,
  );
  const mailer = new Outbox();
  const bridge = options.bridge ?? new SampleReportBridge();
  const service = new DashboardService(
    source,
    options.memberships ??
      new MemoryMemberships(loadOrderSeed('dev-order-data.json')),
    bridge,
    mailer,
    new ConfigService({ BUSINESS_TIME_ZONE: 'America/New_York' }),
  );
  return { service, source, mailer, bridge };
}

describe('talent dashboard (classic tdash.asp)', () => {
  beforeAll(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(new Date(`${TODAY}T15:00:00Z`));
  });
  afterAll(() => jest.useRealTimers());

  it('shows a cleared talent the three windows, with expiry dates', async () => {
    const view = await setup().service.view(site('tts'), talent(900001));
    expect(view.phi).toBe('authorized');
    expect(view.needs).toEqual([]);
    // Drawn 3 days ago.
    expect(view.clearance?.windows).toEqual([
      { days: 7, cleared: true, expiresOn: '2026-12-21', regions: ['us'] },
      { days: 14, cleared: true, expiresOn: '2026-12-28', regions: ['us'] },
      { days: 30, cleared: true, expiresOn: '2027-01-13', regions: ['us'] },
    ]);
    expect(view.clearance?.tags).toEqual(['GSP', 'CT/GC-SWABS', 'MGEN']);
    expect(view.reports).toBe(true);
  });

  it('lets a window lapse on its own: 10 days ago is past 7, inside 14', async () => {
    const view = await setup().service.view(site('tts'), talent(900005));
    expect(view.clearance?.windows.map((w) => w.cleared)).toEqual([
      false,
      true,
      true,
    ]);
    expect(view.clearance?.windows[0].expiresOn).toBeNull();
  });

  it('shows not cleared while an abnormal result is unresolved', async () => {
    const view = await setup().service.view(site('tts'), talent(900006));
    expect(view.clearance?.windows.every((w) => !w.cleared)).toBe(true);
    expect(view.clearance?.tags).toEqual([]);
  });

  it('lists only the orders of the site being visited, newest first', async () => {
    const { service } = setup();
    const tts = await service.view(site('tts'), talent(900001));
    expect(tts.results.map((r) => r.orderId)).toEqual([
      880012, 880009, 880004, 880002, 880001,
    ]);
    expect(tts.results[0]).toMatchObject({
      state: 'scanned',
      scannedAt: '2026-12-17T09:42',
    });
    const ikms = await service.view(site('ikms'), talent(900001));
    expect(ikms.results.map((r) => r.orderId)).toEqual([881003, 881001]);
  });

  it('names what the classic page would send the customer to finish', async () => {
    const { service } = setup();
    expect((await service.view(site('tts'), talent(900006))).needs).toEqual([
      'mhq-expired',
      'government-id',
    ]);
    expect((await service.view(site('tts'), talent(900007))).needs).toEqual([
      'mhq',
    ]);
    // Just signed up: nothing done yet.
    expect((await service.view(site('tts'), talent(900002))).needs).toEqual([
      'activation',
      'mhq',
      'government-id',
    ]);
  });

  describe('membership', () => {
    const status = (extra: Partial<MembershipStatus>): MembershipStatus => ({
      hasMembership: true,
      covered: true,
      reasons: [],
      planName: 'Unlimited Pass',
      ...extra,
    });
    const state = async (memberships: Memberships, id = 900001) =>
      (await setup({ memberships }).service.view(site('ikms'), talent(id)))
        .membership;

    it('invites a customer without one to join', async () => {
      expect(
        await state(
          new FixedMembership(status({ hasMembership: false, covered: false })),
        ),
      ).toEqual({ state: 'join' });
    });
    it('shows the plan, named for the site', async () => {
      expect(await state(new FixedMembership(status({})))).toEqual({
        state: 'covered',
        planName: 'IKMS Unlimited Pass',
      });
    });
    it('still covers while a cancellation is pending', async () => {
      expect(
        (
          await state(
            new FixedMembership(status({ reasons: ['pending_cancel'] })),
          )
        ).state,
      ).toBe('covered');
    });
    it('says not covered when the order cap is reached', async () => {
      expect(
        (
          await state(
            new FixedMembership(status({ reasons: ['ct_cap_reached'] })),
          )
        ).state,
      ).toBe('not-covered');
    });
    it('puts a failed renewal first', async () => {
      expect(
        (
          await state(
            new FixedMembership(
              status({ inRetryPeriod: true, reasons: ['past_due'] }),
            ),
          )
        ).state,
      ).toBe('retry');
    });
    it('is not offered outside the US and Canada', async () => {
      expect(await state(new FixedMembership(status({})), 900007)).toEqual({
        state: 'not-offered',
      });
    });
    it('carries on when the membership service is down', async () => {
      expect(await state(new FixedMembership(new Error('down')))).toEqual({
        state: 'unknown',
      });
    });
  });

  describe('PHI authorization', () => {
    it('keeps results back until the customer authorizes', async () => {
      const view = await setup().service.view(site('tts'), talent(900007));
      expect(view.phi).toBe('needed');
      expect(view.clearance).toBeNull();
      expect(view.results).toEqual([]);
      expect(view.reports).toBe(false);
      expect(view.phiAuthorization?.paragraphs[0]).toContain(
        'I hereby authorize Talent Testing Service, Inc.',
      );
    });

    it('uses the other site wording on iKnowMyStatus', async () => {
      const view = await setup().service.view(site('ikms'), talent(900007));
      expect(view.phiAuthorization?.paragraphs[0]).toContain(
        'I hereby authorize I Know My Status',
      );
      expect(view.phiAuthorization?.revocation[0]).toContain('IKMS Dashboard');
    });

    it('records it and emails a copy', async () => {
      const { service, mailer } = setup();
      const user = talent(900007, { email: 'nomhq@example.test' });
      await service.authorizePhi(site('tts'), user);
      expect((await service.view(site('tts'), user)).phi).toBe('authorized');
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0].to).toBe('nomhq@example.test');
      expect(mailer.sent[0].subject).toContain(
        'PHI Authorization to Electronically Transfer Health Records',
      );
      expect(mailer.sent[0].text).toContain('NOTICE TO THE PATIENT:');
    });

    it('does nothing the second time', async () => {
      const { service, mailer } = setup();
      await service.authorizePhi(site('tts'), talent(900001));
      expect(mailer.sent).toHaveLength(0);
    });

    it('refuses reports before it', async () => {
      const { service } = setup();
      await expect(
        service.statusReport(site('tts'), talent(900007)),
      ).rejects.toMatchObject({
        response: { code: 'PHI_AUTHORIZATION_REQUIRED' },
      });
    });
  });

  describe('reports', () => {
    it('returns the results PDF of a ready order', async () => {
      const bytes = await setup().service.resultsReport(
        site('tts'),
        talent(900001),
        880009,
      );
      expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it.each([
      ['an order that is not ready', 900001, 880012],
      ['another customer’s order', 900001, 880015],
      ['an order of the other site', 900001, 881003],
      ['an order that does not exist', 900001, 1],
    ])(
      'answers not found for %s, without asking the bridge',
      async (_, id, order) => {
        const { service, bridge } = setup();
        const asked = jest.spyOn(bridge, 'results');
        await expect(
          service.resultsReport(site('tts'), talent(id), order),
        ).rejects.toMatchObject({ response: { code: 'REPORT_NOT_FOUND' } });
        expect(asked).not.toHaveBeenCalled();
      },
    );

    it('sends the session’s own account to the bridge', async () => {
      const { service, bridge } = setup();
      const asked = jest.spyOn(bridge, 'statusReport');
      await service.statusReport(site('ikms'), talent(900005));
      expect(asked).toHaveBeenCalledWith('ikms', 900005);
    });

    it('joins a second click to the report already being made', async () => {
      const { service, bridge } = setup();
      const asked = jest.spyOn(bridge, 'statusReport');
      const [a, b] = await Promise.all([
        service.statusReport(site('tts'), talent(900001)),
        service.statusReport(site('tts'), talent(900001)),
      ]);
      expect(a).toBe(b);
      expect(asked).toHaveBeenCalledTimes(1);
    });

    it('maps what the bridge answers', async () => {
      class Failing extends SampleReportBridge {
        constructor(private readonly error: Error) {
          super();
        }
        statusReport(): Promise<Buffer> {
          return Promise.reject(this.error);
        }
      }
      await expect(
        setup({
          bridge: new Failing(new ReportNotFoundError()),
        }).service.statusReport(site('tts'), talent(900001)),
      ).rejects.toMatchObject({ response: { code: 'REPORT_NOT_FOUND' } });
      await expect(
        setup({
          bridge: new Failing(new ReportBridgeError()),
        }).service.statusReport(site('tts'), talent(900001)),
      ).rejects.toMatchObject({ response: { code: 'REPORT_FAILED' } });
    });
  });

  it('is for talents only', async () => {
    await expect(
      setup().service.view(site('tts'), talent(900101, { kind: 'producer' })),
    ).rejects.toMatchObject({ response: { code: 'NOT_FOR_ACCOUNT_TYPE' } });
  });
});
