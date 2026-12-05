import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSalesData } from '../context/SalesDataContext';
import {
  pickActiveFollowUpReminder,
  syncFollowUpToGoogleCalendar,
} from '../lib/followUpCalendar';
import {
  MenuId,
  MONTHS,
  Reminder,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface DashboardViewProps {
  onNavigate: (menu: MenuId) => void;
}

function daysUntil(dateStr: string): number {
  if (!dateStr) return Number.POSITIVE_INFINITY;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return Number.POSITIVE_INFINITY;
  return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

interface UpcomingFollowUpItem {
  id: string;
  targetCollection: 'leads' | 'bookings';
  name: string;
  phone?: string;
  model: string;
  carPlateNumber?: string;
  date: string;
  source: 'Lead' | 'Booking';
  overdue: boolean;
  assignedAdvisorId: string;
  isDemo: boolean;
  notes?: string;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate }) => {
  const { user, authError, googleConnected, connectGoogleWorkspace } = useAuth();
  const {
    filteredSalesReports,
    filteredVipCustomers,
    filteredLeads,
    filteredBookings,
    filteredReminders,
    buildVisibleUids,
    dashboardLoading,
    dataError,
    refreshData,
  } = useSalesData();

  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().getMonth() + 1);
  const [busyFollowUpKey, setBusyFollowUpKey] = useState<string | null>(null);
  const [followUpFeedback, setFollowUpFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [pendingCalendarUpdate, setPendingCalendarUpdate] = useState<{
    item: UpcomingFollowUpItem;
    reminder: Reminder;
  } | null>(null);
  const [busyConfirm, setBusyConfirm] = useState(false);

  const yearOptions = useMemo(() => {
    const years = new Set([2024, 2025, 2026, 2027, selectedYear]);
    return Array.from(years).sort((a, b) => a - b);
  }, [selectedYear]);

  const monthlyEntries = useMemo(() => {
    const map = new Map<string, (typeof filteredSalesReports)[number]>();
    for (const item of filteredSalesReports) {
      if (item.year === selectedYear && item.month === selectedMonth) {
        map.set((item.orderRef || item.id).toUpperCase(), item);
      }
    }
    return Array.from(map.values());
  }, [filteredSalesReports, selectedYear, selectedMonth]);

  const totalMonthlySales = useMemo(
    () => monthlyEntries.reduce((sum, e) => sum + (Number(e.quantity) || 0), 0),
    [monthlyEntries]
  );

  const totalDeliveredThisMonth = useMemo(
    () =>
      monthlyEntries
        .filter((e) => e.stage === 'Delivered')
        .reduce((sum, e) => sum + (Number(e.quantity) || 0), 0),
    [monthlyEntries]
  );

  const pendingOrdersCount = useMemo(
    () =>
      filteredBookings.filter((b) => b.currentStage !== 'Delivered').length +
      monthlyEntries
        .filter((e) => e.stage === 'Pending' || e.stage === 'Request')
        .reduce((sum, e) => sum + (Number(e.quantity) || 0), 0),
    [filteredBookings, monthlyEntries]
  );

  const totalDeliveredAll = useMemo(() => {
    const bookingDelivered = filteredBookings.filter(
      (b) => b.currentStage === 'Delivered'
    ).length;
    const dedupYearly = new Map<string, (typeof filteredSalesReports)[number]>();
    for (const item of filteredSalesReports) {
      if (item.year === selectedYear) {
        dedupYearly.set(`${item.month}_${(item.orderRef || item.id).toUpperCase()}`, item);
      }
    }
    const reportDelivered = Array.from(dedupYearly.values())
      .filter((r) => r.stage === 'Delivered')
      .reduce((s, r) => s + (Number(r.quantity) || 0), 0);
    return Math.max(bookingDelivered, reportDelivered);
  }, [filteredBookings, filteredSalesReports, selectedYear]);

  const upcomingFollowUps = useMemo(() => {
    const items: UpcomingFollowUpItem[] = [];

    for (const lead of filteredLeads) {
      if (lead.nextFollowUpDate && !lead.convertedBookingId) {
        const diff = daysUntil(lead.nextFollowUpDate);
        if (diff <= 14) {
          items.push({
            id: lead.id,
            targetCollection: 'leads',
            name: lead.customerName,
            phone: lead.phone,
            model: lead.modelInterest,
            date: lead.nextFollowUpDate,
            source: 'Lead',
            overdue: diff < 0,
            assignedAdvisorId: lead.assignedAdvisorId,
            isDemo: lead.isDemo,
            notes: lead.remarks,
          });
        }
      }
    }

    for (const booking of filteredBookings) {
      if (booking.nextFollowUpDate && booking.currentStage !== 'Delivered') {
        const diff = daysUntil(booking.nextFollowUpDate);
        if (diff <= 14) {
          items.push({
            id: booking.id,
            targetCollection: 'bookings',
            name: booking.customerName,
            phone: booking.phone,
            model: booking.carModel,
            carPlateNumber: booking.carNumber,
            date: booking.nextFollowUpDate,
            source: 'Booking',
            overdue: diff < 0,
            assignedAdvisorId: booking.assignedAdvisorId,
            isDemo: booking.isDemo,
            notes: `Stage: ${booking.currentStage}`,
          });
        }
      }
    }

    return items.sort((a, b) => a.date.localeCompare(b.date));
  }, [filteredLeads, filteredBookings]);

  const followUpReminderMap = useMemo(() => {
    const map = new Map<string, Reminder>();
    for (const item of upcomingFollowUps) {
      const r = pickActiveFollowUpReminder(
        filteredReminders,
        item.targetCollection,
        item.id
      );
      if (r) {
        map.set(`${item.targetCollection}:${item.id}`, r);
      }
    }
    return map;
  }, [upcomingFollowUps, filteredReminders]);

  const executeSyncFollowUp = async (
    item: UpcomingFollowUpItem,
    existingReminder?: Reminder | null
  ) => {
    if (!user) return;
    const key = `${item.targetCollection}:${item.id}`;
    setBusyFollowUpKey(key);
    setFollowUpFeedback(null);
    try {
      if (!googleConnected) {
        await connectGoogleWorkspace();
      }
      const res = await syncFollowUpToGoogleCalendar({
        kind: item.source === 'Lead' ? 'Lead Follow Up' : 'Booking Follow Up',
        targetId: item.id,
        targetCollection: item.targetCollection,
        customerName: item.name,
        phone: item.phone,
        model: item.model,
        carPlateNumber: item.carPlateNumber,
        nextFollowUpDate: item.date,
        followUpTime: '09:30',
        reminderMinutes: 30,
        notes: item.notes,
        assignedAdvisorId: item.assignedAdvisorId,
        ownerId: user.uid,
        visibleToUids: buildVisibleUids(item.assignedAdvisorId),
        isDemo: item.isDemo,
        existingReminder,
      });
      setFollowUpFeedback({
        type: 'ok',
        text: res.updatedExisting
          ? `Updated calendar event for ${item.name}.`
          : `Added ${item.name} to Google Calendar.`,
      });
    } catch (err) {
      setFollowUpFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Calendar sync failed.',
      });
    } finally {
      setBusyFollowUpKey(null);
    }
  };

  const handleFollowUpCalendarClick = async (
    e: React.MouseEvent,
    item: UpcomingFollowUpItem
  ) => {
    e.stopPropagation();
    const existing = followUpReminderMap.get(`${item.targetCollection}:${item.id}`) || null;
    if (
      existing &&
      existing.status !== 'Completed' &&
      existing.googleCalendarEventId
    ) {
      setPendingCalendarUpdate({ item, reminder: existing });
      return;
    }
    await executeSyncFollowUp(item, existing);
  };

  const handleConfirmCalendarUpdate = async () => {
    if (!pendingCalendarUpdate) return;
    setBusyConfirm(true);
    try {
      await executeSyncFollowUp(
        pendingCalendarUpdate.item,
        pendingCalendarUpdate.reminder
      );
      setPendingCalendarUpdate(null);
    } finally {
      setBusyConfirm(false);
    }
  };

  const upcomingRenewals = useMemo(() => {
    const list: {
      id: string;
      customerName: string;
      carPlateNumber: string;
      carModel: string;
      kind: 'Insurance' | 'Road Tax';
      expiryDate: string;
      daysLeft: number;
      tierLabel: string;
    }[] = [];

    for (const vip of filteredVipCustomers) {
      if (vip.insuranceExpiryDate) {
        const d = daysUntil(vip.insuranceExpiryDate);
        if (d <= 35) {
          const tierLabel = d < 0 ? 'Overdue' : `${d}d`;
          list.push({
            id: `${vip.id}-ins`,
            customerName: vip.customerName,
            carPlateNumber: vip.carPlateNumber,
            carModel: vip.carModel,
            kind: 'Insurance',
            expiryDate: vip.insuranceExpiryDate,
            daysLeft: d,
            tierLabel,
          });
        }
      }
      if (vip.roadTaxExpiryDate) {
        const d = daysUntil(vip.roadTaxExpiryDate);
        if (d <= 35) {
          list.push({
            id: `${vip.id}-rt`,
            customerName: vip.customerName,
            carPlateNumber: vip.carPlateNumber,
            carModel: vip.carModel,
            kind: 'Road Tax',
            expiryDate: vip.roadTaxExpiryDate,
            daysLeft: d,
            tierLabel: d < 0 ? 'Overdue' : `${d}d`,
          });
        }
      }
    }

    return list.sort((a, b) => a.daysLeft - b.daysLeft);
  }, [filteredVipCustomers]);

  const monthShort = MONTHS.find((m) => m.value === selectedMonth)?.short || 'Dec';
  const hotLeadsCount = filteredLeads.filter((l) => l.leadStatus === 'Hot').length;
  const overdueFollowUpsCount = upcomingFollowUps.filter((i) => i.overdue).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[#0A1428]">Overview</h1>
        <div className="flex items-center gap-2">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            aria-label="Reporting month"
            className="text-xs font-medium bg-white border border-slate-200/90 rounded-xl px-3 py-2 text-slate-800 shadow-2xs focus:border-[#0A1428]"
          >
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            aria-label="Reporting year"
            className="text-xs font-medium bg-white border border-slate-200/90 rounded-xl px-3 py-2 text-slate-800 font-mono tabular-nums shadow-2xs focus:border-[#0A1428]"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {(dataError || authError) && (
        <div className="px-4 py-3 rounded-xl text-xs bg-red-50/90 text-red-700 border border-red-200/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{dataError || authError}</span>
          </div>
          <button
            type="button"
            onClick={refreshData}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors shrink-0 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Layered KPI Grid (7 Core Metrics) */}
      {dashboardLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-28 surface-card rounded-2xl p-5 animate-pulse">
              <div className="h-2.5 w-20 bg-slate-200/70 rounded" />
              <div className="mt-4 h-7 w-12 bg-slate-200/70 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Hero Primary Anchor KPI */}
            <button
              type="button"
              onClick={() => onNavigate('sales-report')}
              className="text-left bg-gradient-to-br from-[#0A1428] via-[#0F1E3B] to-[#172B54] text-white rounded-2xl p-5 sm:p-6 shadow-[0_10px_24px_-10px_rgba(10,20,40,0.5)] hover:brightness-110 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Monthly Sales
                </span>
                <span className="w-2 h-2 rounded-full bg-[#E11D48]" />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-3xl font-semibold font-mono tabular-nums text-white">
                  {totalMonthlySales}
                </span>
                <span className="text-xs text-slate-300 font-mono tabular-nums">
                  {monthShort} · {totalDeliveredThisMonth} deliv
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('leads')}
              className="text-left surface-card rounded-2xl p-5 sm:p-6 hover:border-slate-300 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Leads
                </span>
                <span className="w-2 h-2 rounded-full bg-[#C8102E]" />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-3xl font-semibold font-mono tabular-nums text-[#0A1428]">
                  {filteredLeads.length}
                </span>
                <span className="text-xs text-[#C8102E] font-semibold font-mono tabular-nums">
                  {hotLeadsCount} hot
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('bookings')}
              className="text-left surface-card rounded-2xl p-5 sm:p-6 hover:border-slate-300 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Bookings
                </span>
                <span className="w-2 h-2 rounded-full bg-indigo-600" />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-3xl font-semibold font-mono tabular-nums text-[#0A1428]">
                  {filteredBookings.length}
                </span>
                <span className="text-xs text-indigo-700 font-medium">Active</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('bookings')}
              className="text-left surface-card rounded-2xl p-5 sm:p-6 hover:border-slate-300 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Pending
                </span>
                <span className="w-2 h-2 rounded-full bg-amber-500" />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-3xl font-semibold font-mono tabular-nums text-[#0A1428]">
                  {pendingOrdersCount}
                </span>
                <span className="text-xs text-amber-700 font-medium">In progress</span>
              </div>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onNavigate('sales-report')}
              className="text-left surface-card rounded-2xl px-5 py-4 sm:px-6 sm:py-5 hover:border-slate-300 transition-all flex items-center justify-between gap-4"
            >
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Delivered ({selectedYear})
                </div>
                <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#0A1428]">
                  {totalDeliveredAll}
                </div>
              </div>
              <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">
                Completed
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('leads')}
              className="text-left surface-card rounded-2xl px-5 py-4 sm:px-6 sm:py-5 hover:border-slate-300 transition-all flex items-center justify-between gap-4"
            >
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Follow-Ups
                </div>
                <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#0A1428]">
                  {upcomingFollowUps.length}
                </div>
              </div>
              <span
                className={`text-xs font-semibold font-mono tabular-nums px-2.5 py-1 rounded-lg ${
                  overdueFollowUpsCount > 0
                    ? 'text-[#C8102E] bg-red-50'
                    : 'text-slate-600 bg-[#F4F6FA]'
                }`}
              >
                {overdueFollowUpsCount} overdue
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Operational Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Renewals */}
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="px-6 py-4 bg-[#F4F6FA]/80 border-b border-slate-200/70 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0A1428]">Renewals</h3>
            <button
              type="button"
              onClick={() => onNavigate('vip-customers')}
              className="text-xs font-medium text-slate-600 hover:text-[#0A1428] whitespace-nowrap"
            >
              View VIPs
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {upcomingRenewals.slice(0, 6).map((item) => (
              <div
                key={item.id}
                className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-[#F7F9FC]"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#0A1428] truncate">
                    {item.customerName}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums truncate">
                    {item.carPlateNumber} · {item.kind} · {item.expiryDate}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-mono font-semibold shrink-0 whitespace-nowrap ${
                    item.daysLeft <= 7
                      ? 'text-[#C8102E]'
                      : item.daysLeft <= 14
                        ? 'text-amber-700'
                        : 'text-slate-500'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      item.daysLeft <= 7
                        ? 'bg-[#C8102E]'
                        : item.daysLeft <= 14
                          ? 'bg-amber-600'
                          : 'bg-slate-400'
                    }`}
                  />
                  {item.tierLabel}
                </span>
              </div>
            ))}
            {upcomingRenewals.length === 0 && (
              <div className="px-6 py-10 text-center text-xs text-slate-400">
                No upcoming expiries.
              </div>
            )}
          </div>
        </div>

        {/* Follow-Ups */}
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="px-6 py-4 bg-[#F4F6FA]/80 border-b border-slate-200/70 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0A1428]">Follow-Ups</h3>
            <button
              type="button"
              onClick={() => onNavigate('leads')}
              className="text-xs font-medium text-slate-600 hover:text-[#0A1428] whitespace-nowrap"
            >
              View Leads
            </button>
          </div>
          {followUpFeedback && (
            <div
              className={`mx-6 mt-3 px-3 py-2 rounded-lg text-xs flex items-center gap-2 ${
                followUpFeedback.type === 'ok'
                  ? 'bg-emerald-50/90 text-emerald-700'
                  : 'bg-red-50/90 text-red-700'
              }`}
            >
              {followUpFeedback.type === 'ok' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{followUpFeedback.text}</span>
            </div>
          )}
          <div className="divide-y divide-slate-100">
            {upcomingFollowUps.slice(0, 6).map((item) => {
              const key = `${item.targetCollection}:${item.id}`;
              const reminder = followUpReminderMap.get(key);
              const isBusy = busyFollowUpKey === key;
              const isLinked = Boolean(
                reminder &&
                  reminder.status !== 'Completed' &&
                  reminder.googleCalendarHtmlLink
              );
              const needsResync = Boolean(
                isLinked && reminder?.dueDate !== item.date
              );

              return (
                <div
                  key={key}
                  onClick={() =>
                    onNavigate(item.source === 'Lead' ? 'leads' : 'bookings')
                  }
                  className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-[#F7F9FC] cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#0A1428] truncate">
                      {item.name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums truncate">
                      {item.model} · {item.date}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {reminder?.status === 'Completed' ? (
                      <span className="text-xs font-medium text-emerald-700 whitespace-nowrap">
                        Done
                      </span>
                    ) : isLinked && reminder?.googleCalendarHtmlLink ? (
                      <div className="flex items-center gap-2">
                        <a
                          href={reminder.googleCalendarHtmlLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-[#0A1428] whitespace-nowrap"
                          title="Open in Google Calendar"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Calendar
                        </a>
                        {needsResync && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={(e) => handleFollowUpCalendarClick(e, item)}
                            className="text-xs font-semibold text-amber-700 hover:underline whitespace-nowrap disabled:opacity-50"
                          >
                            {isBusy ? '...' : 'Update'}
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={(e) => handleFollowUpCalendarClick(e, item)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#0A1428] whitespace-nowrap disabled:opacity-50"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        {isBusy ? '...' : 'Sync'}
                      </button>
                    )}
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
                        item.overdue ? 'text-[#C8102E]' : 'text-emerald-700'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          item.overdue ? 'bg-[#C8102E]' : 'bg-emerald-600'
                        }`}
                      />
                      {item.overdue ? 'Overdue' : 'Due'}
                    </span>
                  </div>
                </div>
              );
            })}
            {upcomingFollowUps.length === 0 && (
              <div className="px-6 py-10 text-center text-xs text-slate-400">
                No follow-ups due.
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingCalendarUpdate)}
        title="Update Calendar Event?"
        description={`Update follow-up for ${pendingCalendarUpdate?.item.name} to ${pendingCalendarUpdate?.item.date} (09:30)?`}
        confirmLabel="Update Event"
        destructive={false}
        loading={busyConfirm}
        onConfirm={handleConfirmCalendarUpdate}
        onCancel={() => setPendingCalendarUpdate(null)}
      />
    </div>
  );
};
