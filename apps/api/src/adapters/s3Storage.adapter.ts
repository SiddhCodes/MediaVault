import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Readable } from 'node:stream';
import { normalizeAssetPath } from '../domain/transform.js';
import type {
  ObjectStoragePort,
  PresignedPutUrlInput,
  PutObjectInput,
  StoredObjectStream,
} from '../ports/objectStorage.port.js';

export interface S3StorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

export function buildOriginKey(projectId: string, assetPath: string): string {
  return `origin/${projectId}/${normalizeAssetPath(assetPath)}`;
}

export function buildDerivedKey(
  projectId: string,
  variantHash: string,
  filename: string,
): string {
  const safeFilename = filename.replace(/^\/+/, '');
  return `derived/${projectId}/${variantHash}/${safeFilename}`;
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e.name === 'NoSuchKey' ||
    e.Code === 'NoSuchKey' ||
    e.name === 'NotFound' ||
    e.$metadata?.httpStatusCode === 404
  );
}

function toNodeReadable(body: unknown): Readable {
  if (body instanceof Readable) {
    return body;
  }
  if (body && typeof (body as { transformToWebStream?: unknown }).transformToWebStream === 'function') {
    const webStream = (body as { transformToWebStream: () => ReadableStream<Uint8Array> }).transformToWebStream();
    return Readable.fromWeb(webStream as import('node:stream/web').ReadableStream);
  }
  if (body && Symbol.asyncIterator in (body as object)) {
    return Readable.from(body as AsyncIterable<Uint8Array>);
  }
  throw new Error('Unsupported S3 response body stream type');
}

export class S3StorageAdapter implements ObjectStoragePort {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: S3StorageConfig) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async getObjectStream(key: string): Promise<StoredObjectStream | null> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      if (!response.Body) {
        return null;
      }
      return {
        stream: toNodeReadable(response.Body),
        contentType: response.ContentType,
        contentLength: response.ContentLength,
        etag: response.ETag,
      };
    } catch (err) {
      if (isNotFoundError(err)) {
        return null;
      }
      throw err;
    }
  }

  async putObject({ key, body, contentType, cacheControl }: PutObjectInput): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: cacheControl,
      }),
    );
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }

  async deletePrefix(prefix: string): Promise<number> {
    let deletedCount = 0;
    let continuationToken: string | undefined;

    do {
      const listed = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );

      const objects = (listed.Contents ?? [])
        .map((item) => item.Key)
        .filter((k): k is string => Boolean(k))
        .map((Key) => ({ Key }));

      if (objects.length > 0) {
        await this.client.send(
          new DeleteObjectsCommand({
            Bucket: this.bucket,
            Delete: { Objects: objects, Quiet: true },
          }),
        );
        deletedCount += objects.length;
      }

      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);

    return deletedCount;
  }

  async getPresignedPutUrl({
    key,
    contentType,
    expiresInSeconds = 900,
  }: PresignedPutUrlInput): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: contentType,
    });
    return getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
  }
}
