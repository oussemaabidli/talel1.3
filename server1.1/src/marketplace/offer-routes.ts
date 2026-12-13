import { Prisma, PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import { isSellerCommerciallyApproved } from '../domain/seller-verification.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { millimesToTnd, tndToMillimes } from '../domain/money.js';

const offerInput = z.object({
  requestId: z.string().trim().min(1).max(80),
  partName: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(120).default(''),
  referenceNumber: z.string().trim().max(120).default(''),
  condition: z.enum(['NEW', 'USED', 'EITHER']),
  price: z.union([z.string().trim().max(22), z.number().finite().nonnegative()]),
  quantity: z.number().int().min(1).max(1000),
  deliveryFee: z.union([z.string().trim().max(22), z.number().finite().nonnegative()]).default('0'),
  warranty: z.string().trim().max(500).default(''),
  estimatedDelivery: z.string().trim().max(120).default(''),
  description: z.string().trim().max(5000).default(''),
}).strict();
const offerUpdateInput = z.object({
  partName: z.string().trim().min(1).max(200).optional(),
  brand: z.string().trim().max(120).optional(),
  referenceNumber: z.string().trim().max(120).optional(),
  condition: z.enum(['NEW', 'USED', 'EITHER']).optional(),
  price: z.union([z.string().trim().max(22), z.number().finite().nonnegative()]).optional(),
  quantity: z.number().int().min(1).max(1000).optional(),
  deliveryFee: z.union([z.string().trim().max(22), z.number().finite().nonnegative()]).optional(),
  warranty: z.string().trim().max(500).optional(),
  estimatedDelivery: z.string().trim().max(120).optional(),
  description: z.string().trim().max(5000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one offer field is required.');

function error(response: import('express').Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

function offerDto<T extends { unitPriceMinor: bigint; deliveryFeeMinor: bigint }>(offer: T) {
  const { unitPriceMinor, deliveryFeeMinor, ...rest } = offer;
  return { ...rest, price: millimesToTnd(unitPriceMinor), deliveryFee: millimesToTnd(deliveryFeeMinor) };
}

function orderDto<T extends { totalMinor: bigint }>(order: T) {
  const { totalMinor, ...rest } = order;
  const safeRest = 'offer' in rest && rest.offer && typeof rest.offer === 'object'
    ? { ...rest, offer: offerDto(rest.offer as { unitPriceMinor: bigint; deliveryFeeMinor: bigint; [key: string]: unknown }) }
    : rest;
  return { ...safeRest, total: millimesToTnd(totalMinor) };
}

class AcceptanceRace extends Error {}

function isKnown(errorValue: unknown, code: string) {
  return errorValue instanceof Prisma.PrismaClientKnownRequestError && errorValue.code === code;
}

async function serializable<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try { return await operation(); } catch (caught) {
      if (isKnown(caught, 'P2034') && attempt < 2) continue;
      throw caught;
    }
  }
  throw new Error('Serializable transaction retry limit reached.');
}

async function expireOffers(prisma: PrismaClient, where: Prisma.OfferWhereInput, now: Date) {
  await serializable(() => prisma.$transaction(async (tx) => {
    const expired = await tx.offer.findMany({ where: { ...where, status: 'PENDING', expiresAt: { lte: now } }, select: { id: true, sellerId: true, request: { select: { clientId: true } } } });
    for (const offer of expired) {
      const changed = await tx.offer.updateMany({ where: { id: offer.id, status: 'PENDING', expiresAt: { lte: now } }, data: { status: 'EXPIRED' } });
      if (changed.count) {
        await tx.offerEvent.create({ data: { offerId: offer.id, fromState: 'PENDING', toState: 'EXPIRED', note: 'Offer expired.' } });
        await tx.notification.create({ data: { userId: offer.sellerId, type: 'OFFER_EXPIRED', title: 'Offer expired', message: 'Your offer expired before the Client responded.', link: '/seller/offers' } });
        await tx.notification.create({ data: { userId: offer.request.clientId, type: 'OFFER_EXPIRED', title: 'Offer expired', message: 'A seller offer on your request has expired.', link: '/client/offers' } });
      }
    }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

export function createOfferRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient; now?: () => Date } = {}) {
  const router = Router();
  const sellerOnly = requireRole(config, 'SELLER', { verifiedSeller: true, ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const clientOnly = requireRole(config, 'CLIENT', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);
  const now = dependencies.now ?? (() => new Date());

  router.get('/seller/requests', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { error(response, 503, 'DATABASE_NOT_CONFIGURED', 'Marketplace is temporarily unavailable.'); return; }
    try {
      const page = request.query.page === undefined ? 1 : Number(request.query.page);
      const limit = request.query.limit === undefined ? 20 : Number(request.query.limit);
      if (!Number.isInteger(page) || page < 1 || page > 1_000_000 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        error(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.'); return;
      }
      const sellerId = request.auth!.userId;
      const where: Prisma.MarketplaceRequestWhereInput = {
        status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] },
        offers: { none: { sellerId, status: 'PENDING' } },
      };
      const [items, total] = await Promise.all([
        prisma.marketplaceRequest.findMany({
          where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' },
          include: { category: { select: { id: true, name: true } }, governorate: { select: { name: true } }, _count: { select: { offers: true } } },
        }),
        prisma.marketplaceRequest.count({ where }),
      ]);
      response.status(200).json({ data: { items: items.map((item) => ({ ...item, minBudget: item.minBudgetMinor === null ? null : millimesToTnd(item.minBudgetMinor), maxBudget: item.maxBudgetMinor === null ? null : millimesToTnd(item.maxBudgetMinor), minBudgetMinor: undefined, maxBudgetMinor: undefined })), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (caught) { next(caught); }
  });

  router.get('/seller/requests/:requestId', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { error(response, 503, 'DATABASE_NOT_CONFIGURED', 'Marketplace is temporarily unavailable.'); return; }
    try {
      const requestId = Array.isArray(request.params.requestId) ? request.params.requestId[0] ?? '' : request.params.requestId ?? '';
      const item = await prisma.marketplaceRequest.findFirst({
        where: { id: requestId, status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] } },
        include: { category: { select: { id: true, name: true } }, governorate: { select: { name: true } }, _count: { select: { offers: true } } },
      });
      if (!item) { error(response, 404, 'REQUEST_NOT_FOUND', 'Request was not found.'); return; }
      response.status(200).json({ data: { ...item, minBudget: item.minBudgetMinor === null ? null : millimesToTnd(item.minBudgetMinor), maxBudget: item.maxBudgetMinor === null ? null : millimesToTnd(item.maxBudgetMinor), minBudgetMinor: undefined, maxBudgetMinor: undefined } });
    } catch (caught) { next(caught); }
  });

  router.post('/seller/offers', sellerOnly, async (request, response, next) => {
    const parsed = offerInput.safeParse(request.body);
    if (!parsed.success) { error(response, 400, 'VALIDATION_ERROR', 'Offer details are invalid.'); return; }
    let unitPriceMinor: bigint;
    let deliveryFeeMinor: bigint;
    try { unitPriceMinor = tndToMillimes(parsed.data.price); deliveryFeeMinor = tndToMillimes(parsed.data.deliveryFee); }
    catch { error(response, 400, 'INVALID_AMOUNT', 'Prices must be nonnegative TND amounts with at most three decimal places.'); return; }
    const prisma = db();
    if (!prisma) { error(response, 503, 'DATABASE_NOT_CONFIGURED', 'Marketplace is temporarily unavailable.'); return; }
    const sellerId = request.auth!.userId;
    const input = parsed.data;
    try {
      const offer = await serializable(() => prisma.$transaction(async (tx) => {
        const seller = await tx.sellerProfile.findUnique({ where: { userId: sellerId }, select: { verificationStatus: true } });
        if (!seller || !isSellerCommerciallyApproved(seller.verificationStatus)) return { kind: 'unverified' as const };
        const target = await tx.marketplaceRequest.findUnique({ where: { id: input.requestId } });
        if (!target || !['PUBLISHED', 'OFFERS_RECEIVED'].includes(target.status)) return { kind: 'closed' as const };
        if (target.clientId === sellerId) return { kind: 'self' as const };
        if (target.quantity !== input.quantity || (target.condition !== 'EITHER' && input.condition !== 'EITHER' && target.condition !== input.condition)) return { kind: 'mismatch' as const };
        const currentTime = now();
        const expired = await tx.offer.findMany({ where: { sellerId, requestId: input.requestId, status: 'PENDING', expiresAt: { lte: currentTime } }, select: { id: true } });
        for (const prior of expired) {
          const closed = await tx.offer.updateMany({ where: { id: prior.id, status: 'PENDING', expiresAt: { lte: currentTime } }, data: { status: 'EXPIRED' } });
          if (closed.count) await tx.offerEvent.create({ data: { offerId: prior.id, fromState: 'PENDING', toState: 'EXPIRED', note: 'Offer expired.' } });
        }
        const created = await tx.offer.create({
          data: {
            sellerId, requestId: input.requestId, partName: input.partName, brand: input.brand,
            referenceNumber: input.referenceNumber, condition: input.condition, unitPriceMinor,
            quantity: input.quantity, deliveryFeeMinor, warranty: input.warranty,
            estimatedDelivery: input.estimatedDelivery, description: input.description,
            expiresAt: new Date(currentTime.getTime() + 7 * 24 * 60 * 60 * 1000),
          },
          include: { request: { select: { id: true, partName: true, status: true } } },
        });
        await tx.offerEvent.create({ data: { offerId: created.id, actorId: sellerId, toState: 'PENDING' } });
        await tx.marketplaceRequest.updateMany({ where: { id: input.requestId, status: 'PUBLISHED' }, data: { status: 'OFFERS_RECEIVED' } });
        await tx.notification.create({ data: { userId: target.clientId, type: 'OFFER_RECEIVED', title: 'New offer received', message: `A seller made an offer for ${target.partName}.`, link: `/client/requests/${target.id}` } });
        return { kind: 'created' as const, offer: created };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      if (offer.kind === 'unverified') { error(response, 403, 'SELLER_VERIFICATION_REQUIRED', 'A verified seller account is required.'); return; }
      if (offer.kind === 'closed') { error(response, 409, 'REQUEST_NOT_OPEN', 'This request is no longer accepting offers.'); return; }
      if (offer.kind === 'self') { error(response, 403, 'OWN_REQUEST', 'You cannot offer on your own request.'); return; }
      if (offer.kind === 'mismatch') { error(response, 400, 'OFFER_MISMATCH', 'Offer quantity and condition must match the request.'); return; }
      response.status(201).json({ data: offerDto(offer.offer) });
    } catch (caught) {
      if (isKnown(caught, 'P2002')) { error(response, 409, 'PENDING_OFFER_EXISTS', 'You already have a pending offer on this request.'); return; }
      next(caught);
    }
  });

  router.get('/seller/offers', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { error(response, 503, 'DATABASE_NOT_CONFIGURED', 'Offers are temporarily unavailable.'); return; }
    try {
      const sellerId = request.auth!.userId;
      await expireOffers(prisma, { sellerId }, now());
      const rows = await prisma.offer.findMany({
        where: { sellerId, ...(typeof request.query.requestId === 'string' ? { requestId: request.query.requestId } : {}) },
        orderBy: { createdAt: 'desc' }, take: 100,
        include: { request: { select: { id: true, partName: true, status: true, clientId: true } }, order: { select: { id: true, status: true } } },
      });
      response.status(200).json({ data: rows.map(offerDto) });
    } catch (caught) { next(caught); }
  });

  router.patch('/seller/offers/:offerId', sellerOnly, async (request, response, next) => {
    const body = z.object({ status: z.literal('WITHDRAWN') }).strict().safeParse(request.body);
    if (!body.success) { error(response, 400, 'VALIDATION_ERROR', 'Only withdrawal is permitted for a seller offer.'); return; }
    const prisma = db();
    if (!prisma) { error(response, 503, 'DATABASE_NOT_CONFIGURED', 'Offers are temporarily unavailable.'); return; }
    const sellerId = request.auth!.userId;
    const offerId = Array.isArray(request.params.offerId) ? request.params.offerId[0] ?? '' : request.params.offerId ?? '';
    try {
      const changed = await serializable(() => prisma.$transaction(async (tx) => {
        const current = await tx.offer.findFirst({ where: { id: offerId, sellerId }, select: { status: true } });
        if (!current) return 'missing' as const;
        if (current.status !== 'PENDING') return 'conflict' as const;
        const update = await tx.offer.updateMany({ where: { id: offerId, sellerId, status: 'PENDING' }, data: { status: 'WITHDRAWN' } });
        if (!update.count) return 'conflict' as const;
        await tx.offerEvent.create({ data: { offerId, actorId: sellerId, fromState: 'PENDING', toState: 'WITHDRAWN' } });
        return 'withdrawn' as const;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      if (changed === 'missing') { error(response, 404, 'OFFER_NOT_FOUND', 'Offer was not found.'); return; }
      if (changed === 'conflict') { error(response, 409, 'OFFER_NOT_WITHDRAWABLE', 'This offer can no longer be withdrawn.'); return; }
      response.status(200).json({ data: { id: offerId, status: 'WITHDRAWN' } });
    } catch (caught) { next(caught); }
  });

  router.put('/seller/offers/:offerId', sellerOnly, async (request, response, next) => {
    const parsed = offerUpdateInput.safeParse(request.body);
    if (!parsed.success) { error(response, 400, 'VALIDATION_ERROR', 'Offer details are invalid.'); return; }
    const prisma = db();
    if (!prisma) { error(response, 503, 'DATABASE_NOT_CONFIGURED', 'Offers are temporarily unavailable.'); return; }
    const sellerId = request.auth!.userId;
    const offerId = Array.isArray(request.params.offerId) ? request.params.offerId[0] ?? '' : request.params.offerId ?? '';
    const input = parsed.data;
    let unitPriceMinor: bigint | undefined;
    let deliveryFeeMinor: bigint | undefined;
    try {
      if (input.price !== undefined) unitPriceMinor = tndToMillimes(input.price);
      if (input.deliveryFee !== undefined) deliveryFeeMinor = tndToMillimes(input.deliveryFee);
    } catch { error(response, 400, 'INVALID_AMOUNT', 'Prices must be nonnegative TND amounts with at most three decimal places.'); return; }
    try {
      const result = await serializable(() => prisma.$transaction(async (tx) => {
        const current = await tx.offer.findFirst({ where: { id: offerId, sellerId }, include: { request: { select: { quantity: true, condition: true, status: true } } } });
        if (!current) return { kind: 'missing' as const };
        if (current.status !== 'PENDING' || current.expiresAt <= now() || !['PUBLISHED', 'OFFERS_RECEIVED'].includes(current.request.status)) return { kind: 'conflict' as const };
        const quantity = input.quantity ?? current.quantity;
        const condition = input.condition ?? current.condition;
        if (quantity !== current.request.quantity || (current.request.condition !== 'EITHER' && condition !== 'EITHER' && condition !== current.request.condition)) return { kind: 'mismatch' as const };
        const changed = await tx.offer.updateMany({
          where: { id: offerId, sellerId, status: 'PENDING', expiresAt: { gt: now() } },
          data: {
            ...(input.partName !== undefined ? { partName: input.partName } : {}), ...(input.brand !== undefined ? { brand: input.brand } : {}),
            ...(input.referenceNumber !== undefined ? { referenceNumber: input.referenceNumber } : {}), ...(input.condition !== undefined ? { condition: input.condition } : {}),
            ...(unitPriceMinor !== undefined ? { unitPriceMinor } : {}), ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
            ...(deliveryFeeMinor !== undefined ? { deliveryFeeMinor } : {}), ...(input.warranty !== undefined ? { warranty: input.warranty } : {}),
            ...(input.estimatedDelivery !== undefined ? { estimatedDelivery: input.estimatedDelivery } : {}), ...(input.description !== undefined ? { description: input.description } : {}),
          },
        });
        if (!changed.count) return { kind: 'conflict' as const };
        return { kind: 'updated' as const, offer: await tx.offer.findUnique({ where: { id: offerId } }) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      if (result.kind === 'missing') { error(response, 404, 'OFFER_NOT_FOUND', 'Offer was not found.'); return; }
      if (result.kind === 'conflict') { error(response, 409, 'OFFER_NOT_EDITABLE', 'This offer can no longer be changed.'); return; }
      if (result.kind === 'mismatch') { error(response, 400, 'OFFER_MISMATCH', 'Offer quantity and condition must match the request.'); return; }
      if (!result.offer) { error(response, 409, 'OFFER_NOT_EDITABLE', 'This offer can no longer be changed.'); return; }
      response.status(200).json({ data: offerDto(result.offer) });
    } catch (caught) { next(caught); }
  });

  router.get('/client/offers', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { error(response, 503, 'DATABASE_NOT_CONFIGURED', 'Offers are temporarily unavailable.'); return; }
    try {
      await expireOffers(prisma, { request: { clientId: request.auth!.userId } }, now());
      const rows = await prisma.offer.findMany({
        where: { request: { clientId: request.auth!.userId } }, orderBy: { createdAt: 'desc' }, take: 100,
        include: {
          seller: { select: { id: true, sellerProfile: { select: { name: true, shopName: true, verificationStatus: true } } } },
          request: { select: { id: true, partName: true, status: true, quantity: true, condition: true } },
          order: { select: { id: true, status: true } },
        },
      });
      response.status(200).json({ data: rows.map(offerDto) });
    } catch (caught) { next(caught); }
  });

  router.post('/client/offers/:offerId/reject', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { error(response, 503, 'DATABASE_NOT_CONFIGURED', 'Offers are temporarily unavailable.'); return; }
    const clientId = request.auth!.userId;
    const offerId = Array.isArray(request.params.offerId) ? request.params.offerId[0] ?? '' : request.params.offerId ?? '';
    try {
      const result = await serializable(() => prisma.$transaction(async (tx) => {
        const current = await tx.offer.findFirst({ where: { id: offerId, request: { clientId } }, select: { status: true, sellerId: true } });
        if (!current) return 'missing' as const;
        if (current.status !== 'PENDING') return 'conflict' as const;
        const changed = await tx.offer.updateMany({ where: { id: offerId, status: 'PENDING' }, data: { status: 'REJECTED' } });
        if (!changed.count) return 'conflict' as const;
        await tx.offerEvent.create({ data: { offerId, actorId: clientId, fromState: 'PENDING', toState: 'REJECTED' } });
        await tx.notification.create({ data: { userId: current.sellerId, type: 'OFFER_REJECTED', title: 'Offer declined', message: 'The Client declined your offer.', link: '/seller/offers' } });
        return 'rejected' as const;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      if (result === 'missing') { error(response, 404, 'OFFER_NOT_FOUND', 'Offer was not found.'); return; }
      if (result === 'conflict') { error(response, 409, 'OFFER_NOT_REJECTABLE', 'This offer can no longer be rejected.'); return; }
      response.status(200).json({ data: { id: offerId, status: 'REJECTED' } });
    } catch (caught) { next(caught); }
  });

  router.post('/client/offers/:offerId/conversation', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { error(response, 503, 'DATABASE_NOT_CONFIGURED', 'Messages are temporarily unavailable.'); return; }
    const clientId = request.auth!.userId;
    const offerId = Array.isArray(request.params.offerId) ? request.params.offerId[0] ?? '' : request.params.offerId ?? '';
    try {
      const result = await serializable(() => prisma.$transaction(async (tx) => {
        const offer = await tx.offer.findFirst({ where: { id: offerId, request: { clientId } }, select: { id: true, sellerId: true, requestId: true } });
        if (!offer) return { kind: 'missing' as const };
        const existing = await tx.conversation.findFirst({
          where: { type: 'MARKETPLACE', requestId: offer.requestId, AND: [
            { participants: { some: { userId: clientId } } },
            { participants: { some: { userId: offer.sellerId } } },
          ] },
          select: { id: true, type: true, createdAt: true },
        });
        if (existing) return { kind: 'existing' as const, conversation: existing };
        const conversation = await tx.conversation.create({
          data: { type: 'MARKETPLACE', requestId: offer.requestId, participants: { create: [{ userId: clientId }, { userId: offer.sellerId }] } },
          select: { id: true, type: true, createdAt: true },
        });
        return { kind: 'created' as const, conversation };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      if (result.kind === 'missing') { error(response, 404, 'OFFER_NOT_FOUND', 'Offer was not found.'); return; }
      response.status(result.kind === 'created' ? 201 : 200).json({ data: result.conversation });
    } catch (caught) { next(caught); }
  });

  router.post('/client/offers/:offerId/accept', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { error(response, 503, 'DATABASE_NOT_CONFIGURED', 'Orders are temporarily unavailable.'); return; }
    const clientId = request.auth!.userId;
    const offerId = Array.isArray(request.params.offerId) ? request.params.offerId[0] ?? '' : request.params.offerId ?? '';
    try {
      const result = await serializable(() => prisma.$transaction(async (tx) => {
        const current = await tx.offer.findFirst({
          where: { id: offerId, request: { clientId } },
          include: { request: { select: { id: true, clientId: true, status: true, partName: true } } },
        });
        if (!current) return { kind: 'missing' as const };
        const currentTime = now();
        if (current.status !== 'PENDING' || current.expiresAt <= currentTime) return { kind: 'conflict' as const };
        if (!['PUBLISHED', 'OFFERS_RECEIVED'].includes(current.request.status)) return { kind: 'conflict' as const };
        const offerChanged = await tx.offer.updateMany({ where: { id: offerId, status: 'PENDING', expiresAt: { gt: currentTime } }, data: { status: 'ACCEPTED' } });
        if (!offerChanged.count) throw new AcceptanceRace();
        const requestChanged = await tx.marketplaceRequest.updateMany({
          where: { id: current.requestId, clientId, status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] } },
          data: { status: 'OFFER_ACCEPTED' },
        });
        if (!requestChanged.count) throw new AcceptanceRace();
        await tx.offerEvent.create({ data: { offerId, actorId: clientId, fromState: 'PENDING', toState: 'ACCEPTED' } });
        await tx.requestEvent.create({ data: { requestId: current.requestId, actorId: clientId, fromState: current.request.status, toState: 'OFFER_ACCEPTED' } });
        const totalMinor = current.unitPriceMinor * BigInt(current.quantity) + current.deliveryFeeMinor;
        const order = await tx.order.create({
          data: { clientId, sellerId: current.sellerId, requestId: current.requestId, offerId, totalMinor, currency: 'TND' },
          include: { request: { select: { id: true, partName: true } }, offer: true, seller: { select: { id: true, sellerProfile: { select: { name: true, shopName: true } } } } },
        });
        await tx.orderEvent.create({ data: { orderId: order.id, actorId: clientId, toState: 'OFFER_ACCEPTED' } });
        const competitors = await tx.offer.findMany({ where: { requestId: current.requestId, status: 'PENDING', id: { not: offerId } }, select: { id: true, sellerId: true } });
        for (const competitor of competitors) {
          const closed = await tx.offer.updateMany({ where: { id: competitor.id, status: 'PENDING' }, data: { status: 'REJECTED' } });
          if (!closed.count) continue;
          await tx.offerEvent.create({ data: { offerId: competitor.id, actorId: clientId, fromState: 'PENDING', toState: 'REJECTED', note: 'Another offer was accepted.' } });
          await tx.notification.create({ data: { userId: competitor.sellerId, type: 'OFFER_CLOSED', title: 'Request filled', message: 'Another seller offer was accepted for this request.', link: '/seller/offers' } });
        }
        await tx.conversation.create({ data: { type: 'MARKETPLACE', orderId: order.id, participants: { create: [{ userId: clientId }, { userId: current.sellerId }] } } });
        await tx.notification.create({ data: { userId: current.sellerId, type: 'OFFER_ACCEPTED', title: 'Offer accepted', message: 'The Client accepted your offer.', link: `/seller/orders/${order.id}` } });
        return { kind: 'accepted' as const, order };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      if (result.kind === 'missing') { error(response, 404, 'OFFER_NOT_FOUND', 'Offer was not found.'); return; }
      if (result.kind === 'conflict') { error(response, 409, 'OFFER_NOT_ACCEPTABLE', 'This offer is expired or the request is no longer open.'); return; }
      response.status(201).json({ data: orderDto(result.order) });
    } catch (caught) {
      if (caught instanceof AcceptanceRace) { error(response, 409, 'OFFER_NOT_ACCEPTABLE', 'This offer is expired or the request is no longer open.'); return; }
      if (isKnown(caught, 'P2002')) { error(response, 409, 'REQUEST_ALREADY_CLAIMED', 'Another offer has already been accepted for this request.'); return; }
      next(caught);
    }
  });

  return router;
}
