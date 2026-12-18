import { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { millimesToTnd } from '../domain/money.js';
import type { Logger } from '../observability/logger.js';

function fail(response: import('express').Response, status: number, code: string, message: string) { response.status(status).json({ error: { code, message } }); }

export function createSellerBusinessRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient; logger?: Pick<Logger, 'error'> } = {}) {
  const router = Router();
  const sellerOnly = requireRole(config, 'SELLER', { verifiedSeller: true, ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);

  router.get('/seller/dashboard', sellerOnly, async (request, response, next) => {
    const prisma = db(); if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Dashboard data is temporarily unavailable.'); return; }
    const sellerId = request.auth!.userId;
    try {
      const [profileResult, activeRequestsResult, pendingOffersResult, orderCountResult, orderValueResult, recentRequestsResult, recentOrdersResult] = await Promise.allSettled([
        Promise.resolve().then(() => prisma.sellerProfile.findUnique({ where: { userId: sellerId }, select: { shopName: true } })),
        Promise.resolve().then(() => prisma.marketplaceRequest.count({ where: { status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] } } })),
        Promise.resolve().then(() => prisma.offer.count({ where: { sellerId, status: 'PENDING' } })),
        Promise.resolve().then(() => prisma.order.count({ where: { sellerId } })),
        Promise.resolve().then(() => prisma.order.aggregate({ where: { sellerId }, _sum: { totalMinor: true } })),
        Promise.resolve().then(() => prisma.marketplaceRequest.findMany({ where: { status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] }, offers: { none: { sellerId, status: 'PENDING' } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 5, select: { id: true, partName: true, category: { select: { name: true } }, minBudgetMinor: true, maxBudgetMinor: true, vehicleMake: true, vehicleModel: true, vehicleYear: true, createdAt: true } })),
        Promise.resolve().then(() => prisma.order.findMany({ where: { sellerId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 5, include: { offer: { select: { partName: true } } } })),
      ]);
      const sections = [
        ['profile', profileResult], ['activeRequests', activeRequestsResult], ['pendingOffers', pendingOffersResult],
        ['orderCount', orderCountResult], ['orderValue', orderValueResult],
        ['recentRequests', recentRequestsResult], ['recentOrders', recentOrdersResult],
      ] as const;
      const sectionErrors: Record<string, { code: string; message: string }> = {};
      for (const [operation, result] of sections) {
        if (result.status === 'rejected') {
          sectionErrors[operation] = { code: 'DASHBOARD_SECTION_UNAVAILABLE', message: 'This dashboard section could not be loaded.' };
          dependencies.logger?.error('Seller dashboard operation failed', {
            operation,
            errorName: result.reason instanceof Error ? result.reason.name : 'UnknownError',
            correlationId: request.get('X-Correlation-Id') || undefined,
          });
        }
      }
      if (Object.keys(sectionErrors).length === sections.length) {
        fail(response, 503, 'DASHBOARD_UNAVAILABLE', 'Dashboard data is temporarily unavailable.');
        return;
      }
      response.status(200).json({ data: {
        activeRequests: activeRequestsResult.status === 'fulfilled' ? activeRequestsResult.value : null,
        pendingOffers: pendingOffersResult.status === 'fulfilled' ? pendingOffersResult.value : null,
        orderCount: orderCountResult.status === 'fulfilled' ? orderCountResult.value : null,
        orderValueTnd: orderValueResult.status === 'fulfilled' ? millimesToTnd(orderValueResult.value._sum.totalMinor ?? 0n) : null,
        averageResponseTimeHours: null,
        profile: profileResult.status === 'fulfilled' ? profileResult.value : null,
        recentRequests: recentRequestsResult.status === 'fulfilled' ? recentRequestsResult.value.map((row) => ({ id: row.id, partName: row.partName, category: row.category.name, minBudget: row.minBudgetMinor === null ? null : millimesToTnd(row.minBudgetMinor), maxBudget: row.maxBudgetMinor === null ? null : millimesToTnd(row.maxBudgetMinor), vehicleMake: row.vehicleMake, vehicleModel: row.vehicleModel, vehicleYear: row.vehicleYear, createdAt: row.createdAt })) : null,
        recentOrders: recentOrdersResult.status === 'fulfilled' ? recentOrdersResult.value.map((order) => ({ id: order.id, totalAmount: millimesToTnd(order.totalMinor), createdAt: order.createdAt, offer: order.offer })) : null,
        sectionErrors,
      } });
    } catch (caught) { next(caught); }
  });

  router.get('/seller/sales', sellerOnly, async (request, response, next) => {
    const prisma = db(); if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Sales data is temporarily unavailable.'); return; }
    const from = request.query.from === undefined ? undefined : new Date(String(request.query.from));
    const to = request.query.to === undefined ? undefined : new Date(String(request.query.to));
    if ((from && !Number.isFinite(from.getTime())) || (to && !Number.isFinite(to.getTime())) || (from && to && from > to)) { fail(response, 400, 'VALIDATION_ERROR', 'Sales date range is invalid.'); return; }
    try {
      const where = { sellerId: request.auth!.userId, ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) };
      const [aggregate, rows] = await Promise.all([
        prisma.order.aggregate({ where, _count: { _all: true }, _sum: { totalMinor: true } }),
        prisma.order.findMany({ where, include: { offer: { select: { partName: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 500 }),
      ]);
      const orderCount = aggregate._count._all;
      const sum = aggregate._sum.totalMinor ?? 0n;
      response.status(200).json({ data: { orderCount, orderValueTnd: millimesToTnd(sum), averageOrderValueTnd: millimesToTnd(orderCount ? sum / BigInt(orderCount) : 0n), history: rows.map((row) => ({ id: row.id, totalAmount: millimesToTnd(row.totalMinor), createdAt: row.createdAt, offer: row.offer })) } });
    } catch (caught) { next(caught); }
  });
  return router;
}
