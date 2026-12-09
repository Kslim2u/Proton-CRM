import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  MessageCircle,
  ArrowRightCircle,
  Edit3,
  Trash2,
  History,
  X,
  CheckCircle2,
  AlertCircle,
  CalendarPlus,
  CalendarX2,
  ExternalLink,
  Check,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from '../lib/firebase';
import {
  completeFollowUpReminder,
  pickActiveFollowUpReminder,
  syncFollowUpToGoogleCalendar,
  unlinkFollowUpCalendarEvent,
} from '../lib/followUpCalendar';
import { useAuth } from '../context/AuthContext';
import { useSalesData } from '../context/SalesDataContext';
import {
  CarModel,
  LEAD_SOURCES,
  LEAD_STATUSES,
  Lead,
  LeadSource,
  LeadStatus,
  MenuId,
  Reminder,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { ManageModelsModal } from './ManageModelsModal';

interface LeadsViewProps {
  onNavigate: (menu: MenuId) => void;
}

function formatWhatsAppUrl(phone: string, customerName: string, model: string): string {
  const digits = phone.replace(/\D/g, '');
  const intl = digits.startsWith('0') ? `60${digits.slice(1)}` : digits;
  const text = encodeURIComponent(
    `Hi ${customerName}, following up regarding the Proton ${model}.`
  );
  return `https://wa.me/${intl}?text=${text}`;
}

export const LeadsView: React.FC<LeadsViewProps> = ({ onNavigate }) => {
  const { user, profile, teamMembers, isAdmin, googleConnected, connectGoogleWorkspace } =
    useAuth();
  const { filteredLeads, filteredReminders, allCarModels, buildVisibleUids } =
    useSalesData();

  const [searchTerm, setSearchTerm] = useState('');
  const [filterModel, setFilterModel] = useState('ALL');
  const [filterSource, setFilterSource] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');

  const [showFormModal, setShowFormModal] = useState(false);
  const [showModelModal, setShowModelModal] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [leadSource, setLeadSource] = useState<LeadSource>('Walk In');
  const [modelInterest, setModelInterest] = useState<CarModel>('S70 RS');
  const [hasTradeIn, setHasTradeIn] = useState(false);
  const [tradeSpec, setTradeSpec] = useState('');
  const [tradeYear, setTradeYear] = useState('');
  const [tradeMileage, setTradeMileage] = useState('');
  const [tradeLoan, setTradeLoan] = useState('');
  const [testDrive, setTestDrive] = useState<'Yes' | 'No'>('No');
  const [occupation, setOccupation] = useState('');
  const [location, setLocation] = useState('');
  const [expectedPurchaseDate, setExpectedPurchaseDate] = useState('');
  const [competitor, setCompetitor] = useState('');
  const [nextFollowUpDate, setNextFollowUpDate] = useState('');
  const [modalFollowUpTime, setModalFollowUpTime] = useState('09:30');
  const [linkCalendarOnSave, setLinkCalendarOnSave] = useState(false);
  const [leadStatus, setLeadStatus] = useState<LeadStatus>('Warm');
  const [remarks, setRemarks] = useState('');
  const [assignedAdvisorId, setAssignedAdvisorId] = useState('');
  const [saving, setSaving] = useState(false);

  const [historyLeadId, setHistoryLeadId] = useState<string | null>(null);
  const historyLead = useMemo(
    () => filteredLeads.find((l) => l.id === historyLeadId) || null,
    [filteredLeads, historyLeadId]
  );
  const [newNote, setNewNote] = useState('');
  const [newFollowDate, setNewFollowDate] = useState('');
  const [drawerFollowUpTime, setDrawerFollowUpTime] = useState('09:30');
  const [drawerReminderMinutes, setDrawerReminderMinutes] = useState(30);
  const [drawerLinkCalendar, setDrawerLinkCalendar] = useState(false);
  const [newNoteStatus, setNewNoteStatus] = useState<LeadStatus>('Warm');
  const [savingNote, setSavingNote] = useState(false);

  const [convertTarget, setConvertTarget] = useState<Lead | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Lead | null>(null);
  const [calendarConfirmAction, setCalendarConfirmAction] = useState<{
    mode: 'update' | 'unlink';
    lead: Lead;
    reminder: Reminder;
    date: string;
    time: string;
    reminderMinutes: number;
    notes?: string;
  } | null>(null);
  const [busyConfirm, setBusyConfirm] = useState(false);
  const [busyCalendarId, setBusyCalendarId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const todayIso = new Date().toISOString().slice(0, 10);

  const leadReminderMap = useMemo(() => {
    const map = new Map<string, Reminder>();
    for (const lead of filteredLeads) {
      const active = pickActiveFollowUpReminder(filteredReminders, 'leads', lead.id);
      if (active) map.set(lead.id, active);
    }
    return map;
  }, [filteredLeads, filteredReminders]);

  const visibleLeads = useMemo(() => {
    return filteredLeads
      .filter((l) => {
        if (filterModel !== 'ALL' && l.modelInterest !== filterModel) return false;
        if (filterSource !== 'ALL' && l.leadSource !== filterSource) return false;
        if (filterStatus !== 'ALL' && l.leadStatus !== filterStatus) return false;
        if (searchTerm.trim()) {
          const q = searchTerm.toLowerCase();
          return (
            l.customerName.toLowerCase().includes(q) ||
            l.phone.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) =>
        (a.nextFollowUpDate || '9999').localeCompare(b.nextFollowUpDate || '9999')
      );
  }, [filteredLeads, filterModel, filterSource, filterStatus, searchTerm]);

  const openCreateModal = () => {
    setEditingLead(null);
    setCustomerName('');
    setPhone('');
    setLeadSource('Walk In');
    setModelInterest('S70 RS');
    setHasTradeIn(false);
    setTradeSpec('');
    setTradeYear('');
    setTradeMileage('');
    setTradeLoan('');
    setTestDrive('No');
    setOccupation('');
    setLocation('');
    setExpectedPurchaseDate('');
    setCompetitor('');
    setNextFollowUpDate(todayIso);
    setModalFollowUpTime('09:30');
    setLinkCalendarOnSave(googleConnected);
    setLeadStatus('Warm');
    setRemarks('');
    setAssignedAdvisorId(user?.uid || '');
    setShowFormModal(true);
  };

  const openEditModal = (lead: Lead) => {
    const existingReminder = leadReminderMap.get(lead.id);
    setEditingLead(lead);
    setCustomerName(lead.customerName);
    setPhone(lead.phone);
    setLeadSource(lead.leadSource);
    setModelInterest(lead.modelInterest);
    setHasTradeIn(Boolean(lead.tradeIn?.hasTradeIn));
    setTradeSpec(lead.tradeIn?.specification || '');
    setTradeYear(lead.tradeIn?.year || '');
    setTradeMileage(lead.tradeIn?.mileage || '');
    setTradeLoan(lead.tradeIn?.outstandingLoan || '');
    setTestDrive(lead.testDrive);
    setOccupation(lead.occupation || '');
    setLocation(lead.location || '');
    setExpectedPurchaseDate(lead.expectedPurchaseDate || '');
    setCompetitor(lead.competitor || '');
    setNextFollowUpDate(lead.nextFollowUpDate || '');
    setModalFollowUpTime('09:30');
    setLinkCalendarOnSave(
      Boolean(
        existingReminder &&
          existingReminder.status !== 'Completed' &&
          existingReminder.googleCalendarEventId
      )
    );
    setLeadStatus(lead.leadStatus);
    setRemarks(lead.remarks || '');
    setAssignedAdvisorId(lead.assignedAdvisorId);
    setShowFormModal(true);
  };

  const executeCalendarSyncForLead = async (params: {
    lead: Lead;
    date: string;
    time: string;
    reminderMinutes: number;
    notes?: string;
    existingReminder?: Reminder | null;
  }) => {
    if (!user) return;
    setBusyCalendarId(params.lead.id);
    setFeedback(null);
    try {
      if (!googleConnected) {
        await connectGoogleWorkspace();
      }
      const res = await syncFollowUpToGoogleCalendar({
        kind: 'Lead Follow Up',
        targetId: params.lead.id,
        targetCollection: 'leads',
        customerName: params.lead.customerName,
        phone: params.lead.phone,
        model: params.lead.modelInterest,
        nextFollowUpDate: params.date,
        followUpTime: params.time,
        reminderMinutes: params.reminderMinutes,
        notes: params.notes ?? params.lead.remarks,
        assignedAdvisorId: params.lead.assignedAdvisorId,
        ownerId: user.uid,
        visibleToUids: buildVisibleUids(params.lead.assignedAdvisorId),
        isDemo: params.lead.isDemo,
        existingReminder: params.existingReminder,
      });
      setFeedback({
        type: 'ok',
        text: res.updatedExisting
          ? `Calendar updated for ${params.lead.customerName}.`
          : `Synced ${params.lead.customerName} to Calendar.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Calendar sync failed.',
      });
    } finally {
      setBusyCalendarId(null);
    }
  };

  const handleRequestCalendarSync = async (
    lead: Lead,
    date: string,
    time = '09:30',
    reminderMinutes = 30,
    notes?: string
  ) => {
    if (!date) {
      setFeedback({ type: 'err', text: 'Set Follow-Up Date first.' });
      return;
    }
    const existing = leadReminderMap.get(lead.id) || null;
    if (
      existing &&
      existing.status !== 'Completed' &&
      existing.googleCalendarEventId
    ) {
      setCalendarConfirmAction({
        mode: 'update',
        lead,
        reminder: existing,
        date,
        time,
        reminderMinutes,
        notes,
      });
      return;
    }

    await executeCalendarSyncForLead({
      lead,
      date,
      time,
      reminderMinutes,
      notes,
      existingReminder: existing,
    });
  };

  const handleConfirmCalendarAction = async () => {
    if (!calendarConfirmAction) return;
    setBusyConfirm(true);
    try {
      if (calendarConfirmAction.mode === 'unlink') {
        if (!googleConnected) {
          await connectGoogleWorkspace();
        }
        await unlinkFollowUpCalendarEvent(calendarConfirmAction.reminder);
        setFeedback({
          type: 'ok',
          text: `Removed calendar event for ${calendarConfirmAction.lead.customerName}.`,
        });
      } else {
        await executeCalendarSyncForLead({
          lead: calendarConfirmAction.lead,
          date: calendarConfirmAction.date,
          time: calendarConfirmAction.time,
          reminderMinutes: calendarConfirmAction.reminderMinutes,
          notes: calendarConfirmAction.notes,
          existingReminder: calendarConfirmAction.reminder,
        });
      }
      setCalendarConfirmAction(null);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Calendar error.',
      });
    } finally {
      setBusyConfirm(false);
    }
  };

  const handleMarkReminderDone = async (lead: Lead, reminder: Reminder) => {
    setBusyCalendarId(lead.id);
    setFeedback(null);
    try {
      await completeFollowUpReminder(reminder);
      setFeedback({ type: 'ok', text: `Reminder done for ${lead.customerName}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to complete.',
      });
    } finally {
      setBusyCalendarId(null);
    }
  };

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setFeedback(null);

    const advisorId = assignedAdvisorId || user.uid;
    const advisorName =
      teamMembers.find((m) => m.uid === advisorId)?.displayName ||
      profile?.displayName ||
      'Advisor';

    const payload = {
      customerName: customerName.trim().slice(0, 120),
      phone: phone.trim().slice(0, 30),
      leadSource,
      modelInterest,
      tradeIn: {
        hasTradeIn,
        specification: hasTradeIn ? tradeSpec.trim().slice(0, 120) : '',
        year: hasTradeIn ? tradeYear.trim().slice(0, 10) : '',
        mileage: hasTradeIn ? tradeMileage.trim().slice(0, 30) : '',
        outstandingLoan: hasTradeIn ? tradeLoan.trim().slice(0, 40) : '',
      },
      testDrive,
      occupation: occupation.trim().slice(0, 100),
      location: location.trim().slice(0, 150),
      expectedPurchaseDate: expectedPurchaseDate.slice(0, 20),
      competitor: competitor.trim().slice(0, 100),
      nextFollowUpDate: nextFollowUpDate.slice(0, 20),
      leadStatus,
      remarks: remarks.trim().slice(0, 1000),
      assignedAdvisorId: advisorId,
      assignedAdvisorName: advisorName.slice(0, 100),
      visibleToUids: buildVisibleUids(advisorId),
    };

    try {
      let savedLeadId = editingLead?.id || '';
      if (editingLead) {
        await updateDoc(doc(db, 'leads', editingLead.id), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
      } else {
        const ref = await addDoc(collection(db, 'leads'), {
          ...payload,
          followUpHistory: [],
          convertedBookingId: '',
          ownerId: user.uid,
          isDemo: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        savedLeadId = ref.id;
      }

      setShowFormModal(false);

      if (linkCalendarOnSave && payload.nextFollowUpDate && savedLeadId) {
        const savedLeadObj: Lead = {
          ...(editingLead || {
            id: savedLeadId,
            followUpHistory: [],
            convertedBookingId: '',
            ownerId: user.uid,
            isDemo: false,
          }),
          ...payload,
          id: savedLeadId,
        };
        await handleRequestCalendarSync(
          savedLeadObj,
          payload.nextFollowUpDate,
          modalFollowUpTime,
          30,
          payload.remarks
        );
      }
    } catch (err) {
      handleFirestoreError(
        err,
        editingLead ? OperationType.UPDATE : OperationType.CREATE,
        'leads'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAddFollowUpNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!historyLead || !newNote.trim()) return;
    setSavingNote(true);
    const effectiveFollowDate = newFollowDate || historyLead.nextFollowUpDate || todayIso;
    try {
      const updatedHistory = [
        {
          date: new Date().toISOString().slice(0, 10),
          note: newNote.trim().slice(0, 400),
          byName: profile?.displayName || user?.email || 'Advisor',
        },
        ...(historyLead.followUpHistory || []),
      ].slice(0, 30);

      await updateDoc(doc(db, 'leads', historyLead.id), {
        followUpHistory: updatedHistory,
        nextFollowUpDate: effectiveFollowDate,
        leadStatus: newNoteStatus,
        updatedAt: serverTimestamp(),
      });
      const noteText = newNote.trim();
      setNewNote('');
      setFeedback({ type: 'ok', text: 'Note logged.' });

      if (drawerLinkCalendar && effectiveFollowDate) {
        await handleRequestCalendarSync(
          {
            ...historyLead,
            nextFollowUpDate: effectiveFollowDate,
            leadStatus: newNoteStatus,
          },
          effectiveFollowDate,
          drawerFollowUpTime,
          drawerReminderMinutes,
          noteText
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `leads/${historyLead.id}`);
    } finally {
      setSavingNote(false);
    }
  };

  const handleConfirmConvertLead = async () => {
    if (!convertTarget || !user) return;
    if (convertTarget.convertedBookingId) {
      setConvertTarget(null);
      return;
    }

    setBusyConfirm(true);
    setFeedback(null);

    try {
      const batch = writeBatch(db);
      const newBookingRef = doc(collection(db, 'bookings'));
      const tradeInSummary = convertTarget.tradeIn?.hasTradeIn
        ? `${convertTarget.tradeIn.specification} (${convertTarget.tradeIn.year || 'N/A'}) · Loan ${convertTarget.tradeIn.outstandingLoan || 'RM 0'}`
        : 'None';

      batch.set(newBookingRef, {
        leadId: convertTarget.id,
        customerName: convertTarget.customerName,
        phone: convertTarget.phone,
        carModel: convertTarget.modelInterest,
        carNumber: 'Pending',
        tradeIn: tradeInSummary.slice(0, 250),
        pendingDocuments: {
          documentCollection: 'Pending',
          documentVerification: 'Pending',
          agreementSigning: 'Pending',
          date: todayIso,
          remarks: convertTarget.remarks || '',
        },
        requestStock: { status: 'Pending', date: '', remarks: '' },
        louDate: { status: 'Pending', date: '', remarks: '' },
        allocation: { status: 'Pending', date: '', chassisNo: '', remarks: '' },
        preDelivery: {
          pdc: false,
          freeGift: false,
          ucm: false,
          tinted: false,
          date: '',
          remarks: '',
        },
        delivery: {
          status: 'Pending',
          deliveryDate: '',
          completedDetails: '',
          remarks: '',
        },
        nextFollowUpDate: convertTarget.nextFollowUpDate || todayIso,
        currentStage: 'Pending Documents',
        assignedAdvisorId: convertTarget.assignedAdvisorId,
        assignedAdvisorName: convertTarget.assignedAdvisorName || '',
        ownerId: user.uid,
        visibleToUids: buildVisibleUids(convertTarget.assignedAdvisorId),
        isDemo: convertTarget.isDemo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'leads', convertTarget.id), {
        convertedBookingId: newBookingRef.id,
        leadStatus: 'Hot',
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setConvertTarget(null);
      setFeedback({
        type: 'ok',
        text: `Converted ${convertTarget.customerName} to Booking.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `leads/${convertTarget.id}`);
    } finally {
      setBusyConfirm(false);
    }
  };

  const handleConfirmDeleteLead = async () => {
    if (!deleteTarget) return;
    setBusyConfirm(true);
    try {
      await deleteDoc(doc(db, 'leads', deleteTarget.id));
      if (historyLeadId === deleteTarget.id) setHistoryLeadId(null);
      setDeleteTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `leads/${deleteTarget.id}`);
    } finally {
      setBusyConfirm(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[#0A1428]">Leads</h1>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#C8102E] to-[#B00D28] hover:brightness-110 rounded-xl shadow-[0_4px_12px_-3px_rgba(200,16,46,0.4)] transition-all whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          New Lead
        </button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50/90 text-emerald-700 border border-emerald-200/70'
              : 'bg-red-50/90 text-red-700 border border-red-200/70'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          {feedback.type === 'ok' && feedback.text.includes('Converted') && (
            <button
              type="button"
              onClick={() => onNavigate('bookings')}
              className="font-semibold underline whitespace-nowrap"
            >
              Bookings
            </button>
          )}
        </div>
      )}

      {/* Search & Filters */}
      <div className="surface-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search name or phone..."
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-[#F4F6FA]/70 border border-slate-200/90 rounded-xl focus:bg-white focus:border-[#0A1428]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterModel}
            onChange={(e) => setFilterModel(e.target.value)}
            className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
          >
            <option value="ALL">All Models</option>
            {allCarModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={filterSource}
            onChange={(e) => setFilterSource(e.target.value)}
            className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
          >
            <option value="ALL">All Sources</option>
            {LEAD_SOURCES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
          >
            <option value="ALL">All Status</option>
            {LEAD_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div
          className={`${
            historyLead ? 'lg:col-span-8' : 'lg:col-span-12'
          } surface-card rounded-2xl overflow-hidden`}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6FA]/90 border-b border-slate-200/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-5">Lead</th>
                  <th className="py-3 px-4">Model</th>
                  <th className="py-3 px-4">Trade / TD</th>
                  <th className="py-3 px-4">Follow-Up</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {visibleLeads.map((lead) => {
                  const isDue =
                    lead.nextFollowUpDate &&
                    lead.nextFollowUpDate <= todayIso &&
                    !lead.convertedBookingId;
                  const isRowActive = historyLeadId === lead.id;
                  return (
                    <tr
                      key={lead.id}
                      className={`transition-colors ${
                        isRowActive
                          ? 'bg-[#FAFBFD] shadow-[inset_3px_0_0_#0A1428]'
                          : 'hover:bg-[#F7F9FC]'
                      }`}
                    >
                      <td className="py-3.5 px-5">
                        <div className="font-semibold text-[#0A1428]">
                          {lead.customerName}
                          {lead.isDemo && (
                            <span className="ml-2 text-[11px] font-normal text-amber-700">
                              Demo
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                          {lead.phone}
                          {lead.location ? ` · ${lead.location}` : ''}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-slate-900">
                          {lead.modelInterest}
                        </div>
                        <div className="text-xs text-slate-400">{lead.leadSource}</div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500">
                        <div>TD: {lead.testDrive}</div>
                        <div className="truncate max-w-[140px]">
                          {lead.tradeIn?.hasTradeIn
                            ? lead.tradeIn.specification || 'Trade-In'
                            : '—'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {(() => {
                          const reminder = leadReminderMap.get(lead.id);
                          const isBusy = busyCalendarId === lead.id;
                          const hasActiveCalLink = Boolean(
                            reminder &&
                              reminder.status !== 'Completed' &&
                              reminder.googleCalendarHtmlLink
                          );
                          const needsResync = Boolean(
                            hasActiveCalLink &&
                              lead.nextFollowUpDate &&
                              reminder?.dueDate !== lead.nextFollowUpDate
                          );

                          return (
                            <div className="space-y-0.5">
                              <div
                                className={`font-mono tabular-nums text-xs ${
                                  isDue
                                    ? 'font-semibold text-[#C8102E]'
                                    : 'text-slate-700'
                                }`}
                              >
                                {lead.nextFollowUpDate || '—'}
                              </div>
                              {reminder?.status === 'Completed' ? (
                                <div className="text-[11px] font-medium text-emerald-700">
                                  Done
                                </div>
                              ) : hasActiveCalLink && reminder?.googleCalendarHtmlLink ? (
                                <div className="flex items-center gap-2">
                                  <a
                                    href={reminder.googleCalendarHtmlLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-[#0A1428] whitespace-nowrap"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    Calendar
                                  </a>
                                  {needsResync && lead.nextFollowUpDate && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        handleRequestCalendarSync(
                                          lead,
                                          lead.nextFollowUpDate || ''
                                        )
                                      }
                                      className="text-[11px] font-semibold text-amber-700 hover:underline whitespace-nowrap disabled:opacity-50"
                                    >
                                      {isBusy ? '...' : 'Update'}
                                    </button>
                                  )}
                                </div>
                              ) : (
                                lead.nextFollowUpDate &&
                                !lead.convertedBookingId && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      handleRequestCalendarSync(
                                        lead,
                                        lead.nextFollowUpDate || ''
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#0A1428] whitespace-nowrap disabled:opacity-50"
                                  >
                                    <CalendarPlus className="w-3 h-3" />
                                    {isBusy ? '...' : 'Sync'}
                                  </button>
                                )
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                            lead.leadStatus === 'Hot'
                              ? 'text-[#C8102E]'
                              : lead.leadStatus === 'Warm'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              lead.leadStatus === 'Hot'
                                ? 'bg-[#C8102E]'
                                : lead.leadStatus === 'Warm'
                                  ? 'bg-amber-600'
                                  : 'bg-slate-400'
                            }`}
                          />
                          {lead.leadStatus}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <a
                            href={formatWhatsAppUrl(
                              lead.phone,
                              lead.customerName,
                              lead.modelInterest
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-lg"
                            title="WhatsApp"
                          >
                            <MessageCircle className="w-4 h-4" />
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setHistoryLeadId(lead.id);
                              setNewFollowDate(lead.nextFollowUpDate || todayIso);
                              setNewNoteStatus(lead.leadStatus);
                            }}
                            className="p-1.5 text-slate-500 hover:text-[#0A1428] hover:bg-slate-100 rounded-lg"
                            title="Follow-up notes"
                          >
                            <History className="w-4 h-4" />
                          </button>
                          {!lead.convertedBookingId ? (
                            <button
                              type="button"
                              onClick={() => setConvertTarget(lead)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <ArrowRightCircle className="w-3 h-3" />
                              Book
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onNavigate('bookings')}
                              className="px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:underline whitespace-nowrap"
                            >
                              Booked
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(lead)}
                            className="p-1.5 text-slate-400 hover:text-[#0A1428] hover:bg-slate-100 rounded-lg"
                            title="Edit"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {(isAdmin || lead.ownerId === user?.uid) && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(lead)}
                              className="p-1.5 text-slate-400 hover:text-[#C8102E] hover:bg-red-50 rounded-lg"
                              title="Delete"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {visibleLeads.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                      No leads found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Follow-Up Drawer */}
        {historyLead && (
          <div className="lg:col-span-4 surface-card rounded-2xl p-5 space-y-5">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200/70">
              <div>
                <h3 className="text-base font-semibold text-[#0A1428]">
                  {historyLead.customerName}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {historyLead.modelInterest}
                  {historyLead.occupation ? ` · ${historyLead.occupation}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryLeadId(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const reminder = leadReminderMap.get(historyLead.id);
              const targetDate = newFollowDate || historyLead.nextFollowUpDate || '';
              const isBusy = busyCalendarId === historyLead.id;
              const isLinked = Boolean(
                reminder &&
                  reminder.status !== 'Completed' &&
                  reminder.googleCalendarHtmlLink
              );

              return (
                <div className="space-y-2.5 pb-4 border-b border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      Calendar Reminder
                    </span>
                    {isLinked && reminder?.googleCalendarHtmlLink && (
                      <a
                        href={reminder.googleCalendarHtmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-[#0A1428] whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open
                      </a>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="time"
                      value={drawerFollowUpTime}
                      onChange={(e) => setDrawerFollowUpTime(e.target.value)}
                      aria-label="Reminder time"
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                    />
                    <select
                      value={drawerReminderMinutes}
                      onChange={(e) => setDrawerReminderMinutes(Number(e.target.value))}
                      aria-label="Alert lead time"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                    >
                      <option value={15}>15m</option>
                      <option value={30}>30m</option>
                      <option value={60}>1h</option>
                      <option value={1440}>1d</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy || !targetDate}
                      onClick={() =>
                        handleRequestCalendarSync(
                          historyLead,
                          targetDate,
                          drawerFollowUpTime,
                          drawerReminderMinutes,
                          newNote.trim() || historyLead.remarks
                        )
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-lg whitespace-nowrap disabled:opacity-50"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                      {isBusy ? '...' : isLinked ? 'Update' : 'Sync'}
                    </button>

                    {isLinked && reminder && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleMarkReminderDone(historyLead, reminder)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 border border-slate-200 hover:bg-emerald-50 rounded-lg whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Done
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            setCalendarConfirmAction({
                              mode: 'unlink',
                              lead: historyLead,
                              reminder,
                              date: targetDate,
                              time: drawerFollowUpTime,
                              reminderMinutes: drawerReminderMinutes,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#C8102E] border border-slate-200 hover:bg-red-50 rounded-lg whitespace-nowrap"
                        >
                          <CalendarX2 className="w-3.5 h-3.5" />
                          Unlink
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })()}

            <form onSubmit={handleAddFollowUpNote} className="space-y-3">
              <textarea
                rows={2}
                required
                maxLength={400}
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Add follow-up note..."
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:border-[#0A1428]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={newFollowDate}
                  onChange={(e) => setNewFollowDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
                />
                <select
                  value={newNoteStatus}
                  onChange={(e) => setNewNoteStatus(e.target.value as LeadStatus)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {LEAD_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={drawerLinkCalendar}
                  onChange={(e) => setDrawerLinkCalendar(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Sync to Google Calendar
              </label>
              <button
                type="submit"
                disabled={savingNote}
                className="w-full py-2 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl"
              >
                {savingNote ? 'Saving...' : 'Add Note'}
              </button>
            </form>

              <div className="pt-3 border-t border-slate-200/70 space-y-2.5 max-h-64 overflow-y-auto">
              {(historyLead.followUpHistory || []).map((entry, idx) => (
                <div key={idx} className="text-xs space-y-1 p-2.5 rounded-xl bg-[#F4F6FA]/80">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                    <span>{entry.date}</span>
                    <span className="font-sans font-medium text-slate-600">{entry.byName}</span>
                  </div>
                  <p className="text-[#0A1428]">{entry.note}</p>
                </div>
              ))}
              {(historyLead.followUpHistory || []).length === 0 && (
                <p className="text-xs text-slate-400">No notes yet.</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Create / Edit Lead Modal */}
      {showFormModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl bg-white border border-slate-200/80 rounded-2xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingLead ? 'Edit Lead' : 'New Lead'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveLead}
              className="p-6 space-y-4 max-h-[82vh] overflow-y-auto"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Phone *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0123456789"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Source *
                  </label>
                  <select
                    value={leadSource}
                    onChange={(e) => setLeadSource(e.target.value as LeadSource)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {LEAD_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-600">
                      Model *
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
                    value={modelInterest}
                    onChange={(e) => setModelInterest(e.target.value as CarModel)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {allCarModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Test Drive *
                  </label>
                  <select
                    value={testDrive}
                    onChange={(e) => setTestDrive(e.target.value as 'Yes' | 'No')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="No">No</option>
                    <option value="Yes">Yes</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Status *
                  </label>
                  <select
                    value={leadStatus}
                    onChange={(e) => setLeadStatus(e.target.value as LeadStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {LEAD_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Occupation
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={occupation}
                    onChange={(e) => setOccupation(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    maxLength={150}
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Acquired Date
                  </label>
                  <input
                    type="date"
                    value={expectedPurchaseDate}
                    onChange={(e) => setExpectedPurchaseDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Competitor
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={competitor}
                    onChange={(e) => setCompetitor(e.target.value)}
                    placeholder="City / Ativa"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Next Follow-Up
                  </label>
                  <input
                    type="date"
                    value={nextFollowUpDate}
                    onChange={(e) => setNextFollowUpDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#F4F6FA] flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={linkCalendarOnSave}
                    onChange={(e) => setLinkCalendarOnSave(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Sync Follow-Up to Google Calendar
                </label>
                {linkCalendarOnSave && (
                  <input
                    type="time"
                    value={modalFollowUpTime}
                    onChange={(e) => setModalFollowUpTime(e.target.value)}
                    className="px-2.5 py-1 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-[#F4F6FA] space-y-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasTradeIn}
                    onChange={(e) => setHasTradeIn(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Trade-In Vehicle
                </label>
                {hasTradeIn && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <input
                      type="text"
                      maxLength={120}
                      value={tradeSpec}
                      onChange={(e) => setTradeSpec(e.target.value)}
                      placeholder="Model / Spec"
                      className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                    <input
                      type="text"
                      maxLength={10}
                      value={tradeYear}
                      onChange={(e) => setTradeYear(e.target.value)}
                      placeholder="Year"
                      className="px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                    />
                    <input
                      type="text"
                      maxLength={30}
                      value={tradeMileage}
                      onChange={(e) => setTradeMileage(e.target.value)}
                      placeholder="Mileage"
                      className="px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                    />
                    <input
                      type="text"
                      maxLength={40}
                      value={tradeLoan}
                      onChange={(e) => setTradeLoan(e.target.value)}
                      placeholder="Loan (RM)"
                      className="px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Remarks
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingLead ? 'Update' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(convertTarget)}
        title="Convert to Booking?"
        description={`Create booking for ${convertTarget?.customerName} (${convertTarget?.modelInterest})?`}
        confirmLabel="Convert"
        destructive={false}
        loading={busyConfirm}
        onConfirm={handleConfirmConvertLead}
        onCancel={() => setConvertTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Lead?"
        description={`Remove ${deleteTarget?.customerName}?`}
        confirmLabel="Delete"
        loading={busyConfirm}
        onConfirm={handleConfirmDeleteLead}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(calendarConfirmAction)}
        title={
          calendarConfirmAction?.mode === 'unlink'
            ? 'Unlink Calendar Event?'
            : 'Update Calendar Event?'
        }
        description={
          calendarConfirmAction?.mode === 'unlink'
            ? `Remove event for ${calendarConfirmAction?.lead.customerName}?`
            : `Update event for ${calendarConfirmAction?.lead.customerName} to ${calendarConfirmAction?.date}?`
        }
        confirmLabel={calendarConfirmAction?.mode === 'unlink' ? 'Remove' : 'Update'}
        destructive={calendarConfirmAction?.mode === 'unlink'}
        loading={busyConfirm}
        onConfirm={handleConfirmCalendarAction}
        onCancel={() => setCalendarConfirmAction(null)}
      />

      <ManageModelsModal
        open={showModelModal}
        onClose={() => setShowModelModal(false)}
        onModelAdded={(addedName) => setModelInterest(addedName)}
      />
    </div>
  );
};
