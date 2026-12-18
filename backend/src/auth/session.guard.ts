import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { SiteRequest } from '../site/site.guard';
import { SessionService } from './session.service';
import type { SessionRecord } from './session.types';

const IS_PUBLIC_KEY = 'isPublic';
/** Opt a route out of the global SessionGuard. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const sessionCookie = (request: SiteRequest): string | undefined =>
  request.site &&
  (request.cookies as Record<string, string> | undefined)?.[
    request.site.sessionCookie
  ];

/**
 * Registered globally: every route needs a live session on the request's site
 * unless it is marked @Public(). New routes are private by default.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<SiteRequest>();
    const session =
      request.site &&
      (await this.sessions.resolve(request.site, sessionCookie(request)));
    if (!session) {
      throw new UnauthorizedException({
        code: 'NOT_SIGNED_IN',
        message: 'Not signed in',
      });
    }
    request.session = session;
    return true;
  }
}

/** The signed-in session. Only on routes SessionGuard protects. */
export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): SessionRecord =>
    context.switchToHttp().getRequest<SiteRequest>().session as SessionRecord,
);
