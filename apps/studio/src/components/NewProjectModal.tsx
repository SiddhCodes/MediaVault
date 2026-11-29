import { useState, type FormEvent } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { createProject, type Project } from '../lib/api.ts';

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project) => void;
}

export function NewProjectModal({ open, onClose, onCreated }: NewProjectModalProps) {
  const [name, setName] = useState('');
  const [requireSignedUrls, setRequireSignedUrls] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    project: Project;
    secretKey: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await createProject({
        name: name.trim(),
        requireSignedUrls,
        presets: {
          avatar: { w: 256, h: 256, c: 'attention', q: 85, f: 'auto' },
          hero: { w: 1600, h: 900, c: 'fill', q: 80, f: 'auto' },
        },
      });
      setCreatedResult(res);
      onCreated(res.project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setName('');
    setRequireSignedUrls(false);
    setError(null);
    setCreatedResult(null);
    setCopied(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30">
      <div
        className="w-full max-w-[440px] bg-white p-6"
        style={{
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[16px] font-semibold text-[#171717]">
            {createdResult ? 'Project Created' : 'Create Project'}
          </h2>
          <button
            type="button"
            onClick={handleClose}
            className="text-[#8f8f8f] hover:text-[#171717] cursor-pointer"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        {createdResult ? (
          <div className="space-y-4">
            <p className="text-[13px] text-[#666666]">
              Save your secret key now. For security, it will not be displayed again.
            </p>
            <div>
              <div className="text-[12px] font-medium text-[#666666] mb-1">Public Key</div>
              <div className="font-mono text-[12px] px-3 py-2 bg-[#fafafa] border border-[#ebebeb] rounded-[6px] break-all">
                {createdResult.project.publicKey}
              </div>
            </div>
            <div>
              <div className="text-[12px] font-medium text-[#666666] mb-1">Secret Key</div>
              <div className="flex items-center gap-2">
                <div className="flex-1 font-mono text-[12px] px-3 py-2 bg-[#fafafa] border border-[#ebebeb] rounded-[6px] break-all">
                  {createdResult.secretKey}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(createdResult.secretKey);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="h-9 px-3 flex items-center gap-1.5 text-[13px] font-medium border border-[#ebebeb] rounded-[6px] hover:bg-[#fafafa] cursor-pointer"
                >
                  {copied ? <Check size={14} className="text-[#0070f3]" /> : <Copy size={14} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="w-full h-9 text-[13px] font-medium text-white bg-[#171717] hover:bg-[#383838] rounded-[6px] cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[12px] font-medium text-[#666666] mb-1.5">
                Project Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Storefront Media"
                className="w-full h-9 px-3 text-[14px] text-[#171717] border border-[#ebebeb] rounded-[6px]"
              />
            </div>

            <label className="flex items-center gap-2 text-[13px] text-[#171717] cursor-pointer">
              <input
                type="checkbox"
                checked={requireSignedUrls}
                onChange={(e) => setRequireSignedUrls(e.target.checked)}
                className="rounded border-[#c9c9c9]"
              />
              <span>Require HMAC-SHA256 signed URLs for all CDN requests</span>
            </label>

            {error ? (
              <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-[6px] px-3 py-2">
                {error}
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="h-9 px-3 text-[13px] font-medium text-[#666666] border border-[#ebebeb] rounded-[6px] hover:bg-[#fafafa] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !name.trim()}
                className="h-9 px-4 text-[13px] font-medium text-white bg-[#171717] hover:bg-[#383838] rounded-[6px] disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'Creating...' : 'Create Project'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
