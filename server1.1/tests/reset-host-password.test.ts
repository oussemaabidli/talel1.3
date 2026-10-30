import { describe, expect, it, vi } from 'vitest';
import { resetDevelopmentHostPassword, type HostPasswordResetClient } from '../src/config/reset-host-password.js';

const validConfig = {
  databaseUrl: 'postgresql://user:pass@localhost:5432/talel_server_1_1_dev',
  nodeEnv: 'development',
  email: '  HOST@Example.com ',
  password: 'a-secure-password',
};

function makeClient(account: { id: string; roles: { role: string }[]; credential: { userId: string } | null } | null) {
  const findUnique = vi.fn().mockResolvedValue(account);
  const update = vi.fn().mockResolvedValue({});
  const tx = { user: { findUnique }, userCredential: { update } };
  const $transaction = vi.fn(async (work: (transaction: typeof tx) => Promise<unknown>) => work(tx));
  const client = { $transaction } as unknown as HostPasswordResetClient;
  return { client, findUnique, update, $transaction };
}

describe('development Host password reset', () => {
  it('rejects invalid email/password or unsafe target without starting a transaction', async () => {
    const { client, $transaction } = makeClient({ id: 'host-1', roles: [{ role: 'HOST' }], credential: { userId: 'host-1' } });
    await expect(resetDevelopmentHostPassword(client, { ...validConfig, email: 'invalid' })).rejects.toThrow('INITIAL_HOST_EMAIL');
    await expect(resetDevelopmentHostPassword(client, { ...validConfig, password: 'short' })).rejects.toThrow('INITIAL_HOST_EMAIL');
    await expect(resetDevelopmentHostPassword(client, { ...validConfig, databaseUrl: 'postgresql://user:pass@db.example.com:5432/talel_server_1_1_dev' })).rejects.toThrow('local development database');
    await expect(resetDevelopmentHostPassword(client, { ...validConfig, nodeEnv: 'production' })).rejects.toThrow();
    expect($transaction).not.toHaveBeenCalled();
  });

  it('does not modify anything when the account is missing', async () => {
    const { client, findUnique, update } = makeClient(null);
    await expect(resetDevelopmentHostPassword(client, validConfig)).rejects.toThrow('No account exists');
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { emailNormalized: 'host@example.com' } }));
    expect(update).not.toHaveBeenCalled();
  });

  it('does not modify a matching account without the Host role', async () => {
    const { client, update } = makeClient({ id: 'user-1', roles: [{ role: 'CLIENT' }], credential: { userId: 'user-1' } });
    await expect(resetDevelopmentHostPassword(client, validConfig)).rejects.toThrow('does not have the HOST role');
    expect(update).not.toHaveBeenCalled();
  });

  it('replaces only the Host account password hash', async () => {
    const { client, findUnique, update } = makeClient({ id: 'host-1', roles: [{ role: 'HOST' }], credential: { userId: 'host-1' } });
    const hash = vi.fn().mockResolvedValue('new-hash');
    await resetDevelopmentHostPassword(client, validConfig, hash);
    expect(hash).toHaveBeenCalledWith(validConfig.password);
    expect(findUnique).toHaveBeenCalledWith({
      where: { emailNormalized: 'host@example.com' },
      select: { id: true, roles: { select: { role: true } }, credential: { select: { userId: true } } },
    });
    expect(update).toHaveBeenCalledExactlyOnceWith({ where: { userId: 'host-1' }, data: { passwordHash: 'new-hash' } });
  });
});
