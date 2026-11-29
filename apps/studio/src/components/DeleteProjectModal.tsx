import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { deleteProject, type Project } from '../lib/api.ts';

interface DeleteProjectModalProps {
  project: Project | null;
  onClose: () => void;
  onDeleted: (project: Project) => void;
}

export function DeleteProjectModal({ project, onClose, onDeleted }: DeleteProjectModalProps) {
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setConfirmText('');
    setError(null);
    setDeleting(false);
  }, [project?.id]);

  if (!project) return null;

  const isMatched = confirmText === project.name;

  const handleConfirm = async (e: FormEvent) => {
    e.preventDefault();
    if (!isMatched || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteProject(project.id);
      onDeleted(project);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete project');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30">
      <div
        className="w-full max-w-[440px] bg-white p-6 space-y-4"
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[#171717]">
            <AlertTriangle size={18} strokeWidth={1.5} className="text-red-600 shrink-0" />
            <h3 className="text-[15px] font-semibold">Delete Project</h3>
          </div>
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="text-[#8f8f8f] hover:text-[#171717] cursor-pointer"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <p className="text-[13px] text-[#666666] leading-[1.5]">
          This will permanently delete{' '}
          <span className="font-medium text-[#171717]">{project.name}</span>, all origin and
          derived objects in storage, all asset records, API keys, and presets. This action cannot
          be undone.
        </p>

        <form onSubmit={handleConfirm} className="space-y-4">
          <div>
            <label className="block text-[12px] text-[#666666] mb-1.5">
              Type <span className="font-mono font-medium text-[#171717]">{project.name}</span> to
              confirm:
            </label>
            <input
              type="text"
              autoFocus
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={project.name}
              className="w-full h-9 px-3 text-[13px] text-[#171717] border border-[#ebebeb] rounded-[6px]"
            />
          </div>

          {error ? (
            <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-[6px] px-3 py-2">
              {error}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={deleting}
              onClick={onClose}
              className="h-9 px-3 text-[13px] font-medium text-[#666666] border border-[#ebebeb] rounded-[6px] hover:bg-[#fafafa] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isMatched || deleting}
              className="h-9 px-4 text-[13px] font-medium text-white bg-red-600 hover:bg-red-700 rounded-[6px] disabled:opacity-40 cursor-pointer"
            >
              {deleting ? 'Deleting...' : 'Delete Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
