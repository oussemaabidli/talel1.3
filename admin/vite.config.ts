import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
const nodeProcess = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined>; cwd?: () => string } }).process
const appRoot = nodeProcess?.cwd?.() ?? '.'
const designSystemRoot = appRoot.replace(/[\\/]+$/, '') + '/../packages/design-system'
const nodeEnvironment = nodeProcess?.env ?? {}
const unifiedDev = nodeEnvironment.TALEL_UNIFIED_DEV === '1'
const unifiedPort = Number(nodeEnvironment.TALEL_UNIFIED_PORT || 3000)
export default defineConfig({
  base: unifiedDev ? '/admin/' : '/',
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom'] },
  server: {
    fs: { allow: [appRoot, designSystemRoot] },
    ...(unifiedDev ? { host: '127.0.0.1' } : {}),
    port: 3003,
    strictPort: true,
    proxy: { '/api/v1': 'http://localhost:4101' },
    ...(unifiedDev ? { hmr: { host: 'localhost', protocol: 'ws' as const, clientPort: unifiedPort, path: '/__hmr/admin' } } : {}),
  },
})
