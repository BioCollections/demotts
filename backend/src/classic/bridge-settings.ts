import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { SiteId } from '../site/sites';
import { pinnedFetch } from './pinned-fetch';

/*
 * Some things the classic sites do cannot move here yet, because they need
 * what only the classic server has: Crystal Reports, the ID reader, and the
 * attachment folders the staff screens read. For those this backend calls
 * small pages added to each classic site ("the bridge"), in the
 * dpmss-classic repository under wwwroot_tts/publicsites and
 * wwwroot_ikms/publicsites. They answer only to a caller that sends the
 * shared key (bridgeauth.inc), and the person's id sent to them always comes
 * from this backend's session, never from the browser.
 *
 * CLASSIC_BRIDGE_DRIVER
 *   classic  the pages in the classic sites. Needs CLASSIC_BRIDGE_KEY (the
 *            key in the classic server's key file, 32 characters or more)
 *            and CLASSIC_BRIDGE_TTS_URL and/or CLASSIC_BRIDGE_IKMS_URL.
 *   sample   stand-ins that keep everything in memory (default with sample
 *            data, refused in production)
 *   none     nothing that needs the classic server works; the pages say so
 *            (default in production and with the database)
 *
 * CLASSIC_BRIDGE_ADDRESS (optional, with classic): the classic server's IP
 * address. The bridge then connects there whatever the URLs' names resolve
 * to, and still checks the certificate for those names (pinned-fetch.ts).
 * Needed once the public names lead somewhere else: the new sites, or a
 * maintenance page.
 */
export interface BridgeSettings {
  driver: 'classic' | 'sample' | 'none';
  /** Per site, the folder the bridge pages are in. */
  urls: Record<SiteId, string | null>;
  key: string;
  /** How to call the classic server: plain fetch, or pinned to an address. */
  fetcher: typeof fetch;
}

const KEY_LENGTH = 32;
const production = () => process.env.NODE_ENV === 'production';

/** The folder of the bridge pages on a classic site, checked at start. */
function bridgeUrl(config: ConfigService, name: string): string | null {
  const value = config.get<string>(name)?.trim();
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${name} must be an http or https address`);
  }
  // The key, the reports and the uploads travel on this connection.
  if (production() && url.protocol !== 'https:') {
    throw new Error(`${name} must be https in production`);
  }
  if (url.search || url.hash || url.username || url.password) {
    throw new Error(`${name} must be a plain address, without ? or sign-in`);
  }
  return url.toString().replace(/\/+$/, '');
}

export function bridgeSettings(config: ConfigService): BridgeSettings {
  const none = { tts: null, ikms: null };
  const sampleData =
    (config.get<string>('ORDER_DATA_DRIVER')?.trim() ||
      (production() ? 'none' : 'memory')) === 'memory';
  const driver =
    config.get<string>('CLASSIC_BRIDGE_DRIVER')?.trim() ||
    (sampleData && !production() ? 'sample' : 'none');
  if (driver === 'none') return { driver, urls: none, key: '', fetcher: fetch };
  if (driver === 'sample') {
    if (production()) {
      throw new Error(
        'CLASSIC_BRIDGE_DRIVER=sample serves stand-ins and cannot run in production',
      );
    }
    return { driver, urls: none, key: '', fetcher: fetch };
  }
  if (driver !== 'classic') {
    throw new Error(`Unknown CLASSIC_BRIDGE_DRIVER "${driver}"`);
  }
  const key = config.get<string>('CLASSIC_BRIDGE_KEY')?.trim() ?? '';
  if (key.length < KEY_LENGTH) {
    throw new Error(
      `CLASSIC_BRIDGE_DRIVER=classic needs CLASSIC_BRIDGE_KEY, ${KEY_LENGTH} characters or more`,
    );
  }
  const urls: Record<SiteId, string | null> = {
    tts: bridgeUrl(config, 'CLASSIC_BRIDGE_TTS_URL'),
    ikms: bridgeUrl(config, 'CLASSIC_BRIDGE_IKMS_URL'),
  };
  if (!urls.tts && !urls.ikms) {
    throw new Error(
      'CLASSIC_BRIDGE_DRIVER=classic needs CLASSIC_BRIDGE_TTS_URL or CLASSIC_BRIDGE_IKMS_URL',
    );
  }
  const logger = new Logger('ClassicBridge');
  for (const site of ['tts', 'ikms'] as const) {
    if (!urls[site]) logger.warn(`No classic bridge URL for ${site}`);
  }
  const address = config.get<string>('CLASSIC_BRIDGE_ADDRESS')?.trim() ?? '';
  if (!address) return { driver, urls, key, fetcher: fetch };
  let fetcher: typeof fetch;
  try {
    fetcher = pinnedFetch(address);
  } catch {
    throw new Error('CLASSIC_BRIDGE_ADDRESS must be an IP address');
  }
  logger.log(`Classic bridge calls go to ${address}`);
  return { driver, urls, key, fetcher };
}
