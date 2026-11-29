import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronsUpDown,
  Image as ImageIcon,
  KeyRound,
  LayoutGrid,
  LogOut,
  Plus,
  Search,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import type { Project, User } from '../lib/api.ts';

export type NavSection = 'overview' | 'assets' | 'playground' | 'api-keys' | 'presets';

interface SidebarProps {
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
  projects: Project[];
  activeProject: Project | null;
  onSelectProject: (project: Project) => void;
  onOpenNewProject: () => void;
  user: User;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const GROUP_1: Array<{ id: NavSection; label: string; icon: typeof LayoutGrid }> = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'assets', label: 'Assets', icon: ImageIcon },
  { id: 'playground', label: 'Playground', icon: Sliders },
];

const GROUP_2: Array<{ id: NavSection; label: string; icon: typeof KeyRound }> = [
  { id: 'api-keys', label: 'API Keys', icon: KeyRound },
  { id: 'presets', label: 'Presets', icon: Sparkles },
];

export function Sidebar({
  activeNav,
  onSelectNav,
  projects,
  activeProject,
  onSelectProject,
  onOpenNewProject,
  user,
  onLogout,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [cardDismissed, setCardDismissed] = useState(false);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (!isInput && e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        findInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const query = findQuery.trim().toLowerCase();
  const group1Filtered = GROUP_1.filter((item) => item.label.toLowerCase().includes(query));
  const group2Filtered = GROUP_2.filter((item) => item.label.toLowerCase().includes(query));

  const content = (
    <aside className="mv-sidebar">
      {/* Top Project Switcher */}
      <div className="px-3 pt-3 pb-2 relative" ref={switcherRef}>
        <button
          type="button"
          onClick={() => setSwitcherOpen((prev) => !prev)}
          className="w-full h-9 px-2 flex items-center justify-between gap-2 hover:bg-[#f2f2f2] transition-colors cursor-pointer"
          style={{ borderRadius: 'var(--radius-sm)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-5 h-5 rounded-full shrink-0"
              style={{
                background: 'linear-gradient(135deg, #0070f3 0%, #171717 100%)',
              }}
            />
            <span className="text-[13px] font-medium text-[#171717] truncate">
              {activeProject?.name ?? 'No Project'}
            </span>
            <span className="shrink-0 text-[10px] font-medium px-1.5 py-0.5 bg-[#f2f2f2] text-[#666666] rounded-full">
              Self-Hosted
            </span>
          </div>
          <ChevronsUpDown size={14} strokeWidth={1.5} className="text-[#8f8f8f] shrink-0" />
        </button>

        {switcherOpen ? (
          <div
            className="absolute left-3 right-3 top-[46px] z-30 bg-white py-1 shadow-lg"
            style={{
              border: '1px solid var(--gray-200)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <div className="px-2.5 py-1 text-[11px] font-medium text-[#8f8f8f]">Projects</div>
            <div className="max-h-48 overflow-y-auto">
              {projects.map((proj) => {
                const selected = proj.id === activeProject?.id;
                return (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => {
                      onSelectProject(proj);
                      setSwitcherOpen(false);
                    }}
                    className="w-full px-2.5 py-1.5 flex items-center justify-between text-left text-[13px] hover:bg-[#f2f2f2] transition-colors cursor-pointer"
                  >
                    <span className="truncate text-[#171717]">{proj.name}</span>
                    {selected ? (
                      <Check size={14} strokeWidth={1.5} className="text-[#0070f3] shrink-0" />
                    ) : null}
                  </button>
                );
              })}
              {projects.length === 0 ? (
                <div className="px-2.5 py-2 text-[12px] text-[#8f8f8f]">No projects yet</div>
              ) : null}
            </div>
            <div className="h-px bg-[#ebebeb] my-1" />
            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                onOpenNewProject();
              }}
              className="w-full px-2.5 py-1.5 flex items-center gap-1.5 text-[13px] font-medium text-[#171717] hover:bg-[#f2f2f2] transition-colors cursor-pointer"
            >
              <Plus size={14} strokeWidth={1.5} />
              <span>Create Project</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Sidebar Find Box */}
      <div className="px-3 pb-3">
        <div
          className="h-9 px-2.5 flex items-center gap-2 bg-white"
          style={{
            border: '1px solid var(--gray-200)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <Search size={14} strokeWidth={1.5} className="text-[#8f8f8f] shrink-0" />
          <input
            ref={findInputRef}
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Find..."
            className="w-full text-[13px] text-[#171717] placeholder-[#8f8f8f] bg-transparent border-0 outline-none"
          />
          <kbd className="text-[11px] font-mono text-[#8f8f8f] border border-[#ebebeb] rounded px-1.5 py-0.5 leading-none">
            F
          </kbd>
        </div>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3">
        <div className="space-y-[1px]">
          {group1Filtered.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectNav(item.id);
                  onCloseMobile();
                }}
                className={`w-full h-9 px-2.5 flex items-center gap-2.5 text-[14px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#f2f2f2] text-[#171717] font-medium'
                    : 'text-[#666666] hover:bg-[#f2f2f2] hover:text-[#171717]'
                }`}
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <Icon size={16} strokeWidth={1.5} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {group1Filtered.length > 0 && group2Filtered.length > 0 ? (
          <div className="my-3 h-px bg-[#ebebeb]" />
        ) : null}

        <div className="space-y-[1px]">
          {group2Filtered.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectNav(item.id);
                  onCloseMobile();
                }}
                className={`w-full h-9 px-2.5 flex items-center gap-2.5 text-[14px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#f2f2f2] text-[#171717] font-medium'
                    : 'text-[#666666] hover:bg-[#f2f2f2] hover:text-[#171717]'
                }`}
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <Icon size={16} strokeWidth={1.5} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Bottom Dismissible Signed URLs Card */}
      {!cardDismissed ? (
        <div className="px-3 pb-3">
          <div
            className="p-3 relative bg-white"
            style={{
              border: '1px solid var(--gray-200)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <button
              type="button"
              aria-label="Dismiss Signed URLs notice"
              onClick={() => setCardDismissed(true)}
              className="absolute top-2.5 right-2.5 text-[#8f8f8f] hover:text-[#171717] cursor-pointer"
            >
              <X size={14} strokeWidth={1.5} />
            </button>
            <div className="text-[13px] font-medium text-[#171717] mb-1">Signed URLs</div>
            <p className="text-[12px] text-[#666666] leading-[1.45] mb-3">
              Protect private assets with HMAC-SHA256 expiring signatures.
            </p>
            <button
              type="button"
              onClick={() => {
                onSelectNav('api-keys');
                onCloseMobile();
              }}
              className="w-full h-8 text-[13px] font-medium text-white bg-[#171717] hover:bg-[#383838] transition-colors cursor-pointer"
              style={{ borderRadius: 'var(--radius-sm)' }}
            >
              Configure
            </button>
          </div>
        </div>
      ) : null}

      {/* User Footer */}
      <div
        className="h-12 px-3 flex items-center justify-between gap-2 shrink-0"
        style={{ borderTop: '1px solid var(--gray-200)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="relative shrink-0">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                className="w-6 h-6 rounded-full object-cover border border-[#ebebeb]"
              />
            ) : (
              <div className="w-6 h-6 rounded-full bg-[#f2f2f2] border border-[#ebebeb] flex items-center justify-center text-[11px] font-medium text-[#171717]">
                {(user.name || user.email).slice(0, 1).toUpperCase()}
              </div>
            )}
            <span
              className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-white"
              style={{ backgroundColor: 'var(--blue-500)' }}
            />
          </div>
          <span className="text-[12px] text-[#666666] truncate" title={user.email}>
            {user.email}
          </span>
        </div>
        <button
          type="button"
          onClick={onLogout}
          title="Log out"
          aria-label="Log out"
          className="p-1.5 text-[#8f8f8f] hover:text-[#171717] hover:bg-[#f2f2f2] rounded-[6px] transition-colors cursor-pointer"
        >
          <LogOut size={15} strokeWidth={1.5} />
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <div className="hidden lg:block">{content}</div>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/25"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      ) : null}
    </>
  );
}
