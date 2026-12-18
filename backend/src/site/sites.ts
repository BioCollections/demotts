import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const SITE_IDS = ['tts', 'ikms'] as const;
export type SiteId = (typeof SITE_IDS)[number];
export const isSiteId = (value: unknown): value is SiteId =>
  SITE_IDS.includes(value as SiteId);

/**
 * Who can sign in. `talent` and `crew` are donor records (classic `dp`, split
 * by `ttscrew`), `producer` is a producer/agent user (`vproducer`), `facility`
 * a draw facility (`vctfac`). An iKnowMyStatus "customer" is the same donor
 * record as a TTS talent, so it signs in as `talent`.
 */
export const ACCOUNT_KINDS = [
  'talent',
  'crew',
  'producer',
  'facility',
] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export interface Site {
  id: SiteId;
  name: string;
  /** Account kinds this site lets sign in; the first is the default. */
  loginKinds: readonly AccountKind[];
  /** Per site, because on localhost both sites share one cookie jar. */
  sessionCookie: string;
  /** Origins the site is served from. The first is used in emailed links. */
  origins: readonly string[];
}

const list = (value: string | undefined, fallback: string) =>
  (value?.trim() || fallback)
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

@Injectable()
export class Sites {
  private readonly sites: Record<SiteId, Site>;

  constructor(config: ConfigService) {
    this.sites = {
      tts: {
        id: 'tts',
        name: 'Talent Testing Service',
        // Demo: crew sign-in is left out; there is no crew dashboard yet.
        loginKinds: ['talent', 'producer', 'facility'],
        sessionCookie: 'tts_session',
        origins: list(
          config.get<string>('TTS_ORIGINS'),
          'http://localhost:3021,https://localhost:3021',
        ),
      },
      ikms: {
        id: 'ikms',
        name: 'iKnowMyStatus',
        loginKinds: ['talent'],
        sessionCookie: 'ikms_session',
        origins: list(
          config.get<string>('IKMS_ORIGINS'),
          'http://localhost:3022,https://localhost:3022',
        ),
      },
    };
  }

  get(id: SiteId): Site {
    return this.sites[id];
  }

  /** Absolute URL on the site, for links in emails. */
  url(id: SiteId, path: string): string {
    return `${this.sites[id].origins[0]}${path}`;
  }
}
