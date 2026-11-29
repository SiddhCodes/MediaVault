import { Redis } from 'ioredis';
import type {
  BandwidthQuotaResult,
  CacheLockPort,
  RateLimitResult,
} from '../ports/cacheLock.port.js';

export function createRedisClient(redisUrl: string): Redis {
  const isTls = redisUrl.startsWith('rediss://');
  let tlsServername: string | undefined;
  if (isTls) {
    try {
      tlsServername = new URL(redisUrl).hostname;
    } catch {
      tlsServername = undefined;
    }
  }

  return new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: false,
    ...(isTls ? { tls: tlsServername ? { servername: tlsServername } : {} } : {}),
  });
}

export const PROJECT_CACHE_TTL_SECONDS = 300;
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const BANDWIDTH_KEY_TTL_SECONDS = 60 * 60 * 48; // 48 hours

export function projectCacheKey(publicKey: string): string {
  return `mv:proj:${publicKey}`;
}

export function sessionCacheKey(token: string): string {
  return `mv:sess:${token}`;
}

export function variantLockKey(projectId: string, variantHash: string): string {
  return `mv:lock:${projectId}:${variantHash}`;
}

export function bandwidthKey(projectId: string, date = new Date()): string {
  const yyyyMmDd = date.toISOString().slice(0, 10);
  return `mv:bw:${projectId}:${yyyyMmDd}`;
}

const ACQUIRE_LOCK_LUA = `
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
  return 1
end
return 0
`;

const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

const CHECK_BANDWIDTH_LUA = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local add = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
if limit > 0 and current >= limit then
  return {0, current}
end
if add > 0 then
  local updated = redis.call('INCRBY', KEYS[1], add)
  if updated == add then
    redis.call('EXPIRE', KEYS[1], ttl)
  end
  if limit > 0 and updated > limit then
    return {0, updated}
  end
  return {1, updated}
end
return {1, current}
`;

const INCREMENT_RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if current == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class RedisCacheLockAdapter implements CacheLockPort {
  constructor(private readonly redis: Redis) {}

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.redis.get(key);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as T;
  }

  async setJson<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const payload = JSON.stringify(value);
    if (ttlSeconds !== undefined && ttlSeconds > 0) {
      await this.redis.set(key, payload, 'EX', Math.ceil(ttlSeconds));
    } else {
      await this.redis.set(key, payload);
    }
  }

  async del(key: string): Promise<void> {
    await this.redis.del(key);
  }

  async acquireSingleFlightLock(lockKey: string, token: string, ttlMs: number): Promise<boolean> {
    const acquired = await this.redis.eval(
      ACQUIRE_LOCK_LUA,
      1,
      lockKey,
      token,
      String(Math.max(1, Math.round(ttlMs))),
    );
    return Number(acquired) === 1;
  }

  async releaseLock(lockKey: string, token: string): Promise<boolean> {
    const released = await this.redis.eval(RELEASE_LOCK_LUA, 1, lockKey, token);
    return Number(released) === 1;
  }

  async waitForVariant(
    lockKey: string,
    timeoutMs = 5000,
    pollIntervalMs = 30,
  ): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const exists = await this.redis.exists(lockKey);
      if (exists === 0) {
        return true;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await sleep(Math.min(pollIntervalMs, remaining));
    }
    return false;
  }

  async checkBandwidthQuota(
    projectId: string,
    addBytes: number,
    dailyLimitBytes: number,
  ): Promise<BandwidthQuotaResult> {
    const key = bandwidthKey(projectId);
    const result = (await this.redis.eval(
      CHECK_BANDWIDTH_LUA,
      1,
      key,
      String(Math.max(0, Math.round(addBytes))),
      String(Math.max(0, Math.round(dailyLimitBytes))),
      String(BANDWIDTH_KEY_TTL_SECONDS),
    )) as [number, number];

    return {
      allowed: Number(result[0]) === 1,
      usedBytes: Number(result[1] ?? 0),
    };
  }

  async incrementRateLimit(
    key: string,
    windowMs: number,
    maxRequests: number,
  ): Promise<RateLimitResult> {
    const safeWindowMs = Math.max(1000, Math.round(windowMs));
    const result = (await this.redis.eval(
      INCREMENT_RATE_LIMIT_LUA,
      1,
      key,
      String(safeWindowMs),
    )) as [number, number];

    const count = Number(result[0] ?? 1);
    const pttl = Math.max(0, Number(result[1] ?? safeWindowMs));
    const allowed = count <= maxRequests;
    const remaining = Math.max(0, maxRequests - count);
    const retryAfterSeconds = Math.max(1, Math.ceil(pttl / 1000));

    return {
      allowed,
      count,
      remaining,
      retryAfterSeconds,
    };
  }
}
