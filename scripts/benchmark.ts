import { performance } from 'node:perf_hooks';
import { MediaVault } from '@mediavault/node';
import sharp from 'sharp';

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 50);
const HIT_REQUESTS = Number(process.env.HIT_REQUESTS ?? 200);

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx]!;
}

async function main(): Promise<void> {
  const loginRes = await fetch(`${BASE_URL}/v1/auth/dev-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'bench@mediavault.local', name: 'Bench Runner' }),
  });
  if (!loginRes.ok) {
    throw new Error(`dev-login failed (${loginRes.status}). Is the API running on ${BASE_URL}?`);
  }
  const { token } = (await loginRes.json()) as { token: string };

  const projRes = await fetch(`${BASE_URL}/v1/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ name: `bench-${Date.now()}` }),
  });
  const { project, secretKey } = (await projRes.json()) as {
    project: { publicKey: string };
    secretKey: string;
  };

  const mv = new MediaVault({
    publicKey: project.publicKey,
    secretKey,
    cdnBaseUrl: `${BASE_URL}/cdn`,
    apiBaseUrl: `${BASE_URL}/v1`,
  });

  const imgBuffer = await sharp({
    create: {
      width: 1200,
      height: 800,
      channels: 3,
      background: { r: 220, g: 90, b: 40 },
    },
  })
    .png()
    .toBuffer();

  const assetPath = `bench/hero-${Date.now()}.png`;
  await mv.upload({ file: imgBuffer, path: assetPath, contentType: 'image/png' });

  // 1. Stampede coalescing benchmark on brand-new uncached transform
  const stampedeUrl = mv.url({
    path: assetPath,
    transforms: { width: 640, quality: 75, format: 'webp' },
  });

  const stampedeCounts: Record<string, number> = {};
  const stampedeLatencies: number[] = [];

  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      const t0 = performance.now();
      const res = await fetch(stampedeUrl);
      await res.arrayBuffer();
      stampedeLatencies.push(performance.now() - t0);
      const xCache = res.headers.get('x-cache') ?? 'UNKNOWN';
      stampedeCounts[xCache] = (stampedeCounts[xCache] ?? 0) + 1;
      if (res.status !== 200) {
        throw new Error(`Stampede request failed with status ${res.status}`);
      }
    }),
  );

  stampedeLatencies.sort((a, b) => a - b);
  console.log('[benchmark] Stampede coalescing:', {
    concurrency: CONCURRENCY,
    xCacheDistribution: stampedeCounts,
    p50Ms: percentile(stampedeLatencies, 50).toFixed(2),
    p95Ms: percentile(stampedeLatencies, 95).toFixed(2),
    p99Ms: percentile(stampedeLatencies, 99).toFixed(2),
  });

  // 2. Cache hit throughput latency benchmark
  const hitLatencies: number[] = [];
  const hitCounts: Record<string, number> = {};

  for (let i = 0; i < HIT_REQUESTS; i += CONCURRENCY) {
    const batchSize = Math.min(CONCURRENCY, HIT_REQUESTS - i);
    await Promise.all(
      Array.from({ length: batchSize }, async () => {
        const t0 = performance.now();
        const res = await fetch(stampedeUrl);
        await res.arrayBuffer();
        hitLatencies.push(performance.now() - t0);
        const xCache = res.headers.get('x-cache') ?? 'UNKNOWN';
        hitCounts[xCache] = (hitCounts[xCache] ?? 0) + 1;
      }),
    );
  }

  hitLatencies.sort((a, b) => a - b);
  console.log('[benchmark] Cache hit latency:', {
    requests: HIT_REQUESTS,
    concurrency: CONCURRENCY,
    xCacheDistribution: hitCounts,
    p50Ms: percentile(hitLatencies, 50).toFixed(2),
    p95Ms: percentile(hitLatencies, 95).toFixed(2),
    p99Ms: percentile(hitLatencies, 99).toFixed(2),
  });
}

main().catch((err) => {
  console.error('[benchmark] Failed:', err);
  process.exit(1);
});
