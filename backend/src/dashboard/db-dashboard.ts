import { addDays, type IsoDate } from '../common/dates';
import { classicDate, toClassicDateTime } from '../db/classic-dates';
import type { Database } from '../db/database';
import type { SiteId } from '../site/sites';
import {
  CLEARANCE_DAYS,
  DashboardSource,
  type Clearance,
  type ClearanceDays,
  type ClearanceWindow,
  type DashboardPerson,
  type MhqStatus,
  type ResultEntry,
  type ResultState,
} from './dashboard';

/*
 * The dashboard read from the DPMSS database with the classic page's own
 * queries (tdash.asp; the comments give its line numbers on the TTS site),
 * always with parameters. Every query is scoped to one person: nothing here
 * scans results across customers.
 *
 * The clearance rule is the one the public verification pages use. It exists
 * in many classic copies; when the rule changes, this file changes with them.
 */

/** Classic ct.cttype: 0 is a Talent Testing Service order, 2 an iKnowMyStatus one. */
const ORDER_TYPE: Record<SiteId, number> = { tts: 0, ikms: 2 };

const LATEST_RESULTS = 8;

/**
 * Dates are read as the tables hold them (text typed by generations of
 * pages, or real dates) and understood by classicDate(), not by SQL.
 */
const pad = (n: number) => String(n).padStart(2, '0');

/** A classic date and time as lab wall-clock 'YYYY-MM-DDTHH:mm'. */
export function classicWallTime(value: unknown): string | null {
  const date = classicDate(value);
  if (!date) return null;
  if (value instanceof Date) {
    return `${date}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
  }
  const time = /(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?\s*$/i.exec(
    String(value).trim(),
  );
  if (!time) return `${date}T00:00`;
  let hour = +time[1];
  const meridiem = time[3]?.toUpperCase();
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  return `${date}T${pad(hour)}:${time[2]}`;
}

/* ---- The person (tdash.asp 25, 682-807, 884-967) ---- */

const PERSON_SQL = `
  SELECT d.iddp, d.title, d.firstname, d.lastname, d.sex,
    d.datebirth AS birthDate,
    d.stagename1, d.stagename2, d.stagename3, d.ttstwitter,
    d.street1, d.street2, d.city, d.state, d.zipcode, d.country, d.idcountry,
    d.cellularphone, d.email,
    d.ttsphotores, d.ttsmobile, d.ttsreminder,
    d.ttsagent, d.ttsagentname, d.ttsallpro,
    d.ikmsrefcode, d.ttspicture, d.passkitstatus_tts, d.passkitstatus_ikms,
    d.id1expdate AS governmentIdExpiresOn,
    -- Read from dp: the column is granted there for sign-in.
    (SELECT a.accactivated FROM dp a WHERE a.iddp = d.iddp) AS accactivated,
    CASE WHEN d.hipaadatetime IS NULL THEN 0 ELSE 1 END AS phiAuthorized,
    CASE WHEN d.hipaarevdatetime IS NULL THEN 0 ELSE 1 END AS phiRevoked,
    d.hipaarevdatetime AS phiRevokedOn,
    (SELECT COUNT(*) FROM (SELECT TOP 1 m.iddp FROM mhq2r m
      WHERE m.iddp = d.iddp) q) AS mhqOnFile,
    (SELECT TOP 1 m.expiration FROM vmhq2r m
      WHERE m.expired = 0 AND m.iddp = d.iddp
      ORDER BY m.idmhq2r DESC) AS mhqValidUntil,
    (SELECT TOP 1 m.expiration FROM vmhq2r m
      WHERE m.expired = 1 AND m.iddp = d.iddp
      ORDER BY m.idmhq2r DESC) AS mhqExpiredOn,
    (SELECT COUNT(*) FROM (SELECT TOP 1 m.iddp FROM vmhq2r m
      WHERE m.expired = 0 AND m.iddp = d.iddp) q) AS mhqValid
  FROM vdp d
  WHERE d.iddp = @id`;

export interface PersonRow {
  iddp: number;
  title: string | null;
  firstname: string | null;
  lastname: string | null;
  sex: string | null;
  birthDate: unknown;
  stagename1: string | null;
  stagename2: string | null;
  stagename3: string | null;
  ttstwitter: string | null;
  street1: string | null;
  street2: string | null;
  city: string | null;
  state: string | null;
  zipcode: string | null;
  country: string | null;
  idcountry: number | null;
  cellularphone: string | null;
  email: string | null;
  ttsphotores: number | boolean | null;
  ttsmobile: number | boolean | null;
  ttsreminder: number | null;
  ttsagent: number | null;
  ttsagentname: string | null;
  ttsallpro: number | boolean | null;
  ikmsrefcode: string | null;
  ttspicture: number | null;
  passkitstatus_tts: number | null;
  passkitstatus_ikms: number | null;
  governmentIdExpiresOn: unknown;
  accactivated: number | null;
  phiAuthorized: number;
  phiRevoked: number;
  phiRevokedOn: unknown;
  mhqOnFile: number;
  mhqValid: number;
  mhqValidUntil: unknown;
  mhqExpiredOn: unknown;
}

const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
const on = (value: unknown) => value === true || Number(value) === 1;

/** Classic passkitstatus: 0 none, 1 being prepared, 2/22 ready to add, 3/33 installed. */
function clearId(status: number | null): DashboardPerson['clearId'] {
  switch (Number(status)) {
    case 1:
      return 'requested';
    case 2:
    case 22:
      return 'ready';
    case 3:
    case 33:
      return 'installed';
    default:
      return 'none';
  }
}

export function toPerson(site: SiteId, row: PersonRow): DashboardPerson {
  const mhqStatus: MhqStatus = !row.mhqOnFile
    ? 'none'
    : row.mhqValid
      ? 'valid'
      : 'expired';
  const agent = Number(row.ttsagent);
  return {
    accountId: row.iddp,
    title: text(row.title),
    firstName: text(row.firstname),
    lastName: text(row.lastname),
    birthDate: classicDate(row.birthDate),
    sex: text(row.sex),
    stageNames: [row.stagename1, row.stagename2, row.stagename3]
      .map(text)
      .filter(Boolean),
    twitter: text(row.ttstwitter) || null,
    address: {
      lines: [row.street1, row.street2].map(text).filter(Boolean),
      city: text(row.city),
      state: text(row.state),
      postalCode: text(row.zipcode),
      country: text(row.country),
    },
    countryId: row.idcountry === null ? null : Number(row.idcountry),
    phone: text(row.cellularphone),
    email: text(row.email),
    activated: row.accactivated === 1 || row.accactivated === 2,
    mhq: {
      status: mhqStatus,
      date:
        mhqStatus === 'valid'
          ? classicDate(row.mhqValidUntil)
          : mhqStatus === 'expired'
            ? classicDate(row.mhqExpiredOn)
            : null,
    },
    governmentIdExpiresOn: classicDate(row.governmentIdExpiresOn),
    phiAuthorized: row.phiAuthorized === 1,
    phiRevoked: row.phiRevoked === 1,
    phiRevokedOn: row.phiRevoked === 1 ? classicDate(row.phiRevokedOn) : null,
    reminderDays: Number(row.ttsreminder) || 0,
    smsAlerts: on(row.ttsmobile),
    photoOnResults: on(row.ttsphotores),
    // Classic: -1 never chosen, 0 none, otherwise the agency's id.
    agent:
      agent === -1 || row.ttsagent === null
        ? { state: 'unspecified' }
        : agent === 0
          ? { state: 'none' }
          : { state: 'named', name: text(row.ttsagentname) },
    resultsVisibleTo: on(row.ttsallpro) ? 'all' : 'selected',
    referralCode: text(row.ikmsrefcode) || null,
    picture:
      Number(row.ttspicture) === 2
        ? 'approved'
        : Number(row.ttspicture) === 1
          ? 'review'
          : 'none',
    clearId: clearId(
      site === 'ikms' ? row.passkitstatus_ikms : row.passkitstatus_tts,
    ),
  };
}

/* ---- Cleared or not (tdash.asp 986-1077) ---- */

/** A released result for one of `tests` on the visit, inside the window. */
const onVisit = (tests: number[], days: number) => `
    EXISTS (SELECT 1 FROM vcnc
      WHERE isrc = 0 AND idtest IN (${tests.join(', ')})
        AND idmr = wiw.idmr AND iddp = wiw.iddp
        AND DATEDIFF(day, CONVERT(datetime, collectiondate, 101), GETDATE()) <= ${days})`;

/**
 * The latest visit inside the window that carried the whole panel: HIV
 * (213, 119), syphilis (227 or 232, 13), HBsAg (4), HCV (3 or 122),
 * chlamydia and gonorrhea (307, or one of each family), and trichomonas
 * (222 or 419, or an earlier cleared-positive one). The numbers are the
 * constants above, never input.
 */
export const clearingVisitSql = (days: ClearanceDays) => `
  SELECT TOP 1
    wiw.drawdate AS drawDate,
    CASE WHEN ${onVisit([227, 232], days)} THEN 1 ELSE 0 END AS us,
    CASE WHEN ${onVisit([304, 314], days)} THEN 1 ELSE 0 END AS eu
  FROM vct AS wiw
  WHERE wiw.iddp = @id AND wiw.completed > 0 AND wiw.datetimex IS NOT NULL
    AND DATEDIFF(day, CONVERT(datetime, wiw.datetimex, 101), GETDATE()) <= ${days}
    AND ${onVisit([213], days)}
    AND ${onVisit([227, 232], days)}
    AND ${onVisit([4], days)}
    AND ${onVisit([3, 122], days)}
    AND ${onVisit([119], days)}
    AND (${onVisit([307], days)}
      OR (${onVisit([92, 301, 225], days)}
        AND ${onVisit([93, 300, 224], days)}))
    AND ${onVisit([13], days)}
    AND (${onVisit([222, 419], days)}
      OR EXISTS (SELECT 1 FROM vcnc
        WHERE isrc = 0 AND idtest IN (222, 419)
          AND idresult IN (137, 142, 146) AND iddp = wiw.iddp))
  ORDER BY CONVERT(datetime, wiw.drawdate, 101) DESC`;

const stamp = (alias: string) =>
  `CONVERT(float, CONVERT(varchar, FORMAT(CONVERT(datetime, ${alias}.collectiondate, 101), 'yyyyMMdd')) + CONVERT(varchar, ${alias}.iddpdiagnostics))`;

/**
 * An unresolved abnormal result: the latest result of any test that is not
 * negative, non-reactive or positive-cleared. One row means "Not Cleared"
 * whatever the latest visit says. Ignored: tests that never decide clearance
 * (19, 9, 354, HCV genotype 64, RIBA 125 and its bands 175-181), a pooled NAT
 * (193) answered by later HIV, HBV and HCV NATs, and a test replaced by its
 * successor.
 */
export const BLOCKING_RESULT_SQL = `
  SELECT TOP 1 t1.iddpdiagnostics
  FROM vdpdiagnostics t1
  WHERE t1.iddp = @id
    AND t1.idresult NOT IN (2, 4, 137, 142, 146, 37)
    AND t1.isrc = 0 AND t1.idresultfamily <> 5
    AND t1.idtest NOT IN (19, 9, 354, 64, 125, 175, 176, 177, 178, 179, 180, 181)
    AND NOT (t1.idtest = 193 AND NOT EXISTS (
      SELECT 1 FROM (VALUES (119), (204), (122)) AS c(idtest)
      WHERE NOT EXISTS (SELECT 1 FROM vdpdiagnostics t3
        WHERE t3.iddp = t1.iddp AND t3.idtest = c.idtest AND t3.isrc = 0
          AND CONVERT(datetime, t3.collectiondate, 101) >= CONVERT(datetime, t1.collectiondate, 101))))
    AND t1.showonptr = 1 AND t1.range1 <> 0
    AND ${stamp('t1')} = (
      SELECT MAX(${stamp('t0')}) FROM vdpdiagnostics t0
      WHERE t0.iddp = t1.iddp AND t0.idtest = t1.idtest AND t0.isrc = 0)
    AND NOT EXISTS (
      SELECT 1 FROM vdpdiagnostics t2
      JOIN (VALUES (220, 314), (221, 314), (218, 313), (219, 313), (302, 306))
        AS successors(old_idtest, new_idtest)
        ON t2.idtest = successors.new_idtest AND t1.idtest = successors.old_idtest
      WHERE t2.iddp = t1.iddp AND t2.isrc = 0 AND ${stamp('t2')} > ${stamp('t1')})`;

/**
 * @draw is yyyy-mm-dd. Read with style 120: SQL Server 2016 (the live server)
 * refuses style 23 when converting text to datetime, which failed this
 * statement for everyone with a 30-day clearance.
 */
const DRAW = 'CONVERT(datetime, @draw, 120)';

/** A released result for one of `tests` in the 30 days from the clearing draw. */
const sinceDraw = (tests: number[]) => `
    EXISTS (SELECT 1 FROM vcnc
      WHERE isrc = 0 AND iddp = @id AND idtest IN (${tests.join(', ')})
        AND CONVERT(datetime, collectiondate, 101) >= ${DRAW}
        AND CONVERT(datetime, collectiondate, 101) <= DATEADD(day, 30, ${DRAW}))`;

/** What the 30-day clearance covers beyond the panel (tdash.asp 1068). */
export const TAGS_SQL = `
  SELECT
    CASE WHEN ${sinceDraw([318])} THEN 1 ELSE 0 END AS covid,
    CASE WHEN (${sinceDraw([218])} AND ${sinceDraw([219])})
      OR ${sinceDraw([304, 314, 224, 225, 232])} THEN 1 ELSE 0 END AS swabs,
    CASE WHEN ${sinceDraw([302, 306])} THEN 1 ELSE 0 END AS mgen
  FROM (SELECT 1 AS one) AS base
  WHERE EXISTS (SELECT 1 FROM vcnc
    WHERE isrc = 0 AND iddp = @id
      AND CONVERT(datetime, collectiondate, 101) = ${DRAW})`;

export interface VisitRow {
  drawDate: unknown;
  us: number;
  eu: number;
}

export function toWindow(
  days: ClearanceDays,
  visit: VisitRow | undefined,
  blocked: boolean,
): ClearanceWindow {
  const draw = classicDate(visit?.drawDate);
  if (!visit || !draw || blocked) {
    return { days, cleared: false, expiresOn: null, regions: [] };
  }
  return {
    days,
    cleared: true,
    expiresOn: addDays(draw, days),
    regions: [
      ...(visit.us === 1 ? (['us'] as const) : []),
      ...(visit.eu === 1 ? (['eu'] as const) : []),
    ],
  };
}

/* ---- Latest results (tdash.asp 1097-1180) ---- */

const onOrder = (column: 'idpanel' | 'idtest', id: number) =>
  `EXISTS (SELECT 1 FROM cttest WHERE idct = wiw.idct AND ${column} = ${id})`;

const resultsSql = (where: string, top: number) => `
  SELECT TOP ${top} wiw.idct,
    wiw.drawdate AS drawDate,
    wiw.gsp, wiw.status, wiw.completed, wiw.unsuitable, wiw.refund, wiw.fedextn,
    CASE WHEN wiw.datetimex IS NULL THEN 0 ELSE 1 END AS onRun,
    wiw.dovdatetime AS scannedAt,
    CASE WHEN ${onOrder('idpanel', 45)} AND ${onOrder('idpanel', 46)}
      THEN 1 ELSE 0 END AS swabs,
    CASE WHEN ${onOrder('idtest', 318)} THEN 1 ELSE 0 END AS covid,
    CASE WHEN ${onOrder('idtest', 302)} THEN 1 ELSE 0 END AS mgen,
    CASE WHEN wiw.gsp = 0 AND ${onOrder('idpanel', 7)} THEN 1 ELSE 0 END AS urine,
    CASE WHEN EXISTS (SELECT 1 FROM vctsosample WHERE idct = wiw.idct)
      THEN 1 ELSE 0 END AS collected
  FROM vct AS wiw
  WHERE NOT (wiw.usernameq = 'PenVer' AND wiw.completed = 0)
    AND wiw.cttype = @type AND wiw.idct <> 1275 AND wiw.iddp = @id${where}
  ORDER BY CONVERT(datetime, wiw.drawdate, 101) DESC`;

export interface ResultRow {
  idct: number;
  drawDate: unknown;
  gsp: number | boolean | null;
  status: number | null;
  completed: number | null;
  unsuitable: number | boolean | null;
  refund: number | null;
  fedextn: string | null;
  onRun: number;
  scannedAt: unknown;
  swabs: number;
  covid: number;
  mgen: number;
  urine: number;
  collected: number;
}

/** The classic page's chain of ifs, in its order. */
function stateOf(row: ResultRow): ResultState {
  const status = Number(row.status);
  const completed = Number(row.completed);
  if ((status === 1 || status === 2) && (completed === 1 || completed === 3)) {
    return 'ready';
  }
  if (on(row.unsuitable)) return 'unsuitable';
  const refund = Number(row.refund);
  if (refund === 1) return 'refund-processing';
  if (refund === 2) return 'refunded';
  if (row.onRun === 1) return 'in-testing';
  if (row.collected === 1) return 'collected';
  if (row.scannedAt !== null && row.scannedAt !== undefined) return 'scanned';
  return 'pending';
}

export function toResult(row: ResultRow): ResultEntry {
  const state = stateOf(row);
  const tracking = text(row.fedextn);
  const scannedAt = state === 'scanned' ? classicWallTime(row.scannedAt) : null;
  return {
    orderId: row.idct,
    drawDate: classicDate(row.drawDate),
    panels: [
      ...(on(row.gsp) ? ['GSP'] : []),
      ...(row.urine === 1 ? ['CT/GC-URINE'] : []),
      ...(row.covid === 1 ? ['COVID'] : []),
      ...(row.swabs === 1 ? ['CT/GC-SWABS'] : []),
      ...(row.mgen === 1 ? ['MGEN'] : []),
    ],
    state,
    ...(scannedAt ? { scannedAt } : {}),
    ...(state === 'scanned' && tracking ? { trackingNumber: tracking } : {}),
  };
}

export class DbDashboard extends DashboardSource {
  readonly available = true;

  constructor(
    private readonly database: Database,
    private readonly timeZone: string,
  ) {
    super();
  }

  get writable(): boolean {
    return this.database.writable;
  }

  async person(
    site: SiteId,
    accountId: number,
  ): Promise<DashboardPerson | null> {
    const [row] = await this.database.query<PersonRow>(PERSON_SQL, {
      id: accountId,
    });
    return row ? toPerson(site, row) : null;
  }

  async clearance(accountId: number): Promise<Clearance> {
    const id = { id: accountId };
    const [blocking, ...visits] = await Promise.all([
      this.database.query(BLOCKING_RESULT_SQL, id),
      ...CLEARANCE_DAYS.map((days) =>
        this.database.query<VisitRow>(clearingVisitSql(days), id),
      ),
    ]);
    const blocked = blocking.length > 0;
    const windows = CLEARANCE_DAYS.map((days, index) =>
      toWindow(days, visits[index][0], blocked),
    );
    const thirty = windows.find((window) => window.days === 30);
    const draw = classicDate(visits[CLEARANCE_DAYS.indexOf(30)][0]?.drawDate);
    if (!thirty?.cleared || !draw) return { windows, tags: [] };
    return { windows, tags: await this.tags(accountId, draw) };
  }

  private async tags(accountId: number, draw: IsoDate): Promise<string[]> {
    const [row] = await this.database.query<{
      covid: number;
      swabs: number;
      mgen: number;
    }>(TAGS_SQL, { id: accountId, draw });
    return [
      'GSP',
      ...(row?.covid === 1 ? ['COVID'] : []),
      ...(row?.swabs === 1 ? ['CT/GC-SWABS'] : []),
      ...(row?.mgen === 1 ? ['MGEN'] : []),
    ];
  }

  async results(site: SiteId, accountId: number): Promise<ResultEntry[]> {
    const rows = await this.database.query<ResultRow>(
      resultsSql('', LATEST_RESULTS),
      { id: accountId, type: ORDER_TYPE[site] },
    );
    return rows.map(toResult);
  }

  async result(
    site: SiteId,
    accountId: number,
    orderId: number,
  ): Promise<ResultEntry | null> {
    const [row] = await this.database.query<ResultRow>(
      resultsSql(' AND wiw.idct = @order', 1),
      { id: accountId, type: ORDER_TYPE[site], order: orderId },
    );
    return row ? toResult(row) : null;
  }

  /** tdash.asp 300: the date and time as the classic page writes them. */
  async authorizePhi(accountId: number, at: Date): Promise<void> {
    await this.database.write((tx) =>
      tx.execute(
        `UPDATE dp SET hipaadatetime = @at
         WHERE iddp = @id AND hipaadatetime IS NULL`,
        { id: accountId, at: toClassicDateTime(at, this.timeZone) },
      ),
    );
  }
}
