import { z } from 'zod';
import { hashPassword } from '../auth/password.js';
import { normalizeEmailAddress } from '../domain/email.js';
import { assertDevelopmentSeedTarget } from './database-target.js';

const emailSchema = z.string().trim().email().max(254);

type HostPasswordResetTransaction = {
  user: {
    findUnique(args: { where: { emailNormalized: string }; select: { id: true; roles: { select: { role: true } }; credential: { select: { userId: true } } } }): Promise<{
      id: string;
      roles: { role: string }[];
      credential: { userId: string } | null;
    } | null>;
  };
  userCredential: {
    update(args: { where: { userId: string }; data: { passwordHash: string } }): Promise<unknown>;
  };
};

export type HostPasswordResetClient = {
  $transaction<T>(work: (transaction: HostPasswordResetTransaction) => Promise<T>): Promise<T>;
};

export function assertLocalDevelopmentHostTarget(databaseUrl: string | undefined, nodeEnv: string | undefined): void {
  assertDevelopmentSeedTarget(databaseUrl, nodeEnv);
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl!);
  } catch {
    throw new Error('Host password reset requires a local development database.');
  }
  const hostname = parsed.hostname.toLowerCase();
  const hasConnectionOverride = [...parsed.searchParams.keys()].some((key) => ['host', 'hostaddr', 'port', 'dbname', 'service', 'servicefile'].includes(key.toLowerCase()));
  if ((hostname !== 'localhost' && hostname !== '127.0.0.1') || hasConnectionOverride) {
    throw new Error('Host password reset requires a local development database; remote databases are not allowed.');
  }
}

export async function resetDevelopmentHostPassword(
  prisma: HostPasswordResetClient,
  config: { databaseUrl: string | undefined; nodeEnv: string | undefined; email: string | undefined; password: string | undefined },
  hash: (password: string) => Promise<string> = hashPassword,
): Promise<void> {
  assertLocalDevelopmentHostTarget(config.databaseUrl, config.nodeEnv);
  const parsedEmail = emailSchema.safeParse(config.email);
  if (!parsedEmail.success || !config.password || config.password.length < 12 || config.password.length > 128) {
    throw new Error('Set a valid INITIAL_HOST_EMAIL and a 12-128 character INITIAL_HOST_PASSWORD in the ignored development .env file.');
  }

  const emailNormalized = normalizeEmailAddress(parsedEmail.data);
  const passwordHash = await hash(config.password);
  await prisma.$transaction(async (transaction) => {
    const account = await transaction.user.findUnique({
      where: { emailNormalized },
      select: { id: true, roles: { select: { role: true } }, credential: { select: { userId: true } } },
    });
    if (!account) throw new Error('No account exists for INITIAL_HOST_EMAIL. No account or password was changed.');
    if (!account.roles.some(({ role }) => role === 'HOST')) {
      throw new Error('That account does not have the HOST role. No password was changed.');
    }
    if (!account.credential) throw new Error('That Host account has no password credential. No password was changed.');
    await transaction.userCredential.update({ where: { userId: account.id }, data: { passwordHash } });
  });
}
