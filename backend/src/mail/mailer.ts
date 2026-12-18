import { Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import type { SiteId } from '../site/sites';

export interface OutgoingMail {
  site: SiteId;
  to: string;
  subject: string;
  text: string;
  attachment?: { filename: string; content: string };
}

/** Sends email on a site's behalf. */
export abstract class Mailer {
  abstract send(mail: OutgoingMail): Promise<void>;
}

/** Sender address for each site; IKMS mail must not come from a TTS address. */
export type SenderAddresses = Record<SiteId, string>;

export interface SmtpSettings {
  host: string;
  port: number;
  /** true: implicit TLS (465). false: plain, upgraded with STARTTLS when offered. */
  secure: boolean;
  user?: string;
  password?: string;
}

/**
 * MAIL_DRIVER=smtp: the internal mail relay (MAIL_HOST, MAIL_PORT,
 * MAIL_SECURE, MAIL_USER, MAIL_PASSWORD). One pooled connection is reused.
 */
export class SmtpMailer extends Mailer {
  private readonly transport: Transporter;
  constructor(
    settings: SmtpSettings,
    private readonly from: SenderAddresses,
  ) {
    super();
    this.transport = createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      auth: settings.user
        ? { user: settings.user, pass: settings.password ?? '' }
        : undefined,
      pool: true,
      maxConnections: 2,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }
  async send(mail: OutgoingMail) {
    try {
      await this.transport.sendMail({
        from: this.from[mail.site],
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        attachments: mail.attachment
          ? [
              {
                filename: mail.attachment.filename,
                content: mail.attachment.content,
                encoding: 'base64',
              },
            ]
          : undefined,
      });
    } catch {
      // The relay's reply can echo addresses; keep it out of callers' logs.
      throw new Error('Email delivery failed');
    }
  }
}

export class ResendMailer extends Mailer {
  constructor(
    private readonly key: string,
    private readonly from: SenderAddresses,
  ) {
    super();
  }
  async send(mail: OutgoingMail) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + this.key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from[mail.site],
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        attachments: mail.attachment ? [mail.attachment] : undefined,
      }),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('Email delivery failed');
  }
}

/**
 * MAIL_DRIVER=log: prints the message instead of sending it, so a developer
 * can copy a reset link from the backend's output. Never used in production,
 * where that would put reset links in the logs.
 */
export class LogMailer extends Mailer {
  private readonly logger = new Logger('Mail');

  send(mail: OutgoingMail): Promise<void> {
    this.logger.log(
      `[not sent] site=${mail.site} to=${mail.to} subject="${mail.subject}"\n${mail.text}`,
    );
    return Promise.resolve();
  }
}

/** MAIL_DRIVER=none: mail is dropped, with a warning. */
export class NoMailer extends Mailer {
  private readonly logger = new Logger('Mail');

  send(mail: OutgoingMail): Promise<void> {
    this.logger.warn(
      `No mail driver configured; dropped "${mail.subject}" for site=${mail.site}`,
    );
    return Promise.resolve();
  }
}
