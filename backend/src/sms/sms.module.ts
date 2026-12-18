import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogSms, NoSms, ServiceSms, SmsSender } from './sms';

/**
 * SMS_DRIVER:
 *   service  the internal SMS service (SMS_SERVICE_URL, SMS_SERVICE_API_KEY:
 *            the values classic reads as BCW_SMS_SERVICE_URL and
 *            BCW_SMS_SERVICE_API_KEY)
 *   log      prints the message; default outside production
 *   none     nothing is texted; default in production
 */
@Module({
  providers: [
    {
      provide: SmsSender,
      inject: [ConfigService],
      useFactory: (config: ConfigService): SmsSender => {
        const production = process.env.NODE_ENV === 'production';
        const driver =
          config.get<string>('SMS_DRIVER')?.trim() ||
          (production ? 'none' : 'log');
        if (driver === 'none') return new NoSms();
        if (driver === 'log') {
          if (production) {
            throw new Error(
              'SMS_DRIVER=log would write verification codes to the logs and cannot run in production',
            );
          }
          return new LogSms();
        }
        if (driver === 'service') {
          const url = config.get<string>('SMS_SERVICE_URL')?.trim();
          const key = config.get<string>('SMS_SERVICE_API_KEY')?.trim();
          if (!url || !key) {
            throw new Error(
              'SMS_DRIVER=service needs SMS_SERVICE_URL and SMS_SERVICE_API_KEY',
            );
          }
          return new ServiceSms(url, key);
        }
        throw new Error(`Unknown SMS_DRIVER "${driver}"`);
      },
    },
  ],
  exports: [SmsSender],
})
export class SmsModule {}
