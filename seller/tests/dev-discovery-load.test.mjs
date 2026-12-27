import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('unified Seller discovery loads the pre-bundled chart dependency', async () => {
  const app = fileURLToPath(new URL('../', import.meta.url));
  const previousDirectory = process.cwd();
  const previousUnified = process.env.TALEL_UNIFIED_DEV;
  const cacheDir = await mkdtemp(resolve(app, 'node_modules/.vite-discovery-test-'));
  let server;
  try {
    process.chdir(app);
    process.env.TALEL_UNIFIED_DEV = '1';
    server = await createServer({
      root: app, configFile: resolve(app, 'vite.config.ts'), cacheDir,
      server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, ws: false },
    });
    await server.listen();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    async function moduleSource(path) {
      const response = await fetch(new URL(path, origin));
      assert.equal(response.status, 200, path);
      return response.text();
    }
    const main = await moduleSource('/seller/src/main.tsx');
    const guest = main.match(/import\("([^"]*SellerGuestWorkspace[^"]*)"\)/)?.[1];
    assert.ok(guest, 'Seller discovery is loaded');
    const workspace = await moduleSource(guest);
    const dashboard = workspace.match(/"([^"]*SellerDashboard\.tsx[^"]*)"/)?.[1];
    assert.ok(dashboard, 'The shared dashboard is included');
    const dashboardSource = await moduleSource(dashboard);
    const chart = dashboardSource.match(/"([^"]*\/recharts\.js\?v=[^"]+)"/)?.[1];
    assert.ok(chart, 'The dashboard uses the optimized chart module');
    await moduleSource(chart);
    const sales = workspace.match(/"([^"]*SellerSales\.tsx[^"]*)"/)?.[1];
    assert.ok(sales, 'The sales page is included');
    const salesSource = await moduleSource(sales);
    const salesChart = salesSource.match(/"([^"]*\/recharts\.js\?v=[^"]+)"/)?.[1];
    assert.ok(salesChart);
    await moduleSource(salesChart);
  } finally {
    if (server) await server.close();
    process.chdir(previousDirectory);
    if (previousUnified === undefined) delete process.env.TALEL_UNIFIED_DEV;
    else process.env.TALEL_UNIFIED_DEV = previousUnified;
    await rm(cacheDir, { recursive: true, force: true });
  }
});
