import type { RequestHandler } from 'express';

const unsafeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Require a browser Origin on state-changing API requests to prevent cookie-based CSRF. */
export function createRequireTrustedOrigin(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (request, response, next) => {
    if (!unsafeMethods.has(request.method)) {
      next();
      return;
    }
    const origin = request.get('origin');
    if (!origin || !allowed.has(origin)) {
      response.status(403).json({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'A trusted request origin is required.' } });
      return;
    }
    next();
  };
}
