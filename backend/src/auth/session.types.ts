import type { AccountKind, SiteId } from '../site/sites';

/** What the frontend is told about who is signed in. */
export interface SessionUser {
  kind: AccountKind;
  accountId: number;
  email: string;
  firstName: string;
  lastName: string;
  company?: string;
}

export interface SessionRecord {
  /** SHA-256 of the cookie value. The raw token is never stored. */
  id: string;
  site: SiteId;
  user: SessionUser;
  createdAt: number;
  lastSeenAt: number;
  ip: string;
  userAgent: string;
}

/**
 * Where sessions are kept. In memory for now: sessions end when the backend
 * restarts, and one backend process is assumed. A database or Redis store
 * replaces MemorySessionStore without touching the guard.
 */
export abstract class SessionStore {
  abstract create(record: SessionRecord): Promise<void>;
  abstract get(id: string): Promise<SessionRecord | null>;
  abstract touch(id: string, at: number): Promise<void>;
  abstract delete(id: string): Promise<void>;
  abstract deleteForAccount(
    kind: AccountKind,
    accountId: number,
  ): Promise<void>;
  /** Drops sessions idle since before `lastSeenBefore` or created before `createdBefore`. */
  abstract prune(lastSeenBefore: number, createdBefore: number): Promise<void>;
}

export class MemorySessionStore extends SessionStore {
  private readonly records = new Map<string, SessionRecord>();

  create(record: SessionRecord): Promise<void> {
    this.records.set(record.id, record);
    return Promise.resolve();
  }

  get(id: string): Promise<SessionRecord | null> {
    return Promise.resolve(this.records.get(id) ?? null);
  }

  touch(id: string, at: number): Promise<void> {
    const record = this.records.get(id);
    if (record) record.lastSeenAt = at;
    return Promise.resolve();
  }

  delete(id: string): Promise<void> {
    this.records.delete(id);
    return Promise.resolve();
  }

  deleteForAccount(kind: AccountKind, accountId: number): Promise<void> {
    for (const [id, record] of this.records) {
      if (record.user.kind === kind && record.user.accountId === accountId) {
        this.records.delete(id);
      }
    }
    return Promise.resolve();
  }

  prune(lastSeenBefore: number, createdBefore: number): Promise<void> {
    for (const [id, record] of this.records) {
      if (
        record.lastSeenAt < lastSeenBefore ||
        record.createdAt < createdBefore
      ) {
        this.records.delete(id);
      }
    }
    return Promise.resolve();
  }
}
