import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import type { Logger } from 'pino';
import { parseAllowedOrigins } from '../config/env.js';
import type { CacheLockPort } from '../ports/cacheLock.port.js';
import type { AssetService } from '../services/asset.service.js';
import type { AuthService } from '../services/auth.service.js';
import type { DeliveryService } from '../services/delivery.service.js';
import type { ProjectService } from '../services/project.service.js';
import { requireAssetAccess, requireSession } from './middleware/auth.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { createAssetsRouter } from './routes/assets.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createCdnRouter } from './routes/cdn.routes.js';
import { createOpsRouter, type ReadinessProbes } from './routes/ops.routes.js';
import { createProjectsRouter } from './routes/projects.routes.js';

export interface AppDependencies {
  logger: Logger;
  nodeEnv: 'development' | 'production' | 'test';
  sessionCookieName: string;
  frontendUrl: string;
  cacheLock: CacheLockPort;
  authService: AuthService;
  projectService: ProjectService;
  assetService: AssetService;
  deliveryService: DeliveryService;
  readinessProbes: ReadinessProbes;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const allowedOrigins = new Set(parseAllowedOrigins(deps.frontendUrl));
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (req.path.startsWith('/cdn')) {
      res.setHeader('Access-Control-Allow-Origin', origin || '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Accept, Sec-CH-Viewport-Width, Sec-CH-DPR, Save-Data',
      );
      if (origin) {
        res.setHeader('Vary', 'Origin');
      }
    } else if (origin && allowedOrigins.has(origin.replace(/\/+$/, ''))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Project-Id',
      );
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  });

  app.use(createRequestLogger(deps.logger));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const sessionMiddleware = requireSession(deps.authService, deps.sessionCookieName);
  const assetAccessMiddleware = requireAssetAccess(
    deps.authService,
    deps.projectService,
    deps.sessionCookieName,
  );

  app.use(createOpsRouter(deps.readinessProbes));

  app.use(
    '/v1',
    createRateLimiter({
      cacheLock: deps.cacheLock,
      windowMs: 60_000,
      maxRequests: 120,
      keyPrefix: 'mv:rl:v1',
    }),
  );

  app.use(
    '/v1/auth',
    createAuthRouter({
      authService: deps.authService,
      requireSessionMiddleware: sessionMiddleware,
      sessionCookieName: deps.sessionCookieName,
      frontendUrl: deps.frontendUrl,
      nodeEnv: deps.nodeEnv,
    }),
  );
  app.use('/v1/projects', createProjectsRouter(deps.projectService, sessionMiddleware));
  app.use('/v1/assets', createAssetsRouter(deps.assetService, assetAccessMiddleware));

  app.use('/cdn', createCdnRouter(deps.deliveryService));

  app.use(notFoundHandler);
  app.use(createErrorHandler(deps.logger));

  return app;
}
