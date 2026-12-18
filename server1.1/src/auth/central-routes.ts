import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { timingSafeEqual } from 'node:crypto';
import { getPrismaClient } from '../db/prisma.js';
import type { AppConfig } from '../config/env.js';
import { normalizeEmailAddress } from '../domain/email.js';
import { hashPassword, isCommonPassword, isPasswordReused, verifyPassword } from './password.js';
import { createOtp, createOpaqueToken, hashOpaqueToken, hashOtp, verifyOtp, verifyPkce } from './challenge.js';
import { sealNotificationPayload } from '../notifications/envelope.js';
import { createNotificationChannels } from '../notifications/provider.js';
import { createRateLimiter } from './rate-limit.js';
import { requireAnyRole } from './authorize.js';
import { PrismaAuthStore } from './store.js';
import { clearAllAuthenticationCookies, readApplicationSessionToken } from './session.js';
import { hostEmergencySigningMessage, verifyHostEmergencySignatures } from './host-emergency.js';
import { closureBlockersChanged, type ClosureBlocker } from './closure.js';

const loginInput = z.object({ identifier: z.string().trim().min(3).max(254), password: z.string().min(1).max(128) }).strict();
const otpInput = z.object({ challengeId: z.string().min(1), code: z.string().regex(/^\d{6}$/) }).strict();
const phoneVerifyInput = z.object({ phone: z.string().trim().min(8).max(20).optional(), challengeId: z.string().trim().min(16).max(64).optional(), code: z.string().regex(/^\d{6}$/) }).strict().refine((value) => Boolean(value.phone || value.challengeId));
const emailVerifyInput = z.object({ token: z.string().min(32).max(128) }).strict();
const emailCodeVerifyInput = z.object({ challengeId: z.string().min(1).max(64), code: z.string().regex(/^\d{6}$/) }).strict();
const accountEmailVerifyInput = z.union([emailVerifyInput, emailCodeVerifyInput]);
const passwordResetRequestInput = z.object({ email: z.string().trim().email().max(254) }).strict();
const passwordResetInput = z.object({ token: z.string().min(32).max(128), password: z.string().min(12).max(128) }).strict();
const stepUpInput = z.object({ action: z.enum(['PASSWORD_CHANGE', 'ACCOUNT_CLOSURE', 'CONTACT_CHANGE']), password: z.string().min(1).max(128) }).strict();
const passwordChangeInput = z.object({ challengeId: z.string().min(1), code: z.string().regex(/^\d{6}$/), currentPassword: z.string().min(1).max(128), newPassword: z.string().min(12).max(128) }).strict();
const contactChangeInput = z.object({ challengeId: z.string().min(1), code: z.string().regex(/^\d{6}$/), password: z.string().min(1).max(128), email: z.string().trim().email().max(254).optional(), phone: z.string().trim().min(8).max(20).optional() }).strict().refine((value) => Boolean(value.email) !== Boolean(value.phone));
const phoneContactVerifyInput = z.object({ challengeId: z.string().min(1), code: z.string().regex(/^\d{6}$/) }).strict();
const lostPhoneRequestInput = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128), newPhone: z.string().trim().min(8).max(20), evidenceSummary: z.string().trim().min(20).max(2000) }).strict();
const lostPhoneCompleteInput = z.object({ token: z.string().min(32).max(128), code: z.string().regex(/^\d{6}$/) }).strict();
const closureInput = z.object({ challengeId: z.string().min(1), code: z.string().regex(/^\d{6}$/), password: z.string().min(1).max(128), reason: z.string().trim().max(1000).optional() }).strict();
const appealRequestInput = z.object({ identifier: z.string().trim().min(3).max(254), password: z.string().min(1).max(128) }).strict();
const appealSubmitInput = z.object({ challengeId: z.string().min(1), code: z.string().regex(/^\d{6}$/), reason: z.string().trim().min(10).max(2000) }).strict();
const hostEmergencyChallengeInput = z.object({}).strict();
const hostEmergencyCompleteInput = z.object({
  challengeId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  signatures: z.array(z.object({ keyId: z.enum(['OWNER_KEY_1', 'OWNER_KEY_2']), signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/) }).strict()).length(2),
  newPassword: z.string().min(12).max(128),
}).strict();
const logoutApplicationInput = z.enum(['CLIENT', 'SELLER', 'ADMIN']);
const clientRegistration = z.object({ role: z.literal('CLIENT'), email: z.string().trim().email().max(254), phone: z.string().trim().min(8).max(20), password: z.string().min(12).max(128), name: z.string().trim().min(1).max(120) }).strict();
const sellerRegistration = z.object({ role: z.literal('SELLER'), email: z.string().trim().email().max(254), phone: z.string().trim().min(8).max(20), password: z.string().min(12).max(128), name: z.string().trim().min(1).max(120), shopName: z.string().trim().min(1).max(160), legalName: z.string().trim().max(500).optional(), businessPhone: z.string().trim().max(40).optional(), businessEmail: z.string().trim().email().max(254).optional(), address: z.string().trim().max(500).optional(), city: z.string().trim().max(120).optional(), governorate: z.string().trim().max(120).optional(), postalCode: z.string().trim().max(20).optional(), description: z.string().trim().max(5000).optional() }).strict();
const exchangeInput = z.object({ client_id: z.enum(['CLIENT', 'SELLER', 'ADMIN']), redirect_uri: z.string().url(), code: z.string().min(32), code_verifier: z.string().min(43).max(128), state: z.string().min(16).max(256), nonce: z.string().min(16).max(256) }).strict();

function fail(response: import('express').Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

function clientRedirects(config: AppConfig): Record<string, string[]> {
  return JSON.parse(config.SSO_REDIRECT_URIS) as Record<string, string[]>;
}

function setSsoCookie(response: import('express').Response, token: string, config: AppConfig, maxAge = config.SESSION_ABSOLUTE_DAYS * 86_400_000) {
  response.cookie('talel_sso', token, { httpOnly: true, secure: config.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v1', maxAge });
}

function readCookie(request: import('express').Request, name: string): string | undefined {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(separator + 1).trim()); } catch { return undefined; }
  }
  return undefined;
}

function clearAuthenticationCookies(response: import('express').Response, config: AppConfig) {
  clearAllAuthenticationCookies(response, config.NODE_ENV === 'production');
}

function deliveryReady(config: AppConfig, channel: 'sms' | 'email') {
  const providers = createNotificationChannels(config);
  const configured = channel === 'sms' ? Boolean(config.SMS_DELIVERY_URL && config.SMS_DELIVERY_TOKEN) : Boolean(config.EMAIL_DELIVERY_URL && config.EMAIL_DELIVERY_TOKEN);
  return { provider: providers[channel], configured: configured && Boolean(config.NOTIFICATION_ENCRYPTION_KEY && config.AUTH_CHALLENGE_SECRET) };
}

function auditLoginAttempt(
  prisma: ReturnType<typeof getPrismaClient>,
  request: Request,
  action: 'LOGIN_BLOCKED' | 'LOGIN_REJECTED',
  reason: string,
  userId?: string,
) {
  return prisma.auditEvent.create({ data: {
    actorId: userId ?? null,
    action,
    entityType: userId ? 'User' : 'AuthenticationAttempt',
    entityId: userId ?? 'unresolved',
    details: { result: action === 'LOGIN_BLOCKED' ? 'UNAVAILABLE' : 'FAILURE', reason },
    ipAddress: request.ip,
    userAgent: request.get('User-Agent'),
    correlationId: request.get('X-Correlation-Id'),
  } });
}

async function recordChallengeFailure(prisma: ReturnType<typeof getPrismaClient>, challengeId: string, now = new Date()): Promise<number | null> {
  await prisma.authChallenge.updateMany({
    where: { id: challengeId, status: 'SENT', attempts: { lt: 5 }, expiresAt: { gt: now } },
    data: { attempts: { increment: 1 } },
  });
  const current = await prisma.authChallenge.findUnique({ where: { id: challengeId }, select: { attempts: true, status: true } });
  if (current?.status === 'SENT' && current.attempts >= 5) {
    await prisma.authChallenge.updateMany({ where: { id: challengeId, status: 'SENT', attempts: { gte: 5 } }, data: { status: 'LOCKED' } });
  }
  return current?.attempts ?? null;
}

function normalizePhone(value: string): string | null {
  const normalized = value.replace(/[\s().-]/g, '');
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}

function queueNotification(tx: any, config: AppConfig, channel: 'sms' | 'email', to: string, template: string, payload: Record<string, unknown>, dedupeKey: string, challengeId?: string) {
  if (!config.NOTIFICATION_ENCRYPTION_KEY) throw new Error('NOTIFICATION_ENCRYPTION_KEY is not configured.');
  return tx.notificationOutbox.create({ data: {
    dedupeKey, channel, recipient: to, template,
    payload: sealNotificationPayload(payload, config.NOTIFICATION_ENCRYPTION_KEY), ...(challengeId ? { challengeId } : {}),
  } });
}

function genericRegistrationChallengeIds(emailVerificationAvailable: boolean) {
  return {
    emailChallengeId: createOpaqueToken().slice(0, 24),
    phoneChallengeId: null,
    phoneVerificationAvailable: false,
    phoneVerificationRequired: false,
    emailVerificationRequired: true,
    emailVerificationAvailable,
  };
}

export function createCentralAuthRouter(config: AppConfig) {
  const router = Router();
  const db = () => config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null;
  const ipLimiter = createRateLimiter(30, 15 * 60_000);
  const loginIpLimiter = createRateLimiter(30, 15 * 60_000);
  const loginIdentity = (request: Request) => {
    const raw = String((request.body as { identifier?: unknown } | undefined)?.identifier ?? 'invalid').trim();
    return raw.includes('@') ? normalizeEmailAddress(raw) : normalizePhone(raw) ?? raw.toLowerCase();
  };
  const loginIdentifierLimiter = createRateLimiter(10, 15 * 60_000, (request) => `${request.ip ?? request.socket.remoteAddress ?? 'unknown'}:${hashOpaqueToken(loginIdentity(request))}`);
  const loginPhoneLimiterCore = createRateLimiter(10, 15 * 60_000, (request) => `${request.ip ?? request.socket.remoteAddress ?? 'unknown'}:${hashOpaqueToken(normalizePhone(String((request.body as { identifier?: unknown } | undefined)?.identifier ?? '')) ?? 'invalid-phone')}`);
  const loginPhoneLimiter: RequestHandler = (request, response, next) => {
    const identifier = String((request.body as { identifier?: unknown } | undefined)?.identifier ?? '');
    if (identifier.includes('@') || !normalizePhone(identifier)) { next(); return; }
    loginPhoneLimiterCore(request, response, next);
  };
  const loginDeviceLimiter = createRateLimiter(30, 15 * 60_000, (request) => {
    const deviceToken = readCookie(request, 'talel_device') ?? 'new-device';
    const userAgent = request.get('User-Agent') ?? 'unknown-device';
    return hashOpaqueToken(`${request.ip ?? request.socket.remoteAddress ?? 'unknown'}\n${hashOpaqueToken(deviceToken)}\n${userAgent.slice(0, 256)}`);
  });
  const hostEmergencyLimiter = createRateLimiter(5, 60 * 60_000);
  const authenticatedAccount: RequestHandler = async (request: Request, response: Response, next) => {
    const prisma = db(); const token = readCookie(request, 'talel_sso'); const now = new Date();
    if (!token) { fail(response, 401, 'AUTHENTICATION_REQUIRED', 'Sign in to manage account security.'); return; }
    if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Account security is temporarily unavailable.'); return; }
    try {
      const sso = await prisma.ssoSession.findFirst({ where: {
        tokenHash: hashOpaqueToken(token), revokedAt: null, expiresAt: { gt: now },
        OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }],
        lastActivityAt: { gt: new Date(now.getTime() - config.SESSION_INACTIVITY_DAYS * 86_400_000) },
        user: { isActive: true, identityStatus: 'ACTIVE' },
      }, include: { user: { include: { roles: true } } } });
      if (!sso) { fail(response, 401, 'INVALID_SESSION', 'Your central session is no longer valid.'); return; }
      const roles = sso.user.roles.map(({ role }) => role);
      if (roles.length !== 1) { fail(response, 403, 'ROLE_REQUIRED', 'This identity cannot manage account security.'); return; }
      request.auth = { userId: sso.userId, roles };
      next();
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Account security is temporarily unavailable.'); }
  };
  const hostOnly = requireAnyRole(config, ['HOST']);
  const anyWorkspaceRole = requireAnyRole(config, ['CLIENT', 'SELLER', 'HOST']);
  const stepUpUserLimiter = createRateLimiter(5, 60 * 60_000, (request) => request.auth?.userId ?? request.ip ?? 'unknown');
  const phoneVerificationUserLimiter = createRateLimiter(5, 60 * 60_000, (request) => request.auth?.userId ?? request.ip ?? 'unknown');

  router.post('/central/host-emergency/challenge', hostEmergencyLimiter, async (request, response) => {
    const parsed = hostEmergencyChallengeInput.safeParse(request.body ?? {});
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'The recovery request is invalid.'); return; }
    const prisma = db();
    if (!prisma || !config.HOST_EMERGENCY_PUBLIC_KEY_1 || !config.HOST_EMERGENCY_PUBLIC_KEY_2) { fail(response, 503, 'HOST_RECOVERY_UNAVAILABLE', 'Emergency Host recovery is unavailable.'); return; }
    try {
      const hosts = await prisma.userRoleAssignment.findMany({ where: { role: 'HOST' }, take: 2, select: { userId: true } });
      if (hosts.length !== 1) { fail(response, 503, 'HOST_RECOVERY_UNAVAILABLE', 'Emergency Host recovery is unavailable.'); return; }
      const host = await prisma.user.findUnique({ where: { id: hosts[0]!.userId }, select: { id: true, identityStatus: true } });
      if (!host || host.identityStatus === 'CLOSED') { fail(response, 503, 'HOST_RECOVERY_UNAVAILABLE', 'Emergency Host recovery is unavailable.'); return; }
      const challengeId = createOpaqueToken();
      const nonce = createOpaqueToken();
      const expiresAt = new Date(Date.now() + 10 * 60_000);
      const signingMessage = hostEmergencySigningMessage(challengeId, nonce, expiresAt);
      await prisma.$transaction(async (tx) => {
        await tx.hostEmergencyChallenge.updateMany({ where: { userId: host.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
        await tx.hostEmergencyChallenge.create({ data: {
          id: challengeId, userId: host.id, nonceHash: hashOpaqueToken(nonce), status: 'PENDING', expiresAt,
          ipAddress: request.ip, userAgent: request.get('User-Agent'),
        } });
        await tx.auditEvent.create({ data: {
          actorId: null, action: 'HOST_EMERGENCY_CHALLENGE_ISSUED', entityType: 'HostEmergencyChallenge', entityId: challengeId,
          details: { targetUserId: host.id, expiresAt: expiresAt.toISOString() }, ipAddress: request.ip,
          userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id'),
        } });
      }, { isolationLevel: 'Serializable' });
      response.set('Cache-Control', 'no-store');
      response.status(201).json({ data: { challengeId, nonce, expiresAt: expiresAt.toISOString(), signingMessage, requiredKeyIds: ['OWNER_KEY_1', 'OWNER_KEY_2'] } });
    } catch { fail(response, 503, 'HOST_RECOVERY_UNAVAILABLE', 'Emergency Host recovery is unavailable.'); }
  });

  router.post('/central/host-emergency/complete', hostEmergencyLimiter, async (request, response) => {
    const parsed = hostEmergencyCompleteInput.safeParse(request.body);
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'The recovery request is invalid.'); return; }
    if (isCommonPassword(parsed.data.newPassword)) { fail(response, 400, 'WEAK_PASSWORD', 'Choose a less common password.'); return; }
    const prisma = db();
    if (!prisma || !config.HOST_EMERGENCY_PUBLIC_KEY_1 || !config.HOST_EMERGENCY_PUBLIC_KEY_2) { fail(response, 503, 'HOST_RECOVERY_UNAVAILABLE', 'Emergency Host recovery is unavailable.'); return; }
    try {
      const now = new Date();
      const challenge = await prisma.hostEmergencyChallenge.findUnique({ where: { id: parsed.data.challengeId }, include: { user: { include: { credential: true, roles: true } } } });
      if (challenge?.status === 'PENDING' && challenge.expiresAt <= now) {
        await prisma.hostEmergencyChallenge.updateMany({ where: { id: challenge.id, status: 'PENDING', expiresAt: { lte: now } }, data: { status: 'EXPIRED' } });
      }
      if (!challenge || challenge.status !== 'PENDING' || challenge.expiresAt <= now || challenge.attempts >= 5 || challenge.user.roles.length !== 1 || challenge.user.roles[0]?.role !== 'HOST' || !challenge.user.credential || challenge.user.identityStatus === 'CLOSED') {
        fail(response, 400, 'HOST_RECOVERY_INVALID', 'The recovery proof is invalid or expired.'); return;
      }
      const suppliedNonceHash = Buffer.from(hashOpaqueToken(parsed.data.nonce), 'hex');
      const expectedNonceHash = Buffer.from(challenge.nonceHash, 'hex');
      const nonceMatches = expectedNonceHash.length === suppliedNonceHash.length && timingSafeEqual(expectedNonceHash, suppliedNonceHash);
      const expectedMessage = hostEmergencySigningMessage(challenge.id, parsed.data.nonce, challenge.expiresAt);
      const signaturesValid = verifyHostEmergencySignatures(config, expectedMessage, parsed.data.signatures);
      if (!nonceMatches || !signaturesValid) {
        await prisma.$transaction(async (tx) => {
          const incremented = await tx.hostEmergencyChallenge.updateMany({ where: { id: challenge.id, status: 'PENDING', attempts: { lt: 5 }, expiresAt: { gt: now } }, data: { attempts: { increment: 1 } } });
          if (!incremented.count) return;
          const updated = await tx.hostEmergencyChallenge.findUnique({ where: { id: challenge.id }, select: { attempts: true } });
          if (updated && updated.attempts >= 5) await tx.hostEmergencyChallenge.updateMany({ where: { id: challenge.id, status: 'PENDING', attempts: { gte: 5 } }, data: { status: 'LOCKED' } });
          await tx.auditEvent.create({ data: { actorId: null, action: 'HOST_EMERGENCY_PROOF_REJECTED', entityType: 'HostEmergencyChallenge', entityId: challenge.id, details: { attempt: updated?.attempts ?? challenge.attempts + 1 }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        });
        fail(response, 400, 'HOST_RECOVERY_INVALID', 'The recovery proof is invalid or expired.'); return;
      }
      const recent = await prisma.passwordHistory.findMany({ where: { userId: challenge.userId }, orderBy: { createdAt: 'desc' }, take: 10, select: { passwordHash: true } });
      if (await isPasswordReused(parsed.data.newPassword, [challenge.user.credential.passwordHash, ...recent.map(({ passwordHash }) => passwordHash)])) { fail(response, 400, 'PASSWORD_REUSED', 'Choose a password that has not been used recently.'); return; }
      const passwordHash = await hashPassword(parsed.data.newPassword);
      const recovered = await prisma.$transaction(async (tx) => {
        const hostRows = await tx.userRoleAssignment.findMany({ where: { role: 'HOST' }, take: 2, select: { userId: true } });
        if (hostRows.length !== 1 || hostRows[0]!.userId !== challenge.userId) return false;
        const consumed = await tx.hostEmergencyChallenge.updateMany({ where: { id: challenge.id, userId: challenge.userId, nonceHash: challenge.nonceHash, status: 'PENDING', expiresAt: { gt: now }, attempts: { lt: 5 } }, data: { status: 'CONSUMED', consumedAt: now } });
        if (!consumed.count) return false;
        const credentialUpdated = await tx.userCredential.updateMany({ where: { userId: challenge.userId, passwordHash: challenge.user.credential!.passwordHash }, data: { passwordHash, changedAt: now } });
        if (!credentialUpdated.count) throw new Error('HOST_CREDENTIAL_CHANGED_DURING_RECOVERY');
        await tx.passwordHistory.create({ data: { userId: challenge.userId, passwordHash: challenge.user.credential!.passwordHash } });
        const keep = await tx.passwordHistory.findMany({ where: { userId: challenge.userId }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true } });
        await tx.passwordHistory.deleteMany({ where: { userId: challenge.userId, id: { notIn: keep.map(({ id }) => id) } } });
        await tx.session.updateMany({ where: { userId: challenge.userId, revokedAt: null }, data: { revokedAt: now } });
        await tx.ssoSession.updateMany({ where: { userId: challenge.userId, revokedAt: null }, data: { revokedAt: now } });
        await tx.device.updateMany({ where: { userId: challenge.userId, revokedAt: null }, data: { revokedAt: now } });
        await tx.authChallenge.updateMany({ where: { userId: challenge.userId, status: { in: ['CREATED', 'SENT', 'VERIFIED'] } }, data: { status: 'EXPIRED' } });
        await tx.hostEmergencyChallenge.updateMany({ where: { userId: challenge.userId, id: { not: challenge.id }, status: 'PENDING' }, data: { status: 'EXPIRED' } });
        await tx.recoveryRequest.updateMany({ where: { userId: challenge.userId, status: { in: ['EMAIL_VERIFICATION_PENDING', 'PENDING_HOST_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'APPROVED_PHONE_PENDING'] } }, data: { status: 'REJECTED', decision: 'Superseded by project-owner emergency Host recovery', reviewedAt: now } });
        await tx.auditEvent.create({ data: {
          actorId: null, action: 'HOST_EMERGENCY_RECOVERY_COMPLETED', entityType: 'User', entityId: challenge.userId,
          details: { actorType: 'PROJECT_OWNER_2_OF_2', keyIds: ['OWNER_KEY_1', 'OWNER_KEY_2'], challengeId: challenge.id, sessionsAndChallengesRevoked: true },
          ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id'),
        } });
        if (challenge.user.emailVerifiedAt && deliveryReady(config, 'email').configured) await queueNotification(tx, config, 'email', challenge.user.emailNormalized, 'HOST_EMERGENCY_RECOVERY_COMPLETED', { occurredAt: now.toISOString() }, `host-emergency-email:${challenge.id}`);
        if (challenge.user.phoneVerifiedAt && challenge.user.phoneNormalized && deliveryReady(config, 'sms').configured) await queueNotification(tx, config, 'sms', challenge.user.phoneNormalized, 'HOST_EMERGENCY_RECOVERY_COMPLETED', { occurredAt: now.toISOString() }, `host-emergency-sms:${challenge.id}`);
        return true;
      }, { isolationLevel: 'Serializable' });
      if (!recovered) { fail(response, 400, 'HOST_RECOVERY_INVALID', 'The recovery proof is invalid or expired.'); return; }
      clearAuthenticationCookies(response, config);
      response.set('Cache-Control', 'no-store');
      response.status(200).json({ data: { passwordReset: true, sessionsRevoked: true, signInRequired: true, message: 'Host credentials were reset. Sign in with the new password.' } });
    } catch { fail(response, 503, 'HOST_RECOVERY_UNAVAILABLE', 'Emergency Host recovery is unavailable.'); }
  });

  router.get('/central/capabilities', (_request, response) => {
    response.status(200).json({ data: {
      smsConfigured: deliveryReady(config, 'sms').configured && Boolean(config.AUTH_CHALLENGE_SECRET && config.NOTIFICATION_ENCRYPTION_KEY),
      emailConfigured: deliveryReady(config, 'email').configured && Boolean(config.NOTIFICATION_ENCRYPTION_KEY),
    } });
  });

  router.get('/central/session', authenticatedAccount, async (request, response) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Account details are temporarily unavailable.'); return; }
    try {
      const user = await prisma.user.findUnique({ where: { id: request.auth!.userId }, select: { phone: true, phoneVerifiedAt: true } });
      response.status(200).json({ data: { authenticated: true, userId: request.auth!.userId, roles: request.auth!.roles, phone: user?.phone ?? null, phoneVerified: Boolean(user?.phoneVerifiedAt) } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Account details are temporarily unavailable.'); }
  });

  router.post('/central/activity', authenticatedAccount, async (request, response) => {
    const prisma = db(); const token = readCookie(request, 'talel_sso'); const now = new Date();
    if (!prisma || !token) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Session activity could not be recorded.'); return; }
    try {
      const session = await prisma.ssoSession.findFirst({ where: {
        tokenHash: hashOpaqueToken(token), userId: request.auth!.userId, revokedAt: null, expiresAt: { gt: now },
        OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }],
        lastActivityAt: { gt: new Date(now.getTime() - config.SESSION_INACTIVITY_DAYS * 86_400_000) },
        user: { isActive: true, identityStatus: 'ACTIVE' },
      }, select: { id: true, createdAt: true, absoluteExpiresAt: true } });
      if (!session) { fail(response, 401, 'INVALID_SESSION', 'Your central session is no longer valid.'); return; }
      const absoluteExpiresAt = session.absoluteExpiresAt ?? new Date(session.createdAt.getTime() + config.SESSION_ABSOLUTE_DAYS * 86_400_000);
      const expiresAt = new Date(Math.min(absoluteExpiresAt.getTime(), now.getTime() + config.SESSION_INACTIVITY_DAYS * 86_400_000));
      const touched = await prisma.ssoSession.updateMany({ where: {
        id: session.id, userId: request.auth!.userId, tokenHash: hashOpaqueToken(token), revokedAt: null, expiresAt: { gt: now },
        OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }],
        lastActivityAt: { gt: new Date(now.getTime() - config.SESSION_INACTIVITY_DAYS * 86_400_000) },
        user: { isActive: true, identityStatus: 'ACTIVE' },
      }, data: { lastActivityAt: now, expiresAt } });
      if (!touched.count) { fail(response, 401, 'INVALID_SESSION', 'Your central session is no longer valid.'); return; }
      setSsoCookie(response, token, config, Math.max(0, absoluteExpiresAt.getTime() - now.getTime()));
      response.status(204).end();
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Session activity could not be recorded.'); }
  });

  router.post('/sessions/activity', anyWorkspaceRole, async (request, response) => {
    const prisma = db(); const roles = request.auth?.roles ?? [];
    if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Session activity could not be recorded.'); return; }
    if (roles.length !== 1) { fail(response, 403, 'ROLE_REQUIRED', 'This identity cannot refresh a workspace session.'); return; }
    const role = roles[0]!;
    const application = role === 'HOST' ? 'ADMIN' : role;
    const token = readApplicationSessionToken(request, application);
    if (!token) { fail(response, 401, 'INVALID_SESSION', 'Your workspace session is no longer valid.'); return; }
    try {
      const now = new Date();
      const store = new PrismaAuthStore(prisma, config.SESSION_INACTIVITY_DAYS, config.SESSION_ABSOLUTE_DAYS);
      const touched = await store.touchSession(hashOpaqueToken(token), now, application);
      if (!touched) { fail(response, 401, 'INVALID_SESSION', 'Your workspace session is no longer valid.'); return; }
      response.cookie(`talel_${application.toLowerCase()}_session`, token, {
        httpOnly: true, secure: config.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v1',
        maxAge: config.SESSION_INACTIVITY_DAYS * 86_400_000,
      });
      response.status(204).end();
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Session activity could not be recorded.'); }
  });

  router.post('/central/register', ipLimiter, async (request, response) => {
    const role = request.body?.role;
    const parsed = (role === 'CLIENT' ? clientRegistration : role === 'SELLER' ? sellerRegistration : null)?.safeParse(request.body);
    if (!parsed?.success) { fail(response, 400, 'VALIDATION_ERROR', 'Registration details are invalid.'); return; }
    if (isCommonPassword(parsed.data.password)) { fail(response, 400, 'WEAK_PASSWORD', 'Choose a less common password.'); return; }
    const phoneNormalized = normalizePhone(parsed.data.phone);
    if (!phoneNormalized) { fail(response, 400, 'INVALID_PHONE', 'Enter a phone number in international format.'); return; }
    const emailVerificationAvailable = deliveryReady(config, 'email').configured && Boolean(config.NOTIFICATION_ENCRYPTION_KEY);
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Registration is temporarily unavailable.'); return; }
    try {
      const passwordHash = await hashPassword(parsed.data.password);
      const emailChallengeId = createOpaqueToken().slice(0, 24);
      const emailCode = emailVerificationAvailable ? createOtp() : undefined;
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60_000);
      await prisma.$transaction(async (tx) => {
        const reserved = await tx.reservedIdentifier.findFirst({ where: { normalized: { in: [normalizeEmailAddress(parsed.data.email), phoneNormalized] }, releaseAt: { gt: now } }, select: { id: true } });
        if (reserved) throw Object.assign(new Error('IDENTIFIER_RESERVED'), { code: 'P2002' });
        const base = {
          email: parsed.data.email.trim(), emailNormalized: normalizeEmailAddress(parsed.data.email), phone: parsed.data.phone.trim(), phoneNormalized: null,
          identityStatus: 'PENDING_VERIFICATION' as const, pendingExpiresAt: expiresAt,
          roles: { create: { role: parsed.data.role } }, credential: { create: { passwordHash } },
        };
        const created = parsed.data.role === 'CLIENT'
          ? await tx.user.create({ data: { ...base, clientProfile: { create: { name: parsed.data.name.trim(), phone: parsed.data.phone.trim() } } }, select: { id: true } })
          : await tx.user.create({ data: { ...base, sellerProfile: { create: {
            name: parsed.data.name.trim(), shopName: parsed.data.shopName.trim(), ...(parsed.data.legalName ? { legalName: parsed.data.legalName } : {}),
            ...(parsed.data.businessPhone ? { businessPhone: parsed.data.businessPhone } : {}), ...(parsed.data.businessEmail ? { businessEmail: parsed.data.businessEmail } : {}),
            ...(parsed.data.address ? { address: parsed.data.address } : {}), ...(parsed.data.city ? { city: parsed.data.city } : {}),
            ...(parsed.data.postalCode ? { postalCode: parsed.data.postalCode } : {}), ...(parsed.data.description ? { description: parsed.data.description } : {}),
          } } }, select: { id: true } });
        await tx.authChallenge.create({ data: {
          id: emailChallengeId, userId: created.id, purpose: 'VERIFY_EMAIL', status: 'CREATED',
          identifier: normalizeEmailAddress(parsed.data.email),
          ...(emailCode && config.AUTH_CHALLENGE_SECRET ? { codeHash: hashOtp(emailChallengeId, emailCode, config.AUTH_CHALLENGE_SECRET) } : {}),
          expiresAt, resendWindowStartedAt: now,
        } });
        if (emailVerificationAvailable) {
          await queueNotification(tx, config, 'email', normalizeEmailAddress(parsed.data.email), 'VERIFY_EMAIL', { code: emailCode! }, `verify-email:${emailChallengeId}`, emailChallengeId);
        }
        await tx.auditEvent.create({ data: { actorId: created.id, action: 'IDENTITY_REGISTERED', entityType: 'User', entityId: created.id, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
      }, { isolationLevel: 'Serializable' });
      response.status(202).json({ data: {
        status: 'PENDING_VERIFICATION',
        message: 'If these details can be registered, the account will be created pending email activation. Phone verification comes afterward and is optional.',
        emailChallengeId,
        phoneChallengeId: null,
        phoneVerificationAvailable: false,
        phoneVerificationRequired: false,
        emailVerificationRequired: true,
        emailVerificationAvailable,
      } });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        response.status(202).json({ data: {
          status: 'PENDING_VERIFICATION',
          message: 'If these details can be registered, the account will be created pending email activation. Phone verification comes afterward and is optional.',
          ...genericRegistrationChallengeIds(emailVerificationAvailable),
        } }); return;
      }
      fail(response, 503, 'REGISTRATION_UNAVAILABLE', 'Registration is temporarily unavailable.');
    }
  });

  router.post('/central/verify-email', ipLimiter, async (request, response) => {
    const parsed = accountEmailVerifyInput.safeParse(request.body);
    const prisma = db();
    if (!parsed.success || !prisma) { fail(response, parsed.success ? 503 : 400, parsed.success ? 'AUTH_UNAVAILABLE' : 'VALIDATION_ERROR', 'Email verification is unavailable or invalid.'); return; }
    try {
      const challenge = 'code' in parsed.data
        ? await prisma.authChallenge.findUnique({ where: { id: parsed.data.challengeId } })
        : await prisma.authChallenge.findUnique({ where: { tokenHash: hashOpaqueToken(parsed.data.token) } });
      const now = new Date();
      const codeValid = !('code' in parsed.data) || Boolean(config.AUTH_CHALLENGE_SECRET && challenge?.codeHash && verifyOtp(challenge.id, parsed.data.code, challenge.codeHash, config.AUTH_CHALLENGE_SECRET));
      if (!challenge || challenge.purpose !== 'VERIFY_EMAIL' || challenge.status !== 'SENT' || challenge.expiresAt <= now || !challenge.userId || !codeValid || ('code' in parsed.data && challenge.attempts >= 5)) {
        if ('code' in parsed.data && challenge?.purpose === 'VERIFY_EMAIL' && challenge.codeHash && challenge.status === 'SENT' && challenge.attempts < 5) await recordChallengeFailure(prisma, challenge.id, now);
        fail(response, 400, 'VERIFICATION_INVALID', 'The email verification code or link is invalid or expired.'); return;
      }
      await prisma.$transaction(async (tx) => {
        const consumed = await tx.authChallenge.updateMany({ where: { id: challenge.id, status: 'SENT', expiresAt: { gt: now }, consumedAt: null, attempts: { lt: 5 } }, data: { status: 'CONSUMED', verifiedAt: now, consumedAt: now } });
        if (!consumed.count) throw new Error('CHALLENGE_ALREADY_USED');
        const user = await tx.user.update({ where: { id: challenge.userId! }, data: { emailVerifiedAt: now }, select: { identityStatus: true } });
        if (user.identityStatus === 'PENDING_VERIFICATION') await tx.user.update({ where: { id: challenge.userId! }, data: { identityStatus: 'ACTIVE', pendingExpiresAt: null } });
        await tx.auditEvent.create({ data: { actorId: challenge.userId, action: 'EMAIL_VERIFIED', entityType: 'User', entityId: challenge.userId! } });
      });
      let phoneVerification = { phoneVerificationAvailable: false, phoneChallengeId: null as string | null };
      if (deliveryReady(config, 'sms').configured && config.AUTH_CHALLENGE_SECRET && config.NOTIFICATION_ENCRYPTION_KEY) {
        try {
          const user = await prisma.user.findUnique({ where: { id: challenge.userId! }, select: { id: true, phone: true, phoneNormalized: true, phoneVerifiedAt: true, identityStatus: true } });
          if (user?.identityStatus === 'ACTIVE' && !user.phoneVerifiedAt) {
            const phone = user.phoneNormalized ?? (user.phone ? normalizePhone(user.phone) : null);
            const conflicting = phone ? await prisma.user.findFirst({ where: { phoneNormalized: phone, id: { not: user.id } }, select: { id: true } }) : null;
            if (phone && !conflicting) {
              const phoneChallengeId = createOpaqueToken().slice(0, 24);
              const code = createOtp();
              const phoneExpiresAt = new Date(Date.now() + 5 * 60_000);
              await prisma.$transaction(async (tx) => {
                await tx.authChallenge.updateMany({ where: { userId: user.id, purpose: 'VERIFY_PHONE', status: { in: ['CREATED', 'SENT', 'DELIVERY_FAILED'] } }, data: { status: 'EXPIRED' } });
                await tx.authChallenge.create({ data: { id: phoneChallengeId, userId: user.id, purpose: 'VERIFY_PHONE', status: 'CREATED', identifier: phone, codeHash: hashOtp(phoneChallengeId, code, config.AUTH_CHALLENGE_SECRET!), expiresAt: phoneExpiresAt, resendWindowStartedAt: now } });
                await queueNotification(tx, config, 'sms', phone, 'VERIFY_PHONE', { code }, `verify-phone:${phoneChallengeId}`, phoneChallengeId);
                await tx.auditEvent.create({ data: { actorId: user.id, action: 'PHONE_VERIFICATION_CHALLENGE_ISSUED', entityType: 'AuthChallenge', entityId: phoneChallengeId, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
              }, { isolationLevel: 'Serializable' });
              phoneVerification = { phoneVerificationAvailable: true, phoneChallengeId };
            }
          }
        } catch { /* Email activation succeeds even if the optional phone step cannot be issued. */ }
      }
      response.status(200).json({ data: { verified: true, ...phoneVerification } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Email verification is temporarily unavailable.'); }
  });

  router.post('/central/password/forgot', ipLimiter, async (request, response) => {
    const parsed = passwordResetRequestInput.safeParse(request.body);
    const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Enter a valid email address.'); return; }
    // Always return the same response. Missing providers or accounts do not disclose account existence.
    if (prisma && deliveryReady(config, 'email').configured && config.NOTIFICATION_ENCRYPTION_KEY) {
      try {
        const user = await prisma.user.findUnique({ where: { emailNormalized: normalizeEmailAddress(parsed.data.email) }, select: { id: true, emailNormalized: true, identityStatus: true } });
        if (user && user.identityStatus !== 'CLOSED') {
          const token = createOpaqueToken(); const id = createOpaqueToken().slice(0, 24); const now = new Date();
          const expiresAt = new Date(now.getTime() + 30 * 60_000);
          await prisma.$transaction(async (tx) => {
            await tx.authChallenge.updateMany({ where: { userId: user.id, purpose: 'PASSWORD_RESET', status: { in: ['CREATED', 'SENT'] } }, data: { status: 'EXPIRED' } });
            await tx.authChallenge.create({ data: { id, userId: user.id, purpose: 'PASSWORD_RESET', status: 'CREATED', identifier: user.emailNormalized, tokenHash: hashOpaqueToken(token), expiresAt, resendWindowStartedAt: now } });
            await queueNotification(tx, config, 'email', user.emailNormalized, 'PASSWORD_RESET', { url: `${config.AUTH_APP_URL}/reset-password?token=${encodeURIComponent(token)}` }, `password-reset:${id}`, id);
            await tx.auditEvent.create({ data: { actorId: user.id, action: 'PASSWORD_RESET_REQUESTED', entityType: 'User', entityId: user.id, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
          });
        }
      } catch { /* Keep the response indistinguishable for known and unknown accounts. */ }
    }
    response.status(202).json({ data: { accepted: true, message: 'If an eligible account exists, reset instructions will be sent.' } });
  });

  router.post('/central/password/reset', ipLimiter, async (request, response) => {
    const parsed = passwordResetInput.safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'The reset request is invalid.'); return; }
    if (isCommonPassword(parsed.data.password)) { fail(response, 400, 'WEAK_PASSWORD', 'Choose a less common password.'); return; }
    if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Password reset is temporarily unavailable.'); return; }
    try {
      const now = new Date();
      const challenge = await prisma.authChallenge.findUnique({ where: { tokenHash: hashOpaqueToken(parsed.data.token) }, include: { user: { include: { credential: true } } } });
      if (!challenge || challenge.purpose !== 'PASSWORD_RESET' || challenge.status !== 'SENT' || challenge.expiresAt <= now || !challenge.user?.credential || ['CLOSED', 'SUSPENDED'].includes(challenge.user.identityStatus)) { fail(response, 400, 'RESET_INVALID', 'The reset link is invalid or expired.'); return; }
      const recent = await prisma.passwordHistory.findMany({ where: { userId: challenge.userId! }, orderBy: { createdAt: 'desc' }, take: 10, select: { passwordHash: true } });
      if (await isPasswordReused(parsed.data.password, [challenge.user!.credential!.passwordHash, ...recent.map(({ passwordHash }) => passwordHash)])) { fail(response, 400, 'PASSWORD_REUSED', 'Choose a password that has not been used recently.'); return; }
      const passwordHash = await hashPassword(parsed.data.password);
      await prisma.$transaction(async (tx) => {
        const consumed = await tx.authChallenge.updateMany({ where: { id: challenge.id, status: 'SENT', consumedAt: null, expiresAt: { gt: now } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
        if (!consumed.count) throw new Error('RESET_ALREADY_USED');
        await tx.passwordHistory.create({ data: { userId: challenge.userId!, passwordHash: challenge.user!.credential!.passwordHash } });
        await tx.passwordHistory.deleteMany({ where: { userId: challenge.userId!, id: { notIn: (await tx.passwordHistory.findMany({ where: { userId: challenge.userId! }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true } })).map(({ id }) => id) } } });
        await tx.userCredential.update({ where: { userId: challenge.userId! }, data: { passwordHash, changedAt: now } });
        await tx.session.updateMany({ where: { userId: challenge.userId!, revokedAt: null }, data: { revokedAt: now } });
        await tx.ssoSession.updateMany({ where: { userId: challenge.userId!, revokedAt: null }, data: { revokedAt: now } });
        await tx.authChallenge.updateMany({ where: { userId: challenge.userId!, id: { not: challenge.id }, status: { in: ['CREATED', 'SENT'] } }, data: { status: 'EXPIRED' } });
        await tx.auditEvent.create({ data: { actorId: challenge.userId, action: 'PASSWORD_RESET_COMPLETED', entityType: 'User', entityId: challenge.userId!, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        await queueNotification(tx, config, 'email', challenge.user!.emailNormalized, 'PASSWORD_RESET_COMPLETED', { occurredAt: now.toISOString() }, `password-reset-completed:${challenge.id}`);
      }, { isolationLevel: 'Serializable' });
      clearAuthenticationCookies(response, config);
      response.status(200).json({ data: { reset: true, message: 'Password updated. Sign in again with your new password.' } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Password reset is temporarily unavailable.'); }
  });

  router.post('/central/verify-phone', ipLimiter, async (request, response) => {
    const parsed = phoneVerifyInput.safeParse(request.body);
    const prisma = db();
    if (!parsed.success || !prisma || !config.AUTH_CHALLENGE_SECRET) { fail(response, parsed.success ? 503 : 400, parsed.success ? 'AUTH_UNAVAILABLE' : 'VALIDATION_ERROR', 'Phone verification is unavailable or invalid.'); return; }
    try {
      const submittedPhone = parsed.data.phone ? normalizePhone(parsed.data.phone) : null;
      const challenge = parsed.data.challengeId
        ? await prisma.authChallenge.findUnique({ where: { id: parsed.data.challengeId } })
        : submittedPhone ? await prisma.authChallenge.findFirst({ where: { identifier: submittedPhone, purpose: 'VERIFY_PHONE', status: 'SENT', expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } }) : null;
      const phone = challenge ? normalizePhone(challenge.identifier) : submittedPhone;
      if (!challenge || challenge.purpose !== 'VERIFY_PHONE' || challenge.status !== 'SENT' || challenge.expiresAt <= new Date() || challenge.attempts >= 5 || !challenge.codeHash || !phone || (submittedPhone && submittedPhone !== phone) || !verifyOtp(challenge.id, parsed.data.code, challenge.codeHash, config.AUTH_CHALLENGE_SECRET)) {
        if (challenge?.purpose === 'VERIFY_PHONE' && challenge.status === 'SENT' && challenge.attempts < 5) {
          await recordChallengeFailure(prisma, challenge.id);
        }
        fail(response, 400, 'VERIFICATION_INVALID', 'The code is invalid or expired.'); return;
      }
      const now = new Date();
      await prisma.$transaction(async (tx) => {
        const consumed = await tx.authChallenge.updateMany({ where: { id: challenge.id, status: 'SENT', expiresAt: { gt: now }, attempts: { lt: 5 } }, data: { status: 'CONSUMED', verifiedAt: now, consumedAt: now } });
        if (!consumed.count) throw new Error('CHALLENGE_ALREADY_USED');
        const conflicting = await tx.user.findFirst({ where: { phoneNormalized: phone!, id: { not: challenge.userId! } }, select: { id: true } });
        if (conflicting) throw Object.assign(new Error('PHONE_IDENTIFIER_CONFLICT'), { code: 'P2002' });
        const user = await tx.user.update({ where: { id: challenge.userId! }, data: { phoneNormalized: phone!, phoneVerifiedAt: now }, select: { emailVerifiedAt: true, identityStatus: true } });
        if (user.emailVerifiedAt && user.identityStatus === 'PENDING_VERIFICATION') await tx.user.update({ where: { id: challenge.userId! }, data: { identityStatus: 'ACTIVE', pendingExpiresAt: null } });
        await tx.auditEvent.create({ data: { actorId: challenge.userId, action: 'PHONE_VERIFIED', entityType: 'User', entityId: challenge.userId! } });
      });
      response.status(200).json({ data: { verified: true } });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') { fail(response, 409, 'IDENTIFIER_CONFLICT', 'This phone number is already associated with another identity.'); return; }
      fail(response, 503, 'AUTH_UNAVAILABLE', 'Phone verification is temporarily unavailable.');
    }
  });

  router.post('/central/phone-verification/request', authenticatedAccount, phoneVerificationUserLimiter, async (request, response) => {
    const prisma = db(); const now = new Date();
    if (!prisma || !config.AUTH_CHALLENGE_SECRET || !config.NOTIFICATION_ENCRYPTION_KEY || !deliveryReady(config, 'sms').configured) { fail(response, 503, 'SMS_UNAVAILABLE', 'Phone verification is temporarily unavailable.'); return; }
    try {
      const user = await prisma.user.findUnique({ where: { id: request.auth!.userId }, select: { id: true, emailVerifiedAt: true, identityStatus: true, phone: true, phoneNormalized: true, phoneVerifiedAt: true } });
      if (!user || user.identityStatus !== 'ACTIVE' || !user.emailVerifiedAt) { fail(response, 403, 'EMAIL_VERIFICATION_REQUIRED', 'Verify your email before continuing.'); return; }
      if (user.phoneVerifiedAt) { response.status(200).json({ data: { verified: true } }); return; }
      const phone = user.phoneNormalized ?? (user.phone ? normalizePhone(user.phone) : null);
      if (!phone) { fail(response, 409, 'PHONE_REVIEW_REQUIRED', 'Contact details require Host review before phone verification can continue.'); return; }
      const conflicting = await prisma.user.findFirst({ where: { phoneNormalized: phone, id: { not: user.id } }, select: { id: true } });
      if (conflicting) { fail(response, 409, 'IDENTIFIER_CONFLICT', 'This phone number is already associated with another identity.'); return; }
      const challengeId = createOpaqueToken().slice(0, 24); const code = createOtp();
      await prisma.$transaction(async (tx) => {
        await tx.authChallenge.updateMany({ where: { userId: user.id, purpose: 'VERIFY_PHONE', status: { in: ['CREATED', 'SENT', 'DELIVERY_FAILED'] } }, data: { status: 'EXPIRED' } });
        await tx.authChallenge.create({ data: { id: challengeId, userId: user.id, purpose: 'VERIFY_PHONE', status: 'CREATED', identifier: phone, codeHash: hashOtp(challengeId, code, config.AUTH_CHALLENGE_SECRET!), expiresAt: new Date(now.getTime() + 5 * 60_000), resendWindowStartedAt: now } });
        await queueNotification(tx, config, 'sms', phone, 'VERIFY_PHONE', { code }, `verify-phone:${challengeId}`, challengeId);
        await tx.auditEvent.create({ data: { actorId: user.id, action: 'PHONE_VERIFICATION_CHALLENGE_ISSUED', entityType: 'AuthChallenge', entityId: challengeId, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
      }, { isolationLevel: 'Serializable' });
      response.status(202).json({ data: { challengeId, expiresInSeconds: 300 } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Phone verification is temporarily unavailable.'); }
  });

  router.post('/central/challenges/:challengeId/resend', ipLimiter, async (request, response) => {
    const challengeId = Array.isArray(request.params.challengeId) ? request.params.challengeId[0] : request.params.challengeId;
    const prisma = db();
    if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Verification is temporarily unavailable.'); return; }
    try {
      const challenge = await prisma.authChallenge.findUnique({ where: { id: challengeId }, include: { user: { select: { id: true, emailNormalized: true, phoneNormalized: true, emailVerifiedAt: true, phoneVerifiedAt: true, pendingExpiresAt: true, identityStatus: true, isActive: true } } } });
      // Keep the response generic for unknown, expired, or exhausted challenges.
      const emailContactChange = challenge?.purpose === 'CONTACT_CHANGE' && challenge.actionScope === 'EMAIL';
      const emailVerification = challenge?.purpose === 'VERIFY_EMAIL';
      const phoneVerification = challenge?.purpose === 'VERIFY_PHONE';
      if (!challenge || !challenge.user || !(emailVerification || phoneVerification || emailContactChange) || !['SENT', 'CREATED', 'DELIVERY_FAILED'].includes(challenge.status) || !challenge.user.isActive || ['CLOSED', 'SUSPENDED', 'RESTRICTED'].includes(challenge.user.identityStatus) || (challenge.user.pendingExpiresAt && challenge.user.pendingExpiresAt <= new Date()) || (emailVerification && challenge.user.emailVerifiedAt) || (phoneVerification && challenge.user.phoneVerifiedAt)) {
        response.status(202).json({ data: { accepted: true } }); return;
      }
      const channel = emailVerification || emailContactChange ? 'email' : 'sms';
      const ready = deliveryReady(config, channel);
      if (!ready.configured || !config.NOTIFICATION_ENCRYPTION_KEY || !config.AUTH_CHALLENGE_SECRET) { response.status(202).json({ data: { accepted: true } }); return; }
      const now = new Date();
      const windowStart = new Date(now.getTime() - 60 * 60_000);
      const lastQueuedNotification = await prisma.notificationOutbox.findFirst({ where: { challengeId: challenge.id }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
      const lastDeliveryRequestAt = Math.max(challenge.lastSentAt?.getTime() ?? 0, lastQueuedNotification?.createdAt?.getTime() ?? 0);
      if (lastDeliveryRequestAt > now.getTime() - 60_000) { response.status(202).json({ data: { accepted: true } }); return; }
      const resendWindowExpired = !challenge.resendWindowStartedAt || challenge.resendWindowStartedAt < windowStart;
      if (!resendWindowExpired && challenge.resendCount >= 5) { response.status(202).json({ data: { accepted: true } }); return; }
      const nextCode = createOtp();
      const dedupeKey = `challenge-resend:${challenge.id}:${hashOpaqueToken(nextCode)}`;
      const expiresAt = challenge.user.pendingExpiresAt ?? new Date(now.getTime() + 5 * 60_000);
      const template = emailContactChange ? 'CONTACT_CHANGE_EMAIL' : challenge.purpose;
      await prisma.$transaction(async (tx) => {
        const changed = await tx.authChallenge.updateMany({ where: {
          id: challenge.id,
          status: challenge.status,
          lastSentAt: challenge.lastSentAt,
          resendCount: challenge.resendCount,
          resendWindowStartedAt: challenge.resendWindowStartedAt,
          attempts: challenge.attempts,
        }, data: {
          status: 'CREATED', attempts: 0, resendCount: resendWindowExpired ? 1 : { increment: 1 }, ...(resendWindowExpired ? { resendWindowStartedAt: now } : {}),
          expiresAt,
          tokenHash: null,
          codeHash: hashOtp(challenge.id, nextCode, config.AUTH_CHALLENGE_SECRET!),
        } });
        if (!changed.count) throw new Error('CHALLENGE_CHANGED');
        const recipient = challenge.identifier;
        if (!recipient) throw new Error('VERIFICATION_RECIPIENT_MISSING');
        await queueNotification(tx, config, channel, recipient, template, { code: nextCode }, dedupeKey, challenge.id);
      }, { isolationLevel: 'Serializable' });
      response.status(202).json({ data: { accepted: true } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Verification is temporarily unavailable.'); }
  });

  router.post('/central/login', loginIpLimiter, loginDeviceLimiter, loginPhoneLimiter, loginIdentifierLimiter, async (request, response) => {
    const parsed = loginInput.safeParse(request.body);
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Sign-in details are invalid.'); return; }
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.'); return; }
    try {
      const raw = parsed.data.identifier;
      const emailLike = raw.includes('@');
      const phone = raw.replace(/[\s().-]/g, '');
      const user = await prisma.user.findFirst({
        where: emailLike ? { emailNormalized: normalizeEmailAddress(raw) } : { phoneNormalized: phone },
        include: { credential: true, roles: true },
      });
      const passwordOk = await verifyPassword(parsed.data.password, user?.credential?.passwordHash ?? await hashPassword('invalid-account-dummy-password'));
      if (!user || !user.isActive || ['RESTRICTED', 'SUSPENDED', 'CLOSED'].includes(user.identityStatus) || !user.credential || !passwordOk) {
        await auditLoginAttempt(prisma, request, 'LOGIN_REJECTED', 'INVALID_CREDENTIALS', user?.id);
        fail(response, 401, 'INVALID_CREDENTIALS', 'Identifier or password is incorrect.'); return;
      }
      if (user.emailVerifiedAt && user.identityStatus === 'PENDING_VERIFICATION') {
        await prisma.user.update({ where: { id: user.id }, data: { identityStatus: 'ACTIVE', pendingExpiresAt: null } });
      }
      if (!user.emailVerifiedAt) {
        const now = new Date();
        const pendingExpiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60_000);
        const challengeIds = await prisma.$transaction(async (tx) => {
          const expiresAt = user.pendingExpiresAt && user.pendingExpiresAt > now ? user.pendingExpiresAt : pendingExpiresAt;
          await tx.user.update({ where: { id: user.id }, data: { identityStatus: 'PENDING_VERIFICATION', pendingExpiresAt: user.pendingExpiresAt && user.pendingExpiresAt > now ? user.pendingExpiresAt : pendingExpiresAt } });
          const emailChallenge = await tx.authChallenge.findFirst({ where: { userId: user.id, purpose: 'VERIFY_EMAIL', status: { in: ['CREATED', 'SENT'] }, expiresAt: { gt: now } }, orderBy: { createdAt: 'desc' } });
          let emailChallengeId = emailChallenge?.id ?? null;
          if (!emailChallenge) {
            const id = createOpaqueToken().slice(0, 24); const code = createOtp();
            await tx.authChallenge.create({ data: { id, userId: user.id, purpose: 'VERIFY_EMAIL', status: 'CREATED', identifier: user.emailNormalized, ...(config.AUTH_CHALLENGE_SECRET ? { codeHash: hashOtp(id, code, config.AUTH_CHALLENGE_SECRET) } : {}), expiresAt, resendWindowStartedAt: now } });
            if (deliveryReady(config, 'email').configured && config.NOTIFICATION_ENCRYPTION_KEY) {
              await queueNotification(tx, config, 'email', user.emailNormalized, 'VERIFY_EMAIL', { code }, `verify-email:${id}`, id);
            }
            emailChallengeId = id;
          }
          await tx.auditEvent.create({ data: { actorId: user.id, action: 'IDENTITY_VERIFICATION_RESUMED', entityType: 'User', entityId: user.id, ipAddress: request.ip, userAgent: request.get('User-Agent') } });
          return { emailChallengeId };
        }, { isolationLevel: 'Serializable' });
        response.status(202).json({ data: {
          status: 'PENDING_VERIFICATION',
          phoneVerificationAvailable: false,
          phoneVerificationRequired: false,
          emailVerificationRequired: true,
          emailVerificationAvailable: deliveryReady(config, 'email').configured && Boolean(config.NOTIFICATION_ENCRYPTION_KEY),
          ...challengeIds,
        } });
        return;
      }
      const roles = user.roles.map(({ role }) => role);
      if (roles.length !== 1 || !['CLIENT', 'SELLER', 'HOST'].includes(roles[0] ?? '')) {
        await auditLoginAttempt(prisma, request, 'LOGIN_REJECTED', 'INVALID_ROLE_ASSIGNMENT', user.id);
        fail(response, 403, 'ROLE_CONFIGURATION_ERROR', 'This account is not configured for a workspace. Contact Talel support.'); return;
      }
      const now = new Date();
      const token = createOpaqueToken();
      const expiresAt = new Date(now.getTime() + config.SESSION_INACTIVITY_DAYS * 86_400_000);
      const absoluteExpiresAt = new Date(now.getTime() + config.SESSION_ABSOLUTE_DAYS * 86_400_000);
      const deviceToken = readCookie(request, 'talel_device') ?? createOpaqueToken();
      const deviceHash = hashOpaqueToken(deviceToken);
      await prisma.$transaction(async (tx) => {
        const device = await tx.device.upsert({
          where: { userId_fingerprintHash: { userId: user.id, fingerprintHash: deviceHash } },
          create: { userId: user.id, fingerprintHash: deviceHash, label: (request.get('User-Agent') ?? '').slice(0, 120) },
          update: { lastSeenAt: new Date(), revokedAt: null }, select: { id: true },
        });
        const activeDevices = await tx.device.findMany({ where: { userId: user.id, revokedAt: null }, orderBy: { lastSeenAt: 'asc' }, select: { id: true } });
        const otherDevices = activeDevices.filter(({ id }) => id !== device.id);
        if (otherDevices.length >= 5) {
          const evicted = otherDevices[0]!;
          await tx.device.update({ where: { id: evicted.id }, data: { revokedAt: now } });
          await tx.ssoSession.updateMany({ where: { deviceId: evicted.id, revokedAt: null }, data: { revokedAt: now } });
          await tx.session.updateMany({ where: { deviceId: evicted.id, revokedAt: null }, data: { revokedAt: now } });
          await tx.notification.create({ data: { userId: user.id, type: 'DEVICE_SESSION_REVOKED', title: 'A device session was signed out', message: 'Your least recently used device session was ended after a new sign-in.', link: roles[0] === 'CLIENT' ? '/client/profile' : roles[0] === 'SELLER' ? '/seller/profile' : null } });
          await tx.auditEvent.create({ data: { actorId: user.id, action: 'DEVICE_SESSION_EVICTED', entityType: 'Device', entityId: evicted.id } });
        }
        const sso = await tx.ssoSession.create({ data: { userId: user.id, tokenHash: hashOpaqueToken(token), expiresAt, absoluteExpiresAt, deviceId: device.id }, select: { id: true } });
        await tx.auditEvent.create({ data: { actorId: user.id, action: 'LOGIN_SUCCEEDED', entityType: 'AuthenticationAttempt', entityId: user.id, details: { result: 'SUCCESS' }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        await tx.auditEvent.create({ data: { actorId: user.id, action: 'SSO_SESSION_CREATED', entityType: 'SsoSession', entityId: sso.id, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        if (roles[0] === 'CLIENT' || roles[0] === 'SELLER') {
          const workspace = roles[0] === 'CLIENT' ? 'Client' : 'Seller';
          const profileLink = roles[0] === 'CLIENT' ? '/client/profile' : '/seller/profile';
          await tx.notification.create({ data: {
            userId: user.id,
            type: 'DEVICE_SIGNED_IN',
            title: 'New sign-in detected',
            message: `Your account signed in to the ${workspace} interface on a device. If this was not you, update your password.`,
            link: profileLink,
          } });
        }
      }, { isolationLevel: 'Serializable' });
      response.cookie('talel_device', deviceToken, { httpOnly: true, secure: config.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v1', maxAge: config.SESSION_ABSOLUTE_DAYS * 86_400_000 });
      setSsoCookie(response, token, config);
      response.status(200).json({ data: { authenticated: true, roles } });
    } catch {
      fail(response, 503, 'AUTH_UNAVAILABLE', 'Sign-in is temporarily unavailable.');
    }
  });

  router.post('/central/login/otp', ipLimiter, async (request, response) => {
    fail(response, 410, 'LOGIN_OTP_REMOVED', 'SMS codes are not required for sign-in. Submit your email or phone and password.');
  });

  router.get('/sso/authorize', async (request, response) => {
    const clientId = typeof request.query.client_id === 'string' ? request.query.client_id : '';
    const redirectUri = typeof request.query.redirect_uri === 'string' ? request.query.redirect_uri : '';
    const state = typeof request.query.state === 'string' ? request.query.state : '';
    const codeChallenge = typeof request.query.code_challenge === 'string' ? request.query.code_challenge : '';
    const responseType = typeof request.query.response_type === 'string' ? request.query.response_type : '';
    const codeChallengeMethod = typeof request.query.code_challenge_method === 'string' ? request.query.code_challenge_method : '';
    const nonce = typeof request.query.nonce === 'string' ? request.query.nonce : undefined;
    if (!['CLIENT', 'SELLER', 'ADMIN'].includes(clientId) || !clientRedirects(config)[clientId]?.includes(redirectUri) || responseType !== 'code' || codeChallengeMethod !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge) || !/^[A-Za-z0-9_-]{16,256}$/.test(state) || !nonce || !/^[A-Za-z0-9_-]{16,256}$/.test(nonce)) {
      fail(response, 400, 'INVALID_AUTHORIZATION_REQUEST', 'The application authorization request is invalid.'); return;
    }
    const prisma = db();
    if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Authorization is temporarily unavailable.'); return; }
    const ssoToken = readCookie(request, 'talel_sso');
    const sso = ssoToken ? await prisma.ssoSession.findFirst({ where: { tokenHash: hashOpaqueToken(ssoToken), revokedAt: null, expiresAt: { gt: new Date() }, absoluteExpiresAt: { gt: new Date() }, lastActivityAt: { gt: new Date(Date.now() - config.SESSION_INACTIVITY_DAYS * 86_400_000) }, user: { isActive: true, identityStatus: 'ACTIVE' } }, include: { user: { include: { roles: true } } } }) : null;
    if (!sso) {
      const continueUrl = new URL(request.originalUrl, config.AUTH_APP_URL);
      response.redirect(302, `${config.AUTH_APP_URL}/?continue=${encodeURIComponent(continueUrl.toString())}`); return;
    }
    const role = clientId === 'ADMIN' ? 'HOST' : clientId;
    if (!sso.user.roles.some((item) => item.role === role)) { fail(response, 403, 'ROLE_REQUIRED', 'This account cannot access that workspace.'); return; }
    try {
      const code = createOpaqueToken();
      await prisma.ssoAuthorizationCode.create({ data: {
        codeHash: hashOpaqueToken(code), clientId: clientId as 'CLIENT' | 'SELLER' | 'ADMIN', redirectUri,
        codeChallenge, stateHash: hashOpaqueToken(state), ...(nonce ? { nonce } : {}), ssoSessionId: sso.id,
        expiresAt: new Date(Date.now() + 60_000),
      } });
      const target = new URL(redirectUri);
      target.searchParams.set('code', code);
      target.searchParams.set('state', state);
      response.redirect(302, target.toString());
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Authorization is temporarily unavailable.'); }
  });

  router.post('/sso/token', async (request, response) => {
    const parsed = exchangeInput.safeParse(request.body);
    if (!parsed.success || !clientRedirects(config)[parsed.success ? parsed.data.client_id : '']?.includes(parsed.success ? parsed.data.redirect_uri : '')) { fail(response, 400, 'INVALID_CODE', 'The authorization code is invalid or expired.'); return; }
    const prisma = db();
    if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Authorization is temporarily unavailable.'); return; }
    try {
      const now = new Date();
      const code = await prisma.ssoAuthorizationCode.findUnique({ where: { codeHash: hashOpaqueToken(parsed.data.code) }, include: { ssoSession: true } });
      if (!code || code.consumedAt || code.expiresAt <= now || code.clientId !== parsed.data.client_id || code.redirectUri !== parsed.data.redirect_uri || code.stateHash !== hashOpaqueToken(parsed.data.state) || code.nonce !== parsed.data.nonce || !verifyPkce(parsed.data.code_verifier, code.codeChallenge) || code.ssoSession.revokedAt || code.ssoSession.expiresAt <= now || (code.ssoSession.absoluteExpiresAt && code.ssoSession.absoluteExpiresAt <= now) || code.ssoSession.lastActivityAt < new Date(now.getTime() - config.SESSION_INACTIVITY_DAYS * 86_400_000)) { fail(response, 400, 'INVALID_CODE', 'The authorization code is invalid or expired.'); return; }
      const applicationToken = createOpaqueToken();
      await prisma.$transaction(async (tx) => {
        const consumed = await tx.ssoAuthorizationCode.updateMany({ where: { id: code.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
        if (!consumed.count) throw new Error('AUTHORIZATION_CODE_ALREADY_USED');
        const absoluteExpiresAt = code.ssoSession.absoluteExpiresAt ?? new Date(code.ssoSession.createdAt.getTime() + config.SESSION_ABSOLUTE_DAYS * 86_400_000);
        const expiresAt = new Date(Math.min(absoluteExpiresAt.getTime(), now.getTime() + config.SESSION_INACTIVITY_DAYS * 86_400_000));
        await tx.session.create({ data: { userId: code.ssoSession.userId, tokenHash: hashOpaqueToken(applicationToken), kind: 'APPLICATION', application: parsed.data.client_id, ssoSessionId: code.ssoSessionId, expiresAt, absoluteExpiresAt, ...(code.ssoSession.deviceId ? { deviceId: code.ssoSession.deviceId } : {}) } });
        await tx.ssoSession.update({ where: { id: code.ssoSessionId }, data: { lastActivityAt: now, expiresAt } });
      }, { isolationLevel: 'Serializable' });
      const cookieName = `talel_${parsed.data.client_id.toLowerCase()}_session`;
      response.cookie(cookieName, applicationToken, { httpOnly: true, secure: config.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v1', maxAge: config.SESSION_INACTIVITY_DAYS * 86_400_000 });
      response.status(200).json({ data: { authenticated: true } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Authorization is temporarily unavailable.'); }
  });

  router.get('/sessions', authenticatedAccount, async (request, response) => {
    const prisma = db(); if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Sessions are temporarily unavailable.'); return; }
    try {
      const sessions = await prisma.ssoSession.findMany({ where: { userId: request.auth!.userId }, orderBy: { createdAt: 'desc' }, take: 100, include: { device: { select: { label: true } }, appSessions: { select: { id: true, application: true, createdAt: true, lastActivityAt: true, revokedAt: true } } } });
      const currentSsoToken = readCookie(request, 'talel_sso');
      const currentSsoId = currentSsoToken ? sessions.find(({ tokenHash }) => tokenHash === hashOpaqueToken(currentSsoToken))?.id : undefined;
      const appTokenHashes = new Set(['CLIENT', 'SELLER', 'ADMIN'].map((application) => readCookie(request, `talel_${application.toLowerCase()}_session`)).filter((token): token is string => Boolean(token)).map(hashOpaqueToken));
      const currentApp = await prisma.session.findFirst({ where: { userId: request.auth!.userId, tokenHash: { in: [...appTokenHashes] }, revokedAt: null }, select: { ssoSessionId: true } });
      const activeSsoId = currentSsoId ?? currentApp?.ssoSessionId;
      response.status(200).json({ data: sessions.map(({ tokenHash: _secret, ...session }) => ({ ...session, current: session.id === activeSsoId })) });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Sessions are temporarily unavailable.'); }
  });

  router.delete('/sessions/:sessionId', authenticatedAccount, async (request, response) => {
    const prisma = db(); if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Sessions are temporarily unavailable.'); return; }
    const sessionId = Array.isArray(request.params.sessionId) ? request.params.sessionId[0] : request.params.sessionId;
    try {
      const now = new Date();
      const result = await prisma.$transaction(async (tx) => {
        const app = await tx.session.findFirst({ where: { id: sessionId, userId: request.auth!.userId, revokedAt: null }, select: { id: true } });
        if (app) { await tx.session.updateMany({ where: { id: app.id, revokedAt: null }, data: { revokedAt: now } }); return { type: 'APPLICATION', id: app.id }; }
        const sso = await tx.ssoSession.findFirst({ where: { id: sessionId, userId: request.auth!.userId, revokedAt: null }, select: { id: true } });
        if (!sso) return null;
        await tx.ssoSession.updateMany({ where: { id: sso.id, revokedAt: null }, data: { revokedAt: now } });
        await tx.session.updateMany({ where: { ssoSessionId: sso.id, revokedAt: null }, data: { revokedAt: now } });
        return { type: 'SSO', id: sso.id };
      });
      if (!result) { fail(response, 404, 'SESSION_NOT_FOUND', 'Session was not found.'); return; }
      await prisma.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'SESSION_REVOKED', entityType: result.type, entityId: result.id, ipAddress: request.ip, userAgent: request.get('User-Agent') } });
      response.status(204).end();
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'The session could not be revoked.'); }
  });

  router.post('/sessions/revoke-others', authenticatedAccount, async (request, response) => {
    const prisma = db(); if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Sessions are temporarily unavailable.'); return; }
    try {
      const hashes = ['CLIENT', 'SELLER', 'ADMIN'].map((application) => readCookie(request, `talel_${application.toLowerCase()}_session`)).filter((token): token is string => Boolean(token)).map(hashOpaqueToken);
      const currentApp = hashes.length ? await prisma.session.findFirst({ where: { userId: request.auth!.userId, tokenHash: { in: hashes }, revokedAt: null }, select: { ssoSessionId: true } }) : null;
      const currentToken = readCookie(request, 'talel_sso');
      const currentSso = currentToken ? await prisma.ssoSession.findFirst({ where: { userId: request.auth!.userId, tokenHash: hashOpaqueToken(currentToken), revokedAt: null }, select: { id: true } }) : null;
      const keepId = currentSso?.id ?? currentApp?.ssoSessionId;
      if (!keepId) { fail(response, 401, 'CURRENT_SESSION_REQUIRED', 'Sign in to revoke other sessions.'); return; }
      const now = new Date();
      const revoked = await prisma.$transaction(async (tx) => {
        const changed = await tx.ssoSession.updateMany({ where: { userId: request.auth!.userId, id: { not: keepId }, revokedAt: null }, data: { revokedAt: now } });
        await tx.session.updateMany({ where: { userId: request.auth!.userId, ssoSessionId: { not: keepId }, revokedAt: null }, data: { revokedAt: now } });
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'OTHER_SESSIONS_REVOKED', entityType: 'SsoSession', entityId: keepId, ipAddress: request.ip, userAgent: request.get('User-Agent') } });
        return changed.count;
      });
      response.status(200).json({ data: { revoked } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Other sessions could not be revoked.'); }
  });

  router.post('/account/step-up/challenge', authenticatedAccount, stepUpUserLimiter, async (request, response) => {
    const parsed = stepUpInput.safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Reauthentication details are invalid.'); return; }
    if (!prisma || !config.AUTH_CHALLENGE_SECRET || !config.NOTIFICATION_ENCRYPTION_KEY || !deliveryReady(config, 'sms').configured) { fail(response, 503, 'SMS_UNAVAILABLE', 'Sensitive account actions are unavailable until SMS is configured.'); return; }
    try {
      const user = await prisma.user.findUnique({ where: { id: request.auth!.userId }, include: { credential: true, roles: true } });
      if (!user || !user.credential || !user.phoneVerifiedAt || !user.phoneNormalized || !await verifyPassword(parsed.data.password, user.credential.passwordHash)) { fail(response, 401, 'REAUTHENTICATION_FAILED', 'Password reauthentication failed.'); return; }
      const now = new Date(); const challengeId = createOpaqueToken().slice(0, 24); const code = createOtp();
      const actionScope = parsed.data.action;
      await prisma.$transaction(async (tx) => {
        await tx.authChallenge.create({ data: { id: challengeId, userId: user.id, purpose: 'SENSITIVE_ACTION', actionScope, status: 'CREATED', identifier: user.phoneNormalized!, codeHash: hashOtp(challengeId, code, config.AUTH_CHALLENGE_SECRET!), expiresAt: new Date(now.getTime() + 5 * 60_000), resendWindowStartedAt: now } });
        await queueNotification(tx, config, 'sms', user.phoneNormalized!, 'SENSITIVE_ACTION', { code }, `step-up:${challengeId}`, challengeId);
        await tx.auditEvent.create({ data: { actorId: user.id, action: 'SENSITIVE_ACTION_CHALLENGE_ISSUED', entityType: 'AuthChallenge', entityId: challengeId, details: { action: actionScope }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
      });
      response.status(202).json({ data: { challengeId, expiresInSeconds: 300 } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Sensitive account actions are temporarily unavailable.'); }
  });

  router.post('/account/password/change', authenticatedAccount, ipLimiter, async (request, response) => {
    const parsed = passwordChangeInput.safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Password change details are invalid.'); return; }
    if (isCommonPassword(parsed.data.newPassword)) { fail(response, 400, 'WEAK_PASSWORD', 'Choose a less common password.'); return; }
    if (!prisma || !config.AUTH_CHALLENGE_SECRET || !config.NOTIFICATION_ENCRYPTION_KEY) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Password change is temporarily unavailable.'); return; }
    try {
      const now = new Date();
      const user = await prisma.user.findUnique({ where: { id: request.auth!.userId }, include: { credential: true } });
      const challenge = await prisma.authChallenge.findUnique({ where: { id: parsed.data.challengeId } });
      if (!user?.credential || !challenge || challenge.userId !== user.id || challenge.purpose !== 'SENSITIVE_ACTION' || challenge.actionScope !== 'PASSWORD_CHANGE' || challenge.status !== 'SENT' || challenge.expiresAt <= now || challenge.attempts >= 5) { fail(response, 400, 'STEP_UP_INVALID', 'Fresh password and SMS verification are required.'); return; }
      if (!await verifyPassword(parsed.data.currentPassword, user.credential.passwordHash)) { fail(response, 401, 'REAUTHENTICATION_FAILED', 'Password reauthentication failed.'); return; }
      if (!challenge.codeHash || !verifyOtp(challenge.id, parsed.data.code, challenge.codeHash, config.AUTH_CHALLENGE_SECRET)) {
        await recordChallengeFailure(prisma, challenge.id);
        fail(response, 400, 'STEP_UP_INVALID', 'Fresh password and SMS verification are required.'); return;
      }
      const recent = await prisma.passwordHistory.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 10, select: { passwordHash: true } });
      if (await isPasswordReused(parsed.data.newPassword, [user.credential.passwordHash, ...recent.map(({ passwordHash }) => passwordHash)])) { fail(response, 400, 'PASSWORD_REUSED', 'Choose a password that has not been used recently.'); return; }
      const passwordHash = await hashPassword(parsed.data.newPassword);
      await prisma.$transaction(async (tx) => {
        const consumed = await tx.authChallenge.updateMany({ where: { id: challenge.id, status: 'SENT', actionScope: 'PASSWORD_CHANGE', consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
        if (!consumed.count) throw new Error('STEP_UP_ALREADY_USED');
        await tx.passwordHistory.create({ data: { userId: user.id, passwordHash: user.credential!.passwordHash } });
        const keep = await tx.passwordHistory.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true } });
        await tx.passwordHistory.deleteMany({ where: { userId: user.id, id: { notIn: keep.map(({ id }) => id) } } });
        await tx.userCredential.update({ where: { userId: user.id }, data: { passwordHash, changedAt: now } });
        await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } });
        await tx.ssoSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } });
        await tx.authChallenge.updateMany({ where: { userId: user.id, status: { in: ['CREATED', 'SENT'] } }, data: { status: 'EXPIRED' } });
        await tx.auditEvent.create({ data: { actorId: user.id, action: 'PASSWORD_CHANGED', entityType: 'User', entityId: user.id, ipAddress: request.ip, userAgent: request.get('User-Agent') } });
        if (user.emailVerifiedAt && deliveryReady(config, 'email').configured) await queueNotification(tx, config, 'email', user.emailNormalized, 'PASSWORD_CHANGED', { occurredAt: now.toISOString() }, `password-changed:${user.id}:${now.getTime()}`);
      }, { isolationLevel: 'Serializable' });
      clearAuthenticationCookies(response, config);
      response.status(200).json({ data: { changed: true, message: 'Password updated. Sign in again with your new password.' } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Password change is temporarily unavailable.'); }
  });

  router.post('/account/contact-change/request', authenticatedAccount, ipLimiter, async (request, response) => {
    const parsed = contactChangeInput.safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Contact change details are invalid.'); return; }
    if (!prisma || !config.AUTH_CHALLENGE_SECRET || !config.NOTIFICATION_ENCRYPTION_KEY) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Contact change is temporarily unavailable.'); return; }
    const isEmail = Boolean(parsed.data.email); const channel = isEmail ? 'email' : 'sms';
    if (!deliveryReady(config, channel).configured) { fail(response, 503, 'DELIVERY_UNAVAILABLE', 'Contact verification is not configured.'); return; }
    const newIdentifier = isEmail ? normalizeEmailAddress(parsed.data.email!) : normalizePhone(parsed.data.phone!);
    if (!newIdentifier) { fail(response, 400, 'INVALID_PHONE', 'Enter a phone number in international format.'); return; }
    try {
      const user = await prisma.user.findUnique({ where: { id: request.auth!.userId }, include: { credential: true } });
      const stepUp = await prisma.authChallenge.findUnique({ where: { id: parsed.data.challengeId } }); const now = new Date();
      if (!user?.credential || !user.phoneVerifiedAt || !await verifyPassword(parsed.data.password, user.credential.passwordHash) || !stepUp || stepUp.userId !== user.id || stepUp.purpose !== 'SENSITIVE_ACTION' || stepUp.actionScope !== 'CONTACT_CHANGE' || stepUp.status !== 'SENT' || stepUp.expiresAt <= now || stepUp.attempts >= 5 || !stepUp.codeHash) { fail(response, 401, 'STEP_UP_INVALID', 'Fresh password and SMS verification are required.'); return; }
      if (!verifyOtp(stepUp.id, parsed.data.code, stepUp.codeHash, config.AUTH_CHALLENGE_SECRET!)) {
        await recordChallengeFailure(prisma, stepUp.id);
        fail(response, 401, 'STEP_UP_INVALID', 'Fresh password and SMS verification are required.'); return;
      }
      const [existing, reserved] = await Promise.all([
        prisma.user.findFirst({ where: isEmail ? { emailNormalized: newIdentifier } : { phoneNormalized: newIdentifier }, select: { id: true } }),
        prisma.reservedIdentifier.findFirst({ where: { normalized: newIdentifier, releaseAt: { gt: now } }, select: { id: true } }),
      ]);
      if (existing || reserved) { fail(response, 409, 'IDENTIFIER_UNAVAILABLE', 'That contact identifier cannot be used.'); return; }
      const challengeId = createOpaqueToken().slice(0, 24); const code = createOtp();
      const expiresAt = new Date(now.getTime() + 5 * 60_000);
      await prisma.$transaction(async (tx) => {
        const consumed = await tx.authChallenge.updateMany({ where: { id: stepUp.id, status: 'SENT', actionScope: 'CONTACT_CHANGE', consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
        if (!consumed.count) throw new Error('STEP_UP_ALREADY_USED');
        await tx.authChallenge.create({ data: { id: challengeId, userId: user.id, purpose: 'CONTACT_CHANGE', actionScope: isEmail ? 'EMAIL' : 'PHONE', status: 'CREATED', identifier: newIdentifier!, codeHash: hashOtp(challengeId, code, config.AUTH_CHALLENGE_SECRET!), expiresAt, resendWindowStartedAt: now } });
        if (isEmail) await queueNotification(tx, config, 'email', newIdentifier!, 'CONTACT_CHANGE_EMAIL', { code }, `contact-change:${challengeId}`, challengeId);
        else await queueNotification(tx, config, 'sms', newIdentifier!, 'CONTACT_CHANGE_PHONE', { code }, `contact-change:${challengeId}`, challengeId);
        await tx.auditEvent.create({ data: { actorId: user.id, action: 'CONTACT_CHANGE_REQUESTED', entityType: 'AuthChallenge', entityId: challengeId, details: { kind: isEmail ? 'EMAIL' : 'PHONE' }, ipAddress: request.ip, userAgent: request.get('User-Agent') } });
      }, { isolationLevel: 'Serializable' });
      response.status(202).json({ data: { challengeId, channel, expiresInSeconds: 300 } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Contact change is temporarily unavailable.'); }
  });

  router.post('/central/contact-change/verify-email', ipLimiter, async (request, response) => {
    const parsed = accountEmailVerifyInput.safeParse(request.body); const prisma = db();
    if (!parsed.success || !prisma) { fail(response, parsed.success ? 503 : 400, 'VERIFICATION_INVALID', 'The contact verification link is invalid.'); return; }
    try {
      const now = new Date();
      const challenge = 'code' in parsed.data
        ? await prisma.authChallenge.findUnique({ where: { id: parsed.data.challengeId } })
        : await prisma.authChallenge.findUnique({ where: { tokenHash: hashOpaqueToken(parsed.data.token) } });
      const codeValid = !('code' in parsed.data) || Boolean(config.AUTH_CHALLENGE_SECRET && challenge?.codeHash && verifyOtp(challenge.id, parsed.data.code, challenge.codeHash, config.AUTH_CHALLENGE_SECRET));
      if (!challenge || challenge.purpose !== 'CONTACT_CHANGE' || challenge.actionScope !== 'EMAIL' || challenge.status !== 'SENT' || challenge.expiresAt <= now || !challenge.userId || !codeValid || ('code' in parsed.data && challenge.attempts >= 5)) {
        if ('code' in parsed.data && challenge?.purpose === 'CONTACT_CHANGE' && challenge.actionScope === 'EMAIL' && challenge.codeHash && challenge.status === 'SENT' && challenge.attempts < 5) await recordChallengeFailure(prisma, challenge.id, now);
        fail(response, 400, 'VERIFICATION_INVALID', 'The contact verification code or link is invalid or expired.'); return;
      }
      await prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: challenge.userId! } }); if (!user) throw new Error('USER_MISSING');
        const conflict = await tx.user.findUnique({ where: { emailNormalized: challenge.identifier }, select: { id: true } });
        if (conflict) throw new Error('IDENTIFIER_TAKEN');
        const consumed = await tx.authChallenge.updateMany({ where: { id: challenge.id, status: 'SENT', consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
        if (!consumed.count) throw new Error('CHALLENGE_USED');
        await tx.reservedIdentifier.create({ data: { kind: 'EMAIL', normalized: user.emailNormalized, ownerId: user.id, releaseAt: new Date(now.getTime() + 30 * 86_400_000) } });
        await tx.user.update({ where: { id: user.id }, data: { email: challenge.identifier, emailNormalized: challenge.identifier, emailVerifiedAt: now } });
        await tx.auditEvent.create({ data: { actorId: user.id, action: 'EMAIL_CHANGED', entityType: 'User', entityId: user.id, details: { priorIdentifierReserved: true }, ipAddress: request.ip } });
        if (user.phoneNormalized && deliveryReady(config, 'sms').configured) await queueNotification(tx, config, 'sms', user.phoneNormalized, 'CONTACT_CHANGED', { kind: 'EMAIL' }, `contact-change-notice:${challenge.id}`);
      }, { isolationLevel: 'Serializable' });
      response.status(200).json({ data: { verified: true } });
    } catch { fail(response, 409, 'IDENTIFIER_UNAVAILABLE', 'The new email could not be activated.'); }
  });

  router.post('/central/contact-change/verify-phone', ipLimiter, async (request, response) => {
    const parsed = phoneContactVerifyInput.safeParse(request.body); const prisma = db();
    if (!parsed.success || !prisma || !config.AUTH_CHALLENGE_SECRET) { fail(response, 400, 'VERIFICATION_INVALID', 'The phone verification request is invalid.'); return; }
    try {
      const now = new Date(); const challenge = await prisma.authChallenge.findUnique({ where: { id: parsed.data.challengeId } });
      if (!challenge || challenge.purpose !== 'CONTACT_CHANGE' || challenge.actionScope !== 'PHONE' || challenge.status !== 'SENT' || challenge.expiresAt <= now || challenge.attempts >= 5 || !challenge.userId || !challenge.codeHash) { fail(response, 400, 'VERIFICATION_INVALID', 'The phone verification code is invalid or expired.'); return; }
      if (!verifyOtp(challenge.id, parsed.data.code, challenge.codeHash, config.AUTH_CHALLENGE_SECRET)) {
        await recordChallengeFailure(prisma, challenge.id);
        fail(response, 400, 'VERIFICATION_INVALID', 'The phone verification code is invalid or expired.'); return;
      }
      await prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: challenge.userId! } }); if (!user || !user.phoneNormalized) throw new Error('USER_MISSING');
        const conflict = await tx.user.findUnique({ where: { phoneNormalized: challenge.identifier }, select: { id: true } });
        if (conflict) throw new Error('IDENTIFIER_TAKEN');
        const consumed = await tx.authChallenge.updateMany({ where: { id: challenge.id, status: 'SENT', consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
        if (!consumed.count) throw new Error('CHALLENGE_USED');
        await tx.reservedIdentifier.create({ data: { kind: 'PHONE', normalized: user.phoneNormalized, ownerId: user.id, releaseAt: new Date(now.getTime() + 30 * 86_400_000) } });
        await tx.user.update({ where: { id: user.id }, data: { phone: challenge.identifier, phoneNormalized: challenge.identifier, phoneVerifiedAt: now } });
        await tx.auditEvent.create({ data: { actorId: user.id, action: 'PHONE_CHANGED', entityType: 'User', entityId: user.id, details: { priorIdentifierReserved: true }, ipAddress: request.ip } });
        if (deliveryReady(config, 'email').configured) await queueNotification(tx, config, 'email', user.emailNormalized, 'CONTACT_CHANGED', { kind: 'PHONE' }, `contact-change-notice:${challenge.id}`);
      }, { isolationLevel: 'Serializable' });
      response.status(200).json({ data: { verified: true } });
    } catch { fail(response, 409, 'IDENTIFIER_UNAVAILABLE', 'The new phone could not be activated.'); }
  });

  router.post('/central/recovery/lost-phone/request', ipLimiter, async (request, response) => {
    const parsed = lostPhoneRequestInput.safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Recovery request details are invalid.'); return; }
    const accepted = { accepted: true, message: 'If the account can be recovered, an email verification link will be sent.' };
    if (!prisma || !config.AUTH_CHALLENGE_SECRET || !config.NOTIFICATION_ENCRYPTION_KEY || !deliveryReady(config, 'email').configured) { response.status(202).json({ data: accepted }); return; }
    try {
      const newPhone = normalizePhone(parsed.data.newPhone);
      const user = await prisma.user.findUnique({ where: { emailNormalized: normalizeEmailAddress(parsed.data.email) }, include: { credential: true, roles: true } });
      if (!newPhone || !user || user.roles.length !== 1 || !['CLIENT', 'SELLER'].includes(user.roles[0]?.role ?? '') || !user.credential || !user.emailVerifiedAt || user.identityStatus !== 'ACTIVE' || !await verifyPassword(parsed.data.password, user.credential.passwordHash)) { response.status(202).json({ data: accepted }); return; }
      const [phoneOwner, reserved] = await Promise.all([
        prisma.user.findUnique({ where: { phoneNormalized: newPhone }, select: { id: true } }),
        prisma.reservedIdentifier.findFirst({ where: { normalized: newPhone, releaseAt: { gt: new Date() } }, select: { id: true } }),
      ]);
      if (phoneOwner || reserved || newPhone === user.phoneNormalized) { response.status(202).json({ data: accepted }); return; }
      const now = new Date(); const requestId = createOpaqueToken().slice(0, 24); const challengeId = createOpaqueToken().slice(0, 24); const token = createOpaqueToken();
      await prisma.$transaction(async (tx) => {
        const recovery = await tx.recoveryRequest.create({ data: { id: requestId, userId: user.id, newPhoneNormalized: newPhone, evidenceSummary: parsed.data.evidenceSummary, status: 'EMAIL_VERIFICATION_PENDING' } });
        await tx.authChallenge.create({ data: { id: challengeId, userId: user.id, recoveryRequestId: recovery.id, purpose: 'SENSITIVE_ACTION', actionScope: 'LOST_PHONE_EMAIL', status: 'CREATED', identifier: user.emailNormalized, tokenHash: hashOpaqueToken(token), expiresAt: new Date(now.getTime() + 30 * 60_000), resendWindowStartedAt: now } });
        await queueNotification(tx, config, 'email', user.emailNormalized, 'LOST_PHONE_RECOVERY_EMAIL', { url: `${config.AUTH_APP_URL}/verify-recovery?token=${encodeURIComponent(token)}` }, `lost-phone-email:${challengeId}`, challengeId);
        await tx.auditEvent.create({ data: { actorId: user.id, action: 'LOST_PHONE_RECOVERY_REQUESTED', entityType: 'RecoveryRequest', entityId: recovery.id, ipAddress: request.ip, userAgent: request.get('User-Agent') } });
      }, { isolationLevel: 'Serializable' });
      response.status(202).json({ data: accepted });
    } catch { response.status(202).json({ data: accepted }); }
  });

  router.post('/central/recovery/lost-phone/verify-email', ipLimiter, async (request, response) => {
    const parsed = emailVerifyInput.safeParse(request.body); const prisma = db();
    if (!parsed.success || !prisma) { fail(response, 400, 'RECOVERY_INVALID', 'The recovery link is invalid.'); return; }
    try {
      const now = new Date(); const challenge = await prisma.authChallenge.findUnique({ where: { tokenHash: hashOpaqueToken(parsed.data.token) } });
      if (!challenge || challenge.actionScope !== 'LOST_PHONE_EMAIL' || challenge.purpose !== 'SENSITIVE_ACTION' || challenge.status !== 'SENT' || challenge.expiresAt <= now || !challenge.recoveryRequestId) { fail(response, 400, 'RECOVERY_INVALID', 'The recovery link is invalid or expired.'); return; }
      await prisma.$transaction(async (tx) => {
        const consumed = await tx.authChallenge.updateMany({ where: { id: challenge.id, status: 'SENT', consumedAt: null, expiresAt: { gt: now } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
        if (!consumed.count) throw new Error('RECOVERY_LINK_USED');
        const recovery = await tx.recoveryRequest.updateMany({ where: { id: challenge.recoveryRequestId!, status: 'EMAIL_VERIFICATION_PENDING' }, data: { status: 'PENDING_HOST_REVIEW', emailVerifiedAt: now } });
        if (!recovery.count) throw new Error('RECOVERY_NOT_PENDING');
        await tx.auditEvent.create({ data: { actorId: challenge.userId, action: 'LOST_PHONE_EMAIL_VERIFIED', entityType: 'RecoveryRequest', entityId: challenge.recoveryRequestId! } });
        const host = await tx.user.findFirst({ where: { roles: { some: { role: 'HOST' } }, identityStatus: 'ACTIVE' }, select: { id: true } });
        if (host) await tx.notification.create({ data: { userId: host.id, type: 'LOST_PHONE_RECOVERY_REVIEW', title: 'Lost-phone recovery review', message: 'A recovery request has passed email verification and needs manual review.', link: '/admin/account-reviews' } });
      }, { isolationLevel: 'Serializable' });
      response.status(200).json({ data: { verified: true, message: 'Email verified. Host review is required before replacing your phone.' } });
    } catch { fail(response, 409, 'RECOVERY_INVALID', 'The recovery request cannot be verified.'); }
  });

  router.post('/central/recovery/lost-phone/complete', ipLimiter, async (request, response) => {
    const parsed = lostPhoneCompleteInput.safeParse(request.body); const prisma = db();
    if (!parsed.success || !prisma || !config.AUTH_CHALLENGE_SECRET) { fail(response, 400, 'RECOVERY_INVALID', 'The recovery verification is invalid.'); return; }
    try {
      const now = new Date(); const link = await prisma.authChallenge.findUnique({ where: { tokenHash: hashOpaqueToken(parsed.data.token) } });
      if (!link || link.actionScope !== 'LOST_PHONE_LINK' || link.purpose !== 'SENSITIVE_ACTION' || link.status !== 'SENT' || link.expiresAt <= now || !link.recoveryRequestId) { fail(response, 400, 'RECOVERY_INVALID', 'The recovery link is invalid or expired.'); return; }
      const phoneChallenge = await prisma.authChallenge.findFirst({ where: { recoveryRequestId: link.recoveryRequestId, purpose: 'CONTACT_CHANGE', actionScope: 'LOST_PHONE_RECOVERY', status: 'SENT', expiresAt: { gt: now }, attempts: { lt: 5 } } });
      if (!phoneChallenge || !phoneChallenge.codeHash || !verifyOtp(phoneChallenge.id, parsed.data.code, phoneChallenge.codeHash, config.AUTH_CHALLENGE_SECRET)) {
        if (phoneChallenge) await recordChallengeFailure(prisma, phoneChallenge.id);
        fail(response, 400, 'RECOVERY_INVALID', 'The recovery code is invalid or expired.'); return;
      }
      const recovery = await prisma.recoveryRequest.findUnique({ where: { id: link.recoveryRequestId }, include: { user: true } });
      if (!recovery || recovery.status !== 'APPROVED_PHONE_PENDING' || !recovery.user.phoneNormalized) { fail(response, 400, 'RECOVERY_INVALID', 'The recovery request is not approved.'); return; }
      const [owner, reserved] = await Promise.all([
        prisma.user.findUnique({ where: { phoneNormalized: recovery.newPhoneNormalized }, select: { id: true } }),
        prisma.reservedIdentifier.findFirst({ where: { normalized: recovery.newPhoneNormalized, releaseAt: { gt: now } }, select: { id: true } }),
      ]);
      if (owner || reserved) { fail(response, 409, 'IDENTIFIER_UNAVAILABLE', 'The replacement phone cannot be activated.'); return; }
      await prisma.$transaction(async (tx) => {
        const valid = await tx.recoveryRequest.updateMany({ where: { id: recovery.id, status: 'APPROVED_PHONE_PENDING' }, data: { status: 'COMPLETED', completedAt: now } });
        if (!valid.count) throw new Error('RECOVERY_ALREADY_COMPLETED');
        const linkUsed = await tx.authChallenge.updateMany({ where: { id: link.id, status: 'SENT', consumedAt: null, expiresAt: { gt: now } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
        const phoneUsed = await tx.authChallenge.updateMany({ where: { id: phoneChallenge.id, status: 'SENT', consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
        if (!linkUsed.count || !phoneUsed.count) throw new Error('RECOVERY_CHALLENGE_USED');
        await tx.reservedIdentifier.create({ data: { kind: 'PHONE', normalized: recovery.user.phoneNormalized!, ownerId: recovery.userId, releaseAt: new Date(now.getTime() + 30 * 86_400_000) } });
        await tx.user.update({ where: { id: recovery.userId }, data: { phone: recovery.newPhoneNormalized, phoneNormalized: recovery.newPhoneNormalized, phoneVerifiedAt: now } });
        await tx.session.updateMany({ where: { userId: recovery.userId, revokedAt: null }, data: { revokedAt: now } });
        await tx.ssoSession.updateMany({ where: { userId: recovery.userId, revokedAt: null }, data: { revokedAt: now } });
        await tx.authChallenge.updateMany({ where: { userId: recovery.userId, id: { notIn: [link.id, phoneChallenge.id] }, status: { in: ['CREATED', 'SENT'] } }, data: { status: 'EXPIRED' } });
        await tx.auditEvent.create({ data: { actorId: recovery.userId, action: 'LOST_PHONE_RECOVERY_COMPLETED', entityType: 'RecoveryRequest', entityId: recovery.id, ipAddress: request.ip, userAgent: request.get('User-Agent') } });
        await tx.notification.create({ data: { userId: recovery.userId, type: 'PHONE_RECOVERED', title: 'Phone number updated', message: 'Your replacement phone was verified. Sign in again with your password.', link: null } });
      }, { isolationLevel: 'Serializable' });
      clearAuthenticationCookies(response, config);
      response.status(200).json({ data: { recovered: true, message: 'Phone updated. Sign in again with your password.' } });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Phone recovery is temporarily unavailable.'); }
  });

  router.post('/account/closure/request', authenticatedAccount, ipLimiter, async (request, response) => {
    const parsed = closureInput.safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'The closure request is invalid.'); return; }
    if (!prisma || !config.AUTH_CHALLENGE_SECRET) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Account closure is temporarily unavailable.'); return; }
    try {
      const now = new Date(); const user = await prisma.user.findUnique({ where: { id: request.auth!.userId }, include: { credential: true, roles: true } });
      const challenge = await prisma.authChallenge.findUnique({ where: { id: parsed.data.challengeId } });
      if (!user || !user.credential || !challenge || challenge.userId !== user.id || challenge.purpose !== 'SENSITIVE_ACTION' || challenge.actionScope !== 'ACCOUNT_CLOSURE' || challenge.status !== 'SENT' || challenge.expiresAt <= now || challenge.attempts >= 5) { fail(response, 400, 'STEP_UP_INVALID', 'Fresh password and SMS verification are required.'); return; }
      if (!await verifyPassword(parsed.data.password, user.credential.passwordHash)) { fail(response, 401, 'REAUTHENTICATION_FAILED', 'Password reauthentication failed.'); return; }
      if (!challenge.codeHash || !verifyOtp(challenge.id, parsed.data.code, challenge.codeHash, config.AUTH_CHALLENGE_SECRET)) {
        await recordChallengeFailure(prisma, challenge.id);
        fail(response, 400, 'STEP_UP_INVALID', 'Fresh password and SMS verification are required.'); return;
      }
      const role = user.roles[0]?.role;
      if (!role || role === 'HOST') { fail(response, 403, 'CLOSURE_NOT_AVAILABLE', 'This identity cannot use this closure flow.'); return; }
      const result = await prisma.$transaction(async (tx) => {
        const consumed = await tx.authChallenge.updateMany({ where: { id: challenge.id, userId: user.id, purpose: 'SENSITIVE_ACTION', actionScope: 'ACCOUNT_CLOSURE', status: 'SENT', consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
        if (!consumed.count) throw new Error('STEP_UP_ALREADY_USED');
        const [openSupport, activeRequests, activeOffers] = await Promise.all([
          role === 'CLIENT' ? tx.supportCase.findMany({ where: { clientId: user.id, status: { in: ['OPEN', 'IN_PROGRESS'] } }, select: { id: true, status: true } }) : [],
          role === 'CLIENT' ? tx.marketplaceRequest.findMany({ where: { clientId: user.id, status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] } }, select: { id: true, status: true } }) : [],
          role === 'CLIENT'
            ? tx.offer.findMany({ where: { request: { is: { clientId: user.id } }, OR: [
              { status: 'PENDING' },
              { status: 'ACCEPTED', order: { is: { status: { in: ['OFFER_ACCEPTED', 'SELLER_CONFIRMED', 'PREPARING', 'READY', 'DISPATCHED'] } } } },
            ] }, select: { id: true, status: true } })
            : tx.offer.findMany({ where: { sellerId: user.id, OR: [
              { status: 'PENDING' },
              { status: 'ACCEPTED', order: { is: { status: { in: ['OFFER_ACCEPTED', 'SELLER_CONFIRMED', 'PREPARING', 'READY', 'DISPATCHED'] } } } },
            ] }, select: { id: true, status: true } }),
        ]);
        const blockers = [
          ...activeRequests.map((item) => ({ type: 'PENDING_CLIENT_REQUEST', id: item.id, status: item.status })),
          ...activeOffers.map((item) => ({
            type: item.status === 'ACCEPTED'
              ? role === 'CLIENT' ? 'ACTIVE_CLIENT_ORDER' : 'ACTIVE_SELLER_ORDER'
              : role === 'CLIENT' ? 'PENDING_CLIENT_OFFER' : 'PENDING_SELLER_OFFER',
            id: item.id,
            status: item.status,
          })),
          ...openSupport.map((item) => ({ type: 'UNRESOLVED_SUPPORT', id: item.id, status: item.status })),
        ];
        const status = blockers.length ? 'BLOCKED' as const : role === 'SELLER' ? 'PENDING_HOST_REVIEW' as const : 'COMPLETED' as const;
        const closure = await tx.accountClosureRequest.create({ data: { userId: user.id, status, reason: parsed.data.reason, blockers } });
        if (status === 'COMPLETED') {
          await tx.user.update({ where: { id: user.id }, data: { identityStatus: 'CLOSED', isActive: false, closedAt: now, emailReservedUntil: new Date(now.getTime() + 30 * 86_400_000), phoneReservedUntil: user.phoneNormalized ? new Date(now.getTime() + 30 * 86_400_000) : null } });
          await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } });
          await tx.ssoSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } });
          if (user.emailVerifiedAt && deliveryReady(config, 'email').configured && config.NOTIFICATION_ENCRYPTION_KEY) await queueNotification(tx, config, 'email', user.emailNormalized, 'ACCOUNT_CLOSED', { occurredAt: now.toISOString() }, `client-account-closed:${closure.id}`);
        }
        if (status === 'PENDING_HOST_REVIEW') {
          const host = await tx.user.findFirst({ where: { roles: { some: { role: 'HOST' } }, identityStatus: 'ACTIVE' }, select: { id: true } });
          if (host) await tx.notification.create({ data: { userId: host.id, type: 'SELLER_CLOSURE_REVIEW', title: 'Seller closure request', message: 'A Seller requested business closure and Host review.', link: '/admin/users' } });
        }
        await tx.auditEvent.create({ data: { actorId: user.id, action: 'ACCOUNT_CLOSURE_REQUESTED', entityType: 'AccountClosureRequest', entityId: closure.id, details: { status, blockers }, ipAddress: request.ip, userAgent: request.get('User-Agent') } });
        return { id: closure.id, status, blockers };
      }, { isolationLevel: 'Serializable' });
      if (result.status === 'COMPLETED') clearAuthenticationCookies(response, config);
      response.status(result.status === 'PENDING_HOST_REVIEW' ? 202 : 200).json({ data: result });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Account closure is temporarily unavailable.'); }
  });

  router.get('/host/account-closures', hostOnly, async (_request, response) => {
    const prisma = db(); if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Closure requests are unavailable.'); return; }
    try {
      const items = await prisma.accountClosureRequest.findMany({ where: { status: 'PENDING_HOST_REVIEW' }, orderBy: { requestedAt: 'asc' }, take: 100, include: { user: { select: { id: true, email: true, sellerProfile: { select: { name: true, shopName: true } } } } } });
      response.status(200).json({ data: items });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Closure requests are unavailable.'); }
  });

  router.post('/host/account-closures/:requestId/review', hostOnly, async (request, response) => {
    const parsed = z.object({ decision: z.enum(['APPROVE', 'REJECT']), reason: z.string().trim().min(1).max(1000) }).strict().safeParse(request.body);
    const prisma = db(); if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'A closure decision and reason are required.'); return; }
    if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Closure review is unavailable.'); return; }
    const requestId = Array.isArray(request.params.requestId) ? request.params.requestId[0] : request.params.requestId;
    try {
      const now = new Date();
      const result = await prisma.$transaction(async (tx) => {
        const closure = await tx.accountClosureRequest.findUnique({ where: { id: requestId }, include: { user: { include: { roles: true } } } });
        if (!closure || closure.status !== 'PENDING_HOST_REVIEW' || closure.user.identityStatus !== 'ACTIVE') return null;
        if (parsed.data.decision === 'REJECT') {
          await tx.accountClosureRequest.update({ where: { id: closure.id }, data: { status: 'REJECTED', reason: parsed.data.reason, reviewerId: request.auth!.userId, reviewedAt: now } });
          await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'ACCOUNT_CLOSURE_REJECTED', entityType: 'AccountClosureRequest', entityId: closure.id, details: { reason: parsed.data.reason }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
          return { status: 'REJECTED' as const };
        }
        const user = closure.user;
        if (user.roles.some(({ role }) => role === 'SELLER')) {
          const activeOffers = await tx.offer.findMany({ where: { sellerId: user.id, OR: [
            { status: 'PENDING' },
            { status: 'ACCEPTED', order: { is: { status: { in: ['OFFER_ACCEPTED', 'SELLER_CONFIRMED', 'PREPARING', 'READY', 'DISPATCHED'] } } } },
          ] }, select: { id: true, status: true } });
          const currentBlockers: ClosureBlocker[] = activeOffers.map((item) => ({ type: item.status === 'ACCEPTED' ? 'ACTIVE_SELLER_ORDER' : 'PENDING_SELLER_OFFER', id: item.id, status: item.status }));
          if (currentBlockers.length) {
            await tx.accountClosureRequest.update({ where: { id: closure.id }, data: { status: 'BLOCKED', blockers: currentBlockers, reason: parsed.data.reason } });
            await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'SELLER_CLOSURE_BLOCKED_BY_ACTIVE_OFFERS', entityType: 'AccountClosureRequest', entityId: closure.id, details: { currentBlockers }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
            return { status: 'BLOCKED' as const, blockers: currentBlockers, reviewRequired: true };
          }
          if (Array.isArray(closure.blockers) && closure.blockers.length > 0 && closureBlockersChanged(closure.blockers, currentBlockers)) {
            await tx.accountClosureRequest.update({ where: { id: closure.id }, data: { blockers: currentBlockers } });
            await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'SELLER_CLOSURE_BLOCKERS_REFRESHED', entityType: 'AccountClosureRequest', entityId: closure.id, details: { previousBlockers: closure.blockers, currentBlockers, reason: parsed.data.reason }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
            return { status: 'PENDING_HOST_REVIEW' as const, blockers: currentBlockers, reviewRequired: true };
          }
        }
        await tx.user.update({ where: { id: user.id }, data: { identityStatus: 'CLOSED', isActive: false, closedAt: now, emailReservedUntil: new Date(now.getTime() + 30 * 86_400_000), phoneReservedUntil: user.phoneNormalized ? new Date(now.getTime() + 30 * 86_400_000) : null } });
        await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } });
        await tx.ssoSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } });
        await tx.accountClosureRequest.update({ where: { id: closure.id }, data: { status: 'COMPLETED', reason: parsed.data.reason, reviewerId: request.auth!.userId, reviewedAt: now, completedAt: now } });
        await tx.notification.create({ data: { userId: user.id, type: 'ACCOUNT_CLOSED', title: 'Business closure completed', message: 'Host completed the Seller business closure request.', link: null } });
        if (user.emailVerifiedAt && deliveryReady(config, 'email').configured && config.NOTIFICATION_ENCRYPTION_KEY) await queueNotification(tx, config, 'email', user.emailNormalized, 'ACCOUNT_CLOSED', { occurredAt: now.toISOString() }, `seller-account-closed:${closure.id}`);
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'SELLER_ACCOUNT_CLOSED', entityType: 'User', entityId: user.id, details: { requestId: closure.id, reason: parsed.data.reason, blockers: closure.blockers }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        return { status: 'COMPLETED' as const };
      }, { isolationLevel: 'Serializable' });
      if (!result) { fail(response, 404, 'CLOSURE_NOT_FOUND', 'Pending closure request was not found.'); return; }
      response.status(200).json({ data: result });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Closure review is unavailable.'); }
  });

  router.get('/host/phone-recoveries', hostOnly, async (_request, response) => {
    const prisma = db(); if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Recovery requests are unavailable.'); return; }
    try { response.status(200).json({ data: await prisma.recoveryRequest.findMany({ where: { status: { in: ['PENDING_HOST_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED'] } }, orderBy: { createdAt: 'asc' }, take: 100, include: { user: { select: { id: true, email: true, phone: true, clientProfile: { select: { name: true } }, sellerProfile: { select: { name: true, shopName: true } } } } } }) }); }
    catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Recovery requests are unavailable.'); }
  });

  router.post('/host/phone-recoveries/:requestId/review', hostOnly, async (request, response) => {
    const parsed = z.object({ decision: z.enum(['APPROVE', 'ADDITIONAL_INFORMATION_REQUIRED', 'REJECT']), reason: z.string().trim().min(1).max(1000) }).strict().safeParse(request.body);
    const prisma = db(); if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'A recovery decision and reason are required.'); return; }
    if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Recovery review is unavailable.'); return; }
    if (parsed.data.decision === 'APPROVE' && (!config.AUTH_CHALLENGE_SECRET || !config.NOTIFICATION_ENCRYPTION_KEY)) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Phone recovery is temporarily unavailable.'); return; }
    const requestId = Array.isArray(request.params.requestId) ? request.params.requestId[0] : request.params.requestId;
    try {
      const now = new Date();
      const result = await prisma.$transaction(async (tx) => {
        const recovery = await tx.recoveryRequest.findUnique({ where: { id: requestId }, include: { user: true } });
        if (!recovery || !['PENDING_HOST_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED'].includes(recovery.status)) return null;
        const status = parsed.data.decision === 'APPROVE' ? 'APPROVED_PHONE_PENDING' as const : parsed.data.decision === 'REJECT' ? 'REJECTED' as const : 'ADDITIONAL_INFORMATION_REQUIRED' as const;
        await tx.recoveryRequest.update({ where: { id: recovery.id }, data: { status, decision: parsed.data.reason, reviewerId: request.auth!.userId, reviewedAt: now } });
        if (parsed.data.decision === 'APPROVE') {
          const emailToken = createOpaqueToken(); const emailChallengeId = createOpaqueToken().slice(0, 24); const phoneChallengeId = createOpaqueToken().slice(0, 24); const code = createOtp();
          await tx.authChallenge.createMany({ data: [
            { id: emailChallengeId, userId: recovery.userId, recoveryRequestId: recovery.id, purpose: 'SENSITIVE_ACTION', actionScope: 'LOST_PHONE_LINK', status: 'CREATED', identifier: recovery.user.emailNormalized, tokenHash: hashOpaqueToken(emailToken), expiresAt: new Date(now.getTime() + 30 * 60_000), resendWindowStartedAt: now },
            { id: phoneChallengeId, userId: recovery.userId, recoveryRequestId: recovery.id, purpose: 'CONTACT_CHANGE', actionScope: 'LOST_PHONE_RECOVERY', status: 'CREATED', identifier: recovery.newPhoneNormalized, codeHash: hashOtp(phoneChallengeId, code, config.AUTH_CHALLENGE_SECRET!), expiresAt: new Date(now.getTime() + 5 * 60_000), resendWindowStartedAt: now },
          ] });
          await queueNotification(tx, config, 'email', recovery.user.emailNormalized, 'LOST_PHONE_RECOVERY_APPROVED', { url: `${config.AUTH_APP_URL}/recover-phone?token=${encodeURIComponent(emailToken)}` }, `lost-phone-link:${emailChallengeId}`, emailChallengeId);
          await queueNotification(tx, config, 'sms', recovery.newPhoneNormalized, 'LOST_PHONE_RECOVERY_CODE', { code }, `lost-phone-code:${phoneChallengeId}`, phoneChallengeId);
        } else {
          const oldStatus = parsed.data.decision === 'REJECT' ? 'REJECTED' : 'ADDITIONAL_INFORMATION_REQUIRED';
          await tx.authChallenge.updateMany({ where: { recoveryRequestId: recovery.id, status: { in: ['CREATED', 'SENT'] } }, data: { status: 'EXPIRED' } });
          if (oldStatus === 'REJECTED' && deliveryReady(config, 'email').configured && config.NOTIFICATION_ENCRYPTION_KEY) await queueNotification(tx, config, 'email', recovery.user.emailNormalized, 'LOST_PHONE_RECOVERY_DECISION', { decision: 'REJECTED', reason: parsed.data.reason }, `lost-phone-rejected:${recovery.id}`);
        }
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: `LOST_PHONE_RECOVERY_${parsed.data.decision}`, entityType: 'RecoveryRequest', entityId: recovery.id, details: { reason: parsed.data.reason }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        return { status };
      }, { isolationLevel: 'Serializable' });
      if (!result) { fail(response, 404, 'RECOVERY_NOT_FOUND', 'Pending recovery request was not found.'); return; }
      response.status(200).json({ data: result });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Recovery review is unavailable.'); }
  });

  router.get('/host/account-appeals', hostOnly, async (_request, response) => {
    const prisma = db(); if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Appeals are unavailable.'); return; }
    try { response.status(200).json({ data: await prisma.accountAppeal.findMany({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } }, orderBy: { submittedAt: 'asc' }, take: 100, select: { id: true, userId: true, reason: true, status: true, submittedAt: true } }) }); }
    catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Appeals are unavailable.'); }
  });

  router.post('/central/appeals/request', ipLimiter, async (request, response) => {
    const parsed = appealRequestInput.safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Appeal request is invalid.'); return; }
    if (!prisma || !config.AUTH_CHALLENGE_SECRET || !config.NOTIFICATION_ENCRYPTION_KEY) { response.status(202).json({ data: { accepted: true, challengeId: createOpaqueToken().slice(0, 24) } }); return; }
    try {
      const raw = parsed.data.identifier;
      const phone = normalizePhone(raw);
      const user = await prisma.user.findFirst({ where: raw.includes('@') ? { emailNormalized: normalizeEmailAddress(raw) } : { phoneNormalized: phone ?? raw }, include: { credential: true } });
      const code = createOtp(); const challengeId = createOpaqueToken().slice(0, 24); const now = new Date();
      const eligible = Boolean(user && user.credential && ['SUSPENDED', 'RESTRICTED'].includes(user.identityStatus) && user.phoneVerifiedAt && user.phoneNormalized && await verifyPassword(parsed.data.password, user.credential.passwordHash) && deliveryReady(config, 'sms').configured);
      await prisma.$transaction(async (tx) => {
        await tx.authChallenge.create({ data: { id: challengeId, userId: eligible ? user!.id : null, purpose: 'SENSITIVE_ACTION', actionScope: 'ACCOUNT_APPEAL', status: eligible ? 'CREATED' : 'EXPIRED', identifier: eligible ? user!.phoneNormalized! : raw.slice(0, 254), ...(eligible ? { codeHash: hashOtp(challengeId, code, config.AUTH_CHALLENGE_SECRET!) } : {}), expiresAt: new Date(now.getTime() + 5 * 60_000), resendWindowStartedAt: now } });
        if (eligible) await queueNotification(tx, config, 'sms', user!.phoneNormalized!, 'ACCOUNT_APPEAL', { code }, `account-appeal:${challengeId}`, challengeId);
      });
      response.status(202).json({ data: { accepted: true, challengeId } });
    } catch { response.status(202).json({ data: { accepted: true, challengeId: createOpaqueToken().slice(0, 24) } }); }
  });

  router.post('/central/appeals', ipLimiter, async (request, response) => {
    const parsed = appealSubmitInput.safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Appeal details are invalid.'); return; }
    if (!prisma || !config.AUTH_CHALLENGE_SECRET) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Appeal submission is temporarily unavailable.'); return; }
    try {
      const now = new Date();
      const challenge = await prisma.authChallenge.findUnique({ where: { id: parsed.data.challengeId } });
      if (!challenge || challenge.purpose !== 'SENSITIVE_ACTION' || challenge.actionScope !== 'ACCOUNT_APPEAL' || challenge.status !== 'SENT' || challenge.expiresAt <= now || challenge.attempts >= 5 || !challenge.userId) { fail(response, 400, 'APPEAL_VERIFICATION_INVALID', 'The verification request is invalid or expired.'); return; }
      if (!challenge.codeHash || !verifyOtp(challenge.id, parsed.data.code, challenge.codeHash, config.AUTH_CHALLENGE_SECRET)) {
        await recordChallengeFailure(prisma, challenge.id);
        fail(response, 400, 'APPEAL_VERIFICATION_INVALID', 'The verification request is invalid or expired.'); return;
      }
      const result = await prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: challenge.userId! }, select: { identityStatus: true } });
        if (!user || !['SUSPENDED', 'RESTRICTED'].includes(user.identityStatus)) throw new Error('APPEAL_NOT_ELIGIBLE');
        const consumed = await tx.authChallenge.updateMany({ where: { id: challenge.id, purpose: 'SENSITIVE_ACTION', actionScope: 'ACCOUNT_APPEAL', status: 'SENT', consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
        if (!consumed.count) throw new Error('APPEAL_CHALLENGE_USED');
        const appeal = await tx.accountAppeal.create({ data: { userId: challenge.userId!, reason: parsed.data.reason } });
        await tx.auditEvent.create({ data: { actorId: challenge.userId, action: 'ACCOUNT_APPEAL_SUBMITTED', entityType: 'AccountAppeal', entityId: appeal.id, ipAddress: request.ip, userAgent: request.get('User-Agent') } });
        const host = await tx.user.findFirst({ where: { roles: { some: { role: 'HOST' } }, identityStatus: 'ACTIVE' }, select: { id: true } });
        if (host) await tx.notification.create({ data: { userId: host.id, type: 'ACCOUNT_APPEAL_SUBMITTED', title: 'Account appeal submitted', message: 'An account appeal is waiting for review.', link: '/admin/users' } });
        return { id: appeal.id, status: appeal.status };
      }, { isolationLevel: 'Serializable' });
      response.status(201).json({ data: result });
    } catch { fail(response, 400, 'APPEAL_VERIFICATION_INVALID', 'The verification request is invalid or expired.'); }
  });

  router.post('/host/account-appeals/:appealId/review', hostOnly, async (request, response) => {
    const parsed = z.object({ decision: z.enum(['APPROVED', 'REJECTED']), reason: z.string().trim().min(1).max(1000) }).strict().safeParse(request.body);
    const prisma = db(); if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'An appeal decision and reason are required.'); return; }
    if (!prisma) { fail(response, 503, 'AUTH_UNAVAILABLE', 'Appeal review is unavailable.'); return; }
    const appealId = Array.isArray(request.params.appealId) ? request.params.appealId[0] : request.params.appealId;
    try {
      const result = await prisma.$transaction(async (tx) => {
        const appeal = await tx.accountAppeal.findUnique({ where: { id: appealId } });
        if (!appeal || !['SUBMITTED', 'UNDER_REVIEW'].includes(appeal.status)) return null;
        const now = new Date();
        await tx.accountAppeal.update({ where: { id: appeal.id }, data: { status: parsed.data.decision, decision: parsed.data.reason, reviewerId: request.auth!.userId, reviewedAt: now } });
        if (parsed.data.decision === 'APPROVED') await tx.user.updateMany({ where: { id: appeal.userId, identityStatus: { in: ['SUSPENDED', 'RESTRICTED'] } }, data: { identityStatus: 'ACTIVE', isActive: true } });
        await tx.notification.create({ data: { userId: appeal.userId, type: `ACCOUNT_APPEAL_${parsed.data.decision}`, title: parsed.data.decision === 'APPROVED' ? 'Appeal approved' : 'Appeal rejected', message: parsed.data.reason, link: null } });
        const appealedUser = await tx.user.findUnique({ where: { id: appeal.userId }, select: { emailNormalized: true, emailVerifiedAt: true } });
        if (appealedUser?.emailVerifiedAt && deliveryReady(config, 'email').configured && config.NOTIFICATION_ENCRYPTION_KEY) await queueNotification(tx, config, 'email', appealedUser.emailNormalized, `ACCOUNT_APPEAL_${parsed.data.decision}`, { reason: parsed.data.reason }, `account-appeal-decision:${appeal.id}`);
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: `ACCOUNT_APPEAL_${parsed.data.decision}`, entityType: 'AccountAppeal', entityId: appeal.id, details: { userId: appeal.userId, reason: parsed.data.reason }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        return { status: parsed.data.decision };
      });
      if (!result) { fail(response, 404, 'APPEAL_NOT_FOUND', 'Pending appeal was not found.'); return; }
      response.status(200).json({ data: result });
    } catch { fail(response, 503, 'AUTH_UNAVAILABLE', 'Appeal review is unavailable.'); }
  });

  const logout: RequestHandler = async (request, response) => {
    const rawApplication = request.query.application;
    const parsedApplication = rawApplication === undefined ? undefined : logoutApplicationInput.safeParse(rawApplication);
    if (parsedApplication && !parsedApplication.success) { fail(response, 400, 'VALIDATION_ERROR', 'The workspace sign-out request is invalid.'); return; }
    const application = parsedApplication?.success ? parsedApplication.data : undefined;
    const workspaceCookie = application ? `talel_${application.toLowerCase()}_session` : undefined;
    const candidates = [
      ...(workspaceCookie ? [{ kind: 'APPLICATION' as const, token: readCookie(request, workspaceCookie), application }] : []),
      { kind: 'SSO' as const, token: readCookie(request, 'talel_sso') },
      { kind: 'LEGACY' as const, token: readCookie(request, 'talel_session') },
      ...(!application ? (['CLIENT', 'SELLER', 'ADMIN'] as const).map((candidateApplication) => ({
        kind: 'APPLICATION' as const,
        token: readCookie(request, `talel_${candidateApplication.toLowerCase()}_session`),
        application: candidateApplication,
      })) : []),
    ].filter((candidate): candidate is typeof candidate & { token: string } => Boolean(candidate.token));
    const prisma = db();
    if (candidates.length > 0 && !prisma) {
      fail(response, 503, 'AUTH_UNAVAILABLE', 'Sign-out is temporarily unavailable.');
      return;
    }
    if (candidates.length > 0 && prisma) {
      try {
        const now = new Date();
        const inactivityCutoff = new Date(now.getTime() - config.SESSION_INACTIVITY_DAYS * 86_400_000);
        let userId: string | undefined;
        for (const candidate of candidates) {
          const tokenHash = hashOpaqueToken(candidate.token);
          if (candidate.kind === 'SSO') {
            const session = await prisma.ssoSession.findFirst({ where: {
              tokenHash, revokedAt: null, expiresAt: { gt: now },
              OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }],
              lastActivityAt: { gt: inactivityCutoff },
            }, select: { userId: true } });
            if (session) { userId = session.userId; break; }
          } else {
            const session = await prisma.session.findFirst({ where: {
              tokenHash, revokedAt: null, expiresAt: { gt: now },
              OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }],
              lastActivityAt: { gt: inactivityCutoff },
              ...(candidate.kind === 'APPLICATION' && candidate.application
                ? { kind: 'APPLICATION', application: candidate.application }
                : {}),
            }, select: { userId: true } });
            if (session) { userId = session.userId; break; }
          }
        }
        if (userId) await prisma.$transaction(async (tx) => {
          const revokedApps = await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
          const revokedSso = await tx.ssoSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
          const count = revokedApps.count + revokedSso.count;
          if (count > 0) await tx.auditEvent.create({
            data: {
              actorId: userId,
              action: 'GLOBAL_LOGOUT',
              entityType: 'User',
              entityId: userId,
              details: { sessionsRevoked: count },
              ipAddress: request.ip,
              userAgent: request.get('User-Agent'),
              correlationId: request.get('X-Correlation-Id'),
            },
          });
          if (count > 0 && (application === 'CLIENT' || application === 'SELLER')) {
            const workspace = application === 'CLIENT' ? 'Client' : 'Seller';
            await tx.notification.create({ data: {
              userId,
              type: 'DEVICE_SIGNED_OUT',
              title: 'Device signed out',
              message: `You signed out from the ${workspace} interface. All active sessions for this account were ended.`,
              link: application === 'CLIENT' ? '/client/profile' : '/seller/profile',
            } });
          }
        });
      } catch {
        fail(response, 503, 'AUTH_UNAVAILABLE', 'Sign-out is temporarily unavailable.');
        return;
      }
    }
    clearAuthenticationCookies(response, config);
    response.status(204).end();
  };
  router.post('/sso/logout', logout);
  return router;
}
