import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { AppConfig } from './config/env.js';
import { createErrorHandler } from './http/middleware/error-handler.js';
import { notFoundHandler } from './http/middleware/not-found.js';
import { createLogger } from './observability/logger.js';
import { createHealthRouter } from './health/routes.js';
import { createAuthRouter } from './auth/routes.js';
import { createCentralAuthRouter } from './auth/central-routes.js';
import { createRequireTrustedOrigin } from './http/middleware/require-origin.js';
import { createProfileRouter } from './marketplace/profile-routes.js';
import { createRequestRouter } from './marketplace/request-routes.js';
import { createOfferRouter } from './marketplace/offer-routes.js';
import { createOrderRouter } from './marketplace/order-routes.js';
import { createCommunicationRouter } from './marketplace/communication-routes.js';
import { createAdminRouter } from './marketplace/admin-routes.js';
import { createSellerDocumentRouter } from './marketplace/seller-document-routes.js';
import { createSellerBusinessRouter } from './marketplace/seller-business-routes.js';
import { requireRole } from './auth/authorize.js';
import { createRequestImageRouter } from './marketplace/request-image-routes.js';
import { createHostCompatRouter } from './marketplace/host-compat-routes.js';

export function createApp(config: AppConfig) {
  const app = express();
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  const logger = createLogger(config);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.allowedOrigins.includes(origin)) callback(null, true);
      else callback(new Error('ORIGIN_NOT_ALLOWED'));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    optionsSuccessStatus: 204,
  }));
  app.use(express.json({ limit: '256kb', strict: true }));
  app.use((request, response, next) => {
    const startedAt = Date.now();
    response.on('finish', () => {
      logger.info('HTTP request', {
        method: request.method,
        status: response.statusCode,
        durationMs: Date.now() - startedAt,
      });
    });
    next();
  });
  app.use(createHealthRouter(config.DATABASE_URL));
  app.use('/api/v1', createRequireTrustedOrigin(config.allowedOrigins), createAuthRouter(config), createCentralAuthRouter(config), createProfileRouter(config), createRequestRouter(config), createOfferRouter(config), createOrderRouter(config), createCommunicationRouter(config), createSellerDocumentRouter(config), createRequestImageRouter(config), createSellerBusinessRouter(config), createAdminRouter(config), createHostCompatRouter(config));
  // The Client and Seller portals use role-prefixed conversation/notification URLs.
  // Keep those contracts while applying an explicit namespace role check.
  app.use('/api/v1/client', requireRole(config, 'CLIENT'), createCommunicationRouter(config));
  app.use('/api/v1/seller', requireRole(config, 'SELLER'), createCommunicationRouter(config));
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger, config.NODE_ENV === 'production'));
  return app;
}
