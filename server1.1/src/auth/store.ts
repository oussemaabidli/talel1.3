import { PrismaClient, type UserRole } from '@prisma/client';
import { normalizeEmailAddress } from '../domain/email.js';

export type PublicUserRecord = {
  id: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  roles: { role: UserRole }[];
  clientProfile: { name: string; phone: string | null; address: string | null; city: string | null; vehicles?: Array<{ id: string; make: string; model: string; year: number | null; engine: string | null; vin: string | null }> } | null;
  sellerProfile: {
    name: string;
    shopName: string;
    verificationStatus: string;
    description: string;
    address: string | null;
    city: string | null;
    specialties: string[];
  } | null;
};

export interface AuthStore {
  findByEmail(email: string): Promise<(PublicUserRecord & { credential: { passwordHash: string } | null }) | null>;
  createAccount(role: 'CLIENT' | 'SELLER', input: Record<string, unknown>, passwordHash: string): Promise<PublicUserRecord>;
  createSession(userId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  findSession(tokenHash: string, now: Date, application?: 'CLIENT' | 'SELLER' | 'ADMIN'): Promise<PublicUserRecord | null>;
  touchSession?(tokenHash: string, now: Date, application: 'CLIENT' | 'SELLER' | 'ADMIN'): Promise<boolean>;
  revokeSession(tokenHash: string, now: Date): Promise<void>;
  revokeAllSessionsForToken?(tokenHash: string, now: Date): Promise<void>;
}

const publicUserInclude = {
  roles: { select: { role: true } },
  clientProfile: { select: { name: true, phone: true, address: true, city: true, vehicles: { orderBy: { createdAt: 'asc' as const } } } },
  sellerProfile: { select: { name: true, shopName: true, verificationStatus: true, description: true, address: true, city: true, specialties: true } },
} as const;

export class PrismaAuthStore implements AuthStore {
  constructor(private readonly prisma: PrismaClient, private readonly inactivityDays = 30, private readonly absoluteDays = 90) {}

  findByEmail(email: string) {
    return this.prisma.user.findUnique({
      where: { emailNormalized: normalizeEmailAddress(email) },
      include: { ...publicUserInclude, credential: { select: { passwordHash: true } } },
    });
  }

  async createAccount(role: 'CLIENT' | 'SELLER', input: Record<string, unknown>, passwordHash: string) {
    const email = String(input.email);
    const user = await this.prisma.$transaction(async (tx) => {
      if (role === 'CLIENT') {
        return tx.user.create({
          data: {
            email: email.trim(), emailNormalized: normalizeEmailAddress(email), phone: (input.phone as string | undefined) ?? null,
            roles: { create: { role: 'CLIENT' } }, credential: { create: { passwordHash } },
            clientProfile: { create: { name: String(input.name).trim(), phone: (input.phone as string | undefined) ?? null } },
          }, include: publicUserInclude,
        });
      }
      const governorateName = typeof input.governorate === 'string' ? input.governorate.trim() : '';
      const governorate = governorateName
        ? await tx.governorate.findFirst({ where: { isActive: true, OR: [{ name: governorateName }, { nameLatin: governorateName }] }, select: { id: true } })
        : null;
      return tx.user.create({
        data: {
          email: email.trim(), emailNormalized: normalizeEmailAddress(email), phone: (input.phone as string | undefined) ?? null,
          roles: { create: { role: 'SELLER' } }, credential: { create: { passwordHash } },
          sellerProfile: { create: {
            name: String(input.name).trim(), shopName: String(input.shopName).trim(),
            verificationStatus: 'APPROVED',
            ...(typeof input.legalName === 'string' ? { legalName: input.legalName.trim() } : {}),
            ...(typeof input.commercialName === 'string' ? { commercialName: input.commercialName.trim() } : {}),
            ...(typeof input.legalForm === 'string' ? { legalForm: input.legalForm.trim() } : {}),
            ...(typeof input.rneNumber === 'string' ? { rneNumber: input.rneNumber.trim() } : {}),
            ...(typeof input.taxIdentifier === 'string' ? { taxIdentifier: input.taxIdentifier.trim() } : {}),
            ...(typeof input.address === 'string' ? { address: input.address.trim() } : {}),
            ...(typeof input.city === 'string' ? { city: input.city.trim() } : {}),
            ...(governorate ? { governorateId: governorate.id } : {}),
            ...(typeof input.postalCode === 'string' ? { postalCode: input.postalCode.trim() } : {}),
            ...(typeof input.businessPhone === 'string' ? { businessPhone: input.businessPhone.trim() } : {}),
            ...(typeof input.businessEmail === 'string' ? { businessEmail: input.businessEmail.trim() } : {}),
            ...(typeof input.website === 'string' ? { website: input.website.trim() } : {}),
            ...(typeof input.productsSold === 'string' ? { productsSold: input.productsSold.trim() } : {}),
            ...(typeof input.salesType === 'string' ? { salesType: input.salesType.trim() } : {}),
            ...(typeof input.locationType === 'string' ? { locationType: input.locationType.trim() } : {}),
            ...(typeof input.experienceYears === 'number' ? { experienceYears: input.experienceYears } : {}),
            ...(typeof input.businessHours === 'string' ? { businessHours: input.businessHours.trim() } : {}),
            ...(Array.isArray(input.supportedMakes) ? { supportedMakes: input.supportedMakes as string[] } : {}),
            ...(Array.isArray(input.specialties) || Array.isArray(input.categories)
              ? { specialties: (Array.isArray(input.specialties) ? input.specialties : input.categories) as string[] }
              : {}),
            ...(Array.isArray(input.paymentTerms) ? { paymentTerms: input.paymentTerms as string[] } : {}),
            ...(typeof input.description === 'string' ? { description: input.description.trim() } : {}),
          } },
        }, include: publicUserInclude,
      });
    });
    return user;
  }

  async createSession(userId: string, tokenHash: string, expiresAt: Date) {
    await this.prisma.session.create({ data: { userId, tokenHash, expiresAt } });
  }

  async findSession(tokenHash: string, now: Date, application?: 'CLIENT' | 'SELLER' | 'ADMIN') {
    const session = await this.prisma.session.findFirst({
      where: {
        tokenHash, revokedAt: null, expiresAt: { gt: now }, OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }],
        ...(application ? { application } : {}),
        user: { isActive: true, identityStatus: 'ACTIVE' },
        ...(application ? { ssoSession: { revokedAt: null, expiresAt: { gt: now }, OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }], lastActivityAt: { gt: new Date(now.getTime() - this.inactivityDays * 86_400_000) } } } : {}),
      },
      include: { user: { include: publicUserInclude }, ssoSession: { select: { createdAt: true, absoluteExpiresAt: true } } },
    });
    return session?.user ?? null;
  }

  async touchSession(tokenHash: string, now: Date, application: 'CLIENT' | 'SELLER' | 'ADMIN') {
    const session = await this.prisma.session.findFirst({
      where: {
        tokenHash, application, revokedAt: null, expiresAt: { gt: now },
        OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }],
        user: { isActive: true, identityStatus: 'ACTIVE' },
        ssoSession: {
          revokedAt: null, expiresAt: { gt: now },
          OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }],
          lastActivityAt: { gt: new Date(now.getTime() - this.inactivityDays * 86_400_000) },
        },
      },
      select: {
        id: true, userId: true, ssoSessionId: true, createdAt: true, absoluteExpiresAt: true,
        ssoSession: { select: { createdAt: true, absoluteExpiresAt: true } },
      },
    });
    if (!session?.ssoSessionId || !session.ssoSession) return false;
    const absoluteExpiresAt = session.absoluteExpiresAt ?? new Date(session.createdAt.getTime() + this.absoluteDays * 86_400_000);
    const ssoAbsoluteExpiresAt = session.ssoSession.absoluteExpiresAt ?? new Date(session.ssoSession.createdAt.getTime() + this.absoluteDays * 86_400_000);
    const expiresAt = new Date(Math.min(absoluteExpiresAt.getTime(), ssoAbsoluteExpiresAt.getTime(), now.getTime() + this.inactivityDays * 86_400_000));
    if (expiresAt <= now) return false;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const touchedSso = await tx.ssoSession.updateMany({
          where: {
            id: session.ssoSessionId!, userId: session.userId, revokedAt: null, expiresAt: { gt: now },
            OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }],
            lastActivityAt: { gt: new Date(now.getTime() - this.inactivityDays * 86_400_000) },
            user: { isActive: true, identityStatus: 'ACTIVE' },
          },
          data: { lastActivityAt: now, expiresAt },
        });
        if (!touchedSso.count) return false;
        const touchedApp = await tx.session.updateMany({
          where: {
            id: session.id, userId: session.userId, ssoSessionId: session.ssoSessionId,
            tokenHash, application, revokedAt: null, expiresAt: { gt: now },
            OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }],
            user: { isActive: true, identityStatus: 'ACTIVE' },
          },
          data: { lastActivityAt: now, expiresAt },
        });
        if (!touchedApp.count) throw new Error('SESSION_ACTIVITY_REJECTED');
        return true;
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'SESSION_ACTIVITY_REJECTED') return false;
      throw error;
    }
  }

  async revokeSession(tokenHash: string, now: Date) {
    await this.prisma.session.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt: now } });
  }

  async revokeAllSessionsForToken(tokenHash: string, now: Date) {
    const session = await this.prisma.session.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: now } },
      select: { userId: true },
    });
    const ssoSession = session ? null : await this.prisma.ssoSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: now } },
      select: { userId: true },
    });
    const userId = session?.userId ?? ssoSession?.userId;
    if (!userId) {
      await this.revokeSession(tokenHash, now);
      return;
    }
    await this.prisma.$transaction(async (tx) => {
      const appSessions = await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
      const ssoSessions = await tx.ssoSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
      const count = appSessions.count + ssoSessions.count;
      if (count > 0) {
        await tx.auditEvent.create({
          data: {
            actorId: userId,
            action: 'GLOBAL_LOGOUT',
            entityType: 'User',
            entityId: userId,
            details: { sessionsRevoked: count },
          },
        });
      }
    });
  }
}
