import type { ResolvedTransformParams } from '../domain/transform.js';

export interface TransformResult {
  buffer: Buffer;
  contentType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface ImageMetadataAndBlurhash {
  width: number;
  height: number;
  format: string;
  blurhash: string;
}

export interface ImageProcessorPort {
  transform(input: Buffer, params: ResolvedTransformParams): Promise<TransformResult>;
  extractMetadataAndBlurhash(input: Buffer): Promise<ImageMetadataAndBlurhash>;
}
