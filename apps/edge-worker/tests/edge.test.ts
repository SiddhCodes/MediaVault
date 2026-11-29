import { describe, expect, it, vi } from 'vitest';
import {
  buildEdgeCacheKey,
  canonicalizeEdgePathname,
  createEdgeHandler,
  negotiateAcceptBucket,
  type Env,
} from '../src/index.js';

function createMemoryCache(): Cache {
  const store = new Map<string, Response>();
  return {
    match: vi.fn(async (req: RequestInfo | URL) => {
      const key = typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;
      const found = store.get(key);
      return found ? found.clone() : undefined;
    }),
    put: vi.fn(async (req: RequestInfo | URL, res: Response) => {
      const key = typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;
      store.set(key, res.clone());
    }),
    delete: vi.fn(async () => false),
    add: vi.fn(async () => {}),
    addAll: vi.fn(async () => {}),
    keys: vi.fn(async () => []),
  } as unknown as Cache;
}

function createExecutionContext(): { ctx: ExecutionContext; flush: () => Promise<void> } {
  const pending: Promise<unknown>[] = [];
  const ctx: ExecutionContext = {
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise);
    },
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  return {
    ctx,
    flush: async () => {
      await Promise.all(pending);
    },
  };
}

function makeCfRequest(url: string, init?: RequestInit): Request<unknown, IncomingRequestCfProperties<unknown>> {
  return new Request(url, init) as unknown as Request<
    unknown,
    IncomingRequestCfProperties<unknown>
  >;
}

describe('edge-worker', () => {
  const env: Env = { ORIGIN_BASE_URL: 'http://localhost:4000' };

  it('normalizes transformation parameters alphabetically so equivalent URLs share cache key', () => {
    const a = canonicalizeEdgePathname('/cdn/mv_pk_123/tr:w-800,f-auto,c-fill,q-80/hero.jpg');
    const b = canonicalizeEdgePathname('/cdn/mv_pk_123/tr:q-80,c-fill,w-800,f-auto/hero.jpg');

    expect(a.normalizedPathname).toBe('/cdn/mv_pk_123/tr:c-fill,f-auto,q-80,w-800/hero.jpg');
    expect(b.normalizedPathname).toBe(a.normalizedPathname);
    expect(a.hasTransform).toBe(true);
    expect(a.hasAutoFormat).toBe(true);
    expect(a.hasAutoWidth).toBe(false);
  });

  it('isolates cache keys across Accept buckets and Client Hints when w-auto or f-auto is used', () => {
    expect(negotiateAcceptBucket(new Headers({ accept: 'image/avif,image/webp,*/*' }))).toBe('avif');
    expect(negotiateAcceptBucket(new Headers({ accept: 'image/webp,*/*' }))).toBe('webp');
    expect(negotiateAcceptBucket(new Headers({ accept: 'image/png' }))).toBe('jpeg');
    expect(negotiateAcceptBucket(new Headers({ 'save-data': 'on' }))).toBe('avif');

    const mobileAvif = buildEdgeCacheKey(
      new Request('https://cdn.example.com/cdn/mv_pk_123/tr:w-auto,f-auto/pic.jpg', {
        headers: {
          accept: 'image/avif,image/webp',
          'sec-ch-viewport-width': '390',
          'sec-ch-dpr': '2',
        },
      }),
    );

    const desktopWebp = buildEdgeCacheKey(
      new Request('https://cdn.example.com/cdn/mv_pk_123/tr:f-auto,w-auto/pic.jpg', {
        headers: {
          accept: 'image/webp',
          'sec-ch-viewport-width': '1440',
          'sec-ch-dpr': '1',
        },
      }),
    );

    expect(mobileAvif.cacheKey.url).not.toBe(desktopWebp.cacheKey.url);

    // Explicit fixed dimensions & format should not vary on Client Hints / Accept
    const fixedA = buildEdgeCacheKey(
      new Request('https://cdn.example.com/cdn/mv_pk_123/tr:w-400,f-webp/pic.jpg', {
        headers: { accept: 'image/avif', 'sec-ch-viewport-width': '390' },
      }),
    );
    const fixedB = buildEdgeCacheKey(
      new Request('https://cdn.example.com/cdn/mv_pk_123/tr:f-webp,w-400/pic.jpg', {
        headers: { accept: 'image/jpeg', 'sec-ch-viewport-width': '1440' },
      }),
    );
    expect(fixedA.cacheKey.url).toBe(fixedB.cacheKey.url);
  });

  it('serves /healthz and handles MISS-EDGE followed by HIT-EDGE', async () => {
    const cache = createMemoryCache();
    const originFetch = vi.fn<typeof fetch>(async () => {
      return new Response('image-binary', {
        status: 200,
        headers: {
          'Content-Type': 'image/avif',
          'Server-Timing': 'transform;dur=12.00',
        },
      });
    });

    const handler = createEdgeHandler({
      getCache: () => cache,
      fetchImpl: originFetch,
    });

    const { ctx: ctx1, flush: flush1 } = createExecutionContext();
    const healthRes = await handler(makeCfRequest('https://cdn.example.com/healthz'), env, ctx1);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ status: 'ok', edge: true });

    // First CDN request -> MISS-EDGE
    const req1 = makeCfRequest('https://cdn.example.com/cdn/mv_pk_123/tr:w-400,f-auto/pic.jpg', {
      headers: { accept: 'image/avif' },
    });
    const res1 = await handler(req1, env, ctx1);
    await flush1();

    expect(res1.status).toBe(200);
    expect(res1.headers.get('X-Cache')).toBe('MISS-EDGE');
    expect(res1.headers.get('Server-Timing')).toContain('edge;dur=');
    expect(res1.headers.get('Server-Timing')).toContain('transform;dur=12.00');
    expect(await res1.text()).toBe('image-binary');
    expect(originFetch).toHaveBeenCalledTimes(1);
    expect(originFetch.mock.calls[0]![0]).toBe(
      'http://localhost:4000/cdn/mv_pk_123/tr:f-auto,w-400/pic.jpg',
    );

    // Second CDN request with differently ordered params -> HIT-EDGE
    const { ctx: ctx2 } = createExecutionContext();
    const req2 = makeCfRequest('https://cdn.example.com/cdn/mv_pk_123/tr:f-auto,w-400/pic.jpg', {
      headers: { accept: 'image/avif' },
    });
    const res2 = await handler(req2, env, ctx2);

    expect(res2.status).toBe(200);
    expect(res2.headers.get('X-Cache')).toBe('HIT-EDGE');
    expect(res2.headers.get('Server-Timing')).toContain('edge;dur=');
    expect(await res2.text()).toBe('image-binary');
    expect(originFetch).toHaveBeenCalledTimes(1);
  });
});
