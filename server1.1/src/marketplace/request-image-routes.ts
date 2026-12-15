import { createHash } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { Router, raw } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { createLocalPrivateDocumentStorage, type PrivateDocumentStorage, sniffDocumentMime } from '../storage/private-document-storage.js';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const UPLOAD_LIMIT = 10;
function fail(response: import('express').Response, status: number, code: string, message: string) { response.status(status).json({ error: { code, message } }); }
function param(request: import('express').Request, key: string) { const value = request.params[key]; return Array.isArray(value) ? value[0] ?? '' : value ?? ''; }
function cleanName(value: string) { return value.normalize('NFKC').split(/[\\/]/).at(-1)!.replace(/[\x00-\x1f\x7f"\\]/g, '_').trim().slice(0, 200) || 'image'; }

export function createRequestImageRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient; storage?: PrivateDocumentStorage } = {}) {
  const router = Router();
  const clientOnly = requireRole(config, 'CLIENT', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const sellerOnly = requireRole(config, 'SELLER', { verifiedSeller: true, ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);
  const storage = () => dependencies.storage ?? createLocalPrivateDocumentStorage(config.REQUEST_IMAGE_STORAGE_DIR);
  const uploadBody = raw({ type: [...IMAGE_TYPES], limit: IMAGE_MAX_BYTES });

  router.post('/client/request-photos', clientOnly, uploadBody, async (request, response, next) => {
    const declared = request.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (!declared || !IMAGE_TYPES.includes(declared as typeof IMAGE_TYPES[number])) { fail(response, 415, 'UNSUPPORTED_IMAGE_TYPE', 'Upload a JPEG, PNG, or WebP image.'); return; }
    if (!Buffer.isBuffer(request.body) || request.body.length === 0) { fail(response, 400, 'INVALID_IMAGE', 'Provide a non-empty image.'); return; }
    if (request.body.length > IMAGE_MAX_BYTES) { fail(response, 413, 'IMAGE_TOO_LARGE', 'Images must be 5 MiB or smaller.'); return; }
    if (sniffDocumentMime(request.body) !== declared) { fail(response, 415, 'UNSUPPORTED_IMAGE_TYPE', 'The image content does not match its declared type.'); return; }
    const kind = request.get('x-request-image-kind') ?? 'PART_PHOTO';
    if (kind !== 'PART_PHOTO' && kind !== 'REGISTRATION_PHOTO') { fail(response, 400, 'INVALID_IMAGE_KIND', 'Choose a part photo or vehicle registration photo.'); return; }
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Request images are temporarily unavailable.'); return; }
    let stored: { storageKey: string; sha256: string } | undefined;
    try {
      stored = await storage().put(request.body);
      const userId = request.auth!.userId;
      const originalName = cleanName(request.get('x-file-name') ?? `request-image.${declared === 'image/jpeg' ? 'jpg' : declared === 'image/png' ? 'png' : 'webp'}`);
      const image = await prisma.$transaction(async (tx) => {
        const existing = await tx.requestImage.count({ where: { clientId: userId, requestId: null } });
        if (existing >= UPLOAD_LIMIT) return null;
        return tx.requestImage.create({ data: { clientId: userId, kind, originalName, storageKey: stored!.storageKey, mimeType: declared, sizeBytes: request.body.length, sha256: stored!.sha256 }, select: { id: true, kind: true, originalName: true, mimeType: true, sizeBytes: true } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (!image) { await storage().remove(stored.storageKey); fail(response, 409, 'IMAGE_UPLOAD_LIMIT', 'Remove an unused image before uploading another.'); return; }
      response.status(201).json({ data: { ...image, size: image.sizeBytes } });
    } catch (caught) {
      if (stored) { try { await storage().remove(stored.storageKey); } catch { /* Retain the original upload error. */ } }
      next(caught);
    }
  });

  router.delete('/client/request-photos/:imageId', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Request images are temporarily unavailable.'); return; }
    try {
      const image = await prisma.requestImage.findFirst({ where: { id: param(request, 'imageId'), clientId: request.auth!.userId }, select: { id: true, requestId: true, storageKey: true } });
      if (!image) { fail(response, 404, 'IMAGE_NOT_FOUND', 'Image was not found.'); return; }
      if (image.requestId) { fail(response, 409, 'IMAGE_ALREADY_ATTACHED', 'An image attached to a request cannot be removed.'); return; }
      const deleted = await prisma.requestImage.deleteMany({ where: { id: image.id, clientId: request.auth!.userId, requestId: null } });
      if (!deleted.count) { fail(response, 409, 'IMAGE_CHANGED', 'The image changed; reload and retry.'); return; }
      try { await storage().remove(image.storageKey); } catch { /* Metadata is gone; an orphaned private object can be removed by storage maintenance. */ }
      response.status(204).end();
    } catch (caught) { next(caught); }
  });

  router.get('/client/requests/:requestId/images/:imageId', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Request images are temporarily unavailable.'); return; }
    try {
      const requestId = param(request, 'requestId'); const imageId = param(request, 'imageId'); const userId = request.auth!.userId;
      const image = await prisma.requestImage.findFirst({ where: { id: imageId, clientId: userId, requestId, request: { clientId: userId } }, select: { storageKey: true, sha256: true, mimeType: true, sizeBytes: true } });
      if (!image || !IMAGE_TYPES.includes(image.mimeType as typeof IMAGE_TYPES[number])) { fail(response, 404, 'IMAGE_NOT_FOUND', 'Image was not found.'); return; }
      const bytes = await storage().read(image.storageKey);
      if (bytes.length !== image.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== image.sha256 || sniffDocumentMime(bytes) !== image.mimeType) { fail(response, 410, 'IMAGE_UNAVAILABLE', 'The stored image is unavailable.'); return; }
      response.setHeader('Cache-Control', 'private, no-store'); response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      response.type(image.mimeType).status(200).send(bytes);
    } catch (caught) { next(caught); }
  });

  router.get('/seller/requests/:requestId/images/:imageId', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Request images are temporarily unavailable.'); return; }
    try {
      const requestId = param(request, 'requestId'); const imageId = param(request, 'imageId'); const sellerId = request.auth!.userId;
      const image = await prisma.requestImage.findFirst({
        where: {
          id: imageId,
          requestId,
          request: { id: requestId, clientId: { not: sellerId }, status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] } },
        },
        select: { kind: true, storageKey: true, sha256: true, mimeType: true, sizeBytes: true, request: { select: { registrationPhotoSharedAt: true } } },
      });
      if (!image || !image.request || (image.kind === 'REGISTRATION_PHOTO' && !image.request.registrationPhotoSharedAt) || !IMAGE_TYPES.includes(image.mimeType as typeof IMAGE_TYPES[number])) {
        fail(response, 404, 'IMAGE_NOT_FOUND', 'Image was not found.'); return;
      }
      const bytes = await storage().read(image.storageKey);
      if (bytes.length !== image.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== image.sha256 || sniffDocumentMime(bytes) !== image.mimeType) { fail(response, 410, 'IMAGE_UNAVAILABLE', 'The stored image is unavailable.'); return; }
      response.setHeader('Cache-Control', 'private, no-store'); response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      response.type(image.mimeType).status(200).send(bytes);
    } catch (caught) { next(caught); }
  });
  return router;
}
