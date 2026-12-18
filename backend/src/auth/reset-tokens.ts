import type { AccountKind, SiteId } from '../site/sites';

export interface ResetToken {
  /** SHA-256 of the token in the emailed link. */
  id: string;
  site: SiteId;
  kind: AccountKind;
  accountId: number;
  expiresAt: number;
  ip: string;
}

/**
 * Password reset links. The classic sites keep these in `dpreset` (resetkey,
 * iddp / iduser / idctfac, website) with the key in plaintext and no expiry;
 * a database store should keep the hash there instead.
 */
export abstract class ResetTokenStore {
  abstract create(token: ResetToken): Promise<void>;
  abstract peek(id: string): Promise<ResetToken | null>;
  /** Returns the token and deletes it in one step, so a link works once. */
  abstract consume(id: string): Promise<ResetToken | null>;
  abstract deleteForAccount(
    kind: AccountKind,
    accountId: number,
  ): Promise<void>;
}

export class MemoryResetTokenStore extends ResetTokenStore {
  private readonly tokens = new Map<string, ResetToken>();

  create(token: ResetToken): Promise<void> {
    const now = Date.now();
    for (const [id, existing] of this.tokens) {
      if (existing.expiresAt < now) this.tokens.delete(id);
    }
    this.tokens.set(token.id, token);
    return Promise.resolve();
  }

  peek(id: string): Promise<ResetToken | null> {
    return Promise.resolve(this.tokens.get(id) ?? null);
  }

  consume(id: string): Promise<ResetToken | null> {
    const token = this.tokens.get(id) ?? null;
    this.tokens.delete(id);
    return Promise.resolve(token);
  }

  deleteForAccount(kind: AccountKind, accountId: number): Promise<void> {
    for (const [id, token] of this.tokens) {
      if (token.kind === kind && token.accountId === accountId) {
        this.tokens.delete(id);
      }
    }
    return Promise.resolve();
  }
}
