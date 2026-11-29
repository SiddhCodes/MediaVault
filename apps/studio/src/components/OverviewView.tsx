import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  EyeOff,
  FolderPlus,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  formatBytes,
  formatShortDate,
  type Asset,
  type Project,
  type ProjectUsage,
} from '../lib/api.ts';
import { DeleteProjectModal } from './DeleteProjectModal.tsx';
import type { NavSection } from './Sidebar.tsx';

interface OverviewViewProps {
  projects: Project[];
  activeProject: Project | null;
  usage: ProjectUsage | null;
  recentAssets: Asset[];
  searchQuery: string;
  viewMode: 'grid' | 'list';
  filterSignedOnly: boolean;
  onSelectProject: (project: Project) => void;
  onNavigate: (nav: NavSection) => void;
  onOpenNewProject: () => void;
  onProjectDeleted: (project: Project) => void;
}

function ProgressRing({ ratio, color = '#0070f3' }: { ratio: number; color?: string }) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const r = 6;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped);
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="8" cy="8" r={r} fill="none" stroke="#ebebeb" strokeWidth="2" />
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeDasharray={c}
        strokeDashoffset={offset}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function OverviewView({
  projects,
  activeProject,
  usage,
  recentAssets,
  searchQuery,
  viewMode,
  filterSignedOnly,
  onSelectProject,
  onNavigate,
  onOpenNewProject,
  onProjectDeleted,
}: OverviewViewProps) {
  const [usageExpanded, setUsageExpanded] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);

  const query = searchQuery.trim().toLowerCase();
  const filteredProjects = projects.filter((proj) => {
    if (filterSignedOnly && !proj.requireSignedUrls) return false;
    if (!query) return true;
    return (
      proj.name.toLowerCase().includes(query) ||
      proj.publicKey.toLowerCase().includes(query)
    );
  });

  const assetCount = usage?.assetCount ?? recentAssets.length;
  const bwUsed = usage?.dailyBandwidthUsedBytes ?? 0;
  const bwLimit = usage?.dailyBandwidthLimitBytes ?? activeProject?.dailyBandwidthLimitBytes ?? 0;
  const presetCount =
    usage?.presetCount ?? (activeProject ? Object.keys(activeProject.presets).length : 0);

  const bwRatio = bwLimit > 0 ? bwUsed / bwLimit : 0;
  const assetRatio = Math.min(1, assetCount / 100);
  const presetRatio = Math.min(1, presetCount / 10);

  return (
    <div className="mv-overview-grid">
      {/* Left Column (406px) */}
      <div className="space-y-[22px]">
        {/* Usage Card */}
        <section
          className="relative bg-white p-4 pb-6"
          style={{
            border: '1px solid var(--gray-200)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-[14px] font-semibold text-[#171717]">Usage</h2>
            <span className="text-[12px] text-[#666666] truncate max-w-[180px]">
              {activeProject ? activeProject.name : 'No project'}
            </span>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-[13px]">
              <div className="flex items-center gap-2 text-[#171717]">
                <ProgressRing ratio={assetRatio} />
                <span>Assets Stored</span>
              </div>
              <span className="tabular-nums font-medium text-[#666666]">{assetCount}</span>
            </div>

            <div className="flex items-center justify-between text-[13px]">
              <div className="flex items-center gap-2 text-[#171717]">
                <ProgressRing ratio={bwRatio} />
                <span>Daily Bandwidth Used</span>
              </div>
              <span className="tabular-nums font-medium text-[#666666]">
                {formatBytes(bwUsed)} / {bwLimit > 0 ? formatBytes(bwLimit) : 'Unlimited'}
              </span>
            </div>

            <div className="flex items-center justify-between text-[13px]">
              <div className="flex items-center gap-2 text-[#171717]">
                <ProgressRing ratio={presetRatio} color="#171717" />
                <span>Active Presets</span>
              </div>
              <span className="tabular-nums font-medium text-[#666666]">{presetCount}</span>
            </div>
          </div>

          {usageExpanded ? (
            <div className="mt-4 pt-3 border-t border-[#ebebeb] space-y-2 text-[12px] text-[#666666]">
              <div className="flex items-center justify-between">
                <span>Bandwidth Remaining Today</span>
                <span className="tabular-nums font-medium text-[#171717]">
                  {bwLimit > 0 ? formatBytes(Math.max(0, bwLimit - bwUsed)) : 'Unlimited'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>CDN Endpoint</span>
                <span className="font-mono text-[11px] text-[#171717] truncate max-w-[210px]">
                  {activeProject ? `/cdn/${activeProject.publicKey}` : '—'}
                </span>
              </div>
            </div>
          ) : null}

          <button
            type="button"
            aria-label={usageExpanded ? 'Collapse usage details' : 'Expand usage details'}
            onClick={() => setUsageExpanded((v) => !v)}
            className="absolute left-1/2 -bottom-3 -translate-x-1/2 w-6 h-6 rounded-full bg-white flex items-center justify-center text-[#666666] hover:text-[#171717] hover:border-[#c9c9c9] transition-colors cursor-pointer"
            style={{ border: '1px solid var(--gray-200)' }}
          >
            {usageExpanded ? (
              <ChevronUp size={13} strokeWidth={1.5} />
            ) : (
              <ChevronDown size={13} strokeWidth={1.5} />
            )}
          </button>
        </section>

        {/* Security Card */}
        <section
          className="bg-white p-4"
          style={{
            border: '1px solid var(--gray-200)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className="w-8 h-8 shrink-0 flex items-center justify-center bg-[#fafafa] text-[#171717]"
                style={{
                  border: '1px solid var(--gray-200)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <ShieldCheck size={16} strokeWidth={1.5} />
              </div>
              <div>
                <h2 className="text-[14px] font-semibold text-[#171717]">Security</h2>
                <p className="text-[12px] text-[#666666] mt-0.5 leading-[1.45]">
                  EXIF &amp; GPS metadata stripped by default.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('api-keys')}
              className="h-8 px-2.5 text-[12px] font-medium text-[#171717] bg-white hover:bg-[#fafafa] shrink-0 transition-colors cursor-pointer"
              style={{
                border: '1px solid var(--gray-200)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              Manage Keys
            </button>
          </div>

          <div className="mt-4 pt-3 border-t border-[#ebebeb] flex items-center justify-between text-[12px]">
            <span className="text-[#666666]">HMAC-SHA256 Signed URLs</span>
            <span
              className={`px-2 py-0.5 rounded-full font-medium ${
                activeProject?.requireSignedUrls
                  ? 'bg-[#eff6ff] text-[#0070f3]'
                  : 'bg-[#f2f2f2] text-[#666666]'
              }`}
            >
              {activeProject?.requireSignedUrls ? 'Required' : 'Optional'}
            </span>
          </div>
        </section>

        {/* Recent Uploads Card */}
        <section
          className="bg-white p-4"
          style={{
            border: '1px solid var(--gray-200)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#171717]">Recent Uploads</h2>
            {recentAssets.length > 0 ? (
              <button
                type="button"
                onClick={() => onNavigate('assets')}
                className="text-[12px] text-[#666666] hover:text-[#171717] cursor-pointer"
              >
                View all
              </button>
            ) : null}
          </div>

          {recentAssets.length === 0 ? (
            <div className="py-5 flex flex-col items-center text-center">
              <div
                className="w-8 h-8 mb-2.5 flex items-center justify-center bg-[#fafafa] text-[#8f8f8f]"
                style={{
                  border: '1px solid var(--gray-200)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <EyeOff size={16} strokeWidth={1.5} />
              </div>
              <div className="text-[13px] font-medium text-[#171717]">No assets uploaded yet</div>
              <p className="text-[12px] text-[#666666] mt-0.5">
                Upload an image in Assets to generate BlurHash and variants.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#ebebeb]">
              {recentAssets.slice(0, 5).map((asset) => (
                <div
                  key={asset.id}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#171717] truncate">
                      {asset.path}
                    </div>
                    <div className="text-[11px] text-[#666666] tabular-nums flex items-center gap-2 mt-0.5">
                      <span>
                        {asset.width} × {asset.height}
                      </span>
                      <span>·</span>
                      <span>{formatBytes(asset.sizeBytes)}</span>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] px-2 py-0.5 rounded-full bg-[#f2f2f2] text-[#666666] font-mono">
                    BlurHash
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Right Column: Projects Grid / List */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[14px] font-semibold text-[#171717]">
            Projects{' '}
            <span className="tabular-nums font-normal text-[#666666]">
              ({filteredProjects.length})
            </span>
          </h2>
        </div>

        {filteredProjects.length === 0 ? (
          <div
            className="bg-white p-10 flex flex-col items-center text-center"
            style={{
              border: '1px solid var(--gray-200)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <div
              className="w-9 h-9 mb-3 flex items-center justify-center bg-[#fafafa] text-[#666666]"
              style={{
                border: '1px solid var(--gray-200)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <FolderPlus size={16} strokeWidth={1.5} />
            </div>
            <div className="text-[14px] font-medium text-[#171717]">
              {projects.length === 0 ? 'Create your first MediaVault project' : 'No matching projects'}
            </div>
            <p className="text-[13px] text-[#666666] mt-1 mb-4">
              {projects.length === 0
                ? 'Projects isolate origin storage prefixes, API keys, and CDN presets.'
                : 'Try clearing your search or filter.'}
            </p>
            {projects.length === 0 ? (
              <button
                type="button"
                onClick={onOpenNewProject}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-white bg-[#171717] hover:bg-[#383838] rounded-[6px] cursor-pointer"
              >
                <Plus size={14} strokeWidth={1.5} />
                <span>New Project</span>
              </button>
            ) : null}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="mv-projects-grid">
            {filteredProjects.map((project) => {
              const isSelected = project.id === activeProject?.id;
              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => {
                    onSelectProject(project);
                    onNavigate('assets');
                  }}
                  className={`h-[124px] p-4 bg-white text-left flex flex-col justify-between transition-all cursor-pointer hover:shadow-sm ${
                    isSelected ? 'ring-1 ring-[#171717]' : ''
                  }`}
                  style={{
                    border: `1px solid ${isSelected ? '#171717' : 'var(--gray-200)'}`,
                    borderRadius: 'var(--radius-md)',
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected) e.currentTarget.style.borderColor = 'var(--gray-500)';
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) e.currentTarget.style.borderColor = 'var(--gray-200)';
                  }}
                >
                  <div className="flex items-start justify-between gap-2 w-full">
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[#171717] truncate">
                        {project.name}
                      </div>
                      <div className="text-[13px] text-[#666666] truncate font-mono mt-0.5">
                        /cdn/{project.publicKey}
                      </div>
                    </div>
                    <CheckCircle2
                      size={16}
                      strokeWidth={1.75}
                      style={{ color: 'var(--blue-500)' }}
                      className="shrink-0 mt-0.5"
                    />
                  </div>

                  <div className="flex items-center justify-between w-full text-[12px] text-[#666666]">
                    <span className="tabular-nums">
                      {formatShortDate(project.createdAt)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#f2f2f2] text-[#666666]">
                        {project.requireSignedUrls ? 'Signed' : 'Public'}
                      </span>
                      <span
                        role="button"
                        tabIndex={0}
                        title={`Delete ${project.name}`}
                        aria-label={`Delete ${project.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setProjectToDelete(project);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            setProjectToDelete(project);
                          }
                        }}
                        className="p-1 rounded-[4px] text-[#8f8f8f] hover:text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 size={13} strokeWidth={1.5} />
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div
            className="bg-white divide-y divide-[#ebebeb]"
            style={{
              border: '1px solid var(--gray-200)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            {filteredProjects.map((project) => {
              const isSelected = project.id === activeProject?.id;
              return (
                <div
                  key={project.id}
                  onClick={() => {
                    onSelectProject(project);
                    onNavigate('assets');
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between gap-4 text-left hover:bg-[#fafafa] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CheckCircle2
                      size={16}
                      strokeWidth={1.75}
                      style={{ color: isSelected ? 'var(--blue-500)' : '#a8a8a8' }}
                      className="shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[#171717] truncate">
                        {project.name}
                      </div>
                      <div className="text-[12px] font-mono text-[#666666] truncate">
                        /cdn/{project.publicKey}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 text-[12px] text-[#666666]">
                    <span className="px-2 py-0.5 rounded-full bg-[#f2f2f2] text-[11px]">
                      {project.requireSignedUrls ? 'Signed' : 'Public'}
                    </span>
                    <span className="tabular-nums">{formatShortDate(project.createdAt)}</span>
                    <button
                      type="button"
                      title={`Delete ${project.name}`}
                      aria-label={`Delete ${project.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setProjectToDelete(project);
                      }}
                      className="p-1.5 rounded-[4px] text-[#8f8f8f] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 size={14} strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <DeleteProjectModal
        project={projectToDelete}
        onClose={() => setProjectToDelete(null)}
        onDeleted={onProjectDeleted}
      />
    </div>
  );
}
