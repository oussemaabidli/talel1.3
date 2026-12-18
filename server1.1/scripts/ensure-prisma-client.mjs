import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const sourceSchemaPath = resolve(root, 'prisma/schema.prisma');
const generatedSchemaPath = resolve(root, 'node_modules/.prisma/client/schema.prisma');
const generationMarkerPath = resolve(root, 'node_modules/.prisma/client/.talel-schema-hash');

function canonicalSchema(schema) {
  const blocks = [...schema.matchAll(/^(generator|datasource|enum|model)\s+(\w+)\s*\{\s*([\s\S]*?)^\}/gm)];
  if (!blocks.length) return '';
  return blocks
    .map(([, kind, name, body]) => {
      const members = body
        .split(/\r?\n/)
        .map((line) => line.trim().replace(/\s+/g, ' '))
        .filter(Boolean)
        .sort();
      return `${kind} ${name}{${members.join('\n')}}`;
    })
    .sort()
    .join('\n');
}

let matchesCurrentSchema = false;
const sourceSchema = readFileSync(sourceSchemaPath, 'utf8');
const sourceFingerprint = createHash('sha256').update(canonicalSchema(sourceSchema)).digest('hex');
try {
  matchesCurrentSchema = readFileSync(generationMarkerPath, 'utf8').trim() === sourceFingerprint &&
    canonicalSchema(sourceSchema) === canonicalSchema(readFileSync(generatedSchemaPath, 'utf8'));
} catch {
  // Generate on first install, after a schema change, or if generation did not finish.
}

if (matchesCurrentSchema) {
  console.log('Prisma Client matches the current schema.');
  process.exit(0);
}

const result = spawnSync(process.execPath, [resolve(root, 'scripts/prisma-offline.mjs'), 'generate'], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
});
if (result.error) {
  console.error(`Prisma Client generation could not run: ${result.error.name}`);
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);

try {
  const generatedSchema = readFileSync(generatedSchemaPath, 'utf8');
  if (canonicalSchema(sourceSchema) !== canonicalSchema(generatedSchema)) {
    console.error('Prisma Client generation completed, but the generated schema does not match the source schema.');
    process.exit(1);
  }
  writeFileSync(generationMarkerPath, `${sourceFingerprint}\n`, 'utf8');
} catch (error) {
  console.error(`Prisma Client generation could not be verified: ${error instanceof Error ? error.name : 'UnknownError'}`);
  process.exit(1);
}
