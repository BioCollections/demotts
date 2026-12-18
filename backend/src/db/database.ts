/**
 * The DPMSS database, as the rest of the backend sees it. Drivers
 * (accounts, facilities, coupons, orders) depend on this class only.
 *
 * Rules for whoever writes SQL here:
 *   - Values always travel as parameters (@name). Never build SQL from input:
 *     that is how the classic sites were broken into.
 *   - Reads go through query(). Anything that changes a row goes through
 *     write(), which is refused unless DB_WRITES=on.
 *   - Plain strings are sent as varchar, like the classic columns, so
 *     indexes on them are used. Wrap a value in unicode() for nvarchar columns.
 */
export type SqlValue = string | number | boolean | Date | null | UnicodeText;

export class UnicodeText {
  constructor(readonly value: string | null) {}
}
/** Marks a string for an nvarchar column (the V2 tables). */
export const unicode = (value: string | null) => new UnicodeText(value);

export type SqlParams = Record<string, SqlValue>;
export type Row = Record<string, unknown>;

export interface Queryable {
  query<T extends object = Row>(sql: string, params?: SqlParams): Promise<T[]>;
  /** Runs a statement and returns how many rows it changed. */
  execute(sql: string, params?: SqlParams): Promise<number>;
}

export abstract class Database {
  /** False when no database is configured: callers answer 503. */
  abstract readonly available: boolean;
  /** False until DB_WRITES=on. Reads work either way. */
  abstract readonly writable: boolean;
  /** Which database this is, for logs and the health page. Never credentials. */
  abstract readonly name: string;

  abstract query<T extends object = Row>(
    sql: string,
    params?: SqlParams,
  ): Promise<T[]>;

  /**
   * Runs `work` in one transaction (READ COMMITTED): everything it does is
   * kept, or none of it. Throws DatabaseReadOnlyError when writes are off.
   */
  abstract write<T>(work: (tx: Queryable) => Promise<T>): Promise<T>;

  /** One round trip, for the health check. */
  abstract ping(): Promise<void>;
}

export class DatabaseUnavailableError extends Error {
  constructor(message = 'No database is configured') {
    super(message);
  }
}

export class DatabaseReadOnlyError extends Error {
  constructor() {
    super('The database is connected read-only (DB_WRITES is not on)');
  }
}

/** Stands in when DB_HOST is not set. */
export class NoDatabase extends Database {
  readonly available = false;
  readonly writable = false;
  readonly name = 'none';
  query<T extends object = Row>(): Promise<T[]> {
    return Promise.reject(new DatabaseUnavailableError());
  }
  write<T>(): Promise<T> {
    return Promise.reject(new DatabaseUnavailableError());
  }
  ping(): Promise<void> {
    return Promise.reject(new DatabaseUnavailableError());
  }
}
