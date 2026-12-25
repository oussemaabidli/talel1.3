import { frenchApiMessage } from '../../../shared/frenchMessages.ts';
const MARKETPLACE_UNAVAILABLE = 'Le service est temporairement indisponible. Vérifiez votre connexion et réessayez dans un instant.';

export const CLIENT_API_CONNECTION_ERROR = 'Impossible de joindre la plateforme. Vérifiez votre connexion et réessayez.';

export function clientApiErrorMessage(payload: unknown, status: number, fallback: string): string {
  const error = payload && typeof payload === 'object' && 'error' in payload
    ? (payload as { error?: { code?: unknown; message?: unknown } }).error
    : undefined;
  if (status >= 500 || error?.code === 'INTERNAL_ERROR') return MARKETPLACE_UNAVAILABLE;
  return frenchApiMessage(error?.message, fallback);
}
