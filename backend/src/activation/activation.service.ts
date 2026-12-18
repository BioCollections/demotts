import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomInt, timingSafeEqual } from 'crypto';
import { AttemptLimiter } from '../auth/attempt-limiter';
import type { SessionUser } from '../auth/session.types';
import { Mailer } from '../mail/mailer';
import { OrderProfiles } from '../orders/sources';
import type { Site } from '../site/sites';
import { SmsSender } from '../sms/sms';
import { ActivationSource, type ActivationRecord } from './activation';

const MINUTE = 60_000;

/** Classic accact.asp: no more than five codes by email (accresend < 5). */
export const EMAIL_LIMIT = 5;

/**
 * A texted code, as classic dpresults.asp does it: six digits, ten minutes,
 * five tries, a minute between texts. The daily cap is new: texts cost money.
 */
export const SMS_RULES = {
  ttlMs: 10 * MINUTE,
  resendAfterMs: MINUTE,
  attempts: 5,
  perDay: 5,
} as const;

/** Wrong codes, whichever way they came: ten in 15 minutes locks entry. */
const WRONG_CODES = { limit: 10, windowMs: 15 * MINUTE } as const;

export type ActivationChannel = 'email' | 'phone';

export interface ActivationView {
  activated: boolean;
  email: string;
  /** The mobile number on file; null when there is none that can be texted. */
  phone: string | null;
  /** Which ways a code can be sent right now. */
  channels: { email: boolean; phone: boolean };
  /** Codes that can still be emailed. */
  emailsLeft: number;
}

interface TextedCode {
  code: string;
  sentAt: number;
  expiresAt: number;
  attempts: number;
}

/** Classic createRRKey(5): five characters, lower-case letters and digits. */
const CODE_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
export const newAccountCode = () =>
  Array.from({ length: 5 }, () => CODE_ALPHABET[randomInt(36)]).join('');

const newTextedCode = () => String(randomInt(1_000_000)).padStart(6, '0');

/** Classic dpresults.asp: a mobile number has 10 to 15 digits. */
export const textable = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
};

/** Compares two codes in constant time, ignoring case and spaces. */
function sameCode(typed: string, expected: string): boolean {
  const a = Buffer.from(typed.toLowerCase());
  const b = Buffer.from(expected.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

const tooMany = (message: string, retryAfterMs?: number) =>
  new HttpException(
    {
      code: 'TOO_MANY_ATTEMPTS',
      message,
      ...(retryAfterMs
        ? { retryAfterSeconds: Math.ceil(retryAfterMs / 1000) }
        : {}),
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );

@Injectable()
export class ActivationService {
  private readonly logger = new Logger('Activation');
  /** Texted codes waiting to be typed in, per account. */
  private readonly texted = new Map<number, TextedCode>();

  constructor(
    private readonly source: ActivationSource,
    private readonly sms: SmsSender,
    private readonly mailer: Mailer,
    private readonly limiter: AttemptLimiter,
    private readonly profiles: OrderProfiles,
  ) {}

  async status(user: SessionUser): Promise<ActivationView> {
    return this.view(await this.record(user));
  }

  /** Sends a code by email (the sign-up code, as classic) or by text (a new one). */
  async send(
    site: Site,
    user: SessionUser,
    channel: ActivationChannel,
  ): Promise<{ activated: boolean; sentTo?: string; view: ActivationView }> {
    const record = await this.record(user);
    if (record.activated) {
      return { activated: true, view: this.view(record) };
    }
    this.requireWritable();
    const sentTo =
      channel === 'email'
        ? await this.sendEmail(site, record)
        : await this.sendText(site, record);
    const after = await this.record(user);
    return { activated: false, sentTo, view: this.view(after) };
  }

  /** Classic accact.asp: the code typed in, checked, and the account activated. */
  async confirm(
    site: Site,
    user: SessionUser,
    typed: string,
  ): Promise<{ activated: true }> {
    const wrongKey = `activation:wrong:${user.accountId}`;
    const wait = this.limiter.retryAfterMs(wrongKey, WRONG_CODES.limit);
    if (wait > 0) {
      throw tooMany(
        `Too many attempts. Try again in ${Math.ceil(wait / MINUTE)} minutes.`,
        wait,
      );
    }
    const record = await this.record(user);
    if (record.activated) return { activated: true };
    this.requireWritable();

    const code = typed.replace(/\s+/g, '');
    const texted = this.texted.get(record.accountId);
    const now = Date.now();
    const textedLive = !!texted && texted.expiresAt > now;
    const right =
      (textedLive && sameCode(code, texted.code)) ||
      (!!record.code && sameCode(code, record.code));

    if (!right) {
      this.limiter.hit(wrongKey, WRONG_CODES.windowMs);
      if (texted) {
        texted.attempts += 1;
        if (!textedLive || texted.attempts >= SMS_RULES.attempts) {
          this.texted.delete(record.accountId);
        }
      }
      throw new BadRequestException({
        code: 'WRONG_CODE',
        message:
          texted && !textedLive && /^\d{6}$/.test(code)
            ? 'The code we texted you has expired. Send a new one.'
            : 'That code is not correct. Check it and try again.',
      });
    }

    await this.guard(() => this.source.activate(record.accountId));
    this.texted.delete(record.accountId);
    this.limiter.clear(wrongKey);
    // Ordering reads the person through a short cache: start it afresh.
    this.profiles.forget(record.accountId);
    // Classic sends a welcome; the activation stands even if it is not sent.
    await this.mailer
      .send({
        site: site.id,
        to: record.email,
        subject: `You have activated your ${site.name} account!`,
        text: [
          `Dear ${record.firstName} ${record.lastName},`,
          `Welcome to ${site.name}! You have activated your account successfully.`,
          'If you have any questions, please do not hesitate in contacting us.',
          'Thank you for using our services!',
        ].join('\n\n'),
      })
      .catch((error) =>
        this.logger.error(`Activation email not sent: ${String(error)}`),
      );
    return { activated: true };
  }

  private async sendEmail(site: Site, record: ActivationRecord) {
    if (!record.email) {
      throw new BadRequestException({
        code: 'NO_EMAIL',
        message:
          'There is no email address on your account. Please contact us.',
      });
    }
    if (record.emailsSent >= EMAIL_LIMIT) {
      throw tooMany(
        'You have reached the maximum number of emails we can send you. Text the code to your phone, or contact us.',
      );
    }
    const code = await this.guard(() =>
      this.source.issueCode(record.accountId, newAccountCode()),
    );
    try {
      // Classic sends the password in this email too. Never here.
      await this.mailer.send({
        site: site.id,
        to: record.email,
        subject: `Your ${site.name} account activation code`,
        text: [
          `Dear ${record.firstName} ${record.lastName},`,
          `To activate your ${site.name} account, enter this code on your dashboard:`,
          code,
          'If you did not ask for this code, you can ignore this email.',
          'Thank you for using our services!',
        ].join('\n\n'),
      });
    } catch (error) {
      this.logger.error(`Activation code email not sent: ${String(error)}`);
      throw new BadGatewayException({
        code: 'CODE_NOT_SENT',
        message:
          'We could not send the email right now. Please try again later.',
      });
    }
    await this.guard(() => this.source.countEmail(record.accountId));
    return record.email;
  }

  private async sendText(site: Site, record: ActivationRecord) {
    if (!this.sms.available) {
      throw new ServiceUnavailableException({
        code: 'SMS_UNAVAILABLE',
        message:
          'We cannot text codes right now. Please use your email address.',
      });
    }
    if (!textable(record.phone)) {
      throw new BadRequestException({
        code: 'NO_MOBILE_PHONE',
        message:
          'There is no mobile phone number on your account that we can text. Please use your email address.',
      });
    }
    const now = Date.now();
    const last = this.texted.get(record.accountId);
    if (last && now - last.sentAt < SMS_RULES.resendAfterMs) {
      const wait = SMS_RULES.resendAfterMs - (now - last.sentAt);
      throw tooMany(
        `Please wait ${Math.ceil(wait / 1000)} seconds before asking for another code.`,
        wait,
      );
    }
    const dayKey = `activation:sms:${record.accountId}`;
    const dayWait = this.limiter.retryAfterMs(dayKey, SMS_RULES.perDay);
    if (dayWait > 0) {
      throw tooMany(
        'You have reached the maximum number of texts we can send you today. Use your email address, or try again tomorrow.',
        dayWait,
      );
    }

    const code = newTextedCode();
    try {
      // Sent to the number as it is on file, as classic does.
      await this.sms.send(
        record.phone,
        `Your ${site.name} verification code is ${code}. It expires in 10 minutes. Do not share this code.`,
      );
    } catch (error) {
      this.logger.error(`Activation code text not sent: ${String(error)}`);
      throw new BadGatewayException({
        code: 'CODE_NOT_SENT',
        message:
          'We could not send the text right now. Please try again later.',
      });
    }
    this.limiter.hit(dayKey, 24 * 60 * MINUTE);
    this.texted.set(record.accountId, {
      code,
      sentAt: now,
      expiresAt: now + SMS_RULES.ttlMs,
      attempts: 0,
    });
    if (this.texted.size > 10_000) this.sweep(now);
    return record.phone;
  }

  private view(record: ActivationRecord): ActivationView {
    const phone = textable(record.phone) ? record.phone : null;
    const emailsLeft = Math.max(0, EMAIL_LIMIT - record.emailsSent);
    const open = !record.activated && this.source.writable;
    return {
      activated: record.activated,
      email: record.email,
      phone,
      channels: {
        email: open && !!record.email && emailsLeft > 0,
        phone: open && !!phone && this.sms.available,
      },
      emailsLeft,
    };
  }

  private async record(user: SessionUser): Promise<ActivationRecord> {
    if (user.kind !== 'talent') {
      throw new ForbiddenException({
        code: 'NOT_FOR_ACCOUNT_TYPE',
        message: 'This is not available for this type of account.',
      });
    }
    if (!this.source.available) throw this.unavailable();
    const record = await this.guard(() => this.source.get(user.accountId));
    if (!record) {
      throw new NotFoundException({
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Account not found',
      });
    }
    return record;
  }

  private requireWritable(): void {
    if (!this.source.writable) throw this.unavailable();
  }

  /** A database error (a grant not run yet, the server down) becomes a 503. */
  private async guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`Activation data not reached: ${String(error)}`);
      throw this.unavailable();
    }
  }

  private unavailable() {
    return new ServiceUnavailableException({
      code: 'ACTIVATION_UNAVAILABLE',
      message:
        'Account activation is not available right now. Please try again later.',
    });
  }

  private sweep(now: number): void {
    for (const [id, texted] of this.texted) {
      if (texted.expiresAt <= now) this.texted.delete(id);
    }
  }
}
