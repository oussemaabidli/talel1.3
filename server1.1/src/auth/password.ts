import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const commonPasswordDigests = new Set([
  'password', 'password123', 'password1234', 'password123456', '123456789012', '1234567890',
  'qwerty123456', 'letmein12345', 'welcome1234', 'iloveyou123', 'admin123456',
].map((value) => value.toLowerCase()));

/** Blocks frequent weak passwords. Deployments can add a vetted breach corpus at the identity edge. */
export function isCommonPassword(password: string): boolean {
  return commonPasswordDigests.has(password.normalize('NFKC').toLowerCase());
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await scrypt(password, salt, KEY_LENGTH) as Buffer;
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [algorithm, saltText, keyText, ...extra] = encoded.split('$');
  if (algorithm !== 'scrypt' || !saltText || !keyText || extra.length > 0) return false;
  try {
    const salt = Buffer.from(saltText, 'base64url');
    const expected = Buffer.from(keyText, 'base64url');
    if (salt.length !== SALT_LENGTH || expected.length !== KEY_LENGTH) return false;
    const actual = await scrypt(password, salt, KEY_LENGTH) as Buffer;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function isPasswordReused(password: string, passwordHashes: readonly string[]): Promise<boolean> {
  for (const encoded of passwordHashes) if (await verifyPassword(password, encoded)) return true;
  return false;
}
