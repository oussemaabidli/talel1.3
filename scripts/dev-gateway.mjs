import http from 'node:http';
import net from 'node:net';

const port = Number(process.env.TALEL_UNIFIED_PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('TALEL_UNIFIED_PORT must be a valid TCP port.');

const routes = [
  ['/api/v1', 4101],
  ['/client', 3001],
  ['/seller', 3002],
  ['/admin', 3003],
  ['/__hmr/client', 3001],
  ['/__hmr/seller', 3002],
  ['/__hmr/admin', 3003],
  ['/__hmr/auth', 3004],
];

function targetPort(url) {
  const pathname = new URL(url, 'http://localhost').pathname;
  const match = routes.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  return match?.[1] ?? 3004;
}

const server = http.createServer((request, response) => {
  const upstreamPort = targetPort(request.url ?? '/');
  const upstream = http.request({
    hostname: '127.0.0.1',
    port: upstreamPort,
    method: request.method,
    path: request.url,
    headers: {
      ...request.headers,
      host: `localhost:${upstreamPort}`,
      'x-forwarded-host': request.headers.host ?? `localhost:${port}`,
      'x-forwarded-proto': 'http',
    },
  }, (upstreamResponse) => {
    response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
    upstreamResponse.pipe(response);
  });

  upstream.on('error', () => {
    if (response.headersSent) { response.destroy(); return; }
    response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    response.end('A TALEL development service is unavailable. Check the dev:all terminal.');
  });
  request.pipe(upstream);
});

server.on('upgrade', (request, socket, head) => {
  const upstreamPort = targetPort(request.url ?? '/');
  const upstream = net.connect(upstreamPort, '127.0.0.1');
  upstream.once('connect', () => {
    const headers = [];
    for (let index = 0; index < request.rawHeaders.length; index += 2) {
      headers.push(`${request.rawHeaders[index]}: ${request.rawHeaders[index + 1]}`);
    }
    upstream.write(`GET ${request.url ?? '/'} HTTP/${request.httpVersion}\r\n${headers.join('\r\n')}\r\n\r\n`);
    if (head.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on('error', () => {
    if (!socket.destroyed) socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
  });
  socket.on('error', () => upstream.destroy());
  socket.on('close', () => upstream.destroy());
});

server.listen(port, '127.0.0.1', () => {
  console.log(`TALEL unified development entry: http://localhost:${port}`);
  console.log('Auth: /  Client: /client/  Seller: /seller/  Host: /admin/  API: /api/v1/');
});

server.on('error', (error) => {
  console.error(`TALEL development gateway failed to listen on port ${port}: ${error.message}`);
  process.exitCode = 1;
});
