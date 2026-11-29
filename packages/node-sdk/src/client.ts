import {
  deleteAsset,
  getUploadAuth,
  listAssets,
  purgeAsset,
  uploadAsset,
  type AssetRecord,
  type DeleteAssetResult,
  type ListAssetsQuery,
  type ListAssetsResult,
  type PurgeResult,
  type UploadAuthOptions,
  type UploadAuthResult,
  type UploadOptions,
} from './api.js';
import { MediaVaultError } from './errors.js';
import {
  buildCdnUrl,
  buildResponsiveSources,
  type BuildUrlOptions,
  type ResponsiveOptions,
  type ResponsiveSources,
} from './url.js';

export interface MediaVaultConfig {
  publicKey: string;
  secretKey?: string;
  cdnBaseUrl: string;
  apiBaseUrl?: string;
}

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

function validateAndParseUrl(raw: string, fieldName: string): URL {
  try {
    return new URL(raw);
  } catch {
    throw new MediaVaultError(`${fieldName} must be a valid URL`, 400, 'INVALID_CONFIG');
  }
}

export class MediaVault {
  readonly publicKey: string;
  readonly cdnBaseUrl: string;
  readonly apiBaseUrl: string;
  private readonly secretKey?: string;

  constructor(config: MediaVaultConfig) {
    if (!config.publicKey || !config.publicKey.startsWith('mv_pk_')) {
      throw new MediaVaultError(
        'publicKey must start with "mv_pk_"',
        400,
        'INVALID_PUBLIC_KEY',
      );
    }

    if (config.secretKey !== undefined && !config.secretKey.startsWith('mv_sk_')) {
      throw new MediaVaultError(
        'secretKey must start with "mv_sk_"',
        400,
        'INVALID_SECRET_KEY',
      );
    }

    if (!config.cdnBaseUrl) {
      throw new MediaVaultError('cdnBaseUrl is required', 400, 'INVALID_CONFIG');
    }

    const parsedCdnUrl = validateAndParseUrl(config.cdnBaseUrl, 'cdnBaseUrl');
    this.cdnBaseUrl = stripTrailingSlashes(parsedCdnUrl.toString());

    if (config.apiBaseUrl !== undefined) {
      const parsedApiUrl = validateAndParseUrl(config.apiBaseUrl, 'apiBaseUrl');
      this.apiBaseUrl = stripTrailingSlashes(parsedApiUrl.toString());
    } else {
      this.apiBaseUrl = `${parsedCdnUrl.origin}/v1`;
    }

    this.publicKey = config.publicKey;
    this.secretKey = config.secretKey;
  }

  url(options: BuildUrlOptions): string {
    return buildCdnUrl(
      {
        publicKey: this.publicKey,
        secretKey: this.secretKey,
        cdnBaseUrl: this.cdnBaseUrl,
      },
      options,
    );
  }

  getResponsiveSources(options: ResponsiveOptions): ResponsiveSources {
    return buildResponsiveSources(
      {
        publicKey: this.publicKey,
        secretKey: this.secretKey,
        cdnBaseUrl: this.cdnBaseUrl,
      },
      options,
    );
  }

  upload(options: UploadOptions): Promise<AssetRecord> {
    return uploadAsset(
      {
        apiBaseUrl: this.apiBaseUrl,
        secretKey: this.secretKey,
      },
      options,
    );
  }

  getUploadAuth(options: UploadAuthOptions): Promise<UploadAuthResult> {
    return getUploadAuth(
      {
        apiBaseUrl: this.apiBaseUrl,
        secretKey: this.secretKey,
      },
      options,
    );
  }

  listAssets(query?: ListAssetsQuery): Promise<ListAssetsResult> {
    return listAssets(
      {
        apiBaseUrl: this.apiBaseUrl,
        secretKey: this.secretKey,
      },
      query,
    );
  }

  purge(path: string): Promise<PurgeResult> {
    return purgeAsset(
      {
        apiBaseUrl: this.apiBaseUrl,
        secretKey: this.secretKey,
      },
      path,
    );
  }

  deleteAsset(assetId: string): Promise<DeleteAssetResult> {
    return deleteAsset(
      {
        apiBaseUrl: this.apiBaseUrl,
        secretKey: this.secretKey,
      },
      assetId,
    );
  }
}
