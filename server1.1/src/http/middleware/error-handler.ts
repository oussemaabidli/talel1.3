import type { ErrorRequestHandler } from 'express';
import type { Logger } from '../../observability/logger.js';

type HttpError = Error & { status?: number; statusCode?: number; type?: string };

export function createErrorHandler(logger: Logger, production: boolean): ErrorRequestHandler {
  return (error: unknown, _request, response, _next) => {
    const candidate = error as HttpError;
    const type = candidate?.type;
    if (type === 'entity.parse.failed') {
      response.status(400).json({ error: { code: 'MALFORMED_JSON', message: 'Request body contains invalid JSON.' } });
      return;
    }
    if (type === 'entity.too.large') {
      response.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' } });
      return;
    }
    if (candidate?.message === 'ORIGIN_NOT_ALLOWED') {
      response.status(403).json({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'This origin is not allowed.' } });
      return;
    }

    const status = Number(candidate?.status ?? candidate?.statusCode);
    if (Number.isInteger(status) && status >= 400 && status < 500) {
      response.status(status).json({ error: { code: 'BAD_REQUEST', message: 'The request could not be processed.' } });
      return;
    }
    logger.error('Unhandled request error', { errorName: candidate?.name ?? 'UnknownError' });
    response.status(500).json({ error: { code: 'INTERNAL_ERROR', message: production ? 'An unexpected error occurred.' : 'An unexpected error occurred.' } });
  };
}
