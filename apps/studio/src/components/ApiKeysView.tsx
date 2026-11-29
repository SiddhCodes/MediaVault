import { useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { rotateSecretKey, updateProjectSettings, type Project } from '../lib/api.ts';
import { DeleteProjectModal } from './DeleteProjectModal.tsx';
import { EmptyProjectState } from './EmptyProjectState.tsx';

interface ApiKeysViewProps {
  project: Project | null;
  onProjectUpdated: (project: Project) => void;
  onProjectDeleted: (project: Project) => void;
  onOpenNewProject?: () => void;
}

export function ApiKeysView({
  project,
  onProjectUpdated,
  onProjectDeleted,
  onOpenNewProject,
}: ApiKeysViewProps) {
  const [copiedPublic, setCopiedPublic] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [savingSigned, setSavingSigned] = useState(false);
  const [newSecretKey, setNewSecretKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!project) {
    return (
      <EmptyProjectState
        title="No project selected"
        description="Select or create a project to manage API keys."
        icon={KeyRound}
        onOpenNewProject={onOpenNewProject}
      />
    );
  }

  const handleToggleSignedUrls = async () => {
    setSavingSigned(true);
    setError(null);
    try {
      const updated = await updateProjectSettings(project.id, {
        requireSignedUrls: !project.requireSignedUrls,
      });
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update security setting');
    } finally {
      setSavingSigned(false);
    }
  };

  const handleRotate = async () => {
    setRotating(true);
    setError(null);
    try {
      const res = await rotateSecretKey(project.id);
      onProjectUpdated(res.project);
      setNewSecretKey(res.secretKey);
      setConfirmRotateOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rotate secret key');
    } finally {
      setRotating(false);
    }
  };

  return (
    <div className="w-full max-w-[760px] mx-auto px-6 py-6 space-y-6">
      <div
        className="bg-white p-5 space-y-5"
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div className="flex items-center gap-2.5">
          <KeyRound size={16} strokeWidth={1.5} className="text-[#171717]" />
          <h2 className="text-[14px] font-semibold text-[#171717]">Project API Keys</h2>
        </div>

        {/* Public Key */}
        <div>
          <div className="text-[12px] font-medium text-[#666666] mb-1.5">
            Public Key (safe for client-side &amp; CDN URLs)
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1 font-mono text-[13px] px-3 py-2 bg-[#fafafa] border border-[#ebebeb] rounded-[6px] truncate">
              {project.publicKey}
            </div>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(project.publicKey);
                setCopiedPublic(true);
                setTimeout(() => setCopiedPublic(false), 1800);
              }}
              className="h-9 px-3 flex items-center gap-1.5 text-[13px] font-medium border border-[#ebebeb] rounded-[6px] hover:bg-[#fafafa] cursor-pointer"
            >
              {copiedPublic ? <Check size={14} className="text-[#0070f3]" /> : <Copy size={14} />}
              <span>{copiedPublic ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* Secret Key */}
        <div>
          <div className="text-[12px] font-medium text-[#666666] mb-1.5">
            Secret Key (server-side uploads, purge &amp; HMAC URL signing)
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1 font-mono text-[13px] px-3 py-2 bg-[#fafafa] border border-[#ebebeb] rounded-[6px] truncate">
              {newSecretKey ?? project.secretKeyMasked}
            </div>
            {newSecretKey ? (
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(newSecretKey);
                  setCopiedSecret(true);
                  setTimeout(() => setCopiedSecret(false), 1800);
                }}
                className="h-9 px-3 flex items-center gap-1.5 text-[13px] font-medium border border-[#ebebeb] rounded-[6px] hover:bg-[#fafafa] cursor-pointer"
              >
                {copiedSecret ? <Check size={14} className="text-[#0070f3]" /> : <Copy size={14} />}
                <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setConfirmRotateOpen(true)}
              className="h-9 px-3 flex items-center gap-1.5 text-[13px] font-medium text-[#171717] border border-[#ebebeb] rounded-[6px] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw size={14} strokeWidth={1.5} />
              <span>Rotate Key</span>
            </button>
          </div>
          {newSecretKey ? (
            <p className="text-[12px] text-[#0070f3] mt-1.5">
              New secret key generated. Copy it now—only its masked suffix will remain visible.
            </p>
          ) : null}
        </div>
      </div>

      {/* Signed URL Enforcement Card */}
      <div
        className="bg-white p-5 flex items-center justify-between gap-4"
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div>
          <h3 className="text-[14px] font-semibold text-[#171717]">
            Require HMAC-SHA256 Signed URLs
          </h3>
          <p className="text-[12px] text-[#666666] mt-0.5">
            Reject unsigned CDN requests with 403. Use <span className="font-mono">mv.url(&#123; signed: true &#125;)</span>{' '}
            to generate expiring <span className="font-mono">?exp=&amp;sig=</span> URLs.
          </p>
        </div>
        <button
          type="button"
          disabled={savingSigned}
          onClick={() => void handleToggleSignedUrls()}
          className={`h-9 px-4 text-[13px] font-medium rounded-[6px] shrink-0 transition-colors cursor-pointer ${
            project.requireSignedUrls
              ? 'bg-[#171717] text-white hover:bg-[#383838]'
              : 'bg-white text-[#171717] border border-[#ebebeb] hover:bg-[#fafafa]'
          }`}
        >
          {savingSigned
            ? 'Saving...'
            : project.requireSignedUrls
              ? 'Enabled'
              : 'Enable'}
        </button>
      </div>

      {error ? (
        <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-[6px] px-3 py-2">
          {error}
        </div>
      ) : null}

      {/* Danger Zone: Delete Project */}
      <div
        className="bg-white overflow-hidden"
        style={{
          border: '1px solid #fecaca',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-[14px] font-semibold text-[#171717]">Delete Project</h3>
            <p className="text-[12px] text-[#666666] mt-0.5">
              Permanently delete <span className="font-medium text-[#171717]">{project.name}</span>,
              all origin &amp; derived storage objects, and all asset metadata.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDeleteModalOpen(true)}
            className="h-9 px-3.5 flex items-center gap-1.5 text-[13px] font-medium text-white bg-red-600 hover:bg-red-700 rounded-[6px] shrink-0 transition-colors cursor-pointer"
          >
            <Trash2 size={14} strokeWidth={1.5} />
            <span>Delete Project</span>
          </button>
        </div>
      </div>

      <DeleteProjectModal
        project={deleteModalOpen ? project : null}
        onClose={() => setDeleteModalOpen(false)}
        onDeleted={onProjectDeleted}
      />

      {/* Rotate Confirmation Modal */}
      {confirmRotateOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30">
          <div
            className="w-full max-w-[420px] bg-white p-6 space-y-4"
            style={{
              border: '1px solid var(--gray-200)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <div className="flex items-center gap-2 text-[#171717]">
              <ShieldAlert size={18} strokeWidth={1.5} />
              <h3 className="text-[15px] font-semibold">Rotate Secret Key?</h3>
            </div>
            <p className="text-[13px] text-[#666666]">
              Rotating <span className="font-medium text-[#171717]">{project.name}</span>&apos;s
              secret key will immediately invalidate the existing <span className="font-mono">mv_sk_live_</span>{' '}
              token and any previously signed URLs.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRotateOpen(false)}
                className="h-9 px-3 text-[13px] font-medium text-[#666666] border border-[#ebebeb] rounded-[6px] hover:bg-[#fafafa] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rotating}
                onClick={() => void handleRotate()}
                className="h-9 px-4 text-[13px] font-medium text-white bg-[#171717] hover:bg-[#383838] rounded-[6px] disabled:opacity-50 cursor-pointer"
              >
                {rotating ? 'Rotating...' : 'Confirm Rotation'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
