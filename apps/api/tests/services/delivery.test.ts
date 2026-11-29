import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { BandwidthExceededError, SignatureInvalidError } from '../../src/domain/errors.js';
import { encryptSecretKey, hashSecretKey } from '../../src/domain/keys.js';
import { createUrlSignature } from '../../src/domain/signing.js';
import { canonicalizeTransform, computeAssetVariantHash } from '../../src/domain/transform.js';
import type { CacheLockPort } from '../../src/ports/cacheLock.port.js';
import type { ImageProcessorPort } from '../../src/ports/imageProcessor.port.js';
import type { ObjectStoragePort } from '../../src/ports/objectStorage.port.js';
import type { ProjectRecord, ProjectRepositoryPort } from '../../src/ports/repositories.port.js';
import { DeliveryService } from '../../src/services/delivery.service.js';

const MASTER_SECRET = 'test-master-secret-32-chars-minimum';
const RAW_SECRET_KEY = 'mv_sk_live_0123456789abcdef0123456789abcdef';
const PUBLIC_KEY = 'mv_pk_live_abcdef0123456789abcdef0123456789';

function makeProject(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id: 'proj_1',
    ownerId: 'user_1',
    name: 'Demo Project',
    publicKey: PUBLIC_KEY,
    secretKeyHash: hashSecretKey(RAW_SECRET_KEY),
    secretKeyEncryptedOrMasked: encryptSecretKey(RAW_SECRET_KEY, MASTER_SECRET),
    secretKeyMasked: 'mv_sk_live_****cdef',
    presets: {},
    dailyBandwidthLimitBytes: 100 * 1024 * 1024,
    requireSignedUrls: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function createInMemoryHarness(project = makeProject()) {
  const objects = new Map<string, { body: Buffer; contentType: string }>();
  const jsonCache = new Map<string, string>();
  const locks = new Map<string, string>();
  const lockWaiters = new Map<string, Array<() => void>>();
  let bandwidthUsed = 0;

  const projectRepo: ProjectRepositoryPort = {
    create: vi.fn(),
    findById: vi.fn(async (id) => (id === project.id ? project : null)),
    findByPublicKey: vi.fn(async (pk) => (pk === project.publicKey ? project : null)),
    findBySecretKeyHash: vi.fn(),
    findByOwnerId: vi.fn(),
    updatePresets: vi.fn(),
    updateSettings: vi.fn(),
    rotateSecretKey: vi.fn(),
    deleteById: vi.fn(),
  };

  const storage: ObjectStoragePort = {
    getObjectStream: vi.fn(async (key: string) => {
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        stream: Readable.from([entry.body]),
        contentType: entry.contentType,
        contentLength: entry.body.byteLength,
      };
    }),
    putObject: vi.fn(async ({ key, body, contentType }) => {
      const buf = Buffer.isBuffer(body) ? body : Buffer.from(body as Uint8Array);
      objects.set(key, { body: buf, contentType });
    }),
    deleteObject: vi.fn(async (key: string) => {
      objects.delete(key);
    }),
    deletePrefix: vi.fn(async () => 0),
    getPresignedPutUrl: vi.fn(async () => 'https://example.com/upload'),
  };

  const cacheLock: CacheLockPort = {
    getJson: vi.fn(async <T>(key: string): Promise<T | null> => {
      const raw = jsonCache.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    }) as CacheLockPort['getJson'],
    setJson: vi.fn(async (key: string, value: unknown) => {
      jsonCache.set(key, JSON.stringify(value));
    }),
    del: vi.fn(async (key: string) => {
      jsonCache.delete(key);
    }),
    acquireSingleFlightLock: vi.fn(async (lockKey: string, token: string) => {
      if (locks.has(lockKey)) {
        return false;
      }
      locks.set(lockKey, token);
      return true;
    }),
    releaseLock: vi.fn(async (lockKey: string, token: string) => {
      if (locks.get(lockKey) !== token) return false;
      locks.delete(lockKey);
      const waiters = lockWaiters.get(lockKey) ?? [];
      lockWaiters.delete(lockKey);
      for (const wake of waiters) wake();
      return true;
    }),
    waitForVariant: vi.fn(async (lockKey: string) => {
      if (!locks.has(lockKey)) return true;
      await new Promise<void>((resolve) => {
        const list = lockWaiters.get(lockKey) ?? [];
        list.push(resolve);
        lockWaiters.set(lockKey, list);
      });
      return true;
    }),
    checkBandwidthQuota: vi.fn(async (_projectId, addBytes, dailyLimitBytes) => {
      if (dailyLimitBytes > 0 && bandwidthUsed >= dailyLimitBytes) {
        return { allowed: false, usedBytes: bandwidthUsed };
      }
      bandwidthUsed += addBytes;
      if (dailyLimitBytes > 0 && bandwidthUsed > dailyLimitBytes) {
        return { allowed: false, usedBytes: bandwidthUsed };
      }
      return { allowed: true, usedBytes: bandwidthUsed };
    }),
    incrementRateLimit: vi.fn(async () => ({
      allowed: true,
      count: 1,
      remaining: 39,
      retryAfterSeconds: 60,
    })),
  };

  const imageProcessor: ImageProcessorPort = {
    transform: vi.fn(async (input, params) => {
      const out = Buffer.from(`transformed:${params.w ?? 'orig'}:${params.f}:${input.toString()}`);
      return {
        buffer: out,
        contentType: `image/${params.f}`,
        width: params.w ?? 100,
        height: params.h ?? 100,
        sizeBytes: out.byteLength,
      };
    }),
    extractMetadataAndBlurhash: vi.fn(),
  };

  const service = new DeliveryService(projectRepo, storage, cacheLock, imageProcessor, {
    masterSecret: MASTER_SECRET,
  });

  return { service, objects, projectRepo, storage, cacheLock, imageProcessor };
}

describe('services/delivery', () => {
  it('returns X-Cache: HIT on derived cache hit without invoking Sharp or putObject', async () => {
    const harness = createInMemoryHarness();
    const { canonical } = canonicalizeTransform({ w: 400, q: 80, f: 'webp' });
    const variantHash = computeAssetVariantHash('hero.jpg', canonical);
    const derivedBuffer = Buffer.from('cached-webp-bytes');
    harness.objects.set(`derived/proj_1/${variantHash}/hero.webp`, {
      body: derivedBuffer,
      contentType: 'image/webp',
    });

    const result = await harness.service.deliver({
      publicKey: PUBLIC_KEY,
      rawParams: 'w-400,f-auto',
      assetPath: 'hero.jpg',
      headers: { accept: 'image/webp' },
      query: {},
    });

    expect(result.cacheStatus).toBe('HIT');
    expect(result.buffer.equals(derivedBuffer)).toBe(true);
    expect(result.headers['X-Cache']).toBe('HIT');
    expect(result.headers['Cache-Control']).toBe('public, max-age=31536000, immutable');
    expect(result.headers['Accept-CH']).toBe('Sec-CH-Viewport-Width, Sec-CH-DPR, Save-Data');
    expect(result.headers['Vary']).toBe('Accept, Sec-CH-Viewport-Width, Sec-CH-DPR, Save-Data');
    expect(result.headers['Server-Timing']).toContain('cache;dur=');
    expect(result.headers['Server-Timing']).toContain('transform;dur=');
    expect(harness.imageProcessor.transform).not.toHaveBeenCalled();
    expect(harness.storage.putObject).not.toHaveBeenCalled();
  });

  it('transforms origin on cache miss, stores derived object, and returns X-Cache: MISS', async () => {
    const harness = createInMemoryHarness();
    harness.objects.set('origin/proj_1/folder/cat.jpg', {
      body: Buffer.from('raw-cat-image'),
      contentType: 'image/jpeg',
    });

    const result = await harness.service.deliver({
      publicKey: PUBLIC_KEY,
      rawParams: 'w-600,q-85,f-avif',
      assetPath: 'folder/cat.jpg',
      headers: {},
      query: {},
    });

    expect(result.cacheStatus).toBe('MISS');
    expect(result.contentType).toBe('image/avif');
    expect(result.headers['X-Cache']).toBe('MISS');
    expect(result.buffer.toString()).toBe('transformed:600:avif:raw-cat-image');

    expect(harness.imageProcessor.transform).toHaveBeenCalledTimes(1);
    expect(harness.storage.putObject).toHaveBeenCalledTimes(1);
    expect(harness.cacheLock.acquireSingleFlightLock).toHaveBeenCalledTimes(1);
    expect(harness.cacheLock.releaseLock).toHaveBeenCalledTimes(1);
  });

  it('coalesces concurrent requests for the same uncached variant using single-flight lock', async () => {
    const harness = createInMemoryHarness();
    harness.objects.set('origin/proj_1/banner.png', {
      body: Buffer.from('raw-banner'),
      contentType: 'image/png',
    });

    // Simulate slightly async Sharp work so Request 2 hits the lock while Request 1 is in flight
    vi.mocked(harness.imageProcessor.transform).mockImplementation(async (input, params) => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      const out = Buffer.from(`transformed:${params.w}:${params.f}:${input.toString()}`);
      return {
        buffer: out,
        contentType: `image/${params.f}`,
        width: params.w ?? 100,
        height: 100,
        sizeBytes: out.byteLength,
      };
    });

    const reqInput = {
      publicKey: PUBLIC_KEY,
      rawParams: 'w-800,f-webp',
      assetPath: 'banner.png',
      headers: {},
      query: {},
    };

    const [res1, res2] = await Promise.all([
      harness.service.deliver(reqInput),
      harness.service.deliver(reqInput),
    ]);

    expect(harness.imageProcessor.transform).toHaveBeenCalledTimes(1);
    expect(harness.storage.putObject).toHaveBeenCalledTimes(1);
    expect([res1.cacheStatus, res2.cacheStatus].sort()).toEqual(['COALESCED', 'MISS']);
    expect(res1.buffer.equals(res2.buffer)).toBe(true);
  });

  it('enforces signed URLs when project.requireSignedUrls is true', async () => {
    const signedProject = makeProject({ requireSignedUrls: true });
    const harness = createInMemoryHarness(signedProject);
    harness.objects.set('origin/proj_1/private.jpg', {
      body: Buffer.from('secret-pic'),
      contentType: 'image/jpeg',
    });

    await expect(
      harness.service.deliver({
        publicKey: PUBLIC_KEY,
        rawParams: 'w-300,f-jpeg',
        assetPath: 'private.jpg',
        headers: {},
        query: {},
      }),
    ).rejects.toThrow(SignatureInvalidError);

    const exp = Math.floor(Date.now() / 1000) + 300;
    const sig = createUrlSignature({
      secretKey: RAW_SECRET_KEY,
      path: `/${PUBLIC_KEY}/tr:w-300,f-jpeg/private.jpg`,
      exp,
    });

    const okRes = await harness.service.deliver({
      publicKey: PUBLIC_KEY,
      rawParams: 'w-300,f-jpeg',
      assetPath: 'private.jpg',
      headers: {},
      query: { exp: String(exp), sig },
    });

    expect(okRes.cacheStatus).toBe('MISS');
  });

  it('rejects requests when daily bandwidth quota is exceeded', async () => {
    const tightProject = makeProject({ dailyBandwidthLimitBytes: 10 });
    const harness = createInMemoryHarness(tightProject);
    harness.objects.set('origin/proj_1/big.jpg', {
      body: Buffer.from('0123456789abcdef'),
      contentType: 'image/jpeg',
    });

    // First request puts usage over 10 bytes
    await expect(
      harness.service.deliver({
        publicKey: PUBLIC_KEY,
        assetPath: 'big.jpg',
        headers: {},
        query: {},
      }),
    ).resolves.toBeDefined();

    // Subsequent request is blocked by the pre-check circuit breaker
    await expect(
      harness.service.deliver({
        publicKey: PUBLIC_KEY,
        assetPath: 'big.jpg',
        headers: {},
        query: {},
      }),
    ).rejects.toThrow(BandwidthExceededError);
  });
});
