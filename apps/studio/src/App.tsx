import { useCallback, useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { ApiKeysView } from './components/ApiKeysView.tsx';
import { AssetsView } from './components/AssetsView.tsx';
import { LoginPage } from './components/LoginPage.tsx';
import { NewProjectModal } from './components/NewProjectModal.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { PlaygroundView } from './components/PlaygroundView.tsx';
import { PresetsView } from './components/PresetsView.tsx';
import { Sidebar, type NavSection } from './components/Sidebar.tsx';
import { Toolbar } from './components/Toolbar.tsx';
import { Topbar } from './components/Topbar.tsx';
import {
  getMe,
  getProjectUsage,
  listAssets,
  listProjects,
  logout,
  type Asset,
  type Project,
  type ProjectUsage,
  type User,
} from './lib/api.ts';

const SELECTED_PROJECT_KEY = 'mv_studio_selected_project';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(() =>
    localStorage.getItem(SELECTED_PROJECT_KEY),
  );
  const [usage, setUsage] = useState<ProjectUsage | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(false);

  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [filterSignedOnly, setFilterSignedOnly] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;

  const loadProjects = useCallback(async () => {
    const list = await listProjects();
    setProjects(list);
    setActiveProjectId((prev) => {
      if (prev && list.some((p) => p.id === prev)) {
        return prev;
      }
      return list[0]?.id ?? null;
    });
  }, []);

  const loadProjectDetails = useCallback(async (projectId: string) => {
    setAssetsLoading(true);
    try {
      const [nextUsage, nextAssets] = await Promise.all([
        getProjectUsage(projectId),
        listAssets(projectId, { limit: 100 }),
      ]);
      setUsage(nextUsage);
      setAssets(nextAssets);
    } finally {
      setAssetsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getMe()
      .then((me) => {
        if (!cancelled) {
          setUser(me);
          setAuthChecked(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUser(null);
          setAuthChecked(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (user) {
      void loadProjects();
    }
  }, [user, loadProjects]);

  useEffect(() => {
    if (activeProject) {
      localStorage.setItem(SELECTED_PROJECT_KEY, activeProject.id);
      void loadProjectDetails(activeProject.id);
    } else {
      setUsage(null);
      setAssets([]);
    }
  }, [activeProject?.id, loadProjectDetails]);

  const handleSelectProject = (proj: Project) => {
    setActiveProjectId(proj.id);
  };

  const handleProjectCreated = (proj: Project) => {
    setProjects((prev) => [proj, ...prev]);
    setActiveProjectId(proj.id);
  };

  const handleProjectUpdated = (updated: Project) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    if (activeProject?.id === updated.id) {
      void loadProjectDetails(updated.id);
    }
  };

  const handleProjectDeleted = (deletedProject: Project) => {
    setProjects((prev) => {
      const remaining = prev.filter((p) => p.id !== deletedProject.id);
      if (activeProjectId === deletedProject.id || activeProject?.id === deletedProject.id) {
        const nextId = remaining[0]?.id ?? null;
        setActiveProjectId(nextId);
        if (nextId) {
          localStorage.setItem(SELECTED_PROJECT_KEY, nextId);
        } else {
          localStorage.removeItem(SELECTED_PROJECT_KEY);
        }
      }
      return remaining;
    });
    setGlobalNotice(
      `Deleted project "${deletedProject.name}" and all associated storage objects and assets.`,
    );
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setProjects([]);
    setAssets([]);
    setUsage(null);
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center text-[13px] text-[#666666]">
        Loading MediaVault Studio...
      </div>
    );
  }

  if (!user) {
    return <LoginPage onSuccess={(loggedInUser) => setUser(loggedInUser)} />;
  }

  const showToolbar = activeNav === 'overview' || activeNav === 'assets';

  return (
    <div className="mv-shell">
      <Sidebar
        activeNav={activeNav}
        onSelectNav={(nav) => {
          setActiveNav(nav);
          setSearchQuery('');
        }}
        projects={projects}
        activeProject={activeProject}
        onSelectProject={handleSelectProject}
        onOpenNewProject={() => setNewProjectOpen(true)}
        user={user}
        onLogout={() => void handleLogout()}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <main className="mv-main">
        <Topbar
          activeNav={activeNav}
          activeProject={activeProject}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onClickUploadAsset={() => setActiveNav('assets')}
          onClickNewProject={() => setNewProjectOpen(true)}
        />

        {globalNotice ? (
          <div className="mx-6 mt-4 flex items-center justify-between text-[13px] text-[#171717] bg-[#fafafa] border border-[#ebebeb] rounded-[6px] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Check size={14} className="text-[#0070f3] shrink-0" />
              <span>{globalNotice}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setGlobalNotice(null)}
              className="text-[#8f8f8f] hover:text-[#171717] cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        ) : null}

        {showToolbar ? (
          <Toolbar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={
              activeNav === 'overview' ? 'Search Projects...' : 'Search Assets or tags...'
            }
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            activeProject={activeProject}
            filterOnlySigned={filterSignedOnly}
            filterActive={activeNav === 'overview' && filterSignedOnly}
            onToggleFilter={() => {
              if (activeNav === 'overview') {
                setFilterSignedOnly((v) => !v);
              }
            }}
          />
        ) : null}

        {activeNav === 'overview' ? (
          <OverviewView
            projects={projects}
            activeProject={activeProject}
            usage={usage}
            recentAssets={assets}
            searchQuery={searchQuery}
            viewMode={viewMode}
            filterSignedOnly={filterSignedOnly}
            onSelectProject={handleSelectProject}
            onNavigate={setActiveNav}
            onOpenNewProject={() => setNewProjectOpen(true)}
            onProjectDeleted={handleProjectDeleted}
          />
        ) : null}

        {activeNav === 'assets' ? (
          <AssetsView
            project={activeProject}
            assets={assets}
            loading={assetsLoading}
            searchQuery={searchQuery}
            viewMode={viewMode}
            onRefreshAssets={async () => {
              if (activeProject) {
                await loadProjectDetails(activeProject.id);
              }
            }}
            onAssetDeleted={(assetId) => {
              setAssets((prev) => prev.filter((a) => a.id !== assetId));
              setUsage((prev) =>
                prev ? { ...prev, assetCount: Math.max(0, prev.assetCount - 1) } : prev,
              );
            }}
            onOpenNewProject={() => setNewProjectOpen(true)}
          />
        ) : null}

        {activeNav === 'playground' ? (
          <PlaygroundView
            project={activeProject}
            assets={assets}
            onOpenNewProject={() => setNewProjectOpen(true)}
          />
        ) : null}

        {activeNav === 'api-keys' ? (
          <ApiKeysView
            project={activeProject}
            onProjectUpdated={handleProjectUpdated}
            onProjectDeleted={handleProjectDeleted}
            onOpenNewProject={() => setNewProjectOpen(true)}
          />
        ) : null}

        {activeNav === 'presets' ? (
          <PresetsView
            project={activeProject}
            onProjectUpdated={handleProjectUpdated}
            onOpenNewProject={() => setNewProjectOpen(true)}
          />
        ) : null}
      </main>

      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreated={handleProjectCreated}
      />
    </div>
  );
}
export default App;
