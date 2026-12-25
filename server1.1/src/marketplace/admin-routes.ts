import { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { createInAppNotification } from '../notifications/user-notification.js';

function fail(response: import('express').Response, status: number, code: string, message: string) { response.status(status).json({ error: { code, message } }); }
function id(request: import('express').Request, key: string) { const value = request.params[key]; return Array.isArray(value) ? value[0] ?? '' : value ?? ''; }

export function createAdminRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient } = {}) {
  const router = Router();
  const hostOnly = requireRole(config, 'HOST', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);
  const database = (response: import('express').Response) => {
    const prisma = db();
    if (!prisma) fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Admin services are temporarily unavailable.');
    return prisma;
  };

  router.get('/admin/dashboard', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try {
      const [users, openRequests, pendingOffers, orders, unreadNotifications] = await Promise.all([
        prisma.user.count(),
        prisma.marketplaceRequest.count({ where: { status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] } } }),
        prisma.offer.count({ where: { status: 'PENDING' } }),
        prisma.order.count(),
        prisma.notification.count({ where: { readAt: null } }),
      ]);
      response.status(200).json({ data: { users, openRequests, pendingOffers, orders, unreadNotifications } });
    } catch (caught) { next(caught); }
  });

  router.patch('/admin/sellers/:sellerId/status', hostOnly, async (request, response, next) => {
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
        await createInAppNotification(tx, config, { userId: sellerId, type: parsed.data.isActive ? 'SELLER_REACTIVATED' : 'SELLER_SUSPENDED', title: parsed.data.isActive ? 'Compte vendeur réactivé' : 'Compte vendeur suspendu', message: parsed.data.reason ?? 'Un administrateur a modifié le statut de votre compte.', link: '/seller/profile' });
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
        prisma.offer.findMany({ orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { request: { select: { id: true, partName: true, clientId: true } }, seller: { select: { id: true, sellerProfile: { select: { shopName: true } } } } } }),
        prisma.offer.count(),
      ]);
      response.status(200).json({ data: { items: items.map(({ unitPriceMinor, deliveryFeeMinor, ...item }) => ({ ...item, price: `${unitPriceMinor / 1000n}.${String(unitPriceMinor % 1000n).padStart(3, '0')}`, deliveryFee: `${deliveryFeeMinor / 1000n}.${String(deliveryFeeMinor % 1000n).padStart(3, '0')}` })), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (caught) { next(caught); }
  });
  return router;
}
