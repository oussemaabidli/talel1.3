import { Prisma, PrismaClient, OrderStatus } from '@prisma/client';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireAnyRole, requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { millimesToTnd } from '../domain/money.js';
import { isSellerCommerciallyApproved } from '../domain/seller-verification.js';

const transitions: Partial<Record<OrderStatus, OrderStatus[]>> = {
  OFFER_ACCEPTED: ['SELLER_CONFIRMED', 'CANCELLED'],
  SELLER_CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['DISPATCHED', 'CANCELLED'],
  DISPATCHED: ['COMPLETED'],
};
class OrderStateRace extends Error {}

function respondError(response: import('express').Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

function safeOrder<T extends { totalMinor: bigint; offer?: { unitPriceMinor: bigint; deliveryFeeMinor: bigint } | null }>(order: T) {
  const { totalMinor, offer, ...rest } = order;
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
  const participant = requireAnyRole(config, ['CLIENT', 'SELLER'], { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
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
        prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { request: { select: { id: true, partName: true } }, offer: true, seller: { select: { id: true, sellerProfile: { select: { name: true, shopName: true } } } } } }),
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
      const order = await prisma.order.findFirst({ where: { id, clientId: request.auth!.userId }, include: { request: { select: { id: true, partName: true, quantity: true } }, offer: true, seller: { select: { id: true, sellerProfile: { select: { name: true, shopName: true } } } }, events: { orderBy: { createdAt: 'asc' } }, conversations: { select: { id: true } } } });
      if (!order) { respondError(response, 404, 'ORDER_NOT_FOUND', 'Order was not found.'); return; }
      response.status(200).json({ data: safeOrder(order) });
    } catch (caught) { next(caught); }
  });

  router.get('/seller/orders', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Orders are temporarily unavailable.'); return; }
    try {
      const page = request.query.page === undefined ? 1 : Number(request.query.page);
      const limit = request.query.limit === undefined ? 20 : Number(request.query.limit);
      if (!Number.isInteger(page) || page < 1 || page > 1_000_000 || !Number.isInteger(limit) || limit < 1 || limit > 100) { respondError(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.'); return; }
      const where = { sellerId: request.auth!.userId };
      const [items, total] = await Promise.all([
        prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { request: { select: { id: true, partName: true } }, offer: true, client: { select: { id: true, clientProfile: { select: { name: true } } } } } }),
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
      const order = await prisma.order.findFirst({ where: { id, sellerId: request.auth!.userId }, include: { request: { select: { id: true, partName: true, quantity: true } }, offer: true, client: { select: { id: true, clientProfile: { select: { name: true } } } }, events: { orderBy: { createdAt: 'asc' } }, conversations: { select: { id: true } } } });
      if (!order) { respondError(response, 404, 'ORDER_NOT_FOUND', 'Order was not found.'); return; }
      response.status(200).json({ data: safeOrder(order) });
    } catch (caught) { next(caught); }
  });

  const updateOrderStatus: RequestHandler = async (request, response, next) => {
    const parsed = z.object({ status: z.nativeEnum(OrderStatus), deliveryInfo: z.string().trim().max(1000).optional() }).strict().safeParse(request.body);
    if (!parsed.success) { respondError(response, 400, 'VALIDATION_ERROR', 'Order transition is invalid.'); return; }
    const prisma = db();
    if (!prisma) { respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Orders are temporarily unavailable.'); return; }
    const identity = request.auth;
    if (!identity || (!identity.roles.includes('CLIENT') && !identity.roles.includes('SELLER'))) { respondError(response, 403, 'FORBIDDEN', 'An order participant role is required.'); return; }
    const id = Array.isArray(request.params.orderId) ? request.params.orderId[0] ?? '' : request.params.orderId ?? '';
    try {
      const result = await prisma.$transaction(async (tx) => {
        const row = await tx.order.findUnique({ where: { id }, include: { request: { select: { id: true, status: true } } } });
        if (!row || (row.clientId !== identity.userId && row.sellerId !== identity.userId)) return { kind: 'missing' as const };
        const next = parsed.data.status;
        const sellerStep = next === 'SELLER_CONFIRMED' || next === 'PREPARING' || next === 'READY' || next === 'DISPATCHED';
        const clientStep = next === 'COMPLETED';
        const cancelStep = next === 'CANCELLED';
        const permittedRole = sellerStep ? row.sellerId === identity.userId && identity.roles.includes('SELLER') && isSellerCommerciallyApproved(identity.sellerVerificationStatus ?? '')
          : clientStep ? row.clientId === identity.userId && identity.roles.includes('CLIENT')
            : cancelStep && (row.clientId === identity.userId && identity.roles.includes('CLIENT') || row.sellerId === identity.userId && identity.roles.includes('SELLER') && isSellerCommerciallyApproved(identity.sellerVerificationStatus ?? ''));
        if (!permittedRole) return { kind: 'forbidden' as const };
        if (!(transitions[row.status] ?? []).includes(next)) return { kind: 'conflict' as const };
        const changed = await tx.order.updateMany({ where: { id, status: row.status, ...(row.clientId === identity.userId ? { clientId: identity.userId } : { sellerId: identity.userId }) }, data: { status: next, ...(parsed.data.deliveryInfo !== undefined ? { deliveryInfo: parsed.data.deliveryInfo } : {}) } });
        if (!changed.count) throw new Prisma.PrismaClientKnownRequestError('Concurrent order transition.', { code: 'P2034', clientVersion: '6.19.3' });
        await tx.orderEvent.create({ data: { orderId: id, actorId: identity.userId, fromState: row.status, toState: next } });
        const requestStatus = next === 'COMPLETED' ? 'COMPLETED' : next === 'CANCELLED' ? 'CANCELLED' : 'IN_PROGRESS';
        const requestChanged = await tx.marketplaceRequest.updateMany({
          where: { id: row.requestId, status: { in: ['OFFER_ACCEPTED', 'IN_PROGRESS'] } },
          data: { status: requestStatus },
        });
        if (!requestChanged.count) throw new OrderStateRace();
        if (row.request.status !== requestStatus) {
          await tx.requestEvent.create({ data: { requestId: row.requestId, actorId: identity.userId, fromState: row.request.status, toState: requestStatus } });
        }
        const recipientId = identity.userId === row.clientId ? row.sellerId : row.clientId;
        const recipientPath = identity.userId === row.clientId ? 'seller' : 'client';
        await tx.notification.create({ data: { userId: recipientId, type: `ORDER_${next}`, title: 'Order updated', message: `Order status changed to ${next}.`, link: `/${recipientPath}/orders/${id}` } });
        const updatedOrder = await tx.order.findUnique({ where: { id }, select: { updatedAt: true } });
        return { kind: 'updated' as const, id, status: next, requestStatus, updatedAt: updatedOrder?.updatedAt ?? new Date() };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (result.kind === 'missing') { respondError(response, 404, 'ORDER_NOT_FOUND', 'Order was not found.'); return; }
      if (result.kind === 'forbidden') { respondError(response, 403, 'FORBIDDEN', 'You cannot perform this order transition.'); return; }
      if (result.kind === 'conflict') { respondError(response, 409, 'INVALID_ORDER_TRANSITION', 'This order cannot move to that state.'); return; }
      response.status(200).json({ data: result });
    } catch (caught) {
      if (caught instanceof OrderStateRace) { respondError(response, 409, 'ORDER_CHANGED', 'The related request changed concurrently. Reload and retry.'); return; }
      if (caught instanceof Prisma.PrismaClientKnownRequestError && caught.code === 'P2034') { respondError(response, 409, 'ORDER_CHANGED', 'The order changed concurrently. Reload and retry.'); return; }
      next(caught);
    }
  };
  router.patch('/orders/:orderId/status', participant, updateOrderStatus);
  router.post('/seller/orders/:orderId/events', sellerOnly, updateOrderStatus);
  router.post('/client/orders/:orderId/cancel', clientOnly, (request, _response, next) => {
    request.body = { status: 'CANCELLED' };
    next();
  }, updateOrderStatus);
  return router;
}
