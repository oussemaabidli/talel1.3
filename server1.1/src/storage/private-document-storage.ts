import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, unlink } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
export const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export type DocumentMimeType = typeof DOCUMENT_MIME_TYPES[number];

export interface PrivateDocumentStorage {
  put(bytes: Buffer): Promise<{ storageKey: string; sha256: string }>;
  read(storageKey: string): Promise<Buffer>;
  remove(storageKey: string): Promise<void>;
}

function safeKey(storageKey: string): boolean { return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.doc$/.test(storageKey); }

function privatePath(root: string, key: string) {
  if (!safeKey(key)) throw new Error('Invalid private document key.');
  const path = resolve(root, key);
  if (!path.startsWith(`${resolve(root)}${process.platform === 'win32' ? '\\' : '/'}`)) throw new Error('Invalid private document key.');
  return path;
}

export function sniffDocumentMime(bytes: Buffer): DocumentMimeType | null {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

export function createLocalPrivateDocumentStorage(directory: string): PrivateDocumentStorage {
  if (!directory.trim()) throw new Error('A private document storage directory is required.');
  const root = isAbsolute(directory) ? resolve(directory) : resolve(process.cwd(), directory);
  return {
    async put(bytes) {
      await mkdir(root, { recursive: true, mode: 0o700 });
      const storageKey = `${randomUUID()}.doc`;
      const target = privatePath(root, storageKey);
      const file = await open(target, 'wx', 0o600);
      try { await file.writeFile(bytes); }
      catch (caught) {
        await file.close();
        try { await unlink(target); } catch { /* best effort cleanup of a partial private upload. */ }
        throw caught;
      }
      await file.close();
      return { storageKey, sha256: createHash('sha256').update(bytes).digest('hex') };
    },
    async read(storageKey) {
      const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
      const file = await open(privatePath(root, storageKey), flags);
      try {
        const details = await file.stat();
        if (!details.isFile()) throw new Error('Stored document is not a regular file.');
        return await file.readFile();
      } finally { await file.close(); }
    },
    async remove(storageKey) {
      try { await unlink(privatePath(root, storageKey)); } catch (caught) {
        if (!(caught instanceof Error && 'code' in caught && caught.code === 'ENOENT')) throw caught;
      }
    },
  };
}
