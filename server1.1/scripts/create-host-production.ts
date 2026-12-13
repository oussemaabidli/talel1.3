import { PrismaClient } from '@prisma/client';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { parseInitialHostSetup } from '../src/config/host-bootstrap.js';
import { hashPassword } from '../src/auth/password.js';

async function createInitialProductionHost() {
  const setup = parseInitialHostSetup(process.env);
  const prisma = new PrismaClient({ datasources: { db: { url: setup.databaseUrl } } });
  try {
    const passwordHash = await hashPassword(setup.password);
    await prisma.$transaction(async (tx) => {
      const hosts = await tx.userRoleAssignment.findMany({ where: { role: 'HOST' }, select: { userId: true }, take: 1 });
      if (hosts.length) throw new Error('HOST_ALREADY_EXISTS');
      const existingEmail = await tx.user.findUnique({ where: { emailNormalized: setup.emailNormalized }, select: { id: true } });
      const existingPhone = await tx.user.findUnique({ where: { phoneNormalized: setup.phone }, select: { id: true } });
      if (existingEmail || existingPhone) throw new Error('HOST_IDENTIFIER_ALREADY_EXISTS');

      const now = new Date();
      const host = await tx.user.create({
        data: {
          email: setup.email, emailNormalized: setup.emailNormalized,
          phone: setup.phone, phoneNormalized: setup.phone,
          emailVerifiedAt: now, phoneVerifiedAt: now, identityStatus: 'ACTIVE', isActive: true,
          roles: { create: { role: 'HOST' } }, credential: { create: { passwordHash } },
        },
        select: { id: true },
      });
      await tx.auditEvent.create({ data: {
        actorId: null, action: 'HOST_INITIAL_SETUP', entityType: 'User', entityId: host.id,
        details: { actorType: 'PROJECT_OWNER_CONTROLLED_INITIAL_SETUP' },
      } });
    }, { isolationLevel: 'Serializable' });
    console.log('The first production Host identity was created. Sign in through Auth with the configured password.');
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  void createInitialProductionHost().catch((error: unknown) => {
    const code = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
    const safeMessage = ['HOST_ALREADY_EXISTS', 'HOST_IDENTIFIER_ALREADY_EXISTS'].includes(code)
      ? 'Initial Host setup was refused because a Host or one of the supplied identifiers already exists.'
      : 'Initial Host setup failed. No credentials or connection details were logged.';
    console.error(safeMessage);
    process.exitCode = 1;
  });
}
