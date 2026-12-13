import type { PrismaClient } from '@prisma/client';

export async function runPendingRegistrationExpiryCycle(prisma: PrismaClient, now = new Date()) {
  const expired = await prisma.user.findMany({
    where: { identityStatus: 'PENDING_VERIFICATION', pendingExpiresAt: { lte: now } },
    orderBy: { pendingExpiresAt: 'asc' }, take: 100, select: { id: true },
  });
  let expiredCount = 0;
  for (const { id } of expired) {
    const changed = await prisma.$transaction(async (tx) => {
      const closed = await tx.user.updateMany({ where: { id, identityStatus: 'PENDING_VERIFICATION', pendingExpiresAt: { lte: now } }, data: {
        identityStatus: 'CLOSED', isActive: false, closedAt: now, pendingExpiresAt: null,
        email: `expired-${id}@expired.invalid`, emailNormalized: `expired-${id}@expired.invalid`, phone: null, phoneNormalized: null,
      } });
      if (!closed.count) return false;
      await tx.clientProfile.updateMany({ where: { userId: id }, data: { name: 'Expired registration', phone: null, address: null, city: null } });
      await tx.sellerProfile.updateMany({ where: { userId: id }, data: {
        name: 'Expired registration', shopName: 'Expired application', legalName: null, commercialName: null,
        rneNumber: null, taxIdentifier: null, address: null, city: null, businessPhone: null,
        businessEmail: null, website: null, description: '', governorateId: null, postalCode: null,
        productsSold: null, salesType: null, locationType: null, experienceYears: null,
        businessHours: null, supportedMakes: [], specialties: [], paymentTerms: [],
      } });
      await tx.userCredential.deleteMany({ where: { userId: id } });
      await tx.passwordHistory.deleteMany({ where: { userId: id } });
      const challenges = await tx.authChallenge.findMany({ where: { userId: id, status: { in: ['CREATED', 'SENT', 'DELIVERY_FAILED'] } }, select: { id: true } });
      if (challenges.length) {
        const ids = challenges.map(({ id: challengeId }) => challengeId);
        await tx.authChallenge.updateMany({ where: { id: { in: ids }, status: { in: ['CREATED', 'SENT', 'DELIVERY_FAILED'] } }, data: { status: 'EXPIRED' } });
        await tx.notificationOutbox.updateMany({ where: { challengeId: { in: ids }, status: { in: ['PENDING', 'PROCESSING'] } }, data: { status: 'FAILED', processingAt: null, lastError: 'CHALLENGE_EXPIRED' } });
      }
      await tx.auditEvent.create({ data: { action: 'PENDING_REGISTRATION_EXPIRED', entityType: 'User', entityId: id, details: { reason: 'CONTACT_VERIFICATION_TIMEOUT' } } });
      return true;
    });
    if (changed) expiredCount += 1;
  }

  const closedReadyForRelease = await prisma.user.findMany({ where: {
    identityStatus: 'CLOSED',
    OR: [
      { emailReservedUntil: { lte: now } },
      { phoneReservedUntil: { lte: now } },
    ],
  }, orderBy: { closedAt: 'asc' }, take: 100, select: { id: true, emailReservedUntil: true, phoneReservedUntil: true } });
  let releasedCount = 0;
  for (const user of closedReadyForRelease) {
    const releaseEmail = Boolean(user.emailReservedUntil && user.emailReservedUntil <= now);
    const releasePhone = Boolean(user.phoneReservedUntil && user.phoneReservedUntil <= now);
    const changed = await prisma.$transaction(async (tx) => {
      const released = await tx.user.updateMany({ where: { id: user.id, identityStatus: 'CLOSED', ...(releaseEmail ? { emailReservedUntil: { lte: now } } : {}), ...(releasePhone ? { phoneReservedUntil: { lte: now } } : {}) }, data: {
        ...(releaseEmail ? { email: `closed-${user.id}@closed.invalid`, emailNormalized: `closed-${user.id}@closed.invalid`, emailVerifiedAt: null, emailReservedUntil: null } : {}),
        ...(releasePhone ? { phone: null, phoneNormalized: null, phoneVerifiedAt: null, phoneReservedUntil: null } : {}),
      } });
      if (!released.count) return false;
      if (releasePhone) await tx.clientProfile.updateMany({ where: { userId: user.id }, data: { phone: null } });
      await tx.auditEvent.create({ data: { action: 'CLOSED_ACCOUNT_IDENTIFIERS_RELEASED', entityType: 'User', entityId: user.id, details: { email: releaseEmail, phone: releasePhone } } });
      return true;
    });
    if (changed) releasedCount += 1;
  }
  await prisma.reservedIdentifier.deleteMany({ where: { releaseAt: { lte: now } } });
  return { expiredCount, releasedCount };
}

export function startPendingRegistrationExpiryWorker(prisma: PrismaClient, onError: (error: unknown) => void, intervalMs = 60_000) {
  let stopped = false;
  let running = false;
  const tick = async () => {
    if (stopped || running) return;
    running = true;
    try { await runPendingRegistrationExpiryCycle(prisma); }
    catch (error) { onError(error); }
    finally { running = false; }
  };
  const timer = setInterval(() => { void tick(); }, intervalMs);
  timer.unref();
  void tick();
  return () => { stopped = true; clearInterval(timer); };
}
