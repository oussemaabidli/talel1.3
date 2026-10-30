import { describe, expect, it } from 'vitest';
import { assertDevelopmentSeedTarget, isServer11DatabaseTarget } from '../src/config/database-target.js';

describe('database target guards', () => {
  it('accepts the dedicated development database and exact local test targets', () => {
    expect(isServer11DatabaseTarget('postgresql://user:pass@localhost:5432/talel_server_1_1_dev', 'development')).toBe(true);
    expect(isServer11DatabaseTarget('postgresql://user:pass@localhost:5432/talel_server_1_1_test', 'test')).toBe(true);
    expect(isServer11DatabaseTarget('postgresql://user:pass@127.0.0.1:5432/talel_server_1_1_test', 'test')).toBe(true);
    expect(isServer11DatabaseTarget('postgresql://user:pass@LOCALHOST:5432/talel_server_1_1_test', 'test')).toBe(true);
  });

  it.each([
    ['postgresql://user:pass@localhost:5432/talel', 'development'],
    ['postgresql://user:pass@localhost:5432/talel_server_1_1_test', 'development'],
    ['postgresql://user:pass@localhost:5432/talel_server_1_1_dev', 'test'],
    ['postgresql://user:pass@localhost:5432/talel_server_1_1_dev_test', 'test'],
    ['postgresql://user:pass@localhost:5432/acme_server_1_1_test', 'test'],
    ['postgresql://user:pass@db.example.test:5432/talel_server_1_1_test', 'test'],
    ['postgresql://user:pass@localhost.:5432/talel_server_1_1_test', 'test'],
    ['postgresql://user:pass@localhost.evil.test:5432/talel_server_1_1_test', 'test'],
    ['postgresql://user:pass@127.0.0.2:5432/talel_server_1_1_test', 'test'],
    ['postgresql://user:pass@2130706433:5432/talel_server_1_1_test', 'test'],
    ['postgresql://user:pass@[::1]:5432/talel_server_1_1_test', 'test'],
    ['postgresql://user:pass@localhost:5432/talel_server_1_1_test?host=db.example.test', 'test'],
    ['postgresql://user:pass@localhost:5432/talel_server_1_1_test?HOST=db.example.test', 'test'],
    ['postgresql://user:pass@localhost:5432/talel_server_1_1_test?hostaddr=203.0.113.10', 'test'],
    ['postgresql://user:pass@localhost:5432/talel_server_1_1_test?dbname=unrelated', 'test'],
    ['postgresql://user:pass@localhost:5432/Talel_Server_1_1_Test', 'test'],
    ['postgresql://user:pass@localhost:5432/talel_server_1_1_test%ZZ', 'test'],
    ['not-a-url', 'test'],
    ['https://user:pass@localhost/talel_server_1_1_dev', 'development'],
  ] as const)('rejects unsafe target %s for %s use', (url, target) => {
    expect(isServer11DatabaseTarget(url, target)).toBe(false);
  });

  it('rejects a missing test URL', () => {
    expect(isServer11DatabaseTarget(undefined, 'test')).toBe(false);
  });

  it('requires development mode and a dedicated development database before seeding', () => {
    const dedicated = 'postgresql://user:pass@localhost:5432/talel_server_1_1_dev';
    expect(() => assertDevelopmentSeedTarget(dedicated, 'development')).not.toThrow();
    expect(() => assertDevelopmentSeedTarget(dedicated, 'production')).toThrow();
    expect(() => assertDevelopmentSeedTarget('postgresql://user:pass@localhost:5432/talel', 'development')).toThrow();
  });
});
