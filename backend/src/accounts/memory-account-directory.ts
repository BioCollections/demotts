import { readFileSync } from 'fs';
import { resolve } from 'path';
import { ACCOUNT_KINDS, type AccountKind } from '../site/sites';
import { AccountDirectory, type Account } from './account-directory';

type SeedAccount = Account & { blocked?: boolean };

/**
 * Development and test stand-in for the database: fake accounts read from a
 * seed file (dev-accounts.json). Password changes last until the process
 * restarts. Never used in production; AccountsModule refuses to.
 */
export class MemoryAccountDirectory extends AccountDirectory {
  readonly available = true;
  readonly passwordChanges = true;
  private readonly accounts: SeedAccount[];

  constructor(accounts: SeedAccount[]) {
    super();
    this.accounts = accounts.map((account) => ({
      ...account,
      email: account.email.toLowerCase(),
    }));
  }

  static fromFile(file: string): MemoryAccountDirectory {
    const path = resolve(process.cwd(), file);
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(parsed)) {
      throw new Error(`${path} must hold a JSON array of accounts`);
    }
    const accounts = parsed as SeedAccount[];
    for (const account of accounts) {
      if (!ACCOUNT_KINDS.includes(account.kind) || !account.email) {
        throw new Error(`${path}: every account needs a valid kind and email`);
      }
    }
    return new MemoryAccountDirectory(accounts);
  }

  /** Demo sign-up: a new account, until the process restarts. */
  add(account: Account): void {
    this.accounts.push({ ...account, email: account.email.toLowerCase() });
  }

  /** Any account with this email, of any kind, blocked or not. */
  emailTaken(email: string): boolean {
    const lower = email.toLowerCase();
    return this.accounts.some((account) => account.email === lower);
  }

  findByEmail(kind: AccountKind, email: string): Promise<Account | null> {
    const found = this.accounts.find(
      (account) =>
        account.kind === kind && account.email === email && !account.blocked,
    );
    if (!found) return Promise.resolve(null);
    const account: Account = { ...found };
    delete (account as SeedAccount).blocked;
    return Promise.resolve(account);
  }

  upgradePassword(
    kind: AccountKind,
    id: number,
    legacy: string,
    passwordHash: string,
  ): Promise<boolean> {
    const account = this.accounts.find(
      (candidate) => candidate.kind === kind && candidate.id === id,
    );
    if (!account || account.password !== legacy) return Promise.resolve(false);
    account.password = passwordHash;
    return Promise.resolve(true);
  }

  setPassword(
    kind: AccountKind,
    id: number,
    passwordHash: string,
  ): Promise<void> {
    const account = this.accounts.find(
      (candidate) => candidate.kind === kind && candidate.id === id,
    );
    if (account) account.password = passwordHash;
    return Promise.resolve();
  }
}
