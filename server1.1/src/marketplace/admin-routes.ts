import { Prisma, PrismaClient } from '@prisma/client';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { requireHostStepUp, type HostStepUpScope } from '../auth/host-step-up.js';
import { canTransitionSellerVerification, type SellerVerificationState } from '../domain/seller-verification.js';

function fail(response: import('express').Response, status: number, code: string, message: string) { response.status(status).json({ error: { code, message } }); }
function id(request: import('express').Request, key: string) { const value = request.params[key]; return Array.isArray(value) ? value[0] ?? '' : value ?? ''; }

export function createAdminRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient; hostStepUp?: Partial<Record<HostStepUpScope, RequestHandler>> } = {}) {
  const router = Router();
  const hostOnly = requireRole(config, 'HOST', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);
  const hostStepUp = (scope: HostStepUpScope) => dependencies.hostStepUp?.[scope] ?? requireHostStepUp(config, scope, dependencies.prisma);
  const database = (response: import('express').Response) => {
    const prisma = db();
    if (!prisma) fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Admin services are temporarily unavailable.');
    return prisma;
  };

  router.get('/admin/dashboard', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try {
      const [users, pendingSellers, openRequests, pendingOffers, activeOrders, unreadNotifications] = await Promise.all([
        prisma.user.count(), prisma.sellerProfile.count({ where: { verificationStatus: { in: ['PENDING_REVIEW', 'UNDER_REVIEW'] } } }),
        prisma.marketplaceRequest.count({ where: { status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] } } }),
        prisma.offer.count({ where: { status: 'PENDING' } }),
        prisma.order.count({ where: { status: { notIn: ['COMPLETED', 'CANCELLED'] } } }),
        prisma.notification.count({ where: { readAt: null } }),
      ]);
      response.status(200).json({ data: { users, pendingSellers, openRequests, pendingOffers, activeOrders, unreadNotifications } });
    } catch (caught) { next(caught); }
  });

  router.get('/admin/sellers/pending-verification', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try {
      const rows = await prisma.sellerProfile.findMany({ where: { verificationStatus: { in: ['PENDING_REVIEW', 'UNDER_REVIEW'] } }, orderBy: { createdAt: 'asc' }, take: 100, include: { user: { select: { email: true, isActive: true } }, documents: { select: { id: true, kind: true, originalName: true, mimeType: true, sizeBytes: true, status: true, submittedAt: true } } } });
      response.status(200).json({ data: rows });
    } catch (caught) { next(caught); }
  });

  router.post('/admin/sellers/:sellerId/verification', hostOnly, hostStepUp('SELLER_DECISION'), async (request, response, next) => {
    const parsed = z.object({ status: z.enum(['UNDER_REVIEW', 'APPROVED', 'VERIFIED', 'REJECTED', 'ADDITIONAL_INFORMATION_REQUIRED', 'REVOKED']), reason: z.string().trim().max(1000).optional() }).strict().safeParse(request.body);
    if (!parsed.success || ['REJECTED', 'ADDITIONAL_INFORMATION_REQUIRED', 'REVOKED'].includes(parsed.data.status) && !parsed.data.reason) { fail(response, 400, 'VALIDATION_ERROR', 'Provide a valid verification decision and its reason.'); return; }
    const prisma = database(response); if (!prisma) return;
    const sellerId = id(request, 'sellerId');
    const nextStatus = (parsed.data.status === 'VERIFIED' ? 'APPROVED' : parsed.data.status) as SellerVerificationState;
    try {
      const result = await prisma.$transaction(async (tx) => {
        const seller = await tx.sellerProfile.findUnique({ where: { userId: sellerId }, select: { verificationStatus: true } });
        if (!seller) return null;
        if (seller.verificationStatus === nextStatus) return { status: nextStatus };
        if (!canTransitionSellerVerification(seller.verificationStatus, nextStatus)) return { invalid: true as const, status: seller.verificationStatus };
        if (nextStatus === 'UNDER_REVIEW' || nextStatus === 'APPROVED') {
          const required = ['RNE_DOC', 'TAX_DOC', 'ADDRESS_DOC', 'AUTHORIZATION_DOC'] as const;
          const versions = await tx.sellerDocument.findMany({ where: { sellerId, kind: { in: [...required] } }, orderBy: { version: 'desc' }, select: { kind: true, status: true } });
          const latest = new Map<string, string>();
          for (const row of versions) if (!latest.has(row.kind)) latest.set(row.kind, row.status);
          const ready = required.every((kind) => latest.has(kind) && (nextStatus !== 'APPROVED' || latest.get(kind) === 'APPROVED'));
          if (!ready) return { blocked: true as const, status: seller.verificationStatus };
        }
        const reason = parsed.data.reason?.trim() || null;
        await tx.sellerProfile.update({ where: { userId: sellerId }, data: { verificationStatus: nextStatus, verificationRejectionReason: ['REJECTED', 'ADDITIONAL_INFORMATION_REQUIRED', 'REVOKED'].includes(nextStatus) ? reason : null } });
        await tx.sellerVerificationEvent.create({ data: { sellerId, actorId: request.auth!.userId, fromState: seller.verificationStatus, toState: nextStatus, reason } });
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: `SELLER_VERIFICATION_${nextStatus}`, entityType: 'SellerProfile', entityId: sellerId, details: { reason }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        await tx.notification.create({ data: { userId: sellerId, type: `SELLER_VERIFICATION_${nextStatus}`, title: `Seller verification: ${nextStatus.toLowerCase().replaceAll('_', ' ')}`, message: reason ?? `Your Seller verification moved to ${nextStatus.toLowerCase().replaceAll('_', ' ')}.`, link: '/seller/status' } });
        return { status: nextStatus };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (!result) { fail(response, 404, 'SELLER_NOT_FOUND', 'Seller was not found.'); return; }
      if ('blocked' in result && result.blocked) { fail(response, 409, 'DOCUMENTS_NOT_READY', 'All four required document kinds must be submitted before review, and approved before approval.'); return; }
      if ('invalid' in result && result.invalid) { fail(response, 409, 'INVALID_VERIFICATION_TRANSITION', 'This Seller verification status transition is not allowed.'); return; }
      response.status(200).json({ data: { sellerId, verificationStatus: result.status.toLowerCase() } });
    } catch (caught) { next(caught); }
  });

  router.patch('/admin/seller-documents/:documentId/review', hostOnly, hostStepUp('SELLER_DECISION'), async (request, response, next) => {
    const parsed = z.object({ status: z.enum(['APPROVED', 'REJECTED']), rejectionReason: z.string().trim().max(1000).optional() }).strict().safeParse(request.body);
    if (!parsed.success || parsed.data.status === 'REJECTED' && !parsed.data.rejectionReason) { fail(response, 400, 'VALIDATION_ERROR', 'Provide a valid document decision and rejection reason.'); return; }
    const prisma = database(response); if (!prisma) return;
    const documentId = id(request, 'documentId');
    try {
      const result = await prisma.$transaction(async (tx) => {
        const document = await tx.sellerDocument.findUnique({ where: { id: documentId }, select: { id: true, sellerId: true, status: true } });
        if (!document) return null;
        if (document.status !== 'PENDING') return { conflict: true as const };
        const changed = await tx.sellerDocument.updateMany({ where: { id: documentId, status: 'PENDING' }, data: { status: parsed.data.status, rejectionReason: parsed.data.status === 'REJECTED' ? parsed.data.rejectionReason : null, reviewerId: request.auth!.userId, reviewedAt: new Date() } });
        if (!changed.count) return { conflict: true as const };
        const updated = await tx.sellerDocument.findUnique({ where: { id: documentId }, select: { id: true, sellerId: true, status: true, rejectionReason: true, reviewedAt: true } });
        if (!updated) return null;
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: `SELLER_DOCUMENT_${parsed.data.status}`, entityType: 'SellerDocument', entityId: documentId, details: { sellerId: document.sellerId, reason: parsed.data.rejectionReason ?? null }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        if (parsed.data.status === 'REJECTED') {
          const profile = await tx.sellerProfile.findUnique({ where: { userId: document.sellerId }, select: { verificationStatus: true } });
          if (profile && profile.verificationStatus !== 'ADDITIONAL_INFORMATION_REQUIRED') {
            await tx.sellerProfile.update({ where: { userId: document.sellerId }, data: { verificationStatus: 'ADDITIONAL_INFORMATION_REQUIRED', verificationRejectionReason: parsed.data.rejectionReason } });
            await tx.sellerVerificationEvent.create({ data: { sellerId: document.sellerId, actorId: request.auth!.userId, fromState: profile.verificationStatus, toState: 'ADDITIONAL_INFORMATION_REQUIRED', reason: parsed.data.rejectionReason } });
          }
        }
        await tx.notification.create({ data: { userId: document.sellerId, type: `SELLER_DOCUMENT_${parsed.data.status}`, title: parsed.data.status === 'APPROVED' ? 'Verification document approved' : 'Verification document rejected', message: parsed.data.status === 'APPROVED' ? 'A verification document was approved.' : parsed.data.rejectionReason!, link: '/seller/documents' } });
        return updated;
      });
      if (!result) { fail(response, 404, 'DOCUMENT_NOT_FOUND', 'Seller document was not found.'); return; }
      if ('conflict' in result && result.conflict) { fail(response, 409, 'DOCUMENT_ALREADY_REVIEWED', 'This document has already been reviewed.'); return; }
      response.status(200).json({ data: result });
    } catch (caught) { next(caught); }
  });

  router.patch('/admin/sellers/:sellerId/status', hostOnly, hostStepUp('ACCOUNT_STATUS'), async (request, response, next) => {
    const parsed = z.object({ isActive: z.boolean(), reason: z.string().trim().min(1).max(1000) }).strict().safeParse(request.body);
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Seller status is invalid.'); return; }
    const prisma = database(response); if (!prisma) return;
    const sellerId = id(request, 'sellerId');
    try {
      const result = await prisma.$transaction(async (tx) => {
        const seller = await tx.sellerProfile.findUnique({ where: { userId: sellerId }, select: { user: { select: { isActive: true, identityStatus: true } } } });
        if (!seller) return null;
        if (seller.user.identityStatus === 'CLOSED') return { closed: true as const };
        await tx.user.update({ where: { id: sellerId }, data: { isActive: parsed.data.isActive, identityStatus: parsed.data.isActive ? 'ACTIVE' : 'SUSPENDED' } });
        if (!parsed.data.isActive) {
          await tx.session.updateMany({ where: { userId: sellerId, revokedAt: null }, data: { revokedAt: new Date() } });
          await tx.ssoSession.updateMany({ where: { userId: sellerId, revokedAt: null }, data: { revokedAt: new Date() } });
        }
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: parsed.data.isActive ? 'SELLER_REACTIVATED' : 'SELLER_SUSPENDED', entityType: 'SellerProfile', entityId: sellerId, details: { reason: parsed.data.reason }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        await tx.notification.create({ data: { userId: sellerId, type: parsed.data.isActive ? 'SELLER_REACTIVATED' : 'SELLER_SUSPENDED', title: parsed.data.isActive ? 'Seller account reactivated' : 'Seller account suspended', message: parsed.data.reason ?? 'An administrator updated your account status.', link: '/seller/profile' } });
        return { isActive: seller.user.isActive };
      });
      if (!result) { fail(response, 404, 'SELLER_NOT_FOUND', 'Seller was not found.'); return; }
      if ('closed' in result && result.closed) { fail(response, 409, 'ACCOUNT_CLOSED', 'A closed identity cannot be reactivated.'); return; }
      response.status(200).json({ data: { sellerId, isActive: parsed.data.isActive } });
    } catch (caught) { next(caught); }
  });

  router.get('/admin/requests', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const page = request.query.page === undefined ? 1 : Number(request.query.page);
    const limit = request.query.limit === undefined ? 20 : Number(request.query.limit);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) { fail(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.'); return; }
    try {
      const [items, total] = await Promise.all([prisma.marketplaceRequest.findMany({ orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { category: { select: { id: true, name: true } }, client: { select: { id: true, clientProfile: { select: { name: true } } } }, _count: { select: { offers: true } } } }), prisma.marketplaceRequest.count()]);
      response.status(200).json({ data: { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (caught) { next(caught); }
  });

  router.get('/admin/orders', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const page = request.query.page === undefined ? 1 : Number(request.query.page);
    const limit = request.query.limit === undefined ? 20 : Number(request.query.limit);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) { fail(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.'); return; }
    try {
      const [items, total] = await Promise.all([prisma.order.findMany({ orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { request: { select: { id: true, partName: true } }, client: { select: { id: true } }, seller: { select: { id: true } } } }), prisma.order.count()]);
      response.status(200).json({ data: { items: items.map(({ totalMinor, ...item }) => ({ ...item, total: `${totalMinor / 1000n}.${String(totalMinor % 1000n).padStart(3, '0')}` })), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (caught) { next(caught); }
  });

  router.get('/admin/offers', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const page = request.query.page === undefined ? 1 : Number(request.query.page);
    const limit = request.query.limit === undefined ? 20 : Number(request.query.limit);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) { fail(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.'); return; }
    try {
      const [items, total] = await Promise.all([
        prisma.offer.findMany({ orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { request: { select: { id: true, partName: true, clientId: true } }, seller: { select: { id: true, sellerProfile: { select: { shopName: true } } } }, order: { select: { id: true, status: true } } } }),
        prisma.offer.count(),
      ]);
      response.status(200).json({ data: { items: items.map(({ unitPriceMinor, deliveryFeeMinor, ...item }) => ({ ...item, price: `${unitPriceMinor / 1000n}.${String(unitPriceMinor % 1000n).padStart(3, '0')}`, deliveryFee: `${deliveryFeeMinor / 1000n}.${String(deliveryFeeMinor % 1000n).padStart(3, '0')}` })), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (caught) { next(caught); }
  });
  return router;
}
