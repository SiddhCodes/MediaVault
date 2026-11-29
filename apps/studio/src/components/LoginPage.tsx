import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound } from 'lucide-react';
import { API_BASE_URL, devLogin, type User } from '../lib/api.ts';

interface LoginPageProps {
  onSuccess: (user: User) => void;
}

export function LoginPage({ onSuccess }: LoginPageProps) {
  const showDevLogin =
    import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEV_LOGIN === 'true';
  const [email, setEmail] = useState('dev@mediavault.local');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDevLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await devLogin(email);
      onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dev login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center px-4"
      style={{ backgroundColor: 'var(--bg-200)' }}
    >
      <div
        className="w-full max-w-[400px] p-8"
        style={{
          backgroundColor: 'var(--bg-100)',
          border: '1px solid var(--gray-200)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div className="flex items-center gap-2.5 mb-6">
          <div
            className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-semibold"
            style={{
              background: 'linear-gradient(135deg, #171717 0%, #0070f3 100%)',
            }}
          >
            M
          </div>
          <div>
            <h1 className="text-[16px] font-semibold leading-tight text-[#171717]">
              MediaVault Studio
            </h1>
            <p className="text-[12px] text-[#666666]">
              Image transformation &amp; CDN control plane
            </p>
          </div>
        </div>

        <a
          href={`${API_BASE_URL}/v1/auth/google`}
          className="w-full h-10 px-4 flex items-center justify-center gap-2 text-[14px] font-medium text-[#171717] transition-colors hover:bg-[#fafafa]"
          style={{
            border: '1px solid var(--gray-200)',
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-100)',
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          Continue with Google
        </a>

        {showDevLogin ? (
          <>
            <div className="relative my-5 flex items-center">
              <div className="flex-1 h-px bg-[#ebebeb]" />
              <span className="px-3 text-[12px] text-[#8f8f8f]">or</span>
              <div className="flex-1 h-px bg-[#ebebeb]" />
            </div>

            <form onSubmit={handleDevLogin} className="space-y-3">
              <div>
                <label
                  htmlFor="dev-email"
                  className="block text-[12px] font-medium text-[#666666] mb-1.5"
                >
                  Dev Login Email (NODE_ENV=development)
                </label>
                <input
                  id="dev-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="dev@mediavault.local"
                  className="w-full h-9 px-3 text-[14px] text-[#171717] bg-white"
                  style={{
                    border: '1px solid var(--gray-200)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                />
              </div>

              {error ? (
                <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-[6px] px-3 py-2">
                  {error}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-9 px-4 flex items-center justify-center gap-2 text-[14px] font-medium text-white bg-[#171717] hover:bg-[#383838] transition-colors disabled:opacity-50 cursor-pointer"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <KeyRound size={15} strokeWidth={1.5} />
                <span>{loading ? 'Signing in...' : 'Dev Login'}</span>
                <ArrowRight size={14} strokeWidth={1.5} />
              </button>
            </form>
          </>
        ) : null}
      </div>
    </div>
  );
}
