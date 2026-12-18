import {
  BadRequestException,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import type { SessionRecord } from '../auth/session.types';
import { isSiteId, Sites, type Site } from './sites';

/** Header each site's frontend stamps on the API calls it forwards. */
export const SITE_HEADER = 'x-site';

export type SiteRequest = Request & { site?: Site; session?: SessionRecord };

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Registered globally. Works out which site a request is for and refuses
 * writes a browser sends from anywhere but that site.
 *
 * The site is not a security boundary on its own (anyone can open either
 * site), it selects cookie name, allowed account kinds and link domains. A
 * session is bound to the site it was started on by SessionGuard.
 */
@Injectable()
export class SiteGuard implements CanActivate {
  constructor(private readonly sites: Sites) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<SiteRequest>();
    const header = request.headers[SITE_HEADER];
    const safe = SAFE_METHODS.has(request.method);

    if (header === undefined) {
      // Health checks and the like. Anything that changes state needs a site.
      if (safe) return true;
      throw new BadRequestException({
        code: 'NO_SITE',
        message: 'Missing site',
      });
    }
    if (!isSiteId(header)) {
      throw new BadRequestException({
        code: 'NO_SITE',
        message: 'Unknown site',
      });
    }
    const site = this.sites.get(header);
    request.site = site;

    // CSRF: browsers send Origin on every cross-site write. A write whose
    // Origin is not this site's is refused. No Origin means a non-browser
    // client, which has no ambient cookies to abuse.
    const origin = request.headers.origin;
    if (!safe && origin !== undefined && !site.origins.includes(origin)) {
      throw new ForbiddenException({
        code: 'BAD_ORIGIN',
        message: 'Request not allowed from this origin',
      });
    }
    return true;
  }
}

/** The site the request is for. 400 when the caller did not say. */
export const CurrentSite = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Site => {
    const { site } = context.switchToHttp().getRequest<SiteRequest>();
    if (!site) {
      throw new BadRequestException({
        code: 'NO_SITE',
        message: 'Missing site',
      });
    }
    return site;
  },
);
