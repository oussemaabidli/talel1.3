import { Router, type RequestHandler } from 'express';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { requireRole } from '../auth/authorize.js';
import { canonicalSellerVerificationState } from '../domain/seller-verification.js';
import type { AuthStore } from '../auth/store.js';

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).nullable().optional();
const vinText = z.string().trim().toUpperCase().regex(/^[A-HJ-NPR-Z0-9]{17}$/, 'VIN must contain 17 letters or numbers and cannot include I, O, or Q.');
const clientProfileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  phone: optionalText(40),
  address: optionalText(500),
  city: optionalText(120),
  vehicles: z.array(z.object({
    make: z.string().trim().min(1).max(80),
    model: z.string().trim().min(1).max(120),
    year: z.number().int().min(1900).max(2100).nullable().optional(),
    engine: optionalText(120),
    vin: vinText.nullable().optional(),
  }).strict()).max(20).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.');

const sellerProfileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  shopName: z.string().trim().min(1).max(160).optional(),
  legalName: optionalText(200),
  commercialName: optionalText(200),
  legalForm: optionalText(80),
  rneNumber: optionalText(100),
  taxIdentifier: optionalText(100),
  address: optionalText(500),
  city: optionalText(120),
  governorateId: optionalText(80),
  postalCode: optionalText(30),
  businessPhone: optionalText(40),
  businessEmail: z.string().trim().email().max(254).nullable().optional(),
  website: z.string().trim().url().max(500).nullable().optional(),
  productsSold: optionalText(500),
  salesType: optionalText(100),
  locationType: optionalText(100),
  experienceYears: z.number().int().min(0).max(100).nullable().optional(),
  businessHours: optionalText(500),
  supportedMakes: z.array(z.string().trim().min(1).max(80)).max(200).refine((makes) => new Set(makes).size === makes.length, 'Supported makes must be unique.').optional(),
  specialties: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  paymentTerms: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  description: text(5000).optional(),
  categoryIds: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  phone: optionalText(40),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.');

function respondError(response: import('express').Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

export function createProfileRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient } = {}) {
  const router = Router();
  const clientOnly = requireRole(config, 'CLIENT', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const sellerOnly = requireRole(config, 'SELLER', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const getDatabase = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);

  const clientProfile: RequestHandler = async (request, response, next) => {
    const prisma = getDatabase();
    if (!prisma) {
      respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Profile data is temporarily unavailable.');
      return;
    }
    try {
      const profile = await prisma.clientProfile.findUnique({
        where: { userId: request.auth!.userId },
        include: { vehicles: { orderBy: { createdAt: 'asc' } } },
      });
      if (!profile) {
        respondError(response, 404, 'PROFILE_NOT_FOUND', 'Profile was not found.');
        return;
      }
      response.status(200).json({ data: profile });
    } catch (error) { next(error); }
  };
  router.get('/client/profile', clientOnly, clientProfile);

  router.patch('/client/profile', clientOnly, async (request, response, next) => {
    const parsed = clientProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      respondError(response, 400, 'VALIDATION_ERROR', 'Profile details are invalid.');
      return;
    }
    const prisma = getDatabase();
    if (!prisma) {
      respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Profile data is temporarily unavailable.');
      return;
    }
    const { vehicles, phone, ...profileFields } = parsed.data;
    const userId = request.auth!.userId;
    try {
      const profile = await prisma.$transaction(async (tx) => {
        const profileData = { ...profileFields, ...(phone !== undefined ? { phone } : {}) };
        if (Object.keys(profileData).length) await tx.clientProfile.update({ where: { userId }, data: profileData });
        if (phone !== undefined) await tx.user.update({ where: { id: userId }, data: { phone } });
        if (vehicles !== undefined) {
          await tx.clientVehicle.deleteMany({ where: { clientId: userId } });
          if (vehicles.length) await tx.clientVehicle.createMany({
            data: vehicles.map((vehicle) => ({ ...vehicle, clientId: userId })),
          });
        }
        return tx.clientProfile.findUnique({
          where: { userId },
          include: { vehicles: { orderBy: { createdAt: 'asc' } } },
        });
      });
      if (!profile) {
        respondError(response, 404, 'PROFILE_NOT_FOUND', 'Profile was not found.');
        return;
      }
      response.status(200).json({ data: profile });
    } catch (error) { next(error); }
  });

  router.get('/client/categories', clientOnly, async (_request, response, next) => {
    const prisma = getDatabase();
    if (!prisma) {
      respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Reference data is temporarily unavailable.');
      return;
    }
    try {
      const categories = await prisma.category.findMany({
        where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, description: true, icon: true },
      });
      response.status(200).json({ data: categories });
    } catch (error) { next(error); }
  });

  router.get('/client/governorates', clientOnly, async (_request, response, next) => {
    const prisma = getDatabase();
    if (!prisma) {
      respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Reference data is temporarily unavailable.');
      return;
    }
    try {
      const governorates = await prisma.governorate.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { name: true } });
      response.status(200).json({ data: governorates.map(({ name: governorate }) => governorate) });
    } catch (error) { next(error); }
  });

  router.get('/seller/profile', sellerOnly, async (request, response, next) => {
    const prisma = getDatabase();
    if (!prisma) {
      respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Profile data is temporarily unavailable.');
      return;
    }
    try {
      const profile = await prisma.sellerProfile.findUnique({
        where: { userId: request.auth!.userId },
        include: { categoryLinks: { include: { category: { select: { id: true, name: true } } } }, user: { select: { email: true, phone: true } } },
      });
      if (!profile) {
        respondError(response, 404, 'PROFILE_NOT_FOUND', 'Profile was not found.');
        return;
      }
      response.status(200).json({ data: { ...profile, verificationStatus: canonicalSellerVerificationState(profile.verificationStatus).toLowerCase() } });
    } catch (error) { next(error); }
  });

  router.patch('/seller/profile', sellerOnly, async (request, response, next) => {
    const parsed = sellerProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      respondError(response, 400, 'VALIDATION_ERROR', 'Profile details are invalid.');
      return;
    }
    const prisma = getDatabase();
    if (!prisma) {
      respondError(response, 503, 'DATABASE_NOT_CONFIGURED', 'Profile data is temporarily unavailable.');
      return;
    }
    const { categoryIds, phone, ...profileFields } = parsed.data;
    const userId = request.auth!.userId;
    try {
      const profile = await prisma.$transaction(async (tx) => {
        if (categoryIds !== undefined) {
          const categories = await tx.category.findMany({ where: { id: { in: categoryIds }, isActive: true }, select: { id: true } });
          if (categories.length !== new Set(categoryIds).size) return null;
          await tx.sellerCategory.deleteMany({ where: { sellerId: userId } });
          if (categoryIds.length) await tx.sellerCategory.createMany({ data: [...new Set(categoryIds)].map((categoryId) => ({ sellerId: userId, categoryId })) });
        }
        if (phone !== undefined) await tx.user.update({ where: { id: userId }, data: { phone } });
        if (Object.keys(profileFields).length) await tx.sellerProfile.update({ where: { userId }, data: profileFields });
        return tx.sellerProfile.findUnique({
          where: { userId },
          include: { categoryLinks: { include: { category: { select: { id: true, name: true } } } }, user: { select: { email: true, phone: true } } },
        });
      });
      if (!profile) {
        respondError(response, 400, 'INVALID_CATEGORIES', 'One or more selected categories are unavailable.');
        return;
      }
      response.status(200).json({ data: { ...profile, verificationStatus: canonicalSellerVerificationState(profile.verificationStatus).toLowerCase() } });
    } catch (error) { next(error); }
  });

  return router;
}
