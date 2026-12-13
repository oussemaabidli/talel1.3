import { z } from 'zod';
import { normalizeEmailAddress } from '../domain/email.js';
import { isCommonPassword } from '../auth/password.js';

const emailSchema = z.string().trim().email().max(254);
const phoneSchema = z.string().trim().regex(/^\+[1-9]\d{7,14}$/);
const dangerousConnectionParameters = new Set(['host', 'hostaddr', 'port', 'dbname', 'service', 'servicefile']);

export type InitialHostSetup = {
  databaseUrl: string;
  email: string;
  emailNormalized: string;
  phone: string;
  password: string;
};

function parseHostSetupValues(environment: NodeJS.ProcessEnv): InitialHostSetup {
  const databaseUrl = environment.INITIAL_HOST_SETUP_DATABASE_URL;
  if (!databaseUrl) throw new Error('INITIAL_HOST_SETUP_DATABASE_URL is required.');
  let parsedUrl: URL;
  try { parsedUrl = new URL(databaseUrl); } catch { throw new Error('INITIAL_HOST_SETUP_DATABASE_URL must be a valid PostgreSQL URL.'); }
  let databaseName: string;
  try { databaseName = decodeURIComponent(parsedUrl.pathname.slice(1)).toLowerCase(); } catch { throw new Error('INITIAL_HOST_SETUP_DATABASE_URL has an invalid database name.'); }
  const host = parsedUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const remote = !['localhost', '127.0.0.1', '::1'].includes(host);
  const projectDatabase = /(?:^|[_-])server_1_1(?:$|[_-])/.test(databaseName);
  const productionDatabase = /(?:^|[_-])(?:prod|production)(?:$|[_-])/.test(databaseName);
  const hasDangerousOverrides = [...parsedUrl.searchParams.keys()].some((key) => dangerousConnectionParameters.has(key.toLowerCase()));
  if (!['postgres:', 'postgresql:'].includes(parsedUrl.protocol) || !remote || !projectDatabase || !productionDatabase || parsedUrl.hash || hasDangerousOverrides) {
    throw new Error('Host setup requires a remote server1.1 production PostgreSQL database without connection overrides.');
  }

  const email = emailSchema.parse(environment.INITIAL_HOST_EMAIL).trim();
  const phone = phoneSchema.parse(environment.INITIAL_HOST_PHONE).trim();
  const password = environment.INITIAL_HOST_PASSWORD;
  if (!password || password.length < 12 || password.length > 128 || isCommonPassword(password)) {
    throw new Error('INITIAL_HOST_PASSWORD must be 12-128 characters and not a common password.');
  }
  return { databaseUrl, email, emailNormalized: normalizeEmailAddress(email), phone, password };
}

export function parseInitialHostSetup(environment: NodeJS.ProcessEnv): InitialHostSetup {
  if (environment.NODE_ENV !== 'production') throw new Error('Initial Host setup is available only with NODE_ENV=production.');
  if (environment.INITIAL_HOST_SETUP_ACK !== 'CREATE_THE_FIRST_TALEL_HOST') throw new Error('Set INITIAL_HOST_SETUP_ACK=CREATE_THE_FIRST_TALEL_HOST to confirm the one-time Host bootstrap.');
  return parseHostSetupValues(environment);
}

export function parseHostHandoverSetup(environment: NodeJS.ProcessEnv): InitialHostSetup {
  if (environment.NODE_ENV !== 'production') throw new Error('Host handover is available only with NODE_ENV=production.');
  if (environment.HOST_HANDOVER_ACK !== 'CREATE_TALEL_HOST_AND_REVOKE_OTHERS') throw new Error('Set HOST_HANDOVER_ACK=CREATE_TALEL_HOST_AND_REVOKE_OTHERS to confirm the production Host handover.');
  return parseHostSetupValues(environment);
}
