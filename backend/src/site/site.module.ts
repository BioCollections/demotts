import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { SiteGuard } from './site.guard';
import { Sites } from './sites';

@Global()
@Module({
  providers: [Sites, { provide: APP_GUARD, useClass: SiteGuard }],
  exports: [Sites],
})
export class SiteModule {}
