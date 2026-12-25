import { Prisma, PrismaClient, UserRole } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { canonicalSellerVerificationState } from '../domain/seller-verification.js';
import { millimesToTnd } from '../domain/money.js';

function fail(response: import('express').Response, status: number, code: string, message: string) { response.status(status).json({ error: { code, message } }); }
function id(request: import('express').Request, key: string) { const value = request.params[key]; return Array.isArray(value) ? value[0] ?? '' : value ?? ''; }
const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(1_000_000).default(1), limit: z.coerce.number().int().min(1).max(100).default(50) });

export function createHostCompatRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient } = {}) {
  const router = Router();
  const hostOnly = requireRole(config, 'HOST', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);
  const database = (response: import('express').Response) => { const prisma = db(); if (!prisma) fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Host services are temporarily unavailable.'); return prisma; };

  router.get('/host/dashboard', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try {
      const [users, clients, sellers, requests, orders, orderTotals, categoryCounts, recentOrders, recentActivity] = await Promise.all([
        prisma.user.count(), prisma.user.count({ where: { roles: { some: { role: 'CLIENT' } } } }), prisma.user.count({ where: { roles: { some: { role: 'SELLER' } } } }),
        prisma.marketplaceRequest.count(), prisma.order.count(),
        prisma.order.aggregate({ _sum: { totalMinor: true } }),
        prisma.category.findMany({ where: { isActive: true }, select: { name: true, _count: { select: { requests: true } } }, orderBy: { name: 'asc' }, take: 10 }),
        prisma.order.findMany({ orderBy: { createdAt: 'desc' }, take: 8, include: { client: { select: { email: true, clientProfile: { select: { name: true } } } }, seller: { select: { email: true, sellerProfile: { select: { shopName: true } } } }, offer: { select: { partName: true } } } }),
        prisma.auditEvent.findMany({ where: { actor: { is: { roles: { some: { role: 'SELLER' } } } } }, orderBy: { createdAt: 'desc' }, take: 8, include: { actor: { select: { email: true } } } }),
      ]);
      const monthlyRows = await prisma.$queryRaw<Array<{ month: Date; orderCount: bigint; valueMinor: bigint }>>`SELECT date_trunc('month', "createdAt") AS month, COUNT(*)::bigint AS "orderCount", COALESCE(SUM("totalMinor"), 0)::bigint AS "valueMinor" FROM "Order" WHERE "createdAt" >= now() - interval '12 months' GROUP BY 1 ORDER BY 1`;
      response.status(200).json({ data: {
        users, clients, sellers, requests, orders,
        orderValueTnd: millimesToTnd(orderTotals._sum.totalMinor ?? 0n),
        monthlyOrderValue: monthlyRows.map((row) => ({ month: row.month.toISOString().slice(0, 7), orderCount: Number(row.orderCount), orderValueTnd: millimesToTnd(row.valueMinor) })),
        categories: categoryCounts.map((row) => ({ name: row.name, value: row._count.requests })),
        recentOrders: recentOrders.map((row) => ({ id: row.id, totalAmount: millimesToTnd(row.totalMinor), createdAt: row.createdAt, clientName: row.client.clientProfile?.name ?? row.client.email, sellerName: row.seller.sellerProfile?.shopName ?? row.seller.email, partName: row.offer.partName })),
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
      const [count, orderValue, ordersByMonth, categoryRows, popularParts] = await Promise.all([
        prisma.order.count({ where }),
        prisma.order.aggregate({ where, _sum: { totalMinor: true } }),
        prisma.$queryRaw<Array<{ month: Date; orderCount: bigint; valueMinor: bigint }>>`SELECT date_trunc('month', "createdAt") AS month, COUNT(*)::bigint AS "orderCount", COALESCE(SUM("totalMinor"), 0)::bigint AS "valueMinor" FROM "Order" WHERE (${from ?? null}::timestamptz IS NULL OR "createdAt" >= ${from ?? null}) AND (${to ?? null}::timestamptz IS NULL OR "createdAt" <= ${to ?? null}) GROUP BY 1 ORDER BY 1`,
        prisma.marketplaceRequest.groupBy({ by: ['categoryId'], where: from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}, _count: { _all: true }, orderBy: { _count: { categoryId: 'desc' } }, take: 10 }),
        prisma.marketplaceRequest.groupBy({ by: ['partName'], where: from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}, _count: { _all: true }, orderBy: { _count: { partName: 'desc' } }, take: 10 }),
      ]);
      const categories = await prisma.category.findMany({ where: { id: { in: categoryRows.map((row) => row.categoryId) } }, select: { id: true, name: true } });
      const nameById = new Map(categories.map(({ id: categoryId, name }) => [categoryId, name]));
      response.status(200).json({ data: {
        orders: { count, orderValueTnd: millimesToTnd(orderValue._sum.totalMinor ?? 0n) },
        monthlyOrders: ordersByMonth.map((row) => ({ month: row.month.toISOString().slice(0, 7), orderCount: Number(row.orderCount), orderValueTnd: millimesToTnd(row.valueMinor) })),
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

  router.get('/host/users/:userId/activity', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const userId = id(request, 'userId');
    const role = typeof request.query.role === 'string' ? request.query.role.toUpperCase() : '';
    if (role !== 'CLIENT' && role !== 'SELLER') { fail(response, 400, 'VALIDATION_ERROR', 'Choose a client or seller activity view.'); return; }
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, roles: { select: { role: true } }, clientProfile: { select: { name: true } }, sellerProfile: { select: { name: true, shopName: true } } },
      });
      if (!user || !user.roles.some((item) => item.role === role)) { fail(response, 404, 'USER_NOT_FOUND', 'Client or seller was not found.'); return; }

      const requestDetails = {
        id: true, partName: true, oemReference: true, vehicleMake: true, vehicleModel: true, vehicleEngine: true, vehicleYear: true,
        condition: true, quantity: true, minBudgetMinor: true, maxBudgetMinor: true, deliveryMethod: true, location: true,
        description: true, status: true, createdAt: true, updatedAt: true, cancellationReason: true,
        category: { select: { name: true } }, _count: { select: { offers: true } },
      } as const;

      const requestsPromise = role === 'CLIENT'
        ? prisma.marketplaceRequest.findMany({ where: { clientId: userId }, orderBy: { createdAt: 'desc' }, select: requestDetails }).then((items) => items.map((item) => ({
          id: item.id, partName: item.partName, category: item.category.name, referenceNumber: item.oemReference, vehicleMake: item.vehicleMake,
          vehicleModel: item.vehicleModel, vehicleEngine: item.vehicleEngine, vehicleYear: item.vehicleYear, condition: item.condition.toLowerCase(),
          quantity: item.quantity, minBudget: item.minBudgetMinor === null ? null : millimesToTnd(item.minBudgetMinor),
          maxBudget: item.maxBudgetMinor === null ? null : millimesToTnd(item.maxBudgetMinor), deliveryMethod: item.deliveryMethod,
          location: item.location, description: item.description, status: item.status.toLowerCase(), createdAt: item.createdAt,
          updatedAt: item.updatedAt, cancellationReason: item.cancellationReason, offersCount: item._count.offers,
        })))
        : prisma.offer.findMany({ where: { sellerId: userId }, orderBy: { createdAt: 'desc' }, select: {
          id: true, partName: true, brand: true, referenceNumber: true, condition: true, unitPriceMinor: true, quantity: true,
          deliveryFeeMinor: true, warranty: true, estimatedDelivery: true, description: true, status: true, createdAt: true, expiresAt: true,
          request: { select: requestDetails },
        } }).then((items) => items.map((offer) => ({
          id: offer.request.id, partName: offer.request.partName, category: offer.request.category.name, referenceNumber: offer.request.oemReference,
          vehicleMake: offer.request.vehicleMake, vehicleModel: offer.request.vehicleModel, vehicleEngine: offer.request.vehicleEngine,
          vehicleYear: offer.request.vehicleYear, condition: offer.request.condition.toLowerCase(), quantity: offer.request.quantity,
          minBudget: offer.request.minBudgetMinor === null ? null : millimesToTnd(offer.request.minBudgetMinor),
          maxBudget: offer.request.maxBudgetMinor === null ? null : millimesToTnd(offer.request.maxBudgetMinor), deliveryMethod: offer.request.deliveryMethod,
          location: offer.request.location, description: offer.request.description, status: offer.request.status.toLowerCase(),
          createdAt: offer.request.createdAt, updatedAt: offer.request.updatedAt, cancellationReason: offer.request.cancellationReason,
          offersCount: offer.request._count.offers,
          sellerOffer: { id: offer.id, partName: offer.partName, brand: offer.brand, referenceNumber: offer.referenceNumber, condition: offer.condition.toLowerCase(),
            price: millimesToTnd(offer.unitPriceMinor), quantity: offer.quantity, deliveryCost: millimesToTnd(offer.deliveryFeeMinor), warranty: offer.warranty,
            estimatedDelivery: offer.estimatedDelivery, description: offer.description, status: offer.status.toLowerCase(), createdAt: offer.createdAt, expiresAt: offer.expiresAt },
        })));

      const [requests, rawOrders] = await Promise.all([
        requestsPromise,
        prisma.order.findMany({ where: role === 'CLIENT' ? { clientId: userId } : { sellerId: userId }, orderBy: { createdAt: 'desc' }, select: {
          id: true, clientId: true, sellerId: true, requestId: true, status: true, totalMinor: true, createdAt: true, updatedAt: true,
          request: { select: { id: true, partName: true, location: true, deliveryMethod: true, status: true } },
          client: { select: { email: true, clientProfile: { select: { name: true } } } },
          seller: { select: { email: true, sellerProfile: { select: { name: true, shopName: true } } } },
          offer: { select: { partName: true, brand: true, referenceNumber: true, condition: true, quantity: true, unitPriceMinor: true, deliveryFeeMinor: true } },
        } }),
      ]);

      const orders = rawOrders.map((order) => ({
        id: order.id, requestId: order.requestId, status: order.status.toLowerCase(), createdAt: order.createdAt, updatedAt: order.updatedAt,
        totalAmount: millimesToTnd(order.totalMinor), requestStatus: order.request.status.toLowerCase(), partName: order.offer.partName,
        partBrand: order.offer.brand, referenceNumber: order.offer.referenceNumber, condition: order.offer.condition.toLowerCase(),
        quantity: order.offer.quantity, price: millimesToTnd(order.offer.unitPriceMinor), deliveryCost: millimesToTnd(order.offer.deliveryFeeMinor),
        location: order.request.location, deliveryMethod: order.request.deliveryMethod,
        clientName: order.client.clientProfile?.name ?? order.client.email,
        sellerName: order.seller.sellerProfile?.name ?? order.seller.email,
        sellerShop: order.seller.sellerProfile?.shopName ?? order.seller.email,
      }));

      response.status(200).json({ data: { user: { name: role === 'CLIENT' ? user.clientProfile?.name ?? user.email : user.sellerProfile?.shopName ?? user.email }, requests, orders } });
    } catch (caught) { next(caught); }
  });

  router.patch('/host/users/:userId/status', hostOnly, async (request, response, next) => {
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
    try {
      const rows = await prisma.sellerProfile.findMany({ where: search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { shopName: { contains: search, mode: 'insensitive' } }, { user: { email: { contains: search, mode: 'insensitive' } } }] } : {}, orderBy: { createdAt: 'desc' }, take: 100, include: { user: { select: { id: true, email: true, phone: true, isActive: true, createdAt: true, _count: { select: { orders: true } } } } } });
      const items = await Promise.all(rows.map(async ({ user, ...profile }) => {
        const aggregate = await prisma.order.aggregate({ where: { sellerId: user.id }, _sum: { totalMinor: true } });
        return { ...user, profile: { ...profile, verificationStatus: canonicalSellerVerificationState(profile.verificationStatus).toLowerCase() }, _count: { orders: user._count.orders }, orderValueTnd: millimesToTnd(aggregate._sum.totalMinor ?? 0n) };
      }));
      response.status(200).json({ data: items });
    } catch (caught) { next(caught); }
  });

  router.get('/host/sellers/inactivity', hostOnly, async (request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    const parsed = pageSchema.safeParse(request.query);
    const beforeValue = typeof request.query.before === 'string' ? request.query.before : '';
    const before = beforeValue ? new Date(beforeValue) : null;
    if (!parsed.success || !before || !Number.isFinite(before.getTime()) || before > new Date()) {
      fail(response, 400, 'VALIDATION_ERROR', 'Choose a valid date that is not in the future.'); return;
    }
    const where = {
      user: {
        isActive: true,
        identityStatus: 'ACTIVE' as const,
        roles: { some: { role: 'SELLER' as const } },
        auditEvents: { none: { action: 'LOGIN_SUCCEEDED', createdAt: { gte: before } } },
      },
    };
    try {
      const [rows, total] = await Promise.all([
        prisma.sellerProfile.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (parsed.data.page - 1) * parsed.data.limit,
          take: parsed.data.limit,
          select: {
            userId: true, name: true, shopName: true,
            user: { select: { email: true, auditEvents: { where: { action: 'LOGIN_SUCCEEDED' }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } } },
          },
        }),
        prisma.sellerProfile.count({ where }),
      ]);
      response.status(200).json({ data: {
        items: rows.map((seller) => ({ id: seller.userId, name: seller.name, shopName: seller.shopName, email: seller.user.email, lastLoginAt: seller.user.auditEvents[0]?.createdAt ?? null })),
        pagination: { page: parsed.data.page, limit: parsed.data.limit, total, totalPages: Math.ceil(total / parsed.data.limit) },
      } });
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
      const rows = await prisma.offer.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { request: { select: { id: true, partName: true, clientId: true } }, seller: { select: { id: true, email: true, sellerProfile: { select: { name: true, shopName: true, verificationStatus: true } } } } } });
      response.status(200).json({ data: rows.map(({ unitPriceMinor, deliveryFeeMinor, ...row }) => ({ ...row, price: millimesToTnd(unitPriceMinor), deliveryFee: millimesToTnd(deliveryFeeMinor) })) });
    } catch (caught) { next(caught); }
  });

  router.get('/host/orders', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try {
      const rows = await prisma.order.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { request: { select: { id: true, partName: true, clientId: true } }, client: { select: { id: true, email: true, clientProfile: { select: { name: true } } } }, seller: { select: { id: true, email: true, sellerProfile: { select: { name: true, shopName: true } } } }, offer: { select: { partName: true, brand: true, referenceNumber: true, condition: true, quantity: true, unitPriceMinor: true, deliveryFeeMinor: true } } } });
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
    const parsed = pageSchema.safeParse(request.query);
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.'); return; }
    try {
      const [rows, total, totals] = await Promise.all([
        prisma.order.findMany({ orderBy: { createdAt: 'desc' }, skip: (parsed.data.page - 1) * parsed.data.limit, take: parsed.data.limit, include: { client: { select: { email: true, clientProfile: { select: { name: true } } } }, seller: { select: { email: true, sellerProfile: { select: { name: true, shopName: true } } } } } }),
        prisma.order.count(),
        prisma.order.aggregate({ _sum: { totalMinor: true } }),
      ]);
      response.status(200).json({ data: { items: rows.map((row) => ({ id: row.id, orderId: row.id, clientId: row.clientId, clientName: row.client.clientProfile?.name ?? row.client.email, sellerId: row.sellerId, sellerName: row.seller.sellerProfile?.shopName ?? row.seller.email, amountTnd: millimesToTnd(row.totalMinor), createdAt: row.createdAt })), pagination: { page: parsed.data.page, limit: parsed.data.limit, total, totalPages: Math.ceil(total / parsed.data.limit) }, totals: { orderCount: total, grossOrderValueTnd: millimesToTnd(totals._sum.totalMinor ?? 0n) } } });
    } catch (caught) { next(caught); }
  });

  router.get('/host/categories', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try { const rows = await prisma.category.findMany({ orderBy: { name: 'asc' } }); response.status(200).json({ data: rows }); }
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
      response.status(201).json({ data: category });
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
    try { const rows = await prisma.auditEvent.findMany({ where: { actor: { is: { roles: { some: { role: 'SELLER' } } } } }, orderBy: { createdAt: 'desc' }, take: 100, include: { actor: { select: { id: true, email: true, roles: { select: { role: true } } } } } }); response.status(200).json({ data: rows }); }
    catch (caught) { next(caught); }
  });

  router.get('/host/settings', hostOnly, async (_request, response, next) => {
    const prisma = database(response); if (!prisma) return;
    try { const rows = await prisma.platformSetting.findMany({ orderBy: { key: 'asc' } }); response.status(200).json({ data: rows.map(({ key, value }) => ({ key, value })) }); }
    catch (caught) { next(caught); }
  });

  router.patch('/host/settings/:key', hostOnly, async (request, response, next) => {
    const parsed = z.object({ value: z.unknown() }).strict().safeParse(request.body); const prisma = database(response); if (!prisma) return;
    const key = id(request, 'key'); const allowed = new Set(['platformName', 'supportEmail', 'currency', 'commissionRate', 'escrowHoldHours', 'restrictDirectContact', 'emailAlerts']);
    if (!parsed.success || !allowed.has(key)) { fail(response, 400, 'VALIDATION_ERROR', 'Setting key or value is invalid.'); return; }
    if ((key === 'commissionRate' && (typeof parsed.data.value !== 'number' || parsed.data.value < 0 || parsed.data.value > 25)) || (key === 'escrowHoldHours' && (typeof parsed.data.value !== 'number' || parsed.data.value < 0 || parsed.data.value > 720)) || (['restrictDirectContact', 'emailAlerts'].includes(key) && typeof parsed.data.value !== 'boolean') || (['platformName', 'currency', 'supportEmail'].includes(key) && typeof parsed.data.value !== 'string')) { fail(response, 400, 'VALIDATION_ERROR', 'Setting value has an invalid type or range.'); return; }
    try { const row = await prisma.platformSetting.upsert({ where: { key }, create: { key, value: parsed.data.value as Prisma.InputJsonValue, editorId: request.auth!.userId }, update: { value: parsed.data.value as Prisma.InputJsonValue, editorId: request.auth!.userId } }); await prisma.auditEvent.create({ data: { actorId: request.auth!.userId, action: 'PLATFORM_SETTING_UPDATED', entityType: 'PlatformSetting', entityId: key } }); response.status(200).json({ data: { key: row.key, value: row.value } }); }
    catch (caught) { next(caught); }
  });

  return router;
}
