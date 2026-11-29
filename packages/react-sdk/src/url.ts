export type CropMode = 'fill' | 'fit' | 'contain' | 'cover' | 'attention';
export type OutputFormat = 'auto' | 'avif' | 'webp' | 'jpeg' | 'png';

export interface MediaTransformOptions {
  width?: number | 'auto';
  height?: number;
  quality?: number;
  crop?: CropMode;
  format?: OutputFormat;
  preset?: string;
}

export const RESPONSIVE_BREAKPOINTS = [360, 480, 640, 768, 1024, 1280, 1600, 1920] as const;

export function normalizeAssetPath(rawPath: string): string {
  const cleaned = rawPath.trim().replace(/\/+/g, '/').replace(/^\/+/, '');
  return cleaned ? `/${cleaned}` : '/';
}

export function canonicalizeTransformParams(transforms?: MediaTransformOptions): string | null {
  if (!transforms) {
    return null;
  }

  const entries: Array<[string, string]> = [];

  if (transforms.crop !== undefined) {
    entries.push(['c', transforms.crop]);
  }
  if (transforms.format !== undefined) {
    entries.push(['f', transforms.format]);
  }
  if (transforms.height !== undefined && Number.isFinite(transforms.height) && transforms.height > 0) {
    entries.push(['h', String(Math.round(transforms.height))]);
  }
  if (transforms.preset !== undefined && transforms.preset.trim().length > 0) {
    entries.push(['p', transforms.preset.trim()]);
  }
  if (
    transforms.quality !== undefined &&
    Number.isFinite(transforms.quality) &&
    transforms.quality >= 1 &&
    transforms.quality <= 100
  ) {
    entries.push(['q', String(Math.round(transforms.quality))]);
  }
  if (transforms.width !== undefined) {
    if (transforms.width === 'auto') {
      entries.push(['w', 'auto']);
    } else if (Number.isFinite(transforms.width) && transforms.width > 0) {
      entries.push(['w', String(Math.round(transforms.width))]);
    }
  }

  if (entries.length === 0) {
    return null;
  }

  entries.sort(([a], [b]) => a.localeCompare(b));
  return entries.map(([k, v]) => `${k}-${v}`).join(',');
}

export function buildMediaUrl(
  cdnBaseUrl: string,
  publicKey: string,
  assetPath: string,
  transforms?: MediaTransformOptions,
): string {
  const base = cdnBaseUrl.replace(/\/+$/, '');
  const normalizedPath = normalizeAssetPath(assetPath);
  const canonical = canonicalizeTransformParams(transforms);

  if (canonical) {
    return `${base}/${publicKey}/tr:${canonical}${normalizedPath}`;
  }
  return `${base}/${publicKey}${normalizedPath}`;
}

export function getResponsiveWidths(maxWidth?: number): number[] {
  if (maxWidth === undefined || !Number.isFinite(maxWidth) || maxWidth <= 0) {
    return [...RESPONSIVE_BREAKPOINTS];
  }
  const roundedMax = Math.round(maxWidth);
  const filtered = RESPONSIVE_BREAKPOINTS.filter((bp) => bp <= roundedMax);
  return filtered.length > 0 ? filtered : [roundedMax];
}

export function buildMediaSrcSet(
  cdnBaseUrl: string,
  publicKey: string,
  assetPath: string,
  maxWidth: number | undefined,
  transforms?: MediaTransformOptions,
): string {
  const widths = getResponsiveWidths(maxWidth);
  const format = transforms?.format ?? 'auto';
  return widths
    .map((bp) => {
      const url = buildMediaUrl(cdnBaseUrl, publicKey, assetPath, {
        ...transforms,
        format,
        width: bp,
      });
      return `${url} ${bp}w`;
    })
    .join(', ');
}
