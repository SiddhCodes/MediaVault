import { bandwidthKey, projectCacheKey } from '../adapters/redisCacheLock.adapter.js';
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../domain/errors.js';
import {
  encryptSecretKey,
  generatePublicKey,
  generateSecretKey,
  hashSecretKey,
  isValidSecretKeyFormat,
  maskSecretKey,
} from '../domain/keys.js';
import type { PresetDefinition } from '../domain/transform.js';
import type { CacheLockPort } from '../ports/cacheLock.port.js';
import type { ObjectStoragePort } from '../ports/objectStorage.port.js';
import type {
  AssetRepositoryPort,
  ProjectRecord,
  ProjectRepositoryPort,
} from '../ports/repositories.port.js';

export interface PublicProjectView {
  id: string;
  ownerId: string;
  name: string;
  publicKey: string;
  secretKeyMasked: string;
  presets: Record<string, PresetDefinition>;
  dailyBandwidthLimitBytes: number;
  requireSignedUrls: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateProjectRequest {
  ownerId: string;
  name: string;
  presets?: Record<string, PresetDefinition>;
  dailyBandwidthLimitBytes?: number;
  requireSignedUrls?: boolean;
}

const PRESET_KEY_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export function toPublicProjectView(project: ProjectRecord): PublicProjectView {
  return {
    id: project.id,
    ownerId: project.ownerId,
    name: project.name,
    publicKey: project.publicKey,
    secretKeyMasked: project.secretKeyMasked ?? 'mv_sk_live_****',
    presets: project.presets,
    dailyBandwidthLimitBytes: project.dailyBandwidthLimitBytes,
    requireSignedUrls: project.requireSignedUrls,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

export class ProjectService {
  constructor(
    private readonly projectRepo: ProjectRepositoryPort,
    private readonly cacheLock: CacheLockPort,
    private readonly masterSecret: string,
    private readonly assetRepo?: AssetRepositoryPort,
    private readonly storage?: ObjectStoragePort,
  ) {}

  async createProject(input: CreateProjectRequest): Promise<{
    project: PublicProjectView;
    secretKey: string;
  }> {
    const name = input.name.trim();
    if (!name) {
      throw new ValidationError('Project name is required');
    }

    const presets = input.presets ?? {};
    this.validatePresets(presets);

    const publicKey = generatePublicKey();
    const secretKey = generateSecretKey();

    const record = await this.projectRepo.create({
      ownerId: input.ownerId,
      name,
      publicKey,
      secretKeyHash: hashSecretKey(secretKey),
      secretKeyEncryptedOrMasked: encryptSecretKey(secretKey, this.masterSecret),
      secretKeyMasked: maskSecretKey(secretKey),
      presets,
      dailyBandwidthLimitBytes: input.dailyBandwidthLimitBytes,
      requireSignedUrls: input.requireSignedUrls,
    });

    return {
      project: toPublicProjectView(record),
      secretKey,
    };
  }

  async listProjects(ownerId: string): Promise<PublicProjectView[]> {
    const projects = await this.projectRepo.findByOwnerId(ownerId);
    return projects.map(toPublicProjectView);
  }

  async updatePresets(
    projectId: string,
    ownerId: string,
    presets: Record<string, PresetDefinition>,
  ): Promise<PublicProjectView> {
    this.validatePresets(presets);

    const updated = await this.projectRepo.updatePresets(projectId, ownerId, presets);
    if (!updated) {
      throw new NotFoundError('Project not found');
    }

    await this.cacheLock.del(projectCacheKey(updated.publicKey));
    return toPublicProjectView(updated);
  }

  async rotateSecretKey(
    projectId: string,
    ownerId: string,
  ): Promise<{ project: PublicProjectView; secretKey: string }> {
    const newSecretKey = generateSecretKey();
    const updated = await this.projectRepo.rotateSecretKey(projectId, ownerId, {
      secretKeyHash: hashSecretKey(newSecretKey),
      secretKeyEncryptedOrMasked: encryptSecretKey(newSecretKey, this.masterSecret),
      secretKeyMasked: maskSecretKey(newSecretKey),
    });

    if (!updated) {
      throw new NotFoundError('Project not found');
    }

    await this.cacheLock.del(projectCacheKey(updated.publicKey));
    return {
      project: toPublicProjectView(updated),
      secretKey: newSecretKey,
    };
  }

  async authenticateSecretKey(rawSecretKey: string): Promise<ProjectRecord> {
    if (!isValidSecretKeyFormat(rawSecretKey)) {
      throw new UnauthorizedError('Invalid secret key format');
    }
    const project = await this.projectRepo.findBySecretKeyHash(hashSecretKey(rawSecretKey));
    if (!project) {
      throw new UnauthorizedError('Invalid secret key');
    }
    return project;
  }

  async getOwnedProject(projectId: string, ownerId: string): Promise<ProjectRecord> {
    const project = await this.projectRepo.findById(projectId);
    if (!project || project.ownerId !== ownerId) {
      throw new NotFoundError('Project not found');
    }
    return project;
  }

  async getProjectUsage(
    projectId: string,
    ownerId: string,
  ): Promise<{
    assetCount: number;
    dailyBandwidthUsedBytes: number;
    dailyBandwidthLimitBytes: number;
    presetCount: number;
  }> {
    const project = await this.getOwnedProject(projectId, ownerId);
    const [assetCount, quota] = await Promise.all([
      this.assetRepo ? this.assetRepo.countByProject(project.id) : Promise.resolve(0),
      this.cacheLock.checkBandwidthQuota(project.id, 0, project.dailyBandwidthLimitBytes),
    ]);

    return {
      assetCount,
      dailyBandwidthUsedBytes: quota.usedBytes,
      dailyBandwidthLimitBytes: project.dailyBandwidthLimitBytes,
      presetCount: Object.keys(project.presets).length,
    };
  }

  async updateProjectSettings(
    projectId: string,
    ownerId: string,
    patch: { requireSignedUrls?: boolean; name?: string },
  ): Promise<PublicProjectView> {
    if (patch.name !== undefined && !patch.name.trim()) {
      throw new ValidationError('Project name cannot be empty');
    }
    const updated = await this.projectRepo.updateSettings(projectId, ownerId, {
      requireSignedUrls: patch.requireSignedUrls,
      name: patch.name?.trim(),
    });
    if (!updated) {
      throw new NotFoundError('Project not found');
    }
    await this.cacheLock.del(projectCacheKey(updated.publicKey));
    return toPublicProjectView(updated);
  }

  async deleteProject(
    ownerId: string,
    projectId: string,
  ): Promise<{ deleted: true; id: string; name: string }> {
    const project = await this.projectRepo.findById(projectId);
    if (!project) {
      throw new NotFoundError('Project not found');
    }
    if (project.ownerId !== ownerId) {
      throw new ForbiddenError('You do not have permission to delete this project');
    }

    if (this.storage) {
      await Promise.all([
        this.storage.deletePrefix(`origin/${project.id}/`),
        this.storage.deletePrefix(`derived/${project.id}/`),
      ]);
    }

    if (this.assetRepo) {
      await this.assetRepo.deleteByProjectId(project.id);
    }

    await Promise.all([
      this.cacheLock.del(projectCacheKey(project.publicKey)),
      this.cacheLock.del(bandwidthKey(project.id)),
    ]);
    await this.projectRepo.deleteById(project.id);

    return {
      deleted: true,
      id: project.id,
      name: project.name,
    };
  }

  private validatePresets(presets: Record<string, PresetDefinition>): void {
    for (const key of Object.keys(presets)) {
      if (!PRESET_KEY_REGEX.test(key)) {
        throw new ValidationError(`Invalid preset name "${key}"`);
      }
    }
  }
}
