import { buildOriginKey } from '../adapters/s3Storage.adapter.js';
import { projectCacheKey } from '../adapters/redisCacheLock.adapter.js';
import { NotFoundError, ValidationError } from '../domain/errors.js';
import { MAX_UPLOAD_BYTES, detectImageMimeFromMagicBytes } from '../domain/magicBytes.js';
import { computeAssetPrefixHash, normalizeAssetPath } from '../domain/transform.js';
import type { CacheLockPort } from '../ports/cacheLock.port.js';
import type { ImageProcessorPort } from '../ports/imageProcessor.port.js';
import type { ObjectStoragePort } from '../ports/objectStorage.port.js';
import type {
  AssetRecord,
  AssetRepositoryPort,
  ProjectRepositoryPort,
} from '../ports/repositories.port.js';
import { readableToBuffer } from './streamUtils.js';

export interface PresignUploadInput {
  projectId: string;
  path: string;
  contentType: string;
  sizeBytes?: number;
  expiresInSeconds?: number;
}

export interface ConfirmUploadInput {
  projectId: string;
  path: string;
  tags?: string[];
}

export interface PurgeAssetInput {
  projectId: string;
  path: string;
}

function mimeFromFormat(format: string): string {
  switch (format.toLowerCase()) {
    case 'jpeg':
    case 'jpg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'avif':
      return 'image/avif';
    case 'gif':
      return 'image/gif';
    case 'svg':
      return 'image/svg+xml';
    default:
      return 'application/octet-stream';
  }
}

export class AssetService {
  constructor(
    private readonly assetRepo: AssetRepositoryPort,
    private readonly projectRepo: ProjectRepositoryPort,
    private readonly storage: ObjectStoragePort,
    private readonly cacheLock: CacheLockPort,
    private readonly imageProcessor: ImageProcessorPort,
  ) {}

  async createPresignedUpload(input: PresignUploadInput): Promise<{
    uploadUrl: string;
    storageKey: string;
    path: string;
    expiresInSeconds: number;
  }> {
    if (!input.contentType.trim()) {
      throw new ValidationError('contentType is required');
    }

    if (input.sizeBytes !== undefined) {
      if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
        throw new ValidationError('sizeBytes must be a positive number');
      }
      if (input.sizeBytes > MAX_UPLOAD_BYTES) {
        throw new ValidationError(
          `File size exceeds maximum upload limit of ${MAX_UPLOAD_BYTES} bytes (10 MB)`,
        );
      }
    }

    const normalizedPath = normalizeAssetPath(input.path);
    const storageKey = buildOriginKey(input.projectId, normalizedPath);
    const expiresInSeconds = input.expiresInSeconds ?? 900;

    const uploadUrl = await this.storage.getPresignedPutUrl({
      key: storageKey,
      contentType: input.contentType,
      expiresInSeconds,
    });

    return {
      uploadUrl,
      storageKey,
      path: normalizedPath,
      expiresInSeconds,
    };
  }

  async confirmUpload(input: ConfirmUploadInput): Promise<AssetRecord> {
    const normalizedPath = normalizeAssetPath(input.path);
    const storageKey = buildOriginKey(input.projectId, normalizedPath);

    const obj = await this.storage.getObjectStream(storageKey);
    if (!obj) {
      throw new NotFoundError(`Uploaded asset "${normalizedPath}" was not found in object storage`);
    }

    if (obj.contentLength !== undefined && obj.contentLength > MAX_UPLOAD_BYTES) {
      await this.storage.deleteObject(storageKey);
      throw new ValidationError(
        `Uploaded file exceeds maximum allowed size of ${MAX_UPLOAD_BYTES} bytes (10 MB)`,
      );
    }

    let buffer: Buffer;
    try {
      buffer = await readableToBuffer(obj.stream, MAX_UPLOAD_BYTES);
    } catch {
      await this.storage.deleteObject(storageKey);
      throw new ValidationError(
        `Uploaded file exceeds maximum allowed size of ${MAX_UPLOAD_BYTES} bytes (10 MB)`,
      );
    }

    const sizeBytes = obj.contentLength ?? buffer.byteLength;
    if (sizeBytes > MAX_UPLOAD_BYTES) {
      await this.storage.deleteObject(storageKey);
      throw new ValidationError(
        `Uploaded file exceeds maximum allowed size of ${MAX_UPLOAD_BYTES} bytes (10 MB)`,
      );
    }

    const detectedMime = detectImageMimeFromMagicBytes(buffer.subarray(0, 64));
    if (!detectedMime) {
      await this.storage.deleteObject(storageKey);
      throw new ValidationError('Uploaded file does not match a supported image magic-byte signature');
    }

    const meta = await this.imageProcessor.extractMetadataAndBlurhash(buffer);
    const mimeType = detectedMime || mimeFromFormat(meta.format);

    return this.assetRepo.upsert({
      projectId: input.projectId,
      path: normalizedPath,
      storageKey,
      mimeType,
      sizeBytes,
      width: meta.width,
      height: meta.height,
      blurhash: meta.blurhash,
      tags: input.tags ?? [],
    });
  }

  async listAssets(
    projectId: string,
    options?: { prefix?: string; tag?: string; limit?: number; offset?: number },
  ): Promise<AssetRecord[]> {
    return this.assetRepo.listByProject(projectId, options);
  }

  async purgeAsset(input: PurgeAssetInput): Promise<{
    path: string;
    deletedDerivedCount: number;
  }> {
    const normalizedPath = normalizeAssetPath(input.path);
    const assetPrefixHash = computeAssetPrefixHash(normalizedPath);
    const derivedPrefix = `derived/${input.projectId}/${assetPrefixHash}-`;

    const deletedDerivedCount = await this.storage.deletePrefix(derivedPrefix);

    const project = await this.projectRepo.findById(input.projectId);
    if (project) {
      await this.cacheLock.del(projectCacheKey(project.publicKey));
    }

    return {
      path: normalizedPath,
      deletedDerivedCount,
    };
  }

  async deleteAsset(
    projectId: string,
    assetId: string,
  ): Promise<{ deleted: true; id: string; path: string }> {
    const asset = await this.assetRepo.findById(assetId);
    if (!asset || asset.projectId !== projectId) {
      throw new NotFoundError('Asset not found');
    }

    await this.purgeAsset({ projectId, path: asset.path });
    await this.storage.deleteObject(asset.storageKey);
    await this.assetRepo.deleteById(asset.id);

    return {
      deleted: true,
      id: asset.id,
      path: asset.path,
    };
  }
}
