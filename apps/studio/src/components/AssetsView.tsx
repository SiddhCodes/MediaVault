import { useRef, useState, type DragEvent } from 'react';
import { MediaImage, MediaVaultProvider } from '@mediavault/react';
import {
  AlertTriangle,
  Check,
  Copy,
  Eraser,
  Image as ImageIcon,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  deleteAsset,
  formatBytes,
  formatShortDate,
  getCdnBaseUrl,
  purgeAsset,
  uploadAssetFlow,
  type Asset,
  type Project,
} from '../lib/api.ts';
import { EmptyProjectState } from './EmptyProjectState.tsx';

interface AssetsViewProps {
  project: Project | null;
  assets: Asset[];
  loading: boolean;
  searchQuery: string;
  viewMode: 'grid' | 'list';
  onRefreshAssets: () => Promise<void>;
  onAssetDeleted: (assetId: string) => void;
  onOpenNewProject?: () => void;
}

export function AssetsView({
  project,
  assets,
  loading,
  searchQuery,
  viewMode,
  onRefreshAssets,
  onAssetDeleted,
  onOpenNewProject,
}: AssetsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [folderPrefix, setFolderPrefix] = useState('uploads');
  const [tagsInput, setTagsInput] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadingName, setUploadingName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [purgingPath, setPurgingPath] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [confirmDeleteAsset, setConfirmDeleteAsset] = useState<Asset | null>(null);
  const [deleting, setDeleting] = useState(false);

  if (!project) {
    return (
      <EmptyProjectState
        title="No project selected"
        description="Select or create a project first to upload and inspect assets."
        icon={ImageIcon}
        onOpenNewProject={onOpenNewProject}
      />
    );
  }

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0]!;
    setError(null);
    setStatusNotice(null);
    setUploadingName(file.name);
    setUploadProgress(0);

    const prefixClean = folderPrefix.trim().replace(/^\/+|\/+$/g, '');
    const targetPath = prefixClean ? `${prefixClean}/${file.name}` : file.name;
    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      await uploadAssetFlow({
        projectId: project.id,
        file,
        path: targetPath,
        tags,
        onProgress: (pct) => setUploadProgress(pct),
      });
      await onRefreshAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadProgress(null);
      setUploadingName(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void handleFiles(e.dataTransfer.files);
  };

  const cdnBaseUrl = getCdnBaseUrl();

  const handleCopyCdnUrl = async (asset: Asset) => {
    const url = `${cdnBaseUrl}/${project.publicKey}/tr:f-auto,w-auto/${asset.path}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(asset.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handlePurge = async (asset: Asset) => {
    setError(null);
    setPurgingPath(asset.path);
    try {
      const res = await purgeAsset(project.id, asset.path);
      setStatusNotice(`Purged ${res.deletedDerivedCount} cached variant(s) for ${res.path}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purge failed');
    } finally {
      setPurgingPath(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteAsset) return;
    setError(null);
    setDeleting(true);
    try {
      const res = await deleteAsset(project.id, confirmDeleteAsset.id);
      onAssetDeleted(res.id);
      setStatusNotice(`Permanently deleted "${res.path}" and all cached variants.`);
      setConfirmDeleteAsset(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete asset');
    } finally {
      setDeleting(false);
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const filteredAssets = assets.filter((asset) => {
    if (!query) return true;
    return (
      asset.path.toLowerCase().includes(query) ||
      asset.tags.some((t) => t.toLowerCase().includes(query))
    );
  });

  return (
    <MediaVaultProvider publicKey={project.publicKey} cdnBaseUrl={cdnBaseUrl}>
      <div className="px-6 py-6 space-y-6">
        {/* Drag-and-Drop 3-Step Presigned Uploader */}
        <div
          className="bg-white p-5"
          style={{
            border: '1px solid var(--gray-200)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[14px] font-semibold text-[#171717]">Upload Asset</h2>
              <p className="text-[12px] text-[#666666]">
                3-step presigned upload: <span className="font-mono">presign</span> → direct{' '}
                <span className="font-mono">PUT</span> → <span className="font-mono">confirm</span>{' '}
                (extracts dimensions &amp; BlurHash).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={folderPrefix}
                onChange={(e) => setFolderPrefix(e.target.value)}
                placeholder="folder prefix"
                className="h-8 w-36 px-2.5 text-[12px] border border-[#ebebeb] rounded-[6px]"
              />
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="tags (comma-sep)"
                className="h-8 w-40 px-2.5 text-[12px] border border-[#ebebeb] rounded-[6px]"
              />
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
              dragging ? 'bg-[#eff6ff] border-[#0070f3]' : 'bg-[#fafafa] hover:bg-[#f2f2f2]'
            }`}
            style={{
              border: `1px dashed ${dragging ? '#0070f3' : '#c9c9c9'}`,
              borderRadius: 'var(--radius-md)',
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleFiles(e.target.files)}
            />
            <UploadCloud size={22} strokeWidth={1.5} className="text-[#666666] mb-2" />
            <div className="text-[13px] font-medium text-[#171717]">
              Drop an image here, or click to select
            </div>
            <div className="text-[12px] text-[#8f8f8f] mt-0.5">
              PNG, JPEG, WebP, or AVIF stored under origin/{project.id}/
            </div>
          </div>

          {uploadProgress !== null ? (
            <div className="mt-3">
              <div className="flex items-center justify-between text-[12px] text-[#666666] mb-1">
                <span>Uploading {uploadingName}...</span>
                <span className="tabular-nums">{uploadProgress}%</span>
              </div>
              <div className="h-1.5 w-full bg-[#f2f2f2] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0070f3] transition-all"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          ) : null}

          {error ? (
            <div className="mt-3 text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-[6px] px-3 py-2">
              {error}
            </div>
          ) : null}

          {statusNotice ? (
            <div className="mt-3 flex items-center justify-between text-[12px] text-[#171717] bg-[#fafafa] border border-[#ebebeb] rounded-[6px] px-3 py-2">
              <div className="flex items-center gap-2">
                <Check size={14} className="text-[#0070f3] shrink-0" />
                <span>{statusNotice}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setStatusNotice(null)}
                className="text-[#8f8f8f] hover:text-[#171717] cursor-pointer"
              >
                <X size={13} />
              </button>
            </div>
          ) : null}
        </div>

        {/* Asset List Header */}
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[#171717]">
            Assets{' '}
            <span className="tabular-nums font-normal text-[#666666]">
              ({filteredAssets.length})
            </span>
          </h2>
          <button
            type="button"
            onClick={() => void onRefreshAssets()}
            className="h-8 px-2.5 flex items-center gap-1.5 text-[12px] font-medium text-[#666666] hover:text-[#171717] bg-white border border-[#ebebeb] rounded-[6px] cursor-pointer"
          >
            <RefreshCw size={13} strokeWidth={1.5} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>

        {filteredAssets.length === 0 ? (
          <div className="p-10 bg-white border border-[#ebebeb] rounded-[8px] flex flex-col items-center text-center">
            <ImageIcon size={20} strokeWidth={1.5} className="text-[#8f8f8f] mb-2" />
            <div className="text-[14px] font-medium text-[#171717]">No assets found</div>
            <p className="text-[12px] text-[#666666] mt-1">
              Upload an image above to preview BlurHash decoding and responsive CDN delivery.
            </p>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="mv-assets-grid">
            {filteredAssets.map((asset) => (
              <div
                key={asset.id}
                className="bg-white overflow-hidden flex flex-col"
                style={{
                  border: '1px solid var(--gray-200)',
                  borderRadius: 'var(--radius-md)',
                }}
              >
                <div className="bg-[#fafafa] border-b border-[#ebebeb] h-44 overflow-hidden">
                  <MediaImage
                    src={asset.path}
                    alt={asset.path}
                    width={asset.width}
                    height={asset.height}
                    blurhash={asset.blurhash}
                    transforms={{ crop: 'cover', format: 'auto' }}
                    className="w-full h-full"
                  />
                </div>
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-[13px] font-medium text-[#171717] truncate" title={asset.path}>
                      {asset.path}
                    </div>
                    <div className="text-[12px] text-[#666666] tabular-nums mt-0.5 flex items-center gap-2">
                      <span>
                        {asset.width} × {asset.height}
                      </span>
                      <span>·</span>
                      <span>{formatBytes(asset.sizeBytes)}</span>
                    </div>
                    {asset.tags.length > 0 ? (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {asset.tags.map((tag) => (
                          <span
                            key={tag}
                            className="text-[11px] px-1.5 py-0.5 bg-[#f2f2f2] text-[#666666] rounded"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[#ebebeb]">
                    <button
                      type="button"
                      onClick={() => void handleCopyCdnUrl(asset)}
                      className="flex-1 h-8 px-2.5 flex items-center justify-center gap-1.5 text-[12px] font-medium text-[#171717] bg-white hover:bg-[#fafafa] border border-[#ebebeb] rounded-[6px] cursor-pointer"
                    >
                      {copiedId === asset.id ? (
                        <Check size={13} className="text-[#0070f3]" />
                      ) : (
                        <Copy size={13} />
                      )}
                      <span>{copiedId === asset.id ? 'Copied' : 'Copy URL'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={purgingPath === asset.path}
                      onClick={() => void handlePurge(asset)}
                      title="Purge derived variants"
                      className="h-8 px-2.5 flex items-center gap-1 text-[12px] font-medium text-[#666666] hover:text-[#171717] bg-white hover:bg-[#fafafa] border border-[#ebebeb] rounded-[6px] disabled:opacity-50 cursor-pointer"
                    >
                      <Eraser size={13} strokeWidth={1.5} />
                      <span>{purgingPath === asset.path ? 'Purging...' : 'Purge'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAsset(asset)}
                      title="Delete asset permanently"
                      aria-label={`Delete ${asset.path}`}
                      className="h-8 px-2.5 flex items-center gap-1 text-[12px] font-medium text-red-600 hover:bg-red-50 bg-white border border-[#ebebeb] rounded-[6px] cursor-pointer"
                    >
                      <Trash2 size={13} strokeWidth={1.5} />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div
            className="bg-white divide-y divide-[#ebebeb] overflow-x-auto"
            style={{
              border: '1px solid var(--gray-200)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            {filteredAssets.map((asset) => (
              <div
                key={asset.id}
                className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-[#fafafa]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-[6px] overflow-hidden border border-[#ebebeb] bg-[#fafafa] shrink-0">
                    <MediaImage
                      src={asset.path}
                      alt={asset.path}
                      width={asset.width}
                      height={asset.height}
                      blurhash={asset.blurhash}
                      responsive={false}
                      className="w-full h-full"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#171717] truncate">
                      {asset.path}
                    </div>
                    <div className="text-[12px] text-[#666666] tabular-nums flex items-center gap-2 mt-0.5">
                      <span>
                        {asset.width} × {asset.height}
                      </span>
                      <span>·</span>
                      <span>{formatBytes(asset.sizeBytes)}</span>
                      <span>·</span>
                      <span>{formatShortDate(asset.createdAt)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyCdnUrl(asset)}
                    className="h-8 px-2.5 flex items-center gap-1.5 text-[12px] font-medium border border-[#ebebeb] rounded-[6px] bg-white hover:bg-[#fafafa] cursor-pointer"
                  >
                    {copiedId === asset.id ? (
                      <Check size={13} className="text-[#0070f3]" />
                    ) : (
                      <Copy size={13} />
                    )}
                    <span>{copiedId === asset.id ? 'Copied' : 'Copy URL'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={purgingPath === asset.path}
                    onClick={() => void handlePurge(asset)}
                    className="h-8 px-2.5 flex items-center gap-1 text-[12px] font-medium text-[#666666] hover:text-[#171717] border border-[#ebebeb] rounded-[6px] bg-white hover:bg-[#fafafa] cursor-pointer"
                  >
                    <Eraser size={13} strokeWidth={1.5} />
                    <span>Purge</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAsset(asset)}
                    className="h-8 px-2.5 flex items-center gap-1 text-[12px] font-medium text-red-600 hover:bg-red-50 border border-[#ebebeb] rounded-[6px] bg-white cursor-pointer"
                  >
                    <Trash2 size={13} strokeWidth={1.5} />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Permanent Delete Confirmation Modal */}
      {confirmDeleteAsset ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30">
          <div
            className="w-full max-w-[420px] bg-white p-6 space-y-4"
            style={{
              border: '1px solid var(--gray-200)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <div className="flex items-center gap-2 text-[#171717]">
              <AlertTriangle size={18} strokeWidth={1.5} className="text-red-600 shrink-0" />
              <h3 className="text-[15px] font-semibold">Delete Asset Permanently?</h3>
            </div>
            <p className="text-[13px] text-[#666666] leading-[1.5]">
              This will permanently remove{' '}
              <span className="font-mono text-[#171717]">{confirmDeleteAsset.path}</span> from
              object storage, purge all cached CDN variants, and delete its metadata record. This
              action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteAsset(null)}
                className="h-9 px-3 text-[13px] font-medium text-[#666666] border border-[#ebebeb] rounded-[6px] hover:bg-[#fafafa] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="h-9 px-4 text-[13px] font-medium text-white bg-red-600 hover:bg-red-700 rounded-[6px] disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </MediaVaultProvider>
  );
}
