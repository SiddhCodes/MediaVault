import { MediaVaultError } from './errors.js';
import { normalizeControlPlanePath } from './url.js';

export interface AssetRecord {
  id: string;
  projectId: string;
  path: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  blurhash: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface UploadOptions {
  file: Buffer | Uint8Array | Blob;
  path: string;
  contentType: string;
  tags?: string[];
}

export interface UploadAuthOptions {
  path: string;
  contentType: string;
}

export interface UploadAuthResult {
  uploadUrl: string;
  storageKey: string;
  path: string;
}

export interface ListAssetsQuery {
  prefix?: string;
  limit?: number;
  cursor?: string;
}

export interface ListAssetsResult {
  items: AssetRecord[];
  nextCursor?: string;
}

export interface PurgeResult {
  purged: boolean;
  path: string;
  deletedDerivedCount?: number;
}

export interface DeleteAssetResult {
  deleted: boolean;
  id: string;
  path: string;
}

export interface ApiContext {
  apiBaseUrl: string;
  secretKey?: string;
  fetchImpl?: typeof fetch;
}

interface ErrorResponseBody {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
  message?: string;
  code?: string;
}

function assertSecretKey(secretKey: string | undefined): string {
  if (!secretKey) {
    throw new MediaVaultError(
      'secretKey is required for control plane operations',
      400,
      'MISSING_SECRET_KEY',
    );
  }
  return secretKey;
}

async function parseErrorResponse(res: Response): Promise<MediaVaultError> {
  const fallbackMessage = `MediaVault API request failed with status ${res.status}`;
  try {
    const text = await res.text();
    if (!text) {
      return new MediaVaultError(fallbackMessage, res.status, 'API_ERROR');
    }
    const parsed = JSON.parse(text) as ErrorResponseBody;
    const message = parsed.error?.message ?? parsed.message ?? fallbackMessage;
    const code = parsed.error?.code ?? parsed.code ?? 'API_ERROR';
    const details = parsed.error?.details;
    return new MediaVaultError(message, res.status, code, details);
  } catch {
    return new MediaVaultError(fallbackMessage, res.status, 'API_ERROR');
  }
}

async function requestJson<T>(
  ctx: ApiContext,
  endpointPath: string,
  init: RequestInit,
): Promise<T> {
  const secretKey = assertSecretKey(ctx.secretKey);
  const fetchFn = ctx.fetchImpl ?? fetch;

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${secretKey}`);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetchFn(`${ctx.apiBaseUrl}${endpointPath}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return (await res.json()) as T;
}

export async function getUploadAuth(
  ctx: ApiContext,
  options: UploadAuthOptions,
): Promise<UploadAuthResult> {
  if (!options.contentType.trim()) {
    throw new MediaVaultError('contentType is required', 400, 'INVALID_CONTENT_TYPE');
  }

  const normalizedPath = normalizeControlPlanePath(options.path);
  const data = await requestJson<{ uploadUrl: string; storageKey: string; path: string }>(
    ctx,
    '/assets/presign',
    {
      method: 'POST',
      body: JSON.stringify({
        path: normalizedPath,
        contentType: options.contentType,
      }),
    },
  );

  return {
    uploadUrl: data.uploadUrl,
    storageKey: data.storageKey,
    path: data.path,
  };
}

export async function uploadAsset(
  ctx: ApiContext,
  options: UploadOptions,
): Promise<AssetRecord> {
  const presigned = await getUploadAuth(ctx, {
    path: options.path,
    contentType: options.contentType,
  });

  const fetchFn = ctx.fetchImpl ?? fetch;
  const body =
    options.file instanceof Uint8Array && !(options.file instanceof Buffer)
      ? options.file
      : Buffer.isBuffer(options.file)
        ? new Uint8Array(options.file)
        : options.file;

  const putRes = await fetchFn(presigned.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': options.contentType,
    },
    body: body as BodyInit,
  });

  if (!putRes.ok) {
    throw await parseErrorResponse(putRes);
  }

  const confirmed = await requestJson<AssetRecord | { asset: AssetRecord }>(
    ctx,
    '/assets/confirm',
    {
      method: 'POST',
      body: JSON.stringify({
        path: presigned.path,
        storageKey: presigned.storageKey,
        ...(options.tags !== undefined ? { tags: options.tags } : {}),
      }),
    },
  );

  return 'asset' in confirmed ? confirmed.asset : confirmed;
}

export async function listAssets(
  ctx: ApiContext,
  query: ListAssetsQuery = {},
): Promise<ListAssetsResult> {
  const search = new URLSearchParams();
  if (query.prefix !== undefined) {
    search.set('prefix', query.prefix);
  }
  if (query.limit !== undefined) {
    search.set('limit', String(query.limit));
  }
  if (query.cursor !== undefined) {
    search.set('cursor', query.cursor);
  }

  const qs = search.toString();
  const data = await requestJson<{
    items?: AssetRecord[];
    assets?: AssetRecord[];
    nextCursor?: string;
  }>(ctx, `/assets${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });

  return {
    items: data.items ?? data.assets ?? [],
    ...(data.nextCursor !== undefined ? { nextCursor: data.nextCursor } : {}),
  };
}

export async function purgeAsset(ctx: ApiContext, path: string): Promise<PurgeResult> {
  const normalizedPath = normalizeControlPlanePath(path);
  const data = await requestJson<{
    purged?: boolean;
    path?: string;
    deletedDerivedCount?: number;
  }>(ctx, '/assets/purge', {
    method: 'POST',
    body: JSON.stringify({ path: normalizedPath }),
  });

  return {
    purged: data.purged ?? true,
    path: data.path ?? normalizedPath,
    ...(data.deletedDerivedCount !== undefined
      ? { deletedDerivedCount: data.deletedDerivedCount }
      : {}),
  };
}

export async function deleteAsset(
  ctx: ApiContext,
  assetId: string,
): Promise<DeleteAssetResult> {
  const id = assetId.trim();
  if (!id) {
    throw new MediaVaultError('assetId is required', 400, 'INVALID_ASSET_ID');
  }

  const data = await requestJson<{
    deleted?: boolean;
    id?: string;
    path?: string;
  }>(ctx, `/assets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

  return {
    deleted: data.deleted ?? true,
    id: data.id ?? id,
    path: data.path ?? '',
  };
}
