import { encode as encodeBlurhash } from 'blurhash';
import sharp, { type ResizeOptions } from 'sharp';
import type { CropMode, OutputFormat, ResolvedTransformParams } from '../domain/transform.js';
import type {
  ImageMetadataAndBlurhash,
  ImageProcessorPort,
  TransformResult,
} from '../ports/imageProcessor.port.js';

function mapResizeOptions(
  w: number | undefined,
  h: number | undefined,
  c: CropMode | undefined,
): ResizeOptions | null {
  if (w === undefined && h === undefined) {
    return null;
  }

  switch (c) {
    case 'fill':
    case 'cover':
      return { width: w, height: h, fit: 'cover' };
    case 'fit':
      return { width: w, height: h, fit: 'inside', withoutEnlargement: true };
    case 'contain':
      return {
        width: w,
        height: h,
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      };
    case 'attention':
      return {
        width: w,
        height: h,
        fit: 'cover',
        position: sharp.strategy.attention,
      };
    default:
      return { width: w, height: h, fit: 'inside', withoutEnlargement: true };
  }
}

function contentTypeForFormat(format: OutputFormat): string {
  switch (format) {
    case 'avif':
      return 'image/avif';
    case 'webp':
      return 'image/webp';
    case 'png':
      return 'image/png';
    case 'jpeg':
    default:
      return 'image/jpeg';
  }
}

const SHARP_INPUT_OPTIONS = {
  limitInputPixels: 268402689,
  failOn: 'error',
} as const;

export class SharpProcessorAdapter implements ImageProcessorPort {
  async transform(input: Buffer, params: ResolvedTransformParams): Promise<TransformResult> {
    let pipeline = sharp(input, SHARP_INPUT_OPTIONS).rotate().withMetadata({ exif: {} });

    const resizeOpts = mapResizeOptions(params.w, params.h, params.c);
    if (resizeOpts) {
      pipeline = pipeline.resize(resizeOpts);
    }

    switch (params.f) {
      case 'avif':
        pipeline = pipeline.avif({ quality: params.q });
        break;
      case 'webp':
        pipeline = pipeline.webp({ quality: params.q });
        break;
      case 'png':
        pipeline = pipeline.png({ compressionLevel: 9, quality: params.q });
        break;
      case 'jpeg':
      default:
        pipeline = pipeline.jpeg({ quality: params.q, mozjpeg: true });
        break;
    }

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

    return {
      buffer: data,
      contentType: contentTypeForFormat(params.f),
      width: info.width,
      height: info.height,
      sizeBytes: info.size,
    };
  }

  async extractMetadataAndBlurhash(input: Buffer): Promise<ImageMetadataAndBlurhash> {
    const metadata = await sharp(input, SHARP_INPUT_OPTIONS).metadata();

    const { data, info } = await sharp(input, SHARP_INPUT_OPTIONS)
      .rotate()
      .resize(32, 32, { fit: 'inside' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const blurhash = encodeBlurhash(
      new Uint8ClampedArray(data),
      info.width,
      info.height,
      4,
      3,
    );

    return {
      width: metadata.width ?? info.width,
      height: metadata.height ?? info.height,
      format: metadata.format ?? 'unknown',
      blurhash,
    };
  }
}
