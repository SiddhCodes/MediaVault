import { afterEach, describe, expect, it, vi } from 'vitest';
import { MediaVault } from '../src/client.js';
import { MediaVaultError } from '../src/errors.js';

const PUBLIC_KEY = 'mv_pk_live_0123456789abcdef0123456789abcdef';
const SECRET_KEY = 'mv_sk_live_fedcba9876543210fedcba9876543210';

function createClient(secretKey: string | null = SECRET_KEY) {
  return new MediaVault({
    publicKey: PUBLIC_KEY,
    secretKey: secretKey ?? undefined,
    cdnBaseUrl: 'http://localhost:4000/cdn',
    apiBaseUrl: 'http://localhost:4000/v1',
  });
}

describe('MediaVault control plane API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('performs 3-step presign -> PUT -> confirm upload flow', async () => {
    const confirmedAsset = {
      id: 'asset_1',
      projectId: 'proj_1',
      path: 'avatars/user-1.png',
      storageKey: 'origin/proj_1/avatars/user-1.png',
      mimeType: 'image/png',
      sizeBytes: 12,
      width: 100,
      height: 100,
      blurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
      tags: ['avatar'],
      createdAt: '2026-11-29T00:00:00.000Z',
      updatedAt: '2026-11-29T00:00:00.000Z',
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            uploadUrl: 'https://r2.example.com/presigned-put',
            storageKey: 'origin/proj_1/avatars/user-1.png',
            path: 'avatars/user-1.png',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ asset: confirmedAsset }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    vi.stubGlobal('fetch', fetchMock);

    const mv = createClient();
    const result = await mv.upload({
      file: Buffer.from('fake-png-bin'),
      path: '/avatars/user-1.png',
      contentType: 'image/png',
      tags: ['avatar'],
    });

    expect(result).toEqual(confirmedAsset);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Step 1: presign
    const [presignUrl, presignInit] = fetchMock.mock.calls[0]!;
    expect(presignUrl).toBe('http://localhost:4000/v1/assets/presign');
    expect(presignInit?.method).toBe('POST');
    expect(new Headers(presignInit?.headers).get('Authorization')).toBe(`Bearer ${SECRET_KEY}`);
    expect(JSON.parse(String(presignInit?.body))).toEqual({
      path: 'avatars/user-1.png',
      contentType: 'image/png',
    });

    // Step 2: PUT binary
    const [putUrl, putInit] = fetchMock.mock.calls[1]!;
    expect(putUrl).toBe('https://r2.example.com/presigned-put');
    expect(putInit?.method).toBe('PUT');
    expect(new Headers(putInit?.headers).get('Content-Type')).toBe('image/png');

    // Step 3: confirm
    const [confirmUrl, confirmInit] = fetchMock.mock.calls[2]!;
    expect(confirmUrl).toBe('http://localhost:4000/v1/assets/confirm');
    expect(confirmInit?.method).toBe('POST');
    expect(JSON.parse(String(confirmInit?.body))).toEqual({
      path: 'avatars/user-1.png',
      storageKey: 'origin/proj_1/avatars/user-1.png',
      tags: ['avatar'],
    });
  });

  it('calls getUploadAuth, listAssets, and purge with expected payloads', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            uploadUrl: 'https://r2.example.com/client-put',
            storageKey: 'origin/proj_1/docs/cover.jpg',
            path: 'docs/cover.jpg',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            assets: [{ id: 'a1', path: 'docs/cover.jpg' }],
            nextCursor: 'cursor_2',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            path: 'docs/cover.jpg',
            deletedDerivedCount: 4,
          }),
          { status: 200 },
        ),
      );

    vi.stubGlobal('fetch', fetchMock);

    const mv = createClient();

    const auth = await mv.getUploadAuth({
      path: 'docs/cover.jpg',
      contentType: 'image/jpeg',
    });
    expect(auth).toEqual({
      uploadUrl: 'https://r2.example.com/client-put',
      storageKey: 'origin/proj_1/docs/cover.jpg',
      path: 'docs/cover.jpg',
    });

    const list = await mv.listAssets({ prefix: 'docs/', limit: 20, cursor: 'cursor_1' });
    expect(list.items).toHaveLength(1);
    expect(list.nextCursor).toBe('cursor_2');
    expect(fetchMock.mock.calls[1]![0]).toBe(
      'http://localhost:4000/v1/assets?prefix=docs%2F&limit=20&cursor=cursor_1',
    );

    const purged = await mv.purge('/docs/cover.jpg');
    expect(purged).toEqual({
      purged: true,
      path: 'docs/cover.jpg',
      deletedDerivedCount: 4,
    });
    expect(fetchMock.mock.calls[2]![0]).toBe('http://localhost:4000/v1/assets/purge');
  });

  it('throws MediaVaultError on HTTP error responses or missing secretKey', async () => {
    const noSecret = createClient(null);
    await expect(
      noSecret.getUploadAuth({ path: 'a.jpg', contentType: 'image/jpeg' }),
    ).rejects.toMatchObject({
      name: 'MediaVaultError',
      status: 400,
      code: 'MISSING_SECRET_KEY',
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 'NOT_FOUND',
            message: 'Uploaded object not found',
            details: { path: 'missing.png' },
          },
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const mv = createClient();
    await expect(mv.purge('missing.png')).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof MediaVaultError &&
        err.status === 404 &&
        err.code === 'NOT_FOUND' &&
        err.message === 'Uploaded object not found' &&
        typeof err.details === 'object'
      );
    });
  });

  it('calls DELETE /assets/:id via deleteAsset()', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          deleted: true,
          id: 'asset_123',
          path: 'gallery/photo.png',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const mv = createClient();
    const res = await mv.deleteAsset('asset_123');

    expect(res).toEqual({
      deleted: true,
      id: 'asset_123',
      path: 'gallery/photo.png',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://localhost:4000/v1/assets/asset_123');
    expect(init?.method).toBe('DELETE');
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${SECRET_KEY}`);
  });
});
