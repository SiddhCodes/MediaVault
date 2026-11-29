import mongoose from 'mongoose';
import {
  MongoAssetRepository,
  MongoProjectRepository,
  MongoUserRepository,
} from './adapters/mongo/repositories.js';
import { createRedisClient, RedisCacheLockAdapter } from './adapters/redisCacheLock.adapter.js';
import { S3StorageAdapter } from './adapters/s3Storage.adapter.js';
import { SharpProcessorAdapter } from './adapters/sharpProcessor.adapter.js';
import { getEnv } from './config/env.js';
import { createApp } from './http/app.js';
import { createLogger } from './http/middleware/requestLogger.js';
import { AssetService } from './services/asset.service.js';
import { AuthService } from './services/auth.service.js';
import { DeliveryService } from './services/delivery.service.js';
import { ProjectService } from './services/project.service.js';

async function bootstrap(): Promise<void> {
  const env = getEnv();
  const logger = createLogger(env.NODE_ENV);

  await mongoose.connect(env.MONGODB_URI);
  logger.info('Connected to MongoDB');

  const redis = createRedisClient(env.REDIS_URL);
  await redis.ping();
  logger.info('Connected to Redis');

  const storage = new S3StorageAdapter({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    bucket: env.S3_BUCKET,
  });
  const cacheLock = new RedisCacheLockAdapter(redis);
  const imageProcessor = new SharpProcessorAdapter();

  const userRepo = new MongoUserRepository();
  const projectRepo = new MongoProjectRepository();
  const assetRepo = new MongoAssetRepository();

  const masterSecret = env.GOOGLE_CLIENT_SECRET;

  const authService = new AuthService(userRepo, cacheLock, {
    nodeEnv: env.NODE_ENV,
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
    googleCallbackUrl: env.GOOGLE_CALLBACK_URL,
  });
  const projectService = new ProjectService(
    projectRepo,
    cacheLock,
    masterSecret,
    assetRepo,
    storage,
  );
  const assetService = new AssetService(
    assetRepo,
    projectRepo,
    storage,
    cacheLock,
    imageProcessor,
  );
  const deliveryService = new DeliveryService(
    projectRepo,
    storage,
    cacheLock,
    imageProcessor,
    {
      masterSecret,
      limits: {
        maxWidth: env.MAX_IMAGE_WIDTH,
        maxHeight: env.MAX_IMAGE_HEIGHT,
      },
    },
  );

  const app = createApp({
    logger,
    nodeEnv: env.NODE_ENV,
    sessionCookieName: env.SESSION_COOKIE_NAME,
    frontendUrl: env.FRONTEND_URL,
    cacheLock,
    authService,
    projectService,
    assetService,
    deliveryService,
    readinessProbes: {
      checkMongo: async () => {
        if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
          return false;
        }
        await mongoose.connection.db.admin().ping();
        return true;
      },
      checkRedis: async () => {
        const res = await redis.ping();
        return res === 'PONG';
      },
    },
  });

  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'MediaVault API server listening');
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down MediaVault API');

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    await Promise.allSettled([redis.quit(), mongoose.disconnect()]);
    logger.info('Shutdown complete');
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
