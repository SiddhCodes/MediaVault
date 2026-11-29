export const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export function getCdnBaseUrl(): string {
  const explicit = import.meta.env.VITE_CDN_URL?.trim();
  if (explicit) {
    const trimmed = explicit.replace(/\/+$/, '');
    return trimmed.endsWith('/cdn') ? trimmed : `${trimmed}/cdn`;
  }
  const base = (
    API_BASE_URL || (typeof window !== 'undefined' ? window.location.origin : '')
  ).replace(/\/+$/, '');
  return base ? `${base}/cdn` : '/cdn';
}

export interface User {
  id: string;
  googleId: string;
  email: string;
  name: string;
  avatarUrl?: string;
}

export type CropMode = 'fill' | 'fit' | 'contain' | 'cover' | 'attention';
export type OutputFormat = 'auto' | 'avif' | 'webp' | 'jpeg' | 'png';

export interface PresetDefinition {
  w?: number | 'auto';
  h?: number;
  q?: number;
  c?: CropMode;
  f?: OutputFormat;
}

export interface Project {
  id: string;
  ownerId: string;
  name: string;
  publicKey: string;
  secretKeyMasked: string;
  presets: Record<string, PresetDefinition>;
  dailyBandwidthLimitBytes: number;
  requireSignedUrls: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectUsage {
  assetCount: number;
  dailyBandwidthUsedBytes: number;
  dailyBandwidthLimitBytes: number;
  presetCount: number;
}

export interface Asset {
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

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const targetUrl = url.startsWith('http://') || url.startsWith('https://')
    ? url
    : `${API_BASE_URL}${url}`;

  const res = await fetch(targetUrl, {
    ...init,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  const payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};

  if (!res.ok) {
    const err = payload.error as { message?: string; code?: string } | undefined;
    throw new ApiError(
      err?.message ?? `Request failed (${res.status})`,
      res.status,
      err?.code ?? 'API_ERROR',
    );
  }

  return payload as T;
}

export async function getMe(): Promise<User | null> {
  try {
    const data = await requestJson<{ user: User }>('/v1/auth/me');
    return data.user;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      return null;
    }
    throw err;
  }
}

export async function devLogin(email: string, name?: string): Promise<User> {
  const data = await requestJson<{ user: User }>('/v1/auth/dev-login', {
    method: 'POST',
    body: JSON.stringify({ email, ...(name ? { name } : {}) }),
  });
  return data.user;
}

export async function logout(): Promise<void> {
  await requestJson<{ ok: boolean }>('/v1/auth/logout', { method: 'POST' });
}

export async function listProjects(): Promise<Project[]> {
  const data = await requestJson<{ projects: Project[] }>('/v1/projects');
  return data.projects;
}

export async function createProject(input: {
  name: string;
  presets?: Record<string, PresetDefinition>;
  requireSignedUrls?: boolean;
}): Promise<{ project: Project; secretKey: string }> {
  return requestJson<{ project: Project; secretKey: string }>('/v1/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getProjectUsage(projectId: string): Promise<ProjectUsage> {
  const data = await requestJson<{ usage: ProjectUsage }>(`/v1/projects/${projectId}/usage`);
  return data.usage;
}

export async function updateProjectPresets(
  projectId: string,
  presets: Record<string, PresetDefinition>,
): Promise<Project> {
  const data = await requestJson<{ project: Project }>(`/v1/projects/${projectId}/presets`, {
    method: 'PATCH',
    body: JSON.stringify({ presets }),
  });
  return data.project;
}

export async function updateProjectSettings(
  projectId: string,
  patch: { requireSignedUrls?: boolean; name?: string },
): Promise<Project> {
  const data = await requestJson<{ project: Project }>(`/v1/projects/${projectId}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return data.project;
}

export async function rotateSecretKey(
  projectId: string,
): Promise<{ project: Project; secretKey: string }> {
  return requestJson<{ project: Project; secretKey: string }>(
    `/v1/projects/${projectId}/rotate-key`,
    { method: 'POST' },
  );
}

export async function deleteProject(
  projectId: string,
): Promise<{ deleted: boolean; id: string; name: string }> {
  return requestJson<{ deleted: boolean; id: string; name: string }>(
    `/v1/projects/${encodeURIComponent(projectId)}`,
    { method: 'DELETE' },
  );
}

export async function listAssets(
  projectId: string,
  options: { prefix?: string; limit?: number } = {},
): Promise<Asset[]> {
  const qs = new URLSearchParams();
  if (options.prefix) qs.set('prefix', options.prefix);
  if (options.limit) qs.set('limit', String(options.limit));
  const query = qs.toString();

  const data = await requestJson<{ assets: Asset[] }>(
    `/v1/assets${query ? `?${query}` : ''}`,
    {
      headers: { 'X-Project-Id': projectId },
    },
  );
  return data.assets;
}

function putFileWithProgress(
  uploadUrl: string,
  file: File,
  contentType: string,
  onProgress: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', contentType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new ApiError(`Direct storage upload failed (${xhr.status})`, xhr.status, 'STORAGE_PUT_ERROR'));
      }
    };

    xhr.onerror = () => {
      reject(
        new ApiError(
          'Direct storage upload blocked or failed (check S3 bucket CORS policy)',
          0,
          'NETWORK_ERROR',
        ),
      );
    };

    xhr.send(file);
  });
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export async function uploadAssetFlow(input: {
  projectId: string;
  file: File;
  path: string;
  tags?: string[];
  onProgress?: (pct: number) => void;
}): Promise<Asset> {
  if (input.file.size > MAX_UPLOAD_BYTES) {
    throw new ApiError('File exceeds maximum allowed upload size of 10 MB', 400, 'FILE_TOO_LARGE');
  }

  const contentType = input.file.type || 'application/octet-stream';
  const presign = await requestJson<{
    uploadUrl: string;
    storageKey: string;
    path: string;
  }>('/v1/assets/presign', {
    method: 'POST',
    headers: { 'X-Project-Id': input.projectId },
    body: JSON.stringify({
      path: input.path,
      contentType,
      sizeBytes: input.file.size,
    }),
  });

  await putFileWithProgress(
    presign.uploadUrl,
    input.file,
    contentType,
    input.onProgress ?? (() => {}),
  );

  const confirmed = await requestJson<{ asset: Asset }>('/v1/assets/confirm', {
    method: 'POST',
    headers: { 'X-Project-Id': input.projectId },
    body: JSON.stringify({
      path: presign.path,
      tags: input.tags ?? [],
    }),
  });

  return confirmed.asset;
}

export async function purgeAsset(
  projectId: string,
  path: string,
): Promise<{ path: string; deletedDerivedCount: number }> {
  return requestJson<{ path: string; deletedDerivedCount: number }>('/v1/assets/purge', {
    method: 'POST',
    headers: { 'X-Project-Id': projectId },
    body: JSON.stringify({ path }),
  });
}

export async function deleteAsset(
  projectId: string,
  assetId: string,
): Promise<{ deleted: boolean; id: string; path: string }> {
  return requestJson<{ deleted: boolean; id: string; path: string }>(
    `/v1/assets/${encodeURIComponent(assetId)}`,
    {
      method: 'DELETE',
      headers: { 'X-Project-Id': projectId },
    },
  );
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** idx;
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
