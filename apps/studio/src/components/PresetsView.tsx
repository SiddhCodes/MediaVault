import { useState, type FormEvent } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  updateProjectPresets,
  type CropMode,
  type OutputFormat,
  type PresetDefinition,
  type Project,
} from '../lib/api.ts';
import { EmptyProjectState } from './EmptyProjectState.tsx';

interface PresetsViewProps {
  project: Project | null;
  onProjectUpdated: (project: Project) => void;
  onOpenNewProject?: () => void;
}

export function PresetsView({ project, onProjectUpdated, onOpenNewProject }: PresetsViewProps) {
  const [name, setName] = useState('');
  const [width, setWidth] = useState('256');
  const [height, setHeight] = useState('256');
  const [quality, setQuality] = useState('85');
  const [crop, setCrop] = useState<CropMode>('attention');
  const [format, setFormat] = useState<OutputFormat>('auto');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!project) {
    return (
      <EmptyProjectState
        title="No project selected"
        description="Select or create a project to configure named transformation presets."
        icon={Sparkles}
        onOpenNewProject={onOpenNewProject}
      />
    );
  }

  const entries = Object.entries(project.presets);

  const handleAddPreset = async (e: FormEvent) => {
    e.preventDefault();
    const key = name.trim();
    if (!key) return;
    setSaving(true);
    setError(null);

    const def: PresetDefinition = {
      ...(width === 'auto'
        ? { w: 'auto' as const }
        : width
          ? { w: Number(width) }
          : {}),
      ...(height ? { h: Number(height) } : {}),
      ...(quality ? { q: Number(quality) } : {}),
      c: crop,
      f: format,
    };

    try {
      const updated = await updateProjectPresets(project.id, {
        ...project.presets,
        [key]: def,
      });
      onProjectUpdated(updated);
      setName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preset');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePreset = async (presetName: string) => {
    setSaving(true);
    setError(null);
    const next = { ...project.presets };
    delete next[presetName];
    try {
      const updated = await updateProjectPresets(project.id, next);
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete preset');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full max-w-[880px] mx-auto px-6 py-6 space-y-6">
      {/* Add Preset Form */}
      <form
        onSubmit={handleAddPreset}
        className="bg-white p-5 space-y-4"
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div className="flex items-center gap-2">
          <Sparkles size={16} strokeWidth={1.5} className="text-[#171717]" />
          <h2 className="text-[14px] font-semibold text-[#171717]">
            Create Named Preset
          </h2>
        </div>
        <p className="text-[12px] text-[#666666]">
          Named presets like <span className="font-mono">p-avatar</span> prevent arbitrary
          dimension cache-busting and immediately invalidate the Redis project config cache.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
          <div className="col-span-2 sm:col-span-2">
            <label className="block text-[11px] font-medium text-[#666666] mb-1">
              Preset Name
            </label>
            <input
              type="text"
              required
              pattern="[a-zA-Z0-9_-]{1,64}"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="avatar"
              className="w-full h-9 px-2.5 text-[13px] font-mono border border-[#ebebeb] rounded-[6px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#666666] mb-1">Width</label>
            <input
              type="text"
              value={width}
              onChange={(e) => setWidth(e.target.value)}
              placeholder="256 or auto"
              className="w-full h-9 px-2.5 text-[13px] tabular-nums border border-[#ebebeb] rounded-[6px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#666666] mb-1">Height</label>
            <input
              type="number"
              min={1}
              max={4096}
              value={height}
              onChange={(e) => setHeight(e.target.value)}
              className="w-full h-9 px-2.5 text-[13px] tabular-nums border border-[#ebebeb] rounded-[6px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#666666] mb-1">Crop</label>
            <select
              value={crop}
              onChange={(e) => setCrop(e.target.value as CropMode)}
              className="w-full h-9 px-2 text-[13px] bg-white border border-[#ebebeb] rounded-[6px]"
            >
              <option value="attention">attention</option>
              <option value="fill">fill</option>
              <option value="fit">fit</option>
              <option value="contain">contain</option>
              <option value="cover">cover</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#666666] mb-1">Format</label>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as OutputFormat)}
              className="w-full h-9 px-2 text-[13px] bg-white border border-[#ebebeb] rounded-[6px]"
            >
              <option value="auto">auto</option>
              <option value="avif">avif</option>
              <option value="webp">webp</option>
              <option value="jpeg">jpeg</option>
              <option value="png">png</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-2 text-[12px] text-[#666666]">
            <span>Quality:</span>
            <input
              type="number"
              min={1}
              max={100}
              value={quality}
              onChange={(e) => setQuality(e.target.value)}
              className="w-16 h-8 px-2 text-[12px] tabular-nums border border-[#ebebeb] rounded-[6px]"
            />
          </div>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="h-9 px-4 flex items-center gap-1.5 text-[13px] font-medium text-white bg-[#171717] hover:bg-[#383838] rounded-[6px] disabled:opacity-50 cursor-pointer"
          >
            <Plus size={14} strokeWidth={1.5} />
            <span>{saving ? 'Saving...' : 'Save Preset'}</span>
          </button>
        </div>

        {error ? (
          <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-[6px] px-3 py-2">
            {error}
          </div>
        ) : null}
      </form>

      {/* Preset List */}
      <div
        className="bg-white divide-y divide-[#ebebeb]"
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div className="px-4 py-3 text-[13px] font-semibold text-[#171717]">
          Configured Presets ({entries.length})
        </div>
        {entries.length === 0 ? (
          <div className="px-4 py-8 text-center text-[13px] text-[#666666]">
            No presets configured for this project yet.
          </div>
        ) : (
          entries.map(([presetName, def]) => (
            <div key={presetName} className="px-4 py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-[13px] font-mono font-medium text-[#171717]">
                  p-{presetName}
                </div>
                <div className="text-[12px] font-mono text-[#666666] mt-0.5">
                  {def.w ? `w-${def.w} ` : ''}
                  {def.h ? `h-${def.h} ` : ''}
                  {def.c ? `c-${def.c} ` : ''}
                  {def.q ? `q-${def.q} ` : ''}
                  {def.f ? `f-${def.f}` : ''}
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDeletePreset(presetName)}
                className="h-8 px-2.5 flex items-center gap-1 text-[12px] text-[#666666] hover:text-red-600 border border-[#ebebeb] rounded-[6px] hover:bg-[#fafafa] cursor-pointer"
              >
                <Trash2 size={13} strokeWidth={1.5} />
                <span>Remove</span>
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
