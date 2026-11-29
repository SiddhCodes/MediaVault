import type { Readable } from 'node:stream';

export interface StoredObjectStream {
  stream: Readable;
  contentType?: string;
  contentLength?: number;
  etag?: string;
}

export interface PutObjectInput {
  key: string;
  body: Buffer | Uint8Array | Readable;
  contentType: string;
  cacheControl?: string;
}

export interface PresignedPutUrlInput {
  key: string;
  contentType: string;
  expiresInSeconds?: number;
}

export interface ObjectStoragePort {
  getObjectStream(key: string): Promise<StoredObjectStream | null>;
  putObject(input: PutObjectInput): Promise<void>;
  deleteObject(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<number>;
  getPresignedPutUrl(input: PresignedPutUrlInput): Promise<string>;
}
