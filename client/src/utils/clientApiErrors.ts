const MARKETPLACE_UNAVAILABLE = 'The marketplace service is temporarily unavailable. Check your connection and retry in a moment.';

export const CLIENT_API_CONNECTION_ERROR = 'Could not reach the marketplace. Check your connection and retry.';

export function clientApiErrorMessage(payload: unknown, status: number, fallback: string): string {
  const error = payload && typeof payload === 'object' && 'error' in payload
    ? (payload as { error?: { code?: unknown; message?: unknown } }).error
    : undefined;
  if (status >= 500 || error?.code === 'INTERNAL_ERROR') return MARKETPLACE_UNAVAILABLE;
  return typeof error?.message === 'string' && error.message.trim() ? error.message : fallback;
}
