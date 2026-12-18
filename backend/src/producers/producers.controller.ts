import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Ip,
  Param,
  ParseIntPipe,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { CurrentSession } from '../auth/session.guard';
import type { SessionRecord } from '../auth/session.types';
import { ApplePaySessionDto } from '../orders/dto/order.dto';
import { CurrentSite } from '../site/site.guard';
import type { Site } from '../site/sites';
import {
  BuyCreditsDto,
  ReportScheduleDto,
  SearchQueryDto,
} from './dto/producer.dto';
import { ProducersService } from './producers.service';

const pdf = (bytes: Buffer, name: string) =>
  new StreamableFile(bytes, {
    type: 'application/pdf',
    disposition: `inline; filename="${name}"`,
    length: bytes.length,
  });

/**
 * The Producer/Agent dashboard (classic pdash.asp and the pages it links
 * to). Every route needs a signed-in producer (SessionGuard is global), and
 * the producer never comes from the request. Everything here is about other
 * people's health information, so nothing is cached.
 */
@Controller('producer')
export class ProducersController {
  constructor(private readonly producers: ProducersService) {}

  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  view(@CurrentSession() session: SessionRecord) {
    return this.producers.view(session.user);
  }

  @Get('search')
  @Header('Cache-Control', 'private, no-store')
  search(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Query() query: SearchQueryDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
    @Headers('referer') referer?: string,
  ) {
    return this.producers.search(site, session.user, query.q, {
      ip,
      userAgent: userAgent ?? '',
      referer: referer ?? '',
    });
  }

  @Get('talents/:id')
  @Header('Cache-Control', 'private, no-store')
  talent(
    @CurrentSession() session: SessionRecord,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.producers.talent(session.user, id);
  }

  @Get('talents/:id/status-report')
  @Header('Cache-Control', 'private, no-store')
  async statusReport(
    @CurrentSession() session: SessionRecord,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return pdf(
      await this.producers.statusReport(session.user, id),
      `Talent Status Report ${id}.pdf`,
    );
  }

  @Get('talents/:id/results/:orderId/report')
  @Header('Cache-Control', 'private, no-store')
  async resultsReport(
    @CurrentSession() session: SessionRecord,
    @Param('id', ParseIntPipe) id: number,
    @Param('orderId', ParseIntPipe) orderId: number,
  ) {
    return pdf(
      await this.producers.resultsReport(session.user, id, orderId),
      `Results CT-${orderId}.pdf`,
    );
  }

  /* ---- Testing credits ---- */

  @Get('credits')
  @Header('Cache-Control', 'private, no-store')
  credits(@CurrentSite() site: Site, @CurrentSession() session: SessionRecord) {
    return this.producers.credits(site, session.user);
  }

  @Get('credits/options')
  @Header('Cache-Control', 'private, no-store')
  creditOptions(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
  ) {
    return this.producers.creditOptions(site, session.user);
  }

  @Post('credits')
  buyCredits(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() dto: BuyCreditsDto,
    @Ip() ip: string,
  ) {
    return this.producers.buyCredits(site, session.user, dto, ip);
  }

  /** Apple Pay's merchant validation, asked for by the sheet as it opens. */
  @Post('credits/apple-pay/session')
  @HttpCode(200)
  applePaySession(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() dto: ApplePaySessionDto,
  ) {
    return this.producers.applePaySession(
      site,
      session.user,
      dto.validationUrl,
    );
  }

  @Get('tests-ordered')
  @Header('Cache-Control', 'private, no-store')
  testsOrdered(@CurrentSession() session: SessionRecord) {
    return this.producers.testsOrdered(session.user);
  }

  /* ---- The agency's talents ---- */

  @Get('agency')
  @Header('Cache-Control', 'private, no-store')
  agency(@CurrentSession() session: SessionRecord) {
    return this.producers.agency(session.user);
  }

  @Get('agency/queue')
  @Header('Cache-Control', 'private, no-store')
  agencyQueue(@CurrentSession() session: SessionRecord) {
    return this.producers.agencyQueue(session.user);
  }

  /** POST, like every change here: the frontend's helper only posts. */
  @Post('agency/talents/:id/remove')
  @HttpCode(200)
  removeFromAgency(
    @CurrentSession() session: SessionRecord,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.producers.removeFromAgency(session.user, id);
  }

  @Get('report-schedule')
  @Header('Cache-Control', 'private, no-store')
  reportSchedule(@CurrentSession() session: SessionRecord) {
    return this.producers.reportSchedule(session.user);
  }

  @Post('report-schedule')
  @HttpCode(200)
  setReportSchedule(
    @CurrentSession() session: SessionRecord,
    @Body() dto: ReportScheduleDto,
  ) {
    return this.producers.setReportSchedule(session.user, dto.days);
  }
}
