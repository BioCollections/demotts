import { Global, Module } from '@nestjs/common';
import { Database, NoDatabase } from './database';

/** Kept so code that compares against it still compiles; nothing connects to it. */
export const PRODUCTION_DATABASE = 'dpmss';

/**
 * Demo build: there is no database driver at all. The SQL Server client has
 * been removed from this copy, so every DB_* setting is ignored and every
 * data source runs on the sample files (dev-*.json). Drivers that would need
 * a database refuse to start.
 */
@Global()
@Module({
  providers: [{ provide: Database, useFactory: () => new NoDatabase() }],
  exports: [Database],
})
export class DatabaseModule {}
