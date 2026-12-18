import type { ConfigService } from '@nestjs/config';
import { bridgeSettings } from './bridge-settings';

const config = (values: Record<string, string>) =>
  ({ get: (name: string) => values[name] }) as unknown as ConfigService;

const CLASSIC = {
  CLASSIC_BRIDGE_DRIVER: 'classic',
  CLASSIC_BRIDGE_KEY: 'k'.repeat(32),
  CLASSIC_BRIDGE_TTS_URL: 'https://classic.example.com/publicsites/',
};

describe('bridgeSettings: CLASSIC_BRIDGE_ADDRESS', () => {
  it('uses plain fetch when no address is set', () => {
    const settings = bridgeSettings(config(CLASSIC));
    expect(settings.fetcher).toBe(fetch);
    expect(settings.urls.tts).toBe(
      'https://classic.example.com/publicsites',
    );
  });

  it('pins the calls to the address, keeping the URLs', () => {
    const settings = bridgeSettings(
      config({ ...CLASSIC, CLASSIC_BRIDGE_ADDRESS: '198.51.100.20' }),
    );
    expect(settings.fetcher).not.toBe(fetch);
    expect(settings.urls.tts).toBe(
      'https://classic.example.com/publicsites',
    );
  });

  it('refuses something that is not an IP address', () => {
    expect(() =>
      bridgeSettings(
        config({ ...CLASSIC, CLASSIC_BRIDGE_ADDRESS: 'classic-server' }),
      ),
    ).toThrow('CLASSIC_BRIDGE_ADDRESS must be an IP address');
  });
});
