import { createHash } from 'node:crypto';
import { Prisma, PrismaClient, SellerDocumentKind } from '@prisma/client';
import { Router, raw } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { createLocalPrivateDocumentStorage, DOCUMENT_MAX_BYTES, DOCUMENT_MIME_TYPES, type PrivateDocumentStorage, sniffDocumentMime } from '../storage/private-document-storage.js';
import { canonicalSellerVerificationState } from '../domain/seller-verification.js';

const kinds = Object.values(SellerDocumentKind);
const safeDocumentSelect = { id: true, kind: true, version: true, originalName: true, mimeType: true, sizeBytes: true, status: true, rejectionReason: true, submittedAt: true, reviewedAt: true } as const;
function fail(response: import('express').Response, status: number, code: string, message: string) { response.status(status).json({ error: { code, message } }); }
function param(request: import('express').Request, key: string) { const value = request.params[key]; return Array.isArray(value) ? value[0] ?? '' : value ?? ''; }
function cleanName(name: string) { return name.normalize('NFKC').split(/[\\/]/).at(-1)!.replace(/[\x00-\x1f\x7f"\\]/g, '_').trim().slice(0, 200) || 'document'; }
function attachmentName(name: string) { return cleanName(name).replace(/[^A-Za-z0-9._ -]/g, '_').replace(/\s+/g, '_') || 'document'; }

export function createSellerDocumentRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient; storage?: PrivateDocumentStorage } = {}) {
  const router = Router();
  const sellerOnly = requireRole(config, 'SELLER', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const hostOnly = requireRole(config, 'HOST', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);
  const storage = () => dependencies.storage ?? createLocalPrivateDocumentStorage(config.DOCUMENT_STORAGE_DIR);
  const uploadBody = raw({ type: [...DOCUMENT_MIME_TYPES], limit: DOCUMENT_MAX_BYTES });

  async function sendPrivateDocument(response: import('express').Response, document: { storageKey: string; sha256: string; mimeType: string; originalName: string; sizeBytes: number }) {
    const bytes = await storage().read(document.storageKey);
    if (bytes.length !== document.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== document.sha256 || sniffDocumentMime(bytes) !== document.mimeType) {
      fail(response, 410, 'DOCUMENT_UNAVAILABLE', 'The stored document is unavailable.');
      return;
    }
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Type', document.mimeType);
    response.setHeader('Content-Length', String(bytes.length));
    response.setHeader('Content-Disposition', `attachment; filename="${attachmentName(document.originalName)}"`);
    response.status(200).send(bytes);
  }

  router.post('/seller/documents', sellerOnly, uploadBody, async (request, response, next) => {
    const kind = z.nativeEnum(SellerDocumentKind).safeParse(request.query.kind);
    if (!kind.success) { fail(response, 400, 'INVALID_DOCUMENT', 'Provide a supported document kind.'); return; }
    const declaredMime = request.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (!declaredMime || !DOCUMENT_MIME_TYPES.includes(declaredMime as typeof DOCUMENT_MIME_TYPES[number])) { fail(response, 415, 'UNSUPPORTED_DOCUMENT_TYPE', 'Upload a PDF, JPEG, PNG, or WebP document.'); return; }
    if (!Buffer.isBuffer(request.body) || request.body.length === 0) { fail(response, 400, 'INVALID_DOCUMENT', 'Provide a non-empty document file.'); return; }
    if (request.body.length > DOCUMENT_MAX_BYTES) { fail(response, 413, 'DOCUMENT_TOO_LARGE', 'Documents must be 5 MiB or smaller.'); return; }
    const actualMime = sniffDocumentMime(request.body);
    if (!declaredMime || !DOCUMENT_MIME_TYPES.includes(declaredMime as typeof DOCUMENT_MIME_TYPES[number]) || actualMime !== declaredMime) {
      fail(response, 415, 'UNSUPPORTED_DOCUMENT_TYPE', 'Upload a valid PDF, JPEG, PNG, or WebP document.'); return;
    }
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Document submission is temporarily unavailable.'); return; }
    let stored: { storageKey: string; sha256: string } | undefined;
    try {
      const privateStorage = storage();
      stored = await privateStorage.put(request.body);
      const sellerId = request.auth!.userId;
      const originalName = cleanName(request.get('x-file-name') ?? `${kind.data.toLowerCase()}.${actualMime === 'application/pdf' ? 'pdf' : actualMime === 'image/jpeg' ? 'jpg' : actualMime === 'image/png' ? 'png' : 'webp'}`);
      const saved = await prisma.$transaction(async (tx) => {
        const profile = await tx.sellerProfile.findUnique({ where: { userId: sellerId }, select: { verificationStatus: true } });
        if (!profile) return null;
        const previous = await tx.sellerDocument.findFirst({ where: { sellerId, kind: kind.data }, orderBy: { version: 'desc' }, select: { version: true } });
        const document = await tx.sellerDocument.create({
          data: { sellerId, kind: kind.data, version: (previous?.version ?? 0) + 1, originalName, storageKey: stored!.storageKey, mimeType: actualMime, sizeBytes: request.body.length, sha256: stored!.sha256 },
          select: safeDocumentSelect,
        });
        const currentState = canonicalSellerVerificationState(profile.verificationStatus);
        const shouldQueue = ['NOT_SUBMITTED', 'ADDITIONAL_INFORMATION_REQUIRED', 'REJECTED', 'APPROVED', 'REVOKED'].includes(currentState);
        if (shouldQueue) {
          const reason = currentState === 'NOT_SUBMITTED' ? 'Initial verification documents submitted.' : 'A corrected or updated verification document was submitted.';
          await tx.sellerProfile.update({ where: { userId: sellerId }, data: { verificationStatus: 'PENDING_REVIEW', verificationRejectionReason: null } });
          await tx.sellerVerificationEvent.create({ data: { sellerId, fromState: profile.verificationStatus, toState: 'PENDING_REVIEW', reason } });
        }
        await tx.auditEvent.create({ data: { actorId: sellerId, action: 'SELLER_DOCUMENT_SUBMITTED', entityType: 'SellerDocument', entityId: document.id, details: { kind: kind.data }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        return { document };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (!saved) { await privateStorage.remove(stored.storageKey); fail(response, 404, 'SELLER_PROFILE_NOT_FOUND', 'Seller profile was not found.'); return; }
      response.status(201).json({ data: saved.document });
    } catch (caught) {
      if (stored) { try { await storage().remove(stored.storageKey); } catch { /* preserve the original failure; storage cleanup can be retried operationally. */ } }
      next(caught);
    }
  });

  router.get('/seller/documents', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Documents are temporarily unavailable.'); return; }
    try {
      const documents = await prisma.sellerDocument.findMany({ where: { sellerId: request.auth!.userId }, orderBy: { submittedAt: 'desc' }, select: safeDocumentSelect });
      response.status(200).json({ data: documents });
    } catch (caught) { next(caught); }
  });

  router.delete('/seller/documents/:kind', sellerOnly, async (_request, response) => {
    fail(response, 410, 'DOCUMENT_HISTORY_PRESERVED', 'Submitted verification documents are retained in the review history. Submit a corrected version instead.');
  });

  router.get('/seller/documents/:documentId/content', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Documents are temporarily unavailable.'); return; }
    try {
      const document = await prisma.sellerDocument.findFirst({ where: { id: param(request, 'documentId'), sellerId: request.auth!.userId }, select: { storageKey: true, sha256: true, mimeType: true, originalName: true, sizeBytes: true } });
      if (!document) { fail(response, 404, 'DOCUMENT_NOT_FOUND', 'Document was not found.'); return; }
      await sendPrivateDocument(response, document);
    } catch (caught) { next(caught); }
  });

  router.get('/admin/seller-documents/:documentId/content', hostOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Documents are temporarily unavailable.'); return; }
    try {
      const document = await prisma.sellerDocument.findUnique({ where: { id: param(request, 'documentId') }, select: { storageKey: true, sha256: true, mimeType: true, originalName: true, sizeBytes: true } });
      if (!document) { fail(response, 404, 'DOCUMENT_NOT_FOUND', 'Document was not found.'); return; }
      await sendPrivateDocument(response, document);
    } catch (caught) { next(caught); }
  });
  return router;
}
