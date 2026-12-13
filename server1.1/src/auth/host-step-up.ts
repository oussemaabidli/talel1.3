import type { PrismaClient } from '@prisma/client';
import type { RequestHandler } from 'express';
import type { AppConfig } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { verifyOtp } from './challenge.js';

export type HostStepUpScope = 'ACCOUNT_STATUS' | 'SELLER_DECISION' | 'ACCOUNT_CLOSURE' | 'ACCOUNT_APPEAL' | 'PHONE_RECOVERY';

export function requireHostStepUp(config: AppConfig, scope: HostStepUpScope, suppliedPrisma?: PrismaClient): RequestHandler {
  return async (request, response, next) => {
    if (!request.auth?.roles.includes('HOST')) { response.status(403).json({ error: { code: 'ROLE_REQUIRED', message: 'Host access is required.' } }); return; }
    const challengeId = request.get('X-Talel-Step-Up-Challenge');
    const code = request.get('X-Talel-Step-Up-Code');
    if (!challengeId || !code) { response.status(428).json({ error: { code: 'STEP_UP_REQUIRED', message: 'Fresh password and SMS verification are required for this Host action.', scope } }); return; }
    const prisma = suppliedPrisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);
    if (!prisma || !config.AUTH_CHALLENGE_SECRET) { response.status(503).json({ error: { code: 'STEP_UP_UNAVAILABLE', message: 'Host reauthentication is temporarily unavailable.' } }); return; }
    try {
      const now = new Date();
      const [user, challenge] = await Promise.all([
        prisma.user.findUnique({ where: { id: request.auth.userId }, select: { id: true, isActive: true, identityStatus: true, roles: { select: { role: true } } } }),
        prisma.authChallenge.findUnique({ where: { id: challengeId } }),
      ]);
      if (!user || !user.isActive || user.identityStatus !== 'ACTIVE' || user.roles.length !== 1 || user.roles[0]?.role !== 'HOST') { response.status(401).json({ error: { code: 'INVALID_SESSION', message: 'Host session is no longer valid.' } }); return; }
      if (!challenge || challenge.userId !== request.auth.userId || challenge.purpose !== 'SENSITIVE_ACTION' || challenge.actionScope !== `HOST_ADMIN:${scope}` || challenge.status !== 'SENT' || challenge.expiresAt <= now || challenge.attempts >= 5) { response.status(400).json({ error: { code: 'STEP_UP_INVALID', message: 'Fresh password and SMS verification are required.' } }); return; }
      if (!challenge.codeHash || !verifyOtp(challenge.id, code, challenge.codeHash, config.AUTH_CHALLENGE_SECRET)) {
        await prisma.$transaction(async (tx) => {
          const changed = await tx.authChallenge.updateMany({ where: { id: challenge.id, status: 'SENT', attempts: { lt: 5 } }, data: { attempts: { increment: 1 } } });
          const updated = changed.count ? await tx.authChallenge.findUnique({ where: { id: challenge.id }, select: { attempts: true } }) : null;
          if (updated && updated.attempts >= 5) await tx.authChallenge.updateMany({ where: { id: challenge.id, status: 'SENT', attempts: { gte: 5 } }, data: { status: 'LOCKED' } });
          await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'HOST_STEP_UP_REJECTED', entityType: 'AuthChallenge', entityId: challenge.id, details: { scope, attempts: updated?.attempts ?? challenge.attempts }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        });
        response.status(400).json({ error: { code: 'STEP_UP_INVALID', message: 'Fresh password and SMS verification are required.' } }); return;
      }
      const consumed = await prisma.authChallenge.updateMany({ where: { id: challenge.id, userId: request.auth.userId, purpose: 'SENSITIVE_ACTION', actionScope: `HOST_ADMIN:${scope}`, status: 'SENT', consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } }, data: { status: 'CONSUMED', consumedAt: now, verifiedAt: now } });
      if (!consumed.count) { response.status(409).json({ error: { code: 'STEP_UP_ALREADY_USED', message: 'This verification has already been used.' } }); return; }
      await prisma.auditEvent.create({ data: { actorId: request.auth.userId, action: 'HOST_STEP_UP_VERIFIED', entityType: 'AuthChallenge', entityId: challenge.id, details: { scope }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
      next();
    } catch { response.status(503).json({ error: { code: 'STEP_UP_UNAVAILABLE', message: 'Host reauthentication is temporarily unavailable.' } }); }
  };
}
