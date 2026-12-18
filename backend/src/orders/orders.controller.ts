import {
  Body,
  Controller,
  Get,
  HttpCode,
  Ip,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentSession } from '../auth/session.guard';
import type { SessionRecord } from '../auth/session.types';
import { CurrentSite } from '../site/site.guard';
import type { Site } from '../site/sites';
import {
  ApplePaySessionDto,
  AvailabilityQueryDto,
  PlaceOrderDto,
  SelectionDto,
} from './dto/order.dto';
import { OrdersService } from './orders.service';

/** Ordering a test. Every route needs a signed-in talent (SessionGuard is global). */
@Controller('order')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get('options')
  options(@CurrentSite() site: Site, @CurrentSession() session: SessionRecord) {
    return this.orders.options(site, session.user);
  }

  @Get('facilities/:id/availability')
  availability(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: AvailabilityQueryDto,
  ) {
    return this.orders.availability(
      site,
      session.user,
      id,
      query.from,
      query.days,
      query.producerCode === '1',
    );
  }

  @Post('quote')
  @HttpCode(200)
  quote(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() selection: SelectionDto,
  ) {
    return this.orders.quote(site, session.user, selection);
  }

  @Post()
  place(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() dto: PlaceOrderDto,
    @Ip() ip: string,
  ) {
    return this.orders.place(site, session.user, dto, ip);
  }

  /** Apple Pay's merchant validation, asked for by the sheet as it opens. */
  @Post('apple-pay/session')
  @HttpCode(200)
  applePaySession(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() dto: ApplePaySessionDto,
  ) {
    return this.orders.applePaySession(site, session.user, dto.validationUrl);
  }

  @Get('history')
  list(@CurrentSite() site: Site, @CurrentSession() session: SessionRecord) {
    return this.orders.list(site, session.user);
  }

  @Get(':id')
  get(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.orders.get(site, session.user, id);
  }
}
