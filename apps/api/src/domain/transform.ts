import { createHash } from 'node:crypto';
import { ValidationError } from './errors.js';

export const CDN_BREAKPOINT_BUCKETS = [360, 480, 640, 768, 1024, 1280, 1600, 1920] as const;

export const DEFAULT_MAX_WIDTH = 4096;
export const DEFAULT_MAX_HEIGHT = 4096;
export const DEFAULT_QUALITY = 80;
export const SAVE_DATA_MAX_QUALITY = 65;

export type CropMode = 'fill' | 'fit' | 'contain' | 'cover' | 'attention';
export type InputFormat = 'auto' | 'avif' | 'webp' | 'jpeg' | 'png';
export type OutputFormat = 'avif' | 'webp' | 'jpeg' | 'png';

export interface TransformLimits {
  maxWidth?: number;
  maxHeight?: number;
}

export interface PresetDefinition {
  w?: number | 'auto';
  h?: number;
  q?: number;
  c?: CropMode;
  f?: InputFormat;
}

export interface ParsedTransformParams {
  w?: number | 'auto';
  h?: number;
  q: number;
  c?: CropMode;
  f: InputFormat;
  p?: string;
  hasExplicitQ: boolean;
  hasExplicitF: boolean;
}

export interface ParsedTransformUrl {
  publicKey: string;
  assetPath: string;
  hasTransform: boolean;
  rawTransform: string | null;
  params: ParsedTransformParams;
}

export interface ResolvedTransformParams {
  w?: number;
  h?: number;
  q: number;
  c?: CropMode;
  f: OutputFormat;
}

export interface CanonicalTransformResult {
  resolved: ResolvedTransformParams;
  canonical: string;
  paramsHash: string;
}

export type HeaderMap = Record<string, string | string[] | undefined>;

const VALID_CROPS = new Set<CropMode>(['fill', 'fit', 'contain', 'cover', 'attention']);
const VALID_FORMATS = new Set<InputFormat>(['auto', 'avif', 'webp', 'jpeg', 'png']);
const PRESET_NAME_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const POSITIVE_INT_REGEX = /^\d+$/;

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function getHeader(headers: HeaderMap, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      if (Array.isArray(v)) {
        return v[0];
      }
      return v;
    }
  }
  return undefined;
}

function parsePositiveHeaderNumber(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) {
    return undefined;
  }
  return num;
}

export function normalizeAssetPath(rawPath: string): string {
  const trimmed = rawPath.replace(/^\/+/, '');
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('\\')) {
    throw new ValidationError('Invalid asset path');
  }
  const segments = trimmed.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw new ValidationError('Invalid asset path segment');
    }
  }
  return segments.join('/');
}

export function parseTransformParams(
  rawParams: string,
  limits: TransformLimits = {},
): ParsedTransformParams {
  const maxWidth = limits.maxWidth ?? DEFAULT_MAX_WIDTH;
  const maxHeight = limits.maxHeight ?? DEFAULT_MAX_HEIGHT;

  const trimmed = rawParams.trim();
  if (!trimmed) {
    throw new ValidationError('Transformation parameters cannot be empty');
  }

  const result: ParsedTransformParams = {
    q: DEFAULT_QUALITY,
    f: 'auto',
    hasExplicitQ: false,
    hasExplicitF: false,
  };

  const tokens = trimmed.split(',');
  for (const rawToken of tokens) {
    const token = rawToken.trim();
    if (!token) {
      throw new ValidationError(`Invalid empty transformation parameter in "${rawParams}"`);
    }

    const dashIdx = token.indexOf('-');
    if (dashIdx <= 0 || dashIdx === token.length - 1) {
      throw new ValidationError(`Malformed transformation parameter "${token}"`);
    }

    const key = token.slice(0, dashIdx);
    const value = token.slice(dashIdx + 1);

    switch (key) {
      case 'w': {
        if (value === 'auto') {
          result.w = 'auto';
        } else if (POSITIVE_INT_REGEX.test(value)) {
          const parsed = Number.parseInt(value, 10);
          result.w = clampInt(parsed, 1, maxWidth);
        } else {
          throw new ValidationError(`Invalid width parameter "${token}"`);
        }
        break;
      }
      case 'h': {
        if (POSITIVE_INT_REGEX.test(value)) {
          const parsed = Number.parseInt(value, 10);
          result.h = clampInt(parsed, 1, maxHeight);
        } else {
          throw new ValidationError(`Invalid height parameter "${token}"`);
        }
        break;
      }
      case 'q': {
        if (POSITIVE_INT_REGEX.test(value)) {
          const parsed = Number.parseInt(value, 10);
          result.q = clampInt(parsed, 1, 100);
          result.hasExplicitQ = true;
        } else {
          throw new ValidationError(`Invalid quality parameter "${token}"`);
        }
        break;
      }
      case 'c': {
        if (!VALID_CROPS.has(value as CropMode)) {
          throw new ValidationError(`Unsupported crop mode "${value}"`);
        }
        result.c = value as CropMode;
        break;
      }
      case 'f': {
        if (!VALID_FORMATS.has(value as InputFormat)) {
          throw new ValidationError(`Unsupported format "${value}"`);
        }
        result.f = value as InputFormat;
        result.hasExplicitF = true;
        break;
      }
      case 'p': {
        if (!PRESET_NAME_REGEX.test(value)) {
          throw new ValidationError(`Invalid preset name "${value}"`);
        }
        result.p = value;
        break;
      }
      default:
        throw new ValidationError(`Unknown transformation parameter "${key}"`);
    }
  }

  return result;
}

export function parseTransformUrl(
  urlPath: string,
  limits: TransformLimits = {},
): ParsedTransformUrl {
  const withoutQuery = (urlPath.split('?')[0] ?? urlPath).replace(/^\/+/, '');
  const segments = withoutQuery.split('/').filter((s) => s.length > 0);

  if (segments.length < 2) {
    throw new ValidationError('URL must include publicKey and asset path');
  }

  const publicKey = segments[0]!;
  const second = segments[1]!;

  if (second.startsWith('tr:')) {
    if (segments.length < 3) {
      throw new ValidationError('Transformation URL must include an asset path');
    }
    const rawTransform = second.slice(3);
    const assetPath = normalizeAssetPath(segments.slice(2).join('/'));
    const params = parseTransformParams(rawTransform, limits);
    return {
      publicKey,
      assetPath,
      hasTransform: true,
      rawTransform,
      params,
    };
  }

  const assetPath = normalizeAssetPath(segments.slice(1).join('/'));
  return {
    publicKey,
    assetPath,
    hasTransform: false,
    rawTransform: null,
    params: {
      q: DEFAULT_QUALITY,
      f: 'auto',
      hasExplicitQ: false,
      hasExplicitF: false,
    },
  };
}

export function detectDeviceViewportWidth(userAgent?: string): number {
  if (!userAgent) {
    return 1440;
  }
  if (/mobile|iphone|ipod|android.*mobile|windows phone|blackberry|opera mini|iemobile/i.test(userAgent)) {
    return 480;
  }
  if (/ipad|tablet|playbook|silk|kindle|android(?!.*mobile)/i.test(userAgent)) {
    return 820;
  }
  return 1440;
}

export function snapToBreakpoint(width: number, maxWidth = DEFAULT_MAX_WIDTH): number {
  const effectiveMax = Math.min(maxWidth, CDN_BREAKPOINT_BUCKETS[CDN_BREAKPOINT_BUCKETS.length - 1]!);
  for (const bucket of CDN_BREAKPOINT_BUCKETS) {
    if (bucket >= width) {
      return Math.min(bucket, maxWidth);
    }
  }
  return effectiveMax;
}

export function resolveAdaptiveWidth(headers: HeaderMap, limits: TransformLimits = {}): number {
  const maxWidth = limits.maxWidth ?? DEFAULT_MAX_WIDTH;
  const chViewport = parsePositiveHeaderNumber(getHeader(headers, 'sec-ch-viewport-width'));
  const userAgent = getHeader(headers, 'user-agent');
  const logicalWidth = chViewport ?? detectDeviceViewportWidth(userAgent);

  const rawDpr = parsePositiveHeaderNumber(getHeader(headers, 'sec-ch-dpr')) ?? 1;
  const dpr = Math.min(3, Math.max(1, rawDpr));

  const targetWidth = logicalWidth * dpr;
  return clampInt(snapToBreakpoint(targetWidth, maxWidth), 1, maxWidth);
}

export function isSaveDataEnabled(headers: HeaderMap): boolean {
  const saveData = getHeader(headers, 'save-data');
  return saveData?.trim().toLowerCase() === 'on';
}

export function negotiateFormat(
  requested: InputFormat,
  headers: HeaderMap,
  saveData: boolean,
): OutputFormat {
  if (requested !== 'auto') {
    return requested;
  }

  const accept = (getHeader(headers, 'accept') ?? '').toLowerCase();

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

export function resolveTransform(
  parsed: ParsedTransformParams,
  headers: HeaderMap = {},
  presets: Record<string, PresetDefinition> = {},
  limits: TransformLimits = {},
): ResolvedTransformParams {
  const maxWidth = limits.maxWidth ?? DEFAULT_MAX_WIDTH;
  const maxHeight = limits.maxHeight ?? DEFAULT_MAX_HEIGHT;

  let w = parsed.w;
  let h = parsed.h;
  let c = parsed.c;
  let q = parsed.q;
  let f = parsed.f;

  if (parsed.p) {
    const preset = presets[parsed.p];
    if (!preset) {
      throw new ValidationError(`Unknown transformation preset "${parsed.p}"`);
    }
    w = preset.w ?? parsed.w;
    h = preset.h ?? parsed.h;
    c = preset.c ?? parsed.c;
    q = preset.q ?? (parsed.hasExplicitQ ? parsed.q : DEFAULT_QUALITY);
    f = preset.f ?? (parsed.hasExplicitF ? parsed.f : 'auto');
  }

  const saveData = isSaveDataEnabled(headers);

  let resolvedWidth: number | undefined;
  if (w === 'auto') {
    resolvedWidth = resolveAdaptiveWidth(headers, { maxWidth });
  } else if (typeof w === 'number') {
    resolvedWidth = clampInt(w, 1, maxWidth);
  }

  const resolvedHeight = typeof h === 'number' ? clampInt(h, 1, maxHeight) : undefined;

  let resolvedQuality = clampInt(q, 1, 100);
  if (saveData) {
    resolvedQuality = Math.min(resolvedQuality, SAVE_DATA_MAX_QUALITY);
  }

  const resolvedFormat = negotiateFormat(f, headers, saveData);

  const resolved: ResolvedTransformParams = {
    q: resolvedQuality,
    f: resolvedFormat,
  };

  if (resolvedWidth !== undefined) {
    resolved.w = resolvedWidth;
  }
  if (resolvedHeight !== undefined) {
    resolved.h = resolvedHeight;
  }
  if (c !== undefined) {
    resolved.c = c;
  }

  return resolved;
}

export function canonicalizeTransform(resolved: ResolvedTransformParams): CanonicalTransformResult {
  const pairs: Array<[string, string | number]> = [];

  if (resolved.c !== undefined) pairs.push(['c', resolved.c]);
  pairs.push(['f', resolved.f]);
  if (resolved.h !== undefined) pairs.push(['h', resolved.h]);
  pairs.push(['q', resolved.q]);
  if (resolved.w !== undefined) pairs.push(['w', resolved.w]);

  // Alphabetical order: c, f, h, q, w
  pairs.sort(([a], [b]) => a.localeCompare(b));

  const canonical = pairs.map(([k, v]) => `${k}-${v}`).join(',');
  const paramsHash = createHash('sha256').update(canonical, 'utf8').digest('hex');

  return {
    resolved,
    canonical,
    paramsHash,
  };
}

export function computeAssetPrefixHash(assetPath: string): string {
  return createHash('sha256').update(normalizeAssetPath(assetPath), 'utf8').digest('hex').slice(0, 16);
}

export function computeAssetVariantHash(assetPath: string, canonical: string): string {
  const assetPrefix = computeAssetPrefixHash(assetPath);
  const paramsHash = createHash('sha256').update(canonical, 'utf8').digest('hex');
  return `${assetPrefix}-${paramsHash}`;
}
