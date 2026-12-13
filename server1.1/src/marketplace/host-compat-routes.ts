import { Prisma, PrismaClient, UserRole } from '@prisma/client';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { requireHostStepUp, type HostStepUpScope } from '../auth/host-step-up.js';
import { canTransitionSellerVerification, canonicalSellerVerificationState, type SellerVerificationState } from '../domain/seller-verification.js';
import { millimesToTnd } from '../domain/money.js';
import { createHash } from 'node:crypto';
import { createLocalPrivateDocumentStorage, DOCUMENT_MIME_TYPES, sniffDocumentMime } from '../storage/private-document-storage.js';

function fail(response: import('express').Response, status: number, code: string, message: string) { response.status(status).json({ error: { code, message } }); }
function id(request: import('express').Request, key: string) { const value = request.params[key]; return Array.isArray(value) ? value[0] ?? '' : value ?? ''; }
const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(1_000_000).default(1), limit: z.coerce.number().int().min(1).max(100).default(50) });

export function createHostCompatRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient; hostStepUp?: Partial<Record<HostStepUpScope, RequestHandler>> } = {}) {
  const router = Router();
  const hostOnly = requireRole(config, 'HOST', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);
  const hostStepUp = (scope: HostStepUpScope) => dependencies.hostStepUp?.[scope] ?? requireHostStepUp(config, scope, dependencies.prisma);
  const database = (response: import('express').Response) => { const prisma = db(); if (!prisma) fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Host services are temporarily unavailable.'); return prisma; };

  router.get('/host/dashboard', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try {
      const [users, clients, sellers, requests, orders, completedOrders, orderTotals, categoryCounts, recentOrders, recentActivity] = await Promise.all([
        prisma.user.count(), prisma.user.count({ where: { roles: { some: { role: 'CLIENT' } } } }), prisma.user.count({ where: { roles: { some: { role: 'SELLER' } } } }),
        prisma.marketplaceRequest.count(), prisma.order.count(), prisma.order.count({ where: { status: 'COMPLETED' } }),
        prisma.order.aggregate({ where: { status: { not: 'CANCELLED' } }, _sum: { totalMinor: true } }),
        prisma.category.findMany({ where: { isActive: true }, select: { name: true, _count: { select: { requests: true } } }, orderBy: { name: 'asc' }, take: 10 }),
        prisma.order.findMany({ orderBy: { createdAt: 'desc' }, take: 8, include: { client: { select: { email: true, clientProfile: { select: { name: true } } } }, seller: { select: { email: true, sellerProfile: { select: { shopName: true } } } }, offer: { select: { partName: true } } } }),
        prisma.auditEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 8, include: { actor: { select: { email: true } } } }),
      ]);
      const monthlyRows = await prisma.$queryRaw<Array<{ month: Date; orderCount: bigint; valueMinor: bigint }>>`SELECT date_trunc('month', "createdAt") AS month, COUNT(*)::bigint AS "orderCount", COALESCE(SUM("totalMinor"), 0)::bigint AS "valueMinor" FROM "Order" WHERE status <> 'CANCELLED' AND "createdAt" >= now() - interval '12 months' GROUP BY 1 ORDER BY 1`;
      response.status(200).json({ data: {
        users, clients, sellers, requests, orders, completedOrders,
        nonCancelledOrderValueTnd: millimesToTnd(orderTotals._sum.totalMinor ?? 0n),
        monthlyOrderValue: monthlyRows.map((row) => ({ month: row.month.toISOString().slice(0, 7), orderCount: Number(row.orderCount), nonCancelledOrderValueTnd: millimesToTnd(row.valueMinor) })),
        categories: categoryCounts.map((row) => ({ name: row.name, value: row._count.requests })),
        recentOrders: recentOrders.map((row) => ({ id: row.id, status: row.status, totalAmount: millimesToTnd(row.totalMinor), createdAt: row.createdAt, clientName: row.client.clientProfile?.name ?? row.client.email, sellerName: row.seller.sellerProfile?.shopName ?? row.seller.email, partName: row.offer.partName })),
        recentActivity: recentActivity.map((row) => ({ id: row.id, actor: row.actor?.email ?? 'System', action: row.action, entityType: row.entityType, entityId: row.entityId, createdAt: row.createdAt })),
      } });
    } catch (caught) { next(caught); }
  });

  router.get('/host/reports', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const from = request.query.from === undefined ? undefined : new Date(String(request.query.from));
    const to = request.query.to === undefined ? undefined : new Date(String(request.query.to));
    if ((from && !Number.isFinite(from.getTime())) || (to && !Number.isFinite(to.getTime())) || (from && to && from > to)) { fail(response, 400, 'VALIDATION_ERROR', 'Report date range is invalid.'); return; }
    const where = from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {};
    try {
      const [count, completedCount, cancelledCount, nonCancelled, completed, cancelled, ordersByMonth, categoryRows, popularParts] = await Promise.all([
        prisma.order.count({ where }), prisma.order.count({ where: { ...where, status: 'COMPLETED' } }), prisma.order.count({ where: { ...where, status: 'CANCELLED' } }),
        prisma.order.aggregate({ where: { ...where, status: { not: 'CANCELLED' } }, _sum: { totalMinor: true } }),
        prisma.order.aggregate({ where: { ...where, status: 'COMPLETED' }, _sum: { totalMinor: true } }),
        prisma.order.aggregate({ where: { ...where, status: 'CANCELLED' }, _sum: { totalMinor: true } }),
        prisma.$queryRaw<Array<{ month: Date; orderCount: bigint; valueMinor: bigint }>>`SELECT date_trunc('month', "createdAt") AS month, COUNT(*)::bigint AS "orderCount", COALESCE(SUM("totalMinor"), 0)::bigint AS "valueMinor" FROM "Order" WHERE status <> 'CANCELLED' AND (${from ?? null}::timestamptz IS NULL OR "createdAt" >= ${from ?? null}) AND (${to ?? null}::timestamptz IS NULL OR "createdAt" <= ${to ?? null}) GROUP BY 1 ORDER BY 1`,
        prisma.marketplaceRequest.groupBy({ by: ['categoryId'], where: from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}, _count: { _all: true }, orderBy: { _count: { categoryId: 'desc' } }, take: 10 }),
        prisma.marketplaceRequest.groupBy({ by: ['partName'], where: from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}, _count: { _all: true }, orderBy: { _count: { partName: 'desc' } }, take: 10 }),
      ]);
      const categories = await prisma.category.findMany({ where: { id: { in: categoryRows.map((row) => row.categoryId) } }, select: { id: true, name: true } });
      const nameById = new Map(categories.map(({ id: categoryId, name }) => [categoryId, name]));
      response.status(200).json({ data: {
        orders: { count, completedCount, cancelledCount, nonCancelledOrderValueTnd: millimesToTnd(nonCancelled._sum.totalMinor ?? 0n), completedOrderValueTnd: millimesToTnd(completed._sum.totalMinor ?? 0n), cancelledOrderValueTnd: millimesToTnd(cancelled._sum.totalMinor ?? 0n) },
        monthlyOrders: ordersByMonth.map((row) => ({ month: row.month.toISOString().slice(0, 7), orderCount: Number(row.orderCount), nonCancelledOrderValueTnd: millimesToTnd(row.valueMinor) })),
        requestsByCategory: categoryRows.map((row) => ({ name: nameById.get(row.categoryId) ?? 'Unknown category', count: row._count._all })),
        popularParts: popularParts.map((row) => ({ name: row.partName, count: row._count._all })),
      } });
    } catch (caught) { next(caught); }
  });

  router.get('/host/users', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const parsed = pageSchema.safeParse(request.query); const role = request.query.role === undefined ? undefined : String(request.query.role).toUpperCase(); const search = typeof request.query.search === 'string' ? request.query.search.trim().slice(0, 120) : '';
    if (!parsed.success || (role && !Object.values(UserRole).includes(role as UserRole))) { fail(response, 400, 'VALIDATION_ERROR', 'User filters are invalid.'); return; }
    const where = { ...(role ? { roles: { some: { role: role as UserRole } } } : {}), ...(search ? { OR: [{ email: { contains: search, mode: 'insensitive' as const } }, { phone: { contains: search, mode: 'insensitive' as const } }, { clientProfile: { name: { contains: search, mode: 'insensitive' as const } } }, { sellerProfile: { name: { contains: search, mode: 'insensitive' as const } } }] } : {}) };
    try {
      const [rows, total] = await Promise.all([prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (parsed.data.page - 1) * parsed.data.limit, take: parsed.data.limit, include: { roles: true, clientProfile: { include: { vehicles: true } }, sellerProfile: true, _count: { select: { clientOrders: true, orders: true, clientRequests: true } } } }), prisma.user.count({ where })]);
      const items = rows;
      response.status(200).json({ data: request.query.page === undefined ? items : { items, pagination: { page: parsed.data.page, limit: parsed.data.limit, total, totalPages: Math.ceil(total / parsed.data.limit) } } });
    } catch (caught) { next(caught); }
  });

  router.get('/host/users/:userId/registration', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try {
      const row = await prisma.user.findUnique({ where: { id: id(request, 'userId') }, select: { id: true, email: true, phone: true, isActive: true, createdAt: true, roles: { select: { role: true } }, clientProfile: { include: { vehicles: true } }, sellerProfile: { include: { governorate: { select: { name: true } }, categoryLinks: { include: { category: { select: { name: true } } } } } } } });
      if (!row) { fail(response, 404, 'USER_NOT_FOUND', 'User was not found.'); return; }
      response.status(200).json({ data: { ...row, role: row.roles[0]?.role, profile: row.sellerProfile ? { ...row.sellerProfile, verificationStatus: canonicalSellerVerificationState(row.sellerProfile.verificationStatus).toLowerCase(), governorate: row.sellerProfile.governorate?.name ?? null, categories: row.sellerProfile.categoryLinks.map((link) => link.category.name) } : null } });
    } catch (caught) { next(caught); }
  });

  router.patch('/host/users/:userId/status', hostOnly, hostStepUp('ACCOUNT_STATUS'), async (request, response, next) => {
    const parsed = z.object({ isActive: z.boolean(), reason: z.string().trim().min(1).max(1000) }).strict().safeParse(request.body); const prisma = database(response); if (!prisma) return;
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'User status is invalid.'); return; }
    const userId = id(request, 'userId');
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const changed = await tx.user.updateMany({ where: { id: userId, identityStatus: { in: ['ACTIVE', 'SUSPENDED', 'RESTRICTED'] }, roles: { some: { role: { in: ['CLIENT', 'SELLER'] } } } }, data: { isActive: parsed.data.isActive, identityStatus: parsed.data.isActive ? 'ACTIVE' : 'SUSPENDED' } });
        if (!changed.count) return false;
        if (!parsed.data.isActive) {
          await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
          await tx.ssoSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
        }
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: parsed.data.isActive ? 'USER_REACTIVATED' : 'USER_SUSPENDED', entityType: 'User', entityId: userId, details: { reason: parsed.data.reason }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        return true;
      });
      if (!updated) { fail(response, 404, 'USER_NOT_FOUND', 'Client or Seller was not found.'); return; }
      response.status(200).json({ data: { id: userId, isActive: parsed.data.isActive } });
    } catch (caught) { next(caught); }
  });

  router.get('/host/sellers', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const search = typeof request.query.search === 'string' ? request.query.search.trim().slice(0, 120) : '';
    const status = typeof request.query.status === 'string' ? request.query.status.toUpperCase() : '';
    const statusAliases: Record<string, SellerVerificationState> = { PENDING_VERIFICATION: 'PENDING_REVIEW', VERIFIED: 'APPROVED' };
    const canonicalStatus = status ? statusAliases[status] ?? status : '';
    if (canonicalStatus && !['NOT_SUBMITTED', 'PENDING_REVIEW', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'APPROVED', 'REJECTED', 'REVOKED'].includes(canonicalStatus)) { fail(response, 400, 'VALIDATION_ERROR', 'Seller verification status is invalid.'); return; }
    try {
      const rows = await prisma.sellerProfile.findMany({ where: { ...(canonicalStatus ? { verificationStatus: canonicalStatus as never } : {}), ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { shopName: { contains: search, mode: 'insensitive' } }, { user: { email: { contains: search, mode: 'insensitive' } } }] } : {}) }, orderBy: { createdAt: 'desc' }, take: 100, include: { user: { select: { id: true, email: true, phone: true, isActive: true, createdAt: true, _count: { select: { orders: true } } } }, _count: { select: { documents: true } } } });
      const items = await Promise.all(rows.map(async ({ user, ...profile }) => {
        const aggregate = await prisma.order.aggregate({ where: { sellerId: user.id, status: 'COMPLETED' }, _sum: { totalMinor: true } });
        return { ...user, profile: { ...profile, verificationStatus: canonicalSellerVerificationState(profile.verificationStatus).toLowerCase() }, _count: { orders: user._count.orders, documents: profile._count.documents }, completedRevenueTnd: millimesToTnd(aggregate._sum.totalMinor ?? 0n) };
      }));
      response.status(200).json({ data: items });
    } catch (caught) { next(caught); }
  });

  router.patch('/host/sellers/:sellerId/verification', hostOnly, hostStepUp('SELLER_DECISION'), async (request, response, next) => {
    const parsed = z.object({ status: z.enum(['under_review', 'approved', 'verified', 'rejected', 'additional_information_required', 'revoked']), rejectionReason: z.string().trim().max(1000).optional() }).strict().safeParse(request.body);
    const prisma = database(response); if (!prisma) return;
    if (!parsed.success || ['rejected', 'additional_information_required', 'revoked'].includes(parsed.data.status) && !parsed.data.rejectionReason) { fail(response, 400, 'VALIDATION_ERROR', 'Provide a valid seller decision and its reason.'); return; }
    const sellerId = id(request, 'sellerId'); const requestedStatus = parsed.data.status === 'verified' ? 'approved' : parsed.data.status;
    const nextStatus = requestedStatus.toUpperCase() as SellerVerificationState;
    try {
      const result = await prisma.$transaction(async (tx) => {
        const seller = await tx.sellerProfile.findUnique({ where: { userId: sellerId }, select: { verificationStatus: true } });
        if (!seller) return 'missing' as const;
        if (seller.verificationStatus === nextStatus) return nextStatus;
        if (!canTransitionSellerVerification(seller.verificationStatus, nextStatus)) return 'invalid-transition' as const;
        if (nextStatus === 'UNDER_REVIEW' || nextStatus === 'APPROVED') {
          const required = ['RNE_DOC', 'TAX_DOC', 'ADDRESS_DOC', 'AUTHORIZATION_DOC'] as const;
          const versions = await tx.sellerDocument.findMany({ where: { sellerId, kind: { in: [...required] } }, orderBy: { version: 'desc' }, select: { kind: true, status: true } });
          const latest = new Map<string, string>();
          for (const row of versions) if (!latest.has(row.kind)) latest.set(row.kind, row.status);
          if (!required.every((kind) => latest.has(kind) && (nextStatus !== 'APPROVED' || latest.get(kind) === 'APPROVED'))) return 'documents' as const;
        }
        const reason = parsed.data.rejectionReason?.trim() || null;
        await tx.sellerProfile.update({ where: { userId: sellerId }, data: { verificationStatus: nextStatus, verificationRejectionReason: ['REJECTED', 'ADDITIONAL_INFORMATION_REQUIRED', 'REVOKED'].includes(nextStatus) ? reason : null } });
        await tx.sellerVerificationEvent.create({ data: { sellerId, actorId: request.auth!.userId, fromState: seller.verificationStatus, toState: nextStatus, reason } });
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: `SELLER_VERIFICATION_${nextStatus}`, entityType: 'SellerProfile', entityId: sellerId, details: { reason }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        await tx.notification.create({ data: { userId: sellerId, type: `SELLER_VERIFICATION_${nextStatus}`, title: `Seller verification: ${nextStatus.toLowerCase().replaceAll('_', ' ')}`, message: reason ?? `Your Seller verification moved to ${nextStatus.toLowerCase().replaceAll('_', ' ')}.`, link: '/seller/status' } });
        return nextStatus;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (result === 'missing') { fail(response, 404, 'SELLER_NOT_FOUND', 'Seller was not found.'); return; }
      if (result === 'invalid-transition') { fail(response, 409, 'INVALID_VERIFICATION_TRANSITION', 'This Seller verification status transition is not allowed.'); return; }
      if (result === 'documents') { fail(response, 409, 'DOCUMENTS_NOT_READY', 'All four required document kinds must be submitted before review, and approved before approval.'); return; }
      response.status(200).json({ data: { userId: sellerId, verificationStatus: result.toLowerCase() } });
    } catch (caught) { next(caught); }
  });

  router.get('/host/sellers/:sellerId/documents', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const sellerId = id(request, 'sellerId');
    try {
      const seller = await prisma.sellerProfile.findUnique({ where: { userId: sellerId }, select: { userId: true } });
      if (!seller) { fail(response, 404, 'SELLER_NOT_FOUND', 'Seller was not found.'); return; }
      const rows = await prisma.sellerDocument.findMany({ where: { sellerId }, orderBy: { submittedAt: 'desc' }, include: { reviewer: { select: { email: true } } } });
      response.status(200).json({ data: rows.map(({ storageKey: _storageKey, sha256: _sha256, reviewerId: _reviewerId, status, ...row }) => ({ ...row, status: status.toLowerCase() })) });
    } catch (caught) { next(caught); }
  });

  router.get('/host/sellers/:sellerId/documents/:documentId/file', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try {
      const document = await prisma.sellerDocument.findFirst({ where: { id: id(request, 'documentId'), sellerId: id(request, 'sellerId') }, select: { storageKey: true, sha256: true, mimeType: true, originalName: true, sizeBytes: true } });
      if (!document) { fail(response, 404, 'DOCUMENT_NOT_FOUND', 'Document was not found.'); return; }
      if (!DOCUMENT_MIME_TYPES.includes(document.mimeType as typeof DOCUMENT_MIME_TYPES[number])) { fail(response, 410, 'DOCUMENT_UNAVAILABLE', 'The stored document is unavailable.'); return; }
      const bytes = await createLocalPrivateDocumentStorage(config.DOCUMENT_STORAGE_DIR).read(document.storageKey);
      if (bytes.length !== document.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== document.sha256 || sniffDocumentMime(bytes) !== document.mimeType) { fail(response, 410, 'DOCUMENT_UNAVAILABLE', 'The stored document is unavailable.'); return; }
      const safeName = document.originalName.split(/[\\/]/).at(-1)!.replace(/[^A-Za-z0-9._ -]/g, '_').replace(/\s+/g, '_') || 'document';
      response.setHeader('Cache-Control', 'private, no-store'); response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Content-Type', document.mimeType); response.setHeader('Content-Disposition', `attachment; filename="${safeName}"`); response.status(200).send(bytes);
    } catch (caught) { next(caught); }
  });

  router.patch('/host/sellers/:sellerId/documents/:documentId/review', hostOnly, hostStepUp('SELLER_DECISION'), async (request, response, next) => {
    const parsed = z.object({ status: z.enum(['approved', 'rejected']), rejectionReason: z.string().trim().max(1000).optional() }).strict().safeParse(request.body);
    const prisma = database(response); if (!prisma) return;
    if (!parsed.success || (parsed.data.status === 'rejected' && !parsed.data.rejectionReason)) { fail(response, 400, 'VALIDATION_ERROR', 'Provide a valid document decision and rejection reason.'); return; }
    const documentId = id(request, 'documentId'); const sellerId = id(request, 'sellerId'); const nextStatus = parsed.data.status === 'approved' ? 'APPROVED' : 'REJECTED';
    try {
      const result = await prisma.$transaction(async (tx) => {
        const document = await tx.sellerDocument.findFirst({ where: { id: documentId, sellerId }, select: { id: true, sellerId: true, status: true } });
        if (!document) return 'missing' as const;
        if (document.status !== 'PENDING') return 'conflict' as const;
        const changed = await tx.sellerDocument.updateMany({ where: { id: documentId, sellerId, status: 'PENDING' }, data: { status: nextStatus, rejectionReason: nextStatus === 'REJECTED' ? parsed.data.rejectionReason : null, reviewerId: request.auth!.userId, reviewedAt: new Date() } });
        if (!changed.count) return 'conflict' as const;
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: `SELLER_DOCUMENT_${nextStatus}`, entityType: 'SellerDocument', entityId: documentId, details: { sellerId, reason: parsed.data.rejectionReason ?? null }, ipAddress: request.ip, userAgent: request.get('User-Agent'), correlationId: request.get('X-Correlation-Id') } });
        if (nextStatus === 'REJECTED') {
          const profile = await tx.sellerProfile.findUnique({ where: { userId: sellerId }, select: { verificationStatus: true } });
          if (profile && profile.verificationStatus !== 'ADDITIONAL_INFORMATION_REQUIRED') {
            await tx.sellerProfile.update({ where: { userId: sellerId }, data: { verificationStatus: 'ADDITIONAL_INFORMATION_REQUIRED', verificationRejectionReason: parsed.data.rejectionReason } });
            await tx.sellerVerificationEvent.create({ data: { sellerId, actorId: request.auth!.userId, fromState: profile.verificationStatus, toState: 'ADDITIONAL_INFORMATION_REQUIRED', reason: parsed.data.rejectionReason } });
          }
        }
        await tx.notification.create({ data: { userId: sellerId, type: `SELLER_DOCUMENT_${nextStatus}`, title: nextStatus === 'APPROVED' ? 'Verification document approved' : 'Verification document rejected', message: nextStatus === 'APPROVED' ? 'A verification document was approved.' : parsed.data.rejectionReason!, link: '/seller/documents' } });
        return 'updated' as const;
      });
      if (result === 'missing') { fail(response, 404, 'DOCUMENT_NOT_FOUND', 'Seller document was not found.'); return; }
      if (result === 'conflict') { fail(response, 409, 'DOCUMENT_ALREADY_REVIEWED', 'This document has already been reviewed.'); return; }
      const updated = await prisma.sellerDocument.findUnique({ where: { id: documentId }, select: { id: true, sellerId: true, kind: true, status: true, rejectionReason: true, reviewedAt: true } });
      response.status(200).json({ data: updated ? { ...updated, status: updated.status.toLowerCase() } : null });
    } catch (caught) { next(caught); }
  });

  router.get('/host/requests', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const parsed = pageSchema.safeParse(request.query); if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.'); return; }
    try {
      const rows = await prisma.marketplaceRequest.findMany({ orderBy: { createdAt: 'desc' }, skip: (parsed.data.page - 1) * parsed.data.limit, take: parsed.data.limit, include: { category: { select: { name: true } }, client: { select: { id: true, email: true, clientProfile: { select: { name: true } } } }, _count: { select: { offers: true } } } });
      const items = rows.map(({ minBudgetMinor, maxBudgetMinor, category, client, _count, ...row }) => ({ ...row, category: category.name, minBudget: minBudgetMinor === null ? null : millimesToTnd(minBudgetMinor), maxBudget: maxBudgetMinor === null ? null : millimesToTnd(maxBudgetMinor), client: { ...client, name: client.clientProfile?.name ?? client.email }, _count }));
      response.status(200).json({ data: items });
    } catch (caught) { next(caught); }
  });

  router.get('/host/offers', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try {
      const rows = await prisma.offer.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { request: { select: { id: true, partName: true, clientId: true } }, seller: { select: { id: true, email: true, sellerProfile: { select: { name: true, shopName: true, verificationStatus: true } } } }, order: { select: { id: true, status: true } } } });
      response.status(200).json({ data: rows.map(({ unitPriceMinor, deliveryFeeMinor, ...row }) => ({ ...row, price: millimesToTnd(unitPriceMinor), deliveryFee: millimesToTnd(deliveryFeeMinor) })) });
    } catch (caught) { next(caught); }
  });

  router.get('/host/orders', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try {
      const rows = await prisma.order.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { request: { select: { id: true, partName: true, clientId: true } }, client: { select: { id: true, email: true, clientProfile: { select: { name: true } } } }, seller: { select: { id: true, email: true, sellerProfile: { select: { name: true, shopName: true } } } }, offer: { select: { partName: true, brand: true, referenceNumber: true, condition: true, quantity: true, unitPriceMinor: true, deliveryFeeMinor: true } }, events: { orderBy: { createdAt: 'asc' } } } });
      response.status(200).json({ data: rows.map(({ totalMinor, offer, ...row }) => {
        const { unitPriceMinor, deliveryFeeMinor, ...safeOffer } = offer;
        return {
          ...row,
          totalAmount: millimesToTnd(totalMinor),
          offer: { ...safeOffer, price: millimesToTnd(unitPriceMinor), deliveryFee: millimesToTnd(deliveryFeeMinor) },
        };
      }) });
    } catch (caught) { next(caught); }
  });

  router.get('/host/transactions', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const parsed = pageSchema.safeParse(request.query); const status = typeof request.query.status === 'string' ? request.query.status.toUpperCase() : '';
    if (!parsed.success || (status && !['OFFER_ACCEPTED', 'SELLER_CONFIRMED', 'PREPARING', 'READY', 'DISPATCHED', 'COMPLETED', 'CANCELLED'].includes(status))) { fail(response, 400, 'VALIDATION_ERROR', 'Transaction filters are invalid.'); return; }
    try {
      const where = { ...(status ? { status: status as never } : {}) };
      const [rows, total, totals] = await Promise.all([
        prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (parsed.data.page - 1) * parsed.data.limit, take: parsed.data.limit, include: { client: { select: { email: true, clientProfile: { select: { name: true } } } }, seller: { select: { email: true, sellerProfile: { select: { name: true, shopName: true } } } } } }),
        prisma.order.count({ where }),
        prisma.order.groupBy({ by: ['status'], _count: { _all: true }, _sum: { totalMinor: true } }),
      ]);
      const all = totals.filter((row) => row.status !== 'CANCELLED'); const completed = totals.find((row) => row.status === 'COMPLETED');
      const gross = all.reduce((sum, row) => sum + (row._sum.totalMinor ?? 0n), 0n);
      response.status(200).json({ data: { items: rows.map((row) => ({ id: row.id, orderId: row.id, clientId: row.clientId, clientName: row.client.clientProfile?.name ?? row.client.email, sellerId: row.sellerId, sellerName: row.seller.sellerProfile?.shopName ?? row.seller.email, amountTnd: millimesToTnd(row.totalMinor), status: row.status, createdAt: row.createdAt })), pagination: { page: parsed.data.page, limit: parsed.data.limit, total, totalPages: Math.ceil(total / parsed.data.limit) }, totals: { orderCount: all.reduce((sum, row) => sum + row._count._all, 0), grossOrderValueTnd: millimesToTnd(gross), completedOrderValueTnd: millimesToTnd(completed?._sum.totalMinor ?? 0n) } } });
    } catch (caught) { next(caught); }
  });

  router.get('/host/categories', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try { const rows = await prisma.category.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { requests: true, inventoryItems: true } } } }); response.status(200).json({ data: rows.map(({ _count, ...row }) => ({ ...row, partCount: _count.inventoryItems })) }); }
    catch (caught) { next(caught); }
  });

  router.post('/host/categories', hostOnly, async (request, response, next) => {
    const parsed = z.object({ name: z.string().trim().min(1).max(120), description: z.string().trim().max(1000).default(''), icon: z.string().trim().min(1).max(80).default('box') }).strict().safeParse(request.body);
    const prisma = database(response); if (!prisma) return;
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Category details are invalid.'); return; }
    try {
      const normalizedName = parsed.data.name.normalize('NFKC').toLowerCase();
      const category = await prisma.$transaction(async (tx) => {
        const created = await tx.category.create({ data: { ...parsed.data, normalizedName } });
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'CATEGORY_CREATED', entityType: 'Category', entityId: created.id } });
        return created;
      });
      response.status(201).json({ data: { ...category, partCount: 0 } });
    } catch (caught) {
      if (caught instanceof Prisma.PrismaClientKnownRequestError && caught.code === 'P2002') { fail(response, 409, 'CATEGORY_NAME_EXISTS', 'A category with this name already exists.'); return; }
      next(caught);
    }
  });

  router.patch('/host/categories/:categoryId', hostOnly, async (request, response, next) => {
    const edit = z.object({ name: z.string().trim().min(1).max(120).optional(), description: z.string().trim().max(1000).optional(), icon: z.string().trim().min(1).max(80).optional() }).strict().refine((value) => Object.keys(value).length > 0);
    const toggle = z.object({ isActive: z.boolean() }).strict();
    const parsedEdit = edit.safeParse(request.body); const parsedToggle = toggle.safeParse(request.body);
    const prisma = database(response); if (!prisma) return;
    if (!parsedEdit.success && !parsedToggle.success) { fail(response, 400, 'VALIDATION_ERROR', 'Category update is invalid.'); return; }
    try {
      const idValue = id(request, 'categoryId');
      const existing = await prisma.category.findUnique({ where: { id: idValue }, select: { id: true } });
      if (!existing) { fail(response, 404, 'CATEGORY_NOT_FOUND', 'Category was not found.'); return; }
      const data = parsedToggle.success ? parsedToggle.data : parsedEdit.success ? { ...parsedEdit.data, ...(parsedEdit.data.name ? { normalizedName: parsedEdit.data.name.normalize('NFKC').toLowerCase() } : {}) } : null;
      if (!data) { fail(response, 400, 'VALIDATION_ERROR', 'Category update is invalid.'); return; }
      const category = await prisma.$transaction(async (tx) => {
        const updated = await tx.category.update({ where: { id: idValue }, data });
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'CATEGORY_UPDATED', entityType: 'Category', entityId: idValue } });
        return updated;
      });
      response.status(200).json({ data: category });
    } catch (caught) {
      if (caught instanceof Prisma.PrismaClientKnownRequestError && caught.code === 'P2002') { fail(response, 409, 'CATEGORY_NAME_EXISTS', 'A category with this name already exists.'); return; }
      next(caught);
    }
  });

  router.delete('/host/categories/:categoryId', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const categoryId = id(request, 'categoryId');
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const changed = await tx.category.updateMany({ where: { id: categoryId, isActive: true }, data: { isActive: false } });
        if (!changed.count) return false;
        await tx.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'CATEGORY_DEACTIVATED', entityType: 'Category', entityId: categoryId } });
        return true;
      });
      if (!updated) { fail(response, 404, 'CATEGORY_NOT_FOUND', 'Category was not found.'); return; }
      response.status(204).end();
    } catch (caught) { next(caught); }
  });

  router.get('/host/activity', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try { const rows = await prisma.auditEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { actor: { select: { id: true, email: true, roles: { select: { role: true } } } } } }); response.status(200).json({ data: rows }); }
    catch (caught) { next(caught); }
  });

  router.get('/host/settings', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try { const rows = await prisma.platformSetting.findMany({ orderBy: { key: 'asc' } }); response.status(200).json({ data: rows.map(({ key, value }) => ({ key, value })) }); }
    catch (caught) { next(caught); }
  });

  router.patch('/host/settings/:key', hostOnly, async (request, response, next) => {
    const parsed = z.object({ value: z.unknown() }).strict().safeParse(request.body); const prisma = database(response); if (!prisma) return;
    const key = id(request, 'key'); const allowed = new Set(['platformName', 'supportEmail', 'currency', 'commissionRate', 'escrowHoldHours', 'restrictDirectContact', 'requireSellerVerification', 'emailAlerts']);
    if (!parsed.success || !allowed.has(key)) { fail(response, 400, 'VALIDATION_ERROR', 'Setting key or value is invalid.'); return; }
    if ((key === 'commissionRate' && (typeof parsed.data.value !== 'number' || parsed.data.value < 0 || parsed.data.value > 25)) || (key === 'escrowHoldHours' && (typeof parsed.data.value !== 'number' || parsed.data.value < 0 || parsed.data.value > 720)) || (['restrictDirectContact', 'requireSellerVerification', 'emailAlerts'].includes(key) && typeof parsed.data.value !== 'boolean') || (['platformName', 'currency', 'supportEmail'].includes(key) && typeof parsed.data.value !== 'string')) { fail(response, 400, 'VALIDATION_ERROR', 'Setting value has an invalid type or range.'); return; }
    try { const row = await prisma.platformSetting.upsert({ where: { key }, create: { key, value: parsed.data.value as Prisma.InputJsonValue, editorId: request.auth!.userId }, update: { value: parsed.data.value as Prisma.InputJsonValue, editorId: request.auth!.userId } }); await prisma.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'PLATFORM_SETTING_UPDATED', entityType: 'PlatformSetting', entityId: key } }); response.status(200).json({ data: { key: row.key, value: row.value } }); }
    catch (caught) { next(caught); }
  });

  return router;
}
