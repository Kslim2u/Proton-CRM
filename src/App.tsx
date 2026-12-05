import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SalesDataProvider } from './context/SalesDataContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { AppShell } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { SalesReportView } from './components/SalesReportView';
import { VipCustomerView } from './components/VipCustomerView';
import { LeadsView } from './components/LeadsView';
import { BookingsView } from './components/BookingsView';
import { TradeInView } from './components/TradeInView';
import { TodoView } from './components/TodoView';
import { AccountProfileView } from './components/AccountProfileView';
import { MenuId } from './types';

const AppContent: React.FC = () => {
  const { user, authLoading } = useAuth();
  const [activeMenu, setActiveMenu] = useState<MenuId>('dashboard');

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#E3E8F0] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 rounded-lg bg-[#0B162C] text-white font-display font-bold text-lg flex items-center justify-center mx-auto">
            P
          </div>
          <p className="text-sm font-medium text-slate-600">
            Loading Proton Sales Management System...
          </p>
        </div>
      </div>
    );
  }

  if (!user || !user.emailVerified) {
    return <AuthScreen />;
  }

  return (
    <SalesDataProvider>
      <AppShell activeMenu={activeMenu} onSelectMenu={setActiveMenu}>
        {activeMenu === 'dashboard' && (
          <DashboardView onNavigate={setActiveMenu} />
        )}
        {activeMenu === 'sales-report' && <SalesReportView />}
        {activeMenu === 'vip-customers' && <VipCustomerView />}
        {activeMenu === 'trade-in' && <TradeInView />}
        {activeMenu === 'leads' && <LeadsView onNavigate={setActiveMenu} />}
        {activeMenu === 'bookings' && <BookingsView onNavigate={setActiveMenu} />}
        {activeMenu === 'todo' && <TodoView />}
        {activeMenu === 'account-profile' && <AccountProfileView />}
      </AppShell>
    </SalesDataProvider>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ErrorBoundary>
  );
}
