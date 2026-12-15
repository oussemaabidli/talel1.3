import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';

export const SESSION_COOKIE = 'talel_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionCookieOptions(production: boolean, maxAge = SESSION_TTL_MS): CookieOptions {
  return {
    httpOnly: true,
    secure: production,
    sameSite: production ? 'none' : 'lax',
    path: '/api/v1',
    maxAge,
  };
}

export function readSessionToken(request: Request): string | undefined {
  return readNamedToken(request, SESSION_COOKIE);
}

export function applicationCookieName(application: 'CLIENT' | 'SELLER' | 'ADMIN'): string {
  return `talel_${application.toLowerCase()}_session`;
}

export function readApplicationSessionToken(request: Request, application: 'CLIENT' | 'SELLER' | 'ADMIN'): string | undefined {
  return readNamedToken(request, applicationCookieName(application));
}

export function readSsoSessionToken(request: Request): string | undefined {
  return readNamedToken(request, 'talel_sso');
}

function readNamedToken(request: Request, name: string): string | undefined {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) return undefined;
  for (const item of cookieHeader.split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0 || item.slice(0, separator).trim() !== name) continue;
    const raw = item.slice(separator + 1).trim();
    try {
      const value = decodeURIComponent(raw);
      return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function setSessionCookie(response: Response, token: string, production: boolean, maxAge?: number): void {
  response.cookie(SESSION_COOKIE, token, sessionCookieOptions(production, maxAge));
}

export function clearSessionCookie(response: Response, production: boolean): void {
  response.clearCookie(SESSION_COOKIE, sessionCookieOptions(production, 0));
}

export function clearAllAuthenticationCookies(response: Response, production: boolean): void {
  const options: CookieOptions = {
    httpOnly: true,
    secure: production,
    sameSite: 'lax',
    path: '/api/v1',
    maxAge: 0,
  };
  for (const name of ['talel_sso', 'talel_client_session', 'talel_seller_session', 'talel_admin_session', 'talel_device']) {
    response.clearCookie(name, options);
  }
  response.clearCookie(SESSION_COOKIE, sessionCookieOptions(production, 0));
}
