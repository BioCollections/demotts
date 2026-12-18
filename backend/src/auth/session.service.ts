import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import type { Site } from '../site/sites';
import {
  SessionStore,
  type SessionRecord,
  type SessionUser,
} from './session.types';

export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

const MINUTE = 60_000;

/**
 * Opaque server-side sessions: the cookie holds a random token, the store
 * holds its hash. A session ends after SESSION_IDLE_MINUTES without a request
 * (30, the classic sites' Session.Timeout) or SESSION_MAX_HOURS after sign-in,
 * whichever comes first, and can be revoked at any time.
 */
@Injectable()
export class SessionService {
  private readonly idleMs: number;
  private readonly maxMs: number;
  private lastPrune = 0;

  constructor(
    private readonly store: SessionStore,
    config: ConfigService,
  ) {
    this.idleMs =
      Number(config.get<string>('SESSION_IDLE_MINUTES') ?? 30) * MINUTE;
    this.maxMs =
      Number(config.get<string>('SESSION_MAX_HOURS') ?? 12) * 60 * MINUTE;
    if (!(this.idleMs > 0) || !(this.maxMs > 0)) {
      throw new Error(
        'SESSION_IDLE_MINUTES and SESSION_MAX_HOURS must be positive numbers',
      );
    }
  }

  /** Starts a session and returns the token for the cookie. */
  async start(
    site: Site,
    user: SessionUser,
    meta: { ip: string; userAgent: string },
    now = Date.now(),
  ): Promise<string> {
    if (now - this.lastPrune > 10 * MINUTE) {
      this.lastPrune = now;
      await this.store.prune(now - this.idleMs, now - this.maxMs);
    }
    const token = randomBytes(32).toString('base64url');
    await this.store.create({
      id: hashToken(token),
      site: site.id,
      user,
      createdAt: now,
      lastSeenAt: now,
      ip: meta.ip,
      userAgent: meta.userAgent.slice(0, 300),
    });
    return token;
  }

  /** The live session for this token on this site, or null. */
  async resolve(
    site: Site,
    token: string | undefined,
    now = Date.now(),
  ): Promise<SessionRecord | null> {
    if (!token) return null;
    const id = hashToken(token);
    const record = await this.store.get(id);
    if (!record || record.site !== site.id) return null;
    if (
      now - record.lastSeenAt > this.idleMs ||
      now - record.createdAt > this.maxMs
    ) {
      await this.store.delete(id);
      return null;
    }
    // At most one write a minute per session.
    if (now - record.lastSeenAt > MINUTE) await this.store.touch(id, now);
    return record;
  }

  async end(token: string | undefined): Promise<void> {
    if (token) await this.store.delete(hashToken(token));
  }

  /** Signs the account out everywhere, e.g. after a password change. */
  endAllFor(user: Pick<SessionUser, 'kind' | 'accountId'>): Promise<void> {
    return this.store.deleteForAccount(user.kind, user.accountId);
  }
}
