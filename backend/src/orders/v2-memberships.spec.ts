import { V2Memberships } from './v2-memberships';

/** What V2 answers on GET /membership/status/:iddp, trimmed to what is read. */
const answer = (change: Record<string, unknown> = {}) => ({
  hasMembership: true,
  isInRetryPeriod: false,
  ineligibilityReasons: [],
  membership: { planName: 'Unlimited Pass', status: 'active', endDate: null },
  currentPeriod: {
    id: 77,
    startDate: '2026-12-01',
    endDate: '2027-01-01',
    shippingIncluded: true,
    ctsPerPeriod: 2,
    ctsUsed: 1,
  },
  ...change,
});

describe('membership status from V2', () => {
  const realFetch = global.fetch;
  let asked: string[] = [];
  const serve = (body: unknown, ok = true) => {
    asked = [];
    global.fetch = ((url: string) => {
      asked.push(url);
      return Promise.resolve({
        ok,
        status: ok ? 200 : 500,
        json: () => Promise.resolve(body),
      });
    }) as unknown as typeof fetch;
  };
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('reads the period, its order count and the plan', async () => {
    serve(answer());
    const status = await new V2Memberships('https://v2.test/status/').status(7);
    expect(asked).toEqual(['https://v2.test/status/7']);
    expect(status).toEqual({
      hasMembership: true,
      covered: true,
      reasons: [],
      planName: 'Unlimited Pass',
      shippingIncluded: true,
      period: { id: 77, start: '2026-12-01', end: '2027-01-01' },
      orders: { used: 1, limit: 2 },
    });
  });

  it('reads no limit as unlimited', async () => {
    serve(
      answer({
        currentPeriod: { ...answer().currentPeriod, ctsPerPeriod: null },
      }),
    );
    const status = await new V2Memberships('https://v2.test/status').status(7);
    expect(status.orders).toEqual({ used: 1, limit: null });
  });

  it('keeps covering a canceled membership until its end date', async () => {
    serve(
      answer({
        ineligibilityReasons: ['pending_cancel'],
        membership: {
          planName: 'Unlimited Pass',
          status: 'pending_cancel',
          endDate: '2027-01-01T00:00:00.000Z',
        },
      }),
    );
    const status = await new V2Memberships('https://v2.test/status').status(7);
    expect(status.covered).toBe(true);
    expect(status.endsOn).toBe('2027-01-01');
  });

  it('does not cover when V2 gives a reason', async () => {
    serve(
      answer({ isInRetryPeriod: true, ineligibilityReasons: ['past_due'] }),
    );
    const status = await new V2Memberships('https://v2.test/status').status(7);
    expect(status.covered).toBe(false);
    expect(status.inRetryPeriod).toBe(true);
  });

  it('fails, and asks again next time, when V2 does not answer', async () => {
    serve({}, false);
    const memberships = new V2Memberships('https://v2.test/status');
    await expect(memberships.status(7)).rejects.toThrow('500');
    serve(answer());
    await expect(memberships.status(7)).resolves.toMatchObject({
      covered: true,
    });
  });
});
