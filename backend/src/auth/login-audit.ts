import { Logger } from '@nestjs/common';
import type { AccountKind, SiteId } from '../site/sites';

export interface LoginAttempt {
  site: SiteId;
  kind: AccountKind;
  email: string;
  /** Null when no account matched. */
  accountId: number | null;
  success: boolean;
  reason?: 'bad-credentials' | 'not-activated' | 'disabled';
  ip: string;
  userAgent: string;
}

/**
 * Record of every sign-in attempt. The classic sites write these to `ttslogin`
 * (ttslogindatetime, email, type, wid, status, wip, browser); a database
 * implementation should keep doing so. Never receives the password.
 */
export abstract class LoginAudit {
  abstract record(attempt: LoginAttempt): Promise<void>;
}

export class LogLoginAudit extends LoginAudit {
  private readonly logger = new Logger('LoginAudit');

  record(attempt: LoginAttempt): Promise<void> {
    const { site, kind, email, accountId, success, reason, ip } = attempt;
    this.logger.log(
      `${success ? 'ok' : 'FAILED'} site=${site} kind=${kind} email=${email} ` +
        `account=${accountId ?? '-'} ip=${ip}${reason ? ` reason=${reason}` : ''}`,
    );
    return Promise.resolve();
  }
}
