import http from 'node:http';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { getPrimaryFrontendUrl, parseAllowedOrigins, parseEnv } from '../../src/config/env.js';
import { createApp } from '../../src/http/app.js';
import type { CacheLockPort } from '../../src/ports/cacheLock.port.js';
import type { AssetService } from '../../src/services/asset.service.js';
import type { AuthService } from '../../src/services/auth.service.js';
import type { DeliveryService } from '../../src/services/delivery.service.js';
import type { ProjectService } from '../../src/services/project.service.js';

describe('cloud deployment configuration', () => {
  it('parses comma-separated FRONTEND_URL origins cleanly', () => {
    const rawFrontend = 'http://localhost:5173, https://mediavault-studio.vercel.app/';
    const env = parseEnv({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/mediavault',
      REDIS_URL: 'rediss://default:pass@example.upstash.io:6379',
      S3_ENDPOINT: 'https://proj.storage.supabase.co/storage/v1/s3',
      S3_REGION: 'ap-southeast-1',
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 'secret',
      S3_BUCKET: 'mediavault-assets',
      GOOGLE_CLIENT_ID: 'client-id',
      GOOGLE_CLIENT_SECRET: 'client-secret',
      GOOGLE_CALLBACK_URL: 'https://mediavault-api.onrender.com/v1/auth/google/callback',
      FRONTEND_URL: rawFrontend,
    });

    expect(parseAllowedOrigins(env.FRONTEND_URL)).toEqual([
      'http://localhost:5173',
      'https://mediavault-studio.vercel.app',
    ]);
    expect(getPrimaryFrontendUrl(env.FRONTEND_URL)).toBe('http://localhost:5173');
  });

  it('enables trust proxy, multi-origin CORS with credentials, and SameSite=None; Secure cookies in production', async () => {
    const cacheLock: CacheLockPort = {
      getJson: vi.fn(async () => null),
      setJson: vi.fn(async () => {}),
      del: vi.fn(async () => {}),
      acquireSingleFlightLock: vi.fn(async () => true),
      releaseLock: vi.fn(async () => true),
      waitForVariant: vi.fn(async () => true),
      checkBandwidthQuota: vi.fn(async () => ({ allowed: true, usedBytes: 0 })),
      incrementRateLimit: vi.fn(async () => ({
        allowed: true,
        count: 1,
        remaining: 119,
        retryAfterSeconds: 60,
      })),
    };

    const authService = {
      exchangeGoogleCode: vi.fn(async () => ({
        token: 'mv_sess_' + 'a'.repeat(48),
        user: { id: 'u1', googleId: 'g1', email: 'a@b.com', name: 'Alice' },
      })),
    } as unknown as AuthService;

    const app = createApp({
      logger: pino({ level: 'silent' }),
      nodeEnv: 'production',
      sessionCookieName: 'mv_sess',
      frontendUrl: 'https://mediavault-studio.vercel.app,http://localhost:5173',
      cacheLock,
      authService,
      projectService: {} as ProjectService,
      assetService: {} as AssetService,
      deliveryService: {} as DeliveryService,
      readinessProbes: {
        checkMongo: async () => true,
        checkRedis: async () => true,
      },
    });

    expect(app.get('trust proxy')).toBe(1);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const preflight = await fetch(`http://127.0.0.1:${port}/v1/projects`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://mediavault-studio.vercel.app' },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('access-control-allow-origin')).toBe(
        'https://mediavault-studio.vercel.app',
      );
      expect(preflight.headers.get('access-control-allow-credentials')).toBe('true');

      const callbackRes = await fetch(
        `http://127.0.0.1:${port}/v1/auth/google/callback?code=ok&format=json`,
        {
          headers: { Origin: 'https://mediavault-studio.vercel.app' },
        },
      );
      expect(callbackRes.status).toBe(200);
      const setCookie = callbackRes.headers.get('set-cookie') ?? '';
      expect(setCookie).toContain('mv_sess=');
      expect(setCookie).toContain('SameSite=None');
      expect(setCookie).toContain('Secure');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
