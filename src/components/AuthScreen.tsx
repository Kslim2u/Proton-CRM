import React, { useState } from 'react';
import {
  Mail,
  Lock,
  User as UserIcon,
  Building2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

import { formatGoogleAuthError } from '../lib/firebase';

type AuthMode = 'login' | 'register' | 'forgot';

function formatAuthError(err: unknown): { message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/operation-not-allowed')) {
    return {
      message: 'Email/Password sign-in is disabled in Firebase. Use Google sign-in below.',
    };
  }
  if (raw.includes('auth/email-already-in-use')) {
    return { message: 'Account already exists. Please sign in.' };
  }
  if (
    raw.includes('auth/invalid-credential') ||
    raw.includes('auth/wrong-password') ||
    raw.includes('auth/user-not-found')
  ) {
    return { message: 'Invalid email or password.' };
  }
  if (raw.includes('auth/weak-password')) {
    return { message: 'Password must be at least 6 characters.' };
  }
  if (raw.includes('auth/')) {
    return { message: formatGoogleAuthError(err) };
  }
  return { message: raw };
}

export const AuthScreen: React.FC = () => {
  const {
    user,
    registerWithEmail,
    loginWithEmail,
    loginWithGoogle,
    sendResetEmail,
    resendVerification,
    refreshVerification,
    logout,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [branch, setBranch] = useState('Proton Edar HQ');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);

  if (user && !user.emailVerified) {
    return (
      <div className="min-h-screen bg-[#E3E8F0] flex items-center justify-center p-4">
        <div className="w-full max-w-md surface-card rounded-2xl p-8">
          <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-700 mb-5">
            <Mail className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-semibold text-[#0A1428]">Verify Email</h1>
          <p className="mt-2 text-sm text-slate-500">
            Verification link sent to{' '}
            <span className="font-medium text-slate-900">{user.email}</span>.
          </p>

          {errorMsg && (
            <div className="mt-4 p-3 rounded-lg bg-red-50/80 text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="mt-4 p-3 rounded-lg bg-emerald-50/80 text-xs text-emerald-700 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          <div className="mt-6 space-y-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                setLoading(true);
                setErrorMsg(null);
                setInfoMsg(null);
                try {
                  const verified = await refreshVerification();
                  if (!verified) {
                    setInfoMsg('Not verified yet. Check inbox or spam.');
                  }
                } catch (err) {
                  setErrorMsg(formatAuthError(err).message);
                } finally {
                  setLoading(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Continue
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                setLoading(true);
                setErrorMsg(null);
                setInfoMsg(null);
                try {
                  await resendVerification();
                  setInfoMsg('Verification email resent.');
                } catch (err) {
                  setErrorMsg(formatAuthError(err).message);
                } finally {
                  setLoading(false);
                }
              }}
              className="w-full px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap"
            >
              Resend Email
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={logout}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);

    try {
      if (mode === 'login') {
        await loginWithEmail(email, password);
      } else if (mode === 'register') {
        if (!displayName.trim()) {
          throw new Error('Name is required.');
        }
        await registerWithEmail({ displayName, email, password, branch });
        setInfoMsg('Account created. Check inbox to verify.');
      } else {
        await sendResetEmail(email);
        setInfoMsg('Reset link sent to your email.');
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err).message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setErrorMsg(formatAuthError(err).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#E3E8F0] grid lg:grid-cols-12 items-stretch">
      {/* Left Showroom Hero */}
      <div className="hidden lg:flex lg:col-span-6 relative bg-[#0A1428] text-white flex-col justify-between overflow-hidden">
        {!imgError ? (
          <img
            src="/src/assets/images/auth_showroom_hero_1796317232027.jpg"
            alt="Proton Showroom"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-50"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#0A1428] via-[#132444] to-[#1e293b]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A1428] via-[#0A1428]/40 to-[#0A1428]/65" />

        <div className="relative z-10 p-12">
          <div className="inline-flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#D91434] to-[#A60B24] shadow-[0_2px_8px_rgba(200,16,46,0.45)] flex items-center justify-center font-display font-bold text-white text-base">
              P
            </div>
            <span className="font-display font-semibold text-base tracking-[0.1em] uppercase text-white">
              Proton Sales
            </span>
          </div>
        </div>

        <div className="relative z-10 p-12 max-w-lg">
          <h1 className="text-3xl font-semibold tracking-tight text-white leading-snug [text-wrap:balance]">
            Showroom sales, leads, and VIP deliveries in one quiet workspace.
          </h1>
          <div className="mt-6 flex items-center gap-6 text-xs text-slate-300 font-mono tabular-nums">
            <span>Sales Matrix</span>
            <span className="text-white/25">·</span>
            <span>Leads CRM</span>
            <span className="text-white/25">·</span>
            <span>VIP Renewals</span>
          </div>
        </div>
      </div>

      {/* Right Form */}
      <div className="lg:col-span-6 flex flex-col items-center justify-center p-5 sm:p-12 bg-[#E3E8F0]">
        <div className="w-full max-w-md surface-card rounded-2xl overflow-hidden">
          <div className="lg:hidden bg-gradient-to-r from-[#0A1428] to-[#16284C] px-6 py-5 flex items-center gap-3 text-white">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#D91434] to-[#A60B24] flex items-center justify-center font-display font-bold text-white">
              P
            </div>
            <span className="font-display font-semibold text-sm tracking-[0.1em] uppercase">
              PROTON CRM
            </span>
          </div>

          <div className="p-6 sm:p-8">
            <h2 className="text-2xl font-semibold text-[#0A1428] mb-5">
              {mode === 'login' && 'Sign In'}
              {mode === 'register' && 'Create Account'}
              {mode === 'forgot' && 'Reset Password'}
            </h2>

            {/* Mode Switcher */}
            <div className="flex items-center gap-1 p-1 bg-[#EAEFF6] rounded-xl mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white text-[#0A1428] shadow-xs'
                    : 'text-slate-600 hover:text-[#0A1428]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white text-[#0A1428] shadow-xs'
                    : 'text-slate-600 hover:text-[#0A1428]'
                }`}
              >
                Register
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('forgot');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                  mode === 'forgot'
                    ? 'bg-white text-[#0A1428] shadow-xs'
                    : 'text-slate-600 hover:text-[#0A1428]'
                }`}
              >
                Reset
              </button>
            </div>

          {errorMsg && (
            <div className="mb-4 p-3 rounded-xl bg-red-50/80 text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-50/80 text-xs text-emerald-700 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Ahmad Faizal"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:border-[#0A1428]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    Branch
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      maxLength={100}
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="Proton Edar HQ"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:border-[#0A1428]"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@proton-edar.com"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:border-[#0A1428]"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:border-[#0A1428]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {loading
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                    ? 'Create Account'
                    : 'Send Reset Link'}
            </button>
          </form>

          <div className="my-6 flex items-center gap-3">
            <div className="flex-1 h-px bg-slate-200/80" />
            <span className="text-[11px] uppercase tracking-wider text-slate-400">or</span>
            <div className="flex-1 h-px bg-slate-200/80" />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="gsi-material-button"
          >
            <div className="gsi-material-button-state" />
            <div className="gsi-material-button-content-wrapper">
              <div className="gsi-material-button-icon">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  style={{ display: 'block' }}
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </div>
                <span className="gsi-material-button-contents">Continue with Google</span>
              </div>
            </button>
          </div>
        </div>
        <footer className="mt-5 text-center text-xs text-slate-500">
          Developed by Jingsly Lim
        </footer>
      </div>
    </div>
  );
};
