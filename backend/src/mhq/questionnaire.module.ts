import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClassicBridgeModule } from '../classic/classic-bridge.module';
import { loadAccountSeed } from '../common/account-seed';
import { SampleState } from '../common/sample-state';
import { DashboardModule } from '../dashboard/dashboard.module';
import { Database } from '../db/database';
import { OrdersModule } from '../orders/orders.module';
import { DbQuestionnaire } from './db-questionnaire';
import { MemoryQuestionnaire } from './memory-questionnaire';
import { NoQuestionnaireSource, QuestionnaireSource } from './questionnaire';
import { QuestionnaireController } from './questionnaire.controller';
import { QuestionnaireService } from './questionnaire.service';

const production = () => process.env.NODE_ENV === 'production';

/**
 * The questions and the answers on file are read from the same place as
 * ordering (ORDER_DATA_DRIVER). Saving goes through the classic site
 * (classic/bridge-settings.ts), which also files the PDF and the attachment.
 */
@Module({
  imports: [ClassicBridgeModule, DashboardModule, OrdersModule],
  controllers: [QuestionnaireController],
  providers: [
    QuestionnaireService,
    {
      provide: QuestionnaireSource,
      inject: [ConfigService, Database, SampleState],
      useFactory: (
        config: ConfigService,
        database: Database,
        state: SampleState,
      ): QuestionnaireSource => {
        const driver =
          config.get<string>('ORDER_DATA_DRIVER')?.trim() ||
          (production() ? 'none' : 'memory');
        if (driver === 'database' && database.available) {
          return new DbQuestionnaire(database);
        }
        if (driver === 'memory' && !production()) {
          return new MemoryQuestionnaire(
            loadAccountSeed(config).questionnaire,
            state,
          );
        }
        // Unknown values and memory-in-production are refused by OrdersModule.
        return new NoQuestionnaireSource();
      },
    },
  ],
})
export class QuestionnaireModule {}
