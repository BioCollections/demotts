import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { AccountsModule } from '../accounts/accounts.module';
import { MailModule } from '../mail/mail.module';
import { AttemptLimiter } from './attempt-limiter';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SignupService } from './signup.service';
import {
  CaptchaVerifier,
  NoCaptchaVerifier,
  RecaptchaVerifier,
} from './captcha';
import { Database } from '../db/database';
import { DbLoginAudit } from './db-login-audit';
import { LogLoginAudit, LoginAudit } from './login-audit';
import { MemoryResetTokenStore, ResetTokenStore } from './reset-tokens';
import { SessionGuard } from './session.guard';
import { SessionService } from './session.service';
import { MemorySessionStore, SessionStore } from './session.types';

@Module({
  imports: [AccountsModule, MailModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    SignupService,
    SessionService,
    AttemptLimiter,
    { provide: SessionStore, useClass: MemorySessionStore },
    { provide: ResetTokenStore, useClass: MemoryResetTokenStore },
    {
      // Sign-in attempts go to the classic ttslogin table when accounts come
      // from the database and it is writable; otherwise to the log.
      provide: LoginAudit,
      inject: [ConfigService, Database],
      useFactory: (config: ConfigService, database: Database): LoginAudit =>
        database.available &&
        config.get<string>('ACCOUNTS_DRIVER')?.trim() === 'database'
          ? new DbLoginAudit(
              database,
              config.get<string>('BUSINESS_TIME_ZONE')?.trim() ||
                'America/New_York',
            )
          : new LogLoginAudit(),
    },
    {
      // CAPTCHA_PROVIDER: `none` (default) or `recaptcha` with RECAPTCHA_SECRET.
      provide: CaptchaVerifier,
      inject: [ConfigService],
      useFactory: (config: ConfigService): CaptchaVerifier => {
        const provider =
          config.get<string>('CAPTCHA_PROVIDER')?.trim() || 'none';
        if (provider === 'none') return new NoCaptchaVerifier();
        if (provider === 'recaptcha') {
          const secret = config.get<string>('RECAPTCHA_SECRET')?.trim();
          if (!secret) {
            throw new Error(
              'CAPTCHA_PROVIDER=recaptcha needs RECAPTCHA_SECRET',
            );
          }
          return new RecaptchaVerifier(secret);
        }
        throw new Error(`Unknown CAPTCHA_PROVIDER "${provider}"`);
      },
    },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  // The producer dashboard ends a producer's sessions when it disables them.
  exports: [SessionService, ResetTokenStore, AttemptLimiter],
})
export class AuthModule {}
