import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const cli = resolve(root, 'node_modules/prisma/build/index.js');
const args = process.argv.slice(2);
const isSchemaDiff = args[0] === 'migrate' && args[1] === 'diff';
if (!args.length || (!isSchemaDiff && args.some((arg) => ['migrate', 'db', 'studio', 'seed'].includes(arg)))) {
  console.error('Offline Prisma command not allowed.');
  process.exit(2);
}

const result = spawnSync(process.execPath, [cli, ...args], {
  cwd: root,
  encoding: 'utf8',
  env: { ...process.env, DATABASE_URL: 'postgresql://offline:offline@127.0.0.1:5432/talel_server_1_1_validate?schema=public' },
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) {
  console.error(`Prisma CLI could not run: ${result.error.name}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
