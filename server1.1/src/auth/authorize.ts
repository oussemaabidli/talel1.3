import type { UserRole } from '@prisma/client';
import type { RequestHandler } from 'express';
import type { AppConfig } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { hashSessionToken, readApplicationSessionToken } from './session.js';
import { PrismaAuthStore, type AuthStore } from './store.js';
import { canonicalSellerVerificationState, isSellerCommerciallyApproved } from '../domain/seller-verification.js';

export function requireRole(config: AppConfig, requiredRole: UserRole, options: { verifiedSeller?: boolean; store?: AuthStore } = {}): RequestHandler {
  return async (request, response, next) => {
    const application = requiredRole === 'HOST' ? 'ADMIN' : requiredRole;
    const token = readApplicationSessionToken(request, application);
    if (!token) {
      response.status(401).json({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Sign in to continue.' } });
      return;
    }
    const store = options.store ?? (config.DATABASE_URL ? new PrismaAuthStore(getPrismaClient(config.DATABASE_URL), config.SESSION_INACTIVITY_DAYS, config.SESSION_ABSOLUTE_DAYS) : null);
    if (!store) {
      response.status(503).json({ error: { code: 'DATABASE_NOT_CONFIGURED', message: 'Authentication is temporarily unavailable.' } });
      return;
    }
    try {
      const user = await store.findSession(hashSessionToken(token), new Date(), application);
      if (!user) {
        response.status(401).json({ error: { code: 'INVALID_SESSION', message: 'Your session is no longer valid.' } });
        return;
      }
      const roles = user.roles.map(({ role }) => role);
      if (!roles.includes(requiredRole)) {
        response.status(403).json({ error: { code: 'ROLE_REQUIRED', message: 'This account cannot use this route.' } });
        return;
      }
      if (options.verifiedSeller && (!user.sellerProfile || !isSellerCommerciallyApproved(user.sellerProfile.verificationStatus))) {
        response.status(403).json({ error: { code: 'SELLER_VERIFICATION_REQUIRED', message: 'A verified seller account is required.' } });
        return;
      }
      request.auth = {
        userId: user.id,
        roles,
        ...(user.sellerProfile ? { sellerVerificationStatus: canonicalSellerVerificationState(user.sellerProfile.verificationStatus) } : {}),
      };
      next();
    } catch {
      response.status(503).json({ error: { code: 'AUTH_UNAVAILABLE', message: 'Authentication is temporarily unavailable.' } });
    }
  };
}

export function requireAnyRole(config: AppConfig, accepted: UserRole[], options: { store?: AuthStore } = {}): RequestHandler {
  return async (request, response, next) => {
    const applications = accepted.map((role) => role === 'HOST' ? 'ADMIN' as const : role);
    const candidates = applications.flatMap((application) => {
      const token = readApplicationSessionToken(request, application);
      return token ? [{ application, token }] : [];
    });
    if (candidates.length === 0) { response.status(401).json({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Sign in to continue.' } }); return; }
    const store = options.store ?? (config.DATABASE_URL ? new PrismaAuthStore(getPrismaClient(config.DATABASE_URL), config.SESSION_INACTIVITY_DAYS, config.SESSION_ABSOLUTE_DAYS) : null);
    if (!store) { response.status(503).json({ error: { code: 'DATABASE_NOT_CONFIGURED', message: 'Authentication is temporarily unavailable.' } }); return; }
    try {
      let user: Awaited<ReturnType<AuthStore['findSession']>> = null;
      for (const candidate of candidates) {
        user = await store.findSession(hashSessionToken(candidate.token), new Date(), candidate.application);
        if (user) break;
      }
      if (!user) { response.status(401).json({ error: { code: 'INVALID_SESSION', message: 'Your session is no longer valid.' } }); return; }
      const roles = user.roles.map(({ role }) => role);
      if (!roles.some((role) => accepted.includes(role))) { response.status(403).json({ error: { code: 'ROLE_REQUIRED', message: 'This account cannot use this route.' } }); return; }
      request.auth = { userId: user.id, roles, ...(user.sellerProfile ? { sellerVerificationStatus: canonicalSellerVerificationState(user.sellerProfile.verificationStatus) } : {}) };
      next();
    } catch { response.status(503).json({ error: { code: 'AUTH_UNAVAILABLE', message: 'Authentication is temporarily unavailable.' } }); }
  };
}
