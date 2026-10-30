import { Prisma, PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { requireAnyRole, requireRole } from '../auth/authorize.js';
import type { AuthStore } from '../auth/store.js';
import { getPrismaClient } from '../db/prisma.js';

function fail(response: import('express').Response, status: number, code: string, message: string) { response.status(status).json({ error: { code, message } }); }
function id(request: import('express').Request, key: string) { const value = request.params[key]; return Array.isArray(value) ? value[0] ?? '' : value ?? ''; }
function supportMessageDto<T extends { sender?: { roles?: Array<{ role: string }> } | null }>(message: T) {
  if (!message.sender) return message;
  const { roles = [], ...sender } = message.sender;
  return { ...message, sender: { ...sender, role: roles.some(({ role }) => role === 'HOST') ? 'HOST' : 'CLIENT' } };
}
async function serializable<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try { return await operation(); }
    catch (caught) {
      if (caught instanceof Prisma.PrismaClientKnownRequestError && caught.code === 'P2034' && attempt < 2) continue;
      throw caught;
    }
  }
  throw new Error('Serializable transaction retry limit reached.');
}

export function createCommunicationRouter(config: AppConfig, dependencies: { authStore?: AuthStore; prisma?: PrismaClient } = {}) {
  const router = Router();
  const authenticated = requireAnyRole(config, ['CLIENT', 'SELLER', 'HOST'], { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const clientOnly = requireRole(config, 'CLIENT', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const hostOnly = requireRole(config, 'HOST', { ...(dependencies.authStore ? { store: dependencies.authStore } : {}) });
  const db = () => dependencies.prisma ?? (config.DATABASE_URL ? getPrismaClient(config.DATABASE_URL) : null);

  router.get('/conversations', authenticated, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Conversations are temporarily unavailable.'); return; }
    const page = request.query.page === undefined ? 1 : Number(request.query.page);
    const limit = request.query.limit === undefined ? 20 : Number(request.query.limit);
    if (!Number.isInteger(page) || page < 1 || page > 1_000_000 || !Number.isInteger(limit) || limit < 1 || limit > 100) { fail(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.'); return; }
    try {
      const where = { participants: { some: { userId: request.auth!.userId } } };
      const [items, total] = await Promise.all([
        prisma.conversation.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { participants: { select: { userId: true } }, messages: { take: 1, orderBy: { createdAt: 'desc' } } } }),
        prisma.conversation.count({ where }),
      ]);
      const data = request.query.page === undefined ? items : { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
      response.status(200).json({ data });
    } catch (caught) { next(caught); }
  });

  router.get('/conversations/:conversationId/messages', authenticated, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Messages are temporarily unavailable.'); return; }
    const conversationId = id(request, 'conversationId');
    const page = request.query.page === undefined ? 1 : Number(request.query.page);
    const limit = request.query.limit === undefined ? 50 : Number(request.query.limit);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) { fail(response, 400, 'VALIDATION_ERROR', 'Pagination values are invalid.'); return; }
    try {
      const conversation = await prisma.conversation.findFirst({ where: { id: conversationId, participants: { some: { userId: request.auth!.userId } } }, select: { id: true } });
      if (!conversation) { fail(response, 404, 'CONVERSATION_NOT_FOUND', 'Conversation was not found.'); return; }
      const [items, total] = await Promise.all([
        prisma.message.findMany({ where: { conversationId }, orderBy: { createdAt: 'asc' }, skip: (page - 1) * limit, take: limit, include: { sender: { select: { id: true, clientProfile: { select: { name: true } }, sellerProfile: { select: { name: true, shopName: true } } } } } }),
        prisma.message.count({ where: { conversationId } }),
      ]);
      const data = request.query.page === undefined ? items : { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
      response.status(200).json({ data });
    } catch (caught) { next(caught); }
  });

  router.post('/conversations/:conversationId/messages', authenticated, async (request, response, next) => {
    const parsed = z.object({ body: z.string().trim().min(1).max(5000) }).strict().safeParse(request.body);
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Message text is invalid.'); return; }
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Messages are temporarily unavailable.'); return; }
    const conversationId = id(request, 'conversationId');
    try {
      const created = await prisma.$transaction(async (tx) => {
        const conversation = await tx.conversation.findFirst({ where: { id: conversationId, participants: { some: { userId: request.auth!.userId } } }, include: { participants: { select: { userId: true } } } });
        if (!conversation) return null;
        const message = await tx.message.create({ data: { conversationId, senderId: request.auth!.userId, body: parsed.data.body } });
        for (const participant of conversation.participants) {
          if (participant.userId !== request.auth!.userId) await tx.notification.create({ data: { userId: participant.userId, type: 'MESSAGE_RECEIVED', title: 'New message', message: 'You received a new message.', link: `/conversations/${conversationId}` } });
        }
        return message;
      });
      if (!created) { fail(response, 404, 'CONVERSATION_NOT_FOUND', 'Conversation was not found.'); return; }
      response.status(201).json({ data: created });
    } catch (caught) { next(caught); }
  });

  router.get('/notifications', authenticated, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Notifications are temporarily unavailable.'); return; }
    try {
      const rows = await prisma.notification.findMany({ where: { userId: request.auth!.userId }, orderBy: { createdAt: 'desc' }, take: 100 });
      response.status(200).json({ data: rows.map((row) => ({ ...row, isRead: row.readAt !== null })) });
    } catch (caught) { next(caught); }
  });

  router.patch('/notifications/:notificationId/read', authenticated, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Notifications are temporarily unavailable.'); return; }
    const notificationId = id(request, 'notificationId');
    try {
      const changed = await prisma.notification.updateMany({ where: { id: notificationId, userId: request.auth!.userId }, data: { readAt: new Date() } });
      if (!changed.count) { fail(response, 404, 'NOTIFICATION_NOT_FOUND', 'Notification was not found.'); return; }
      response.status(200).json({ data: { id: notificationId, read: true } });
    } catch (caught) { next(caught); }
  });

  router.patch('/notifications/read-all', authenticated, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Notifications are temporarily unavailable.'); return; }
    try {
      const changed = await prisma.notification.updateMany({
        where: { userId: request.auth!.userId, readAt: null },
        data: { readAt: new Date() },
      });
      response.status(200).json({ data: { updated: changed.count } });
    } catch (caught) { next(caught); }
  });

  router.get('/client/support/conversation', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Support is temporarily unavailable.'); return; }
    try {
      const supportCase = await prisma.supportCase.findFirst({ where: { clientId: request.auth!.userId }, include: { conversation: { select: { id: true, type: true, createdAt: true } } } });
      response.status(200).json({ data: supportCase?.conversation ?? null });
    } catch (caught) { next(caught); }
  });

  router.post('/client/support/conversation', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Support is temporarily unavailable.'); return; }
    try {
      const conversation = await serializable(() => prisma.$transaction(async (tx) => {
        const existing = await tx.supportCase.findFirst({ where: { clientId: request.auth!.userId }, select: { conversation: { select: { id: true, type: true, createdAt: true } } } });
        if (existing) return existing.conversation;
        return tx.conversation.create({ data: { type: 'SUPPORT', participants: { create: { userId: request.auth!.userId } }, supportCase: { create: { clientId: request.auth!.userId } } }, select: { id: true, type: true, createdAt: true } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      response.status(201).json({ data: conversation });
    } catch (caught) { next(caught); }
  });

  router.get('/client/support/conversation/messages', clientOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Support messages are temporarily unavailable.'); return; }
    try {
      const supportCase = await prisma.supportCase.findFirst({ where: { clientId: request.auth!.userId }, select: { conversationId: true } });
      if (!supportCase) { response.status(200).json({ data: [] }); return; }
      const messages = await prisma.message.findMany({ where: { conversationId: supportCase.conversationId }, orderBy: { createdAt: 'asc' }, take: 500, include: { sender: { select: { id: true, email: true, roles: { select: { role: true } }, clientProfile: { select: { name: true } } } } } });
      response.status(200).json({ data: messages.map(supportMessageDto) });
    } catch (caught) { next(caught); }
  });

  router.post('/client/support/conversation/messages', clientOnly, async (request, response, next) => {
    const parsed = z.object({ body: z.string().trim().min(1).max(5000) }).strict().safeParse(request.body);
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Message text is invalid.'); return; }
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Support messages are temporarily unavailable.'); return; }
    try {
      const created = await prisma.$transaction(async (tx) => {
        const supportCase = await tx.supportCase.findFirst({ where: { clientId: request.auth!.userId }, include: { conversation: { include: { participants: { select: { userId: true } } } } } });
        if (!supportCase) return null;
        const message = await tx.message.create({ data: { conversationId: supportCase.conversationId, senderId: request.auth!.userId, body: parsed.data.body }, include: { sender: { select: { id: true, email: true, roles: { select: { role: true } }, clientProfile: { select: { name: true } } } } } });
        const hosts = await tx.user.findMany({ where: { isActive: true, roles: { some: { role: 'HOST' } } }, select: { id: true } });
        for (const host of hosts) await tx.notification.create({ data: { userId: host.id, type: 'SUPPORT_MESSAGE', title: 'New support message', message: 'A Client sent a support message.', link: `/host/support/conversations/${supportCase.conversationId}` } });
        return message;
      });
      if (!created) { fail(response, 404, 'SUPPORT_CONVERSATION_NOT_FOUND', 'Support conversation was not found.'); return; }
      response.status(201).json({ data: supportMessageDto(created) });
    } catch (caught) { next(caught); }
  });

  router.get('/host/support/conversations', hostOnly, async (_request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Support is temporarily unavailable.'); return; }
    try {
      const items = await prisma.supportCase.findMany({ orderBy: { updatedAt: 'desc' }, take: 100, include: { client: { select: { id: true, email: true, clientProfile: { select: { name: true } } } }, conversation: { include: { messages: { orderBy: { createdAt: 'desc' }, take: 1, include: { sender: { select: { roles: { select: { role: true } } } } } }, _count: { select: { messages: true } } } } } });
      response.status(200).json({ data: items.map(({ client, conversation, ...item }) => ({ ...item, id: conversation.id, createdAt: conversation.createdAt, supportClient: client, messages: conversation.messages.slice().reverse().map(supportMessageDto), _count: conversation._count })) });
    } catch (caught) { next(caught); }
  });

  router.get('/host/support/conversations/:conversationId/messages', hostOnly, async (request, response, next) => {
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Support messages are temporarily unavailable.'); return; }
    try {
      const conversationId = id(request, 'conversationId');
      const supportCase = await prisma.supportCase.findUnique({ where: { conversationId }, select: { conversationId: true } });
      if (!supportCase) { fail(response, 404, 'SUPPORT_CONVERSATION_NOT_FOUND', 'Support conversation was not found.'); return; }
      const messages = await prisma.message.findMany({ where: { conversationId }, orderBy: { createdAt: 'asc' }, take: 500, include: { sender: { select: { id: true, email: true, roles: { select: { role: true } }, clientProfile: { select: { name: true } } } } } });
      response.status(200).json({ data: messages.map(supportMessageDto) });
    } catch (caught) { next(caught); }
  });

  router.post('/host/support/conversations/:conversationId/messages', hostOnly, async (request, response, next) => {
    const parsed = z.object({ body: z.string().trim().min(1).max(5000) }).strict().safeParse(request.body);
    if (!parsed.success) { fail(response, 400, 'VALIDATION_ERROR', 'Message text is invalid.'); return; }
    const prisma = db();
    if (!prisma) { fail(response, 503, 'DATABASE_NOT_CONFIGURED', 'Support messages are temporarily unavailable.'); return; }
    try {
      const conversationId = id(request, 'conversationId');
      const message = await prisma.$transaction(async (tx) => {
        const supportCase = await tx.supportCase.findUnique({ where: { conversationId }, select: { clientId: true } });
        if (!supportCase) return null;
        const created = await tx.message.create({ data: { conversationId, senderId: request.auth!.userId, body: parsed.data.body }, include: { sender: { select: { id: true, email: true, roles: { select: { role: true } }, clientProfile: { select: { name: true } } } } } });
        await tx.notification.create({ data: { userId: supportCase.clientId, type: 'SUPPORT_REPLY', title: 'Support replied', message: 'A Host replied to your support conversation.', link: '/client/support' } });
        return created;
      });
      if (!message) { fail(response, 404, 'SUPPORT_CONVERSATION_NOT_FOUND', 'Support conversation was not found.'); return; }
      response.status(201).json({ data: supportMessageDto(message) });
    } catch (caught) { next(caught); }
  });
  return router;
}
