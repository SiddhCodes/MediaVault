import { createHmac } from 'node:crypto';
import { MediaVaultError } from './errors.js';

export type CropMode = 'fill' | 'fit' | 'contain' | 'cover' | 'attention';
export type OutputFormat = 'auto' | 'avif' | 'webp' | 'jpeg' | 'png';

export interface TransformOptions {
  width?: number | 'auto';
  height?: number;
  quality?: number;
  crop?: CropMode;
  format?: OutputFormat;
  preset?: string;
}

export interface BuildUrlOptions {
  path: string;
  transforms?: TransformOptions;
  signed?: boolean;
  expiresInSeconds?: number;
}

export interface ResponsiveOptions {
  path: string;
  widths?: number[];
  maxWidth?: number;
  sizes?: string;
  transforms?: Omit<TransformOptions, 'width'>;
  signed?: boolean;
  expiresInSeconds?: number;
}

export interface ResponsiveSources {
  src: string;
  srcSet: string;
  sizes: string;
}

export interface UrlBuilderContext {
  publicKey: string;
  secretKey?: string;
  cdnBaseUrl: string;
}

export const DEFAULT_RESPONSIVE_WIDTHS = [360, 480, 640, 768, 1024, 1280, 1600, 1920] as const;
const DEFAULT_SIGNED_TTL_SECONDS = 3600;
const VALID_CROPS = new Set<CropMode>(['fill', 'fit', 'contain', 'cover', 'attention']);
const VALID_FORMATS = new Set<OutputFormat>(['auto', 'avif', 'webp', 'jpeg', 'png']);

export function normalizeUrlPath(rawPath: string): string {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new MediaVaultError('Asset path is invalid', 400, 'INVALID_PATH');
  }

  const collapsed = rawPath.trim().replace(/\/+/g, '/').replace(/^\/+/, '');
  if (!collapsed) {
    throw new MediaVaultError('Asset path cannot be empty', 400, 'INVALID_PATH');
  }

  const segments = collapsed.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw new MediaVaultError('Asset path contains invalid traversal segment', 400, 'INVALID_PATH');
    }
  }

  return `/${segments.join('/')}`;
}

export function normalizeControlPlanePath(rawPath: string): string {
  return normalizeUrlPath(rawPath).slice(1);
}

export function canonicalizeTransforms(transforms?: TransformOptions): string | null {
  if (!transforms) {
    return null;
  }

  const entries: Array<[string, string]> = [];

  if (transforms.crop !== undefined) {
    if (!VALID_CROPS.has(transforms.crop)) {
      throw new MediaVaultError(`Unsupported crop mode "${transforms.crop}"`, 400, 'INVALID_TRANSFORM');
    }
    entries.push(['c', transforms.crop]);
  }

  if (transforms.format !== undefined) {
    if (!VALID_FORMATS.has(transforms.format)) {
      throw new MediaVaultError(`Unsupported format "${transforms.format}"`, 400, 'INVALID_TRANSFORM');
    }
    entries.push(['f', transforms.format]);
  }

  if (transforms.height !== undefined) {
    if (!Number.isFinite(transforms.height) || transforms.height <= 0) {
      throw new MediaVaultError('height must be a positive number', 400, 'INVALID_TRANSFORM');
    }
    entries.push(['h', String(Math.round(transforms.height))]);
  }

  if (transforms.preset !== undefined) {
    const preset = transforms.preset.trim();
    if (!preset || !/^[a-zA-Z0-9_-]{1,64}$/.test(preset)) {
      throw new MediaVaultError('Invalid preset name', 400, 'INVALID_TRANSFORM');
    }
    entries.push(['p', preset]);
  }

  if (transforms.quality !== undefined) {
    if (!Number.isFinite(transforms.quality) || transforms.quality < 1 || transforms.quality > 100) {
      throw new MediaVaultError('quality must be between 1 and 100', 400, 'INVALID_TRANSFORM');
    }
    entries.push(['q', String(Math.round(transforms.quality))]);
  }

  if (transforms.width !== undefined) {
    if (transforms.width === 'auto') {
      entries.push(['w', 'auto']);
    } else if (Number.isFinite(transforms.width) && transforms.width > 0) {
      entries.push(['w', String(Math.round(transforms.width))]);
    } else {
      throw new MediaVaultError('width must be a positive number or "auto"', 400, 'INVALID_TRANSFORM');
    }
  }

  if (entries.length === 0) {
    return null;
  }

  entries.sort(([a], [b]) => a.localeCompare(b));
  return entries.map(([k, v]) => `${k}-${v}`).join(',');
}

export function buildCdnUrl(ctx: UrlBuilderContext, options: BuildUrlOptions): string {
  const normalizedPath = normalizeUrlPath(options.path);
  const canonicalParams = canonicalizeTransforms(options.transforms);

  const signingPath = canonicalParams
    ? `/${ctx.publicKey}/tr:${canonicalParams}${normalizedPath}`
    : `/${ctx.publicKey}${normalizedPath}`;

  const shouldSign = options.signed === true || options.expiresInSeconds !== undefined;
  if (!shouldSign) {
    return `${ctx.cdnBaseUrl}${signingPath}`;
  }

  if (!ctx.secretKey) {
    throw new MediaVaultError(
      'secretKey is required to generate signed URLs',
      400,
      'MISSING_SECRET_KEY',
    );
  }

  const ttl = options.expiresInSeconds ?? DEFAULT_SIGNED_TTL_SECONDS;
  if (!Number.isFinite(ttl) || ttl <= 0) {
    throw new MediaVaultError(
      'expiresInSeconds must be a positive number',
      400,
      'INVALID_EXPIRATION',
    );
  }

  const exp = Math.floor(Date.now() / 1000) + Math.floor(ttl);
  const payload = `${signingPath}?exp=${exp}`;
  const sig = createHmac('sha256', ctx.secretKey).update(payload, 'utf8').digest('hex');

  return `${ctx.cdnBaseUrl}${signingPath}?exp=${exp}&sig=${sig}`;
}

export function buildResponsiveSources(
  ctx: UrlBuilderContext,
  options: ResponsiveOptions,
): ResponsiveSources {
  if (options.maxWidth !== undefined && (!Number.isFinite(options.maxWidth) || options.maxWidth <= 0)) {
    throw new MediaVaultError('maxWidth must be a positive number', 400, 'INVALID_WIDTH');
  }

  const candidateWidths = options.widths ?? [...DEFAULT_RESPONSIVE_WIDTHS];
  const validWidths = candidateWidths.filter((w) => Number.isFinite(w) && w > 0).map((w) => Math.round(w));
  const filtered =
    options.maxWidth !== undefined
      ? validWidths.filter((w) => w <= Math.round(options.maxWidth!))
      : validWidths;

  const uniqueSorted = Array.from(new Set(filtered)).sort((a, b) => a - b);
  if (uniqueSorted.length === 0) {
    if (options.maxWidth !== undefined) {
      uniqueSorted.push(Math.round(options.maxWidth));
    } else {
      throw new MediaVaultError('Responsive widths cannot be empty', 400, 'INVALID_WIDTH');
    }
  }

  const srcSetEntries = uniqueSorted.map((width) => {
    const url = buildCdnUrl(ctx, {
      path: options.path,
      transforms: {
        ...options.transforms,
        width,
      },
      signed: options.signed,
      expiresInSeconds: options.expiresInSeconds,
    });
    return `${url} ${width}w`;
  });

  const fallbackWidth = uniqueSorted[uniqueSorted.length - 1]!;
  const src = buildCdnUrl(ctx, {
    path: options.path,
    transforms: {
      ...options.transforms,
      width: fallbackWidth,
    },
    signed: options.signed,
    expiresInSeconds: options.expiresInSeconds,
  });

  return {
    src,
    srcSet: srcSetEntries.join(', '),
    sizes: options.sizes ?? '100vw',
  };
}
