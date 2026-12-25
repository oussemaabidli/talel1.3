import { createHash } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';
import { createInAppNotification } from '../notifications/user-notification.js';
import { millimesToTnd, tndToMillimes } from '../domain/money.js';
import { publicRequestStatus } from './request-privacy.js';
import { clientOfferLabels } from './offer-privacy.js';

const requestBudgetInput = z.string().trim().max(22);
const requestVinInput = z.string().trim().toUpperCase().regex(/^[A-HJ-NPR-Z0-9]{17}$/, 'VIN must contain 17 letters or numbers and cannot include I, O, or Q.');
const requestDeliveryPhoneInput = z.string().trim().min(8).max(20).regex(/^\+?[0-9()\s.-]+$/).refine((value) => {
  const digits = value.replace(/\D/g, '').length;
  return digits >= 8 && digits <= 15;
}, 'Delivery phone must contain 8 to 15 digits.');
const MAX_REQUEST_BUDGET_MINOR = 1_000_000_000n;
function requestBudgetToMinor(value: string | null | undefined): bigint | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (value.trim() === '') return null;
  const minor = tndToMillimes(value);
  if (minor > MAX_REQUEST_BUDGET_MINOR) throw new Error('Request budgets cannot exceed 1,000,000 TND.');
  return minor;
}

const requestFields = z.object({
  partName: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(160),
  oemReference: z.string().trim().max(120).nullable().optional(),
  referenceUnavailable: z.boolean(),
  brand: z.string().trim().max(120).nullable().optional(),
  vehicleMake: z.string().trim().max(120).nullable().optional(),
  vehicleModel: z.string().trim().max(120).nullable().optional(),
  vehicleEngine: z.string().trim().max(120).nullable().optional(),
  vehicleYear: z.number().int().min(1900).max(2100).nullable().optional(),
  vin: requestVinInput,
  registrationPhotoShared: z.boolean().default(false),
  governorate: z.string().trim().max(120).nullable().optional(),
  location: z.string().trim().max(300).nullable().optional(),
  deliveryPhone: requestDeliveryPhoneInput,
  deliveryMethod: z.string().trim().max(80).nullable().optional(),
  condition: z.enum(['NEW', 'USED', 'EITHER']).default('EITHER'),
  quantity: z.number().int().min(1).max(1000).default(1),
  minBudget: requestBudgetInput.nullable().optional(),
  maxBudget: requestBudgetInput.nullable().optional(),
  description: z.string().trim().max(5000).default(''),
  photoIds: z.array(z.string().trim().min(1).max(80)).max(5).default([]),
}).strict();
const requestInput = requestFields.superRefine((value, context) => {
  if (!value.governorate?.trim()) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['governorate'], message: 'Select an active governorate.' });
  }
  if (!value.location?.trim()) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['location'], message: 'Enter a city or address.' });
  }
  if (!value.referenceUnavailable && !value.oemReference?.trim()) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['oemReference'], message: 'Provide an OEM reference or mark it unavailable.' });
  }
  if (new Set(value.photoIds).size !== value.photoIds.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['photoIds'], message: 'Photo IDs must be unique.' });
  }
  try {
    const min = requestBudgetToMinor(value.minBudget) ?? null;
    const max = requestBudgetToMinor(value.maxBudget) ?? null;
    if (min !== null && max !== null && min > max) context.addIssue({ code: z.ZodIssueCode.custom, path: ['maxBudget'], message: 'Maximum budget must be at least the minimum budget.' });
  } catch (error) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['minBudget'], message: error instanceof Error ? error.message : 'Budget must be a nonnegative TND amount with at most three decimal places.' });
  }
});
const requestPatchInput = requestFields
  .omit({ photoIds: true, registrationPhotoShared: true, condition: true, quantity: true, description: true })
  .extend({
    condition: z.enum(['NEW', 'USED', 'EITHER']).optional(),
    quantity: z.number().int().min(1).max(1000).optional(),
    description: z.string().trim().max(5000).optional(),
  })
  .partial().strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required.');

function serializeRequest<T extends {
  minBudgetMinor: bigint | null;
  maxBudgetMinor: bigint | null;
  status: string;
  offers?: Array<{ id: string; requestId: string; createdAt: Date | string; unitPriceMinor: bigint; deliveryFeeMinor: bigint; sellerId?: unknown; seller?: unknown; [key: string]: unknown }>;
}>(request: T) {
  const { minBudgetMinor, maxBudgetMinor, offers, status, ...rest } = request;
  const offerLabels = offers ? clientOfferLabels(offers) : [];
  return {
    ...rest,
    status: publicRequestStatus(status),
    minBudget: minBudgetMinor === null ? null : millimesToTnd(minBudgetMinor),
    maxBudget: maxBudgetMinor === null ? null : millimesToTnd(maxBudgetMinor),
    ...(offers ? { offers: offers.map(({ unitPriceMinor, deliveryFeeMinor, sellerId, seller, ...offer }, index) => {
      void sellerId;
      void seller;
      return { ...offer, offerLabel: offerLabels[index] ?? 'Offer', price: millimesToTnd(unitPriceMinor), deliveryFee: millimesToTnd(deliveryFeeMinor) };
    }) } : {}),
  };
}

function sendError(response: import('express').Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

const requestInclude = {
  category: { select: { id: true, name: true } },
  images: { select: { id: true, kind: true, originalName: true, mimeType: true, sizeBytes: true } },
  _count: { select: { offers: true } },
} as const;

function routeId(request: import('express').Request): string {
  const value = request.params.requestId;
  return Array.isArray(value) ? value[0] ?? '' : value ?? '';
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

async function withSerializableRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try { return await operation(); } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034' && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error('Serializable transaction retry limit reached.');
}

export function createRequestRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient } = {}) {
  const router = Router();
  const clientOnly = requireRole(config, 'CLIENT', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const database = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);

  router.get('/client/requests', clientOnly, async (request, response, next) => {
    const prisma = database();
    if (!prisma) { sendError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Requests are temporarily unavailable.'); return; }
    try {
      const page = request.query.page === undefined ? undefined : Number(request.query.page);
      const limit = request.query.limit === undefined ? 20 : Number(request.query.limit);
      if ((page !== undefined && (!Number.isInteger(page) || page < 1)) || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        sendError(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.');
        return;
      }
      const where = { clientId: request.auth!.userId };
      const [rows, total] = await Promise.all([
        prisma.marketplaceRequest.findMany({
          where, orderBy: { createdAt: 'desc' }, take: limit, ...(page !== undefined ? { skip: (page - 1) * limit } : {}), include: requestInclude,
        }),
        page === undefined ? Promise.resolve(undefined) : prisma.marketplaceRequest.count({ where }),
      ]);
      const items = rows.map(serializeRequest);
      if (page !== undefined) {
        response.status(200).json({ data: { items, pagination: { page, limit, total, totalPages: Math.ceil((total ?? 0) / limit) } } });
      } else {
        response.status(200).json({ data: items });
      }
    } catch (error) { next(error); }
  });

  router.post('/client/requests', clientOnly, async (request, response, next) => {
    const parsed = requestInput.safeParse(request.body);
    if (!parsed.success) { sendError(response, 400, 'VALIDATION_ERROR', 'Request details are invalid.'); return; }
    const key = request.get('idempotency-key');
    if (!key || key.length < 8 || key.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(key)) {
      sendError(response, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'Provide a valid Idempotency-Key header.');
      return;
    }
    const prisma = database();
    if (!prisma) { sendError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Requests are temporarily unavailable.'); return; }
    const input = parsed.data;
    let minBudgetMinor: bigint | null;
    let maxBudgetMinor: bigint | null;
    try {
      minBudgetMinor = requestBudgetToMinor(input.minBudget) ?? null;
      maxBudgetMinor = requestBudgetToMinor(input.maxBudget) ?? null;
    } catch (error) {
      sendError(response, 400, 'INVALID_BUDGET', error instanceof Error ? error.message : 'Budget must be a nonnegative TND amount with at most three decimal places.');
      return;
    }
    const clientId = request.auth!.userId;
    const scope = 'client.requests.create';
    const requestHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    try {
      const created = await withSerializableRetry(() => prisma.$transaction(async (tx) => {
        const existing = await tx.idempotencyRecord.findUnique({ where: { userId_scope_key: { userId: clientId, scope, key } } });
        if (existing && existing.expiresAt > new Date()) {
          const responseData = existing.response as { requestId?: string } | null;
          if (existing.requestHash !== requestHash || !responseData?.requestId) return { conflict: true as const, record: null };
          const prior = await tx.marketplaceRequest.findUnique({
            where: { id: responseData.requestId, clientId },
            include: { category: { select: { id: true, name: true } }, images: { select: { id: true, kind: true, originalName: true, mimeType: true, sizeBytes: true } }, _count: { select: { offers: true } } },
          });
          return { conflict: false as const, record: prior };
        }
        if (existing) await tx.idempotencyRecord.delete({ where: { id: existing.id } });
        const categoryName = input.category.trim();
        const category = await tx.category.findFirst({
          where: { isActive: true, OR: [{ id: categoryName }, { normalizedName: categoryName.toLowerCase() }] },
          select: { id: true },
        });
        if (!category) return { conflict: false as const, record: null, invalidCategory: true as const };
        let governorateId: string | null = null;
        if (input.governorate) {
          const governorate = await tx.governorate.findFirst({
            where: { isActive: true, OR: [{ name: input.governorate }, { nameLatin: input.governorate }] }, select: { id: true },
          });
          if (!governorate) return { conflict: false as const, record: null, invalidGovernorate: true as const };
          governorateId = governorate.id;
        }
        let registrationPhotoShared = false;
        if (input.photoIds.length) {
          const photos = await tx.requestImage.findMany({ where: { id: { in: input.photoIds }, clientId, requestId: null }, select: { id: true, kind: true } });
          if (photos.length !== input.photoIds.length) return { conflict: false as const, record: null, invalidPhotos: true as const };
          const registrationPhotos = photos.filter((photo) => photo.kind === 'REGISTRATION_PHOTO');
          if (registrationPhotos.length > 1 || (registrationPhotos.length > 0 && !input.registrationPhotoShared)) {
            return { conflict: false as const, record: null, invalidRegistrationPhoto: true as const };
          }
          registrationPhotoShared = registrationPhotos.length === 1 && input.registrationPhotoShared;
        }
        const createdRequest = await tx.marketplaceRequest.create({
          data: {
            clientId, categoryId: category.id, partName: input.partName, oemReference: input.oemReference || null,
            referenceUnavailable: input.referenceUnavailable, brand: input.brand || null,
            vehicleMake: input.vehicleMake || null, vehicleModel: input.vehicleModel || null,
            vehicleEngine: input.vehicleEngine || null, vehicleYear: input.vehicleYear ?? null,
            vin: input.vin,
            registrationPhotoSharedAt: registrationPhotoShared ? new Date() : null,
            condition: input.condition, quantity: input.quantity, minBudgetMinor, maxBudgetMinor,
            governorateId, location: input.location || null, deliveryPhone: input.deliveryPhone, deliveryMethod: input.deliveryMethod || null,
            description: input.description,
          },
        });
        if (input.vehicleMake) {
          const matchingSellers = await tx.$queryRaw<Array<{ userId: string }>>`
            SELECT profile."userId"
            FROM "SellerProfile" AS profile
            WHERE EXISTS (SELECT 1 FROM "User" AS seller WHERE seller."id" = profile."userId" AND seller."isActive" = TRUE)
              AND EXISTS (
                SELECT 1
                FROM unnest(profile."supportedMakes") AS supported(make)
                WHERE lower(btrim(supported.make)) = lower(btrim(${input.vehicleMake}))
              )
          `;
          if (matchingSellers.length) {
            for (const { userId } of matchingSellers) {
              await createInAppNotification(tx, config, {
                userId,
                type: 'NEW_REQUEST',
                title: `Nouvelle demande pour ${input.vehicleMake}`,
                message: 'Une nouvelle demande de pièce correspond à une marque de votre profil vendeur.',
                link: `/seller/requests/${createdRequest.id}`,
              });
            }
          }
        }
        if (input.photoIds.length) {
          const attached = await tx.requestImage.updateMany({
            where: { id: { in: input.photoIds }, clientId, requestId: null }, data: { requestId: createdRequest.id },
          });
          if (attached.count !== input.photoIds.length) throw new Error('REQUEST_PHOTO_CLAIM_FAILED');
        }
        await tx.requestEvent.create({ data: { requestId: createdRequest.id, actorId: clientId, toState: 'PUBLISHED' } });
        await tx.idempotencyRecord.create({
          data: { userId: clientId, scope, key, requestHash, response: { requestId: createdRequest.id }, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
        });
        const full = await tx.marketplaceRequest.findUnique({
          where: { id: createdRequest.id, clientId },
          include: { category: { select: { id: true, name: true } }, images: { select: { id: true, kind: true, originalName: true, mimeType: true, sizeBytes: true } }, _count: { select: { offers: true } } },
        });
        return { conflict: false as const, record: full, created: true as const };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      if ('invalidCategory' in created) { sendError(response, 400, 'INVALID_CATEGORY', 'Select an active category.'); return; }
      if ('invalidGovernorate' in created) { sendError(response, 400, 'INVALID_GOVERNORATE', 'Select an active governorate.'); return; }
      if ('invalidPhotos' in created) { sendError(response, 400, 'INVALID_PHOTOS', 'One or more photos are unavailable.'); return; }
      if ('invalidRegistrationPhoto' in created) { sendError(response, 400, 'REGISTRATION_PHOTO_CONSENT_REQUIRED', 'Share consent is required before attaching a vehicle registration photo.'); return; }
      if (created.conflict) { sendError(response, 409, 'IDEMPOTENCY_CONFLICT', 'This idempotency key was already used for a different request.'); return; }
      if (!created.record) { sendError(response, 409, 'REQUEST_UNAVAILABLE', 'The request could not be created.'); return; }
      response.status('created' in created ? 201 : 200).json({ data: serializeRequest(created.record) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        try {
          const existing = await prisma.idempotencyRecord.findUnique({ where: { userId_scope_key: { userId: clientId, scope, key } } });
          const responseData = existing?.response as { requestId?: string } | null;
          if (existing?.requestHash === requestHash && responseData?.requestId) {
            const prior = await prisma.marketplaceRequest.findUnique({
              where: { id: responseData.requestId, clientId },
              include: { category: { select: { id: true, name: true } }, images: { select: { id: true, kind: true, originalName: true, mimeType: true, sizeBytes: true } }, _count: { select: { offers: true } } },
            });
            if (prior) { response.status(200).json({ data: serializeRequest(prior) }); return; }
          }
          sendError(response, 409, 'IDEMPOTENCY_CONFLICT', 'This idempotency key was already used.');
          return;
        } catch (lookupError) { next(lookupError); return; }
      }
      next(error);
    }
  });

  router.get('/client/requests/:requestId', clientOnly, async (request, response, next) => {
    const prisma = database();
    if (!prisma) { sendError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Requests are temporarily unavailable.'); return; }
    try {
      const requestId = routeId(request);
      const record = await prisma.marketplaceRequest.findFirst({
        where: { id: requestId, clientId: request.auth!.userId },
        include: {
          category: { select: { id: true, name: true } },
          images: { select: { id: true, kind: true, originalName: true, mimeType: true, sizeBytes: true } },
          _count: { select: { offers: true } },
          offers: {
            orderBy: { createdAt: 'desc' },
          },
        },
      });
      if (!record) { sendError(response, 404, 'REQUEST_NOT_FOUND', 'Request was not found.'); return; }
      response.status(200).json({ data: serializeRequest(record) });
    } catch (error) { next(error); }
  });

  router.patch('/client/requests/:requestId', clientOnly, async (request, response, next) => {
    const parsed = requestPatchInput.safeParse(request.body);
    if (!parsed.success) { sendError(response, 400, 'VALIDATION_ERROR', 'Request details are invalid.'); return; }
    const input = parsed.data;
    let requestedMinBudgetMinor: bigint | null | undefined;
    let requestedMaxBudgetMinor: bigint | null | undefined;
    try {
      requestedMinBudgetMinor = requestBudgetToMinor(input.minBudget);
      requestedMaxBudgetMinor = requestBudgetToMinor(input.maxBudget);
    } catch (error) {
      sendError(response, 400, 'INVALID_BUDGET', error instanceof Error ? error.message : 'Budget must be a nonnegative TND amount with at most three decimal places.');
      return;
    }
    if (requestedMinBudgetMinor !== undefined && requestedMaxBudgetMinor !== undefined && requestedMinBudgetMinor !== null && requestedMaxBudgetMinor !== null && requestedMinBudgetMinor > requestedMaxBudgetMinor) {
      sendError(response, 400, 'INVALID_BUDGET', 'Maximum budget must be at least the minimum budget.');
      return;
    }
    const prisma = database();
    if (!prisma) { sendError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Requests are temporarily unavailable.'); return; }
    const id = routeId(request);
    const clientId = request.auth!.userId;
    try {
      const updated = await withSerializableRetry(() => prisma.$transaction(async (tx) => {
        const current = await tx.marketplaceRequest.findFirst({ where: { id, clientId }, include: { _count: { select: { offers: true } } } });
        if (!current) return { kind: 'missing' as const };
        if (current.status !== 'PUBLISHED' || current._count.offers > 0) return { kind: 'conflict' as const };
        const minBudgetMinor = requestedMinBudgetMinor === undefined ? current.minBudgetMinor : requestedMinBudgetMinor;
        const maxBudgetMinor = requestedMaxBudgetMinor === undefined ? current.maxBudgetMinor : requestedMaxBudgetMinor;
        if (minBudgetMinor !== null && maxBudgetMinor !== null && minBudgetMinor > maxBudgetMinor) return { kind: 'invalid-budget' as const };
        if (minBudgetMinor !== null && minBudgetMinor > MAX_REQUEST_BUDGET_MINOR || maxBudgetMinor !== null && maxBudgetMinor > MAX_REQUEST_BUDGET_MINOR) return { kind: 'invalid-budget' as const };
        if ((input.referenceUnavailable ?? current.referenceUnavailable) === false && !(input.oemReference ?? current.oemReference)?.trim()) return { kind: 'invalid-reference' as const };
        const data: Prisma.MarketplaceRequestUncheckedUpdateManyInput = {
          ...(input.partName !== undefined ? { partName: input.partName } : {}),
          ...(input.oemReference !== undefined ? { oemReference: input.oemReference } : {}),
          ...(input.referenceUnavailable !== undefined ? { referenceUnavailable: input.referenceUnavailable } : {}),
          ...(input.brand !== undefined ? { brand: input.brand } : {}),
          ...(input.vehicleMake !== undefined ? { vehicleMake: input.vehicleMake } : {}),
          ...(input.vehicleModel !== undefined ? { vehicleModel: input.vehicleModel } : {}),
          ...(input.vehicleEngine !== undefined ? { vehicleEngine: input.vehicleEngine } : {}),
          ...(input.vehicleYear !== undefined ? { vehicleYear: input.vehicleYear } : {}),
          ...(input.vin !== undefined ? { vin: input.vin } : {}),
          ...(input.condition !== undefined ? { condition: input.condition } : {}),
          ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.deliveryPhone !== undefined ? { deliveryPhone: input.deliveryPhone } : {}),
          ...(input.deliveryMethod !== undefined ? { deliveryMethod: input.deliveryMethod } : {}),
          ...(requestedMinBudgetMinor !== undefined ? { minBudgetMinor: requestedMinBudgetMinor } : {}),
          ...(requestedMaxBudgetMinor !== undefined ? { maxBudgetMinor: requestedMaxBudgetMinor } : {}),
        };
        if (input.category !== undefined) {
          const categoryName = input.category.trim();
          const category = await tx.category.findFirst({ where: { isActive: true, OR: [{ id: categoryName }, { normalizedName: categoryName.toLowerCase() }] }, select: { id: true } });
          if (!category) return { kind: 'invalid-category' as const };
          data.categoryId = category.id;
        }
        if (input.governorate !== undefined) {
          if (input.governorate === null) data.governorateId = null;
          else {
            const governorate = await tx.governorate.findFirst({ where: { isActive: true, OR: [{ name: input.governorate }, { nameLatin: input.governorate }] }, select: { id: true } });
            if (!governorate) return { kind: 'invalid-governorate' as const };
            data.governorateId = governorate.id;
          }
        }
        const result = await tx.marketplaceRequest.updateMany({
          where: { id, clientId, status: 'PUBLISHED', offers: { none: {} } }, data,
        });
        if (result.count !== 1) return { kind: 'conflict' as const };
        const record = await tx.marketplaceRequest.findFirst({ where: { id, clientId }, include: requestInclude });
        return { kind: 'updated' as const, record };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      if (updated.kind === 'missing') { sendError(response, 404, 'REQUEST_NOT_FOUND', 'Request was not found.'); return; }
      if (updated.kind === 'conflict') { sendError(response, 409, 'REQUEST_NOT_EDITABLE', 'Requests can only be edited before offers are submitted.'); return; }
      if (updated.kind === 'invalid-budget') { sendError(response, 400, 'INVALID_BUDGET', 'Maximum budget must be at least the minimum budget.'); return; }
      if (updated.kind === 'invalid-reference') { sendError(response, 400, 'INVALID_REFERENCE', 'Provide an OEM reference or mark it unavailable.'); return; }
      if (updated.kind === 'invalid-category') { sendError(response, 400, 'INVALID_CATEGORY', 'Select an active category.'); return; }
      if (updated.kind === 'invalid-governorate') { sendError(response, 400, 'INVALID_GOVERNORATE', 'Select an active governorate.'); return; }
      if (!updated.record) { sendError(response, 404, 'REQUEST_NOT_FOUND', 'Request was not found.'); return; }
      response.status(200).json({ data: serializeRequest(updated.record) });
    } catch (error) { next(error); }
  });

  router.post('/client/requests/:requestId/cancel', clientOnly, async (request, response, next) => {
    const body = z.object({ reason: z.string().trim().max(500).optional() }).strict().safeParse(request.body ?? {});
    if (!body.success) { sendError(response, 400, 'VALIDATION_ERROR', 'Cancellation details are invalid.'); return; }
    const prisma = database();
    if (!prisma) { sendError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Requests are temporarily unavailable.'); return; }
    const id = routeId(request);
    const clientId = request.auth!.userId;
    try {
      const result = await withSerializableRetry(() => prisma.$transaction(async (tx) => {
        const current = await tx.marketplaceRequest.findFirst({ where: { id, clientId } });
        if (!current) return { kind: 'missing' as const };
        if (!['PUBLISHED', 'OFFERS_RECEIVED'].includes(current.status)) return { kind: 'conflict' as const };
        const changed = await tx.marketplaceRequest.updateMany({
          where: { id, clientId, status: current.status },
          data: { status: 'CANCELLED', cancellationReason: body.data.reason ?? null },
        });
        if (changed.count !== 1) return { kind: 'conflict' as const };
        const pending = await tx.offer.findMany({ where: { requestId: id, status: 'PENDING' }, select: { id: true, sellerId: true, status: true } });
        for (const offer of pending) {
          const offerChanged = await tx.offer.updateMany({ where: { id: offer.id, status: 'PENDING' }, data: { status: 'REJECTED' } });
          if (offerChanged.count !== 1) continue;
          await tx.offerEvent.create({ data: { offerId: offer.id, actorId: clientId, fromState: 'PENDING', toState: 'REJECTED', note: 'Request cancelled by Client.' } });
          await createInAppNotification(tx, config, { userId: offer.sellerId, type: 'REQUEST_CANCELLED', title: 'Demande annulée', message: 'Le client a annulé une demande pour laquelle votre offre était en attente.', link: `/seller/requests/${id}` });
        }
        await tx.requestEvent.create({ data: { requestId: id, actorId: clientId, fromState: current.status, toState: 'CANCELLED', note: body.data.reason ?? null } });
        return { kind: 'cancelled' as const };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      if (result.kind === 'missing') { sendError(response, 404, 'REQUEST_NOT_FOUND', 'Request was not found.'); return; }
      if (result.kind === 'conflict') { sendError(response, 409, 'REQUEST_NOT_CANCELLABLE', 'This request cannot be cancelled in its current state.'); return; }
      response.status(200).json({ data: { id, status: 'CANCELLED', ...(body.data.reason ? { cancellationReason: body.data.reason } : {}) } });
    } catch (error) { next(error); }
  });

  return router;
}
