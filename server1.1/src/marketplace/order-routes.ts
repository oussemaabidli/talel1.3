import { Prisma, PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { millimesToTnd } from '../domain/money.js';
import { withoutNestedRequestVin } from './request-privacy.js';

const sellerOrderQuery = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  sort: z.enum(['newest', 'amount']).default('newest'),
}).strict();

function respondError(response: import('express').Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

function safeOrder<T extends {
  totalMinor: bigint;
  status?: unknown;
  deliveryInfo?: unknown;
  updatedAt?: unknown;
  offer?: { unitPriceMinor: bigint; deliveryFeeMinor: bigint } | null;
}>(order: T) {
  const sanitized = withoutNestedRequestVin(order);
  const { totalMinor, offer, status, deliveryInfo, updatedAt, ...rest } = sanitized;
  void status;
  void deliveryInfo;
  void updatedAt;
  return {
    ...rest,
    total: millimesToTnd(totalMinor),
    ...(offer ? { offer: { ...offer, price: millimesToTnd(offer.unitPriceMinor), deliveryFee: millimesToTnd(offer.deliveryFeeMinor), unitPriceMinor: undefined, deliveryFeeMinor: undefined } } : {}),
  };
}

export function createOrderRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient } = {}) {
  const router = Router();
  const clientOnly = requireRole(config, 'CLIENT', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const sellerOnly = requireRole(config, 'SELLER', { verifiedSeller: true, ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);

  router.get('/client/orders', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Orders are temporarily unavailable.'); return; }
    try {
      const page = request.query.page === undefined ? 1 : Number(request.query.page);
      const limit = request.query.limit === undefined ? 20 : Number(request.query.limit);
      if (!Number.isInteger(page) || page < 1 || page > 1_000_000 || !Number.isInteger(limit) || limit < 1 || limit > 100) { respondError(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.'); return; }
      const where = { clientId: request.auth!.userId };
      const [items, total] = await Promise.all([
        prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { request: { select: { id: true, partName: true, location: true, deliveryMethod: true, deliveryPhone: true, governorate: { select: { name: true } } } }, offer: true, seller: { select: { id: true, sellerProfile: { select: { name: true, shopName: true } } } } } }),
        prisma.order.count({ where }),
      ]);
      response.status(200).json({ data: { items: items.map(safeOrder), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (caught) { next(caught); }
  });

  router.get('/client/orders/:orderId', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Orders are temporarily unavailable.'); return; }
    const id = Array.isArray(request.params.orderId) ? request.params.orderId[0] ?? '' : request.params.orderId ?? '';
    try {
      const order = await prisma.order.findFirst({ where: { id, clientId: request.auth!.userId }, include: { request: { select: { id: true, partName: true, quantity: true, location: true, deliveryMethod: true, deliveryPhone: true, governorate: { select: { name: true } } } }, offer: true, seller: { select: { id: true, sellerProfile: { select: { name: true, shopName: true } } } } } });
      if (!order) { respondError(response, 404, 'ORDER_NOT_FOUND', 'Order was not found.'); return; }
      response.status(200).json({ data: safeOrder(order) });
    } catch (caught) { next(caught); }
  });

  router.get('/seller/orders', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Orders are temporarily unavailable.'); return; }
    try {
      const parsed = sellerOrderQuery.safeParse(request.query);
      if (!parsed.success) { respondError(response, 400, 'VALIDATION_ERROR', 'Order filters or pagination values are invalid.'); return; }
      const { page, limit, search, sort } = parsed.data;
      const where: Prisma.OrderWhereInput = {
        sellerId: request.auth!.userId,
        ...(search ? { OR: [
          { id: { contains: search, mode: 'insensitive' } },
          { request: { is: { partName: { contains: search, mode: 'insensitive' } } } },
          { offer: { is: { OR: [
            { partName: { contains: search, mode: 'insensitive' } },
            { brand: { contains: search, mode: 'insensitive' } },
          ] } } },
        ] } : {}),
      };
      const [items, total] = await Promise.all([
        prisma.order.findMany({ where, orderBy: sort === 'amount' ? [{ totalMinor: 'desc' }, { id: 'desc' }] : [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit, include: { request: { select: { id: true, partName: true, location: true, deliveryMethod: true, deliveryPhone: true, governorate: { select: { name: true } } } }, offer: true, client: { select: { id: true, clientProfile: { select: { name: true } } } } } }),
        prisma.order.count({ where }),
      ]);
      response.status(200).json({ data: { items: items.map(safeOrder), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (caught) { next(caught); }
  });

  router.get('/seller/orders/:orderId', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Orders are temporarily unavailable.'); return; }
    const id = Array.isArray(request.params.orderId) ? request.params.orderId[0] ?? '' : request.params.orderId ?? '';
    try {
      const order = await prisma.order.findFirst({ where: { id, sellerId: request.auth!.userId }, include: { request: { select: { id: true, partName: true, quantity: true, location: true, deliveryMethod: true, deliveryPhone: true, governorate: { select: { name: true } } } }, offer: true, client: { select: { id: true, clientProfile: { select: { name: true } } } } } });
      if (!order) { respondError(response, 404, 'ORDER_NOT_FOUND', 'Order was not found.'); return; }
      response.status(200).json({ data: safeOrder(order) });
    } catch (caught) { next(caught); }
  });

  return router;
}
