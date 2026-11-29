import { Types } from 'mongoose';
import type { PresetDefinition } from '../../domain/transform.js';
import type {
  AssetRecord,
  AssetRepositoryPort,
  CreateProjectInput,
  ProjectRecord,
  ProjectRepositoryPort,
  UpsertAssetInput,
  UpsertUserInput,
  UserRecord,
  UserRepositoryPort,
} from '../../ports/repositories.port.js';
import { AssetModel, ProjectModel, UserModel, type AssetDoc, type ProjectDoc, type UserDoc } from './models.js';

function mapUser(doc: UserDoc): UserRecord {
  return {
    id: doc._id.toString(),
    googleId: doc.googleId,
    email: doc.email,
    name: doc.name,
    avatarUrl: doc.avatarUrl,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function mapPresets(raw: unknown): Record<string, PresetDefinition> {
  if (raw instanceof Map) {
    const out: Record<string, PresetDefinition> = {};
    for (const [k, v] of raw.entries()) {
      out[k] = v as PresetDefinition;
    }
    return out;
  }
  if (raw && typeof raw === 'object') {
    return { ...(raw as Record<string, PresetDefinition>) };
  }
  return {};
}

function mapProject(doc: ProjectDoc): ProjectRecord {
  return {
    id: doc._id.toString(),
    ownerId: doc.ownerId.toString(),
    name: doc.name,
    publicKey: doc.publicKey,
    secretKeyHash: doc.secretKeyHash,
    secretKeyEncryptedOrMasked: doc.secretKeyEncryptedOrMasked,
    secretKeyMasked: doc.secretKeyMasked,
    presets: mapPresets(doc.presets),
    dailyBandwidthLimitBytes: doc.dailyBandwidthLimitBytes,
    requireSignedUrls: doc.requireSignedUrls,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function mapAsset(doc: AssetDoc): AssetRecord {
  return {
    id: doc._id.toString(),
    projectId: doc.projectId.toString(),
    path: doc.path,
    storageKey: doc.storageKey,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    width: doc.width,
    height: doc.height,
    blurhash: doc.blurhash,
    tags: [...doc.tags],
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toObjectId(id: string): Types.ObjectId | null {
  return Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;
}

export class MongoUserRepository implements UserRepositoryPort {
  async upsertByGoogleId(input: UpsertUserInput): Promise<UserRecord> {
    const doc = await UserModel.findOneAndUpdate(
      { googleId: input.googleId },
      {
        $set: {
          email: input.email,
          name: input.name,
          avatarUrl: input.avatarUrl,
        },
        $setOnInsert: {
          googleId: input.googleId,
        },
      },
      { upsert: true, new: true },
    );
    return mapUser(doc);
  }

  async findById(id: string): Promise<UserRecord | null> {
    const objectId = toObjectId(id);
    if (!objectId) return null;
    const doc = await UserModel.findById(objectId);
    return doc ? mapUser(doc) : null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const doc = await UserModel.findOne({ email: email.toLowerCase() });
    return doc ? mapUser(doc) : null;
  }
}

export class MongoProjectRepository implements ProjectRepositoryPort {
  async create(input: CreateProjectInput): Promise<ProjectRecord> {
    const ownerObjectId = toObjectId(input.ownerId);
    if (!ownerObjectId) {
      throw new Error('Invalid ownerId');
    }
    const doc = await ProjectModel.create({
      ownerId: ownerObjectId,
      name: input.name,
      publicKey: input.publicKey,
      secretKeyHash: input.secretKeyHash,
      secretKeyEncryptedOrMasked: input.secretKeyEncryptedOrMasked,
      secretKeyMasked: input.secretKeyMasked,
      presets: input.presets ?? {},
      dailyBandwidthLimitBytes: input.dailyBandwidthLimitBytes ?? 10 * 1024 * 1024 * 1024,
      requireSignedUrls: input.requireSignedUrls ?? false,
    });
    return mapProject(doc);
  }

  async findById(id: string): Promise<ProjectRecord | null> {
    const objectId = toObjectId(id);
    if (!objectId) return null;
    const doc = await ProjectModel.findById(objectId);
    return doc ? mapProject(doc) : null;
  }

  async findByPublicKey(publicKey: string): Promise<ProjectRecord | null> {
    const doc = await ProjectModel.findOne({ publicKey });
    return doc ? mapProject(doc) : null;
  }

  async findBySecretKeyHash(secretKeyHash: string): Promise<ProjectRecord | null> {
    const doc = await ProjectModel.findOne({ secretKeyHash });
    return doc ? mapProject(doc) : null;
  }

  async findByOwnerId(ownerId: string): Promise<ProjectRecord[]> {
    const ownerObjectId = toObjectId(ownerId);
    if (!ownerObjectId) return [];
    const docs = await ProjectModel.find({ ownerId: ownerObjectId }).sort({ createdAt: -1 });
    return docs.map(mapProject);
  }

  async updatePresets(
    projectId: string,
    ownerId: string,
    presets: Record<string, PresetDefinition>,
  ): Promise<ProjectRecord | null> {
    const projObjectId = toObjectId(projectId);
    const ownerObjectId = toObjectId(ownerId);
    if (!projObjectId || !ownerObjectId) return null;

    const doc = await ProjectModel.findOneAndUpdate(
      { _id: projObjectId, ownerId: ownerObjectId },
      { $set: { presets } },
      { new: true },
    );
    return doc ? mapProject(doc) : null;
  }

  async updateSettings(
    projectId: string,
    ownerId: string,
    patch: { requireSignedUrls?: boolean; name?: string },
  ): Promise<ProjectRecord | null> {
    const projObjectId = toObjectId(projectId);
    const ownerObjectId = toObjectId(ownerId);
    if (!projObjectId || !ownerObjectId) return null;

    const updates: Record<string, unknown> = {};
    if (patch.requireSignedUrls !== undefined) {
      updates.requireSignedUrls = patch.requireSignedUrls;
    }
    if (patch.name !== undefined) {
      updates.name = patch.name;
    }

    const doc = await ProjectModel.findOneAndUpdate(
      { _id: projObjectId, ownerId: ownerObjectId },
      { $set: updates },
      { new: true },
    );
    return doc ? mapProject(doc) : null;
  }

  async rotateSecretKey(
    projectId: string,
    ownerId: string,
    next: {
      secretKeyHash: string;
      secretKeyEncryptedOrMasked: string;
      secretKeyMasked: string;
    },
  ): Promise<ProjectRecord | null> {
    const projObjectId = toObjectId(projectId);
    const ownerObjectId = toObjectId(ownerId);
    if (!projObjectId || !ownerObjectId) return null;

    const doc = await ProjectModel.findOneAndUpdate(
      { _id: projObjectId, ownerId: ownerObjectId },
      {
        $set: {
          secretKeyHash: next.secretKeyHash,
          secretKeyEncryptedOrMasked: next.secretKeyEncryptedOrMasked,
          secretKeyMasked: next.secretKeyMasked,
        },
      },
      { new: true },
    );
    return doc ? mapProject(doc) : null;
  }

  async deleteById(id: string): Promise<boolean> {
    const objectId = toObjectId(id);
    if (!objectId) return false;
    const res = await ProjectModel.deleteOne({ _id: objectId });
    return res.deletedCount > 0;
  }
}

export class MongoAssetRepository implements AssetRepositoryPort {
  async upsert(input: UpsertAssetInput): Promise<AssetRecord> {
    const projectObjectId = toObjectId(input.projectId);
    if (!projectObjectId) {
      throw new Error('Invalid projectId');
    }
    const doc = await AssetModel.findOneAndUpdate(
      { projectId: projectObjectId, path: input.path },
      {
        $set: {
          storageKey: input.storageKey,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          width: input.width,
          height: input.height,
          blurhash: input.blurhash,
          tags: input.tags ?? [],
        },
        $setOnInsert: {
          projectId: projectObjectId,
          path: input.path,
        },
      },
      { upsert: true, new: true },
    );
    return mapAsset(doc);
  }

  async findById(id: string): Promise<AssetRecord | null> {
    const objectId = toObjectId(id);
    if (!objectId) return null;
    const doc = await AssetModel.findById(objectId);
    return doc ? mapAsset(doc) : null;
  }

  async findByProjectAndPath(projectId: string, path: string): Promise<AssetRecord | null> {
    const projectObjectId = toObjectId(projectId);
    if (!projectObjectId) return null;
    const doc = await AssetModel.findOne({ projectId: projectObjectId, path });
    return doc ? mapAsset(doc) : null;
  }

  async listByProject(
    projectId: string,
    options: { prefix?: string; tag?: string; limit?: number; offset?: number } = {},
  ): Promise<AssetRecord[]> {
    const projectObjectId = toObjectId(projectId);
    if (!projectObjectId) return [];

    const query: Record<string, unknown> = { projectId: projectObjectId };
    if (options.prefix) {
      const escaped = options.prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.path = { $regex: `^${escaped}` };
    }
    if (options.tag) {
      query.tags = options.tag;
    }

    const limit = Math.min(100, Math.max(1, options.limit ?? 50));
    const offset = Math.max(0, options.offset ?? 0);

    const docs = await AssetModel.find(query)
      .sort({ createdAt: -1 })
      .skip(offset)
      .limit(limit);
    return docs.map(mapAsset);
  }

  async countByProject(projectId: string): Promise<number> {
    const projectObjectId = toObjectId(projectId);
    if (!projectObjectId) return 0;
    return AssetModel.countDocuments({ projectId: projectObjectId });
  }

  async deleteById(id: string): Promise<boolean> {
    const objectId = toObjectId(id);
    if (!objectId) return false;
    const res = await AssetModel.deleteOne({ _id: objectId });
    return res.deletedCount > 0;
  }

  async deleteByProjectId(projectId: string): Promise<number> {
    const projectObjectId = toObjectId(projectId);
    if (!projectObjectId) return 0;
    const res = await AssetModel.deleteMany({ projectId: projectObjectId });
    return res.deletedCount ?? 0;
  }

  async deleteByProjectAndPath(projectId: string, path: string): Promise<boolean> {
    const projectObjectId = toObjectId(projectId);
    if (!projectObjectId) return false;
    const res = await AssetModel.deleteOne({ projectId: projectObjectId, path });
    return res.deletedCount > 0;
  }
}
