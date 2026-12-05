import React, { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { db, OperationType, handleFirestoreError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useSalesData } from '../context/SalesDataContext';
import { TradeInRecord } from '../types';
import { ConfirmDialog } from './ConfirmDialog';

const PLATFORM_SUGGESTIONS = ['Carsome', 'Carro', 'MyTukar', 'Mudah', 'Direct'] as const;

function formatRm(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(num).toLocaleString('en-MY', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-RM ${abs}` : `RM ${abs}`;
}

export const TradeInView: React.FC = () => {
  const { user, profile, isAdmin, isManager } = useAuth();
  const { filteredTradeIns, buildVisibleUids } = useSalesData();

  const [searchTerm, setSearchTerm] = useState('');
  const [filterPlatform, setFilterPlatform] = useState<string>('ALL');

  const [showModal, setShowModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<TradeInRecord | null>(null);
  const [model, setModel] = useState('');
  const [spec, setSpec] = useState('');
  const [year, setYear] = useState('');
  const [platform, setPlatform] = useState('');
  const [offerPrice, setOfferPrice] = useState('');
  const [profit, setProfit] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<TradeInRecord | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const platformOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of filteredTradeIns) {
      const p = item.platform?.trim();
      if (p && !seen.has(p.toLowerCase())) {
        seen.add(p.toLowerCase());
        list.push(p);
      }
    }
    return list.sort((a, b) => a.localeCompare(b));
  }, [filteredTradeIns]);

  const visibleTradeIns = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return filteredTradeIns
      .filter((item) => {
        if (
          filterPlatform !== 'ALL' &&
          item.platform.trim().toLowerCase() !== filterPlatform.toLowerCase()
        ) {
          return false;
        }
        if (q) {
          const hay = `${item.model} ${item.spec} ${item.year} ${item.platform}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aTime = a.createdAt?.toMillis?.() ?? 0;
        const bTime = b.createdAt?.toMillis?.() ?? 0;
        return bTime - aTime;
      });
  }, [filteredTradeIns, filterPlatform, searchTerm]);

  const summary = useMemo(() => {
    let totalOffer = 0;
    let totalProfit = 0;
    for (const item of visibleTradeIns) {
      totalOffer += Number(item.offerPrice) || 0;
      totalProfit += Number(item.profit) || 0;
    }
    return {
      count: visibleTradeIns.length,
      totalOffer,
      totalProfit,
    };
  }, [visibleTradeIns]);

  const openCreateModal = () => {
    setEditingRecord(null);
    setModel('');
    setSpec('');
    setYear('');
    setPlatform('');
    setOfferPrice('');
    setProfit('');
    setModalError(null);
    setFeedback(null);
    setShowModal(true);
  };

  const openEditModal = (record: TradeInRecord) => {
    setEditingRecord(record);
    setModel(record.model);
    setSpec(record.spec);
    setYear(record.year);
    setPlatform(record.platform);
    setOfferPrice(String(record.offerPrice));
    setProfit(String(record.profit));
    setModalError(null);
    setFeedback(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const cleanModel = model.trim().slice(0, 80);
    const cleanSpec = spec.trim().slice(0, 120);
    const cleanYear = year.trim().slice(0, 10);
    const cleanPlatform = platform.trim().slice(0, 80);
    const parsedOffer = offerPrice.trim() === '' ? Number.NaN : Number(offerPrice);
    const parsedProfit = profit.trim() === '' ? Number.NaN : Number(profit);

    if (!cleanModel || !cleanSpec || cleanYear.length < 2 || !cleanPlatform) {
      setModalError('Complete all required fields (Year must be at least 2 characters).');
      return;
    }
    if (!Number.isFinite(parsedOffer) || parsedOffer < 0 || parsedOffer > 10000000) {
      setModalError('Enter a valid Offer Price (0 or higher).');
      return;
    }
    if (
      !Number.isFinite(parsedProfit) ||
      parsedProfit < -10000000 ||
      parsedProfit > 10000000
    ) {
      setModalError('Enter a valid Profit amount.');
      return;
    }

    setSaving(true);
    setModalError(null);
    setFeedback(null);
    const advisorId = editingRecord?.assignedAdvisorId || user.uid;
    const advisorName = (
      editingRecord?.assignedAdvisorName ||
      profile?.displayName ||
      user.email ||
      'Advisor'
    ).slice(0, 100);
    const visibleToUids = buildVisibleUids(advisorId);

    const payload = {
      model: cleanModel,
      spec: cleanSpec,
      year: cleanYear,
      platform: cleanPlatform,
      offerPrice: Math.round(parsedOffer * 100) / 100,
      profit: Math.round(parsedProfit * 100) / 100,
      assignedAdvisorId: advisorId,
      assignedAdvisorName: advisorName,
      visibleToUids,
    };

    try {
      if (editingRecord) {
        await updateDoc(doc(db, 'tradeIns', editingRecord.id), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        setFeedback({ type: 'ok', text: `${cleanModel} updated.` });
      } else {
        await addDoc(collection(db, 'tradeIns'), {
          ...payload,
          ownerId: user.uid,
          isDemo: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setFeedback({ type: 'ok', text: `${cleanModel} added.` });
      }
      setShowModal(false);
    } catch (err) {
      handleFirestoreError(
        err,
        editingRecord ? OperationType.UPDATE : OperationType.CREATE,
        'tradeIns'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyDelete(true);
    try {
      await deleteDoc(doc(db, 'tradeIns', deleteTarget.id));
      setDeleteTarget(null);
      setFeedback({ type: 'ok', text: 'Trade-in record removed.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `tradeIns/${deleteTarget.id}`);
    } finally {
      setBusyDelete(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[#0A1428]">Trade In</h1>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#C8102E] to-[#B00D28] hover:brightness-110 rounded-xl shadow-[0_4px_12px_-3px_rgba(200,16,46,0.4)] transition-all whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New Trade In
        </button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 ${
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

      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="surface-card rounded-2xl px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Units</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#0A1428]">
            {summary.count}
          </div>
        </div>
        <div className="surface-card rounded-2xl px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Total Offer</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#0A1428]">
            {formatRm(summary.totalOffer)}
          </div>
        </div>
        <div className="surface-card rounded-2xl px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Total Profit</div>
          <div
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              summary.totalProfit < 0 ? 'text-[#C8102E]' : 'text-emerald-700'
            }`}
          >
            {formatRm(summary.totalProfit)}
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="surface-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search model, spec, or platform..."
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-[#F4F6FA]/70 border border-slate-200/90 rounded-xl focus:bg-white focus:border-[#0A1428]"
          />
        </div>

        <select
          value={filterPlatform}
          onChange={(e) => setFilterPlatform(e.target.value)}
          className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
        >
          <option value="ALL">All Platforms</option>
          {platformOptions.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>

      {/* Trade-In Table */}
      <div className="surface-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F6FA]/90 border-b border-slate-200/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-5">Model</th>
                <th className="py-3 px-4">Spec</th>
                <th className="py-3 px-4">Year</th>
                <th className="py-3 px-4">Platform</th>
                <th className="py-3 px-4 text-right">Offer Price</th>
                <th className="py-3 px-4 text-right">Profit</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {visibleTradeIns.map((item) => (
                <tr key={item.id} className="hover:bg-[#F7F9FC] transition-colors">
                  <td className="py-3.5 px-5 font-semibold text-[#0A1428]">
                    {item.model}
                    {item.isDemo && (
                      <span className="ml-2 text-[11px] font-normal text-amber-700">
                        Demo
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-slate-700">{item.spec}</td>
                  <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-600">
                    {item.year}
                  </td>
                  <td className="py-3.5 px-4 text-slate-700">{item.platform}</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900">
                    {formatRm(item.offerPrice)}
                  </td>
                  <td
                    className={`py-3.5 px-4 text-right font-mono tabular-nums font-semibold ${
                      item.profit < 0 ? 'text-[#C8102E]' : 'text-emerald-700'
                    }`}
                  >
                    {formatRm(item.profit)}
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <div className="inline-flex items-center gap-1">
                      {(isAdmin ||
                        isManager ||
                        item.ownerId === user?.uid ||
                        item.assignedAdvisorId === user?.uid) && (
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="p-1.5 text-slate-400 hover:text-[#0A1428] hover:bg-slate-100 rounded-lg"
                          title="Edit"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}
                      {(isAdmin || item.ownerId === user?.uid) && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="p-1.5 text-slate-400 hover:text-[#C8102E] hover:bg-red-50 rounded-lg"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {visibleTradeIns.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center space-y-3">
                    <p className="text-xs text-slate-400">No trade-in records yet.</p>
                    <button
                      type="button"
                      onClick={openCreateModal}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Trade In
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Trade-In Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200/80 rounded-2xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingRecord ? 'Edit Trade In' : 'New Trade In'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {modalError && (
                <div className="px-3.5 py-2.5 rounded-xl text-xs bg-red-50 text-red-700 border border-red-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Model *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="Honda City"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Spec *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={spec}
                    onChange={(e) => setSpec(e.target.value)}
                    placeholder="1.5 V"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Year *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={10}
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    placeholder="2019"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Platform *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    list="tradein-platform-options"
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value)}
                    placeholder="Carsome"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                  <datalist id="tradein-platform-options">
                    {PLATFORM_SUGGESTIONS.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Offer Price (RM) *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={10000000}
                    step="any"
                    value={offerPrice}
                    onChange={(e) => setOfferPrice(e.target.value)}
                    placeholder="44500"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Profit (RM) *
                  </label>
                  <input
                    type="number"
                    required
                    min={-10000000}
                    max={10000000}
                    step="any"
                    value={profit}
                    onChange={(e) => setProfit(e.target.value)}
                    placeholder="2800"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-xl"
                  />
                </div>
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
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingRecord ? 'Update' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Trade In?"
        description={`Remove ${deleteTarget?.model} (${deleteTarget?.year})?`}
        confirmLabel="Delete"
        loading={busyDelete}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
