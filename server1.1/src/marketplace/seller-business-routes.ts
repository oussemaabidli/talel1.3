import { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { millimesToTnd, tndToMillimes } from '../domain/money.js';

const pageQuery = z.object({ page: z.coerce.number().int().min(1).max(1_000_000).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), search: z.string().trim().max(120).optional(), category: z.string().trim().max(160).optional() }).strict();
const inventoryInput = z.object({
  partName: z.string().trim().min(1).max(200), sku: z.string().trim().min(1).max(120), oemReference: z.string().trim().max(120).optional(),
  brand: z.string().trim().min(1).max(120), category: z.string().trim().min(1).max(160), description: z.string().trim().max(5000).default(''),
  compatibleVehicles: z.array(z.string().trim().min(1).max(160)).max(100).default([]), condition: z.enum(['NEW', 'USED', 'EITHER']),
  price: z.union([z.string().trim().max(22), z.number().finite().nonnegative()]), stock: z.number().int().min(0).max(1_000_000),
  minimumStock: z.number().int().min(0).max(1_000_000).default(0), warranty: z.string().trim().max(500).default(''),
}).strict();
const inventoryPatch = inventoryInput.partial().strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.');

function fail(response: import('express').Response, status: number, code: string, message: string) { response.status(status).json({ error: { code, message } }); }
function itemDto<T extends { unitPriceMinor: bigint; stockQuantity: number; status: string; category?: { name: string } | null }>(row: T) {
  const { unitPriceMinor, stockQuantity, status, category, ...rest } = row;
  return { ...rest, price: millimesToTnd(unitPriceMinor), stock: stockQuantity, isActive: status === 'ACTIVE', ...(category ? { category: category.name } : {}) };
}
function toMinor(value: string | number) { try { return tndToMillimes(value); } catch { throw new Error('INVALID_AMOUNT'); } }

export function createSellerBusinessRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient } = {}) {
  const router = Router();
  const sellerOnly = requireRole(config, 'SELLER', { verifiedSeller: true, ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);

  router.get('/seller/inventory', sellerOnly, async (request, response, next) => {
    const parsed = pageQuery.safeParse(request.query); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Inventory filters are invalid.'); return; }
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Inventory is temporarily unavailable.'); return; }
    const { page, limit, search, category } = parsed.data;
    try {
      const categoryFilter = category ? await prisma.category.findFirst({ where: { name: { equals: category, mode: 'insensitive' }, isActive: true }, select: { id: true } }) : undefined;
      const where = { sellerId: request.auth!.userId, status: 'ACTIVE' as const, ...(category ? { categoryId: categoryFilter?.id ?? '__missing_category__' } : {}), ...(search ? { OR: [{ partName: { contains: search, mode: 'insensitive' as const } }, { brand: { contains: search, mode: 'insensitive' as const } }, { sku: { contains: search, mode: 'insensitive' as const } }, { oemReference: { contains: search, mode: 'insensitive' as const } }] } : {}) };
      const [rows, total] = await Promise.all([
        prisma.inventoryItem.findMany({ where, include: { category: { select: { name: true } } }, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
        prisma.inventoryItem.count({ where }),
      ]);
      response.status(200).json({ data: rows.map(itemDto), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
    } catch (caught) { next(caught); }
  });

  router.get('/seller/inventory/:itemId', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Inventory is temporarily unavailable.'); return; }
    try {
      const item = await prisma.inventoryItem.findFirst({ where: { id: String(request.params.itemId), sellerId: request.auth!.userId }, include: { category: { select: { name: true } } } });
      if (!item) { fail(response, 404, 'INVENTORY_ITEM_NOT_FOUND', 'Inventory item was not found.'); return; }
      response.status(200).json({ data: itemDto(item) });
    } catch (caught) { next(caught); }
  });

  router.post('/seller/inventory', sellerOnly, async (request, response, next) => {
    const parsed = inventoryInput.safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Inventory item details are invalid.'); return; }
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Inventory is temporarily unavailable.'); return; }
    let price: bigint; try { price = toMinor(parsed.data.price); } catch { fail(response, 400, 'VALIDATION_ERROR', 'Price must be a valid TND amount.'); return; }
    try {
      const { category, price: _price, stock, ...fields } = parsed.data;
      const categoryRow = await prisma.category.findFirst({ where: { name: { equals: category, mode: 'insensitive' }, isActive: true }, select: { id: true } });
      if (!categoryRow) { fail(response, 400, 'INVALID_CATEGORY', 'The selected inventory category is unavailable.'); return; }
      const created = await prisma.$transaction(async (tx) => {
        const item = await tx.inventoryItem.create({ data: { ...fields, sellerId: request.auth!.userId, categoryId: categoryRow.id, unitPriceMinor: price, stockQuantity: stock } });
        if (stock > 0) await tx.inventoryEvent.create({ data: { inventoryItemId: item.id, actorId: request.auth!.userId, quantityDelta: stock, reason: 'INITIAL_STOCK' } });
        return tx.inventoryItem.findUnique({ where: { id: item.id }, include: { category: { select: { name: true } } } });
      });
      response.status(201).json({ data: created ? itemDto(created) : null });
    } catch (caught) { next(caught); }
  });

  router.patch('/seller/inventory/:itemId', sellerOnly, async (request, response, next) => {
    const parsed = inventoryPatch.safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Inventory item updates are invalid.'); return; }
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Inventory is temporarily unavailable.'); return; }
    const id = String(request.params.itemId);
    try {
      const { category, price, stock, ...fields } = parsed.data;
      const data: Record<string, unknown> = { ...fields };
      if (price !== undefined) { try { data.unitPriceMinor = toMinor(price); } catch { fail(response, 400, 'VALIDATION_ERROR', 'Price must be a valid TND amount.'); return; } }
      if (category !== undefined) {
        const row = await prisma.category.findFirst({ where: { name: { equals: category, mode: 'insensitive' }, isActive: true }, select: { id: true } });
        if (!row) { fail(response, 400, 'INVALID_CATEGORY', 'The selected inventory category is unavailable.'); return; }
        data.categoryId = row.id;
      }
      if (stock !== undefined) { fail(response, 400, 'VALIDATION_ERROR', 'Use the stock adjustment route to change stock.'); return; }
      const changed = await prisma.inventoryItem.updateMany({ where: { id, sellerId: request.auth!.userId, status: 'ACTIVE' }, data });
      if (!changed.count) { fail(response, 404, 'INVENTORY_ITEM_NOT_FOUND', 'Inventory item was not found.'); return; }
      const item = await prisma.inventoryItem.findUnique({ where: { id }, include: { category: { select: { name: true } } } });
      response.status(200).json({ data: item ? itemDto(item) : null });
    } catch (caught) { next(caught); }
  });

  router.post('/seller/inventory/:itemId/stock', sellerOnly, async (request, response, next) => {
    const parsed = z.object({ delta: z.number().int().min(-1_000_000).max(1_000_000).refine((value) => value !== 0) }).strict().safeParse(request.body); const prisma = db();
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Stock adjustment is invalid.'); return; }
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Inventory is temporarily unavailable.'); return; }
    const id = String(request.params.itemId); const { delta } = parsed.data;
    try {
      const result = await prisma.$transaction(async (tx) => {
        const changed = await tx.inventoryItem.updateMany({ where: { id, sellerId: request.auth!.userId, status: 'ACTIVE', stockQuantity: { gte: Math.max(0, -delta) } }, data: { stockQuantity: { increment: delta } } });
        if (!changed.count) return null;
        await tx.inventoryEvent.create({ data: { inventoryItemId: id, actorId: request.auth!.userId, quantityDelta: delta, reason: 'SELLER_ADJUSTMENT' } });
        return tx.inventoryItem.findUnique({ where: { id }, include: { category: { select: { name: true } } } });
      });
      if (!result) { fail(response, 409, 'STOCK_CONFLICT', 'Item was not found or stock cannot become negative.'); return; }
      response.status(200).json({ data: itemDto(result) });
    } catch (caught) { next(caught); }
  });

  router.delete('/seller/inventory/:itemId', sellerOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Inventory is temporarily unavailable.'); return; }
    try {
      const result = await prisma.inventoryItem.updateMany({ where: { id: String(request.params.itemId), sellerId: request.auth!.userId, status: 'ACTIVE' }, data: { status: 'ARCHIVED' } });
      if (!result.count) { fail(response, 404, 'INVENTORY_ITEM_NOT_FOUND', 'Inventory item was not found.'); return; }
      response.status(204).end();
    } catch (caught) { next(caught); }
  });

  router.get('/seller/dashboard', sellerOnly, async (request, response, next) => {
    const prisma = db(); if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Dashboard data is temporarily unavailable.'); return; }
    const sellerId = request.auth!.userId;
    try {
      const [profile, activeRequests, pendingOffers, inProgressOrders, completedOrders, revenue, lowStock, recentRequests, recentOrders] = await Promise.all([
        prisma.sellerProfile.findUnique({ where: { userId: sellerId }, select: { shopName: true } }),
        prisma.marketplaceRequest.count({ where: { status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] } } }),
        prisma.offer.count({ where: { sellerId, status: 'PENDING' } }),
        prisma.order.count({ where: { sellerId, status: { in: ['OFFER_ACCEPTED', 'SELLER_CONFIRMED', 'PREPARING', 'READY', 'DISPATCHED'] } } }),
        prisma.order.count({ where: { sellerId, status: 'COMPLETED' } }),
        prisma.order.aggregate({ where: { sellerId, status: 'COMPLETED' }, _sum: { totalMinor: true } }),
        prisma.$queryRaw<Array<{ id: string; partName: string; brand: string; category: string; stock: number }>>`SELECT item."id", item."partName", item."brand", category."name" AS "category", item."stockQuantity" AS "stock" FROM "InventoryItem" AS item JOIN "Category" AS category ON category."id" = item."categoryId" WHERE item."sellerId" = ${sellerId} AND item."status" = 'ACTIVE' AND item."stockQuantity" <= item."minimumStock" ORDER BY item."stockQuantity" ASC, item."updatedAt" DESC LIMIT 10`,
        prisma.marketplaceRequest.findMany({ where: { status: { in: ['PUBLISHED', 'OFFERS_RECEIVED'] } }, orderBy: { createdAt: 'desc' }, take: 5, include: { category: { select: { name: true } } } }),
        prisma.order.findMany({ where: { sellerId }, orderBy: { createdAt: 'desc' }, take: 5, include: { offer: { select: { partName: true } } } }),
      ]);
      response.status(200).json({ data: { activeRequests, pendingOffers, inProgressOrders, completedOrders, completedRevenueTnd: millimesToTnd(revenue._sum.totalMinor ?? 0n), averageResponseTimeHours: null, profile, lowStock, recentRequests: recentRequests.map(({ category, minBudgetMinor, maxBudgetMinor, ...row }) => ({ ...row, category: category.name, minBudget: minBudgetMinor === null ? null : millimesToTnd(minBudgetMinor), maxBudget: maxBudgetMinor === null ? null : millimesToTnd(maxBudgetMinor) })), recentOrders: recentOrders.map((order) => ({ id: order.id, status: order.status, totalAmount: millimesToTnd(order.totalMinor), createdAt: order.createdAt, offer: order.offer })) } });
    } catch (caught) { next(caught); }
  });

  router.get('/seller/sales', sellerOnly, async (request, response, next) => {
    const prisma = db(); if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Sales data is temporarily unavailable.'); return; }
    const from = request.query.from === undefined ? undefined : new Date(String(request.query.from));
    const to = request.query.to === undefined ? undefined : new Date(String(request.query.to));
    if ((from && !Number.isFinite(from.getTime())) || (to && !Number.isFinite(to.getTime())) || (from && to && from > to)) { fail(response, 400, 'VALIDATION_ERROR', 'Sales date range is invalid.'); return; }
    try {
      const rows = await prisma.order.findMany({ where: { sellerId: request.auth!.userId, status: 'COMPLETED', ...(from || to ? { updatedAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) }, include: { offer: { select: { partName: true } } }, orderBy: { updatedAt: 'desc' }, take: 500 });
      const sum = rows.reduce((total, row) => total + row.totalMinor, 0n);
      response.status(200).json({ data: { completedSales: rows.length, revenueTnd: millimesToTnd(sum), averageOrderValueTnd: millimesToTnd(rows.length ? sum / BigInt(rows.length) : 0n), history: rows.map((row) => ({ id: row.id, totalAmount: millimesToTnd(row.totalMinor), updatedAt: row.updatedAt, offer: row.offer })) } });
    } catch (caught) { next(caught); }
  });
  return router;
}
