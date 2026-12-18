import { Body, Controller, Get, Header, HttpCode, Post } from '@nestjs/common';
import { IsIn, IsString, Matches, MaxLength } from 'class-validator';
import { CurrentSession } from '../auth/session.guard';
import type { SessionRecord } from '../auth/session.types';
import { CurrentSite } from '../site/site.guard';
import type { Site } from '../site/sites';
import {
  ActivationService,
  type ActivationChannel,
} from './activation.service';

export class SendCodeDto {
  @IsIn(['email', 'phone'], { message: 'Choose email or text message.' })
  channel!: ActivationChannel;
}

export class ConfirmCodeDto {
  @IsString()
  @MaxLength(20)
  @Matches(/^\s*[A-Za-z0-9](\s*[A-Za-z0-9]){3,9}\s*$/, {
    message: 'Enter the code we sent you.',
  })
  code!: string;
}

/**
 * Activating the signed-in talent's (IKMS: customer's) account, classic
 * accact.asp. The account never comes from the request.
 */
@Controller('account/activation')
export class ActivationController {
  constructor(private readonly activation: ActivationService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  status(@CurrentSession() session: SessionRecord) {
    return this.activation.status(session.user);
  }

  @Post('send')
  @HttpCode(200)
  send(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() body: SendCodeDto,
  ) {
    return this.activation.send(site, session.user, body.channel);
  }

  @Post('confirm')
  @HttpCode(200)
  confirm(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() body: ConfirmCodeDto,
  ) {
    return this.activation.confirm(site, session.user, body.code);
  }
}
