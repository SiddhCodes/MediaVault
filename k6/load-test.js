import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');
const PUBLIC_KEY = __ENV.PUBLIC_KEY || 'mv_pk_live_demo';
const ASSET_PATH = (__ENV.ASSET_PATH || 'smoke/sample.png').replace(/^\/+/, '');

export const options = {
  scenarios: {
    cache_hit_throughput: {
      executor: 'constant-vus',
      vus: 50,
      duration: '15s',
      exec: 'cacheHitThroughput',
    },
    stampede_coalescing: {
      executor: 'per-vu-iterations',
      vus: 50,
      iterations: 1,
      startTime: '16s',
      exec: 'stampedeCoalescing',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{scenario:cache_hit_throughput}': ['p(95)<50'],
    'http_req_failed{scenario:stampede_coalescing}': ['rate==0'],
  },
};

export function setup() {
  // Warm up cached variant before starting cache_hit_throughput
  const cachedUrl = `${BASE_URL}/cdn/${PUBLIC_KEY}/tr:f-avif,w-400/${ASSET_PATH}`;
  const warmup = http.get(cachedUrl);
  check(warmup, {
    'warmup returned 200': (r) => r.status === 200,
  });

  return {
    cachedUrl,
    uncachedUrl: `${BASE_URL}/cdn/${PUBLIC_KEY}/tr:f-webp,q-75,w-640/${ASSET_PATH}`,
  };
}

export function cacheHitThroughput(data) {
  const res = http.get(data.cachedUrl);
  check(res, {
    'cache_hit status is 200': (r) => r.status === 200,
    'cache_hit X-Cache is HIT or HIT-EDGE': (r) => {
      const hdr = r.headers['X-Cache'] || r.headers['x-cache'];
      return hdr === 'HIT' || hdr === 'HIT-EDGE';
    },
  });
}

export function stampedeCoalescing(data) {
  const res = http.get(data.uncachedUrl);
  check(res, {
    'stampede status is 200': (r) => r.status === 200,
    'stampede X-Cache valid': (r) => {
      const hdr = r.headers['X-Cache'] || r.headers['x-cache'];
      return hdr === 'MISS' || hdr === 'COALESCED' || hdr === 'HIT';
    },
  });
}
