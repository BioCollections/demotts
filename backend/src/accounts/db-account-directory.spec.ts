import {
  Database,
  DatabaseReadOnlyError,
  type Queryable,
  type Row,
  type SqlParams,
} from '../db/database';
import { DbAccountDirectory } from './db-account-directory';

/** Records the statements the directory runs; "changes" `rows` rows. */
class FakeDatabase extends Database {
  readonly available = true;
  readonly name = 'fake';
  statements: { sql: string; params?: SqlParams }[] = [];
  constructor(
    readonly writable: boolean,
    private readonly rows = 1,
  ) {
    super();
  }
  query<T extends object = Row>(): Promise<T[]> {
    return Promise.resolve([]);
  }
  write<T>(work: (tx: Queryable) => Promise<T>): Promise<T> {
    if (!this.writable) return Promise.reject(new DatabaseReadOnlyError());
    return work({
      query: () => Promise.resolve([]),
      execute: (sql, params) => {
        this.statements.push({ sql, params });
        return Promise.resolve(this.rows);
      },
    });
  }
  ping(): Promise<void> {
    return Promise.resolve();
  }
}

const hash = '$2b$12$' + 'a'.repeat(53);
const squash = (sql: string) => sql.replace(/\s+/g, ' ').trim();

describe('DbAccountDirectory.upgradePassword', () => {
  it.each([
    [
      'talent',
      'UPDATE dp SET password = @hash WHERE iddp = @id AND ttscrew = 0',
    ],
    ['crew', 'UPDATE dp SET password = @hash WHERE iddp = @id AND ttscrew = 1'],
    [
      'producer',
      'UPDATE users SET password = @hash WHERE iduser = @id AND idusergroup = 7',
    ],
    [
      'facility',
      'UPDATE ctfac SET contactpassword = @hash WHERE idctfac = @id AND tts = 1',
    ],
  ] as const)('writes the %s hash to its base table', async (kind, start) => {
    const db = new FakeDatabase(true);
    const directory = new DbAccountDirectory(db, false, true);
    expect(await directory.upgradePassword(kind, 42, 'Old pass ', hash)).toBe(
      true,
    );
    const [{ sql, params }] = db.statements;
    expect(squash(sql)).toContain(start);
    // Exact match only: binary collation and equal length (trailing spaces).
    expect(sql).toContain('COLLATE Latin1_General_BIN2 = @legacy');
    expect(sql).toMatch(/DATALENGTH\(\w+\) = DATALENGTH\(@legacy\)/);
    expect(sql).toMatch(/COL_LENGTH\('\w+', '\w+'\) >= 60/);
    expect(params).toEqual({ id: 42, legacy: 'Old pass ', hash });
  });

  it('does nothing while PASSWORD_REHASH is off or the database is read-only', async () => {
    const off = new FakeDatabase(true);
    expect(
      await new DbAccountDirectory(off, false, false).upgradePassword(
        'talent',
        1,
        'x',
        hash,
      ),
    ).toBe(false);
    expect(off.statements).toHaveLength(0);

    const readOnly = new FakeDatabase(false);
    expect(
      await new DbAccountDirectory(readOnly, false, true).upgradePassword(
        'talent',
        1,
        'x',
        hash,
      ),
    ).toBe(false);
  });

  it('reports no change when the row no longer holds the old password', async () => {
    const db = new FakeDatabase(true, 0);
    expect(
      await new DbAccountDirectory(db, false, true).upgradePassword(
        'producer',
        7,
        'x',
        hash,
      ),
    ).toBe(false);
  });
});

describe('DbAccountDirectory producer reset', () => {
  it('lets producers reset to bcrypt only while PASSWORD_REHASH is on and writes are allowed', () => {
    expect(
      new DbAccountDirectory(
        new FakeDatabase(true),
        false,
        true,
      ).canChangePassword('producer'),
    ).toBe(true);
    expect(
      new DbAccountDirectory(
        new FakeDatabase(true),
        false,
        false,
      ).canChangePassword('producer'),
    ).toBe(false);
    expect(
      new DbAccountDirectory(
        new FakeDatabase(false),
        false,
        true,
      ).canChangePassword('producer'),
    ).toBe(false);
    // Talent and crew are unchanged; facilities still follow ADF_PASSWORD_CUTOVER.
    const on = new DbAccountDirectory(new FakeDatabase(true), false, true);
    expect(on.canChangePassword('talent')).toBe(false);
    expect(on.canChangePassword('crew')).toBe(false);
    expect(on.canChangePassword('facility')).toBe(false);
    expect(
      new DbAccountDirectory(
        new FakeDatabase(true),
        true,
        false,
      ).canChangePassword('facility'),
    ).toBe(true);
  });

  it('stores the producer hash in users, producer rows only', async () => {
    const db = new FakeDatabase(true);
    await new DbAccountDirectory(db, false, true).setPassword(
      'producer',
      9,
      hash,
    );
    const [{ sql, params }] = db.statements;
    expect(squash(sql)).toContain(
      'UPDATE users SET password=@hash WHERE iduser=@id AND idusergroup=7',
    );
    expect(sql).toContain("COL_LENGTH('users','password') >= 60");
    expect(params).toEqual({ id: 9, hash });
  });

  it('refuses when no producer row was changed, or when switched off', async () => {
    await expect(
      new DbAccountDirectory(
        new FakeDatabase(true, 0),
        false,
        true,
      ).setPassword('producer', 9, hash),
    ).rejects.toMatchObject({ status: 503 });
    const off = new FakeDatabase(true);
    await expect(
      new DbAccountDirectory(off, false, false).setPassword(
        'producer',
        9,
        hash,
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(off.statements).toHaveLength(0);
  });
});

describe('DbAccountDirectory.upgradePassword (no matching row)', () => {
  it('leaves a producer whose password changed meanwhile as it is', async () => {
    const db = new FakeDatabase(true, 0);
    expect(
      await new DbAccountDirectory(db, false, true).upgradePassword(
        'producer',
        7,
        'x',
        hash,
      ),
    ).toBe(false);
  });
});
