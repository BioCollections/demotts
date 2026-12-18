import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { AccountDirectory, type Account } from '../accounts/account-directory';
import { Mailer, NoMailer, LogMailer } from '../mail/mailer';
import { Sites, type AccountKind, type Site } from '../site/sites';
import { AttemptLimiter } from './attempt-limiter';
import { CaptchaVerifier } from './captcha';
import type {
  ForgotPasswordDto,
  LoginDto,
  ResetPasswordDto,
} from './dto/auth.dto';
import { LoginAudit } from './login-audit';
import {
  hashPassword,
  isBcryptHash,
  passwordProblem,
  verifyPassword,
} from './password';
import { ResetTokenStore } from './reset-tokens';
import { hashToken, SessionService } from './session.service';
import type { SessionUser } from './session.types';

export interface RequestMeta {
  ip: string;
  userAgent: string;
}

const MINUTE = 60_000;
const LIMITS = {
  /** Every sign-in attempt from one address. */
  loginPerIp: { limit: 30, windowMs: 15 * MINUTE },
  /** Failed sign-ins for one account. Slows guessing; can also be used to lock someone out for the window. */
  loginPerAccount: { limit: 5, windowMs: 15 * MINUTE },
  forgotPerIp: { limit: 10, windowMs: 60 * MINUTE },
  forgotPerAccount: { limit: 3, windowMs: 60 * MINUTE },
};
export const RESET_LINK_MINUTES = 60;

const toSessionUser = (account: Account): SessionUser => ({
  kind: account.kind,
  accountId: account.id,
  email: account.email,
  firstName: account.firstName,
  lastName: account.lastName,
  ...(account.company ? { company: account.company } : {}),
});

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly accounts: AccountDirectory,
    private readonly sessions: SessionService,
    private readonly limiter: AttemptLimiter,
    private readonly captcha: CaptchaVerifier,
    private readonly resets: ResetTokenStore,
    private readonly audit: LoginAudit,
    private readonly mailer: Mailer,
    private readonly sites: Sites,
  ) {}

  /** What the sign-in form needs to know before it is shown. */
  options(site: Site) {
    return {
      available: this.accounts.available,
      loginKinds: site.loginKinds,
      captcha: this.captcha.enabled,
    };
  }

  async login(
    site: Site,
    dto: LoginDto,
    meta: RequestMeta,
  ): Promise<{ token: string; user: SessionUser }> {
    const kind = this.kindFor(site, dto.kind);
    this.assertAvailable();

    const ipKey = `login:ip:${meta.ip}`;
    const accountKey = `login:account:${kind}:${dto.email}`;
    this.assertNotLimited(
      Math.max(
        this.limiter.retryAfterMs(ipKey, LIMITS.loginPerIp.limit),
        this.limiter.retryAfterMs(accountKey, LIMITS.loginPerAccount.limit),
      ),
    );
    this.limiter.hit(ipKey, LIMITS.loginPerIp.windowMs);
    await this.assertHuman(dto.captchaToken, meta.ip);

    const account = await this.accounts.findByEmail(kind, dto.email, site.id);
    const passwordOk = await verifyPassword(dto.password, account?.password);
    const attempt = { site: site.id, kind, email: dto.email, ...meta };

    if (!account || !passwordOk) {
      this.limiter.hit(accountKey, LIMITS.loginPerAccount.windowMs);
      await this.audit.record({
        ...attempt,
        accountId: account?.id ?? null,
        success: false,
        reason: 'bad-credentials',
      });
      // One message for "no such account" and "wrong password".
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'The email address or password is incorrect.',
      });
    }
    this.limiter.clear(accountKey);
    this.upgradeLegacyPassword(account, dto.password);

    // Only said once the password has been proven.
    if (account.disabled) {
      await this.audit.record({
        ...attempt,
        accountId: account.id,
        success: false,
        reason: 'disabled',
      });
      throw new ForbiddenException({
        code: 'ACCOUNT_DISABLED',
        message: 'Your account has been disabled. Please contact us.',
      });
    }
    // A talent (IKMS: customer) who has not activated yet signs in to the
    // dashboard, which asks them to activate; only ordering a test waits for
    // it (orders.service.ts, orderBlockers). Other account types still have
    // to be activated first, as in classic.
    if (!account.activated && account.kind !== 'talent') {
      await this.audit.record({
        ...attempt,
        accountId: account.id,
        success: false,
        reason: 'not-activated',
      });
      throw new ForbiddenException({
        code: 'ACCOUNT_NOT_ACTIVATED',
        message: 'This account has not been activated yet.',
      });
    }

    const user = toSessionUser(account);
    const token = await this.sessions.start(site, user, meta);
    await this.audit.record({
      ...attempt,
      accountId: account.id,
      success: true,
    });
    return { token, user };
  }

  logout(token: string | undefined): Promise<void> {
    return this.sessions.end(token);
  }

  /**
   * Always answers the same way, whether or not the address has an account.
   * The email itself is prepared after the response has been decided, so
   * timing does not give the answer away either.
   */
  async forgotPassword(
    site: Site,
    dto: ForgotPasswordDto,
    meta: RequestMeta,
  ): Promise<void> {
    const kind = this.kindFor(site, dto.kind);
    this.assertAvailable();
    this.assertPasswordChanges(kind);
    // Database-backed reset links must really be mailed: never dropped, and
    // never printed to the log where anyone reading it could use them.
    if (
      (kind === 'facility' || kind === 'producer') &&
      (this.mailer instanceof NoMailer ||
        (this.accounts.canChangePassword && this.mailer instanceof LogMailer))
    ) {
      throw new ServiceUnavailableException(
        'Password reset email is unavailable.',
      );
    }

    const ipKey = `forgot:ip:${meta.ip}`;
    this.assertNotLimited(
      this.limiter.retryAfterMs(ipKey, LIMITS.forgotPerIp.limit),
    );
    this.limiter.hit(ipKey, LIMITS.forgotPerIp.windowMs);
    await this.assertHuman(dto.captchaToken, meta.ip);

    void this.sendResetLink(site, kind, dto.email, meta.ip).catch(
      (error: unknown) =>
        this.logger.error(`Password reset email failed: ${String(error)}`),
    );
  }

  /** Whether a reset link can still be used, so the page can say so up front. */
  async resetTokenValid(site: Site, token: string): Promise<boolean> {
    const record = await this.resets.peek(hashToken(token));
    return !!record && record.site === site.id && record.expiresAt > Date.now();
  }

  async resetPassword(site: Site, dto: ResetPasswordDto): Promise<void> {
    this.assertAvailable();
    const pending = await this.resets.peek(hashToken(dto.token));
    if (pending) this.assertPasswordChanges(pending.kind);
    const problem = passwordProblem(dto.password);
    if (problem) {
      throw new BadRequestException({
        code: 'WEAK_PASSWORD',
        message: problem,
      });
    }
    const record = await this.resets.consume(hashToken(dto.token));
    if (!record || record.site !== site.id || record.expiresAt <= Date.now()) {
      throw new BadRequestException({
        code: 'RESET_LINK_INVALID',
        message: 'This reset link is invalid or has expired.',
      });
    }
    await this.accounts.setPassword(
      record.kind,
      record.accountId,
      await hashPassword(dto.password),
    );
    // Whoever knew the old password is signed out, and other links stop working.
    await this.sessions.endAllFor(record);
    await this.resets.deleteForAccount(record.kind, record.accountId);
  }

  private async sendResetLink(
    site: Site,
    kind: AccountKind,
    email: string,
    ip: string,
  ): Promise<void> {
    const account = await this.accounts.findByEmail(kind, email, site.id);
    if (!account || account.disabled) return;
    const accountKey = `forgot:account:${kind}:${email}`;
    if (this.limiter.retryAfterMs(accountKey, LIMITS.forgotPerAccount.limit)) {
      return;
    }
    this.limiter.hit(accountKey, LIMITS.forgotPerAccount.windowMs);

    const token = randomBytes(32).toString('base64url');
    await this.resets.create({
      id: hashToken(token),
      site: site.id,
      kind,
      accountId: account.id,
      expiresAt: Date.now() + RESET_LINK_MINUTES * MINUTE,
      ip,
    });
    // The token rides in the URL fragment, which browsers do not send to
    // servers, so it stays out of access logs and Referer headers.
    const link = this.sites.url(site.id, `/reset-password#${token}`);
    const name =
      [account.firstName, account.lastName].filter(Boolean).join(' ') ||
      account.company ||
      account.email;
    await this.mailer.send({
      site: site.id,
      to: account.email,
      subject: 'Login password reset',
      text: [
        `Dear ${name},`,
        '',
        `A new login password for your ${site.name} account has been requested. No changes have been made to your account yet.`,
        '',
        'To choose a new password, open this link:',
        link,
        '',
        `The link works once and expires in ${RESET_LINK_MINUTES} minutes. If you did not ask for it, you can ignore this email.`,
      ].join('\n'),
    });
  }

  /**
   * Silent bcrypt migration. Called only after `password` has matched the
   * stored plaintext exactly, so its hash is the same password. Runs in the
   * background and swallows every error: the person is signed in at the same
   * speed whether or not the row could be updated, and a row that is not
   * updated simply stays plaintext until their next sign-in.
   */
  private upgradeLegacyPassword(account: Account, password: string): void {
    const legacy = account.password;
    if (!legacy || isBcryptHash(legacy) || !this.accounts.upgradePassword)
      return;
    const label = `${account.kind} ${account.id}`;
    void hashPassword(password)
      .then((hash) =>
        this.accounts.upgradePassword!(account.kind, account.id, legacy, hash),
      )
      .then((changed) => {
        if (changed) this.logger.log(`Password moved to bcrypt for ${label}`);
      })
      .catch((error: unknown) =>
        this.logger.warn(
          `Password upgrade skipped for ${label}: ${error instanceof Error ? error.message : 'unknown error'}`,
        ),
      );
  }

  private kindFor(site: Site, requested: AccountKind | undefined): AccountKind {
    const kind = requested ?? site.loginKinds[0];
    if (!site.loginKinds.includes(kind)) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_ACCOUNT_TYPE',
        message: 'That account type cannot sign in here.',
      });
    }
    return kind;
  }

  private assertAvailable(): void {
    if (!this.accounts.available) {
      throw new ServiceUnavailableException({
        code: 'SIGN_IN_UNAVAILABLE',
        message: 'Sign-in is not available yet.',
      });
    }
  }

  private assertPasswordChanges(kind: AccountKind): void {
    if (!(
      this.accounts.canChangePassword?.(kind) ?? this.accounts.passwordChanges
    )) {
      throw new ServiceUnavailableException({
        code: 'PASSWORD_RESET_UNAVAILABLE',
        message:
          'Password reset is not available here yet. Please contact us and we will help you sign in.',
      });
    }
  }

  private assertNotLimited(retryAfterMs: number): void {
    if (retryAfterMs <= 0) return;
    const minutes = Math.ceil(retryAfterMs / MINUTE);
    throw new HttpException(
      {
        code: 'TOO_MANY_ATTEMPTS',
        message: `Too many attempts. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private async assertHuman(token: string | undefined, ip: string) {
    if (!(await this.captcha.verify(token, ip))) {
      throw new BadRequestException({
        code: 'CAPTCHA_FAILED',
        message: 'Please complete the verification and try again.',
      });
    }
  }
}
