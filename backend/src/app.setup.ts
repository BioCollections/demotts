import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { facilityTraffic } from './adf/traffic';

/** Everything main.ts and the end-to-end tests must set up the same way. */
export function configureApp(app: NestExpressApplication): void {
  // req.ip must be the browser's address (from X-Forwarded-For), not the
  // proxy's: sign-in limits and the audit trail use it. Only proxies matching
  // TRUST_PROXY are believed. Default: loopback and private ranges, which
  // covers each site's frontend container and Caddy. An empty TRUST_PROXY
  // means the default: Express rejects '' and would not start.
  app.set(
    'trust proxy',
    process.env.TRUST_PROXY?.trim() || 'loopback, linklocal, uniquelocal',
  );
  // Every answer is per person (sessions, results, PDFs): no browser or proxy
  // may keep a copy, so nothing is shown again from cache after logout. Routes
  // that already say so keep their own identical header.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });
  app.use('/api/facility', facilityTraffic());
  app.use(cookieParser());
  // All routes live under /api, which each site's frontend forwards here.
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  // No CORS: browsers only ever call their own site's /api, never this
  // server directly, so no cross-origin access is granted.
}
