import type { NextFunction, Request, Response } from 'express';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { RateLimitError } from '../../src/domain/errors.js';
import { encryptSecretKey, hashSecretKey } from '../../src/domain/keys.js';
import { canonicalizeTransform, computeAssetVariantHash } from '../../src/domain/transform.js';
import { createRateLimiter } from '../../src/http/middleware/rateLimit.js';
import type { CacheLockPort } from '../../src/ports/cacheLock.port.js';
import type { ImageProcessorPort } from '../../src/ports/imageProcessor.port.js';
import type { ObjectStoragePort } from '../../src/ports/objectStorage.port.js';
import type { ProjectRecord, ProjectRepositoryPort } from '../../src/ports/repositories.port.js';
import { DeliveryService } from '../../src/services/delivery.service.js';

function createStatefulRateLimitCacheLock(): CacheLockPort {
  const counters = new Map<string, number>();

  return {
    getJson: vi.fn(async () => null),
    setJson: vi.fn(async () => {}),
    del: vi.fn(async () => {}),
    acquireSingleFlightLock: vi.fn(async () => true),
    releaseLock: vi.fn(async () => true),
    waitForVariant: vi.fn(async () => true),
    checkBandwidthQuota: vi.fn(async () => ({ allowed: true, usedBytes: 0 })),
    incrementRateLimit: vi.fn(async (key: string, windowMs: number, maxRequests: number) => {
      const next = (counters.get(key) ?? 0) + 1;
      counters.set(key, next);
      return {
        allowed: next <= maxRequests,
        count: next,
        remaining: Math.max(0, maxRequests - next),
        retryAfterSeconds: Math.ceil(windowMs / 1000),
      };
    }),
  };
}

describe('http/middleware/rateLimit', () => {
  it('sets rate-limit headers and returns 429 once threshold is exceeded', async () => {
    const cacheLock = createStatefulRateLimitCacheLock();
    const middleware = createRateLimiter({
      cacheLock,
      windowMs: 60_000,
      maxRequests: 2,
      keyPrefix: 'mv:rl:v1',
    });

    const runRequest = async (ip: string) => {
      const headers: Record<string, string> = {};
      let statusCode = 200;
      let jsonBody: unknown;
      let nextCalled = false;

      const req = {
        headers: {},
        ip,
        socket: { remoteAddress: ip },
      } as unknown as Request;

      const res = {
        setHeader: vi.fn((k: string, v: string) => {
          headers[k] = v;
        }),
        status: vi.fn((code: number) => {
          statusCode = code;
          return res;
        }),
        json: vi.fn((body: unknown) => {
          jsonBody = body;
          return res;
        }),
      } as unknown as Response;

      const next: NextFunction = vi.fn(() => {
        nextCalled = true;
      });

      await middleware(req, res, next);
      return { statusCode, headers, jsonBody, nextCalled };
    };

    const r1 = await runRequest('203.0.113.10');
    expect(r1.nextCalled).toBe(true);
    expect(r1.headers['X-RateLimit-Limit']).toBe('2');
    expect(r1.headers['X-RateLimit-Remaining']).toBe('1');

    const r2 = await runRequest('203.0.113.10');
    expect(r2.nextCalled).toBe(true);
    expect(r2.headers['X-RateLimit-Remaining']).toBe('0');

    const r3 = await runRequest('203.0.113.10');
    expect(r3.nextCalled).toBe(false);
    expect(r3.statusCode).toBe(429);
    expect(r3.headers['Retry-After']).toBe('60');
    expect(r3.jsonBody).toMatchObject({
      error: { code: 'RATE_LIMIT_EXCEEDED' },
    });

    // Different IP maintains an independent quota
    const otherIp = await runRequest('203.0.113.11');
    expect(otherIp.nextCalled).toBe(true);
  });

  it('rate-limits CDN cache misses without affecting cached CDN hits', async () => {
    const cacheLock = createStatefulRateLimitCacheLock();
    const masterSecret = 'test-master-secret-32-chars-minimum';
    const rawSecret = 'mv_sk_live_0123456789abcdef0123456789abcdef';
    const publicKey = 'mv_pk_live_abcdef0123456789abcdef0123456789';

    const project: ProjectRecord = {
      id: 'proj_rl',
      ownerId: 'user_1',
      name: 'Rate Limit Proj',
      publicKey,
      secretKeyHash: hashSecretKey(rawSecret),
      secretKeyEncryptedOrMasked: encryptSecretKey(rawSecret, masterSecret),
      presets: {},
      dailyBandwidthLimitBytes: 100 * 1024 * 1024,
      requireSignedUrls: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const { canonical } = canonicalizeTransform({ w: 200, q: 80, f: 'webp' });
    const hitVariant = computeAssetVariantHash('cached.jpg', canonical);
    const derivedKey = `derived/proj_rl/${hitVariant}/cached.webp`;

    const projectRepo: ProjectRepositoryPort = {
      create: vi.fn(),
      findById: vi.fn(),
      findByPublicKey: vi.fn(async () => project),
      findBySecretKeyHash: vi.fn(),
      findByOwnerId: vi.fn(),
      updatePresets: vi.fn(),
      updateSettings: vi.fn(),
      rotateSecretKey: vi.fn(),
      deleteById: vi.fn(),
    };

    const storage: ObjectStoragePort = {
      getObjectStream: vi.fn(async (key: string) => {
        if (key === derivedKey) {
          return { stream: Readable.from([Buffer.from('hit')]), contentType: 'image/webp' };
        }
        return null;
      }),
      putObject: vi.fn(),
      deleteObject: vi.fn(),
      deletePrefix: vi.fn(),
      getPresignedPutUrl: vi.fn(),
    };

    const imageProcessor: ImageProcessorPort = {
      transform: vi.fn(),
      extractMetadataAndBlurhash: vi.fn(),
    };

    const delivery = new DeliveryService(projectRepo, storage, cacheLock, imageProcessor, {
      masterSecret,
    });

    // Simulate 40 prior uncached transforms exhausted
    vi.mocked(cacheLock.incrementRateLimit).mockResolvedValueOnce({
      allowed: false,
      count: 41,
      remaining: 0,
      retryAfterSeconds: 45,
    });

    // Cache HIT still succeeds and never touches incrementRateLimit
    const hitRes = await delivery.deliver({
      publicKey,
      rawParams: 'w-200,f-webp',
      assetPath: 'cached.jpg',
      headers: {},
      query: {},
      clientIp: '198.51.100.5',
    });
    expect(hitRes.cacheStatus).toBe('HIT');
    expect(cacheLock.incrementRateLimit).not.toHaveBeenCalled();

    // Cache MISS hits the uncached transform limiter -> throws RateLimitError (429)
    await expect(
      delivery.deliver({
        publicKey,
        rawParams: 'w-999,f-webp',
        assetPath: 'uncached.jpg',
        headers: {},
        query: {},
        clientIp: '198.51.100.5',
      }),
    ).rejects.toThrow(RateLimitError);
    expect(cacheLock.incrementRateLimit).toHaveBeenCalledWith('mv:rl:cdn:proj_rl:198.51.100.5', 60_000, 40);
  });
});
