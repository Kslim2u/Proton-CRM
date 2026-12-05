import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  BarChart3,
  ShieldCheck,
  Users,
  ClipboardCheck,
  CalendarCheck2,
  LogOut,
  Database,
  Trash2,
  UserCog,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  Menu,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useSalesData } from '../context/SalesDataContext';
import { seedDemoData, clearDemoData } from '../lib/demoSeed';
import { BOOTSTRAPPED_ADMIN_EMAIL, DataScopeFilter, MenuId } from '../types';
import { TeamManagementModal } from './TeamManagementModal';
import { ConfirmDialog } from './ConfirmDialog';

interface AppShellProps {
  activeMenu: MenuId;
  onSelectMenu: (menu: MenuId) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: {
  id: MenuId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'dashboard', label: 'Overview', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'sales-report', label: 'Sales', shortLabel: 'Sales', icon: BarChart3 },
  { id: 'leads', label: 'Leads', shortLabel: 'Leads', icon: Users },
  { id: 'bookings', label: 'Bookings', shortLabel: 'Bookings', icon: ClipboardCheck },
  { id: 'vip-customers', label: 'VIPs', shortLabel: 'VIPs', icon: ShieldCheck },
  { id: 'todo', label: 'To Do', shortLabel: 'To Do', icon: CalendarCheck2 },
];

export const AppShell: React.FC<AppShellProps> = ({
  activeMenu,
  onSelectMenu,
  children,
}) => {
  const {
    user,
    profile,
    googleConnected,
    googleConnecting,
    connectGoogleWorkspace,
    isAdmin,
    isManager,
    logout,
  } = useAuth();
  const { dataScope, setDataScope, buildVisibleUids } = useSalesData();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [clearingDemo, setClearingDemo] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [avatarError, setAvatarError] = useState(false);

  const firebaseUser = auth.currentUser ?? user;
  const accountEmail = firebaseUser?.email || profile?.email || '';
  const emailUsername = accountEmail.includes('@')
    ? accountEmail.split('@')[0]
    : accountEmail;
  const accountDisplayName =
    firebaseUser?.displayName?.trim() ||
    profile?.displayName?.trim() ||
    emailUsername ||
    'User';
  const accountPhotoUrl = firebaseUser?.photoURL || '';
  const avatarInitial = accountDisplayName.charAt(0).toUpperCase() || 'U';

  useEffect(() => {
    setAvatarError(false);
  }, [accountPhotoUrl, firebaseUser?.uid]);

  const isBootstrapAdmin = Boolean(
    user?.emailVerified &&
      user?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );

  const handleSeedDemo = async () => {
    if (!user) return;
    setSeeding(true);
    setToast(null);
    try {
      const count = await seedDemoData({
        uid: user.uid,
        displayName: profile?.displayName || user.email || 'Advisor',
        visibleToUids: buildVisibleUids(user.uid),
      });
      setToast({ type: 'ok', text: `Loaded ${count} demo records.` });
      setTimeout(() => setToast(null), 4000);
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load demo.',
      });
    } finally {
      setSeeding(false);
    }
  };

  const handleConfirmClearDemo = async () => {
    if (!user) return;
    setClearingDemo(true);
    try {
      const deleted = await clearDemoData(user.uid, isBootstrapAdmin);
      setConfirmClearDemo(false);
      setToast({ type: 'ok', text: `Cleared ${deleted} demo records.` });
      setTimeout(() => setToast(null), 4000);
    } finally {
      setClearingDemo(false);
    }
  };

  const handleConnectGoogle = async () => {
    setToast(null);
    try {
      await connectGoogleWorkspace();
      setToast({ type: 'ok', text: 'Google Drive & Calendar connected.' });
      setTimeout(() => setToast(null), 4000);
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to connect Google Workspace.',
      });
    }
  };

  const currentNavLabel =
    activeMenu === 'account-profile'
      ? 'Account Profile'
      : NAV_ITEMS.find((n) => n.id === activeMenu)?.label || 'Overview';

  return (
    <div className="min-h-screen bg-[#E3E8F0] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 bg-gradient-to-b from-[#0A1428] via-[#0D1A33] to-[#070F1F] text-slate-300 shadow-[4px_0_24px_-12px_rgba(10,20,40,0.45)]">
        <div className="h-16 px-6 flex items-center gap-3 border-b border-white/[0.08] shrink-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#D91434] to-[#A60B24] shadow-[0_2px_8px_rgba(200,16,46,0.45)] flex items-center justify-center font-display font-bold text-white text-sm">
            P
          </div>
          <span className="font-display font-semibold text-sm tracking-[0.08em] text-white whitespace-nowrap uppercase">
            Proton
          </span>
        </div>

        <nav className="flex-1 px-3 py-6 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeMenu === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectMenu(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13px] transition-all whitespace-nowrap ${
                  active
                    ? 'bg-white/[0.12] text-white font-semibold shadow-[inset_3px_0_0_#C8102E]'
                    : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 font-medium'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-[#E11D48]' : 'text-slate-400'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/[0.08] bg-black/15 space-y-3">
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={seeding}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              {seeding ? 'Loading...' : 'Load Demo'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearDemo(true)}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Demo
            </button>
            {(isAdmin || isManager) && (
              <button
                type="button"
                onClick={() => setTeamModalOpen(true)}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors whitespace-nowrap"
              >
                <UserCog className="w-3.5 h-3.5" />
                Team
              </button>
            )}
          </div>

          <div className="pt-3 border-t border-white/[0.08] space-y-1.5">
            <button
              type="button"
              onClick={() => onSelectMenu('account-profile')}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-all ${
                activeMenu === 'account-profile'
                  ? 'bg-white/[0.12] text-white shadow-[inset_3px_0_0_#C8102E]'
                  : 'hover:bg-white/[0.06] text-slate-200'
              }`}
              title="Open Account Profile"
            >
              {accountPhotoUrl && !avatarError ? (
                <img
                  src={accountPhotoUrl}
                  alt={accountDisplayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                  className="w-8 h-8 rounded-lg object-cover shrink-0 bg-white/10"
                />
              ) : (
                <div className="w-8 h-8 rounded-lg bg-white/15 text-white font-display font-semibold text-xs flex items-center justify-center shrink-0">
                  {avatarInitial}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">
                  {accountDisplayName}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {accountEmail || 'No email'}
                </div>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={logout}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0 pb-20 lg:pb-0">
        <header className="sticky top-0 z-30 h-14 sm:h-16 bg-[#0A1428] lg:bg-white/90 lg:backdrop-blur-md text-white lg:text-[#0A1428] border-b border-white/10 lg:border-slate-300/70 px-4 sm:px-8 flex items-center justify-between gap-4 shadow-[0_2px_10px_-4px_rgba(10,20,40,0.18)] lg:shadow-none">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-200 hover:text-white rounded-lg"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-300 lg:text-slate-500 truncate">
              Proton <span className="text-white/30 lg:text-slate-300 mx-1.5">/</span>{' '}
              <span className="font-semibold text-white lg:text-[#0A1428]">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <select
              value={dataScope}
              onChange={(e) => setDataScope(e.target.value as DataScopeFilter)}
              aria-label="Data scope"
              className="text-xs font-medium bg-white/10 lg:bg-[#EEF2F7] border border-white/15 lg:border-slate-300/80 rounded-lg px-2.5 py-1.5 text-white lg:text-slate-800 hover:border-white/30 lg:hover:border-slate-400"
            >
              <option value="all" className="text-slate-900">All Data</option>
              <option value="actual" className="text-slate-900">Actual</option>
              <option value="demo" className="text-slate-900">Demo</option>
            </select>

            {googleConnected ? (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300 lg:text-emerald-700 bg-emerald-500/15 lg:bg-emerald-50 px-2.5 py-1 rounded-lg">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Google Synced
              </span>
            ) : (
              <button
                type="button"
                disabled={googleConnecting}
                onClick={handleConnectGoogle}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-[#C8102E] to-[#B00D28] lg:from-[#0A1428] lg:to-[#142649] hover:brightness-110 disabled:opacity-60 rounded-lg shadow-xs transition-all whitespace-nowrap"
              >
                {googleConnecting ? 'Connecting...' : 'Connect Google'}
              </button>
            )}
          </div>
        </header>

        {toast && (
          <div
            className={`mx-4 sm:mx-8 mt-4 px-4 py-2.5 rounded-xl text-xs flex items-center justify-between shadow-md ${
              toast.type === 'err'
                ? 'bg-red-50 text-red-700 border border-red-200'
                : 'bg-[#0A1428] text-white'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {toast.type === 'err' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              )}
              <span>{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className={
                toast.type === 'err'
                  ? 'text-red-500 hover:text-red-700 ml-4'
                  : 'text-slate-400 hover:text-white ml-4'
              }
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <main className="flex-1 px-4 py-6 sm:px-8 sm:py-8 max-w-[1380px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-300/80 shadow-[0_-4px_18px_-6px_rgba(10,20,40,0.12)] grid grid-cols-6 h-14">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeMenu === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectMenu(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] ${
                active ? 'text-[#C8102E] font-semibold bg-[#F4F6FA]' : 'text-slate-500 font-medium'
              }`}
            >
              {active && <span className="absolute top-0 inset-x-3 h-0.5 bg-[#C8102E] rounded-b" />}
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-full px-1">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-[#0A1428] text-white flex flex-col justify-between p-5 z-10">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-white/10">
                <span className="font-display font-semibold text-sm tracking-[0.08em] uppercase">
                  Proton
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1 text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="mt-4 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeMenu === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectMenu(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm ${
                        active ? 'bg-white/10 font-semibold text-white' : 'text-slate-300'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? 'text-[#C8102E]' : ''}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 pt-4 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  handleSeedDemo();
                  setMobileMenuOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-300 hover:bg-white/10 rounded-lg"
              >
                <Database className="w-4 h-4" />
                Load Demo
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearDemo(true);
                  setMobileMenuOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-300 hover:bg-white/10 rounded-lg"
              >
                <Trash2 className="w-4 h-4" />
                Clear Demo
              </button>
              {(isAdmin || isManager) && (
                <button
                  type="button"
                  onClick={() => {
                    setTeamModalOpen(true);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-300 hover:bg-white/10 rounded-lg"
                >
                  <UserCog className="w-4 h-4" />
                  Team
                </button>
              )}
              <div className="pt-2 mt-2 border-t border-white/10 space-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onSelectMenu('account-profile');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-all ${
                    activeMenu === 'account-profile'
                      ? 'bg-white/[0.12] text-white shadow-[inset_3px_0_0_#C8102E]'
                      : 'hover:bg-white/[0.06] text-slate-200'
                  }`}
                >
                  {accountPhotoUrl && !avatarError ? (
                    <img
                      src={accountPhotoUrl}
                      alt={accountDisplayName}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarError(true)}
                      className="w-8 h-8 rounded-lg object-cover shrink-0 bg-white/10"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-lg bg-white/15 text-white font-display font-semibold text-xs flex items-center justify-center shrink-0">
                      {avatarInitial}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate">
                      {accountDisplayName}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {accountEmail || 'No email'}
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={logout}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-red-300 hover:bg-white/10 rounded-lg"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <TeamManagementModal
        open={teamModalOpen}
        onClose={() => setTeamModalOpen(false)}
      />

      <ConfirmDialog
        open={confirmClearDemo}
        title="Clear Demo Data?"
        description="Removes demo records only. Actual customer records remain untouched."
        confirmLabel="Clear Demo"
        loading={clearingDemo}
        onConfirm={handleConfirmClearDemo}
        onCancel={() => setConfirmClearDemo(false)}
      />
    </div>
  );
};
