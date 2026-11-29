export interface Env {
  ORIGIN_BASE_URL: string;
}

export type NegotiatedAcceptBucket = 'avif' | 'webp' | 'jpeg';

export interface CanonicalizedEdgeUrl {
  normalizedPathname: string;
  hasTransform: boolean;
  hasAutoWidth: boolean;
  hasAutoFormat: boolean;
}

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export function canonicalizeTransformSegment(rawParams: string): {
  canonical: string;
  hasAutoWidth: boolean;
  hasAutoFormat: boolean;
} {
  const tokens = rawParams
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  const pairs: Array<[string, string, string]> = [];
  let hasAutoWidth = false;
  let hasAutoFormat = false;
  let hasExplicitFormat = false;

  for (const token of tokens) {
    const dashIdx = token.indexOf('-');
    if (dashIdx <= 0) {
      pairs.push([token, '', token]);
      continue;
    }
    const key = token.slice(0, dashIdx);
    const val = token.slice(dashIdx + 1);

    if (key === 'w' && val === 'auto') {
      hasAutoWidth = true;
    }
    if (key === 'f') {
      hasExplicitFormat = true;
      if (val === 'auto') {
        hasAutoFormat = true;
      }
    }
    pairs.push([key, val, `${key}-${val}`]);
  }

  if (!hasExplicitFormat) {
    hasAutoFormat = true;
  }

  pairs.sort(([keyA, , rawA], [keyB, , rawB]) => {
    const cmp = keyA.localeCompare(keyB);
    return cmp !== 0 ? cmp : rawA.localeCompare(rawB);
  });

  return {
    canonical: pairs.map(([, , raw]) => raw).join(','),
    hasAutoWidth,
    hasAutoFormat,
  };
}

export function canonicalizeEdgePathname(pathname: string): CanonicalizedEdgeUrl {
  const segments = pathname.split('/').filter((s) => s.length > 0);
  // Expect /cdn/:publicKey/tr:<params>/... or /cdn/:publicKey/...
  if (segments.length >= 4 && segments[0] === 'cdn' && segments[2]?.startsWith('tr:')) {
    const rawParams = segments[2].slice(3);
    if (rawParams.length > 0) {
      const { canonical, hasAutoWidth, hasAutoFormat } = canonicalizeTransformSegment(rawParams);
      const updated = [segments[0], segments[1]!, `tr:${canonical}`, ...segments.slice(3)];
      return {
        normalizedPathname: `/${updated.join('/')}`,
        hasTransform: true,
        hasAutoWidth,
        hasAutoFormat,
      };
    }
  }

  return {
    normalizedPathname: `/${segments.join('/')}`,
    hasTransform: false,
    hasAutoWidth: false,
    hasAutoFormat: false,
  };
}

export function negotiateAcceptBucket(headers: Headers): NegotiatedAcceptBucket {
  const accept = (headers.get('accept') ?? '').toLowerCase();
  const saveData = headers.get('save-data')?.trim().toLowerCase() === 'on';

  if (accept.includes('image/avif')) {
    return 'avif';
  }
  if (saveData) {
    const hasExplicitImageConstraints =
      accept.includes('image/') && !accept.includes('image/*') && !accept.includes('*/*');
    if (!hasExplicitImageConstraints) {
      return 'avif';
    }
  }
  if (accept.includes('image/webp')) {
    return 'webp';
  }
  return 'jpeg';
}

function detectDeviceBucket(userAgent: string | null): 'mobile' | 'tablet' | 'desktop' {
  if (!userAgent) return 'desktop';
  if (/mobile|iphone|ipod|android.*mobile|windows phone|blackberry|opera mini|iemobile/i.test(userAgent)) {
    return 'mobile';
  }
  if (/ipad|tablet|playbook|silk|kindle|android(?!.*mobile)/i.test(userAgent)) {
    return 'tablet';
  }
  return 'desktop';
}

export function buildEdgeCacheKey(request: Request): {
  cacheKey: Request;
  canonical: CanonicalizedEdgeUrl;
} {
  const url = new URL(request.url);
  const canonical = canonicalizeEdgePathname(url.pathname);
  const cacheUrl = new URL(`${url.origin}${canonical.normalizedPathname}${url.search}`);

  if (canonical.hasAutoWidth || canonical.hasAutoFormat) {
    const acceptBucket = negotiateAcceptBucket(request.headers);
    const viewportWidth = request.headers.get('sec-ch-viewport-width')?.trim() || '';
    const dpr = request.headers.get('sec-ch-dpr')?.trim() || '1';
    const saveData =
      request.headers.get('save-data')?.trim().toLowerCase() === 'on' ? 'on' : 'off';

    cacheUrl.searchParams.set('__mv_fmt', acceptBucket);
    cacheUrl.searchParams.set('__mv_sd', saveData);

    if (canonical.hasAutoWidth) {
      const vwPart = viewportWidth || `ua_${detectDeviceBucket(request.headers.get('user-agent'))}`;
      cacheUrl.searchParams.set('__mv_vw', vwPart);
      cacheUrl.searchParams.set('__mv_dpr', dpr);
    }
  }

  return {
    cacheKey: new Request(cacheUrl.toString(), { method: 'GET' }),
    canonical,
  };
}

export interface EdgeHandlerDeps {
  getCache?: () => Cache;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function appendServerTiming(existing: string | null, edgeDurMs: number): string {
  const edgeMetric = `edge;dur=${edgeDurMs.toFixed(2)}`;
  return existing ? `${existing}, ${edgeMetric}` : edgeMetric;
}

export function createEdgeHandler(deps: EdgeHandlerDeps = {}): ExportedHandlerFetchHandler<Env> {
  const getCache = deps.getCache ?? (() => caches.default);
  const fetchFn = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => performance.now());

  return async (request: Request, env: Env, ctx: ExecutionContext): Promise<Response> => {
    const start = now();
    const url = new URL(request.url);
    const originBase = env.ORIGIN_BASE_URL.replace(/\/+$/, '');

    if (request.method === 'GET' && url.pathname === '/healthz') {
      return new Response(JSON.stringify({ status: 'ok', edge: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const isCdnRoute = url.pathname.startsWith('/cdn/');
    const isCacheableMethod = request.method === 'GET' || request.method === 'HEAD';

    if (!isCdnRoute || !isCacheableMethod) {
      return fetchFn(`${originBase}${url.pathname}${url.search}`, request);
    }

    const cache = getCache();
    const { cacheKey, canonical } = buildEdgeCacheKey(request);

    const cached = await cache.match(cacheKey);
    if (cached) {
      const elapsed = now() - start;
      const headers = new Headers(cached.headers);
      headers.set('X-Cache', 'HIT-EDGE');
      headers.set('Server-Timing', appendServerTiming(headers.get('Server-Timing'), elapsed));

      return new Response(request.method === 'HEAD' ? null : cached.body, {
        status: cached.status,
        statusText: cached.statusText,
        headers,
      });
    }

    // Preserve exact pathname when query carries an HMAC signature so origin signature check matches
    const originPathname = url.searchParams.has('sig')
      ? url.pathname
      : canonical.normalizedPathname;
    const originUrl = `${originBase}${originPathname}${url.search}`;

    const forwardHeaders = new Headers();
    for (const headerName of [
      'accept',
      'sec-ch-viewport-width',
      'sec-ch-dpr',
      'save-data',
      'user-agent',
    ]) {
      const value = request.headers.get(headerName);
      if (value !== null) {
        forwardHeaders.set(headerName, value);
      }
    }

    const originResponse = await fetchFn(originUrl, {
      method: request.method,
      headers: forwardHeaders,
    });

    const elapsed = now() - start;
    const responseHeaders = new Headers(originResponse.headers);
    responseHeaders.set('X-Cache', 'MISS-EDGE');
    responseHeaders.set(
      'Server-Timing',
      appendServerTiming(responseHeaders.get('Server-Timing'), elapsed),
    );

    if (originResponse.status === 200 && request.method === 'GET') {
      const cacheHeaders = new Headers(originResponse.headers);
      cacheHeaders.set('Cache-Control', IMMUTABLE_CACHE_CONTROL);

      const toCache = new Response(originResponse.clone().body, {
        status: 200,
        statusText: 'OK',
        headers: cacheHeaders,
      });
      ctx.waitUntil(cache.put(cacheKey, toCache));
    }

    return new Response(request.method === 'HEAD' ? null : originResponse.body, {
      status: originResponse.status,
      statusText: originResponse.statusText,
      headers: responseHeaders,
    });
  };
}

export default {
  fetch: createEdgeHandler(),
} satisfies ExportedHandler<Env>;
