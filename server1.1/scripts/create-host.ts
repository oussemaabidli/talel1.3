import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { assertDevelopmentSeedTarget } from '../src/config/database-target.js';
import { normalizeEmailAddress } from '../src/domain/email.js';
import { hashPassword, isCommonPassword } from '../src/auth/password.js';

const emailSchema = z.string().trim().email().max(254);
const phoneSchema = z.string().trim().regex(/^\+[1-9]\d{7,14}$/);
const prisma = new PrismaClient();

async function createDevelopmentHost() {
  assertDevelopmentSeedTarget(process.env.DATABASE_URL, process.env.NODE_ENV);

  const parsedEmail = emailSchema.safeParse(process.env.INITIAL_HOST_EMAIL);
  const parsedPhone = phoneSchema.safeParse(process.env.INITIAL_HOST_PHONE);
  const password = process.env.INITIAL_HOST_PASSWORD;
  if (!parsedEmail.success || !parsedPhone.success || !password || password.length < 12 || password.length > 128 || isCommonPassword(password)) {
    throw new Error('Set a valid INITIAL_HOST_EMAIL, an E.164 INITIAL_HOST_PHONE, and a 12-128 character INITIAL_HOST_PASSWORD in the ignored development .env file.');
  }

  const email = parsedEmail.data.trim();
  const emailNormalized = normalizeEmailAddress(email);
  const existing = await prisma.user.findUnique({
    where: { emailNormalized },
    select: { id: true },
  });
  if (existing) {
    throw new Error('That email is already registered. No account or password was changed.');
  }

  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const now = new Date();
    const host = await tx.user.create({
      data: {
        email, emailNormalized, phone: parsedPhone.data, phoneNormalized: parsedPhone.data,
        emailVerifiedAt: now, phoneVerifiedAt: now, identityStatus: 'ACTIVE',
        roles: { create: { role: 'HOST' } }, credential: { create: { passwordHash } },
      }, select: { id: true },
    });
    await tx.auditEvent.create({ data: { actorId: host.id, action: 'HOST_INITIAL_SETUP', entityType: 'User', entityId: host.id } });
  });
  console.log('Development Host account created.');
}

try {
  await createDevelopmentHost();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Development Host account was not created.');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
