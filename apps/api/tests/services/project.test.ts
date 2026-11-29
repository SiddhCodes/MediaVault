import { describe, expect, it, vi } from 'vitest';
import { ForbiddenError, NotFoundError } from '../../src/domain/errors.js';
import type { CacheLockPort } from '../../src/ports/cacheLock.port.js';
import type { ObjectStoragePort } from '../../src/ports/objectStorage.port.js';
import type {
  AssetRepositoryPort,
  ProjectRecord,
  ProjectRepositoryPort,
} from '../../src/ports/repositories.port.js';
import { ProjectService } from '../../src/services/project.service.js';

describe('services/project deleteProject', () => {
  const project: ProjectRecord = {
    id: 'proj_1',
    ownerId: 'user_owner',
    name: 'Storefront Media',
    publicKey: 'mv_pk_live_0123456789abcdef0123456789abcdef',
    secretKeyHash: 'hash',
    secretKeyEncryptedOrMasked: 'enc:v1:abc',
    secretKeyMasked: 'mv_sk_live_****cdef',
    presets: {},
    dailyBandwidthLimitBytes: 1024 * 1024,
    requireSignedUrls: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function makeHarness(storedProject: ProjectRecord | null = project) {
    const projectRepo: ProjectRepositoryPort = {
      create: vi.fn(),
      findById: vi.fn(async (id) => (storedProject && storedProject.id === id ? storedProject : null)),
      findByPublicKey: vi.fn(),
      findBySecretKeyHash: vi.fn(),
      findByOwnerId: vi.fn(),
      updatePresets: vi.fn(),
      updateSettings: vi.fn(),
      rotateSecretKey: vi.fn(),
      deleteById: vi.fn(async () => true),
    };

    const assetRepo: AssetRepositoryPort = {
      upsert: vi.fn(),
      findById: vi.fn(),
      findByProjectAndPath: vi.fn(),
      listByProject: vi.fn(),
      countByProject: vi.fn(),
      deleteById: vi.fn(),
      deleteByProjectId: vi.fn(async () => 4),
      deleteByProjectAndPath: vi.fn(),
    };

    const storage: ObjectStoragePort = {
      getObjectStream: vi.fn(),
      putObject: vi.fn(),
      deleteObject: vi.fn(),
      deletePrefix: vi.fn(async () => 5),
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

    const service = new ProjectService(
      projectRepo,
      cacheLock,
      'master-secret',
      assetRepo,
      storage,
    );

    return { service, projectRepo, assetRepo, storage, cacheLock };
  }

  it('cascade-deletes origin/ & derived/ storage prefixes, assets, Redis cache, and project record', async () => {
    const { service, projectRepo, assetRepo, storage, cacheLock } = makeHarness();

    const res = await service.deleteProject('user_owner', 'proj_1');

    expect(res).toEqual({
      deleted: true,
      id: 'proj_1',
      name: 'Storefront Media',
    });
    expect(storage.deletePrefix).toHaveBeenCalledWith('origin/proj_1/');
    expect(storage.deletePrefix).toHaveBeenCalledWith('derived/proj_1/');
    expect(assetRepo.deleteByProjectId).toHaveBeenCalledWith('proj_1');
    expect(cacheLock.del).toHaveBeenCalledWith(`mv:proj:${project.publicKey}`);
    expect(projectRepo.deleteById).toHaveBeenCalledWith('proj_1');
  });

  it('throws NotFoundError when project does not exist', async () => {
    const { service, storage, assetRepo, projectRepo } = makeHarness(null);

    await expect(service.deleteProject('user_owner', 'proj_missing')).rejects.toThrow(
      NotFoundError,
    );
    expect(storage.deletePrefix).not.toHaveBeenCalled();
    expect(assetRepo.deleteByProjectId).not.toHaveBeenCalled();
    expect(projectRepo.deleteById).not.toHaveBeenCalled();
  });

  it('throws ForbiddenError when caller does not own the project without mutating state', async () => {
    const { service, storage, assetRepo, cacheLock, projectRepo } = makeHarness();

    await expect(service.deleteProject('user_other', 'proj_1')).rejects.toThrow(ForbiddenError);
    expect(storage.deletePrefix).not.toHaveBeenCalled();
    expect(assetRepo.deleteByProjectId).not.toHaveBeenCalled();
    expect(cacheLock.del).not.toHaveBeenCalled();
    expect(projectRepo.deleteById).not.toHaveBeenCalled();
  });
});
