import type { RequestHandler } from 'express';

type Bucket = { count: number; resetAt: number };

/** Process-local abuse guard. Multi-instance deployments should put this limit at a shared gateway. */
export function createRateLimiter(limit: number, windowMs: number, keyForRequest?: (request: Parameters<RequestHandler>[0]) => string): RequestHandler {
  const buckets = new Map<string, Bucket>();
  let operations = 0;
  return (request, response, next) => {
    const now = Date.now();
    const key = keyForRequest?.(request) ?? request.ip ?? request.socket.remoteAddress ?? 'unknown';
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (++operations % 256 === 0) {
      for (const [entry, value] of buckets) if (value.resetAt <= now) buckets.delete(entry);
    }
    response.setHeader('RateLimit-Limit', limit);
    response.setHeader('RateLimit-Remaining', Math.max(0, limit - bucket.count));
    if (bucket.count > limit) {
      response.setHeader('Retry-After', Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)));
      response.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts. Try again later.' } });
      return;
    }
    next();
  };
}
