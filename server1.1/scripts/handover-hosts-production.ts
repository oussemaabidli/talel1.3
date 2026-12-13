import { PrismaClient } from '@prisma/client';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { parseHostHandoverSetup } from '../src/config/host-bootstrap.js';
import { hashPassword } from '../src/auth/password.js';

async function handoverProductionHosts() {
  const setup = parseHostHandoverSetup(process.env);
  const prisma = new PrismaClient({ datasources: { db: { url: setup.databaseUrl } } });

  try {
    const passwordHash = await hashPassword(setup.password);
    const result = await prisma.$transaction(async (tx) => {
      const [existingEmail, existingPhone] = await Promise.all([
        tx.user.findUnique({ where: { emailNormalized: setup.emailNormalized }, select: { id: true } }),
        tx.user.findUnique({ where: { phoneNormalized: setup.phone }, select: { id: true } }),
      ]);
      if (existingEmail || existingPhone) throw new Error('HOST_IDENTIFIER_ALREADY_EXISTS');

      const previousHosts = await tx.userRoleAssignment.findMany({
        where: { role: 'HOST' },
        select: { userId: true },
      });
      if (previousHosts.length === 0) throw new Error('HOSTS_NOT_FOUND');

      const now = new Date();
      const replacement = await tx.user.create({
        data: {
          email: setup.email,
          emailNormalized: setup.emailNormalized,
          phone: setup.phone,
          phoneNormalized: setup.phone,
          emailVerifiedAt: now,
          phoneVerifiedAt: now,
          identityStatus: 'ACTIVE',
          isActive: true,
          roles: { create: { role: 'HOST' } },
          credential: { create: { passwordHash } },
        },
        select: { id: true },
      });

      const previousHostIds = previousHosts.map(({ userId }) => userId);
      await tx.session.updateMany({ where: { userId: { in: previousHostIds }, revokedAt: null }, data: { revokedAt: now } });
      await tx.ssoSession.updateMany({ where: { userId: { in: previousHostIds }, revokedAt: null }, data: { revokedAt: now } });
      await tx.device.updateMany({ where: { userId: { in: previousHostIds }, revokedAt: null }, data: { revokedAt: now } });

      const removedRoles = await tx.userRoleAssignment.deleteMany({ where: { role: 'HOST', userId: { in: previousHostIds } } });
      if (removedRoles.count !== previousHostIds.length) throw new Error('HOST_ROLE_SET_CHANGED');

      for (const userId of previousHostIds) {
        await tx.auditEvent.create({
          data: {
            actorId: null,
            action: 'HOST_ACCESS_REVOKED',
            entityType: 'User',
            entityId: userId,
            details: { actorType: 'PROJECT_OWNER_CONTROLLED_HANDOVER', replacementUserId: replacement.id },
          },
        });
      }
      await tx.auditEvent.create({
        data: {
          actorId: null,
          action: 'HOST_HANDOVER_CREATED',
          entityType: 'User',
          entityId: replacement.id,
          details: { actorType: 'PROJECT_OWNER_CONTROLLED_HANDOVER', revokedHostCount: previousHostIds.length },
        },
      });

      return { revokedHostCount: previousHostIds.length };
    }, { isolationLevel: 'Serializable' });

    console.log(`Production Host handover completed. Created one Host and revoked access for ${result.revokedHostCount} previous Host account(s).`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  void handoverProductionHosts().catch((error: unknown) => {
    const code = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
    const safeMessage = code === 'HOSTS_NOT_FOUND'
      ? 'Host handover was refused because no existing Host account was found. No account was created.'
      : code === 'HOST_IDENTIFIER_ALREADY_EXISTS'
        ? 'Host handover was refused because the supplied email or phone is already registered. No account was changed.'
        : code === 'HOST_ROLE_SET_CHANGED'
          ? 'Host handover was rolled back because the existing Host role set changed. No account was changed.'
          : 'Production Host handover failed. No credentials or connection details were logged.';
    console.error(safeMessage);
    process.exitCode = 1;
  });
}
