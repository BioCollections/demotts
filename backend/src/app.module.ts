import { Module } from '@nestjs/common';
import { FacilityModule } from './adf/facility.module';
import { ConfigModule } from '@nestjs/config';
import { SampleStateModule } from './common/sample-state';
import { DatabaseModule } from './db/database.module';
import { ActivationModule } from './activation/activation.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { HealthController } from './health/health.controller';
import { IdentityModule } from './identity/identity.module';
import { QuestionnaireModule } from './mhq/questionnaire.module';
import { OrdersModule } from './orders/orders.module';
import { ProducersModule } from './producers/producers.module';
import { SiteModule } from './site/site.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // Demo build: no .env file is ever read, so connection settings left
      // in a copied .env.development / .env.production cannot come back.
      // The few settings the demo uses (PORT, TTS_ORIGINS, IKMS_ORIGINS,
      // TRUST_PROXY) come from the environment; see src/demo-env.ts.
      ignoreEnvFile: true,
    }),
    DatabaseModule,
    SampleStateModule,
    SiteModule,
    AuthModule,
    OrdersModule,
    DashboardModule,
    BillingModule,
    ProducersModule,
    FacilityModule,
    QuestionnaireModule,
    IdentityModule,
    ActivationModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
