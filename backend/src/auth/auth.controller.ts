import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { CurrentSite, type SiteRequest } from '../site/site.guard';
import type { Site } from '../site/sites';
import { AuthService, type RequestMeta } from './auth.service';
import {
  ForgotPasswordDto,
  LoginDto,
  ResetPasswordDto,
  ResetTokenDto,
} from './dto/auth.dto';
import { CurrentSession, Public, sessionCookie } from './session.guard';
import type { SessionRecord } from './session.types';
import { SignupService } from './signup.service';
import { PostalDto, SignupDto } from './dto/signup.dto';

const meta = (request: SiteRequest): RequestMeta => ({
  ip: request.ip ?? '',
  userAgent: request.headers['user-agent'] ?? '',
});

/**
 * No Max-Age: the cookie goes when the browser closes, as the classic session
 * cookie did. The server ends the session sooner (see SessionService).
 */
const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
});

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly registration: SignupService,
  ) {}

  @Public()
  @Get('signup/options')
  signupOptions(@CurrentSite() site: Site, @Req() request: SiteRequest) {
    return this.registration.options(site, meta(request).ip);
  }

  @Public()
  @Post('signup/postal')
  @HttpCode(200)
  postal(
    @CurrentSite() site: Site,
    @Body() dto: PostalDto,
    @Req() request: SiteRequest,
  ) {
    return this.registration.postal(site, meta(request).ip, dto);
  }

  @Public()
  @Post('signup')
  async signup(
    @CurrentSite() site: Site,
    @Body() dto: SignupDto,
    @Req() request: SiteRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { token, user } = await this.registration.signup(
      site,
      dto,
      meta(request),
    );
    response.cookie(site.sessionCookie, token, cookieOptions());
    return { user };
  }

  @Public()
  @Get('options')
  options(@CurrentSite() site: Site) {
    return this.auth.options(site);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @CurrentSite() site: Site,
    @Body() dto: LoginDto,
    @Req() request: SiteRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { token, user } = await this.auth.login(site, dto, meta(request));
    // Signing in on a browser that still holds a session ends that one on the
    // server too, instead of leaving it alive behind the replaced cookie.
    await this.auth.logout(sessionCookie(request));
    response.cookie(site.sessionCookie, token, cookieOptions());
    return { user };
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(
    @CurrentSite() site: Site,
    @Req() request: SiteRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.logout(sessionCookie(request));
    response.clearCookie(site.sessionCookie, cookieOptions());
    return { ok: true };
  }

  @Get('me')
  me(@CurrentSession() session: SessionRecord) {
    return { user: session.user };
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(200)
  async forgot(
    @CurrentSite() site: Site,
    @Body() dto: ForgotPasswordDto,
    @Req() request: SiteRequest,
  ) {
    await this.auth.forgotPassword(site, dto, meta(request));
    return { ok: true };
  }

  @Public()
  @Post('password/reset/check')
  @HttpCode(200)
  async checkReset(@CurrentSite() site: Site, @Body() dto: ResetTokenDto) {
    return { valid: await this.auth.resetTokenValid(site, dto.token) };
  }

  @Public()
  @Post('password/reset')
  @HttpCode(200)
  async reset(@CurrentSite() site: Site, @Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(site, dto);
    return { ok: true };
  }
}
