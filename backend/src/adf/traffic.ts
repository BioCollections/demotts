import { json, type RequestHandler } from 'express';

// Bound work before cookie parsing, session lookup and body deserialization.
// Keep a hard ceiling on buckets even if the caller changes IP on every hit.
export function facilityTraffic(): RequestHandler {
  const clients = new Map<string, number>();
  let until = Date.now() + 60000;
  let active = 0;
  const parse = json({ limit: '16kb', inflate: false });
  return (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const now = Date.now();
    if (now >= until) {
      clients.clear();
      until = now + 60000;
    }
    const ip = req.ip || 'unknown';
    const count = clients.get(ip) ?? 0;
    if (active >= 48 || count >= 240 || (!count && clients.size >= 20000)) {
      res
        .set('Retry-After', String(Math.ceil((until - now) / 1000)))
        .status(429)
        .end();
      return;
    }
    clients.set(ip, count + 1);
    if (req.method === 'POST' && !req.is('application/json')) {
      res.status(415).end();
      return;
    }
    if (Number(req.headers['content-length']) > 16384) {
      res.status(413).end();
      return;
    }
    active++;
    res.once('close', () => {
      active--;
    });
    parse(req, res, next);
  };
}
