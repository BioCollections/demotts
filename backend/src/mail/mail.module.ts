import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LogMailer,
  Mailer,
  NoMailer,
  ResendMailer,
  type SenderAddresses,
  SmtpMailer,
} from './mailer';

/**
 * MAIL_DRIVER:
 *   smtp    the internal mail relay: MAIL_HOST, MAIL_PORT (25), MAIL_SECURE (false),
 *           MAIL_USER and MAIL_PASSWORD when the relay asks for them
 *   resend  RESEND_API_KEY
 *   log     default outside production; refused in production
 *   none    default in production: mail is dropped with a warning
 * smtp and resend send from MAIL_FROM, and IKMS mail from MAIL_FROM_IKMS.
 */
@Module({
  providers: [
    {
      provide: Mailer,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Mailer => {
        // Trimmed so a stray \r from a CRLF env file cannot reach the relay.
        const read = (name: string) => config.get<string>(name)?.trim() || '';
        const production = process.env.NODE_ENV === 'production';
        const driver = read('MAIL_DRIVER') || (production ? 'none' : 'log');
        if (driver === 'none') return new NoMailer();
        if (driver === 'log') {
          if (production) {
            throw new Error(
              'MAIL_DRIVER=log would write password reset links to the logs and cannot run in production',
            );
          }
          return new LogMailer();
        }
        if (driver !== 'smtp' && driver !== 'resend')
          throw new Error(`Unknown MAIL_DRIVER "${driver}"`);

        const from = read('MAIL_FROM');
        if (!from) throw new Error(`MAIL_DRIVER=${driver} needs MAIL_FROM`);
        const ikms = read('MAIL_FROM_IKMS');
        if (!ikms)
          new Logger('Mail').warn(
            'MAIL_FROM_IKMS is not set: IKMS mail is sent from MAIL_FROM',
          );
        const senders: SenderAddresses = { tts: from, ikms: ikms || from };

        if (driver === 'resend') {
          const key = read('RESEND_API_KEY');
          if (!key) throw new Error('MAIL_DRIVER=resend needs RESEND_API_KEY');
          return new ResendMailer(key, senders);
        }
        const host = read('MAIL_HOST');
        const port = Number(read('MAIL_PORT') || 25);
        const secure = read('MAIL_SECURE').toLowerCase();
        if (!host) throw new Error('MAIL_DRIVER=smtp needs MAIL_HOST');
        if (!Number.isInteger(port) || port < 1 || port > 65535)
          throw new Error('MAIL_PORT must be a port number');
        if (secure && secure !== 'true' && secure !== 'false')
          throw new Error('MAIL_SECURE must be true or false');
        return new SmtpMailer(
          {
            host,
            port,
            secure: secure === 'true',
            user: read('MAIL_USER') || undefined,
            password: config.get<string>('MAIL_PASSWORD')?.replace(/\r$/, ''),
          },
          senders,
        );
      },
    },
  ],
  exports: [Mailer],
})
export class MailModule {}
