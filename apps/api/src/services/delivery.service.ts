import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  PROJECT_CACHE_TTL_SECONDS,
  projectCacheKey,
  variantLockKey,
} from '../adapters/redisCacheLock.adapter.js';
import { buildDerivedKey, buildOriginKey } from '../adapters/s3Storage.adapter.js';
import { BandwidthExceededError, NotFoundError, RateLimitError } from '../domain/errors.js';
import { decryptSecretKey } from '../domain/keys.js';
import { assertValidUrlSignature } from '../domain/signing.js';
import {
  canonicalizeTransform,
  computeAssetVariantHash,
  normalizeAssetPath,
  parseTransformParams,
  resolveTransform,
  type HeaderMap,
  type OutputFormat,
  type TransformLimits,
} from '../domain/transform.js';
import type { CacheLockPort } from '../ports/cacheLock.port.js';
import type { ImageProcessorPort } from '../ports/imageProcessor.port.js';
import type { ObjectStoragePort } from '../ports/objectStorage.port.js';
import type { ProjectRecord, ProjectRepositoryPort } from '../ports/repositories.port.js';
import { readableToBuffer } from './streamUtils.js';

export type CacheStatus = 'HIT' | 'MISS' | 'COALESCED';

export interface DeliverAssetInput {
  publicKey: string;
  rawParams?: string;
  assetPath: string;
  headers: HeaderMap;
  query: {
    exp?: string;
    sig?: string;
  };
  clientIp?: string;
}

export interface DeliverAssetOutput {
  buffer: Buffer;
  contentType: string;
  contentLength: number;
  cacheStatus: CacheStatus;
  headers: Record<string, string>;
}

export interface DeliveryServiceOptions {
  masterSecret: string;
  limits?: TransformLimits;
  lockTtlMs?: number;
  coalesceTimeoutMs?: number;
}

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const ACCEPT_CH_HEADER = 'Sec-CH-Viewport-Width, Sec-CH-DPR, Save-Data';
const VARY_HEADER = 'Accept, Sec-CH-Viewport-Width, Sec-CH-DPR, Save-Data';

function buildDerivedFilename(assetPath: string, format: OutputFormat): string {
  const base = path.posix.basename(assetPath);
  const ext = path.posix.extname(base);
  const stem = ext ? base.slice(0, -ext.length) : base;
  return `${stem}.${format}`;
}

function formatServerTiming(timings: {
  cache: number;
  storage: number;
  transform: number;
  total: number;
}): string {
  return [
    `cache;dur=${timings.cache.toFixed(2)}`,
    `storage;dur=${timings.storage.toFixed(2)}`,
    `transform;dur=${timings.transform.toFixed(2)}`,
    `total;dur=${timings.total.toFixed(2)}`,
  ].join(', ');
}

export class DeliveryService {
  private readonly lockTtlMs: number;
  private readonly coalesceTimeoutMs: number;

  constructor(
    private readonly projectRepo: ProjectRepositoryPort,
    private readonly storage: ObjectStoragePort,
    private readonly cacheLock: CacheLockPort,
    private readonly imageProcessor: ImageProcessorPort,
    private readonly options: DeliveryServiceOptions,
  ) {
    this.lockTtlMs = options.lockTtlMs ?? 15_000;
    this.coalesceTimeoutMs = options.coalesceTimeoutMs ?? 5_000;
  }

  async deliver(input: DeliverAssetInput): Promise<DeliverAssetOutput> {
    const totalStart = performance.now();
    let cacheMs = 0;
    let storageMs = 0;
    let transformMs = 0;

    // 1. Load project config from Redis cache or MongoDB
    const tProjCache = performance.now();
    const project = await this.loadProject(input.publicKey);
    cacheMs += performance.now() - tProjCache;

    if (!project) {
      throw new NotFoundError('Project not found');
    }

    const normalizedPath = normalizeAssetPath(input.assetPath);

    // 2. Verify HMAC signature if required by project or present in query
    const hasSignatureParams = input.query.exp !== undefined || input.query.sig !== undefined;
    if (project.requireSignedUrls || hasSignatureParams) {
      const secretKey = this.resolveProjectSigningSecret(project);
      const signingPath =
        input.rawParams !== undefined
          ? `/${input.publicKey}/tr:${input.rawParams}/${normalizedPath}`
          : `/${input.publicKey}/${normalizedPath}`;
      assertValidUrlSignature({
        secretKey,
        path: signingPath,
        exp: input.query.exp,
        sig: input.query.sig,
      });
    }

    // 3. Check daily bandwidth circuit breaker before serving/transforming
    const tQuotaPre = performance.now();
    const preQuota = await this.cacheLock.checkBandwidthQuota(
      project.id,
      0,
      project.dailyBandwidthLimitBytes,
    );
    cacheMs += performance.now() - tQuotaPre;

    if (!preQuota.allowed) {
      throw new BandwidthExceededError();
    }

    // 4. Untransformed delivery path: stream/serve original asset
    if (input.rawParams === undefined) {
      const originKey = buildOriginKey(project.id, normalizedPath);
      const tOrigin = performance.now();
      const originObj = await this.storage.getObjectStream(originKey);
      if (!originObj) {
        storageMs += performance.now() - tOrigin;
        throw new NotFoundError('Asset not found');
      }
      const buffer = await readableToBuffer(originObj.stream);
      storageMs += performance.now() - tOrigin;

      const tQuotaPost = performance.now();
      await this.cacheLock.checkBandwidthQuota(
        project.id,
        buffer.byteLength,
        project.dailyBandwidthLimitBytes,
      );
      cacheMs += performance.now() - tQuotaPost;

      const totalMs = performance.now() - totalStart;
      return this.buildResponse({
        buffer,
        contentType: originObj.contentType ?? 'application/octet-stream',
        cacheStatus: 'MISS',
        timings: { cache: cacheMs, storage: storageMs, transform: transformMs, total: totalMs },
      });
    }

    // 5. Parse & resolve dynamic transformation parameters
    const parsed = parseTransformParams(input.rawParams, this.options.limits);
    const resolved = resolveTransform(
      parsed,
      input.headers,
      project.presets,
      this.options.limits,
    );
    const { canonical } = canonicalizeTransform(resolved);
    const variantHash = computeAssetVariantHash(normalizedPath, canonical);
    const filename = buildDerivedFilename(normalizedPath, resolved.f);
    const derivedKey = buildDerivedKey(project.id, variantHash, filename);

    // 6. Check derived cache in object storage
    const tDerivedGet = performance.now();
    const cachedDerived = await this.storage.getObjectStream(derivedKey);
    if (cachedDerived) {
      const buffer = await readableToBuffer(cachedDerived.stream);
      storageMs += performance.now() - tDerivedGet;

      const tQuota = performance.now();
      await this.cacheLock.checkBandwidthQuota(
        project.id,
        buffer.byteLength,
        project.dailyBandwidthLimitBytes,
      );
      cacheMs += performance.now() - tQuota;

      const totalMs = performance.now() - totalStart;
      return this.buildResponse({
        buffer,
        contentType: cachedDerived.contentType ?? `image/${resolved.f}`,
        cacheStatus: 'HIT',
        timings: { cache: cacheMs, storage: storageMs, transform: transformMs, total: totalMs },
      });
    }
    storageMs += performance.now() - tDerivedGet;

    // 7. Cache miss: rate limit uncached Sharp transforms per IP + project
    const clientIp = input.clientIp ?? 'unknown';
    const tRateLimit = performance.now();
    const cdnRate = await this.cacheLock.incrementRateLimit(
      `mv:rl:cdn:${project.id}:${clientIp}`,
      60_000,
      40,
    );
    cacheMs += performance.now() - tRateLimit;
    if (!cdnRate.allowed) {
      throw new RateLimitError(
        'Too many uncached image transformations, please slow down',
        cdnRate.retryAfterSeconds,
        40,
      );
    }

    // 8. Single-flight lock to coalesce concurrent requests
    const lockKey = variantLockKey(project.id, variantHash);
    const lockToken = randomUUID();

    const tAcquire = performance.now();
    const acquired = await this.cacheLock.acquireSingleFlightLock(
      lockKey,
      lockToken,
      this.lockTtlMs,
    );
    cacheMs += performance.now() - tAcquire;

    if (!acquired) {
      const tWait = performance.now();
      const released = await this.cacheLock.waitForVariant(lockKey, this.coalesceTimeoutMs);
      cacheMs += performance.now() - tWait;

      if (released) {
        const tCoalescedGet = performance.now();
        const coalescedObj = await this.storage.getObjectStream(derivedKey);
        if (coalescedObj) {
          const buffer = await readableToBuffer(coalescedObj.stream);
          storageMs += performance.now() - tCoalescedGet;

          const tQuota = performance.now();
          await this.cacheLock.checkBandwidthQuota(
            project.id,
            buffer.byteLength,
            project.dailyBandwidthLimitBytes,
          );
          cacheMs += performance.now() - tQuota;

          const totalMs = performance.now() - totalStart;
          return this.buildResponse({
            buffer,
            contentType: coalescedObj.contentType ?? `image/${resolved.f}`,
            cacheStatus: 'COALESCED',
            timings: { cache: cacheMs, storage: storageMs, transform: transformMs, total: totalMs },
          });
        }
        storageMs += performance.now() - tCoalescedGet;
      }
    }

    // 8. Execute transform (either we acquired the lock or leader timed out without writing)
    try {
      const originKey = buildOriginKey(project.id, normalizedPath);
      const tOrigin = performance.now();
      const originObj = await this.storage.getObjectStream(originKey);
      if (!originObj) {
        storageMs += performance.now() - tOrigin;
        throw new NotFoundError('Asset not found');
      }
      const originBuffer = await readableToBuffer(originObj.stream);
      storageMs += performance.now() - tOrigin;

      const tTransform = performance.now();
      const transformed = await this.imageProcessor.transform(originBuffer, resolved);
      transformMs += performance.now() - tTransform;

      const tPut = performance.now();
      await this.storage.putObject({
        key: derivedKey,
        body: transformed.buffer,
        contentType: transformed.contentType,
        cacheControl: IMMUTABLE_CACHE_CONTROL,
      });
      storageMs += performance.now() - tPut;

      const tQuota = performance.now();
      await this.cacheLock.checkBandwidthQuota(
        project.id,
        transformed.sizeBytes,
        project.dailyBandwidthLimitBytes,
      );
      cacheMs += performance.now() - tQuota;

      const totalMs = performance.now() - totalStart;
      return this.buildResponse({
        buffer: transformed.buffer,
        contentType: transformed.contentType,
        cacheStatus: 'MISS',
        timings: { cache: cacheMs, storage: storageMs, transform: transformMs, total: totalMs },
      });
    } finally {
      if (acquired) {
        await this.cacheLock.releaseLock(lockKey, lockToken);
      }
    }
  }

  private async loadProject(publicKey: string): Promise<ProjectRecord | null> {
    const cacheKey = projectCacheKey(publicKey);
    const cached = await this.cacheLock.getJson<ProjectRecord>(cacheKey);
    if (cached) {
      return cached;
    }

    const fromDb = await this.projectRepo.findByPublicKey(publicKey);
    if (fromDb) {
      await this.cacheLock.setJson(cacheKey, fromDb, PROJECT_CACHE_TTL_SECONDS);
    }
    return fromDb;
  }

  private resolveProjectSigningSecret(project: ProjectRecord): string {
    if (project.secretKeyEncryptedOrMasked.startsWith('enc:v1:')) {
      return decryptSecretKey(project.secretKeyEncryptedOrMasked, this.options.masterSecret);
    }
    return project.secretKeyEncryptedOrMasked;
  }

  private buildResponse(params: {
    buffer: Buffer;
    contentType: string;
    cacheStatus: CacheStatus;
    timings: { cache: number; storage: number; transform: number; total: number };
  }): DeliverAssetOutput {
    return {
      buffer: params.buffer,
      contentType: params.contentType,
      contentLength: params.buffer.byteLength,
      cacheStatus: params.cacheStatus,
      headers: {
        'Content-Type': params.contentType,
        'Content-Length': String(params.buffer.byteLength),
        'Cache-Control': IMMUTABLE_CACHE_CONTROL,
        'Accept-CH': ACCEPT_CH_HEADER,
        Vary: VARY_HEADER,
        'X-Cache': params.cacheStatus,
        'Server-Timing': formatServerTiming(params.timings),
      },
    };
  }
}
