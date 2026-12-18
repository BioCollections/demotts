import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AttemptLimiter } from '../auth/attempt-limiter';
import { SampleState } from '../common/sample-state';
import { loadDashboardSeed } from '../dashboard/memory-dashboard';
import { Database } from '../db/database';
import { MailModule } from '../mail/mail.module';
import { OrdersModule } from '../orders/orders.module';
import { SmsModule } from '../sms/sms.module';
import {
  ActivationSource,
  DbActivation,
  MemoryActivation,
  NoActivationSource,
} from './activation';
import { ActivationController } from './activation.controller';
import { ActivationService } from './activation.service';

const production = () => process.env.NODE_ENV === 'production';

/**
 * Account activation (classic accact.asp) reads and writes where the
 * dashboard does (ORDER_DATA_DRIVER): the database, or the sample people of
 * DEV_DASHBOARD_DATA_FILE. Codes go by email (MAIL_DRIVER) or by text
 * (SMS_DRIVER).
 */
@Module({
  imports: [MailModule, OrdersModule, SmsModule],
  controllers: [ActivationController],
  providers: [
    ActivationService,
    AttemptLimiter,
    {
      provide: ActivationSource,
      inject: [ConfigService, Database, SampleState],
      useFactory: (
        config: ConfigService,
        database: Database,
        state: SampleState,
      ): ActivationSource => {
        const driver =
          config.get<string>('ORDER_DATA_DRIVER')?.trim() ||
          (production() ? 'none' : 'memory');
        if (driver === 'database' && database.available) {
          return new DbActivation(database);
        }
        if (driver === 'memory' && !production()) {
          return new MemoryActivation(
            loadDashboardSeed(
              config.get<string>('DEV_DASHBOARD_DATA_FILE')?.trim() ||
                'dev-dashboard-data.json',
            ),
            state,
          );
        }
        // Unknown values and memory-in-production are refused by OrdersModule.
        return new NoActivationSource();
      },
    },
  ],
})
export class ActivationModule {}
