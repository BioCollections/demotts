import { ServiceUnavailableException } from '@nestjs/common';
import type { Database } from '../db/database';
import type { AccountKind, SiteId } from '../site/sites';
import { AccountDirectory, type Account } from './account-directory';

interface DonorRow {
  iddp: number;
  email: string | null;
  password: string | null;
  firstname: string | null;
  lastname: string | null;
  accactivated: number | null;
  orders: number;
  ordersHere: number;
}

/** Classic ct.cttype of an order placed on each site. */
export const SITE_ORDER_TYPE: Record<SiteId, number> = { tts: 0, ikms: 2 };

/**
 * Where each kind's password lives: the base tables behind the sign-in views
 * (vproducer reads users, vctfac reads ctfac). Fixed strings, never input.
 */
const PASSWORD_COLUMNS: Record<
  AccountKind,
  { table: string; column: string; key: string; scope: string }
> = {
  talent: {
    table: 'dp',
    column: 'password',
    key: 'iddp',
    scope: 'AND ttscrew = 0',
  },
  crew: {
    table: 'dp',
    column: 'password',
    key: 'iddp',
    scope: 'AND ttscrew = 1',
  },
  // users also holds staff and other logins: only producer rows are touched.
  producer: {
    table: 'users',
    column: 'password',
    key: 'iduser',
    scope: 'AND idusergroup = 7',
  },
  facility: {
    table: 'ctfac',
    column: 'contactpassword',
    key: 'idctfac',
    scope: 'AND tts = 1',
  },
};

const text = (value: string | null | undefined) => (value ?? '').trim();
/** Anything but a plain 0 (an empty column too), as classic producer.asp reads these flags. */
const switchedOff = (flag: number | boolean | null | undefined) =>
  flag === null || flag === undefined || Number(flag) !== 0;
/** An empty password column means the account cannot sign in. */
const stored = (value: string | null | undefined) =>
  value && value.length > 0 ? value : null;

/**
 * Accounts as the classic sites keep them (talent.asp, crew.asp, producer.asp,
 * facility.asp, IKMS customer.asp). Facility bcrypt migration is opt-in.
 */
export class DbAccountDirectory extends AccountDirectory {
  readonly available = true;
  readonly passwordChanges = false;

  constructor(
    private readonly db: Database,
    private readonly migrateFacilities = false,
    /** PASSWORD_REHASH=on: hash plaintext passwords as people sign in. */
    private readonly rehash = false,
  ) {
    super();
  }

  /**
   * Compare-and-swap: the hash is written only while the column still holds
   * the exact plaintext just verified (binary collation, and equal length,
   * because "=" ignores trailing spaces), and only where the column can hold
   * a 60-character hash. Anything else leaves the row as it was.
   */
  async upgradePassword(
    kind: AccountKind,
    id: number,
    legacy: string,
    hash: string,
  ): Promise<boolean> {
    if (!this.rehash || !this.db.writable) return false;
    const { table, column, key, scope } = PASSWORD_COLUMNS[kind];
    const changed = await this.db.write((tx) =>
      tx.execute(
        `UPDATE ${table} SET ${column} = @hash
         WHERE ${key} = @id ${scope}
           AND ${column} COLLATE Latin1_General_BIN2 = @legacy
           AND DATALENGTH(${column}) = DATALENGTH(@legacy)
           AND COL_LENGTH('${table}', '${column}') >= 60`,
        { id, legacy, hash },
      ),
    );
    return changed === 1;
  }

  async findByEmail(
    kind: AccountKind,
    email: string,
    site: SiteId,
  ): Promise<Account | null> {
    const address = email.trim();
    // The columns are 50 to 100 characters wide; nothing longer can match.
    if (!address || address.length > 100) return null;
    if (kind === 'talent' || kind === 'crew')
      return this.donor(kind, address, site);
    if (kind === 'producer') return this.producer(address);
    return this.facility(address);
  }

  /**
   * Who can set a new (bcrypt) password through a reset link: facilities after
   * ADF_PASSWORD_CUTOVER, producers once PASSWORD_REHASH is on (classic
   * forgot.asp / pr.asp gave producers a reset link; without this the new site
   * would leave them none once the classic pages are gone).
   */
  canChangePassword(kind: AccountKind) {
    if (!this.db.writable) return false;
    if (kind === 'facility') return this.migrateFacilities;
    return kind === 'producer' && this.rehash;
  }

  canSetClassicPassword(kind: AccountKind) {
    return kind === 'facility' && !this.migrateFacilities && this.db.writable;
  }

  /** fpassword.asp: same columns, same plaintext storage, parameterised. */
  async setClassicPassword(
    kind: AccountKind,
    id: number,
    password: string,
  ): Promise<void> {
    if (!this.canSetClassicPassword(kind))
      throw new ServiceUnavailableException('Password update unavailable.');
    await this.db.write(async (tx) => {
      const changed = await tx.execute(
        `UPDATE ctfac SET contactpassword=@password, firsttime=0,
         expirationdate=CONVERT(varchar(10),GETDATE(),101)
         WHERE idctfac=@id AND tts=1
           AND DATALENGTH(CAST(@password AS varchar(200))) <= COL_LENGTH('ctfac','contactpassword')`,
        { id, password },
      );
      if (changed !== 1)
        throw new ServiceUnavailableException('Password update unavailable.');
    });
  }

  async setPassword(
    kind: AccountKind,
    id: number,
    hash: string,
  ): Promise<void> {
    if (kind === 'producer' && this.canChangePassword(kind)) {
      await this.db.write(async (tx) => {
        const changed = await tx.execute(
          `UPDATE users SET password=@hash
           WHERE iduser=@id AND idusergroup=7 AND COL_LENGTH('users','password') >= 60`,
          { id, hash },
        );
        if (changed !== 1)
          throw new ServiceUnavailableException('Password update unavailable.');
      });
      return;
    }
    if (kind === 'facility' && this.canChangePassword(kind)) {
      await this.db.write(async (tx) => {
        const changed = await tx.execute(
          `UPDATE ctfac SET contactpassword=@hash, firsttime=0,
           expirationdate=CONVERT(varchar(10),GETDATE(),101)
           WHERE idctfac=@id AND tts=1 AND COL_LENGTH('ctfac','contactpassword') >= 60`,
          { id, hash },
        );
        if (changed !== 1)
          throw new ServiceUnavailableException('Password update unavailable.');
      });
      return;
    }
    return Promise.reject(
      new ServiceUnavailableException({
        code: 'PASSWORD_RESET_UNAVAILABLE',
        message: 'Passwords cannot be changed here yet.',
      }),
    );
  }

  /**
   * One donor record serves both sites. Like the classic pages, a site lets a
   * person in when they have never ordered, or have ordered on that site
   * (TTS orders are cttype 0, IKMS orders cttype 2).
   */
  private async donor(
    kind: 'talent' | 'crew',
    email: string,
    site: SiteId,
  ): Promise<Account | null> {
    const [row] = await this.db.query<DonorRow>(
      `SELECT TOP 1 d.iddp, d.email, d.password, d.firstname, d.lastname, d.accactivated,
              (SELECT COUNT(*) FROM (SELECT TOP 1 c.idct FROM ct c WHERE c.iddp = d.iddp) x) AS orders,
              (SELECT COUNT(*) FROM (SELECT TOP 1 c.idct FROM ct c
                                     WHERE c.iddp = d.iddp AND c.cttype = @orderType) x) AS ordersHere
       FROM dp d
       WHERE d.ttscrew = @crew AND d.ttsblocked = 0 AND d.email = @email
       ORDER BY d.iddp`,
      {
        crew: kind === 'crew' ? 1 : 0,
        email,
        // Crew sign in on TTS only, where the classic page checks cttype 0.
        orderType: SITE_ORDER_TYPE[site],
      },
    );
    if (!row || (row.orders > 0 && row.ordersHere === 0)) return null;
    return {
      kind,
      id: row.iddp,
      email: text(row.email).toLowerCase(),
      firstName: text(row.firstname),
      lastName: text(row.lastname),
      password: stored(row.password),
      // The classic pages treat 1 and 2 as activated.
      activated: row.accactivated === 1 || row.accactivated === 2,
    };
  }

  private async producer(email: string): Promise<Account | null> {
    const [row] = await this.db.query<{
      iduser: number;
      email1: string | null;
      password: string | null;
      firstname: string | null;
      lastname: string | null;
      company: string | null;
      accactivated: number | null;
      logindisabled: number | boolean | null;
      deactivated: number | boolean | null;
    }>(
      // A login that works comes first when an address has more than one row.
      `SELECT TOP 1 iduser, email1, password, firstname, lastname, company, accactivated,
              logindisabled, deactivated
       FROM vproducer
       WHERE email1 = @email AND idusergroup = 7
       ORDER BY CASE WHEN logindisabled = 0 AND deactivated = 0 THEN 0 ELSE 1 END, iduser`,
      { email },
    );
    if (!row) return null;
    return {
      kind: 'producer',
      id: row.iduser,
      email: text(row.email1).toLowerCase(),
      firstName: text(row.firstname),
      lastName: text(row.lastname),
      company: text(row.company) || undefined,
      password: stored(row.password),
      activated: row.accactivated === 1 || row.accactivated === 2,
      disabled: switchedOff(row.logindisabled) || switchedOff(row.deactivated),
    };
  }

  /** Facilities have no activation step and no blocked flag; tts = 1 is the gate. */
  private async facility(email: string): Promise<Account | null> {
    const [row] = await this.db.query<{
      idctfac: number;
      contactemail: string | null;
      contactpassword: string | null;
      contactname: string | null;
      company: string | null;
    }>(
      `SELECT TOP 1 idctfac, contactemail, contactpassword, contactname, company
       FROM vctfac
       WHERE tts = 1 AND contactemail = @email
       ORDER BY idctfac`,
      { email },
    );
    if (!row) return null;
    return {
      kind: 'facility',
      id: row.idctfac,
      email: text(row.contactemail).toLowerCase(),
      firstName: text(row.contactname),
      lastName: '',
      company: text(row.company) || undefined,
      password: stored(row.contactpassword),
      activated: true,
    };
  }
}
