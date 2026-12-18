import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Database } from '../db/database';
import { AccountDirectory } from './account-directory';
import { DbAccountDirectory } from './db-account-directory';
import { MemoryAccountDirectory } from './memory-account-directory';
import { UnavailableAccountDirectory } from './unavailable-account-directory';

/**
 * ACCOUNTS_DRIVER picks the account source:
 *   database  the DPMSS database (dp, vproducer, vctfac); needs DB_HOST
 *   memory    fake accounts from DEV_ACCOUNTS_FILE (default outside production)
 *   none      no accounts, sign-in answers 503 (default in production)
 */
@Module({
  providers: [
    {
      provide: AccountDirectory,
      inject: [ConfigService, Database],
      useFactory: (
        config: ConfigService,
        database: Database,
      ): AccountDirectory => {
        const production = process.env.NODE_ENV === 'production';
        const driver =
          config.get<string>('ACCOUNTS_DRIVER')?.trim() ||
          (production ? 'none' : 'memory');
        if (driver === 'none') return new UnavailableAccountDirectory();
        if (driver === 'database') {
          if (!database.available) {
            throw new Error('ACCOUNTS_DRIVER=database needs DB_HOST');
          }
          return new DbAccountDirectory(
            database,
            config.get('ADF_PASSWORD_CUTOVER') === 'on',
            config.get<string>('PASSWORD_REHASH')?.trim() === 'on',
          );
        }
        if (driver === 'memory') {
          if (production) {
            throw new Error(
              'ACCOUNTS_DRIVER=memory serves fake accounts and cannot run in production',
            );
          }
          return MemoryAccountDirectory.fromFile(
            config.get<string>('DEV_ACCOUNTS_FILE')?.trim() ||
              'dev-accounts.json',
          );
        }
        throw new Error(`Unknown ACCOUNTS_DRIVER "${driver}"`);
      },
    },
  ],
  exports: [AccountDirectory],
})
export class AccountsModule {}
