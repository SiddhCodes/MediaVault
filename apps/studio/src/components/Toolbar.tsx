import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Globe, LayoutGrid, List, Search, SlidersHorizontal } from 'lucide-react';
import { getCdnBaseUrl, type Project } from '../lib/api.ts';

interface ToolbarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  viewMode: 'grid' | 'list';
  onViewModeChange: (mode: 'grid' | 'list') => void;
  activeProject: Project | null;
  filterOnlySigned?: boolean;
  onToggleFilter?: () => void;
  filterActive?: boolean;
}

export function Toolbar({
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  viewMode,
  onViewModeChange,
  activeProject,
  onToggleFilter,
  filterActive = false,
}: ToolbarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (!isInput && e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const cdnEndpoint = activeProject ? `${getCdnBaseUrl()}/${activeProject.publicKey}` : null;

  const handleCopyEndpoint = async () => {
    if (!cdnEndpoint) return;
    await navigator.clipboard.writeText(cdnEndpoint);
    setCopiedEndpoint(true);
    setTimeout(() => setCopiedEndpoint(false), 1800);
  };

  return (
    <div className="mt-6 px-6 flex items-center gap-[6px] flex-wrap sm:flex-nowrap">
      {/* Search Input (38px height) */}
      <div
        className="h-[38px] flex-1 min-w-[200px] px-3 flex items-center gap-2 bg-white"
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-sm)',
        }}
      >
        <Search size={15} strokeWidth={1.5} className="text-[#8f8f8f] shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="w-full text-[13px] text-[#171717] placeholder-[#8f8f8f] bg-transparent border-0 outline-none"
        />
        <kbd className="text-[11px] font-mono text-[#8f8f8f] border border-[#ebebeb] rounded px-1.5 py-0.5 leading-none">
          /
        </kbd>
      </div>

      {/* Filter Button (38x38) */}
      <button
        type="button"
        onClick={onToggleFilter}
        title="Filter items"
        aria-label="Filter items"
        className={`w-[38px] h-[38px] shrink-0 flex items-center justify-center transition-colors cursor-pointer ${
          filterActive ? 'bg-[#f2f2f2] text-[#171717]' : 'bg-white text-[#666666] hover:bg-[#fafafa]'
        }`}
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-sm)',
        }}
      >
        <SlidersHorizontal size={15} strokeWidth={1.5} />
      </button>

      {/* Segmented Grid/List Toggle (38px) */}
      <div
        className="h-[38px] p-0.5 flex items-center bg-white shrink-0"
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-sm)',
        }}
      >
        <button
          type="button"
          onClick={() => onViewModeChange('grid')}
          aria-label="Grid view"
          className={`w-8 h-[32px] flex items-center justify-center rounded-[4px] transition-colors cursor-pointer ${
            viewMode === 'grid'
              ? 'bg-[#f2f2f2] text-[#171717]'
              : 'text-[#8f8f8f] hover:text-[#171717]'
          }`}
        >
          <LayoutGrid size={15} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={() => onViewModeChange('list')}
          aria-label="List view"
          className={`w-8 h-[32px] flex items-center justify-center rounded-[4px] transition-colors cursor-pointer ${
            viewMode === 'list'
              ? 'bg-[#f2f2f2] text-[#171717]'
              : 'text-[#8f8f8f] hover:text-[#171717]'
          }`}
        >
          <List size={15} strokeWidth={1.5} />
        </button>
      </div>

      {/* Copy CDN Endpoint Pill */}
      <button
        type="button"
        disabled={!cdnEndpoint}
        onClick={() => void handleCopyEndpoint()}
        title={cdnEndpoint ?? 'Select a project to copy its CDN endpoint'}
        className="h-[38px] px-3 flex items-center gap-2 text-[13px] text-[#171717] bg-white hover:bg-[#fafafa] transition-colors shrink-0 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-sm)',
        }}
      >
        <Globe size={14} strokeWidth={1.5} className="text-[#666666] shrink-0" />
        <span className="font-mono text-[12px] hidden md:inline max-w-[220px] truncate">
          {cdnEndpoint ?? 'Copy CDN Endpoint'}
        </span>
        <span className="text-[12px] md:hidden">Copy CDN</span>
        {copiedEndpoint ? (
          <Check size={14} strokeWidth={1.5} className="text-[#0070f3] shrink-0" />
        ) : (
          <Copy size={13} strokeWidth={1.5} className="text-[#8f8f8f] shrink-0" />
        )}
      </button>
    </div>
  );
}
