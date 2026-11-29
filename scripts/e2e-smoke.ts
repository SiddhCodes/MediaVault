import assert from 'node:assert/strict';
import { MediaVault } from '@mediavault/node';
import sharp from 'sharp';

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
const CDN_BASE_URL = `${BASE_URL}/cdn`;
const API_BASE_URL = `${BASE_URL}/v1`;

async function main(): Promise<void> {
  console.log(`[smoke] Target MediaVault API: ${BASE_URL}`);

  // 1. Health check
  const healthRes = await fetch(`${BASE_URL}/healthz`);
  assert.equal(healthRes.status, 200, 'Expected /healthz to return 200');

  // 2. Dev login + create project
  const loginRes = await fetch(`${API_BASE_URL}/auth/dev-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'smoke-test@mediavault.local', name: 'Smoke Runner' }),
  });
  assert.equal(loginRes.status, 200, `dev-login failed with ${loginRes.status}`);
  const { token } = (await loginRes.json()) as { token: string };
  assert.ok(token.startsWith('mv_sess_'), 'Expected mv_sess_ token');

  const projRes = await fetch(`${API_BASE_URL}/projects`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      name: `smoke-project-${Date.now()}`,
      presets: {
        avatar: { w: 256, h: 256, c: 'attention', q: 85, f: 'auto' },
      },
    }),
  });
  assert.equal(projRes.status, 201, `project creation failed with ${projRes.status}`);
  const { project, secretKey } = (await projRes.json()) as {
    project: { publicKey: string };
    secretKey: string;
  };
  assert.ok(project.publicKey.startsWith('mv_pk_live_'));
  assert.ok(secretKey.startsWith('mv_sk_live_'));
  console.log(`[smoke] Created project ${project.publicKey}`);

  // 3. Initialize @mediavault/node SDK & upload an 800x600 PNG generated with sharp
  const mv = new MediaVault({
    publicKey: project.publicKey,
    secretKey,
    cdnBaseUrl: CDN_BASE_URL,
    apiBaseUrl: API_BASE_URL,
  });

  const pngBuffer = await sharp({
    create: {
      width: 800,
      height: 600,
      channels: 4,
      background: { r: 32, g: 128, b: 224, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

  const assetPath = `smoke/sample-${Date.now()}.png`;
  const uploaded = await mv.upload({
    file: pngBuffer,
    path: assetPath,
    contentType: 'image/png',
    tags: ['smoke', 'e2e'],
  });

  assert.equal(uploaded.width, 800, 'Expected uploaded width 800');
  assert.equal(uploaded.height, 600, 'Expected uploaded height 600');
  assert.ok(uploaded.blurhash && uploaded.blurhash.length > 0, 'Expected non-empty blurhash');
  console.log(
    `[smoke] Uploaded asset ${uploaded.path} (${uploaded.width}x${uploaded.height}, blurhash=${uploaded.blurhash})`,
  );

  // 4. Fetch w-400,f-avif twice -> MISS then HIT
  const avifUrl = mv.url({
    path: assetPath,
    transforms: { width: 400, format: 'avif' },
  });

  const missRes = await fetch(avifUrl);
  assert.equal(missRes.status, 200);
  await missRes.arrayBuffer();
  console.log(
    `[smoke] AVIF #1 -> X-Cache=${missRes.headers.get('x-cache')} Server-Timing=${missRes.headers.get('server-timing')}`,
  );
  assert.equal(missRes.headers.get('x-cache'), 'MISS');

  const hitRes = await fetch(avifUrl);
  assert.equal(hitRes.status, 200);
  await hitRes.arrayBuffer();
  console.log(
    `[smoke] AVIF #2 -> X-Cache=${hitRes.headers.get('x-cache')} Server-Timing=${hitRes.headers.get('server-timing')}`,
  );
  assert.equal(hitRes.headers.get('x-cache'), 'HIT');

  // 5. Fetch w-auto with mobile Client Hints
  const autoUrl = mv.url({
    path: assetPath,
    transforms: { width: 'auto', format: 'auto' },
  });
  const mobileRes = await fetch(autoUrl, {
    headers: {
      Accept: 'image/webp,image/png,*/*',
      'Sec-CH-Viewport-Width': '390',
      'Sec-CH-DPR': '2',
    },
  });
  assert.equal(mobileRes.status, 200);
  assert.equal(mobileRes.headers.get('content-type'), 'image/webp');
  await mobileRes.arrayBuffer();
  console.log(
    `[smoke] w-auto mobile -> X-Cache=${mobileRes.headers.get('x-cache')} Server-Timing=${mobileRes.headers.get('server-timing')}`,
  );

  // 6. Signed URL verification & invalid/expired rejection
  const signedUrl = mv.url({
    path: assetPath,
    transforms: { width: 320, format: 'webp' },
    signed: true,
    expiresInSeconds: 120,
  });
  const signedOk = await fetch(signedUrl);
  assert.equal(signedOk.status, 200, 'Expected signed URL to return 200');
  await signedOk.arrayBuffer();
  console.log(
    `[smoke] Signed URL -> X-Cache=${signedOk.headers.get('x-cache')} Server-Timing=${signedOk.headers.get('server-timing')}`,
  );

  const tamperedUrl = signedUrl.replace('w-320', 'w-321');
  const tamperedRes = await fetch(tamperedUrl);
  assert.ok(
    tamperedRes.status === 401 || tamperedRes.status === 403,
    `Expected tampered signature to fail with 401/403, got ${tamperedRes.status}`,
  );

  const expiredUrlObj = new URL(signedUrl);
  expiredUrlObj.searchParams.set('exp', '1000');
  const expiredRes = await fetch(expiredUrlObj.toString());
  assert.ok(
    expiredRes.status === 401 || expiredRes.status === 403,
    `Expected expired signature to fail with 401/403, got ${expiredRes.status}`,
  );
  console.log('[smoke] Verified tampered & expired URL signature rejection');

  // 7. Purge derived variants and verify next fetch is a MISS again
  const purged = await mv.purge(assetPath);
  assert.equal(purged.purged, true);
  console.log(`[smoke] Purged derived variants for ${purged.path}`);

  const afterPurgeRes = await fetch(avifUrl);
  assert.equal(afterPurgeRes.status, 200);
  await afterPurgeRes.arrayBuffer();
  assert.equal(afterPurgeRes.headers.get('x-cache'), 'MISS');
  console.log(`[smoke] Post-purge AVIF -> X-Cache=${afterPurgeRes.headers.get('x-cache')}`);

  console.log('[smoke] All end-to-end smoke checks passed!');
}

main().catch((err) => {
  console.error('[smoke] Failed:', err);
  process.exit(1);
});
