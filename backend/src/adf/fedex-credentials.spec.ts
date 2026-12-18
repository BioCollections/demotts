import type { ConfigService } from '@nestjs/config';
import type { FacilityData, Profile } from './data';
import { FacilityFiles, LabelFailure } from './files';

function files(
  env: Record<string, string>,
  branch: { key: string; secret: string; account: string } | null,
) {
  const config = { get: (name: string) => env[name] } as ConfigService;
  const data = {
    sample: false,
    isSaturday: () => false,
    fedexCredentials: jest.fn().mockResolvedValue(branch),
  };
  return {
    data,
    files: new FacilityFiles(config, data as unknown as FacilityData),
  };
}

describe('FedEx credentials', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue({ ok: false });
    global.fetch = fetchMock;
  });

  it('live labels sign in with the classic branch 3 key and secret', async () => {
    const { files: f, data } = files(
      { ADF_FEDEX_MODE: 'live', ADF_FEDEX_SANDBOX_KEY: 'ignored' },
      { key: 'branch-key', secret: 'branch-secret', account: '399200288' },
    );
    await expect(f.label({} as Profile, 468, false)).rejects.toBeInstanceOf(
      LabelFailure,
    );
    expect(data.fedexCredentials).toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://apis.fedex.com/oauth/token');
    const body = init.body as URLSearchParams;
    expect(body.get('client_id')).toBe('branch-key');
    expect(body.get('client_secret')).toBe('branch-secret');
  });

  it('refuses to ship when branch 3 has no credentials', async () => {
    const { files: f } = files({ ADF_FEDEX_MODE: 'live' }, null);
    await expect(f.label({} as Profile, 468, false)).rejects.toThrow(
      'Shipping is not configured.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sandbox uses the sandbox keys, never the live branch ones', async () => {
    const { files: f, data } = files(
      {
        ADF_FEDEX_MODE: 'sandbox',
        ADF_FEDEX_SANDBOX_KEY: 'sk',
        ADF_FEDEX_SANDBOX_SECRET: 'ss',
        ADF_FEDEX_SANDBOX_ACCOUNT: '1',
      },
      { key: 'branch-key', secret: 'branch-secret', account: '2' },
    );
    await expect(f.label({} as Profile, 468, false)).rejects.toBeInstanceOf(
      LabelFailure,
    );
    expect(data.fedexCredentials).not.toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://apis-sandbox.fedex.com/oauth/token');
    expect((init.body as URLSearchParams).get('client_id')).toBe('sk');
  });
});
