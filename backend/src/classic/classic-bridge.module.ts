import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { loadAccountSeed } from '../common/account-seed';
import { todayIn } from '../common/dates';
import { SampleState } from '../common/sample-state';
import {
  ClassicReportBridge,
  NoReportBridge,
  ReportBridge,
  SampleReportBridge,
} from '../dashboard/report-bridge';
import {
  AccountBridge,
  ClassicAccountBridge,
  NoAccountBridge,
} from './account-bridge';
import { bridgeSettings, type BridgeSettings } from './bridge-settings';
import { SampleAccountBridge } from './sample-account-bridge';

const SETTINGS = Symbol('BridgeSettings');

/** Everything that asks the classic sites for something (bridge-settings.ts). */
@Module({
  providers: [
    {
      provide: SETTINGS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => bridgeSettings(config),
    },
    {
      provide: ReportBridge,
      inject: [SETTINGS],
      useFactory: ({
        driver,
        urls,
        key,
        fetcher,
      }: BridgeSettings): ReportBridge => {
        if (driver === 'classic') {
          return new ClassicReportBridge(urls, key, fetcher);
        }
        return driver === 'sample'
          ? new SampleReportBridge()
          : new NoReportBridge();
      },
    },
    {
      provide: AccountBridge,
      inject: [SETTINGS, ConfigService, SampleState],
      useFactory: (
        { driver, urls, key, fetcher }: BridgeSettings,
        config: ConfigService,
        state: SampleState,
      ): AccountBridge => {
        if (driver === 'classic') {
          return new ClassicAccountBridge(urls, key, fetcher);
        }
        if (driver === 'none') return new NoAccountBridge();
        const timeZone =
          config.get<string>('BUSINESS_TIME_ZONE')?.trim() ||
          'America/New_York';
        return new SampleAccountBridge(
          state,
          loadAccountSeed(config).pictures,
          () => todayIn(timeZone),
        );
      },
    },
  ],
  exports: [ReportBridge, AccountBridge],
})
export class ClassicBridgeModule {}
