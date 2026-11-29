import type { PresetDefinition } from '../domain/transform.js';

export interface UserRecord {
  id: string;
  googleId: string;
  email: string;
  name: string;
  avatarUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertUserInput {
  googleId: string;
  email: string;
  name: string;
  avatarUrl?: string;
}

export interface UserRepositoryPort {
  upsertByGoogleId(input: UpsertUserInput): Promise<UserRecord>;
  findById(id: string): Promise<UserRecord | null>;
  findByEmail(email: string): Promise<UserRecord | null>;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  name: string;
  publicKey: string;
  secretKeyHash: string;
  secretKeyEncryptedOrMasked: string;
  secretKeyMasked?: string;
  presets: Record<string, PresetDefinition>;
  dailyBandwidthLimitBytes: number;
  requireSignedUrls: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateProjectInput {
  ownerId: string;
  name: string;
  publicKey: string;
  secretKeyHash: string;
  secretKeyEncryptedOrMasked: string;
  secretKeyMasked: string;
  presets?: Record<string, PresetDefinition>;
  dailyBandwidthLimitBytes?: number;
  requireSignedUrls?: boolean;
}

export interface ProjectRepositoryPort {
  create(input: CreateProjectInput): Promise<ProjectRecord>;
  findById(id: string): Promise<ProjectRecord | null>;
  findByPublicKey(publicKey: string): Promise<ProjectRecord | null>;
  findBySecretKeyHash(secretKeyHash: string): Promise<ProjectRecord | null>;
  findByOwnerId(ownerId: string): Promise<ProjectRecord[]>;
  updatePresets(
    projectId: string,
    ownerId: string,
    presets: Record<string, PresetDefinition>,
  ): Promise<ProjectRecord | null>;
  updateSettings(
    projectId: string,
    ownerId: string,
    patch: { requireSignedUrls?: boolean; name?: string },
  ): Promise<ProjectRecord | null>;
  rotateSecretKey(
    projectId: string,
    ownerId: string,
    next: {
      secretKeyHash: string;
      secretKeyEncryptedOrMasked: string;
      secretKeyMasked: string;
    },
  ): Promise<ProjectRecord | null>;
  deleteById(id: string): Promise<boolean>;
}

export interface AssetRecord {
  id: string;
  projectId: string;
  path: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  blurhash: string;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertAssetInput {
  projectId: string;
  path: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  blurhash: string;
  tags?: string[];
}

export interface AssetRepositoryPort {
  upsert(input: UpsertAssetInput): Promise<AssetRecord>;
  findById(id: string): Promise<AssetRecord | null>;
  findByProjectAndPath(projectId: string, path: string): Promise<AssetRecord | null>;
  listByProject(
    projectId: string,
    options?: { prefix?: string; tag?: string; limit?: number; offset?: number },
  ): Promise<AssetRecord[]>;
  countByProject(projectId: string): Promise<number>;
  deleteById(id: string): Promise<boolean>;
  deleteByProjectId(projectId: string): Promise<number>;
  deleteByProjectAndPath(projectId: string, path: string): Promise<boolean>;
}
