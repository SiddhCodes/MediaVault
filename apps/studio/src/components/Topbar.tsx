import { Menu, Plus, Upload } from 'lucide-react';
import type { Project } from '../lib/api.ts';
import type { NavSection } from './Sidebar.tsx';

interface TopbarProps {
  activeNav: NavSection;
  activeProject: Project | null;
  onOpenMobileMenu: () => void;
  onClickUploadAsset: () => void;
  onClickNewProject: () => void;
}

const TITLES: Record<NavSection, string> = {
  overview: 'Overview',
  assets: 'Assets',
  playground: 'Playground',
  'api-keys': 'API Keys',
  presets: 'Presets',
};

export function Topbar({
  activeNav,
  activeProject,
  onOpenMobileMenu,
  onClickUploadAsset,
  onClickNewProject,
}: TopbarProps) {
  return (
    <header
      className="sticky top-0 z-20 h-[55px] px-6 flex items-center justify-between bg-white"
      style={{ borderBottom: '1px solid var(--gray-200)' }}
    >
      {/* Left Breadcrumb / Mobile Hamburger */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-1.5 -ml-1.5 text-[#666666] hover:text-[#171717] hover:bg-[#f2f2f2] rounded-[6px] cursor-pointer"
        >
          <Menu size={18} strokeWidth={1.5} />
        </button>
        <span className="text-[13px] text-[#666666] hidden sm:inline">MediaVault</span>
        <span className="text-[13px] text-[#c9c9c9] hidden sm:inline">/</span>
        <span className="text-[13px] font-medium text-[#171717] truncate max-w-[180px]">
          {activeProject?.name ?? 'Workspace'}
        </span>
      </div>

      {/* Centered Active Page Title */}
      <div className="text-[14px] font-medium text-[#171717] shrink-0">
        {TITLES[activeNav]}
      </div>

      {/* Right Ghost Action Buttons */}
      <div className="flex items-center justify-end gap-2 flex-1">
        <button
          type="button"
          onClick={onClickUploadAsset}
          className="h-8 px-2.5 flex items-center gap-1.5 text-[13px] font-medium text-[#171717] bg-white hover:bg-[#fafafa] transition-colors cursor-pointer"
          style={{
            border: '1px solid var(--gray-200)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <Upload size={14} strokeWidth={1.5} />
          <span className="hidden sm:inline">Upload Asset</span>
        </button>
        <button
          type="button"
          onClick={onClickNewProject}
          className="h-8 px-2.5 flex items-center gap-1.5 text-[13px] font-medium text-[#171717] bg-white hover:bg-[#fafafa] transition-colors cursor-pointer"
          style={{
            border: '1px solid var(--gray-200)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <Plus size={14} strokeWidth={1.5} />
          <span className="hidden sm:inline">New Project</span>
        </button>
      </div>
    </header>
  );
}
