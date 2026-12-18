import { createServer, type IncomingMessage, type Server } from 'http';
import type { AddressInfo } from 'net';
import { pinnedFetch } from './pinned-fetch';

describe('pinnedFetch', () => {
  let server: Server;
  let port: number;
  const seen: { method?: string; host?: string; key?: string; body: string }[] =
    [];

  beforeAll(async () => {
    server = createServer((request: IncomingMessage, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        seen.push({
          method: request.method,
          host: request.headers.host,
          key: request.headers['x-bridge-key'] as string | undefined,
          body: Buffer.concat(chunks).toString(),
        });
        if (request.url === '/moved') {
          response.writeHead(302, { location: '/login.asp' }).end();
        } else if (request.url === '/slow') {
          setTimeout(() => response.end('late'), 500);
        } else if (request.url === '/empty') {
          response.writeHead(204).end();
        } else {
          response
            .writeHead(404, { 'content-type': 'text/plain' })
            .end('no picture');
        }
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  // The name does not exist: only the pinned address can answer.
  const url = (path: string) => `http://classic.invalid:${port}${path}`;

  it('connects to the address and keeps the name, method, headers and body', async () => {
    const response = await pinnedFetch('127.0.0.1')(url('/picture.asp'), {
      method: 'POST',
      headers: { 'x-bridge-key': 'k', 'content-type': 'text/plain' },
      body: new Uint8Array(Buffer.from('iddp=1')),
    });
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('no picture');
    expect(seen.at(-1)).toEqual({
      method: 'POST',
      host: `classic.invalid:${port}`,
      key: 'k',
      body: 'iddp=1',
    });
  });

  it('does not follow a redirect', async () => {
    const response = await pinnedFetch('127.0.0.1')(url('/moved'), {
      method: 'POST',
      body: 'x',
      redirect: 'manual',
    });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/login.asp');
  });

  it('answers a status without a body', async () => {
    const response = await pinnedFetch('127.0.0.1')(url('/empty'));
    expect(response.status).toBe(204);
  });

  it('gives up when the signal says so, as fetch does', async () => {
    await expect(
      pinnedFetch('127.0.0.1')(url('/slow'), {
        signal: AbortSignal.timeout(50),
      }),
    ).rejects.toThrow('fetch failed');
  });

  it('refuses an address that is not an IP', () => {
    expect(() => pinnedFetch('classic-server')).toThrow('not an IP address');
  });
});
