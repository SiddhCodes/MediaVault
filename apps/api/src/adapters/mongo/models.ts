import mongoose, { Schema, type Document, type Types } from 'mongoose';
import type { PresetDefinition } from '../../domain/transform.js';

export interface UserDoc extends Document {
  _id: Types.ObjectId;
  googleId: string;
  email: string;
  name: string;
  avatarUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    googleId: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    avatarUrl: { type: String, required: false },
  },
  { timestamps: true },
);

export const UserModel =
  (mongoose.models.User as mongoose.Model<UserDoc> | undefined) ??
  mongoose.model<UserDoc>('User', userSchema);

export interface ProjectDoc extends Document {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  name: string;
  publicKey: string;
  secretKeyHash: string;
  secretKeyEncryptedOrMasked: string;
  secretKeyMasked?: string;
  presets: Map<string, PresetDefinition>;
  dailyBandwidthLimitBytes: number;
  requireSignedUrls: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const presetSubSchema = new Schema<PresetDefinition>(
  {
    w: { type: Schema.Types.Mixed, required: false },
    h: { type: Number, required: false },
    q: { type: Number, required: false },
    c: { type: String, enum: ['fill', 'fit', 'contain', 'cover', 'attention'], required: false },
    f: { type: String, enum: ['auto', 'avif', 'webp', 'jpeg', 'png'], required: false },
  },
  { _id: false },
);

const projectSchema = new Schema<ProjectDoc>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true },
    publicKey: { type: String, required: true, unique: true, index: true },
    secretKeyHash: { type: String, required: true, unique: true, index: true },
    secretKeyEncryptedOrMasked: { type: String, required: true },
    secretKeyMasked: { type: String, required: false },
    presets: {
      type: Map,
      of: presetSubSchema,
      default: () => new Map(),
    },
    dailyBandwidthLimitBytes: {
      type: Number,
      required: true,
      default: 10 * 1024 * 1024 * 1024, // 10 GiB default
    },
    requireSignedUrls: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);

projectSchema.index({ ownerId: 1, createdAt: -1 });

export const ProjectModel =
  (mongoose.models.Project as mongoose.Model<ProjectDoc> | undefined) ??
  mongoose.model<ProjectDoc>('Project', projectSchema);

export interface AssetDoc extends Document {
  _id: Types.ObjectId;
  projectId: Types.ObjectId;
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

const assetSchema = new Schema<AssetDoc>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    path: { type: String, required: true },
    storageKey: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    width: { type: Number, required: true },
    height: { type: Number, required: true },
    blurhash: { type: String, required: true },
    tags: { type: [String], default: [] },
  },
  { timestamps: true },
);

assetSchema.index({ projectId: 1, path: 1 }, { unique: true });
assetSchema.index({ projectId: 1, tags: 1 });
assetSchema.index({ projectId: 1, createdAt: -1 });

export const AssetModel =
  (mongoose.models.Asset as mongoose.Model<AssetDoc> | undefined) ??
  mongoose.model<AssetDoc>('Asset', assetSchema);
