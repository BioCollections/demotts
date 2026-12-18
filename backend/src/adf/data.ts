import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Database } from '../db/database';
import type { SessionUser } from '../auth/session.types';
import { fromClassicDateTime } from '../db/classic-dates';

export interface Profile {
  /** Classic "Contact ID #" (ctfac.idfacility) quoted in staff emails. */
  contactId: number | null;
  company: string;
  contact: string;
  street: string;
  street2: string;
  city: string;
  /** facilitystate: the US state code. */
  state: string;
  /** statecondensed: the province code used outside the US. */
  region: string;
  zip: string;
  country: string;
  phone: string;
  fax: string;
  email: string;
  email2: string;
  email3: string;
  draw: number;
  throat: boolean;
  throatFee: number;
  rectal: boolean;
  rectalFee: number;
  handle: string;
  first: boolean;
  reminder: boolean;
  requested: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
}
export interface Hours {
  day: string;
  start: string;
  end: string;
  closed: boolean;
}
/** Classic fkits.asp expirationstatus, as a code. */
export type KitStatus = 'ok' | 'expired' | 'used' | 'used-expired';
export interface Appointment {
  id: number;
  talent: number;
  name: string;
  date: string | null;
  saturday: boolean;
}
export interface Kit {
  id: number;
  lot: string;
  expires: string | null;
  used: boolean;
  orderId: number | null;
  drawn: string | null;
  status: KitStatus;
}
export interface DocumentRecord {
  attachmentfolder: string | null;
  fid: string | null;
  talent: number;
  name: string;
}

/** fdash.asp: open, unrefunded appointments booked in the last 90 days. */
export const pending = `idctfac=@id AND status=0 AND refund=0
 AND TRY_CONVERT(datetime,datetimeq,101)>=DATEADD(day,-90,CONVERT(date,GETDATE()))`;

const pad = (n: number) => String(n).padStart(2, '0');
/** A varchar or datetime column as the classic pages print it. */
function classicText(value: unknown): string | null {
  if (value instanceof Date)
    return (
      `${pad(value.getUTCMonth() + 1)}/${pad(value.getUTCDate())}/${value.getUTCFullYear()} ` +
      `${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:${pad(value.getUTCSeconds())}`
    );
  const text = typeof value === 'string' ? value.trim() : '';
  return text || null;
}
/** "8:00" -> "08:00"; anything unreadable -> "". */
function hhmm(value: unknown): string {
  // A time(0) column arrives as a Date on 1970-01-01 UTC.
  const raw =
    value instanceof Date
      ? `${value.getUTCHours()}:${pad(value.getUTCMinutes())}`
      : typeof value === 'string'
        ? value
        : '';
  const m = /^\s*(\d{1,2}):(\d{2})/.exec(raw);
  if (!m || +m[1] > 23 || +m[2] > 59) return '';
  return pad(+m[1]) + ':' + m[2];
}
/** finfo.asp's N/A button stores 00:00 to 00:00 for a closed day. */
export function toHours(day: string, start: unknown, end: unknown): Hours {
  const s = hhmm(start),
    e = hhmm(end);
  const closed = !s || !e || (s === '00:00' && e === '00:00');
  return { day, start: closed ? '' : s, end: closed ? '' : e, closed };
}

@Injectable()
export class FacilityData {
  readonly sample: boolean;
  readonly zone: string;
  private readonly demo = new Map<number, Profile>();
  /** First sign-ins acknowledged while the database is read-only. */
  private readonly welcomed = new Set<number>();
  constructor(
    readonly db: Database,
    private config: ConfigService,
  ) {
    this.zone = config.get<string>('BUSINESS_TIME_ZONE') || 'America/New_York';
    this.sample =
      process.env.NODE_ENV !== 'production' &&
      (config.get<string>('ACCOUNTS_DRIVER') || 'memory') === 'memory';
  }
  async profile(user: SessionUser): Promise<Profile> {
    const id = user.accountId;
    if (this.sample) {
      const row = this.demo.get(id) ?? {
        contactId: 1000 + id,
        company: user.company || 'Sample draw site',
        contact: user.firstName + ' ' + user.lastName,
        street: '100 Example St',
        street2: '',
        city: 'Miami',
        state: 'FL',
        region: 'FL',
        zip: '33101',
        country: 'US',
        phone: '305-555-0100',
        fax: '',
        email: user.email,
        email2: '',
        email3: '',
        draw: 25,
        throat: true,
        throatFee: 10,
        rectal: false,
        rectalFee: 0,
        handle: '',
        first: false,
        reminder: false,
        requested: null,
        updatedBy: 'TTS',
        updatedAt: '01/02/2025 09:30:00',
      };
      this.demo.set(id, row);
      return row;
    }
    if (
      this.config.get<string>('ACCOUNTS_DRIVER') !== 'database' ||
      !this.db.available
    )
      throw new ServiceUnavailableException();
    const [row] = await this.db.query<Profile>(
      `SELECT idfacility AS contactId,company,contactname AS contact,facilitystreet1 AS street,facilitystreet2 AS street2,
   facilitycity AS city,facilitystate AS state,statecondensed AS region,facilityzipcode AS zip,facilitycountrycondensed AS country,
   telephone AS phone,fax,contactemail AS email,email2,email3,fee AS draw,CAST(swabs AS bit) AS throat,swabsfee AS throatFee,
   CAST(swabsrectal AS bit) AS rectal,swabsfeerectal AS rectalFee,ttstwitter AS handle,CAST(firsttime AS bit) AS [first],
   CAST(CASE WHEN DATEDIFF(day,TRY_CONVERT(datetime,expirationdate,101),GETDATE())>60 THEN 1 ELSE 0 END AS bit) AS reminder,
   requestdatetime AS requested,updateusername AS updatedBy,updatedatetime AS updatedAt
   FROM vctfac WHERE idctfac=@id AND tts=1 AND contactemail=@email`,
      { id, email: user.email },
    );
    if (!row) throw new ForbiddenException();
    row.updatedAt = classicText(row.updatedAt);
    row.requested = classicText(row.requested);
    for (const k of [
      'company',
      'contact',
      'street',
      'street2',
      'city',
      'state',
      'region',
      'zip',
      'country',
      'phone',
      'fax',
      'email',
      'email2',
      'email3',
      'handle',
    ] as const)
      row[k] = (row[k] ?? '').trim();
    if (this.welcomed.has(id)) row.first = false;
    return row;
  }
  /** facility.asp clears firsttime once the user has seen the password page. */
  async welcome(id: number, profile: Profile) {
    profile.first = false;
    if (this.sample || !this.db.writable) {
      this.welcomed.add(id);
      return;
    }
    await this.db.write((tx) =>
      tx.execute('UPDATE ctfac SET firsttime=0 WHERE idctfac=@id AND tts=1', {
        id,
      }),
    );
  }
  async hours(id: number): Promise<Hours[]> {
    if (this.sample)
      return [
        'Monday',
        'Tuesday',
        'Wednesday',
        'Thursday',
        'Friday',
        'Saturday',
      ].map((day) =>
        day === 'Saturday'
          ? toHours(day, '00:00', '00:00')
          : toHours(day, '8:00', '16:00'),
      );
    const rows = await this.db.query<{
      day: string;
      start: unknown;
      end: unknown;
    }>(
      `SELECT weekdays AS day,talentstarttime AS start,talentendtime AS [end] FROM vctfachours WHERE idctfac=@id AND idweekdays<7 ORDER BY idweekdays`,
      { id },
    );
    return rows.map((r) => toHours(r.day, r.start, r.end));
  }
  async appointments(id: number, page: number): Promise<Appointment[]> {
    if (this.sample)
      return [
        {
          id: 101,
          talent: 312,
          name: 'Jamie Example',
          date: this.today(),
          saturday: true,
        },
        {
          id: 102,
          talent: 318,
          name: 'Alex Sample',
          date: this.today(),
          saturday: false,
        },
      ];
    return this.db.query<Appointment>(
      `SELECT idct AS id,iddp AS talent,LTRIM(CONCAT(dptitletext,' ',firstname,' ',lastname)) AS name,
    CONVERT(char(10),TRY_CONVERT(datetime,datetimeq,101),23) AS date,CAST(CASE WHEN shippingmethod=2 THEN 1 ELSE 0 END AS bit) AS saturday
    FROM vct WHERE ${pending} ORDER BY idct DESC OFFSET @skip ROWS FETCH NEXT 51 ROWS ONLY`,
      { id, skip: page * 50 },
    );
  }
  async summary(id: number) {
    if (this.sample)
      return { count: 2, saturday: true, kits: 3, previous: null };
    // One round trip for the counts and the previous successful sign-in.
    const [row] = await this.db.query<{
      count: number;
      saturday: boolean;
      kits: number;
      at: string | null;
      ip: string | null;
    }>(
      `SELECT COUNT(*) AS [count],
   CAST(ISNULL(MAX(CASE WHEN shippingmethod=2 THEN 1 ELSE 0 END),0) AS bit) AS saturday,
   (SELECT COUNT(*) FROM vctkit WHERE idctfac=@id AND idct IS NULL AND void=0) AS kits,
   (SELECT ttslogindatetime FROM ttslogin WHERE type='F' AND wid=@id AND status=1 ORDER BY idttslogin DESC OFFSET 1 ROWS FETCH NEXT 1 ROWS ONLY) AS [at],
   (SELECT wip FROM ttslogin WHERE type='F' AND wid=@id AND status=1 ORDER BY idttslogin DESC OFFSET 1 ROWS FETCH NEXT 1 ROWS ONLY) AS ip
   FROM vct WHERE ${pending}`,
      { id },
    );
    return {
      count: row.count,
      saturday: row.saturday,
      kits: row.kits,
      previous: row.at
        ? { at: fromClassicDateTime(row.at, this.zone), ip: row.ip ?? '' }
        : null,
    };
  }
  /** YYYY-MM-DD in the business time zone. */
  today() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: this.zone }).format(
      new Date(),
    );
  }
  /** fshipment.asp: upper(format(getdate(),'dd/MMM/yyyy')), e.g. 17/DEC/2026. */
  shipDate() {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: this.zone,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
        .formatToParts(new Date())
        .map((x) => [x.type, x.value]),
    );
    return `${p.day}/${p.month}/${p.year}`.toUpperCase();
  }
  /** Saturday in the business time zone (fdash.asp weekday(date())=7). */
  isSaturday() {
    return (
      new Intl.DateTimeFormat('en-US', {
        timeZone: this.zone,
        weekday: 'short',
      }).format(new Date()) === 'Sat'
    );
  }
  /** convert(datetime,getdate(),101)+' '+convert(...,108): MM/DD/YYYY HH:MM:SS. */
  stamp() {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: this.zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(new Date())
        .map((x) => [x.type, x.value]),
    );
    return `${p.month}/${p.day}/${p.year} ${p.hour}:${p.minute}:${p.second}`;
  }
  async kits(id: number, page: number): Promise<Kit[]> {
    if (this.sample)
      return Array.from({ length: 5 }, (_, i) => ({
        id: 300 + i,
        lot: '000022',
        expires: i === 2 ? '2020-01-01' : '2030-01-01',
        used: i >= 3,
        orderId: i >= 3 ? 99 : null,
        drawn: i === 3 ? '2025-01-01' : i === 4 ? '2031-01-01' : null,
        status: (['ok', 'ok', 'expired', 'used', 'used-expired'] as const)[i],
      }));
    // fkits.asp: a used kit only has a draw date and a used status once it was
    // scanned (datetimex); otherwise the kit's expired flag decides.
    return this.db.query<Kit>(
      `SELECT k.idctkit AS id,COALESCE(FORMAT(TRY_CONVERT(bigint,k.lotnumber),'000000'),CAST(k.lotnumber AS varchar(50))) AS lot,
   COALESCE(CONVERT(char(10),TRY_CONVERT(date,k.expdate,101),23),k.expdate) AS expires,
   CAST(CASE WHEN k.idct IS NULL THEN 0 ELSE 1 END AS bit) AS used,k.idct AS orderId,
   CASE WHEN k.idct IS NOT NULL AND k.datetimex IS NOT NULL
     THEN COALESCE(CONVERT(char(10),TRY_CONVERT(date,c.drawdate,101),23),c.drawdate) END AS drawn,
   CASE WHEN k.idct IS NOT NULL AND k.datetimex IS NOT NULL
     THEN CASE WHEN TRY_CONVERT(datetime,c.drawdate,101)<TRY_CONVERT(datetime,k.expdate,101) THEN 'used' ELSE 'used-expired' END
     WHEN k.expired=1 THEN 'expired' ELSE 'ok' END AS status
   FROM vctkit k LEFT JOIN vct c ON c.idct=k.idct WHERE k.idctfac=@id AND k.void=0
   ORDER BY CASE WHEN k.idct IS NULL THEN 0 ELSE 1 END,k.idctkit OFFSET @skip ROWS FETCH NEXT 51 ROWS ONLY`,
      { id, skip: page * 50 },
    );
  }
  async ownsKits(id: number, ids: number[]) {
    if (this.sample) return ids.every((k) => k >= 300 && k <= 302);
    const params = Object.fromEntries(ids.map((v, i) => ['kit' + i, v]));
    const placeholders = ids.map((_, i) => '@kit' + i).join(',');
    const [row] = await this.db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM vctkit WHERE idctfac=@id AND void=0 AND idct IS NULL AND idctkit IN (${placeholders})`,
      { id, ...params },
    );
    return row.n === ids.length;
  }
  /**
   * FedEx shipping credentials and the bill-to account, read where classic
   * fdash.asp reads them: branch 3 (fedexshippingkey, fedexshippingsecret,
   * wsfedex_account). Read on every label so a key rotated in DPMSS applies at once.
   */
  async fedexCredentials(): Promise<{
    key: string;
    secret: string;
    account: string;
  } | null> {
    if (!this.db.available) return null;
    const [row] = await this.db.query<{
      key: string | null;
      secret: string | null;
      account: string | null;
    }>(
      `SELECT LTRIM(RTRIM(CAST(fedexshippingkey AS varchar(200)))) AS [key],
   LTRIM(RTRIM(CAST(fedexshippingsecret AS varchar(200)))) AS secret,
   LTRIM(RTRIM(CAST(wsfedex_account AS varchar(50)))) AS account
   FROM branch WHERE idbranch=3`,
    );
    return row?.key && row.secret && row.account
      ? { key: row.key, secret: row.secret, account: row.account }
      : null;
  }
  async documentRecord(
    id: number,
    order: number,
  ): Promise<DocumentRecord | null> {
    if (this.sample)
      return order === 101
        ? { attachmentfolder: null, fid: 'SAMPLE', talent: 312, name: 'Sample' }
        : order === 102
          ? { attachmentfolder: null, fid: null, talent: 318, name: 'Sample' }
          : null;
    const [row] = await this.db.query<DocumentRecord>(
      `SELECT attachmentfolder,fid,iddp AS talent,LTRIM(CONCAT(firstname,' ',lastname)) AS name
   FROM vct WHERE ${pending} AND idct=@order`,
      { id, order },
    );
    return row ?? null;
  }
}
