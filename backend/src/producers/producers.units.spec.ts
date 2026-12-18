import type { Queryable, SqlParams } from '../db/database';
import {
  codeGroups,
  creditTotals,
  newCreditCode,
  quoteCredits,
} from './credits';
import {
  DbProducers,
  toAgencyTalent,
  toCredit,
  toProducerResult,
  type CreditRow,
  type ProducerResultRow,
} from './db-producers';
import { IpstackLocator, isPrivateAddress } from './ip-locator';
import type { ProducerProfile } from './producer';
import { ClassicProducerReports } from './producer-reports';
import { readSearch, SearchThrottle, startsWith } from './search';

describe('reading a search (classic jsonpdash.asp)', () => {
  it('tells a number, a date of birth and a name apart', () => {
    expect(readSearch(' 9000 ')).toEqual({ kind: 'number', text: '9000' });
    expect(readSearch('3/18/1994')).toEqual({
      kind: 'birth-date',
      date: '1994-03-18',
      typed: '3/18/1994',
    });
    expect(readSearch('Dana')).toEqual({ kind: 'name', text: 'Dana' });
    expect(readSearch('19940318DR')).toEqual({
      kind: 'name',
      text: '19940318DR',
    });
  });

  it('refuses what is too short, has a wildcard or is not a date', () => {
    for (const input of ['', 'ab', '   a   ', '%', 'da%', '13/45/1994']) {
      expect(readSearch(input)).toBeNull();
    }
    expect(readSearch('x'.repeat(51))).toBeNull();
  });

  it('takes typed text literally in LIKE', () => {
    expect(startsWith('a_b[c]\\')).toBe('a\\_b\\[c]\\\\%');
  });
});

describe('search limits (jsonpdash.asp 117-123)', () => {
  const second = 1000;

  it('trips on the third search within five seconds', () => {
    const throttle = new SearchThrottle();
    expect(throttle.record(1, 0)).toBe(false);
    expect(throttle.record(1, 2 * second)).toBe(false);
    expect(throttle.record(1, 4 * second)).toBe(true);
  });

  it('trips on the tenth search within a minute', () => {
    const throttle = new SearchThrottle();
    const answers = Array.from({ length: 10 }, (_, index) =>
      throttle.record(1, index * 6 * second),
    );
    expect(answers.slice(0, 9)).toEqual(Array(9).fill(false));
    expect(answers[9]).toBe(true);
  });

  it('counts each account on its own and forgets old searches', () => {
    const throttle = new SearchThrottle();
    throttle.record(1, 0);
    throttle.record(1, second);
    expect(throttle.record(2, 2 * second)).toBe(false);
    // Two more for account 1, but a minute later.
    expect(throttle.record(1, 70 * second)).toBe(false);
  });
});

describe('testing credit prices and codes (testingcreditsbuy.asp)', () => {
  it('prices each panel as the classic page', () => {
    expect(
      quoteCredits([
        { panel: 2, quantity: 1 },
        { panel: 6, quantity: 2 },
        { panel: 7, quantity: 0 },
      ]),
    ).toMatchObject({ ok: true, totalCents: 19000 + 48000, count: 3 });
  });

  it('refuses nothing, too many, panels not sold and a panel listed twice', () => {
    expect(quoteCredits([{ panel: 2, quantity: 0 }]).ok).toBe(false);
    expect(quoteCredits([{ panel: 2, quantity: 101 }]).ok).toBe(false);
    expect(quoteCredits([{ panel: 2, quantity: 1.5 }]).ok).toBe(false);
    expect(quoteCredits([{ panel: 3, quantity: 1 }]).ok).toBe(false);
    expect(quoteCredits([{ panel: 9, quantity: 1 }]).ok).toBe(false);
    expect(
      quoteCredits([
        { panel: 2, quantity: 1 },
        { panel: 2, quantity: 1 },
      ]).ok,
    ).toBe(false);
  });

  it('makes sixteen-digit codes that start with 7', () => {
    const code = newCreditCode();
    expect(code).toMatch(/^7\d{15}$/);
    expect(codeGroups('7105420277425504')).toEqual([
      '7105',
      '4202',
      '7742',
      '5504',
    ]);
  });
});

const creditRow = (extra: Partial<CreditRow> = {}): CreditRow => ({
  idttspc: 12041,
  paneltype: 2,
  completecode: '7105-4202-7742-5504',
  email: 'producer@example.test',
  buydatetime: '12/11/2026 10:12:44',
  servicetran: '60218834',
  status: 0,
  freecode: 0,
  freecodeexpired: 0,
  idct: 0,
  idmr: null,
  iddp: null,
  firstname: null,
  lastname: null,
  datetimeq: null,
  ...extra,
});

describe('credit rows (testingcredits.asp 586-640)', () => {
  it('reads an unused code', () => {
    expect(toCredit(creditRow())).toEqual({
      id: 12041,
      panel: 2,
      code: '7105420277425504',
      purchasedBy: 'producer@example.test',
      purchasedAt: '2026-12-11T10:12',
      transactionId: '60218834',
      state: 'available',
      free: false,
    });
  });

  it('tells used, used without samples, expired and withdrawn apart', () => {
    const used = {
      status: 1,
      idct: 880100,
      iddp: 900001,
      firstname: 'Dana',
      lastname: 'Rivera',
      datetimeq: '12/1/2026 9:03:10 AM',
    };
    expect(toCredit(creditRow(used))).toMatchObject({
      state: 'used-awaiting-samples',
      usedBy: { talentId: 900001, at: '2026-12-01T09:03' },
    });
    expect(toCredit(creditRow({ ...used, idmr: 5 }))?.state).toBe('used');
    expect(
      toCredit(creditRow({ freecode: 1, freecodeexpired: 1 })),
    ).toMatchObject({ state: 'expired', free: true });
    expect(toCredit(creditRow({ status: 555 }))?.state).toBe('unavailable');
    expect(toCredit(creditRow({ paneltype: 1 }))).toBeNull();
  });

  it('never counts a complimentary code as available', () => {
    const credits = [
      toCredit(creditRow()),
      toCredit(creditRow({ idttspc: 2, freecode: 1 })),
      toCredit(creditRow({ idttspc: 3, status: 1, idmr: 9 })),
    ].filter((credit) => credit !== null);
    expect(creditTotals(credits)[0]).toMatchObject({
      panel: 2,
      available: 1,
      used: 1,
    });
  });
});

const resultRow = (
  extra: Partial<ProducerResultRow> = {},
): ProducerResultRow => ({
  idct: 500,
  drawDate: '12/14/2026',
  gsp: 1,
  completed: 0,
  fedextn: null,
  onRun: 0,
  scannedAt: null,
  swabs: 0,
  covid: 0,
  mgen: 0,
  urine: 0,
  collected: 0,
  ...extra,
});

describe("a talent's results as a producer sees them (pdash.asp 796-865)", () => {
  it('follows the classic chain of states', () => {
    expect(toProducerResult(resultRow()).state).toBe('pending');
    expect(
      toProducerResult(
        resultRow({ scannedAt: '12/17/2026 9:42:00 AM', fedextn: '7946' }),
      ),
    ).toMatchObject({
      state: 'scanned',
      scannedAt: '2026-12-17T09:42',
      trackingNumber: '7946',
    });
    expect(toProducerResult(resultRow({ collected: 1 })).state).toBe(
      'collected',
    );
    expect(toProducerResult(resultRow({ onRun: 1 })).state).toBe('in-testing');
    expect(toProducerResult(resultRow({ completed: 1 })).state).toBe('ready');
    expect(toProducerResult(resultRow({ completed: 3 })).state).toBe('ready');
  });

  it('names the panels on the order', () => {
    expect(toProducerResult(resultRow({ swabs: 1, mgen: 1 })).panels).toEqual([
      'GSP',
      'CT/GC-SWABS',
      'MGEN',
    ]);
    expect(toProducerResult(resultRow({ gsp: 0, urine: 1 })).panels).toEqual([
      'CT/GC-URINE',
    ]);
  });
});

describe('agency rows (agentlist.asp)', () => {
  const row = {
    iddp: 900001,
    firstname: 'Dana',
    lastname: 'Rivera',
    stagename1: 'Dana Vale',
    stagename2: '',
    stagename3: null,
    blocked: 0,
    draw7: null,
    us7: null,
    eu7: null,
    draw14: '12/08/2026',
    us14: 1,
    eu14: 1,
    draw30: '12/08/2026',
    us30: 1,
    eu30: 0,
    latestOrder: 880009,
    latestDraw: '12/08/2026',
  };

  it('uses the talent dashboard rule for each window', () => {
    expect(toAgencyTalent(row)).toEqual({
      id: 900001,
      firstName: 'Dana',
      lastName: 'Rivera',
      stageNames: ['Dana Vale'],
      windows: [
        { days: 7, cleared: false, expiresOn: null, regions: [] },
        {
          days: 14,
          cleared: true,
          expiresOn: '2026-12-22',
          regions: ['us', 'eu'],
        },
        { days: 30, cleared: true, expiresOn: '2027-01-07', regions: ['us'] },
      ],
      latest: { orderId: 880009, drawDate: '2026-12-08' },
    });
  });

  it('clears nobody, and opens nothing, while a result is unresolved', () => {
    const blocked = toAgencyTalent({ ...row, blocked: 1 });
    expect(blocked.windows.every((window) => !window.cleared)).toBe(true);
    expect(blocked.latest).toBeNull();
  });
});

/** Records what the driver sends, and answers from a script. */
class ScriptedDatabase {
  readonly available = true;
  readonly name = 'test';
  readonly sent: { sql: string; params?: SqlParams; write: boolean }[] = [];
  constructor(
    readonly writable: boolean,
    private readonly answer: (sql: string) => object[] = () => [],
  ) {}
  query<T extends object>(sql: string, params?: SqlParams): Promise<T[]> {
    this.sent.push({ sql, params, write: false });
    return Promise.resolve(this.answer(sql) as T[]);
  }
  write<T>(work: (tx: Queryable) => Promise<T>): Promise<T> {
    if (!this.writable) return Promise.reject(new Error('read-only'));
    return work({
      query: <R extends object>(sql: string, params?: SqlParams) => {
        this.sent.push({ sql, params, write: true });
        return Promise.resolve(this.answer(sql) as R[]);
      },
      execute: (sql: string, params?: SqlParams) => {
        this.sent.push({ sql, params, write: true });
        return Promise.resolve(1);
      },
    });
  }
  ping(): Promise<void> {
    return Promise.resolve();
  }
}

const profile: ProducerProfile = {
  userId: 482,
  companyId: 77,
  title: '',
  firstName: 'Tomas',
  lastName: 'Varga',
  company: 'Example Studio',
  addressLines: [],
  phone: '',
  fax: '',
  email: 'producer@example.test',
  billing: { address: '', city: '', state: '' },
  preliminaryResults: false,
  anyCountry: false,
  agencyId: null,
};

const driver = (database: ScriptedDatabase) =>
  new DbProducers(database, 'America/New_York');

describe('the database driver', () => {
  it('never puts what was typed into the SQL text', async () => {
    const database = new ScriptedDatabase(false);
    await driver(database).search(profile, "O'Br_ien");
    const [{ sql, params }] = database.sent;
    expect(sql).not.toContain("O'Br");
    expect(params).toEqual({ q: "O'Br\\_ien%", user: 482, company: 77 });
    // Only people who let this producer see them, as in classic.
    expect(sql).toContain('d.ttsallpro = 1');
    expect(sql).toContain('d.ttsblocked = 0');
  });

  it('compares a date of birth the way the table keeps it', async () => {
    const database = new ScriptedDatabase(false);
    await driver(database).search(profile, '3/18/1994');
    expect(database.sent[0].params).toMatchObject({ q: '03/18/1994' });
    expect(database.sent[0].sql).toContain('d.datebirth = @q');
  });

  it('hides preliminary results from producers who may not open them', async () => {
    const database = new ScriptedDatabase(false);
    await driver(database).talentResults(profile, 900001);
    await driver(database).talentResults(
      { ...profile, preliminaryResults: true },
      900001,
    );
    expect(database.sent[0].sql).toContain('wiw.completed IN (0, 1)');
    expect(database.sent[1].sql).toContain('wiw.completed IN (0, 3, 1)');
  });

  it('looks up the agency of the account another one works for', async () => {
    const database = new ScriptedDatabase(false, (sql) =>
      sql.includes('FROM vproducer p\n')
        ? [{ iduser: 482, idclientcompany: 77, company: 'Example Studio' }]
        : [{ idctaccept: 801 }],
    );
    const found = await driver(database).profile(482);
    expect(found).toMatchObject({ userId: 482, companyId: 77, agencyId: 801 });
    expect(database.sent[1].params).toEqual({ id: 909 });
  });

  it('writes a purchase as the classic page does, in one transaction', async () => {
    const database = new ScriptedDatabase(true);
    const codes = await driver(database).addCredits({
      userId: 900101,
      quantities: [
        { panel: 2, quantity: 2 },
        { panel: 7, quantity: 1 },
      ],
      amountCents: 64500,
      transactionId: '60218834',
      cardBrand: 'Visa',
      cardLast4: '1111',
      payerFirstName: 'Tomas',
      payerLastName: 'Varga',
      at: new Date('2026-12-17T15:00:00Z'),
    });
    expect(codes).toHaveLength(3);
    expect(database.sent.every((each) => each.write)).toBe(true);
    const inserts = database.sent.filter((each) =>
      each.sql.includes('INSERT INTO ttspc ('),
    );
    expect(inserts).toHaveLength(3);
    // Every code carries the whole payment, as in classic.
    expect(inserts[0].params).toMatchObject({
      amount: 645,
      transaction: '60218834',
      user: 900101,
      panel: 2,
      last4: 1111,
      card: 'V',
      firstName: 'Tomas',
    });
    expect(inserts[2].params).toMatchObject({ panel: 7 });
    expect(
      database.sent.filter((each) => each.sql.includes('INSERT INTO ttspcqb')),
    ).toHaveLength(1);
  });

  it('logs nothing, and fails nothing, while the database is read-only', async () => {
    const database = new ScriptedDatabase(false);
    const producers = driver(database);
    await producers.logView(900101, 900001, new Date());
    await producers.logSearch({
      userId: 900101,
      query: 'riv',
      ip: '203.0.113.7',
      userAgent: 'jest',
      referer: '',
      at: new Date(),
    });
    expect(database.sent).toHaveLength(0);
    await expect(
      producers.disable(900101, '203.0.113.7', new Date()),
    ).rejects.toThrow('read-only');
  });
});

describe('addresses', () => {
  it('knows the ones no lookup can place', () => {
    for (const ip of ['10.0.0.9', '192.168.0.4', '127.0.0.1', '::1', '']) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    expect(isPrivateAddress('203.0.113.7')).toBe(false);
    expect(isPrivateAddress('::ffff:203.0.113.7')).toBe(false);
  });

  it('reads an ipstack answer, and nothing from an error answer', async () => {
    const answer = (body: object) =>
      (() =>
        Promise.resolve(new Response(JSON.stringify(body)))) as typeof fetch;
    const located = await new IpstackLocator(
      'https://ipstack.example.test',
      'key',
      answer({
        ip: '203.0.113.7',
        country_code: 'hu',
        country_name: 'Hungary',
        region_name: 'Budapest',
        city: 'Budapest',
        zip: '1051',
        latitude: 47.5,
        longitude: 19.04,
      }),
    ).locate('203.0.113.7');
    expect(located).toMatchObject({
      countryCode: 'HU',
      country: 'Hungary',
      latitude: '47.5',
    });
    expect(
      await new IpstackLocator(
        'https://ipstack.example.test',
        'key',
        answer({ success: false, error: { code: 101 } }),
      ).locate('203.0.113.7'),
    ).toBeNull();
  });
});

describe('the classic report pages for producers', () => {
  it('sends the key and both ids, and passes the PDF on', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = ((url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(new Response(Buffer.from('%PDF-1.4 sample')));
    }) as typeof fetch;
    const reports = new ClassicProducerReports(
      'https://classic.example.test/publicsites/',
      'k'.repeat(32),
      fetcher,
    );
    const pdf = await reports.results(900101, 900001, 880009);
    expect(pdf.toString()).toContain('%PDF-');
    expect(calls[0].url).toBe(
      'https://classic.example.test/publicsites/presults.asp?idct=880009',
    );
    expect(calls[0].init.body).toBe('iduser=900101&iddp=900001');
    expect(calls[0].init.headers).toMatchObject({
      'x-bridge-key': 'k'.repeat(32),
    });
    await reports.statusReport(900101, 900001);
    expect(calls[1].url).toBe(
      'https://classic.example.test/publicsites/pstatusreport.asp',
    );
  });

  it('treats an empty answer as "not yours" and anything else as a failure', async () => {
    const answering = (body: string, status = 200) =>
      new ClassicProducerReports('https://classic.example.test', 'k', () =>
        Promise.resolve(new Response(body, { status })),
      );
    await expect(answering('').results(1, 2, 3)).rejects.toThrow(
      'no report for this',
    );
    await expect(
      answering('<html>login</html>').results(1, 2, 3),
    ).rejects.toThrow('did not return a report');
    await expect(answering('%PDF-').results(1, 2, -3)).rejects.toThrow(
      'Not an id',
    );
  });
});
