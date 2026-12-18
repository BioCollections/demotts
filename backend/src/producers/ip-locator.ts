import { Logger } from '@nestjs/common';
import { isIP } from 'net';
import type { IpLocation } from './producer';

/*
 * Where a producer is searching from. The classic search (jsonpdash.asp
 * 41-113) looks up every address it has not seen for the account and, unless
 * the account is allowed anywhere (users.globalip), disables it when the
 * address is outside the United States, Canada and Puerto Rico.
 */

/** ISO codes of where producers may search from. */
export const ALLOWED_COUNTRIES: readonly string[] = ['US', 'CA', 'PR'];

export interface LocatedAddress extends IpLocation {
  /** Two-letter country code, upper case. */
  countryCode: string;
}

export abstract class IpLocator {
  /** False when addresses are not looked up: the country rule is then off. */
  abstract readonly available: boolean;
  /** Null when the lookup did not answer; the search then carries on, as in classic. */
  abstract locate(ip: string): Promise<LocatedAddress | null>;
}

export class NoIpLocator extends IpLocator {
  readonly available = false;
  locate(): Promise<null> {
    return Promise.resolve(null);
  }
}

/** Addresses that are not on the public internet, which no service can place. */
export function isPrivateAddress(ip: string): boolean {
  const address = ip.replace(/^::ffff:/i, '');
  const version = isIP(address);
  if (version === 0) return true;
  if (version === 6) {
    const lower = address.toLowerCase();
    return (
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80')
    );
  }
  const [a, b] = address.split('.').map(Number);
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

interface IpstackAnswer {
  ip?: unknown;
  country_code?: unknown;
  country_name?: unknown;
  region_name?: unknown;
  city?: unknown;
  zip?: unknown;
  latitude?: unknown;
  longitude?: unknown;
}

const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

const TIMEOUT_MS = 5_000;

export type Fetcher = typeof fetch;

/** IP_LOCATOR=ipstack: the service the classic sites use. */
export class IpstackLocator extends IpLocator {
  readonly available = true;
  private readonly logger = new Logger('IpLocator');

  /** @param baseUrl e.g. https://api.ipstack.com (the free plan answers on http only) */
  constructor(
    private readonly baseUrl: string,
    private readonly accessKey: string,
    private readonly fetcher: Fetcher = fetch,
  ) {
    super();
  }

  async locate(ip: string): Promise<LocatedAddress | null> {
    if (isIP(ip) === 0) return null;
    try {
      const response = await this.fetcher(
        `${this.baseUrl}/${encodeURIComponent(ip)}?access_key=${encodeURIComponent(this.accessKey)}`,
        { signal: AbortSignal.timeout(TIMEOUT_MS) },
      );
      if (!response.ok) {
        this.logger.warn(`Lookup answered ${response.status}`);
        return null;
      }
      const answer = (await response.json()) as IpstackAnswer;
      const countryCode = text(answer.country_code).toUpperCase();
      // An error from the service arrives as 200 without a country.
      if (!countryCode) return null;
      return {
        ip: text(answer.ip) || ip,
        countryCode,
        country: text(answer.country_name),
        region: text(answer.region_name),
        city: text(answer.city),
        postalCode: text(answer.zip),
        latitude: text(answer.latitude),
        longitude: text(answer.longitude),
      };
    } catch (error) {
      // The key is part of the address: log the reason, never the request.
      this.logger.warn(
        `Lookup failed: ${error instanceof Error ? error.name : 'error'}`,
      );
      return null;
    }
  }
}
