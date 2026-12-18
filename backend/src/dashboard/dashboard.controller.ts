import {
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  StreamableFile,
} from '@nestjs/common';
import { CurrentSession } from '../auth/session.guard';
import type { SessionRecord } from '../auth/session.types';
import { CurrentSite } from '../site/site.guard';
import type { Site } from '../site/sites';
import { DashboardService } from './dashboard.service';

const pdf = (bytes: Buffer, name: string) =>
  new StreamableFile(bytes, {
    type: 'application/pdf',
    disposition: `inline; filename="${name}"`,
    length: bytes.length,
  });

/**
 * The talent's dashboard (classic tdash.asp). Every route needs a signed-in
 * talent (SessionGuard is global), and every route works on that person
 * only: the account never comes from the request.
 */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  view(@CurrentSite() site: Site, @CurrentSession() session: SessionRecord) {
    return this.dashboard.view(site, session.user);
  }

  @Post('phi-authorization')
  @HttpCode(200)
  authorizePhi(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
  ) {
    return this.dashboard.authorizePhi(site, session.user);
  }

  @Get('results/:id/report')
  @Header('Cache-Control', 'private, no-store')
  async resultsReport(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return pdf(
      await this.dashboard.resultsReport(site, session.user, id),
      `Results CT-${id}.pdf`,
    );
  }

  @Get('status-report')
  @Header('Cache-Control', 'private, no-store')
  async statusReport(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
  ) {
    return pdf(
      await this.dashboard.statusReport(site, session.user),
      'Status Report.pdf',
    );
  }
}
