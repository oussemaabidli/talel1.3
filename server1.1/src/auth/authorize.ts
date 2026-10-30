import type { UserRole } from '@prisma/client';
import type { RequestHandler } from 'express';
import type { AppConfig } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { hashSessionToken, readSessionToken } from './session.js';
import { PrismaAuthStore, type AuthStore } from './store.js';

export function requireRole(config: AppConfig, requiredRole: UserRole, options: { verifiedSeller?: boolean; store?: AuthStore } = {}): RequestHandler {
  return async (request, response, next) => {
    const token = readSessionToken(request);
    if (!token) {
      response.status(401).json({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Sign in to continue.' } });
      return;
    }
    const store = options.store ?? (config.DATABASE_URL ? new PrismaAuthStore(getPrismaClient(config.DATABASE_URL)) : null);
    if (!store) {
      response.status(503).json({ error: { code: 'DATABASE_NOT_CONFIGURED', message: 'Authentication is temporarily unavailable.' } });
      return;
    }
    try {
      const user = await store.findSession(hashSessionToken(token), new Date());
      if (!user) {
        response.status(401).json({ error: { code: 'INVALID_SESSION', message: 'Your session is no longer valid.' } });
        return;
      }
      const roles = user.roles.map(({ role }) => role);
      if (!roles.includes(requiredRole)) {
        response.status(403).json({ error: { code: 'ROLE_REQUIRED', message: 'This account cannot use this route.' } });
        return;
      }
      if (options.verifiedSeller && user.sellerProfile?.verificationStatus !== 'VERIFIED') {
        response.status(403).json({ error: { code: 'SELLER_VERIFICATION_REQUIRED', message: 'A verified seller account is required.' } });
        return;
      }
      request.auth = {
        userId: user.id,
        roles,
        ...(user.sellerProfile ? { sellerVerificationStatus: user.sellerProfile.verificationStatus } : {}),
      };
      next();
    } catch {
      response.status(503).json({ error: { code: 'AUTH_UNAVAILABLE', message: 'Authentication is temporarily unavailable.' } });
    }
  };
}

export function requireAnyRole(config: AppConfig, accepted: UserRole[], options: { store?: AuthStore } = {}): RequestHandler {
  return async (request, response, next) => {
    const token = readSessionToken(request);
    if (!token) { response.status(401).json({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Sign in to continue.' } }); return; }
    const store = options.store ?? (config.DATABASE_URL ? new PrismaAuthStore(getPrismaClient(config.DATABASE_URL)) : null);
    if (!store) { response.status(503).json({ error: { code: 'DATABASE_NOT_CONFIGURED', message: 'Authentication is temporarily unavailable.' } }); return; }
    try {
      const user = await store.findSession(hashSessionToken(token), new Date());
      if (!user) { response.status(401).json({ error: { code: 'INVALID_SESSION', message: 'Your session is no longer valid.' } }); return; }
      const roles = user.roles.map(({ role }) => role);
      if (!roles.some((role) => accepted.includes(role))) { response.status(403).json({ error: { code: 'ROLE_REQUIRED', message: 'This account cannot use this route.' } }); return; }
      request.auth = { userId: user.id, roles, ...(user.sellerProfile ? { sellerVerificationStatus: user.sellerProfile.verificationStatus } : {}) };
      next();
    } catch { response.status(503).json({ error: { code: 'AUTH_UNAVAILABLE', message: 'Authentication is temporarily unavailable.' } }); }
  };
}
