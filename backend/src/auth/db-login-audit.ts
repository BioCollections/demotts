import { Logger } from '@nestjs/common';
import { toClassicDateTime } from '../db/classic-dates';
import type { Database } from '../db/database';
import type { AccountKind } from '../site/sites';
import { LogLoginAudit, LoginAudit, type LoginAttempt } from './login-audit';

/** Classic ttslogin.type. IKMS customers are 'T' as well. */
const TYPE: Record<AccountKind, string> = {
  talent: 'T',
  crew: 'C',
  producer: 'P',
  facility: 'F',
};

/**
 * Sign-in attempts in the classic `ttslogin` table, in the shape the classic
 * pages write (talent.asp 82-135), so staff tools that read it keep working.
 * A failed write never fails the sign-in.
 */
export class DbLoginAudit extends LoginAudit {
  private readonly logger = new Logger('LoginAudit');
  private readonly fallback = new LogLoginAudit();

  constructor(
    private readonly db: Database,
    private readonly timeZone: string,
  ) {
    super();
  }

  async record(attempt: LoginAttempt): Promise<void> {
    if (!this.db.writable) return this.fallback.record(attempt);
    try {
      await this.db.write((tx) =>
        tx.execute(
          `INSERT INTO ttslogin (ttslogindatetime, email, type, wid, status, wip, browser)
           VALUES (@at, @email, @type, @wid, @status, @ip, @browser)`,
          {
            at: toClassicDateTime(new Date(), this.timeZone),
            email: attempt.email.slice(0, 500),
            type: TYPE[attempt.kind],
            wid: attempt.accountId ?? 0,
            status: attempt.success ? 1 : 0,
            ip: attempt.ip.slice(0, 50),
            browser: attempt.userAgent.slice(0, 3000),
          },
        ),
      );
    } catch (error) {
      this.logger.error(`Sign-in audit row not written: ${String(error)}`);
      await this.fallback.record(attempt);
    }
  }
}
