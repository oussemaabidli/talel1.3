import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const require = createRequire(resolve(root, 'client/package.json'));

test('standalone discovery deep links and frontend modules are served', async () => {
  const { createServer } = await import(pathToFileURL(require.resolve('vite')).href);
  const originalDirectory = process.cwd();
  try {
    for (const app of ['client', 'seller']) {
      const directory = resolve(root, app);
      process.chdir(directory);
      const server = await createServer({
        root: directory, configFile: resolve(directory, 'vite.config.ts'),
        server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, ws: false, watch: null },
        optimizeDeps: { noDiscovery: true, include: [] },
      });
      try {
        await server.listen();
        const address = server.httpServer.address();
        const origin = 'http://127.0.0.1:' + address.port;
        const page = await fetch(origin + '/decouvrir/demandes/freinage');
        assert.equal(page.status, 200);
        assert.match(await page.text(), /\/src\/main\.tsx/);
        const main = await fetch(origin + '/src/main.tsx');
        assert.equal(main.status, 200);
        const source = await main.text();
        const guestModule = source.match(/import\("([^"]*(?:Client|Seller)GuestWorkspace[^"]*)"\)/)?.[1];
        assert.ok(guestModule, 'The discovery route is included in ' + app);
        const guest = await fetch(origin + guestModule);
        assert.equal(guest.status, 200);
      } finally {
        await server.close();
      }
    }
  } finally {
    process.chdir(originalDirectory);
  }
});
