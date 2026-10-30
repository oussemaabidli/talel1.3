import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    exclude: ['**/node_modules/**', '**/dist/**', '**/coverage/**', '**/tests/database.integration.test.ts'],
    clearMocks: true,
    restoreMocks: true,
    testTimeout: 10_000,
  },
});
