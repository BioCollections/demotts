import { request as httpRequest, type IncomingMessage } from 'http';
import { request as httpsRequest } from 'https';
import { isIP, type LookupFunction } from 'net';

/**
 * fetch() for the classic bridge that connects to one fixed address whatever
 * the host name resolves to, while still asking for and checking the
 * certificate of the name in the URL.
 *
 * Why: the classic server's certificate covers only the public names
 * (talenttestingservice.com, iknowmystatus.com, with www), and those names
 * lead elsewhere once the new sites take them (today: Cloudflare's
 * maintenance page). With CLASSIC_BRIDGE_ADDRESS set to the classic server's
 * address, the bridge keeps calling https://talenttestingservice.com/... and
 * reaches that server, with the certificate checked as usual.
 *
 * Covers what the bridge uses: method, headers, a string or byte body, a
 * timeout signal, and no redirect following (as redirect: 'manual').
 */
export function pinnedFetch(address: string): typeof fetch {
  const family = isIP(address);
  if (!family) throw new Error(`"${address}" is not an IP address`);
  const lookup: LookupFunction = (_host, options, callback) => {
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
  const pinned = (
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url,
    );
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return Promise.reject(
        new Error(`Cannot fetch ${url.protocol} addresses`),
      );
    }
    const body = bytesOf(init.body);
    const headers = new Headers(init.headers);
    if (body) headers.set('content-length', String(body.length));
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    return new Promise<Response>((resolve, reject) => {
      const signal = init.signal;
      if (signal?.aborted) {
        reject(new TypeError('fetch failed', { cause: signal.reason }));
        return;
      }
      const request = send(
        url,
        {
          method: init.method ?? 'GET',
          headers: Object.fromEntries(headers),
          lookup,
        },
        (response: IncomingMessage) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('error', fail);
          response.on('end', () => {
            signal?.removeEventListener('abort', abort);
            const status = response.statusCode ?? 0;
            const answer = new Headers();
            for (const [name, value] of Object.entries(response.headers)) {
              for (const each of Array.isArray(value) ? value : [value]) {
                if (each !== undefined) answer.append(name, each);
              }
            }
            // A Response refuses a body with these statuses.
            const empty = status === 204 || status === 304;
            resolve(
              new Response(empty ? null : Buffer.concat(chunks), {
                status,
                statusText: response.statusMessage,
                headers: answer,
              }),
            );
          });
        },
      );
      // Failures look like fetch's own, with the reason in `cause`.
      function fail(error: unknown) {
        signal?.removeEventListener('abort', abort);
        reject(new TypeError('fetch failed', { cause: error }));
      }
      function abort() {
        request.destroy(signal?.reason as Error | undefined);
      }
      signal?.addEventListener('abort', abort, { once: true });
      request.on('error', fail);
      request.end(body);
    });
  };
  return pinned;
}

function bytesOf(body: RequestInit['body']): Buffer | undefined {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') return Buffer.from(body);
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (body instanceof URLSearchParams) return Buffer.from(body.toString());
  throw new Error('This body type is not supported here');
}
