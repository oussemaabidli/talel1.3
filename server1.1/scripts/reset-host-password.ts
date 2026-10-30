import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/auth/password.js';
import { resetDevelopmentHostPassword } from '../src/config/reset-host-password.js';

const prisma = new PrismaClient();

try {
  await resetDevelopmentHostPassword(prisma, {
    databaseUrl: process.env.DATABASE_URL,
    nodeEnv: process.env.NODE_ENV,
    email: process.env.INITIAL_HOST_EMAIL,
    password: process.env.INITIAL_HOST_PASSWORD,
  }, hashPassword);
  console.log('Development Host password reset successfully.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Development Host password was not changed.');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
