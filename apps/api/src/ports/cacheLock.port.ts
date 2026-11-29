export interface BandwidthQuotaResult {
  allowed: boolean;
  usedBytes: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSeconds: number;
}

export interface CacheLockPort {
  getJson<T>(key: string): Promise<T | null>;
  setJson<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<void>;
  acquireSingleFlightLock(lockKey: string, token: string, ttlMs: number): Promise<boolean>;
  releaseLock(lockKey: string, token: string): Promise<boolean>;
  waitForVariant(lockKey: string, timeoutMs?: number, pollIntervalMs?: number): Promise<boolean>;
  checkBandwidthQuota(
    projectId: string,
    addBytes: number,
    dailyLimitBytes: number,
  ): Promise<BandwidthQuotaResult>;
  incrementRateLimit(
    key: string,
    windowMs: number,
    maxRequests: number,
  ): Promise<RateLimitResult>;
}
