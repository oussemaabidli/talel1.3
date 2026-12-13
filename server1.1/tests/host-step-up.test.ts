import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { hashOtp } from '../src/auth/challenge.js';
import { requireHostStepUp } from '../src/auth/host-step-up.js';
import { parseConfig } from '../src/config/env.js';

const secret = 'test-auth-challenge-secret-with-more-than-32-characters';

function setup(prisma: object, code = '123456', scope = 'ACCOUNT_STATUS', role: 'HOST' | 'CLIENT' = 'HOST', attempts = 0) {
  const config = parseConfig({ NODE_ENV: 'test', AUTH_CHALLENGE_SECRET: secret });
  const challenge = { id: 'challenge_1', userId: 'host_1', purpose: 'SENSITIVE_ACTION', actionScope: `HOST_ADMIN:${scope}`, status: 'SENT', attempts, consumedAt: null, expiresAt: new Date(Date.now() + 60_000), codeHash: hashOtp('challenge_1', code, secret) };
  const app = express();
  app.use((request, _response, next) => { request.auth = { userId: 'host_1', roles: [role] }; next(); });
  app.post('/sensitive', requireHostStepUp(config, scope as 'ACCOUNT_STATUS', prisma as PrismaClient), (_request, response) => { response.status(204).end(); });
  return { app, challenge };
}

function fakePrisma(challenge: object, overrides: Record<string, unknown> = {}) {
  const authChallenge = {
    findUnique: vi.fn(async (query: { select?: Record<string, unknown> }) => query.select ? ({ attempts: ((challenge as { attempts?: number }).attempts ?? 0) + 1 }) : challenge),
    updateMany: vi.fn(async () => ({ count: 1 })),
  };
  const auditEvent = { create: vi.fn(async () => ({})) };
  const tx = { authChallenge, auditEvent };
  return {
    user: { findUnique: vi.fn(async () => ({ id: 'host_1', isActive: true, identityStatus: 'ACTIVE', roles: [{ role: 'HOST' }] })) },
    authChallenge,
    auditEvent,
    tx,
    $transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    ...overrides,
  };
}

describe('Host sensitive-action step-up', () => {
  it('fails closed when the Host action has no fresh SMS proof', async () => {
    const prisma = fakePrisma({});
    const target = setup(prisma);
    const response = await request(target.app).post('/sensitive');
    expect(response.status).toBe(428);
    expect(response.body.error.code).toBe('STEP_UP_REQUIRED');
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('rejects non-Host identities before accepting a challenge', async () => {
    const prisma = fakePrisma({});
    const target = setup(prisma, '123456', 'ACCOUNT_STATUS', 'CLIENT');
    const response = await request(target.app).post('/sensitive').set('X-Talel-Step-Up-Challenge', 'challenge_1').set('X-Talel-Step-Up-Code', '123456');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ROLE_REQUIRED');
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('consumes a correctly scoped SMS challenge once before continuing', async () => {
    const prisma = fakePrisma({});
    const target = setup(prisma, '123456');
    prisma.authChallenge.findUnique.mockResolvedValue(target.challenge as never);
    const response = await request(target.app).post('/sensitive').set('X-Talel-Step-Up-Challenge', 'challenge_1').set('X-Talel-Step-Up-Code', '123456');
    expect(response.status).toBe(204);
    expect(prisma.authChallenge.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 'challenge_1', actionScope: 'HOST_ADMIN:ACCOUNT_STATUS', consumedAt: null }), data: expect.objectContaining({ status: 'CONSUMED' }) }));
    expect(prisma.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'HOST_STEP_UP_VERIFIED' }) }));
  });

  it('rejects incorrect or cross-action codes and counts failed attempts', async () => {
    const prisma = fakePrisma({});
    const target = setup(prisma, '654321');
    prisma.authChallenge.findUnique.mockResolvedValue(target.challenge as never);
    const response = await request(target.app).post('/sensitive').set('X-Talel-Step-Up-Challenge', 'challenge_1').set('X-Talel-Step-Up-Code', '123456');
    expect(response.status).toBe(400);
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'HOST_STEP_UP_REJECTED' }) }));
  });
});
