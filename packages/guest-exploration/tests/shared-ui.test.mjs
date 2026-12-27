import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../../../', import.meta.url));

test('both modes render the same Client and Seller shells and dashboard components', async () => {
  const previousWindow = globalThis.window;
  const previousStorage = globalThis.localStorage;
  globalThis.window = { location: { origin: 'http://localhost', hostname: 'localhost', protocol: 'http:' } };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  try {
    for (const role of ['client', 'seller']) {
      const app = resolve(root, role);
      const require = createRequire(resolve(app, 'package.json'));
      const { createServer } = await import(pathToFileURL(require.resolve('vite')).href);
      const React = require('react');
      const { renderToStaticMarkup } = require('react-dom/server');
      const server = await createServer({
        root: app, configFile: false, appType: 'custom', esbuild: { jsx: 'automatic' },
        optimizeDeps: { noDiscovery: true, include: [] }, css: { postcss: { plugins: [] } },
        server: { middlewareMode: true, hmr: false, ws: false, watch: null },
        resolve: {
          dedupe: ['react', 'react-dom', 'react-router-dom'],
          alias: [
            { find: /^react-router-dom$/, replacement: resolve(app, 'node_modules/react-router-dom/dist/index.mjs') },
            { find: /^react-router$/, replacement: resolve(app, 'node_modules/react-router/dist/development/index.mjs') },
          ],
        },
        ssr: { noExternal: ['react-router-dom', 'react-router'] },
      });
      try {
        const { MemoryRouter, Routes, Route } = await server.ssrLoadModule('react-router-dom');
        const title = role === 'client' ? 'Client' : 'Seller';
        const { default: Dashboard } = await server.ssrLoadModule(resolve(app, 'src/pages', role, title + 'Dashboard.tsx'));
        const shellModule = await server.ssrLoadModule(resolve(app, 'src/layouts', title + 'Layout.tsx'));
        const Shell = shellModule[title + 'Layout'];
        const { WorkspaceGuestProvider } = await server.ssrLoadModule(resolve(root, 'packages/guest-exploration/src/WorkspaceGuest.tsx'));
        function render(guest, Page = Dashboard, route = 'dashboard', entry = route) {
          const content = React.createElement(MemoryRouter, { initialEntries: ['/' + role + '/' + entry] },
            React.createElement(Routes, null,
              React.createElement(Route, { path: '/' + role, element: React.createElement(Shell) },
                React.createElement(Route, { path: route, element: React.createElement(Page) }))));
          return renderToStaticMarkup(guest
            ? React.createElement(WorkspaceGuestProvider, { role, authBase: 'http://localhost:3004', Modal: () => null }, content)
            : content);
        }
        for (const html of [render(false), render(true)]) {
          assert.match(html, new RegExp('tds-workspace--' + role));
          assert.match(html, /tds-site-nav/);
          assert.match(html, /tds-dashboard/);
          assert.match(html, /Demandes/);
        }
        assert.match(render(true), /Mode découverte/);
        const pages = role === 'client' ? [
          ['requests', 'ClientRequests'], ['requests/new', 'ClientCreateRequest'],
          ['requests/:id', 'ClientRequestDetail', 'requests/EX-101'], ['offers', 'ClientOffers'],
          ['offers/:id', 'ClientOfferDetail', 'offers/EX-O1'], ['orders', 'ClientOrders'],
          ['orders/:id', 'ClientOrderDetail', 'orders/EX-C1'], ['notifications', 'ClientNotifications'],
          ['profile', 'ClientProfile'], ['support', 'ClientSupport'], ['search', 'ClientSearchResults'],
        ] : [
          ['requests', 'SellerRequests'], ['requests/:id', 'SellerRequestDetail', 'requests/EX-101'],
          ['requests/:id/offer', 'SellerCreateOffer', 'requests/EX-101/offer'], ['offers', 'SellerOffers'],
          ['orders', 'SellerOrders'], ['orders/:id', 'SellerOrderDetail', 'orders/EX-C1'],
          ['inventory', 'SellerInventory'], ['sales', 'SellerSales'], ['notifications', 'SellerNotifications'],
          ['profile', 'SellerProfile'],
        ];
        for (const [route, component, entry] of pages) {
          const { default: Page } = await server.ssrLoadModule(resolve(app, 'src/pages', role, component + '.tsx'));
          for (const guest of [false, true]) assert.match(render(guest, Page, route, entry), new RegExp('tds-workspace--' + role));
        }
      } finally {
        await server.close();
      }
    }
  } finally {
    globalThis.window = previousWindow;
    globalThis.localStorage = previousStorage;
  }
});
