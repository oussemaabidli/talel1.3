import { randomBytes } from 'node:crypto';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/library';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { normalizeEmailAddress } from '../domain/email.js';
import { hashPassword, verifyPassword } from './password.js';
import { createRateLimiter } from './rate-limit.js';
import { clearAllAuthenticationCookies, clearSessionCookie, hashSessionToken, newSessionToken, readApplicationSessionToken, readSessionToken, readSsoSessionToken, setSessionCookie } from './session.js';
import { PrismaAuthStore, type AuthStore, type PublicUserRecord } from './store.js';
import { canonicalSellerVerificationState } from '../domain/seller-verification.js';

const email = z.string().trim().email().max(254);
const password = z.string().min(12).max(128);
const name = z.string().trim().min(1).max(120);
const optionalText = z.string().trim().max(500).optional();
const stringList = z.array(z.string().trim().min(1).max(80)).max(50).optional();
const clientRegister = z.object({ email, password, name, phone: z.string().trim().max(40).optional() }).strict();
const sellerRegister = z.object({
  email, password, phone: z.string().trim().min(1).max(40), name, shopName: z.string().trim().min(1).max(160),
  legalName: optionalText, commercialName: optionalText, legalForm: optionalText, rneNumber: optionalText,
  taxIdentifier: optionalText, address: optionalText, city: optionalText, governorate: optionalText, postalCode: optionalText, businessPhone: optionalText,
  businessEmail: z.string().trim().email().max(254).optional(), website: z.string().trim().url().max(500).optional(),
  productsSold: optionalText, salesType: optionalText, locationType: optionalText,
  experienceYears: z.number().int().min(0).max(100).optional(), businessHours: optionalText, categories: stringList,
  supportedMakes: stringList, specialties: stringList, paymentTerms: stringList, description: z.string().trim().max(5000).optional(),
}).strict();
const loginSchema = z.object({ email, password: z.string().min(1).max(128) }).strict();

const dummyPasswordHash = hashPassword(randomBytes(32).toString('hex'));

function safeUser(user: PublicUserRecord, primaryRole: 'CLIENT' | 'SELLER' | 'HOST') {
  const roles = user.roles.map(({ role }) => role);
  const clientUser = user.clientProfile ? {
    id: user.id,
    email: user.email,
    role: primaryRole,
    name: user.clientProfile.name,
    ...(user.phone ? { phone: user.phone } : {}),
  } : undefined;
  const sellerProfile = user.sellerProfile ? {
    ...user.sellerProfile,
    verificationStatus: canonicalSellerVerificationState(user.sellerProfile.verificationStatus).toLowerCase(),
  } : undefined;
  return {
    id: user.id,
    email: user.email,
    ...(user.phone ? { phone: user.phone } : {}),
    roles,
    role: primaryRole,
    ...(user.clientProfile ? { clientProfile: user.clientProfile, user: clientUser } : {}),
    ...(sellerProfile ? {
      verificationStatus: sellerProfile.verificationStatus,
      sellerProfile: user.sellerProfile,
      profile: sellerProfile,
    } : {}),
    ...(!user.clientProfile && !sellerProfile ? { user: { id: user.id, email: user.email, role: primaryRole } } : {}),
  };
}

function failure(response: import('express').Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

export function createAuthRouter(config: AppConfig, suppliedStore?: AuthStore) {
  const router = Router();
  const limiter = createRateLimiter(10, 15 * 60 * 1000);
  const getStore = (): AuthStore | null => {
    if (suppliedStore) return suppliedStore;
    if (!config.DATABASE_URL) return null;
    return new PrismaAuthStore(getPrismaClient(config.DATABASE_URL));
  };

  const register = (role: 'CLIENT' | 'SELLER', schema: typeof clientRegister | typeof sellerRegister): RequestHandler => async (request, response) => {
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      failure(response, 400, 'VALIDATION_ERROR', 'Registration details are invalid.');
      return;
    }
    const store = getStore();
    if (!store) {
      failure(response, 503, 'DATABASE_NOT_CONFIGURED', 'Registration is temporarily unavailable.');
      return;
    }
    try {
      const passwordHash = await hashPassword(parsed.data.password);
      const { password: _password, ...accountInput } = parsed.data;
      const user = await store.createAccount(role, accountInput, passwordHash);
      const token = await issueSession(store, user.id, config.SESSION_INACTIVITY_DAYS * 24);
      setSessionCookie(response, token, config.NODE_ENV === 'production', config.SESSION_INACTIVITY_DAYS * 86_400_000);
      response.status(201).json({ data: safeUser(user, role) });
    } catch (error) {
      if (isUniqueConstraint(error)) {
        failure(response, 409, 'EMAIL_ALREADY_REGISTERED', 'An account with this email already exists.');
        return;
      }
      failure(response, 503, 'AUTH_UNAVAILABLE', 'Registration is temporarily unavailable.');
    }
  };

  const login = (requiredRole: 'CLIENT' | 'SELLER' | 'HOST'): RequestHandler => async (request, response) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      failure(response, 400, 'VALIDATION_ERROR', 'Login details are invalid.');
      return;
    }
    const store = getStore();
    if (!store) {
      failure(response, 503, 'DATABASE_NOT_CONFIGURED', 'Login is temporarily unavailable.');
      return;
    }
    try {
      const user = await store.findByEmail(normalizeEmailAddress(parsed.data.email));
      const passwordOk = await verifyPassword(parsed.data.password, user?.credential?.passwordHash ?? await dummyPasswordHash);
      if (!user || !user.isActive || !user.credential || !passwordOk) {
        failure(response, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
        return;
      }
      if (!user.roles.some(({ role }) => role === requiredRole)) {
        failure(response, 403, 'ROLE_REQUIRED', 'This account cannot use this sign-in route.');
        return;
      }
      const token = await issueSession(store, user.id, config.SESSION_INACTIVITY_DAYS * 24);
      setSessionCookie(response, token, config.NODE_ENV === 'production', config.SESSION_INACTIVITY_DAYS * 86_400_000);
      response.status(200).json({ data: safeUser(user, requiredRole) });
    } catch {
      failure(response, 503, 'AUTH_UNAVAILABLE', 'Login is temporarily unavailable.');
    }
  };

  const legacyAuthDisabled: RequestHandler = (_request, response) => {
    failure(response, 410, 'CENTRAL_AUTH_REQUIRED', 'Use the central authentication application to register or sign in.');
  };
  router.post('/client/auth/register', limiter, legacyAuthDisabled);
  router.post('/client/auth/login', limiter, legacyAuthDisabled);
  router.post('/auth/register', limiter, legacyAuthDisabled);
  router.post('/auth/login', limiter, legacyAuthDisabled);
  router.post('/host/auth/login', limiter, legacyAuthDisabled);

  const logout: RequestHandler = async (request, response) => {
    const tokens = [
      ...(['CLIENT', 'SELLER', 'ADMIN'] as const).map((role) => readApplicationSessionToken(request, role)),
      readSsoSessionToken(request),
      readSessionToken(request),
    ].filter((token): token is string => Boolean(token));
    const store = getStore();
    if (tokens.length > 0 && !store) {
      clearAllAuthenticationCookies(response, config.NODE_ENV === 'production');
      failure(response, 503, 'AUTH_UNAVAILABLE', 'Sign-out is temporarily unavailable.');
      return;
    }
    if (store) {
      try {
        const now = new Date();
        for (const token of new Set(tokens)) {
          if (store.revokeAllSessionsForToken) await store.revokeAllSessionsForToken(hashSessionToken(token), now);
          else await store.revokeSession(hashSessionToken(token), now);
        }
      } catch {
        clearAllAuthenticationCookies(response, config.NODE_ENV === 'production');
        failure(response, 503, 'AUTH_UNAVAILABLE', 'Sign-out is temporarily unavailable.');
        return;
      }
    }
    clearAllAuthenticationCookies(response, config.NODE_ENV === 'production');
    response.status(204).end();
  };
  router.post('/auth/logout', logout);
  router.post('/client/auth/logout', logout);
  router.post('/host/auth/logout', logout);

  const me = (requiredRole: 'CLIENT' | 'SELLER' | 'HOST'): RequestHandler => async (request, response) => {
    const application = requiredRole === 'HOST' ? 'ADMIN' : requiredRole;
    const token = readApplicationSessionToken(request, application);
    const store = getStore();
    if (!token) {
      failure(response, 401, 'AUTHENTICATION_REQUIRED', 'Sign in to continue.');
      return;
    }
    if (!store) {
      failure(response, 503, 'DATABASE_NOT_CONFIGURED', 'Authentication is temporarily unavailable.');
      return;
    }
    try {
      const user = await store.findSession(hashSessionToken(token), new Date(), application);
      if (!user) {
        clearSessionCookie(response, config.NODE_ENV === 'production');
        failure(response, 401, 'INVALID_SESSION', 'Your session is no longer valid.');
        return;
      }
      if (!user.roles.some(({ role }) => role === requiredRole)) {
        failure(response, 403, 'ROLE_REQUIRED', 'This account cannot use this route.');
        return;
      }
      response.status(200).json({ data: safeUser(user, requiredRole) });
    } catch {
      failure(response, 503, 'AUTH_UNAVAILABLE', 'Authentication is temporarily unavailable.');
    }
  };
  router.get('/client/auth/me', me('CLIENT'));
  router.get('/auth/me', me('SELLER'));
  router.get('/host/auth/me', me('HOST'));
  return router;
}

async function issueSession(store: AuthStore, userId: string, ttlHours: number): Promise<string> {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
  await store.createSession(userId, hashSessionToken(token), expiresAt);
  return token;
}

function isUniqueConstraint(error: unknown): boolean {
  return error instanceof PrismaClientKnownRequestError && error.code === 'P2002';
}
