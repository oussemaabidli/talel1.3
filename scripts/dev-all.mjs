import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.TALEL_UNIFIED_PORT || 3000);
const origin = `http://localhost:${port}`;
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('TALEL_UNIFIED_PORT must be a valid TCP port.');

const redirectUris = JSON.stringify({
  CLIENT: [`${origin}/client/sso/callback`],
  SELLER: [`${origin}/seller/sso/callback`],
  ADMIN: [`${origin}/admin/sso/callback`],
});
const commonEnv = {
  ...process.env,
  NODE_ENV: 'development',
  TALEL_UNIFIED_DEV: '1',
  TALEL_UNIFIED_PORT: String(port),
};
const services = [
  {
    name: 'Shared API',
    directory: resolve(root, 'server1.1'),
    script: 'dev',
    env: { PORT: '4101', API_BIND_HOST: '127.0.0.1', ALLOWED_ORIGINS: origin, AUTH_APP_URL: origin, SSO_REDIRECT_URIS: redirectUris },
    probe: 'http://127.0.0.1:4101/health',
  },
  {
    name: 'Client app', directory: resolve(root, 'client'), script: 'dev',
    env: { VITE_API_BASE_URL: '/api/v1', VITE_AUTH_BASE_URL: origin },
    probe: 'http://127.0.0.1:3001/client/',
  },
  {
    name: 'Seller app', directory: resolve(root, 'seller'), script: 'dev',
    env: { VITE_API_BASE_URL: '/api/v1', VITE_AUTH_BASE_URL: origin },
    probe: 'http://127.0.0.1:3002/seller/',
  },
  {
    name: 'Host app', directory: resolve(root, 'admin'), script: 'dev',
    env: { VITE_API_BASE_URL: '/api/v1', VITE_AUTH_BASE_URL: origin },
    probe: 'http://127.0.0.1:3003/admin/',
  },
  {
    name: 'Auth app', directory: resolve(root, 'auth'), script: 'dev',
    env: { VITE_API_BASE_URL: '/api/v1' },
    probe: 'http://127.0.0.1:3004/',
  },
];

const children = [];
let stopping = false;
let exitCode = 0;
let forceExitTimer;

function stopChild(child) {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    child.kill('SIGINT');
    const fallback = setTimeout(() => {
      if (child.exitCode !== null) return;
      const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      killer.on('error', () => child.kill('SIGTERM'));
    }, 5_000);
    fallback.unref();
    return;
  }
  try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
}

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  exitCode = code;
  process.exitCode = code;
  for (const child of children) stopChild(child);
  forceExitTimer = setTimeout(() => process.exit(exitCode), 6_500);
  forceExitTimer.unref();
}

function startProcess(name, command, args, options) {
  const child = spawn(command, args, {
    ...options,
    stdio: 'inherit',
    ...(process.platform === 'win32' ? { windowsHide: true } : { detached: true }),
  });
  children.push(child);
  child.on('error', (error) => {
    console.error(`${name} failed to start: ${error.message}`);
    stopAll(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`${name} stopped unexpectedly (${signal ?? code ?? 'unknown'}).`);
      stopAll(code && code !== 0 ? code : 1);
    }
  });
  return child;
}

function startNpmService(service) {
  const env = { ...commonEnv, ...service.env };
  if (process.env.npm_execpath) {
    return startProcess(service.name, process.execPath, [process.env.npm_execpath, 'run', service.script], { cwd: service.directory, env });
  }
  return startProcess(service.name, process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', service.script], {
    cwd: service.directory,
    env,
    ...(process.platform === 'win32' ? { shell: true } : {}),
  });
}

function runNpmScriptOnce(name, directory, script) {
  const env = commonEnv;
  const hasNpmExecPath = Boolean(process.env.npm_execpath);
  const command = hasNpmExecPath ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const args = hasNpmExecPath ? [process.env.npm_execpath, 'run', script] : ['run', script];

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: directory,
      env,
      stdio: 'inherit',
      ...(process.platform === 'win32' ? { windowsHide: true, ...(hasNpmExecPath ? {} : { shell: true }) } : { detached: true }),
    });
    children.push(child);
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      const childIndex = children.indexOf(child);
      if (childIndex >= 0) children.splice(childIndex, 1);
      resolve({ code: code ?? 1, signal });
    });
  });
}

async function waitForService(service) {
  for (let attempt = 0; attempt < 120 && !stopping; attempt += 1) {
    try {
      const response = await fetch(service.probe, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) {
        console.log(`${service.name} ready`);
        return;
      }
    } catch { /* The app is still starting. */ }
    await delay(500);
  }
  throw new Error(`${service.name} did not become ready. Check its startup output and required local configuration.`);
}

process.on('SIGINT', () => stopAll(130));
process.on('SIGTERM', () => stopAll(143));

try {
  if (process.env.NODE_ENV === 'production') throw new Error('The unified Vite gateway is for local development only.');

  const infrastructure = services.filter((service) => service.name === 'Shared API' || service.name === 'Auth app');
  const roleApps = services.filter((service) => service.name === 'Client app' || service.name === 'Seller app' || service.name === 'Host app');
  for (const service of infrastructure) startNpmService(service);
  await Promise.all(infrastructure.map(waitForService));
  if (stopping) process.exit(exitCode);

  const gateway = startProcess('Unified gateway', process.execPath, [resolve(root, 'scripts/dev-gateway.mjs')], {
    cwd: root,
    env: commonEnv,
  });
  await new Promise((resolveReady, rejectReady) => {
    gateway.once('spawn', resolveReady);
    gateway.once('error', rejectReady);
  });

  let designSystemReady = false;
  try {
    const result = await runNpmScriptOnce('Design system build', resolve(root, 'packages/design-system'), 'build');
    if (result.code === 0) designSystemReady = true;
    else console.error('The design-system build failed; Client, Seller, and Admin were not started. Auth and the API remain available through the gateway.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'The design-system build could not be started.');
    console.error('Client, Seller, and Admin were not started. Auth and the API remain available through the gateway.');
  }
  if (stopping) process.exit(exitCode);

  if (designSystemReady) {
    startNpmService({ name: 'Design system watcher', directory: resolve(root, 'packages/design-system'), script: 'dev', env: {} });
    for (const service of roleApps) startNpmService(service);
    await Promise.all(roleApps.map(waitForService));
  }

  if (!stopping) {
    console.log(`\nOpen ${origin} for the unified TALEL workspace.`);
    if (designSystemReady) console.log(`Client ${origin}/client/  Seller ${origin}/seller/  Host ${origin}/admin/`);
    else console.log('Auth and the API are available; build the design system to start Client, Seller, and Admin.');
    console.log('Press Ctrl+C to stop the gateway and running services.');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'TALEL unified development startup failed.');
  stopAll(1);
}
