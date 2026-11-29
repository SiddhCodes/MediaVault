import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { buildMediaUrl } from '@mediavault/react';
import { Check, Copy, Play, Sliders } from 'lucide-react';
import {
  formatBytes,
  getCdnBaseUrl,
  type Asset,
  type CropMode,
  type OutputFormat,
  type Project,
} from '../lib/api.ts';
import { EmptyProjectState } from './EmptyProjectState.tsx';

interface PlaygroundViewProps {
  project: Project | null;
  assets: Asset[];
  onOpenNewProject?: () => void;
}

type SnippetTab = 'img' | 'node' | 'react';

export function PlaygroundView({ project, assets, onOpenNewProject }: PlaygroundViewProps) {
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [useAutoWidth, setUseAutoWidth] = useState(false);
  const [width, setWidth] = useState<string>('640');
  const [height, setHeight] = useState<string>('');
  const [quality, setQuality] = useState<number>(80);
  const [crop, setCrop] = useState<CropMode>('fill');
  const [format, setFormat] = useState<OutputFormat>('auto');
  const [preset, setPreset] = useState<string>('');

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [xCache, setXCache] = useState<string | null>(null);
  const [serverTiming, setServerTiming] = useState<string | null>(null);
  const [responseBytes, setResponseBytes] = useState<number | null>(null);
  const [responseMime, setResponseMime] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<SnippetTab>('react');
  const [copied, setCopied] = useState(false);

  const inFlightRef = useRef(false);

  useEffect(() => {
    if (assets.length > 0 && !assets.some((a) => a.path === selectedPath)) {
      setSelectedPath(assets[0]!.path);
    }
  }, [assets, selectedPath]);

  const selectedAsset = assets.find((a) => a.path === selectedPath) ?? null;

  const cdnBaseUrl = getCdnBaseUrl();

  const numericWidth = useMemo(() => {
    const trimmed = width.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
    return Math.min(4096, Math.max(1, Math.round(parsed)));
  }, [width]);

  const numericHeight = useMemo(() => {
    const trimmed = height.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
    return Math.min(4096, Math.max(1, Math.round(parsed)));
  }, [height]);

  const transformUrl = useMemo(() => {
    if (!project || !selectedPath) return '';
    return buildMediaUrl(cdnBaseUrl, project.publicKey, selectedPath, {
      width: preset ? undefined : useAutoWidth ? 'auto' : numericWidth,
      height: preset ? undefined : numericHeight,
      quality: preset ? undefined : quality,
      crop: preset ? undefined : crop,
      format,
      preset: preset || undefined,
    });
  }, [
    cdnBaseUrl,
    project,
    selectedPath,
    preset,
    useAutoWidth,
    numericWidth,
    numericHeight,
    quality,
    crop,
    format,
  ]);

  const latestTransformUrlRef = useRef(transformUrl);
  latestTransformUrlRef.current = transformUrl;

  const runPreview = useCallback(async (targetUrl: string) => {
    if (!targetUrl || inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(targetUrl);
      if (!res.ok) {
        throw new Error(`Delivery failed with status ${res.status}`);
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return objUrl;
      });
      setXCache(res.headers.get('x-cache'));
      setServerTiming(res.headers.get('server-timing'));
      setResponseBytes(blob.size);
      setResponseMime(res.headers.get('content-type'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  // Only fetch an initial preview automatically when the active project or selected asset changes
  useEffect(() => {
    if (project && !project.requireSignedUrls && selectedPath && latestTransformUrlRef.current) {
      void runPreview(latestTransformUrlRef.current);
    }
    return () => {
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, [project?.id, project?.requireSignedUrls, selectedPath, runPreview]);

  if (!project) {
    return (
      <EmptyProjectState
        title="No project selected"
        description="Select or create a project first to inspect live transformations."
        icon={Sliders}
        onOpenNewProject={onOpenNewProject}
      />
    );
  }

  const savingsPct =
    selectedAsset && responseBytes !== null && selectedAsset.sizeBytes > 0
      ? Math.round(((selectedAsset.sizeBytes - responseBytes) / selectedAsset.sizeBytes) * 100)
      : null;

  const fullCdnUrl =
    transformUrl.startsWith('http://') || transformUrl.startsWith('https://')
      ? transformUrl
      : `${window.location.origin}${transformUrl}`;
  const snippets: Record<SnippetTab, string> = {
    img: `<img src="${fullCdnUrl}" alt="${selectedPath}" loading="lazy" />`,
    node: `const url = mv.url({\n  path: "${selectedPath}",\n  transforms: { ${
      preset
        ? `preset: "${preset}", format: "${format}"`
        : `${useAutoWidth ? 'width: "auto"' : numericWidth ? `width: ${numericWidth}` : 'width: "auto"'}${numericHeight ? `, height: ${numericHeight}` : ''}, quality: ${quality}, crop: "${crop}", format: "${format}"`
    } }\n});`,
    react: `<MediaImage\n  src="${selectedPath}"\n  alt="${selectedPath}"${
      selectedAsset ? `\n  width={${selectedAsset.width}}\n  height={${selectedAsset.height}}\n  blurhash="${selectedAsset.blurhash}"` : ''
    }\n  transforms={{ ${
      preset
        ? `preset: "${preset}", format: "${format}"`
        : `crop: "${crop}", quality: ${quality}, format: "${format}"`
    } }}\n/>`,
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runPreview(transformUrl);
  };

  return (
    <div className="px-6 py-6 grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-[22px]">
      {/* Controls Panel */}
      <form
        onSubmit={handleSubmit}
        className="bg-white p-4 space-y-4 h-fit"
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[#171717]">Transform Controls</h2>
          <button
            type="submit"
            disabled={!transformUrl || loading}
            className="h-8 px-2.5 flex items-center gap-1.5 text-[12px] font-medium text-white bg-[#171717] hover:bg-[#383838] rounded-[6px] disabled:opacity-50 cursor-pointer"
          >
            <Play size={12} strokeWidth={1.5} />
            <span>{loading ? 'Running...' : 'Run'}</span>
          </button>
        </div>

        <div>
          <label htmlFor="pg-asset" className="block text-[12px] font-medium text-[#666666] mb-1">
            Asset
          </label>
          <select
            id="pg-asset"
            value={selectedPath}
            onChange={(e) => setSelectedPath(e.target.value)}
            className="w-full h-9 px-2.5 text-[13px] bg-white border border-[#ebebeb] rounded-[6px]"
          >
            {assets.length === 0 ? <option value="">No uploaded assets</option> : null}
            {assets.map((a) => (
              <option key={a.id} value={a.path}>
                {a.path} ({a.width}×{a.height})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="pg-preset" className="block text-[12px] font-medium text-[#666666] mb-1">
            Named Preset (optional)
          </label>
          <select
            id="pg-preset"
            value={preset}
            onChange={(e) => setPreset(e.target.value)}
            className="w-full h-9 px-2.5 text-[13px] bg-white border border-[#ebebeb] rounded-[6px]"
          >
            <option value="">Custom parameters</option>
            {Object.keys(project.presets).map((name) => (
              <option key={name} value={name}>
                p-{name}
              </option>
            ))}
          </select>
        </div>

        {!preset ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="pg-width" className="text-[12px] font-medium text-[#666666]">
                    Width
                  </label>
                  <label className="flex items-center gap-1 text-[11px] text-[#666666] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useAutoWidth}
                      onChange={(e) => setUseAutoWidth(e.target.checked)}
                    />
                    <span>w-auto</span>
                  </label>
                </div>
                <input
                  id="pg-width"
                  type="number"
                  min={1}
                  max={4096}
                  disabled={useAutoWidth}
                  value={width}
                  placeholder="auto"
                  onChange={(e) => setWidth(e.target.value)}
                  className="w-full h-9 px-2.5 text-[13px] tabular-nums border border-[#ebebeb] rounded-[6px] disabled:bg-[#fafafa]"
                />
              </div>
              <div>
                <label
                  htmlFor="pg-height"
                  className="block text-[12px] font-medium text-[#666666] mb-1"
                >
                  Height (optional)
                </label>
                <input
                  id="pg-height"
                  type="number"
                  min={1}
                  max={4096}
                  value={height}
                  placeholder="auto"
                  onChange={(e) => setHeight(e.target.value)}
                  className="w-full h-9 px-2.5 text-[13px] tabular-nums border border-[#ebebeb] rounded-[6px]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[12px] mb-1">
                <label htmlFor="pg-quality" className="font-medium text-[#666666]">
                  Quality
                </label>
                <span className="tabular-nums font-medium text-[#171717]">{quality}</span>
              </div>
              <input
                id="pg-quality"
                type="range"
                min={1}
                max={100}
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
                className="w-full accent-[#171717]"
              />
            </div>

            <div>
              <label htmlFor="pg-crop" className="block text-[12px] font-medium text-[#666666] mb-1">
                Crop
              </label>
              <select
                id="pg-crop"
                value={crop}
                onChange={(e) => setCrop(e.target.value as CropMode)}
                className="w-full h-9 px-2.5 text-[13px] bg-white border border-[#ebebeb] rounded-[6px]"
              >
                <option value="fill">c-fill</option>
                <option value="fit">c-fit</option>
                <option value="contain">c-contain</option>
                <option value="cover">c-cover</option>
                <option value="attention">c-attention (smart crop)</option>
              </select>
            </div>
          </>
        ) : null}

        <div>
          <label htmlFor="pg-format" className="block text-[12px] font-medium text-[#666666] mb-1">
            Format
          </label>
          <select
            id="pg-format"
            value={format}
            onChange={(e) => setFormat(e.target.value as OutputFormat)}
            className="w-full h-9 px-2.5 text-[13px] bg-white border border-[#ebebeb] rounded-[6px]"
          >
            <option value="auto">f-auto (Accept negotiation)</option>
            <option value="avif">f-avif</option>
            <option value="webp">f-webp</option>
            <option value="jpeg">f-jpeg</option>
            <option value="png">f-png</option>
          </select>
        </div>
      </form>

      {/* Live Preview & Telemetry */}
      <div className="space-y-4 min-w-0">
        <div
          className="bg-white p-4"
          style={{
            border: '1px solid var(--gray-200)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-[#ebebeb]">
            <div className="text-[12px] font-mono text-[#666666] truncate max-w-full">
              {transformUrl || 'Select an asset to build a transformation URL'}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {xCache ? (
                <span
                  className={`text-[11px] font-mono px-2 py-0.5 rounded-full ${
                    xCache === 'HIT'
                      ? 'bg-[#eff6ff] text-[#0070f3]'
                      : 'bg-[#f2f2f2] text-[#171717]'
                  }`}
                >
                  X-Cache: {xCache}
                </span>
              ) : null}
              {responseMime ? (
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#f2f2f2] text-[#666666]">
                  {responseMime}
                </span>
              ) : null}
              {savingsPct !== null ? (
                <span className="text-[11px] tabular-nums px-2 py-0.5 rounded-full bg-[#f2f2f2] text-[#171717]">
                  {formatBytes(responseBytes!)} ({savingsPct >= 0 ? `-${savingsPct}%` : `+${Math.abs(savingsPct)}%`})
                </span>
              ) : null}
            </div>
          </div>

          {project.requireSignedUrls ? (
            <div className="mb-3 text-[12px] text-[#666666] bg-[#fafafa] border border-[#ebebeb] rounded-[6px] px-3 py-2">
              This project requires signed URLs (`requireSignedUrls=true`). Unsigned playground
              preview requests will return 403 unless signed via `@siddhcodes/mediavault-node`.
            </div>
          ) : null}

          {error ? (
            <div className="mb-3 text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-[6px] px-3 py-2">
              {error}
            </div>
          ) : null}

          <div className="min-h-[280px] bg-[#fafafa] border border-[#ebebeb] rounded-[6px] flex items-center justify-center p-4 overflow-hidden">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={selectedPath}
                className="max-h-[380px] w-auto object-contain rounded-[4px]"
              />
            ) : (
              <span className="text-[13px] text-[#8f8f8f]">
                {assets.length === 0
                  ? 'Upload an asset in the Assets tab to test live transforms.'
                  : loading
                    ? 'Transforming...'
                    : 'Click Run to preview'}
              </span>
            )}
          </div>

          {serverTiming ? (
            <div className="mt-3 text-[12px] font-mono text-[#666666] tabular-nums">
              Server-Timing: {serverTiming}
            </div>
          ) : null}
        </div>

        {/* Code Snippets */}
        <div
          className="bg-white p-4"
          style={{
            border: '1px solid var(--gray-200)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1 bg-[#fafafa] p-0.5 border border-[#ebebeb] rounded-[6px]">
              {(['react', 'node', 'img'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setSnippetTab(tab)}
                  className={`px-2.5 py-1 text-[12px] font-medium rounded-[4px] cursor-pointer ${
                    snippetTab === tab ? 'bg-white text-[#171717] shadow-xs' : 'text-[#666666]'
                  }`}
                >
                  {tab === 'react'
                    ? '<MediaImage />'
                    : tab === 'node'
                      ? '@siddhcodes/mediavault-node'
                      : '<img>'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(snippets[snippetTab]);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="h-8 px-2.5 flex items-center gap-1.5 text-[12px] font-medium border border-[#ebebeb] rounded-[6px] hover:bg-[#fafafa] cursor-pointer"
            >
              {copied ? <Check size={13} className="text-[#0070f3]" /> : <Copy size={13} />}
              <span>{copied ? 'Copied' : 'Copy Snippet'}</span>
            </button>
          </div>

          <pre className="p-3 bg-[#fafafa] border border-[#ebebeb] rounded-[6px] text-[12px] font-mono text-[#171717] overflow-x-auto">
            {snippets[snippetTab]}
          </pre>
        </div>
      </div>
    </div>
  );
}
