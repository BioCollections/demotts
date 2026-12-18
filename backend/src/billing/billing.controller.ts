import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Ip,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { CurrentSession } from '../auth/session.guard';
import type { SessionRecord } from '../auth/session.types';
import { CurrentSite } from '../site/site.guard';
import type { Site } from '../site/sites';
import { BillingService } from './billing.service';
import {
  AcceptTermsDto,
  AddCardDto,
  CancelDto,
  JoinDto,
} from './dto/billing.dto';

/**
 * The talent's Billing page (classic membership.asp). It needs a signed-in
 * talent (SessionGuard is global) and shows and changes that person only:
 * the account never comes from the request.
 */
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  view(@CurrentSite() site: Site, @CurrentSession() session: SessionRecord) {
    return this.billing.view(site, session.user);
  }

  @Post('terms/accept')
  @HttpCode(200)
  acceptTerms(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() dto: AcceptTermsDto,
    @Ip() ip: string,
  ) {
    return this.billing.acceptTerms(site, session.user, dto.context, ip);
  }

  @Post('cards')
  addCard(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() dto: AddCardDto,
  ) {
    return this.billing.addCard(site, session.user, {
      token: dto.paymentToken,
      billing: dto.billing,
      last4: dto.last4,
    });
  }

  @Post('cards/:id/default')
  @HttpCode(200)
  setDefaultCard(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.billing.setDefaultCard(site, session.user, id);
  }

  @Delete('cards/:id')
  removeCard(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.billing.removeCard(site, session.user, id);
  }

  /** Joins a plan: the default card is charged for the first month. */
  @Post('membership')
  join(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() dto: JoinDto,
    @Ip() ip: string,
  ) {
    return this.billing.join(site, session.user, dto, ip);
  }

  /** Pays the failed renewal again with the default card. */
  @Post('membership/retry')
  @HttpCode(200)
  retry(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Ip() ip: string,
  ) {
    return this.billing.retry(site, session.user, ip);
  }

  @Post('membership/cancel')
  @HttpCode(200)
  cancel(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() dto: CancelDto,
  ) {
    return this.billing.cancel(site, session.user, dto);
  }
}
