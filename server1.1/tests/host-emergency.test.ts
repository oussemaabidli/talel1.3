import { generateKeyPairSync, sign } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConfig } from '../src/config/env.js';
import { hashOpaqueToken } from '../src/auth/challenge.js';
import { hostEmergencySigningMessage } from '../src/auth/host-emergency.js';
import { hashPassword } from '../src/auth/password.js';
import { createCentralAuthRouter } from '../src/auth/central-routes.js';
import { getPrismaClient } from '../src/db/prisma.js';

vi.mock('../src/db/prisma.js', () => ({ getPrismaClient: vi.fn() }));

const ownerKey1 = generateKeyPairSync('ed25519');
const ownerKey2 = generateKeyPairSync('ed25519');
const ownerKeys = [ownerKey1, ownerKey2];
const config = parseConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/talel_server_1_1_test',
  HOST_EMERGENCY_PUBLIC_KEY_1: ownerKey1.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
  HOST_EMERGENCY_PUBLIC_KEY_2: ownerKey2.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
});

function signature(keyIndex: number, message: string) {
  return sign(null, Buffer.from(message, 'utf8'), ownerKeys[keyIndex]!.privateKey).toString('base64url');
}

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/v1', createCentralAuthRouter(config));
  return instance;
}

describe('two-key Host emergency recovery', () => {
  beforeEach(() => vi.mocked(getPrismaClient).mockReset());

  it('issues a short-lived, non-cacheable challenge only for the single Host identity', async () => {
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    const tx = {
      hostEmergencyChallenge: { updateMany: vi.fn(async () => ({ count: 0 })), create: vi.fn(async () => ({})) },
      auditEvent: { create: vi.fn(async () => ({})) },
    };
    const prisma = {
      userRoleAssignment: { findMany: vi.fn(async () => [{ userId: 'host_1' }]) },
      user: { findUnique: vi.fn(async () => ({ id: 'host_1', identityStatus: 'ACTIVE' })) },
      $transaction: vi.fn(async (work: (value: typeof tx) => unknown) => work(tx)),
    };
    vi.mocked(getPrismaClient).mockReturnValue(prisma as never);

    const response = await request(app()).post('/api/v1/central/host-emergency/challenge').send({});

    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data.requiredKeyIds).toEqual(['OWNER_KEY_1', 'OWNER_KEY_2']);
    expect(response.body.data.challengeId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(response.body.data.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(tx.hostEmergencyChallenge.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: 'host_1', status: 'PENDING', nonceHash: hashOpaqueToken(response.body.data.nonce) }) }));
    expect(tx.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'HOST_EMERGENCY_CHALLENGE_ISSUED', actorId: null }) }));
    expect(Date.parse(response.body.data.expiresAt)).toBeGreaterThan(Date.now());
    expect(Date.parse(response.body.data.expiresAt)).toBeLessThanOrEqual(expiresAt.getTime() + 1000);
  });

  it('requires both owner signatures, resets only the Host password, revokes credentials, and never creates a session', async () => {
    const nonce = 'A'.repeat(43);
    const challengeId = 'B'.repeat(43);
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    const oldHash = await hashPassword('Previous Host Password 2026!');
    const challenge = {
      id: challengeId, userId: 'host_1', nonceHash: hashOpaqueToken(nonce), status: 'PENDING', attempts: 0,
      expiresAt, user: {
        id: 'host_1', emailNormalized: 'host@example.tn', emailVerifiedAt: null, phoneNormalized: null, phoneVerifiedAt: null,
        identityStatus: 'ACTIVE', roles: [{ role: 'HOST' }], credential: { passwordHash: oldHash },
      },
    };
    let consumed = false;
    const tx = {
      userRoleAssignment: { findMany: vi.fn(async () => [{ userId: 'host_1' }]) },
      hostEmergencyChallenge: { updateMany: vi.fn(async ({ where }: { where: { id?: string } }) => {
        if (where.id === challengeId && !consumed) { consumed = true; return { count: 1 }; }
        return { count: 0 };
      }) },
      userCredential: { updateMany: vi.fn(async () => ({ count: 1 })) },
      passwordHistory: {
        create: vi.fn(async () => ({})),
        findMany: vi.fn(async () => [{ id: 'history_1' }]),
        deleteMany: vi.fn(async () => ({ count: 0 })),
      },
      session: { updateMany: vi.fn(async () => ({ count: 2 })) },
      ssoSession: { updateMany: vi.fn(async () => ({ count: 1 })) },
      device: { updateMany: vi.fn(async () => ({ count: 1 })) },
      authChallenge: { updateMany: vi.fn(async () => ({ count: 3 })) },
      recoveryRequest: { updateMany: vi.fn(async () => ({ count: 0 })) },
      auditEvent: { create: vi.fn(async () => ({})) },
    };
    const prisma = {
      hostEmergencyChallenge: { findUnique: vi.fn(async () => challenge) },
      passwordHistory: { findMany: vi.fn(async () => []) },
      $transaction: vi.fn(async (work: (value: typeof tx) => unknown) => work(tx)),
    };
    vi.mocked(getPrismaClient).mockReturnValue(prisma as never);
    const signingMessage = hostEmergencySigningMessage(challengeId, nonce, expiresAt);
    const payload = {
      challengeId, nonce, newPassword: 'New Host Emergency Password 2026!',
      signatures: [
        { keyId: 'OWNER_KEY_1', signature: signature(0, signingMessage) },
        { keyId: 'OWNER_KEY_2', signature: signature(1, signingMessage) },
      ],
    };
    const server = app();

    const response = await request(server).post('/api/v1/central/host-emergency/complete').send(payload);

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ passwordReset: true, sessionsRevoked: true, signInRequired: true });
    expect(response.body.data.authenticated).toBeUndefined();
    expect(prisma.hostEmergencyChallenge.findUnique).toHaveBeenCalledOnce();
    expect(tx.userCredential.updateMany).toHaveBeenCalledOnce();
    expect(tx.session.updateMany).toHaveBeenCalledOnce();
    expect(tx.ssoSession.updateMany).toHaveBeenCalledOnce();
    expect(tx.device.updateMany).toHaveBeenCalledOnce();
    expect(tx.authChallenge.updateMany).toHaveBeenCalledOnce();
    expect(tx.recoveryRequest.updateMany).toHaveBeenCalledOnce();
    expect(tx.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'HOST_EMERGENCY_RECOVERY_COMPLETED', actorId: null, details: expect.objectContaining({ actorType: 'PROJECT_OWNER_2_OF_2' }) }) }));
  });

  it('rejects a missing or invalid second owner signature and records the failed attempt', async () => {
    const nonce = 'C'.repeat(43);
    const challengeId = 'D'.repeat(43);
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    const challenge = {
      id: challengeId, userId: 'host_1', nonceHash: hashOpaqueToken(nonce), status: 'PENDING', attempts: 0, expiresAt,
      user: { identityStatus: 'ACTIVE', roles: [{ role: 'HOST' }], credential: { passwordHash: await hashPassword('Old Host Password 2026!') } },
    };
    const tx = {
      hostEmergencyChallenge: { updateMany: vi.fn(async () => ({ count: 1 })), findUnique: vi.fn(async () => ({ attempts: 1 })) },
      auditEvent: { create: vi.fn(async () => ({})) },
    };
    const prisma = {
      hostEmergencyChallenge: { findUnique: vi.fn(async () => challenge) },
      $transaction: vi.fn(async (work: (value: typeof tx) => unknown) => work(tx)),
    };
    vi.mocked(getPrismaClient).mockReturnValue(prisma as never);
    const message = hostEmergencySigningMessage(challengeId, nonce, expiresAt);

    const response = await request(app()).post('/api/v1/central/host-emergency/complete').send({
      challengeId, nonce, newPassword: 'New Host Emergency Password 2027!',
      signatures: [
        { keyId: 'OWNER_KEY_1', signature: signature(0, message) },
        { keyId: 'OWNER_KEY_2', signature: signature(1, `${message}tampered`) },
      ],
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('HOST_RECOVERY_INVALID');
    expect(tx.hostEmergencyChallenge.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ attempts: { increment: 1 } }) }));
    expect(tx.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'HOST_EMERGENCY_PROOF_REJECTED' }) }));
  });
});
