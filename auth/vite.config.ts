import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const nodeEnvironment = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const unifiedDev = nodeEnvironment.TALEL_UNIFIED_DEV === '1';
const unifiedPort = Number(nodeEnvironment.TALEL_UNIFIED_PORT || 3000);

export default defineConfig({
  base: '/',
  plugins: [react()],
  server: {
    ...(unifiedDev ? { host: '127.0.0.1' } : {}),
    port: 3004,
    strictPort: true,
    proxy: { '/api/v1': 'http://localhost:4101' },
    ...(unifiedDev ? { hmr: { host: 'localhost', protocol: 'ws' as const, clientPort: unifiedPort, path: '/__hmr/auth' } } : {}),
  },
});
