import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { NotFoundError, ValidationError } from '../../src/domain/errors.js';
import { MAX_UPLOAD_BYTES } from '../../src/domain/magicBytes.js';
import { computeAssetPrefixHash } from '../../src/domain/transform.js';
import type { CacheLockPort } from '../../src/ports/cacheLock.port.js';
import type { ImageProcessorPort } from '../../src/ports/imageProcessor.port.js';
import type { ObjectStoragePort } from '../../src/ports/objectStorage.port.js';
import type {
  AssetRecord,
  AssetRepositoryPort,
  ProjectRecord,
  ProjectRepositoryPort,
} from '../../src/ports/repositories.port.js';
import { AssetService } from '../../src/services/asset.service.js';

describe('services/asset deleteAsset', () => {
  const project: ProjectRecord = {
    id: 'proj_1',
    ownerId: 'user_1',
    name: 'Test Project',
    publicKey: 'mv_pk_live_0123456789abcdef0123456789abcdef',
    secretKeyHash: 'hash',
    secretKeyEncryptedOrMasked: 'masked',
    presets: {},
    dailyBandwidthLimitBytes: 1024 * 1024,
    requireSignedUrls: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const asset: AssetRecord = {
    id: 'asset_123',
    projectId: 'proj_1',
    path: 'gallery/photo.png',
    storageKey: 'origin/proj_1/gallery/photo.png',
    mimeType: 'image/png',
    sizeBytes: 2048,
    width: 800,
    height: 600,
    blurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
    tags: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function makeService(storedAsset: AssetRecord | null = asset) {
    const assetRepo: AssetRepositoryPort = {
      upsert: vi.fn(),
      findById: vi.fn(async (id) => (storedAsset && storedAsset.id === id ? storedAsset : null)),
      findByProjectAndPath: vi.fn(),
      listByProject: vi.fn(),
      countByProject: vi.fn(),
      deleteById: vi.fn(async () => true),
      deleteByProjectId: vi.fn(async () => 1),
      deleteByProjectAndPath: vi.fn(),
    };

    const projectRepo: ProjectRepositoryPort = {
      create: vi.fn(),
      findById: vi.fn(async (id) => (id === project.id ? project : null)),
      findByPublicKey: vi.fn(),
      findBySecretKeyHash: vi.fn(),
      findByOwnerId: vi.fn(),
      updatePresets: vi.fn(),
      updateSettings: vi.fn(),
      rotateSecretKey: vi.fn(),
      deleteById: vi.fn(),
    };

    const storage: ObjectStoragePort = {
      getObjectStream: vi.fn(),
      putObject: vi.fn(),
      deleteObject: vi.fn(async () => {}),
      deletePrefix: vi.fn(async () => 3),
      getPresignedPutUrl: vi.fn(),
    };

    const cacheLock: CacheLockPort = {
      getJson: vi.fn(),
      setJson: vi.fn(),
      del: vi.fn(async () => {}),
      acquireSingleFlightLock: vi.fn(),
      releaseLock: vi.fn(),
      waitForVariant: vi.fn(),
      checkBandwidthQuota: vi.fn(),
      incrementRateLimit: vi.fn(),
    };

    const imageProcessor: ImageProcessorPort = {
      transform: vi.fn(),
      extractMetadataAndBlurhash: vi.fn(),
    };

    const service = new AssetService(assetRepo, projectRepo, storage, cacheLock, imageProcessor);
    return { service, assetRepo, storage, cacheLock };
  }

  it('purges derived variants, deletes origin object, and deletes MongoDB record', async () => {
    const { service, assetRepo, storage, cacheLock } = makeService();
    const expectedDerivedPrefix = `derived/proj_1/${computeAssetPrefixHash(asset.path)}-`;

    const result = await service.deleteAsset('proj_1', 'asset_123');

    expect(result).toEqual({
      deleted: true,
      id: 'asset_123',
      path: 'gallery/photo.png',
    });
    expect(storage.deletePrefix).toHaveBeenCalledWith(expectedDerivedPrefix);
    expect(storage.deleteObject).toHaveBeenCalledWith('origin/proj_1/gallery/photo.png');
    expect(assetRepo.deleteById).toHaveBeenCalledWith('asset_123');
    expect(cacheLock.del).toHaveBeenCalledWith(`mv:proj:${project.publicKey}`);
  });

  it('throws NotFoundError when asset is missing or belongs to a different project', async () => {
    const missing = makeService(null);
    await expect(missing.service.deleteAsset('proj_1', 'asset_missing')).rejects.toThrow(
      NotFoundError,
    );

    const otherProject = makeService({ ...asset, projectId: 'proj_other' });
    await expect(otherProject.service.deleteAsset('proj_1', 'asset_123')).rejects.toThrow(
      NotFoundError,
    );
    expect(otherProject.storage.deleteObject).not.toHaveBeenCalled();
    expect(otherProject.assetRepo.deleteById).not.toHaveBeenCalled();
  });

  it('rejects oversized presign requests (> 10 MB)', async () => {
    const { service } = makeService();
    await expect(
      service.createPresignedUpload({
        projectId: 'proj_1',
        path: 'big.png',
        contentType: 'image/png',
        sizeBytes: MAX_UPLOAD_BYTES + 1,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('deletes S3 object and rejects confirmUpload when magic bytes are not a valid image', async () => {
    const { service, storage, assetRepo } = makeService();
    vi.mocked(storage.getObjectStream).mockResolvedValueOnce({
      stream: Readable.from([Buffer.from('MZ\x90\x00not-an-image-exe')]),
      contentType: 'image/png',
      contentLength: 20,
    });

    await expect(
      service.confirmUpload({ projectId: 'proj_1', path: 'malware.png' }),
    ).rejects.toThrow(ValidationError);

    expect(storage.deleteObject).toHaveBeenCalledWith('origin/proj_1/malware.png');
    expect(assetRepo.upsert).not.toHaveBeenCalled();
  });
});
