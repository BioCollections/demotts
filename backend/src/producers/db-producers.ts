import {
  CLEARANCE_DAYS,
  type ResultEntry,
  type ResultState,
} from '../dashboard/dashboard';
import {
  BLOCKING_RESULT_SQL,
  classicWallTime,
  clearingVisitSql,
  toWindow,
} from '../dashboard/db-dashboard';
import {
  classicDate,
  toClassicDate,
  toClassicDateTime,
} from '../db/classic-dates';
import type { Database } from '../db/database';
import { codeGroups, isCreditPanel, newCreditCode } from './credits';
import {
  ProducerSource,
  type AgencyTalent,
  type Credit,
  type CreditPurchase,
  type CreditState,
  type IpLocation,
  type OrderedTest,
  type ProducerCounts,
  type ProducerProfile,
  type QueuedOrder,
  type QueueState,
  type ReportDay,
  type SearchLogEntry,
  type TalentCard,
  type TalentMatch,
} from './producer';
import { readSearch, startsWith } from './search';

/*
 * The Producer/Agent dashboard read from the DPMSS database with the classic
 * pages' own queries (the comments name the page and its line on the TTS
 * site), always with parameters.
 *
 * NOT RUN YET: this was written while the database server was down. Every
 * query follows a classic one, but none has met the real tables. Try each
 * page against a copy of the database before this driver goes live.
 */

/** The classic pages leave this one order out of every list (pdash.asp 377). */
const EXCLUDED_ORDER = 1275;

/**
 * One account works for another's agency: the classic pages look up the
 * company of user 909 when user 482 is signed in (pdash.asp 358,
 * agentlist.asp 121, agentqlist.asp 153, agentlist_remove.asp 29).
 */
const AGENCY_ALIAS: Record<number, number> = { 482: 909 };

/** Classic users.idusergroup of producers and agents. */
const PRODUCER_GROUP = 7;

const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
const on = (value: unknown) => value === true || Number(value) === 1;
const names = (...values: unknown[]) => values.map(text).filter(Boolean);
const dollars = (cents: number) => Math.round(cents) / 100;

/** How the classic log tables name a producer. */
const logName = (userId: number) => `producer-${userId}`;

/** The first letter of the card brand, as classic authcc keeps it. */
const cardLetter = (brand?: string) => {
  const letter = (brand ?? '').trim().charAt(0).toUpperCase();
  return ['V', 'M', 'A', 'D'].includes(letter) ? letter : '-';
};

/**
 * The person lets this producer see them (pdash.asp 475-491, jsonpdash.asp
 * 154): they show everyone, picked this user, have this company as their
 * agency, or named one of the company's venues on an order. `d` is vdp.
 */
const visibleSql = (picks: 'tapro' | 'vtapro') => `(
    d.ttsallpro = 1
    OR EXISTS (SELECT 1 FROM ${picks} p WHERE p.iduser = @user AND p.iddp = d.iddp)
    OR d.ttsagentidclientcompany = @company
    OR EXISTS (SELECT 1 FROM ct
      INNER JOIN client ON client.idclient = ct.brothel_idclient
      WHERE client.idclientcompany = @company AND ct.iddp = d.iddp))`;

const MATCH_COLUMNS = `d.iddp, d.title, d.firstname, d.lastname,
    d.datebirth AS birthDate, d.stagename1, d.stagename2, d.stagename3`;

interface MatchRow {
  iddp: number;
  title: string | null;
  firstname: string | null;
  lastname: string | null;
  birthDate: unknown;
  stagename1: string | null;
  stagename2: string | null;
  stagename3: string | null;
}

const toMatch = (row: MatchRow): TalentMatch => ({
  id: row.iddp,
  title: text(row.title),
  firstName: text(row.firstname),
  lastName: text(row.lastname),
  birthDate: classicDate(row.birthDate),
  stageNames: names(row.stagename1, row.stagename2, row.stagename3),
});

const SEARCH_LIMIT = 50;
const RECENT = 15;
const LATEST_RESULTS = 8;

/* ---- A talent's latest results, as a producer sees them (pdash.asp 796-865) ---- */

const onOrder = (column: 'idpanel' | 'idtest', id: number) =>
  `EXISTS (SELECT 1 FROM cttest WHERE idct = wiw.idct AND ${column} = ${id})`;

const collectedSql = 'EXISTS (SELECT 1 FROM vctsosample WHERE idct = wiw.idct)';

/** `completed` lists come from constants here, never from input. */
const talentResultsSql = (completed: number[], one = false) => `
  SELECT TOP ${one ? 1 : LATEST_RESULTS} wiw.idct, wiw.drawdate AS drawDate, wiw.gsp,
    wiw.completed, wiw.fedextn,
    CASE WHEN wiw.datetimex IS NULL THEN 0 ELSE 1 END AS onRun,
    wiw.dovdatetime AS scannedAt,
    CASE WHEN ${onOrder('idpanel', 45)} AND ${onOrder('idpanel', 46)}
      THEN 1 ELSE 0 END AS swabs,
    CASE WHEN ${onOrder('idtest', 318)} THEN 1 ELSE 0 END AS covid,
    CASE WHEN ${onOrder('idtest', 302)} THEN 1 ELSE 0 END AS mgen,
    CASE WHEN wiw.gsp = 0 AND ${onOrder('idpanel', 7)} THEN 1 ELSE 0 END AS urine,
    CASE WHEN ${collectedSql} THEN 1 ELSE 0 END AS collected
  FROM vct AS wiw
  WHERE NOT (wiw.usernameq = 'PenVer' AND wiw.completed = 0)
    AND wiw.cttype = 0 AND wiw.completed IN (${completed.join(', ')})
    AND wiw.unsuitable = 0 AND wiw.todelete = 0 AND wiw.refund = 0
    AND wiw.idct <> ${EXCLUDED_ORDER} AND wiw.iddp = @id${one ? ' AND wiw.idct = @order' : ''}
  ORDER BY CONVERT(datetime, wiw.drawdate, 101) DESC`;

export interface ProducerResultRow {
  idct: number;
  drawDate: unknown;
  gsp: number | boolean | null;
  completed: number | null;
  fedextn: string | null;
  onRun: number;
  scannedAt: unknown;
  swabs: number;
  covid: number;
  mgen: number;
  urine: number;
  collected: number;
}

function queueState(row: {
  onRun: number;
  collected: number;
  scannedAt: unknown;
}): QueueState {
  if (row.onRun === 1) return 'in-testing';
  if (row.collected === 1) return 'collected';
  if (row.scannedAt !== null && row.scannedAt !== undefined) return 'scanned';
  return 'pending';
}

export function toProducerResult(row: ProducerResultRow): ResultEntry {
  // pdash.asp 817: 0 is on its way; 1 and 3 can be opened.
  const state: ResultState =
    Number(row.completed) === 0 ? queueState(row) : 'ready';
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

/* ---- Testing credits (testingcredits.asp 466, 586-640) ---- */

export interface CreditRow {
  idttspc: number;
  paneltype: number | null;
  completecode: string | null;
  email: string | null;
  buydatetime: unknown;
  servicetran: string | null;
  status: number | null;
  freecode: number | boolean | null;
  freecodeexpired: number | boolean | null;
  idct: number | null;
  idmr: number | null;
  iddp: number | null;
  firstname: string | null;
  lastname: string | null;
  datetimeq: unknown;
}

export function toCredit(row: CreditRow): Credit | null {
  if (!isCreditPanel(row.paneltype)) return null;
  const status = Number(row.status);
  const free = on(row.freecode);
  const state: CreditState =
    status === 1
      ? row.idmr === null
        ? 'used-awaiting-samples'
        : 'used'
      : free && on(row.freecodeexpired)
        ? 'expired'
        : status === 0
          ? 'available'
          : 'unavailable';
  return {
    id: row.idttspc,
    panel: row.paneltype,
    code: text(row.completecode).replace(/\D/g, ''),
    purchasedBy: text(row.email),
    purchasedAt: classicWallTime(row.buydatetime),
    transactionId: text(row.servicetran),
    state,
    free,
    ...(status === 1 && row.iddp
      ? {
          usedBy: {
            talentId: row.iddp,
            firstName: text(row.firstname),
            lastName: text(row.lastname),
            at: classicWallTime(row.datetimeq),
          },
        }
      : {}),
  };
}

/* ---- The agency's talents (agentlist.asp 134-180) ---- */

/** The talent dashboard's own queries, pointed at each talent of the list. */
const perTalent = (sql: string) => sql.replace(/@id\b/g, 'g.iddp');

const AGENCY_TALENTS_SQL = `
  SELECT g.iddp, g.firstname, g.lastname, g.stagename1, g.stagename2, g.stagename3,
    CASE WHEN EXISTS (${perTalent(BLOCKING_RESULT_SQL)}) THEN 1 ELSE 0 END AS blocked,
    ${CLEARANCE_DAYS.map(
      (days) =>
        `v${days}.drawDate AS draw${days}, v${days}.us AS us${days}, v${days}.eu AS eu${days}`,
    ).join(',\n    ')},
    latest.idct AS latestOrder, latest.drawdate AS latestDraw
  FROM vdp AS g
  ${CLEARANCE_DAYS.map(
    (days) => `OUTER APPLY (${perTalent(clearingVisitSql(days))}) AS v${days}`,
  ).join('\n  ')}
  OUTER APPLY (SELECT TOP 1 c.idct, c.drawdate FROM vct c
    WHERE c.completed = 1 AND c.todelete = 0 AND c.refund = 0
      AND c.idct <> ${EXCLUDED_ORDER} AND c.iddp = g.iddp
    ORDER BY CONVERT(datetime, c.drawdate, 101) DESC) AS latest
  WHERE g.ttsagent = @agency
    AND EXISTS (SELECT 1 FROM ct WHERE ct.iddp = g.iddp
      AND DATEDIFF(month, CONVERT(datetime, ct.datetimex, 101), GETDATE()) <= 6)`;

type AgencyRow = {
  iddp: number;
  firstname: string | null;
  lastname: string | null;
  stagename1: string | null;
  stagename2: string | null;
  stagename3: string | null;
  blocked: number;
  latestOrder: number | null;
  latestDraw: unknown;
} & Record<string, unknown>;

export function toAgencyTalent(row: AgencyRow): AgencyTalent {
  const blocked = row.blocked === 1;
  return {
    id: row.iddp,
    firstName: text(row.firstname),
    lastName: text(row.lastname),
    stageNames: names(row.stagename1, row.stagename2, row.stagename3),
    windows: CLEARANCE_DAYS.map((days) =>
      toWindow(
        days,
        row[`draw${days}`] === null || row[`draw${days}`] === undefined
          ? undefined
          : {
              drawDate: row[`draw${days}`],
              us: Number(row[`us${days}`]),
              eu: Number(row[`eu${days}`]),
            },
        blocked,
      ),
    ),
    // agentlist.asp 178: nothing to open while a result is unresolved.
    latest:
      blocked || row.latestOrder === null || row.latestOrder === undefined
        ? null
        : { orderId: row.latestOrder, drawDate: classicDate(row.latestDraw) },
  };
}

const byName = <T extends { lastName: string; firstName: string }>(
  a: T,
  b: T,
) =>
  a.lastName.localeCompare(b.lastName) ||
  a.firstName.localeCompare(b.firstName);

/** The longest-lasting clearance first, as the classic table sorts (agentlist.asp 179). */
const clearedScore = (talent: AgencyTalent) =>
  [30, 14, 7].reduce(
    (score, days) =>
      score * 2 +
      (talent.windows.find((window) => window.days === days)?.cleared ? 1 : 0),
    0,
  );

export class DbProducers extends ProducerSource {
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

  /** pdash.asp 30, 281-283. A disabled or deactivated account has no dashboard. */
  async profile(userId: number): Promise<ProducerProfile | null> {
    const [row] = await this.database.query<{
      iduser: number;
      idclientcompany: number | null;
      title: string | null;
      firstname: string | null;
      lastname: string | null;
      company: string | null;
      address: string | null;
      telephone: string | null;
      fax: string | null;
      email1: string | null;
      street1: string | null;
      street2: string | null;
      city: string | null;
      state: string | null;
      status3access: number | boolean | null;
      globalip: number | boolean | null;
    }>(
      `SELECT p.iduser, p.idclientcompany, p.title, p.firstname, p.lastname, p.company,
              p.address, p.telephone, p.fax, p.email1, p.street1, p.street2, p.city,
              p.state, p.status3access, p.globalip
       FROM vproducer p
       WHERE p.iduser = @id AND p.idusergroup = ${PRODUCER_GROUP}
         AND p.logindisabled = 0 AND p.deactivated = 0`,
      { id: userId },
    );
    if (!row || row.idclientcompany === null) return null;
    const [agency] = await this.database.query<{ idctaccept: number }>(
      `SELECT TOP 1 a.idctaccept
       FROM vctaccept a
       WHERE a.idctaccepttype = 1 AND a.idclientcompany =
         (SELECT p.idclientcompany FROM vproducer p WHERE p.iduser = @id)`,
      { id: AGENCY_ALIAS[userId] ?? userId },
    );
    return {
      userId: row.iduser,
      companyId: row.idclientcompany,
      title: text(row.title),
      firstName: text(row.firstname),
      lastName: text(row.lastname),
      company: text(row.company),
      addressLines: text(row.address)
        .split(/\r?\n|<br\s*\/?>/i)
        .map((line) => line.trim())
        .filter(Boolean),
      phone: text(row.telephone),
      fax: text(row.fax),
      email: text(row.email1),
      billing: {
        address: names(row.street1, row.street2).join(', '),
        city: text(row.city),
        state: text(row.state),
      },
      preliminaryResults: on(row.status3access),
      anyCountry: on(row.globalip),
      agencyId: agency?.idctaccept ?? null,
    };
  }

  /** Orders a producer may see: on their way, final, and preliminary for some. */
  private completed(profile: ProducerProfile, final: boolean): number[] {
    return [
      0,
      ...(profile.preliminaryResults ? [3] : []),
      ...(final ? [1] : []),
    ];
  }

  /** pdash.asp 300-380. */
  async counts(profile: ProducerProfile): Promise<ProducerCounts> {
    const one = async (sql: string, params: Record<string, number>) =>
      Number(
        (await this.database.query<{ total: number }>(sql, params))[0]?.total,
      ) || 0;
    const agency = profile.agencyId;
    const [creditsAvailable, testsOrdered, agencyTalents, agencyQueued] =
      await Promise.all([
        one(
          `SELECT COUNT(idttspc) AS total FROM vttspc
           WHERE iduser = @user AND type = 2 AND paneltype IN (2, 3, 4, 5, 6, 7) AND status = 0`,
          { user: profile.userId },
        ),
        one('SELECT COUNT(idct) AS total FROM ct WHERE pa_iduser = @user', {
          user: profile.userId,
        }),
        agency === null
          ? 0
          : one(
              `SELECT COUNT(DISTINCT wiw.iddp) AS total FROM dp AS wiw
               WHERE wiw.ttsagent = @agency AND EXISTS (SELECT 1 FROM ct
                 WHERE ct.iddp = wiw.iddp
                   AND DATEDIFF(month, CONVERT(datetime, ct.datetimex, 101), GETDATE()) <= 6)`,
              { agency },
            ),
        agency === null
          ? 0
          : one(
              `SELECT COUNT(DISTINCT wiw.iddp) AS total FROM dp AS wiw
               WHERE wiw.ttsagent = @agency AND EXISTS (SELECT 1 FROM ct
                 WHERE DATEDIFF(month, CONVERT(datetime, ct.datetimeq, 101), GETDATE()) <= 6
                   AND ct.iddp = wiw.iddp
                   AND ct.completed IN (${this.completed(profile, false).join(', ')})
                   AND ct.unsuitable = 0 AND ct.todelete = 0 AND ct.refund = 0
                   AND ct.idct <> ${EXCLUDED_ORDER})`,
              { agency },
            ),
      ]);
    return { creditsAvailable, testsOrdered, agencyTalents, agencyQueued };
  }

  /**
   * producer.asp 76 reads the latest sign-in before it records the new one.
   * Here the new one is already recorded when the database is written to.
   */
  async previousSignIn(
    userId: number,
  ): Promise<{ at: string; ip: string } | null> {
    const [row] = await this.database.query<{
      ttslogindatetime: unknown;
      wip: string | null;
    }>(
      `SELECT ttslogindatetime, wip FROM ttslogin
       WHERE type = 'P' AND wid = @user AND status = 1
       ORDER BY idttslogin DESC
       OFFSET ${this.database.writable ? 1 : 0} ROWS FETCH NEXT 1 ROWS ONLY`,
      { user: userId },
    );
    const at = row ? classicWallTime(row.ttslogindatetime) : null;
    return at ? { at, ip: text(row.wip) } : null;
  }

  /** jsonpdash.asp 150-160. */
  async search(
    profile: ProducerProfile,
    query: string,
  ): Promise<TalentMatch[]> {
    const term = readSearch(query);
    if (!term) return [];
    const like = term.kind === 'birth-date' ? '' : startsWith(term.text);
    const matches =
      term.kind === 'number'
        ? `(CONVERT(varchar, d.iddp) LIKE @q ESCAPE '\\' OR d.dobini LIKE @q ESCAPE '\\')`
        : term.kind === 'birth-date'
          ? 'd.datebirth = @q'
          : `(d.firstname LIKE @q ESCAPE '\\' OR d.lastname LIKE @q ESCAPE '\\'
              OR d.stagename1 LIKE @q ESCAPE '\\' OR d.stagename2 LIKE @q ESCAPE '\\'
              OR d.stagename3 LIKE @q ESCAPE '\\' OR d.dobini LIKE @q ESCAPE '\\')`;
    const rows = await this.database.query<MatchRow>(
      `SELECT TOP ${SEARCH_LIMIT} ${MATCH_COLUMNS}
       FROM vdp AS d
       WHERE d.ttsblocked = 0
         AND NOT EXISTS (SELECT 1 FROM ct WHERE ct.iddp = d.iddp AND ct.cttype = 2)
         AND ${matches}
         AND ${visibleSql('tapro')}
       ORDER BY d.iddp`,
      {
        q: term.kind === 'birth-date' ? toClassicDate(term.date) : like,
        user: profile.userId,
        company: profile.companyId,
      },
    );
    return rows.map(toMatch);
  }

  /**
   * pdash.asp 420. The classic query keeps a person only while nobody else
   * has looked at them since; here it is this producer's own latest views.
   */
  async recent(userId: number): Promise<TalentMatch[]> {
    const rows = await this.database.query<MatchRow>(
      `SELECT ${MATCH_COLUMNS}
       FROM vdp AS d
       WHERE d.ttsblocked = 0 AND d.iddp IN (
         SELECT TOP ${RECENT} t1.iddp FROM ttslog t1
         WHERE t1.username = @name AND t1.type = 4
           AND t1.idttslog = (SELECT MAX(t0.idttslog) FROM ttslog t0
             WHERE t0.iddp = t1.iddp AND t0.username = t1.username AND t0.type = 4)
         ORDER BY t1.idttslog DESC)
       ORDER BY d.lastname, d.firstname`,
      { name: logName(userId) },
    );
    return rows.map(toMatch);
  }

  /** pdash.asp 469-491. */
  async talent(
    profile: ProducerProfile,
    talentId: number,
  ): Promise<TalentCard | null> {
    const [row] = await this.database.query<
      MatchRow & {
        nickname: string | null;
        ttscrew: number | boolean | null;
        visible: number;
      }
    >(
      `SELECT ${MATCH_COLUMNS}, d.nickname, d.ttscrew,
              CASE WHEN ${visibleSql('vtapro')} THEN 1 ELSE 0 END AS visible
       FROM vdp AS d
       WHERE d.iddp = @id`,
      { id: talentId, user: profile.userId, company: profile.companyId },
    );
    if (!row) return null;
    return {
      ...toMatch(row),
      crew: on(row.ttscrew),
      nickname: text(row.nickname),
      visible: row.visible === 1,
    };
  }

  async talentResults(
    profile: ProducerProfile,
    talentId: number,
  ): Promise<ResultEntry[]> {
    const rows = await this.database.query<ProducerResultRow>(
      talentResultsSql(this.completed(profile, true)),
      { id: talentId },
    );
    return rows.map(toProducerResult);
  }

  async talentResult(
    profile: ProducerProfile,
    talentId: number,
    orderId: number,
  ): Promise<ResultEntry | null> {
    const [row] = await this.database.query<ProducerResultRow>(
      talentResultsSql(this.completed(profile, true), true),
      { id: talentId, order: orderId },
    );
    return row ? toProducerResult(row) : null;
  }

  /* ---- Audit and protection ---- */

  /** jsonpdash.asp 38. */
  async logSearch(entry: SearchLogEntry): Promise<void> {
    if (!this.database.writable) return;
    await this.database.write((tx) =>
      tx.execute(
        `INSERT INTO ttslogsearch (ttslogsearchdatetime, username, wip, browser,
                                   httpreferer, searchstring)
         VALUES (@at, @name, @ip, @browser, @referer, @query)`,
        {
          at: toClassicDateTime(entry.at, this.timeZone),
          name: logName(entry.userId),
          ip: entry.ip.slice(0, 50),
          browser: entry.userAgent.slice(0, 3000),
          referer: entry.referer.slice(0, 500),
          query: entry.query.slice(0, 100),
        },
      ),
    );
  }

  /** pdash.asp 497. */
  async logView(userId: number, talentId: number, at: Date): Promise<void> {
    if (!this.database.writable) return;
    await this.database.write((tx) =>
      tx.execute(
        `INSERT INTO ttslog (username, ttslogdatetime, iddp, type, uid)
         VALUES (@name, @at, @iddp, 4, '')`,
        {
          name: logName(userId),
          at: toClassicDateTime(at, this.timeZone),
          iddp: talentId,
        },
      ),
    );
  }

  /** jsonpdash.asp 42. */
  async knownAddress(userId: number, ip: string): Promise<boolean> {
    const rows = await this.database.query(
      `SELECT TOP 1 idttslogip FROM ttslogip
       WHERE idttslogiptype = 2 AND iduser = @user AND ip = @ip`,
      { user: userId, ip },
    );
    return rows.length > 0;
  }

  /** jsonpdash.asp 72. */
  async rememberAddress(
    userId: number,
    location: IpLocation,
    at: Date,
  ): Promise<void> {
    if (!this.database.writable) return;
    await this.database.write((tx) =>
      tx.execute(
        `INSERT INTO ttslogip (ttslogipdatetime, idttslogiptype, iduser, ip, country,
                               region, city, zipcode, latitude, longitude, timezone)
         VALUES (@at, 2, @user, @ip, @country, @region, @city, @zip, @latitude,
                 @longitude, '')`,
        {
          at: toClassicDateTime(at, this.timeZone),
          user: userId,
          ip: location.ip.slice(0, 50),
          country: location.country.slice(0, 100),
          region: location.region.slice(0, 100),
          city: location.city.slice(0, 100),
          zip: location.postalCode.slice(0, 20),
          latitude: location.latitude.slice(0, 30),
          longitude: location.longitude.slice(0, 30),
        },
      ),
    );
  }

  /** jsonpdash.asp 79, 127. */
  async disable(userId: number, ip: string, at: Date): Promise<void> {
    await this.database.write((tx) =>
      tx.execute(
        `UPDATE users SET logindisabled = 1, logindisableddatetime = @at,
                          logindisabledip = @ip
         WHERE iduser = @user`,
        {
          at: toClassicDateTime(at, this.timeZone),
          ip: ip.slice(0, 50),
          user: userId,
        },
      ),
    );
  }

  /* ---- Testing credits ---- */

  /** testingcredits.asp 466: every code of the company, unused ones first. */
  async credits(profile: ProducerProfile): Promise<Credit[]> {
    const rows = await this.database.query<CreditRow>(
      `SELECT w.idttspc, w.paneltype, w.completecode, w.email, w.buydatetime,
              w.servicetran, w.status, w.freecode, w.freecodeexpired, w.idct, w.idmr,
              w.iddp, w.firstname, w.lastname, w.datetimeq
       FROM vttspc AS w
       WHERE w.type = 2 AND w.paneltype IN (2, 3, 4, 5, 6, 7)
         AND w.idclientcompany = @company
       ORDER BY w.status, w.idttspc DESC`,
      { company: profile.companyId },
    );
    return rows
      .map(toCredit)
      .filter((credit): credit is Credit => credit !== null);
  }

  /**
   * testingcreditsbuy.asp 335-545: one ttspc row per code, each carrying the
   * whole payment, and one ttspcqb row for the purchase. All in one
   * transaction, so a paid purchase gets all of its codes or none.
   */
  addCredits(purchase: CreditPurchase): Promise<string[]> {
    return this.database.write(async (tx) => {
      const codes: string[] = [];
      const amount = dollars(purchase.amountCents);
      const last4 = /^\d{1,4}$/.test(purchase.cardLast4 ?? '')
        ? Number(purchase.cardLast4)
        : 0;
      // The server's own clock, in the format the classic page writes.
      const now = `CONVERT(varchar(10), GETDATE(), 101) + ' ' + CONVERT(varchar(8), GETDATE(), 108)`;
      for (const { panel, quantity } of purchase.quantities) {
        if (!isCreditPanel(panel)) throw new Error('Unknown credit panel');
        for (let made = 0; made < quantity; made += 1) {
          let groups = codeGroups(newCreditCode());
          let free = false;
          for (let attempt = 0; attempt < 20 && !free; attempt += 1) {
            const taken = await tx.query(
              `SELECT TOP 1 idttspc FROM ttspc
               WHERE code1 = @a AND code2 = @b AND code3 = @c AND code4 = @d`,
              { a: groups[0], b: groups[1], c: groups[2], d: groups[3] },
            );
            free = taken.length === 0 && !codes.includes(groups.join(''));
            if (!free) groups = codeGroups(newCreditCode());
          }
          if (!free) throw new Error('No unused credit code was found');
          await tx.execute(
            `INSERT INTO ttspc (serviceamount, servicetran, buydatetime, iduser, paneltype,
                                type, notes, idct, status, code1, code2, code3, code4,
                                pamount, authdig, authacc, authcc, authfname, authlname)
             VALUES (@amount, @transaction, ${now}, @user, @panel,
                     2, '', 0, 0, @a, @b, @c, @d,
                     100, @last4, 0, @card, @firstName, @lastName)`,
            {
              amount,
              transaction: purchase.transactionId.slice(0, 50),
              user: purchase.userId,
              panel,
              a: groups[0],
              b: groups[1],
              c: groups[2],
              d: groups[3],
              last4,
              card: cardLetter(purchase.cardBrand),
              firstName: purchase.payerFirstName.slice(0, 100),
              lastName: purchase.payerLastName.slice(0, 100),
            },
          );
          codes.push(groups.join(''));
        }
      }
      await tx.execute(
        `INSERT INTO ttspcqb (iduser, ttspcqbdatetime, servicetran, serviceamount)
         VALUES (@user, ${now}, @transaction, @amount)`,
        {
          user: purchase.userId,
          transaction: purchase.transactionId.slice(0, 50),
          amount,
        },
      );
      return codes;
    });
  }

  /** testingpurchases.asp 165. */
  async testsOrdered(userId: number): Promise<OrderedTest[]> {
    const mine = (alias: string) =>
      `${alias}.completed IN (0, 1, 3) AND ${alias}.pa_iduser = @user`;
    const [orders, tests] = await Promise.all([
      this.database.query<{
        idct: number;
        iddp: number;
        firstname: string | null;
        lastname: string | null;
        status: number | null;
        drawdate: unknown;
        datetimeq: unknown;
        company: string | null;
        servicetran: string | null;
        servicefopname: string | null;
        shippingmethodname: string | null;
        fedextn: string | null;
        statustext: string | null;
      }>(
        `SELECT wiw.idct, wiw.iddp, wiw.firstname, wiw.lastname, wiw.status,
                wiw.drawdate, wiw.datetimeq, wiw.company, wiw.servicetran,
                wiw.servicefopname, wiw.shippingmethodname, wiw.fedextn, wiw.statustext
         FROM vct AS wiw
         WHERE ${mine('wiw')}
         ORDER BY CONVERT(datetime, wiw.drawdate, 101) DESC`,
        { user: userId },
      ),
      this.database.query<{ idct: number; name: string | null }>(
        `SELECT t.idct,
                CASE WHEN t.idpanel IS NOT NULL THEN t.panelname ELSE t.testname END AS name
         FROM vcttest t
         WHERE t.idct IN (SELECT c.idct FROM vct c WHERE ${mine('c')})
         ORDER BY t.idct, t.idpanel, t.idtest`,
        { user: userId },
      ),
    ]);
    return orders.map((row) => {
      const status = Number(row.status);
      return {
        orderId: row.idct,
        orderedOn: classicDate(row.datetimeq),
        talentId: row.iddp,
        firstName: text(row.firstname),
        lastName: text(row.lastname),
        // The draw date only means something once the order is confirmed.
        drawDate:
          status === 1 || status === 2 ? classicDate(row.drawdate) : null,
        facility: text(row.company),
        transactionId: text(row.servicetran),
        paymentMethod: text(row.servicefopname),
        shippingMethod: text(row.shippingmethodname),
        trackingNumber: text(row.fedextn),
        tests: tests
          .filter((test) => test.idct === row.idct)
          .map((test) => text(test.name))
          .filter(Boolean),
        status: text(row.statustext),
      };
    });
  }

  /* ---- The agency's talents ---- */

  async agencyTalents(agencyId: number): Promise<AgencyTalent[]> {
    const rows = await this.database.query<AgencyRow>(AGENCY_TALENTS_SQL, {
      agency: agencyId,
    });
    return rows
      .map(toAgencyTalent)
      .sort((a, b) => clearedScore(b) - clearedScore(a) || byName(a, b));
  }

  /** agentqlist.asp 163-166. */
  async agencyQueue(agencyId: number): Promise<QueuedOrder[]> {
    const rows = await this.database.query<{
      idct: number;
      iddp: number;
      firstname: string | null;
      lastname: string | null;
      stagename1: string | null;
      stagename2: string | null;
      stagename3: string | null;
      fedextn: string | null;
      company: string | null;
      datetimeq: unknown;
      onRun: number;
      collected: number;
      scannedAt: unknown;
    }>(
      `SELECT wiw.idct, wiw.iddp, wiw.firstname, wiw.lastname, wiw.stagename1,
              wiw.stagename2, wiw.stagename3, wiw.fedextn, wiw.company, wiw.datetimeq,
              CASE WHEN wiw.datetimex IS NULL THEN 0 ELSE 1 END AS onRun,
              CASE WHEN ${collectedSql} THEN 1 ELSE 0 END AS collected,
              wiw.dovdatetime AS scannedAt
       FROM vct AS wiw
       WHERE DATEDIFF(month, CONVERT(datetime, wiw.datetimeq, 101), GETDATE()) <= 6
         AND wiw.completed = 0 AND wiw.unsuitable = 0 AND wiw.todelete = 0
         AND wiw.refund = 0 AND wiw.idct <> ${EXCLUDED_ORDER}
         AND wiw.iddp IN (SELECT iddp FROM dp WHERE ttsagent = @agency)
       ORDER BY wiw.lastname, wiw.firstname`,
      { agency: agencyId },
    );
    return rows.map((row) => {
      const state = queueState(row);
      const scannedAt =
        state === 'scanned' ? classicWallTime(row.scannedAt) : null;
      const tracking = text(row.fedextn);
      return {
        orderId: row.idct,
        talentId: row.iddp,
        firstName: text(row.firstname),
        lastName: text(row.lastname),
        stageNames: names(row.stagename1, row.stagename2, row.stagename3),
        createdAt: classicWallTime(row.datetimeq),
        facility: text(row.company),
        state,
        ...(scannedAt ? { scannedAt } : {}),
        ...(tracking ? { trackingNumber: tracking } : {}),
      };
    });
  }

  /** agentlist_remove.asp 41. */
  async removeFromAgency(agencyId: number, talentId: number): Promise<boolean> {
    const changed = await this.database.write((tx) =>
      tx.execute(
        'UPDATE dp SET ttsagent = 0 WHERE ttsagent = @agency AND iddp = @id',
        { agency: agencyId, id: talentId },
      ),
    );
    return changed > 0;
  }

  /* ---- Talent Status Report schedule (pdays.asp) ---- */

  async reportDays(agencyId: number): Promise<ReportDay[]> {
    const rows = await this.database.query<{ wday: number }>(
      'SELECT wday FROM ctacceptdays WHERE idctaccept = @agency',
      { agency: agencyId },
    );
    return [...new Set(rows.map((row) => Number(row.wday)))]
      .filter((day): day is ReportDay => day >= 1 && day <= 7)
      .sort();
  }

  /** pdays.asp 21-26. */
  async setReportDays(agencyId: number, days: ReportDay[]): Promise<void> {
    await this.database.write(async (tx) => {
      await tx.execute('DELETE FROM ctacceptdays WHERE idctaccept = @agency', {
        agency: agencyId,
      });
      for (const day of [...new Set(days)].sort()) {
        await tx.execute(
          'INSERT INTO ctacceptdays (idctaccept, wday) VALUES (@agency, @day)',
          { agency: agencyId, day },
        );
      }
    });
  }
}
