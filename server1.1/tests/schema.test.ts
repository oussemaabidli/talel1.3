import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const root = process.cwd();

describe('database schema artifacts', () => {
  it('validates the independent Prisma schema without connecting to a database', () => {
    const result = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'validate', '--schema', 'prisma/schema.prisma'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: 'postgresql://offline:offline@127.0.0.1:5432/talel_server_1_1_validate?schema=public' },
    });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toContain('is valid');
  });

  it('contains the initial generated schema and required integrity SQL', () => {
    const sql = readFileSync(resolve(root, 'prisma/migrations/20261024120000_initial_foundation/migration.sql'), 'utf8');
    for (const required of [
      'CREATE TABLE "User"',
      'CREATE TABLE "MarketplaceRequest"',
      'CREATE TABLE "Offer"',
      'CREATE TABLE "Order"',
      'CREATE TABLE "IdempotencyRecord"',
      'Order_one_active_per_request_key',
      'Order_total_nonnegative_check',
    ]) expect(sql).toContain(required);
  });

  it('removes Seller part-stock tables and enum in a forward migration', () => {
    const migration = readFileSync(resolve(root, 'prisma/migrations/20261217100000_remove_seller_inventory/migration.sql'), 'utf8');
    expect(migration).toContain('DROP TABLE IF EXISTS "InventoryEvent"');
    expect(migration).toContain('DROP TABLE IF EXISTS "InventoryItem"');
    expect(migration).toContain('DROP TYPE IF EXISTS "InventoryStatus"');
  });
});
