import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { todayIn } from '../common/dates';
import { DashboardModule } from '../dashboard/dashboard.module';
import { Database } from '../db/database';
import { MailModule } from '../mail/mail.module';
import { OrdersModule } from '../orders/orders.module';
import { BillingSource, NoBillingSource } from './billing';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { DbBilling } from './db-billing';
import { loadBillingSeed, MemoryBilling } from './memory-billing';

const production = () => process.env.NODE_ENV === 'production';

/**
 * Billing reads and writes in the same place as ordering (ORDER_DATA_DRIVER),
 * and charges through the same payment provider (PAYMENT_PROVIDER):
 *   database  the DPMSS database (the membership tables of V2)
 *   memory    sample billing from DEV_BILLING_DATA_FILE
 *   none      billing answers 503
 */
@Module({
  imports: [DashboardModule, MailModule, OrdersModule],
  controllers: [BillingController],
  providers: [
    BillingService,
    {
      provide: BillingSource,
      inject: [ConfigService, Database],
      useFactory: (
        config: ConfigService,
        database: Database,
      ): BillingSource => {
        const driver =
          config.get<string>('ORDER_DATA_DRIVER')?.trim() ||
          (production() ? 'none' : 'memory');
        if (driver === 'database') {
          if (!database.available) {
            throw new Error('ORDER_DATA_DRIVER=database needs DB_HOST');
          }
          return new DbBilling(database);
        }
        if (driver === 'memory' && !production()) {
          const timeZone =
            config.get<string>('BUSINESS_TIME_ZONE')?.trim() ||
            'America/New_York';
          return new MemoryBilling(
            loadBillingSeed(
              config.get<string>('DEV_BILLING_DATA_FILE')?.trim() ||
                'dev-billing-data.json',
            ),
            () => todayIn(timeZone),
          );
        }
        // Unknown values and memory-in-production are refused by OrdersModule.
        return new NoBillingSource();
      },
    },
  ],
})
export class BillingModule {}
