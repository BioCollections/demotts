import type { Database } from '../db/database';
import { SampleState } from '../common/sample-state';
import type { DashboardSeed } from '../dashboard/memory-dashboard';

/*
 * Activating an account: classic accact.asp on both sites. Sign-up gives the
 * account a code (dp.acccode) and emails it; the person types it in and the
 * account is activated (dp.accactivated = 1). Classic sends a person who has
 * not activated to that page at every sign-in; here they reach the dashboard,
 * and only ordering a test waits for it.
 */

export interface ActivationRecord {
  accountId: number;
  /** Classic dp.accactivated 1 or 2. */
  activated: boolean;
  firstName: string;
  lastName: string;
  email: string;
  /** The mobile number on file (classic dp.cellularphone), as it was typed. */
  phone: string;
  /** The code given at sign-up (classic dp.acccode). Null: none yet. */
  code: string | null;
  /** Codes emailed since sign-up (classic dp.accresend). */
  emailsSent: number;
}

export abstract class ActivationSource {
  /** False when no data source is configured: the page answers 503. */
  abstract readonly available: boolean;
  /** False when the activation cannot be recorded (DB_WRITES off). */
  abstract readonly writable: boolean;

  abstract get(accountId: number): Promise<ActivationRecord | null>;

  /**
   * Gives the account `code` when it has none (classic talent.asp does this
   * at sign-in) and returns the code on file, which stays the same.
   */
  abstract issueCode(accountId: number, code: string): Promise<string>;

  /** Counts one more emailed code (classic accresend + 1). */
  abstract countEmail(accountId: number): Promise<void>;

  /** Classic accact.asp: accactivated = 1, accresend = 0. */
  abstract activate(accountId: number): Promise<void>;
}

/** Stands in when no source is configured. */
export class NoActivationSource extends ActivationSource {
  readonly available = false;
  readonly writable = false;
  get(): Promise<ActivationRecord | null> {
    return Promise.resolve(null);
  }
  issueCode(): Promise<string> {
    return Promise.reject(new Error('No activation source is configured'));
  }
  countEmail(): Promise<void> {
    return Promise.reject(new Error('No activation source is configured'));
  }
  activate(): Promise<void> {
    return Promise.reject(new Error('No activation source is configured'));
  }
}

interface ActivationRow {
  iddp: number;
  accactivated: number | null;
  firstname: string | null;
  lastname: string | null;
  email: string | null;
  cellularphone: string | null;
  acccode: string | null;
  accresend: number | null;
}

const text = (value: string | null) => (value ?? '').trim();

/**
 * The DPMSS database: the columns of dp that classic accact.asp reads and
 * writes (grants: "Account activation" in db/public-sites-login.sql).
 */
export class DbActivation extends ActivationSource {
  readonly available = true;

  constructor(private readonly database: Database) {
    super();
  }

  get writable(): boolean {
    return this.database.writable;
  }

  async get(accountId: number): Promise<ActivationRecord | null> {
    const [row] = await this.database.query<ActivationRow>(
      `SELECT iddp, accactivated, firstname, lastname, email, cellularphone,
              acccode, accresend
       FROM dp WHERE iddp = @id AND ttsblocked = 0`,
      { id: accountId },
    );
    if (!row) return null;
    return {
      accountId: row.iddp,
      activated: row.accactivated === 1 || row.accactivated === 2,
      firstName: text(row.firstname),
      lastName: text(row.lastname),
      email: text(row.email),
      phone: text(row.cellularphone),
      code: text(row.acccode) || null,
      emailsSent: Number(row.accresend) || 0,
    };
  }

  issueCode(accountId: number, code: string): Promise<string> {
    return this.database.write(async (tx) => {
      await tx.execute(
        `UPDATE dp SET acccode = @code
         WHERE iddp = @id AND (acccode IS NULL OR LTRIM(RTRIM(acccode)) = '')`,
        { id: accountId, code },
      );
      const [row] = await tx.query<{ acccode: string | null }>(
        'SELECT acccode FROM dp WHERE iddp = @id',
        { id: accountId },
      );
      return text(row?.acccode ?? null) || code;
    });
  }

  async countEmail(accountId: number): Promise<void> {
    await this.database.write((tx) =>
      tx.execute(
        'UPDATE dp SET accresend = ISNULL(accresend, 0) + 1 WHERE iddp = @id',
        { id: accountId },
      ),
    );
  }

  async activate(accountId: number): Promise<void> {
    await this.database.write((tx) =>
      tx.execute(
        `UPDATE dp SET accactivated = 1, accresend = 0
         WHERE iddp = @id AND ISNULL(accactivated, 0) NOT IN (1, 2)`,
        { id: accountId },
      ),
    );
  }
}

/**
 * Sample data (ORDER_DATA_DRIVER=memory): the sample people of the dashboard
 * seed. Codes and activations last until the backend restarts; an activation
 * is noted in SampleState so the sample dashboard and ordering see it.
 */
export class MemoryActivation extends ActivationSource {
  readonly available = true;
  readonly writable = true;
  private readonly codes = new Map<number, string>();
  private readonly emails = new Map<number, number>();

  constructor(
    private readonly seed: DashboardSeed,
    private readonly state: SampleState = new SampleState(),
  ) {
    super();
  }

  get(accountId: number): Promise<ActivationRecord | null> {
    // Demo build: someone who signed up since the start is already activated.
    const person =
      this.seed.people.find((each) => each.accountId === accountId) ??
      this.state.signup(accountId);
    if (!person) return Promise.resolve(null);
    return Promise.resolve({
      accountId,
      activated:
        ('activated' in person ? (person.activated ?? true) : true) ||
        this.state.get(accountId).activated === true,
      firstName: person.firstName,
      lastName: person.lastName,
      email: person.email,
      phone: person.phone,
      code: this.codes.get(accountId) ?? null,
      emailsSent: this.emails.get(accountId) ?? 0,
    });
  }

  issueCode(accountId: number, code: string): Promise<string> {
    if (!this.codes.has(accountId)) this.codes.set(accountId, code);
    return Promise.resolve(this.codes.get(accountId) as string);
  }

  countEmail(accountId: number): Promise<void> {
    this.emails.set(accountId, (this.emails.get(accountId) ?? 0) + 1);
    return Promise.resolve();
  }

  activate(accountId: number): Promise<void> {
    this.emails.set(accountId, 0);
    this.state.note(accountId, { activated: true });
    return Promise.resolve();
  }
}
