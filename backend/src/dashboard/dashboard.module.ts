import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClassicBridgeModule } from '../classic/classic-bridge.module';
import { SampleState } from '../common/sample-state';
import { Database } from '../db/database';
import { MailModule } from '../mail/mail.module';
import { OrdersModule } from '../orders/orders.module';
import { DashboardSource, NoDashboardSource } from './dashboard';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { DbDashboard } from './db-dashboard';
import { loadDashboardSeed, MemoryDashboard } from './memory-dashboard';

const production = () => process.env.NODE_ENV === 'production';
/**
 * The dashboard reads from the same place as ordering (ORDER_DATA_DRIVER):
 *   database  the DPMSS database
 *   memory    sample people from DEV_DASHBOARD_DATA_FILE
 *   none      the dashboard answers 503
 *
 * The PDF reports come from the classic sites (classic/bridge-settings.ts).
 */
@Module({
  imports: [MailModule, OrdersModule, ClassicBridgeModule],
  controllers: [DashboardController],
  providers: [
    DashboardService,
    {
      provide: DashboardSource,
      inject: [ConfigService, Database, SampleState],
      useFactory: (
        config: ConfigService,
        database: Database,
        state: SampleState,
      ): DashboardSource => {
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
          return new DbDashboard(database, timeZone);
        }
        if (driver === 'memory' && !production()) {
          return new MemoryDashboard(
            loadDashboardSeed(
              config.get<string>('DEV_DASHBOARD_DATA_FILE')?.trim() ||
                'dev-dashboard-data.json',
            ),
            timeZone,
            undefined,
            state,
          );
        }
        // Unknown values and memory-in-production are refused by OrdersModule.
        return new NoDashboardSource();
      },
    },
  ],
  exports: [DashboardSource],
})
export class DashboardModule {}
