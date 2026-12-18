import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClassicBridgeModule } from '../classic/classic-bridge.module';
import { loadAccountSeed } from '../common/account-seed';
import { SampleState } from '../common/sample-state';
import { DashboardModule } from '../dashboard/dashboard.module';
import { Database } from '../db/database';
import { OrdersModule } from '../orders/orders.module';
import {
  DbIdentity,
  IdentitySource,
  MemoryIdentity,
  NoIdentitySource,
} from './identity';
import { IdentityController } from './identity.controller';
import { IdentityService } from './identity.service';

const production = () => process.env.NODE_ENV === 'production';

/**
 * Document types and the Clear ID pass come from the same place as ordering
 * (ORDER_DATA_DRIVER). The uploads and the Clear ID request go through the
 * classic site (classic/bridge-settings.ts).
 */
@Module({
  imports: [ClassicBridgeModule, DashboardModule, OrdersModule],
  controllers: [IdentityController],
  providers: [
    IdentityService,
    {
      provide: IdentitySource,
      inject: [ConfigService, Database, SampleState],
      useFactory: (
        config: ConfigService,
        database: Database,
        state: SampleState,
      ): IdentitySource => {
        const driver =
          config.get<string>('ORDER_DATA_DRIVER')?.trim() ||
          (production() ? 'none' : 'memory');
        if (driver === 'database' && database.available) {
          return new DbIdentity(database);
        }
        if (driver === 'memory' && !production()) {
          return new MemoryIdentity(loadAccountSeed(config), state);
        }
        // Unknown values and memory-in-production are refused by OrdersModule.
        return new NoIdentitySource();
      },
    },
  ],
})
export class IdentityModule {}
