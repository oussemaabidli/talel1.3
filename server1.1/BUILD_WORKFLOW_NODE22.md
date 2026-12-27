# Reproducible backend build with Node.js 22

This workflow keeps the system Node.js 24 installation intact. It builds a copy of the current `server1.1` working tree in a temporary directory, so `npm ci` never replaces the original workspace's `node_modules` or Prisma engine files. The only repository addition for this workflow is this document.

## 1. Obtain the isolated Node.js runtime

Download the official portable Windows x64 archive and verify its SHA-256 before extraction:

```powershell
$ErrorActionPreference = 'Stop'
$RuntimeWork = Join-Path $env:TEMP ('talel-node22.23.4-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $RuntimeWork | Out-Null
$RuntimeZip = Join-Path $RuntimeWork 'node-v22.23.4-win-x64.zip'
Invoke-WebRequest 'https://nodejs.org/dist/v22.23.4/node-v22.23.4-win-x64.zip' -OutFile $RuntimeZip
$ExpectedSha256 = 'cbc74b5e0982c9dbb41525fd8fb5dcd32fbee237863f7829072f4639a1ce5f20'
$ActualSha256 = (Get-FileHash -LiteralPath $RuntimeZip -Algorithm SHA256).Hash.ToLowerInvariant()
if ($ActualSha256 -ne $ExpectedSha256) { throw "Node archive hash mismatch: $ActualSha256" }
$RuntimeRoot = Join-Path $RuntimeWork 'runtime'
Expand-Archive -LiteralPath $RuntimeZip -DestinationPath $RuntimeRoot
$Node22 = Join-Path $RuntimeRoot 'node-v22.23.4-win-x64'
& (Join-Path $Node22 'node.exe') --version # v22.23.4
& (Join-Path $Node22 'npm.cmd') --version # 10.9.9
```

This extracts Node into a versioned temporary folder; it does not replace or edit `C:\Program Files\nodejs`. Keep `$Node22` for the build steps below.

## 2. Make an isolated copy of the current backend

Run from the Talel repository root. This copies tracked and untracked working-tree files, including pending Stage 1 changes, but excludes dependencies, build output, local runtime data, Git metadata and environment files.

```powershell
$RepoRoot = (Get-Location).Path
$BackendSource = Join-Path $RepoRoot 'server1.1'
$BackendWork = Join-Path $env:TEMP ('talel-backend-node22-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $BackendWork | Out-Null
robocopy $BackendSource $BackendWork /E /XD node_modules dist coverage .git var uploads storage /XF '.env*'
if ($LASTEXITCODE -ge 8) { throw "Backend copy failed with robocopy code $LASTEXITCODE" }

$SourceLock = (Get-FileHash (Join-Path $BackendSource 'package-lock.json') -Algorithm SHA256).Hash
$WorkLock = (Get-FileHash (Join-Path $BackendWork 'package-lock.json') -Algorithm SHA256).Hash
if ($SourceLock -ne $WorkLock) { throw 'The temporary package-lock.json does not match the repository.' }
Set-Location $BackendWork
```

## 3. Install and verify

The commands below use the existing lockfile. They do not run migrations. Database environment variables are removed from this PowerShell process before validation and tests; the wrapper for `db:validate` supplies a fixed offline URL and only validates the Prisma schema.

```powershell
$OriginalPath = $env:PATH
$SavedDbEnv = @{}
$DbNames = @('DATABASE_URL', 'TEST_DATABASE_URL', 'MIGRATOR_DATABASE_URL', 'TEST_MIGRATOR_DATABASE_URL', 'SHADOW_DATABASE_URL')
foreach ($Name in $DbNames) {
  $SavedDbEnv[$Name] = [Environment]::GetEnvironmentVariable($Name, 'Process')
  Remove-Item "Env:$Name" -ErrorAction SilentlyContinue
}

try {
  $env:PATH = "$Node22;$OriginalPath"
  if ((node.exe --version) -ne 'v22.23.4') { throw 'This workflow is not using Node.js 22.23.4.' }
  npm.cmd --version # 10.9.9

  npm.cmd ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw "npm ci failed: $LASTEXITCODE" }

  npm.cmd run db:validate
  if ($LASTEXITCODE -ne 0) { throw "Prisma schema validation failed: $LASTEXITCODE" }

  npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw "Production build failed: $LASTEXITCODE" }

  npm.cmd run typecheck
  if ($LASTEXITCODE -ne 0) { throw "TypeScript validation failed: $LASTEXITCODE" }

  npm.cmd test
  $TestExitCode = $LASTEXITCODE

  $Required = @(
    'dist/main.js', 'dist/app.js', 'dist/server-lifecycle.js', 'dist/worker-lifecycle.js',
    'dist/health/routes.js', 'node_modules/@prisma/client/index.js',
    'node_modules/.prisma/client/index.js', 'node_modules/.prisma/client/query_engine-windows.dll.node'
  )
  foreach ($RelativePath in $Required) {
    if (-not (Test-Path (Join-Path $BackendWork $RelativePath))) { throw "Missing build artifact: $RelativePath" }
  }
  "Emitted JavaScript files: $((Get-ChildItem (Join-Path $BackendWork 'dist') -File -Recurse -Filter '*.js' | Measure-Object).Count)"
  "Default test suite exit code: $TestExitCode"
}
finally {
  $env:PATH = $OriginalPath
  foreach ($Name in $DbNames) {
    if ($null -eq $SavedDbEnv[$Name]) { Remove-Item "Env:$Name" -ErrorAction SilentlyContinue }
    else { Set-Item "Env:$Name" -Value $SavedDbEnv[$Name] }
  }
}
```

Expected checks from the current working tree:

- `npm ci` succeeds from the copied `package-lock.json`.
- `npm run db:validate` reports that `prisma/schema.prisma` is valid.
- `npm run build` runs `prisma generate` and `tsc -p tsconfig.build.json`; both exit successfully.
- `npm run typecheck` runs Prisma generation and TypeScript no-emit validation; both exit successfully.
- The required artifact check finds 45 emitted `.js` files plus the generated Prisma client and Windows query engine.
- `npm test` currently reports **324 passed, 6 failed (330 total across 42 files)**. The six known failures are in `central-logout.test.ts` (2 notification expectations), `communication.test.ts` (1 notification filter expectation), `login-otp.test.ts` (2 device sign-in notification expectations), and `request.test.ts` (1 notification mock mismatch). This is a non-green suite and must remain visible in release review.

`vitest.config.ts` excludes `tests/database.integration.test.ts`. Do not use `npm run test:integration` in this no-database-change workflow: `scripts/database-command.mjs test` first runs `prisma migrate deploy` against its configured test database, and the integration tests create and delete database records. Running that suite requires a separately approved, positively identified disposable test database and migration plan.

## 4. Start the built artifact without a database

The following smoke test imports the emitted `dist/main.js`, starts it on a temporary loopback port with `NODE_ENV=test` and no database URL, checks liveness and expected database readiness, then calls the exported graceful-shutdown function. It does not connect to PostgreSQL or write database content.

```powershell
$SmokeOriginalPath = $env:PATH
try {
  $env:PATH = "$Node22;$SmokeOriginalPath"
@'
const net = require('node:net');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
(async () => {
  const probe = net.createServer();
  await new Promise((resolve, reject) => probe.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  process.env.NODE_ENV = 'test';
  process.env.PORT = String(port);
  process.env.API_BIND_HOST = '127.0.0.1';
  for (const key of ['DATABASE_URL', 'TEST_DATABASE_URL', 'MIGRATOR_DATABASE_URL', 'TEST_MIGRATOR_DATABASE_URL', 'SHADOW_DATABASE_URL']) delete process.env[key];
  const { start } = await import(pathToFileURL(resolve('dist/main.js')).href);
  const running = await start();
  if (!running) throw new Error('Backend start did not return lifecycle handles.');
  const live = await fetch(`http://127.0.0.1:${port}/health`, { headers: { connection: 'close' } });
  const liveBody = await live.json();
  if (live.status !== 200 || liveBody.status !== 'ok') throw new Error(`Unexpected liveness: ${live.status} ${JSON.stringify(liveBody)}`);
  console.log(`LIVENESS ${live.status} ${JSON.stringify(liveBody)}`);
  const ready = await fetch(`http://127.0.0.1:${port}/health/ready`, { headers: { connection: 'close' } });
  const readyBody = await ready.json();
  if (ready.status !== 503 || readyBody.code !== 'DATABASE_NOT_CONFIGURED') throw new Error(`Unexpected readiness: ${ready.status} ${JSON.stringify(readyBody)}`);
  console.log(`DATABASE_READINESS ${ready.status} ${readyBody.code}`);
  await running.shutdown('SIGTERM');
  process.removeAllListeners('SIGTERM');
  process.removeAllListeners('SIGINT');
  console.log('ARTIFACT_SHUTDOWN=PASS');
})().catch((error) => { console.error(error.stack ?? error); process.exitCode = 1; });
'@ | node.exe -
  if ($LASTEXITCODE -ne 0) { throw "Built-artifact smoke test failed: $LASTEXITCODE" }
}
finally { $env:PATH = $SmokeOriginalPath }
```

Expected output includes `LIVENESS 200`, `DATABASE_READINESS 503 DATABASE_NOT_CONFIGURED`, and `ARTIFACT_SHUTDOWN=PASS`. The 503 is deliberate because this test has no database configured.

## 5. Switch back to Node.js 24

The `finally` block restores the original `PATH`. Confirm the original system runtime is still selected:

```powershell
node.exe --version # v24.19.0
Get-Command node.exe | Select-Object -ExpandProperty Source # C:\Program Files\nodejs\node.exe
```

No `npm ci` command in this workflow runs in the original `server1.1` directory, and no cleanup command is included. Keep or remove the temporary build copy and downloaded archive manually after reviewing their contents; neither is required by the application.
