import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { bridgeSettings } from '../classic/bridge-settings';
import { DashboardSource } from '../dashboard/dashboard';
import { DashboardModule } from '../dashboard/dashboard.module';
import { Database } from '../db/database';
import { MailModule } from '../mail/mail.module';
import { OrdersModule } from '../orders/orders.module';
import { DbProducers } from './db-producers';
import { IpLocator, IpstackLocator, NoIpLocator } from './ip-locator';
import { loadProducerSeed, MemoryProducers } from './memory-producers';
import { NoProducerSource, ProducerSource } from './producer';
import {
  ClassicProducerReports,
  NoProducerReports,
  ProducerReports,
  SampleProducerReports,
} from './producer-reports';
import { ProducersController } from './producers.controller';
import { ProducersService } from './producers.service';

const production = () => process.env.NODE_ENV === 'production';

/**
 * The Producer/Agent dashboard of Talent Testing Service.
 *
 * It reads from the same place as ordering (ORDER_DATA_DRIVER):
 *   database  the DPMSS database
 *   memory    sample producers from DEV_PRODUCER_DATA_FILE
 *   none      the dashboard answers 503
 *
 * Testing credits are paid through OrdersModule's PaymentGateway, the one a
 * talent's order is paid through (PAYMENT_PROVIDER). The PDF reports come
 * from the classic site (CLASSIC_BRIDGE_DRIVER, classic/bridge-settings.ts).
 *
 * IP_LOCATOR: `ipstack` with IPSTACK_ACCESS_KEY (and IPSTACK_URL when the
 * plan is not the https one) turns on the classic rule that disables a
 * producer who searches from outside the United States, Canada and Puerto
 * Rico; `none` (default) leaves it off.
 */
@Module({
  imports: [AuthModule, MailModule, OrdersModule, DashboardModule],
  controllers: [ProducersController],
  providers: [
    ProducersService,
    {
      provide: ProducerSource,
      inject: [ConfigService, Database, DashboardSource],
      useFactory: (
        config: ConfigService,
        database: Database,
        dashboard: DashboardSource,
      ): ProducerSource => {
        const driver =
          config.get<string>('ORDER_DATA_DRIVER')?.trim() ||
          (production() ? 'none' : 'memory');
        const timeZone =
          config.get<string>('BUSINESS_TIME_ZONE')?.trim() ||
          'America/New_York';
        if (driver === 'database') {
          if (!database.available) {
            throw new Error('ORDER_DATA_DRIVER=database needs DB_HOST');
          }
          return new DbProducers(database, timeZone);
        }
        if (driver === 'memory' && !production()) {
          return new MemoryProducers(
            loadProducerSeed(
              config.get<string>('DEV_PRODUCER_DATA_FILE')?.trim() ||
                'dev-producer-data.json',
            ),
            timeZone,
            dashboard,
          );
        }
        // Unknown values and memory-in-production are refused by OrdersModule.
        return new NoProducerSource();
      },
    },
    {
      provide: ProducerReports,
      inject: [ConfigService],
      useFactory: (config: ConfigService): ProducerReports => {
        const { driver, urls, key, fetcher } = bridgeSettings(config);
        if (driver === 'sample') return new SampleProducerReports();
        return driver === 'classic' && urls.tts
          ? new ClassicProducerReports(urls.tts, key, fetcher)
          : new NoProducerReports();
      },
    },
    {
      provide: IpLocator,
      inject: [ConfigService],
      useFactory: (config: ConfigService): IpLocator => {
        const driver = config.get<string>('IP_LOCATOR')?.trim() || 'none';
        if (driver === 'none') return new NoIpLocator();
        if (driver === 'ipstack') {
          const key = config.get<string>('IPSTACK_ACCESS_KEY')?.trim();
          if (!key)
            throw new Error('IP_LOCATOR=ipstack needs IPSTACK_ACCESS_KEY');
          return new IpstackLocator(
            (
              config.get<string>('IPSTACK_URL')?.trim() ||
              'https://api.ipstack.com'
            ).replace(/\/+$/, ''),
            key,
          );
        }
        throw new Error(`Unknown IP_LOCATOR "${driver}"`);
      },
    },
  ],
})
export class ProducersModule {}
