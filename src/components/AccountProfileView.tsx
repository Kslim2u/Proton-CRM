import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  LogOut,
  Mail,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';

function formatTimestamp(raw?: string | null): string {
  if (!raw) return '—';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  return dt.toLocaleString('en-MY', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatProviderLabel(providerId?: string | null): string {
  if (providerId === 'google.com') return 'Google';
  if (providerId === 'password') return 'Email & Password';
  return providerId || 'Firebase Auth';
}

export const AccountProfileView: React.FC = () => {
  const {
    user,
    profile,
    googleConnected,
    googleConnecting,
    googleAccountEmail,
    connectGoogleWorkspace,
    updateAccountProfile,
    logout,
  } = useAuth();

  const firebaseUser = auth.currentUser ?? user;
  const email = firebaseUser?.email || profile?.email || '';
  const emailUsername = email.includes('@') ? email.split('@')[0] : email;
  const hasExplicitDisplayName = Boolean(
    firebaseUser?.displayName?.trim() || profile?.displayName?.trim()
  );
  const resolvedDisplayName =
    firebaseUser?.displayName?.trim() ||
    profile?.displayName?.trim() ||
    emailUsername ||
    'User';
  const avatarInitial = resolvedDisplayName.charAt(0).toUpperCase() || 'U';
  const photoURL = firebaseUser?.photoURL || '';

  const [displayNameInput, setDisplayNameInput] = useState(resolvedDisplayName);
  const [branchInput, setBranchInput] = useState(profile?.branch || '');
  const [phoneInput, setPhoneInput] = useState(profile?.phone || '');
  const [avatarError, setAvatarError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    setDisplayNameInput(
      firebaseUser?.displayName?.trim() ||
        profile?.displayName?.trim() ||
        emailUsername ||
        ''
    );
    setBranchInput(profile?.branch || '');
    setPhoneInput(profile?.phone || '');
    setAvatarError(false);
  }, [
    firebaseUser?.uid,
    firebaseUser?.displayName,
    profile?.displayName,
    profile?.branch,
    profile?.phone,
    emailUsername,
  ]);

  const providers =
    firebaseUser?.providerData && firebaseUser.providerData.length > 0
      ? Array.from(
          new Set(firebaseUser.providerData.map((p) => formatProviderLabel(p.providerId)))
        ).join(' · ')
      : 'Firebase Auth';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await updateAccountProfile({
        displayName: displayNameInput,
        branch: branchInput,
        phone: phoneInput,
      });
      setFeedback({ type: 'ok', text: 'Account profile updated.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update profile.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConnectGoogle = async (forceAccountSelect = false) => {
    setFeedback(null);
    try {
      const connectedEmail = await connectGoogleWorkspace(
        forceAccountSelect ? { forceAccountSelect: true } : undefined
      );
      setFeedback({
        type: 'ok',
        text: connectedEmail
          ? `Connected to ${connectedEmail} (Google Drive & Calendar).`
          : 'Google Drive & Calendar connected.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to connect Google Workspace.',
      });
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#0A1428]">Account Profile</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{profile?.role || 'Sales Advisor'}</span>
            <span aria-hidden="true">·</span>
            <span>{profile?.branch || 'Proton Edar HQ'}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={logout}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#C8102E] bg-white border border-slate-200/90 hover:bg-red-50 rounded-xl transition-colors whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl text-xs flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50/90 text-emerald-700 border border-emerald-200/70'
              : 'bg-red-50/90 text-red-700 border border-red-200/70'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Firebase Authentication Summary */}
      <section className="surface-card rounded-2xl overflow-hidden divide-y divide-slate-200/70">
        <div className="p-6 flex flex-col sm:flex-row sm:items-center gap-4">
          {photoURL && !avatarError ? (
            <img
              src={photoURL}
              alt={resolvedDisplayName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarError(true)}
              className="w-14 h-14 rounded-2xl object-cover shrink-0 bg-[#EEF2F7] border border-slate-200/80"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-[#0A1428] text-white font-display font-bold text-lg flex items-center justify-center shrink-0">
              {avatarInitial}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-[#0A1428] truncate">
              {resolvedDisplayName}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <span className="inline-flex items-center gap-1.5 truncate">
                <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{email || 'No email on record'}</span>
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span
                className={`text-xs font-medium ${
                  firebaseUser?.emailVerified ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {firebaseUser?.emailVerified ? 'Verified' : 'Unverified'}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/70">
          <div className="p-5 space-y-3">
            <div>
              <div className="text-xs font-medium text-slate-500">Email Address</div>
              <div className="mt-1 text-sm font-medium text-[#0A1428] break-all">
                {email || '—'}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500">Display Name</div>
              <div className="mt-1 text-sm font-medium text-[#0A1428]">
                {resolvedDisplayName}
                {!hasExplicitDisplayName && emailUsername && (
                  <span className="ml-2 text-xs font-normal text-slate-400">
                    (Email username fallback)
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500">Sign-In Method</div>
              <div className="mt-1 text-sm text-slate-700">{providers}</div>
            </div>
          </div>

          <div className="p-5 space-y-3">
            <div>
              <div className="text-xs font-medium text-slate-500">Role & Access</div>
              <div className="mt-1 text-sm font-medium text-[#0A1428]">
                {profile?.role || 'Sales Advisor'} ·{' '}
                <span
                  className={
                    profile?.isActive === false ? 'text-[#C8102E]' : 'text-emerald-700'
                  }
                >
                  {profile?.isActive === false ? 'Inactive' : 'Active'}
                </span>
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500">User ID</div>
              <div className="mt-1 text-xs font-mono tabular-nums text-slate-600 break-all">
                {firebaseUser?.uid || '—'}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500">Last Sign-In</div>
              <div className="mt-1 text-xs font-mono tabular-nums text-slate-600">
                {formatTimestamp(firebaseUser?.metadata?.lastSignInTime)}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Profile Settings Form */}
      <section className="surface-card rounded-2xl p-6">
        <div className="flex items-center gap-2 mb-4">
          <UserIcon className="w-4 h-4 text-[#0A1428]" />
          <h3 className="text-base font-semibold text-[#0A1428]">Profile Details</h3>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="account-display-name"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Display Name *
              </label>
              <input
                id="account-display-name"
                type="text"
                required
                maxLength={100}
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder={emailUsername || 'Advisor Name'}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:border-[#0A1428]"
              />
            </div>

            <div>
              <label
                htmlFor="account-email-readonly"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Email Address
              </label>
              <input
                id="account-email-readonly"
                type="email"
                readOnly
                disabled
                value={email}
                className="w-full px-3 py-2 text-sm bg-[#F4F6FA] text-slate-500 border border-slate-200 rounded-xl cursor-not-allowed"
              />
            </div>

            <div>
              <label
                htmlFor="account-branch"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Branch
              </label>
              <input
                id="account-branch"
                type="text"
                maxLength={100}
                value={branchInput}
                onChange={(e) => setBranchInput(e.target.value)}
                placeholder="Proton Edar HQ"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:border-[#0A1428]"
              />
            </div>

            <div>
              <label
                htmlFor="account-phone"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Phone Number
              </label>
              <input
                id="account-phone"
                type="text"
                maxLength={30}
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="0123456789"
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:border-[#0A1428]"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </section>

      {/* Google Workspace Integration Status */}
      <section className="surface-card rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0A1428]" />
            <h3 className="text-sm font-semibold text-[#0A1428]">
              Google Drive & Calendar
            </h3>
          </div>
          <p className="text-xs text-slate-500">
            {googleConnected
              ? `Connected to ${googleAccountEmail || email || 'your Google account'}. Document uploads and follow-up calendar sync are active.`
              : `Automatically connects to ${email || 'your Google email'} to sync VIP documents and follow-up reminders.`}
          </p>
        </div>

        {googleConnected ? (
          <div className="flex items-center gap-3 shrink-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
              <CheckCircle2 className="w-4 h-4" />
              Google Synced
            </span>
            <button
              type="button"
              disabled={googleConnecting}
              onClick={() => handleConnectGoogle(true)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              {googleConnecting ? 'Connecting...' : 'Switch Google'}
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={googleConnecting}
            onClick={() => handleConnectGoogle(false)}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            {googleConnecting ? 'Connecting...' : 'Connect Google'}
          </button>
        )}
      </section>
    </div>
  );
};
