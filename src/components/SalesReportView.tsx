import React, { useMemo, useState } from 'react';
import {
  Download,
  Plus,
  Search,
  Trash2,
  Edit3,
  AlertCircle,
  CheckCircle2,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useSalesData } from '../context/SalesDataContext';
import {
  MONTHS,
  SALES_STAGES,
  SalesCarModel,
  SalesReportEntry,
  SalesStage,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { ManageModelsModal } from './ManageModelsModal';

type ReportTab = 'monthly' | 'yearly' | 'ledger';

export const SalesReportView: React.FC = () => {
  const { user, profile, teamMembers, isAdmin } = useAuth();
  const {
    filteredSalesReports,
    salesReports,
    salesCarModels,
    buildVisibleUids,
  } = useSalesData();

  const [activeTab, setActiveTab] = useState<ReportTab>('monthly');
  const [selectedMonth, setSelectedMonth] = useState<number>(12);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [filterModel, setFilterModel] = useState<string>('ALL');
  const [filterStage, setFilterStage] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState<SalesReportEntry | null>(null);
  const [orderRef, setOrderRef] = useState('');
  const [entryYear, setEntryYear] = useState(2026);
  const [entryMonth, setEntryMonth] = useState(12);
  const [entryModel, setEntryModel] = useState<SalesCarModel>('Saga');
  const [entryStage, setEntryStage] = useState<SalesStage>('Booking');
  const [entryQty, setEntryQty] = useState(1);
  const [entryCustomer, setEntryCustomer] = useState('');
  const [entryAdvisorId, setEntryAdvisorId] = useState('');
  const [entryRemarks, setEntryRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const [deleteTarget, setDeleteTarget] = useState<SalesReportEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showModelModal, setShowModelModal] = useState(false);

  const monthlyEntries = useMemo(() => {
    const map = new Map<string, SalesReportEntry>();
    for (const item of filteredSalesReports) {
      if (item.year === selectedYear && item.month === selectedMonth) {
        if (filterModel !== 'ALL' && item.model !== filterModel) continue;
        if (filterStage !== 'ALL' && item.stage !== filterStage) continue;
        if (searchTerm.trim()) {
          const q = searchTerm.toLowerCase();
          const match =
            item.orderRef.toLowerCase().includes(q) ||
            (item.customerName || '').toLowerCase().includes(q) ||
            (item.advisorName || '').toLowerCase().includes(q);
          if (!match) continue;
        }
        map.set(item.orderRef.toUpperCase(), item);
      }
    }
    return Array.from(map.values());
  }, [
    filteredSalesReports,
    selectedYear,
    selectedMonth,
    filterModel,
    filterStage,
    searchTerm,
  ]);

  const monthlyMatrix = useMemo(() => {
    const rows = salesCarModels.filter(
      (m) => filterModel === 'ALL' || m === filterModel
    ).map((model) => {
      const stageCounts: Record<SalesStage, number> = {
        Booking: 0,
        Pending: 0,
        Request: 0,
        Register: 0,
        Delivered: 0,
      };
      for (const entry of monthlyEntries) {
        if (entry.model === model) {
          stageCounts[entry.stage] += entry.quantity;
        }
      }
      const rowTotal = SALES_STAGES.reduce((s, st) => s + stageCounts[st], 0);
      return { model, stageCounts, rowTotal };
    });

    const stageTotals: Record<SalesStage, number> = {
      Booking: 0,
      Pending: 0,
      Request: 0,
      Register: 0,
      Delivered: 0,
    };
    for (const r of rows) {
      for (const st of SALES_STAGES) {
        stageTotals[st] += r.stageCounts[st];
      }
    }
    const grandTotal = rows.reduce((s, r) => s + r.rowTotal, 0);
    return { rows, stageTotals, grandTotal };
  }, [monthlyEntries, filterModel, salesCarModels]);

  const yearlySummary = useMemo(() => {
    const dedupMap = new Map<string, SalesReportEntry>();
    for (const item of filteredSalesReports) {
      if (item.year === selectedYear) {
        if (filterModel !== 'ALL' && item.model !== filterModel) continue;
        if (filterStage !== 'ALL' && item.stage !== filterStage) continue;
        dedupMap.set(`${item.month}_${item.orderRef.toUpperCase()}`, item);
      }
    }
    const yearEntries = Array.from(dedupMap.values());

    const rows = salesCarModels.filter(
      (m) => filterModel === 'ALL' || m === filterModel
    ).map((model) => {
      const byMonth: Record<number, number> = {};
      for (const m of MONTHS) byMonth[m.value] = 0;
      let total = 0;
      let delivered = 0;
      for (const entry of yearEntries) {
        if (entry.model === model) {
          byMonth[entry.month] += entry.quantity;
          total += entry.quantity;
          if (entry.stage === 'Delivered') delivered += entry.quantity;
        }
      }
      return { model, byMonth, total, delivered };
    });

    const monthTotals: Record<number, number> = {};
    for (const m of MONTHS) {
      monthTotals[m.value] = rows.reduce((s, r) => s + r.byMonth[m.value], 0);
    }
    const grandTotal = rows.reduce((s, r) => s + r.total, 0);
    const totalDelivered = rows.reduce((s, r) => s + r.delivered, 0);
    return { rows, monthTotals, grandTotal, totalDelivered, yearEntries };
  }, [filteredSalesReports, selectedYear, filterModel, filterStage, salesCarModels]);

  const normalizedInputRef = orderRef.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
  const duplicateMatch = useMemo(() => {
    if (!normalizedInputRef || editingEntry) return null;
    return salesReports.find(
      (r) =>
        r.year === entryYear &&
        r.month === entryMonth &&
        r.orderRef.toUpperCase() === normalizedInputRef
    );
  }, [normalizedInputRef, editingEntry, salesReports, entryYear, entryMonth]);

  const openCreateModal = () => {
    setEditingEntry(null);
    setOrderRef(
      `ORD-${selectedYear}-${String(selectedMonth).padStart(2, '0')}${Math.floor(
        100 + Math.random() * 900
      )}`
    );
    setEntryYear(selectedYear);
    setEntryMonth(selectedMonth);
    setEntryModel('Saga');
    setEntryStage('Booking');
    setEntryQty(1);
    setEntryCustomer('');
    setEntryAdvisorId(user?.uid || '');
    setEntryRemarks('');
    setFeedback(null);
    setShowModal(true);
  };

  const openEditModal = (entry: SalesReportEntry) => {
    setEditingEntry(entry);
    setOrderRef(entry.orderRef);
    setEntryYear(entry.year);
    setEntryMonth(entry.month);
    setEntryModel(entry.model);
    setEntryStage(entry.stage);
    setEntryQty(entry.quantity);
    setEntryCustomer(entry.customerName || '');
    setEntryAdvisorId(entry.assignedAdvisorId);
    setEntryRemarks(entry.remarks || '');
    setFeedback(null);
    setShowModal(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanRef = orderRef.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    if (cleanRef.length < 2) {
      setFeedback({ type: 'err', text: 'Order reference too short.' });
      return;
    }

    if (duplicateMatch && !editingEntry) {
      setFeedback({
        type: 'err',
        text: `Order "${cleanRef}" already exists in ${MONTHS[entryMonth - 1]?.label} ${entryYear}.`,
      });
      return;
    }

    setSaving(true);
    setFeedback(null);

    const advisor = teamMembers.find((m) => m.uid === entryAdvisorId);
    const advisorId = entryAdvisorId || user.uid;
    const advisorName = advisor?.displayName || profile?.displayName || user.email || 'Advisor';
    const docId = editingEntry
      ? editingEntry.id
      : `${entryYear}_${String(entryMonth).padStart(2, '0')}_${cleanRef}`;

    try {
      await setDoc(
        doc(db, 'salesReports', docId),
        {
          orderRef: cleanRef,
          year: Number(entryYear),
          month: Number(entryMonth),
          model: entryModel,
          stage: entryStage,
          quantity: Math.max(1, Math.min(100, Number(entryQty) || 1)),
          customerName: entryCustomer.trim().slice(0, 120),
          advisorName: advisorName.slice(0, 100),
          assignedAdvisorId: advisorId,
          ownerId: editingEntry ? editingEntry.ownerId : user.uid,
          visibleToUids: buildVisibleUids(advisorId),
          remarks: entryRemarks.trim().slice(0, 500),
          isDemo: editingEntry ? editingEntry.isDemo : false,
          createdAt: editingEntry?.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: false }
      );
      setShowModal(false);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `salesReports/${docId}`);
      } catch (wrapped) {
        setFeedback({
          type: 'err',
          text: wrapped instanceof Error ? wrapped.message : 'Save failed.',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'salesReports', deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `salesReports/${deleteTarget.id}`);
    } finally {
      setDeleting(false);
    }
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const monthLabel =
      MONTHS.find((m) => m.value === selectedMonth)?.label || String(selectedMonth);

    const matrixRows: Record<string, string | number>[] = monthlyMatrix.rows.map((r) => ({
      'Car Model': r.model,
      Booking: r.stageCounts['Booking'],
      Pending: r.stageCounts['Pending'],
      Request: r.stageCounts['Request'],
      Register: r.stageCounts['Register'],
      Delivered: r.stageCounts['Delivered'],
      'Total Quantity': r.rowTotal,
    }));
    matrixRows.push({
      'Car Model': 'TOTAL BY STAGE',
      Booking: monthlyMatrix.stageTotals['Booking'],
      Pending: monthlyMatrix.stageTotals['Pending'],
      Request: monthlyMatrix.stageTotals['Request'],
      Register: monthlyMatrix.stageTotals['Register'],
      Delivered: monthlyMatrix.stageTotals['Delivered'],
      'Total Quantity': monthlyMatrix.grandTotal,
    });
    const wsMonthly = XLSX.utils.json_to_sheet(matrixRows);
    XLSX.utils.book_append_sheet(wb, wsMonthly, `${monthLabel}_${selectedYear}`);

    const yearlyRows = yearlySummary.rows.map((r) => {
      const obj: Record<string, string | number> = { 'Car Model': r.model };
      for (const m of MONTHS) {
        obj[m.short] = r.byMonth[m.value];
      }
      obj['Total Delivered'] = r.delivered;
      obj['Yearly Total'] = r.total;
      return obj;
    });
    const wsYearly = XLSX.utils.json_to_sheet(yearlyRows);
    XLSX.utils.book_append_sheet(wb, wsYearly, `Yearly_${selectedYear}`);

    const ledgerRows = monthlyEntries.map((e) => ({
      'Order Ref': e.orderRef,
      Year: e.year,
      Month: MONTHS[e.month - 1]?.label || e.month,
      Model: e.model,
      Stage: e.stage,
      Quantity: e.quantity,
      Customer: e.customerName || '',
      Advisor: e.advisorName || '',
      'Record Type': e.isDemo ? 'Demo' : 'Actual',
      Remarks: e.remarks || '',
    }));
    const wsLedger = XLSX.utils.json_to_sheet(ledgerRows);
    XLSX.utils.book_append_sheet(wb, wsLedger, 'Order_Ledger');

    XLSX.writeFile(wb, `Proton_Sales_Report_${monthLabel}_${selectedYear}.xlsx`);
  };

  const monthLabel = MONTHS.find((m) => m.value === selectedMonth)?.label || 'December';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[#0A1428]">Sales Report</h1>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowModelModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0A1428] bg-white border border-slate-200/90 hover:bg-[#F7F9FC] rounded-xl shadow-2xs transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Model
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200/90 hover:bg-[#F7F9FC] rounded-xl shadow-2xs transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#C8102E] to-[#B00D28] hover:brightness-110 rounded-xl shadow-[0_4px_12px_-3px_rgba(200,16,46,0.4)] transition-all whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Order
          </button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="surface-card rounded-2xl p-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#EAEFF6] rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('monthly')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
              activeTab === 'monthly'
                ? 'bg-white text-[#0A1428] shadow-xs'
                : 'text-slate-600 hover:text-[#0A1428]'
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('yearly')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
              activeTab === 'yearly'
                ? 'bg-white text-[#0A1428] shadow-xs'
                : 'text-slate-600 hover:text-[#0A1428]'
            }`}
          >
            Yearly
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
              activeTab === 'ledger'
                ? 'bg-white text-[#0A1428] shadow-xs'
                : 'text-slate-600 hover:text-[#0A1428]'
            }`}
          >
            Orders ({monthlyEntries.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab !== 'yearly' && (
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              aria-label="Select Month"
              className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
            >
              {MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          )}
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            aria-label="Select Year"
            className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 font-mono tabular-nums focus:bg-white focus:border-[#0A1428]"
          >
            {[2024, 2025, 2026, 2027, 2028].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <select
            value={filterModel}
            onChange={(e) => setFilterModel(e.target.value)}
            aria-label="Filter by Model"
            className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
          >
            <option value="ALL">All Models</option>
            {salesCarModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <select
            value={filterStage}
            onChange={(e) => setFilterStage(e.target.value)}
            aria-label="Filter by Stage"
            className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
          >
            <option value="ALL">All Stages</option>
            {SALES_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search..."
              className="pl-8 pr-3 py-1.5 text-xs bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg focus:bg-white focus:border-[#0A1428] w-36 sm:w-44"
            />
          </div>
        </div>
      </div>

      {/* Monthly Matrix */}
      {activeTab === 'monthly' && (
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="px-6 py-4 bg-[#F4F6FA]/80 border-b border-slate-200/70 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0A1428]">
              {monthLabel} {selectedYear}
            </h2>
            <span className="text-xs font-mono tabular-nums font-semibold text-[#0A1428] bg-white px-2.5 py-0.5 rounded-md border border-slate-200/80">
              {monthlyMatrix.grandTotal} units
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6FA]/90 border-b border-slate-200/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-6">Model</th>
                  {SALES_STAGES.map((stage) => (
                    <th key={stage} className="py-3 px-4 text-right">
                      {stage}
                    </th>
                  ))}
                  <th className="py-3 px-6 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {monthlyMatrix.rows.map((row) => (
                  <tr key={row.model} className="hover:bg-[#F7F9FC] transition-colors">
                    <td className="py-3.5 px-6 font-semibold text-[#0A1428]">
                      {row.model}
                    </td>
                    {SALES_STAGES.map((stage) => (
                      <td
                        key={stage}
                        className={`py-3.5 px-4 text-right font-mono tabular-nums ${
                          row.stageCounts[stage] > 0
                            ? stage === 'Delivered'
                              ? 'text-emerald-700 font-semibold'
                              : 'text-slate-800'
                            : 'text-slate-300'
                        }`}
                      >
                        {row.stageCounts[stage]}
                      </td>
                    ))}
                    <td className="py-3.5 px-6 text-right font-mono tabular-nums font-semibold text-[#0A1428] bg-[#F4F6FA]/75">
                      {row.rowTotal}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#0A1428] text-white text-sm font-semibold">
                  <td className="py-3.5 px-6">Total</td>
                  {SALES_STAGES.map((stage) => (
                    <td
                      key={stage}
                      className="py-3.5 px-4 text-right font-mono tabular-nums"
                    >
                      {monthlyMatrix.stageTotals[stage]}
                    </td>
                  ))}
                  <td className="py-3.5 px-6 text-right font-mono tabular-nums bg-[#C8102E]">
                    {monthlyMatrix.grandTotal}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Yearly Report */}
      {activeTab === 'yearly' && (
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="px-6 py-4 bg-[#F4F6FA]/80 border-b border-slate-200/70 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0A1428]">{selectedYear}</h2>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              <strong className="text-emerald-700 font-semibold">{yearlySummary.totalDelivered}</strong> delivered · <strong className="text-[#0A1428] font-semibold">{yearlySummary.grandTotal}</strong> total
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6FA]/90 border-b border-slate-200/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Model</th>
                  {MONTHS.map((m) => (
                    <th key={m.value} className="py-3 px-2.5 text-right font-mono">
                      {m.short}
                    </th>
                  ))}
                  <th className="py-3 px-3 text-right">Deliv</th>
                  <th className="py-3 px-4 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {yearlySummary.rows.map((row) => (
                  <tr key={row.model} className="hover:bg-[#F7F9FC] transition-colors">
                    <td className="py-3 px-4 font-semibold text-[#0A1428] whitespace-nowrap">
                      {row.model}
                    </td>
                    {MONTHS.map((m) => (
                      <td
                        key={m.value}
                        className={`py-3 px-2.5 text-right font-mono tabular-nums ${
                          row.byMonth[m.value] > 0
                            ? 'text-slate-900 font-medium'
                            : 'text-slate-300'
                        }`}
                      >
                        {row.byMonth[m.value]}
                      </td>
                    ))}
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      {row.delivered}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#0A1428] bg-[#F4F6FA]/75">
                      {row.total}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#0A1428] text-white text-xs font-semibold">
                  <td className="py-3 px-4">Total</td>
                  {MONTHS.map((m) => (
                    <td
                      key={m.value}
                      className="py-3 px-2.5 text-right font-mono tabular-nums"
                    >
                      {yearlySummary.monthTotals[m.value]}
                    </td>
                  ))}
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {yearlySummary.totalDelivered}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums bg-[#C8102E]">
                    {yearlySummary.grandTotal}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Order Ledger */}
      {activeTab === 'ledger' && (
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6FA]/90 border-b border-slate-200/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-5">Order Ref</th>
                  <th className="py-3 px-4">Model</th>
                  <th className="py-3 px-4">Stage</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Advisor</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {monthlyEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#F7F9FC] transition-colors">
                    <td className="py-3 px-5 font-mono tabular-nums text-xs font-semibold text-[#0A1428]">
                      {entry.orderRef}
                      {entry.isDemo && (
                        <span className="ml-2 text-[11px] font-sans font-normal text-amber-700">
                          Demo
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800">{entry.model}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          entry.stage === 'Delivered'
                            ? 'text-emerald-700'
                            : entry.stage === 'Pending'
                              ? 'text-amber-700'
                              : entry.stage === 'Request' || entry.stage === 'Register'
                                ? 'text-indigo-700'
                                : 'text-slate-600'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            entry.stage === 'Delivered'
                              ? 'bg-emerald-600'
                              : entry.stage === 'Pending'
                                ? 'bg-amber-500'
                                : entry.stage === 'Request' || entry.stage === 'Register'
                                  ? 'bg-indigo-600'
                                  : 'bg-slate-400'
                          }`}
                        />
                        {entry.stage}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {entry.quantity}
                    </td>
                    <td className="py-3 px-4 text-slate-600 text-xs">
                      {entry.customerName || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-500 text-xs">
                      {entry.advisorName || '—'}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(entry)}
                          className="p-1.5 text-slate-400 hover:text-[#0A1428] rounded-lg hover:bg-slate-100"
                          title="Edit"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {(isAdmin || entry.ownerId === user?.uid) && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(entry)}
                            className="p-1.5 text-slate-400 hover:text-[#C8102E] rounded-lg hover:bg-red-50"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {monthlyEntries.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                      No orders for {monthLabel} {selectedYear}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Order Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200/80 rounded-2xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingEntry ? editingEntry.orderRef : 'New Order'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="p-6 space-y-4">
              {feedback && (
                <div
                  className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-50/80 text-emerald-700'
                      : 'bg-red-50/80 text-red-700'
                  }`}
                >
                  {feedback.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              {duplicateMatch && !editingEntry && (
                <div className="p-3 rounded-xl bg-amber-50/80 text-xs text-amber-800 flex items-center justify-between gap-2">
                  <span>Order {duplicateMatch.orderRef} exists.</span>
                  <button
                    type="button"
                    onClick={() => openEditModal(duplicateMatch)}
                    className="px-2.5 py-1 bg-amber-700 text-white rounded-lg font-semibold whitespace-nowrap"
                  >
                    Edit Existing
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Order Ref *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingEntry)}
                    value={orderRef}
                    onChange={(e) => setOrderRef(e.target.value)}
                    placeholder="ORD-2026-1208"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-xl disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Qty *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={entryQty}
                    onChange={(e) => setEntryQty(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Month
                  </label>
                  <select
                    disabled={Boolean(editingEntry)}
                    value={entryMonth}
                    onChange={(e) => setEntryMonth(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-xl disabled:bg-slate-50"
                  >
                    {MONTHS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Year
                  </label>
                  <select
                    disabled={Boolean(editingEntry)}
                    value={entryYear}
                    onChange={(e) => setEntryYear(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-200 rounded-xl disabled:bg-slate-50"
                  >
                    {[2024, 2025, 2026, 2027, 2028].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-600">
                      Model
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowModelModal(true)}
                      className="text-[11px] font-semibold text-[#C8102E] hover:underline whitespace-nowrap"
                    >
                      + New
                    </button>
                  </div>
                  <select
                    value={entryModel}
                    onChange={(e) => setEntryModel(e.target.value as SalesCarModel)}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                  >
                    {salesCarModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Stage
                  </label>
                  <select
                    value={entryStage}
                    onChange={(e) => setEntryStage(e.target.value as SalesStage)}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                  >
                    {SALES_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Customer
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={entryCustomer}
                    onChange={(e) => setEntryCustomer(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Advisor
                  </label>
                  <select
                    value={entryAdvisorId}
                    onChange={(e) => setEntryAdvisorId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl"
                  >
                    {teamMembers.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Remarks
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={entryRemarks}
                  onChange={(e) => setEntryRemarks(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || Boolean(duplicateMatch && !editingEntry)}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingEntry ? 'Update' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Order?"
        description={`Remove ${deleteTarget?.orderRef} (${deleteTarget?.model})?`}
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleDeleteEntry}
        onCancel={() => setDeleteTarget(null)}
      />

      <ManageModelsModal
        open={showModelModal}
        onClose={() => setShowModelModal(false)}
        onModelAdded={
          showModal
            ? (addedName) => setEntryModel(addedName)
            : undefined
        }
      />
    </div>
  );
};
