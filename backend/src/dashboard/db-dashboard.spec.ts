import type { Database, SqlParams } from '../db/database';
import {
  BLOCKING_RESULT_SQL,
  classicWallTime,
  clearingVisitSql,
  DbDashboard,
  TAGS_SQL,
  toPerson,
  toResult,
  toWindow,
  type PersonRow,
  type ResultRow,
} from './db-dashboard';

const row = (extra: Partial<ResultRow> = {}): ResultRow => ({
  idct: 500,
  drawDate: '12/14/2026',
  gsp: 1,
  status: 0,
  completed: 0,
  unsuitable: 0,
  refund: 0,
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

const person = (extra: Partial<PersonRow> = {}): PersonRow => ({
  iddp: 900001,
  title: null,
  firstname: ' Dana ',
  lastname: 'Rivera',
  sex: 'Female',
  birthDate: '3/18/1994',
  stagename1: 'Dana Vale',
  stagename2: '',
  stagename3: null,
  ttstwitter: '',
  street1: '100 Sample Street',
  street2: null,
  city: 'Miami',
  state: 'FL',
  zipcode: '33101',
  country: 'United States',
  idcountry: 3,
  cellularphone: '3055550100',
  email: 'talent@example.test',
  ttsphotores: 1,
  ttsmobile: 0,
  ttsreminder: 14,
  ttsagent: -1,
  ttsagentname: null,
  ttsallpro: 0,
  ikmsrefcode: null,
  ttspicture: 2,
  passkitstatus_tts: 3,
  passkitstatus_ikms: 0,
  governmentIdExpiresOn: '2029-06-30',
  accactivated: 2,
  phiAuthorized: 1,
  phiRevoked: 0,
  phiRevokedOn: null,
  mhqOnFile: 1,
  mhqValid: 1,
  mhqValidUntil: '05/06/2027',
  mhqExpiredOn: '05/06/2026',
  ...extra,
});

describe('dashboard rows from the DPMSS database', () => {
  describe('where an order stands (tdash.asp 1130-1180)', () => {
    it.each([
      [{ status: 1, completed: 1 }, 'ready'],
      [{ status: 2, completed: 3 }, 'ready'],
      // Results are not out while the order is not completed.
      [{ status: 1, completed: 0, onRun: 1 }, 'in-testing'],
      [{ unsuitable: 1, onRun: 1 }, 'unsuitable'],
      [{ refund: 1 }, 'refund-processing'],
      [{ refund: 2 }, 'refunded'],
      [{ onRun: 1, collected: 1 }, 'in-testing'],
      [{ collected: 1, scannedAt: '12/14/2026 9:05:11 AM' }, 'collected'],
      [{ scannedAt: '12/14/2026 9:05:11 AM' }, 'scanned'],
      [{}, 'pending'],
    ] as [Partial<ResultRow>, string][])('%j is %s', (extra, state) => {
      expect(toResult(row(extra)).state).toBe(state);
    });

    it('labels the panels in the classic order', () => {
      expect(toResult(row({ covid: 1, swabs: 1, mgen: 1 })).panels).toEqual([
        'GSP',
        'COVID',
        'CT/GC-SWABS',
        'MGEN',
      ]);
      expect(toResult(row({ gsp: 0, urine: 1 })).panels).toEqual([
        'CT/GC-URINE',
      ]);
      // Nothing recognized: the page says "Individual Testing".
      expect(toResult(row({ gsp: 0 })).panels).toEqual([]);
    });

    it('gives the scan time and tracking number only while scanned', () => {
      expect(
        toResult(
          row({ scannedAt: '12/14/2026 2:05:11 PM', fedextn: ' 7946 ' }),
        ),
      ).toMatchObject({
        drawDate: '2026-12-14',
        scannedAt: '2026-12-14T14:05',
        trackingNumber: '7946',
      });
      const ready = toResult(
        row({
          status: 1,
          completed: 1,
          scannedAt: '12/14/2026 2:05:11 PM',
          fedextn: '7946',
        }),
      );
      expect(ready.scannedAt).toBeUndefined();
      expect(ready.trackingNumber).toBeUndefined();
    });
  });

  it('reads classic date-and-time text as lab wall-clock time', () => {
    expect(classicWallTime('12/16/2026 12:12:58 AM')).toBe('2026-12-16T00:12');
    expect(classicWallTime('12/16/2026 11:48:15')).toBe('2026-12-16T11:48');
    expect(classicWallTime('12/16/2026')).toBe('2026-12-16T00:00');
    expect(classicWallTime('')).toBeNull();
  });

  describe('a clearance window', () => {
    it('expires the window after the draw date', () => {
      expect(
        toWindow(14, { drawDate: '12/10/2026', us: 1, eu: 0 }, false),
      ).toEqual({
        days: 14,
        cleared: true,
        expiresOn: '2026-12-24',
        regions: ['us'],
      });
    });
    it('is not cleared without a qualifying visit', () => {
      expect(toWindow(7, undefined, false).cleared).toBe(false);
    });
    it('is not cleared while an abnormal result is unresolved', () => {
      expect(
        toWindow(30, { drawDate: '12/10/2026', us: 1, eu: 1 }, true),
      ).toEqual({ days: 30, cleared: false, expiresOn: null, regions: [] });
    });
  });

  describe('the person', () => {
    it('reads the classic columns', () => {
      const read = toPerson('tts', person());
      expect(read).toMatchObject({
        firstName: 'Dana',
        birthDate: '1994-03-18',
        stageNames: ['Dana Vale'],
        twitter: null,
        mhq: { status: 'valid', date: '2027-05-06' },
        governmentIdExpiresOn: '2029-06-30',
        agent: { state: 'unspecified' },
        resultsVisibleTo: 'selected',
        picture: 'approved',
        clearId: 'installed',
        phiAuthorized: true,
        phiRevoked: false,
      });
    });
    it('reads the Clear ID of the site being visited', () => {
      expect(toPerson('ikms', person()).clearId).toBe('none');
    });
    it('tells an expired questionnaire from a missing one', () => {
      expect(toPerson('tts', person({ mhqValid: 0 })).mhq).toEqual({
        status: 'expired',
        date: '2026-05-06',
      });
      expect(
        toPerson('tts', person({ mhqOnFile: 0, mhqValid: 0 })).mhq,
      ).toEqual({ status: 'none', date: null });
    });
    it('reads 1 and 2 as activated, as the classic sign-in does', () => {
      expect(toPerson('tts', person({ accactivated: 1 })).activated).toBe(true);
      expect(toPerson('tts', person({ accactivated: 2 })).activated).toBe(true);
      expect(toPerson('tts', person({ accactivated: 0 })).activated).toBe(
        false,
      );
      expect(toPerson('tts', person({ accactivated: null })).activated).toBe(
        false,
      );
    });
    it('treats an unreadable ID expiry as none on file', () => {
      expect(
        toPerson('tts', person({ governmentIdExpiresOn: 'n/a' }))
          .governmentIdExpiresOn,
      ).toBeNull();
    });
  });

  describe('the queries', () => {
    const all = [
      BLOCKING_RESULT_SQL,
      TAGS_SQL,
      clearingVisitSql(7),
      clearingVisitSql(14),
      clearingVisitSql(30),
    ];

    it('are each scoped to one person by a parameter', () => {
      for (const sql of all) {
        expect(sql).toMatch(/iddp = @id/);
        expect(sql).not.toMatch(/\$\{|undefined|NaN/);
      }
    });

    it('read dates in a way SQL Server 2016 accepts', () => {
      // Style 23 is refused there when converting text to datetime; it
      // failed the dashboard for everyone with a 30-day clearance.
      for (const sql of all) {
        expect(sql).not.toMatch(
          /CONVERT\(\s*(small)?datetime2?\s*,[^,()]+,\s*23\s*\)/i,
        );
      }
      expect(TAGS_SQL).toContain('CONVERT(datetime, @draw, 120)');
    });

    it('carry the clearance rule the classic page uses', () => {
      const sql = clearingVisitSql(14);
      for (const tests of [
        '213',
        '227, 232',
        '4',
        '3, 122',
        '119',
        '307',
        '92, 301, 225',
        '93, 300, 224',
        '13',
        '222, 419',
      ]) {
        expect(sql).toContain(`idtest IN (${tests})`);
      }
      expect(sql).toContain('GETDATE()) <= 14');
      expect(BLOCKING_RESULT_SQL).toContain(
        'NOT IN (19, 9, 354, 64, 125, 175, 176, 177, 178, 179, 180, 181)',
      );
      expect(BLOCKING_RESULT_SQL).toContain('(119), (204), (122)');
    });

    it('asks for this site’s orders of this person only', async () => {
      const asked: { sql: string; params?: SqlParams }[] = [];
      const database = {
        writable: false,
        query: (sql: string, params?: SqlParams) => {
          asked.push({ sql, params });
          return Promise.resolve([]);
        },
      } as unknown as Database;
      const dashboard = new DbDashboard(database, 'America/New_York');
      await dashboard.results('ikms', 900001);
      await dashboard.result('tts', 900001, 880009);
      expect(asked[0].params).toEqual({ id: 900001, type: 2 });
      expect(asked[0].sql).toContain('wiw.cttype = @type');
      expect(asked[0].sql).toContain('wiw.iddp = @id');
      expect(asked[1].params).toEqual({ id: 900001, type: 0, order: 880009 });
      expect(asked[1].sql).toContain('wiw.idct = @order');
    });
  });
});
