import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Bell,
  CheckCircle2,
  Clock,
  Trash2,
  X,
  Check,
  CalendarPlus,
  CalendarX2,
  ExternalLink,
  AlertCircle,
  ShieldCheck,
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
  BOOKING_STAGES,
  Booking,
  BookingStage,
  CarModel,
  DocumentVerificationStatus,
  MenuId,
  Reminder,
  StepStatus,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { ManageModelsModal } from './ManageModelsModal';

const STEP_STATUS_OPTIONS: StepStatus[] = ['Pending', 'In Progress', 'Completed'];
const VERIFICATION_STATUS_OPTIONS: DocumentVerificationStatus[] = ['Pending', 'Approved'];

const STAGE_SHORT_LABELS: Record<BookingStage, string> = {
  'Pending Documents': 'Docs',
  'Request Stock': 'Stock',
  'LOU Date': 'LOU',
  Allocation: 'Alloc',
  'Pre-Delivery': 'PDI',
  Delivered: 'Delivered',
};

interface BookingsViewProps {
  onNavigate?: (menu: MenuId) => void;
}

function addOneYearIso(dateStr: string): string {
  const base =
    dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      ? new Date(`${dateStr}T09:00:00`)
      : new Date();
  base.setFullYear(base.getFullYear() + 1);
  return base.toISOString().slice(0, 10);
}

function subtractDaysIso(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T09:00:00`);
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export const BookingsView: React.FC<BookingsViewProps> = ({ onNavigate }) => {
  const { user, profile, teamMembers, isAdmin, googleConnected, connectGoogleWorkspace } =
    useAuth();
  const { filteredBookings, filteredReminders, allCarModels, buildVisibleUids } =
    useSalesData();

  const [searchTerm, setSearchTerm] = useState('');
  const [filterStage, setFilterStage] = useState('ALL');
  const [filterOverdueOnly, setFilterOverdueOnly] = useState(false);
  const [showConvertedVips, setShowConvertedVips] = useState(false);

  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const selectedBooking = useMemo(
    () => filteredBookings.find((b) => b.id === selectedBookingId) || null,
    [filteredBookings, selectedBookingId]
  );

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showModelModal, setShowModelModal] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [carModel, setCarModel] = useState<CarModel>('X50');
  const [carNumber, setCarNumber] = useState('Pending');
  const [tradeIn, setTradeIn] = useState('');
  const [nextFollowUpDate, setNextFollowUpDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [modalFollowUpTime, setModalFollowUpTime] = useState('09:30');
  const [linkCalendarOnCreate, setLinkCalendarOnCreate] = useState(false);
  const [assignedAdvisorId, setAssignedAdvisorId] = useState('');
  const [saving, setSaving] = useState(false);

  const [followUpTime, setFollowUpTime] = useState('09:30');
  const [followUpAlertMins, setFollowUpAlertMins] = useState(30);
  const [busyCalendarId, setBusyCalendarId] = useState<string | null>(null);
  const [calendarConfirmAction, setCalendarConfirmAction] = useState<{
    mode: 'update' | 'unlink';
    booking: Booking;
    reminder: Reminder;
    date: string;
    time: string;
    reminderMinutes: number;
  } | null>(null);
  const [busyCalendarConfirm, setBusyCalendarConfirm] = useState(false);

  const [convertVipTarget, setConvertVipTarget] = useState<Booking | null>(null);
  const [vipPhone, setVipPhone] = useState('');
  const [vipRegDate, setVipRegDate] = useState('');
  const [vipPlate, setVipPlate] = useState('');
  const [vipInsExpiry, setVipInsExpiry] = useState('');
  const [vipRoadTaxExpiry, setVipRoadTaxExpiry] = useState('');
  const [vipRemarks, setVipRemarks] = useState('');
  const [convertingVip, setConvertingVip] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Booking | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const todayIso = new Date().toISOString().slice(0, 10);

  const bookingReminderMap = useMemo(() => {
    const map = new Map<string, Reminder>();
    for (const b of filteredBookings) {
      const active = pickActiveFollowUpReminder(filteredReminders, 'bookings', b.id);
      if (active) map.set(b.id, active);
    }
    return map;
  }, [filteredBookings, filteredReminders]);

  const convertedVipCount = useMemo(
    () => filteredBookings.filter((b) => Boolean(b.convertedVipId)).length,
    [filteredBookings]
  );

  const visibleBookings = useMemo(() => {
    return filteredBookings
      .filter((b) => {
        if (!showConvertedVips && b.convertedVipId) return false;
        if (filterStage !== 'ALL' && b.currentStage !== filterStage) return false;
        const isOverdue = Boolean(
          b.nextFollowUpDate &&
            b.nextFollowUpDate < todayIso &&
            b.currentStage !== 'Delivered'
        );
        if (filterOverdueOnly && !isOverdue) return false;
        if (searchTerm.trim()) {
          const q = searchTerm.toLowerCase();
          return (
            b.customerName.toLowerCase().includes(q) ||
            (b.carNumber || '').toLowerCase().includes(q) ||
            b.carModel.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) =>
        (a.nextFollowUpDate || '9999').localeCompare(b.nextFollowUpDate || '9999')
      );
  }, [
    filteredBookings,
    showConvertedVips,
    filterStage,
    filterOverdueOnly,
    searchTerm,
    todayIso,
  ]);

  const executeCalendarSyncForBooking = async (params: {
    booking: Booking;
    date: string;
    time: string;
    reminderMinutes: number;
    existingReminder?: Reminder | null;
  }) => {
    if (!user) return;
    setBusyCalendarId(params.booking.id);
    setFeedback(null);
    try {
      if (!googleConnected) {
        await connectGoogleWorkspace();
      }
      const res = await syncFollowUpToGoogleCalendar({
        kind: 'Booking Follow Up',
        targetId: params.booking.id,
        targetCollection: 'bookings',
        customerName: params.booking.customerName,
        phone: params.booking.phone,
        model: params.booking.carModel,
        carPlateNumber: params.booking.carNumber,
        nextFollowUpDate: params.date,
        followUpTime: params.time,
        reminderMinutes: params.reminderMinutes,
        notes: `Stage: ${params.booking.currentStage}${
          params.booking.tradeIn ? ` · Trade-In: ${params.booking.tradeIn}` : ''
        }`,
        assignedAdvisorId: params.booking.assignedAdvisorId,
        ownerId: user.uid,
        visibleToUids: buildVisibleUids(params.booking.assignedAdvisorId),
        isDemo: params.booking.isDemo,
        existingReminder: params.existingReminder,
      });
      setFeedback({
        type: 'ok',
        text: res.updatedExisting
          ? `Calendar updated for ${params.booking.customerName}.`
          : `Synced ${params.booking.customerName} to Calendar.`,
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
    booking: Booking,
    date: string,
    time = followUpTime,
    reminderMinutes = followUpAlertMins
  ) => {
    if (!date) {
      setFeedback({ type: 'err', text: 'Set Follow-Up Date first.' });
      return;
    }
    const existing = bookingReminderMap.get(booking.id) || null;
    if (
      existing &&
      existing.status !== 'Completed' &&
      existing.googleCalendarEventId
    ) {
      setCalendarConfirmAction({
        mode: 'update',
        booking,
        reminder: existing,
        date,
        time,
        reminderMinutes,
      });
      return;
    }
    await executeCalendarSyncForBooking({
      booking,
      date,
      time,
      reminderMinutes,
      existingReminder: existing,
    });
  };

  const handleConfirmCalendarAction = async () => {
    if (!calendarConfirmAction) return;
    setBusyCalendarConfirm(true);
    try {
      if (calendarConfirmAction.mode === 'unlink') {
        if (!googleConnected) {
          await connectGoogleWorkspace();
        }
        await unlinkFollowUpCalendarEvent(calendarConfirmAction.reminder);
        setFeedback({
          type: 'ok',
          text: `Removed calendar event for ${calendarConfirmAction.booking.customerName}.`,
        });
      } else {
        await executeCalendarSyncForBooking({
          booking: calendarConfirmAction.booking,
          date: calendarConfirmAction.date,
          time: calendarConfirmAction.time,
          reminderMinutes: calendarConfirmAction.reminderMinutes,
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
      setBusyCalendarConfirm(false);
    }
  };

  const handleMarkReminderDone = async (booking: Booking, reminder: Reminder) => {
    setBusyCalendarId(booking.id);
    setFeedback(null);
    try {
      await completeFollowUpReminder(reminder);
      setFeedback({ type: 'ok', text: `Reminder done for ${booking.customerName}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to complete.',
      });
    } finally {
      setBusyCalendarId(null);
    }
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setFeedback(null);
    const advisorId = assignedAdvisorId || user.uid;
    const advisorName =
      teamMembers.find((m) => m.uid === advisorId)?.displayName ||
      profile?.displayName ||
      'Advisor';

    const newBookingPayload = {
      leadId: '',
      customerName: customerName.trim().slice(0, 120),
      phone: phone.trim().slice(0, 30),
      carModel,
      carNumber: carNumber.trim().slice(0, 30) || 'Pending',
      tradeIn: tradeIn.trim().slice(0, 250),
      pendingDocuments: {
        documentCollection: 'Pending' as StepStatus,
        documentVerification: 'Pending' as DocumentVerificationStatus,
        agreementSigning: 'Pending' as StepStatus,
        date: todayIso,
        remarks: '',
      },
      requestStock: { status: 'Pending' as StepStatus, date: '', remarks: '' },
      louDate: { status: 'Pending' as StepStatus, date: '', remarks: '' },
      allocation: {
        status: 'Pending' as StepStatus,
        date: '',
        chassisNo: '',
        remarks: '',
      },
      preDelivery: {
        pdc: false,
        freeGift: false,
        ucm: false,
        tinted: false,
        date: '',
        remarks: '',
      },
      delivery: {
        status: 'Pending' as StepStatus,
        deliveryDate: '',
        completedDetails: '',
        remarks: '',
      },
      nextFollowUpDate,
      currentStage: 'Pending Documents' as BookingStage,
      assignedAdvisorId: advisorId,
      assignedAdvisorName: advisorName.slice(0, 100),
      ownerId: user.uid,
      visibleToUids: buildVisibleUids(advisorId),
      isDemo: false,
    };

    try {
      const ref = await addDoc(collection(db, 'bookings'), {
        ...newBookingPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setShowCreateModal(false);
      setSelectedBookingId(ref.id);

      if (linkCalendarOnCreate && nextFollowUpDate) {
        await handleRequestCalendarSync(
          { ...newBookingPayload, id: ref.id },
          nextFollowUpDate,
          modalFollowUpTime,
          30
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'bookings');
    } finally {
      setSaving(false);
    }
  };

  const updateBookingProgress = async (
    booking: Booking,
    patch: Partial<Booking>
  ) => {
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'bookings', booking.id), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      setFeedback({ type: 'ok', text: 'Saved.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking.id}`);
    }
  };

  const handleNotifyAdvisor = async (booking: Booking) => {
    if (!user) return;
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, 'bookings', booking.id), {
        advisorNotifiedAt: nowIso,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'reminders'), {
        type: 'Booking Follow Up',
        targetId: booking.id,
        targetCollection: 'bookings',
        title: `Action Required (${booking.currentStage}): ${booking.customerName} - ${booking.carModel}`,
        customerName: booking.customerName,
        carPlateNumber: booking.carNumber || 'Pending',
        dueDate: booking.nextFollowUpDate || todayIso,
        daysBefore: 0,
        status: 'Notified',
        assignedAdvisorId: booking.assignedAdvisorId,
        ownerId: user.uid,
        visibleToUids: buildVisibleUids(booking.assignedAdvisorId),
        isDemo: booking.isDemo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFeedback({
        type: 'ok',
        text: `Notified ${booking.assignedAdvisorName || 'Advisor'}.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking.id}`);
    }
  };

  const openConvertToVipModal = (booking: Booking) => {
    if (booking.convertedVipId) {
      if (onNavigate) onNavigate('vip-customers');
      return;
    }
    const regDate = booking.delivery?.deliveryDate || todayIso;
    const defaultExp = addOneYearIso(regDate);
    setConvertVipTarget(booking);
    setVipPhone(booking.phone || '');
    setVipRegDate(regDate);
    setVipPlate(
      booking.carNumber && booking.carNumber !== 'Pending'
        ? booking.carNumber.toUpperCase()
        : ''
    );
    setVipInsExpiry(defaultExp);
    setVipRoadTaxExpiry(defaultExp);
    const notes: string[] = [];
    if (booking.delivery?.completedDetails) {
      notes.push(booking.delivery.completedDetails);
    }
    if (booking.tradeIn && booking.tradeIn !== 'None') {
      notes.push(`Trade-In: ${booking.tradeIn}`);
    }
    setVipRemarks(notes.join(' · ').slice(0, 1000));
    setFeedback(null);
  };

  const handleConfirmConvertToVip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertVipTarget || !user) return;
    if (convertVipTarget.convertedVipId) {
      setConvertVipTarget(null);
      return;
    }

    const cleanPhone = vipPhone.trim().slice(0, 30);
    const cleanPlate = vipPlate.trim().toUpperCase().slice(0, 20);
    if (cleanPhone.length < 5) {
      setFeedback({ type: 'err', text: 'Enter valid phone number.' });
      return;
    }
    if (cleanPlate.length < 2) {
      setFeedback({ type: 'err', text: 'Enter plate number.' });
      return;
    }

    setConvertingVip(true);
    setFeedback(null);
    const advisorId = convertVipTarget.assignedAdvisorId || user.uid;
    const advisorName =
      convertVipTarget.assignedAdvisorName ||
      teamMembers.find((m) => m.uid === advisorId)?.displayName ||
      profile?.displayName ||
      'Advisor';
    const visibleToUids = buildVisibleUids(advisorId);

    try {
      const batch = writeBatch(db);
      const newVipRef = doc(collection(db, 'vipCustomers'));

      batch.set(newVipRef, {
        customerName: convertVipTarget.customerName.trim().slice(0, 120),
        phoneNumber: cleanPhone,
        registrationDate: vipRegDate.slice(0, 20),
        carModel: convertVipTarget.carModel,
        carPlateNumber: cleanPlate,
        insuranceExpiryDate: vipInsExpiry,
        roadTaxExpiryDate: vipRoadTaxExpiry,
        remarks: vipRemarks.trim().slice(0, 1000),
        driveFiles: [],
        assignedAdvisorId: advisorId,
        assignedAdvisorName: advisorName.slice(0, 100),
        ownerId: user.uid,
        visibleToUids,
        isDemo: convertVipTarget.isDemo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'bookings', convertVipTarget.id), {
        convertedVipId: newVipRef.id,
        updatedAt: serverTimestamp(),
      });

      const thresholds = [
        { days: 30, type: 'Insurance 30d' },
        { days: 14, type: 'Insurance 14d' },
        { days: 7, type: 'Insurance 7d' },
      ] as const;

      for (const t of thresholds) {
        batch.set(doc(db, 'reminders', `${newVipRef.id}_ins_${t.days}`), {
          type: t.type,
          targetId: newVipRef.id,
          targetCollection: 'vipCustomers',
          title: `Insurance Expiry (${t.days}d prior) - ${cleanPlate}`,
          customerName: convertVipTarget.customerName.trim().slice(0, 120),
          carPlateNumber: cleanPlate,
          dueDate: subtractDaysIso(vipInsExpiry, t.days),
          daysBefore: t.days,
          status: 'Pending',
          assignedAdvisorId: advisorId,
          ownerId: user.uid,
          visibleToUids,
          isDemo: convertVipTarget.isDemo,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'reminders', `${newVipRef.id}_roadtax`), {
        type: 'Road Tax',
        targetId: newVipRef.id,
        targetCollection: 'vipCustomers',
        title: `Road Tax Expiry - ${cleanPlate}`,
        customerName: convertVipTarget.customerName.trim().slice(0, 120),
        carPlateNumber: cleanPlate,
        dueDate: vipRoadTaxExpiry,
        daysBefore: 0,
        status: 'Pending',
        assignedAdvisorId: advisorId,
        ownerId: user.uid,
        visibleToUids,
        isDemo: convertVipTarget.isDemo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      const convertedName = convertVipTarget.customerName;
      if (!showConvertedVips && selectedBookingId === convertVipTarget.id) {
        setSelectedBookingId(null);
      }
      setConvertVipTarget(null);
      setFeedback({
        type: 'ok',
        text: `${convertedName} (${cleanPlate}) moved to VIPs.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `bookings/${convertVipTarget.id}`);
    } finally {
      setConvertingVip(false);
    }
  };

  const handleDeleteBooking = async () => {
    if (!deleteTarget) return;
    setBusyDelete(true);
    try {
      await deleteDoc(doc(db, 'bookings', deleteTarget.id));
      if (selectedBookingId === deleteTarget.id) setSelectedBookingId(null);
      setDeleteTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `bookings/${deleteTarget.id}`);
    } finally {
      setBusyDelete(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[#0A1428]">Bookings</h1>

        <button
          type="button"
          onClick={() => {
            setCustomerName('');
            setPhone('');
            setCarModel('X50');
            setCarNumber('Pending');
            setTradeIn('');
            setNextFollowUpDate(todayIso);
            setModalFollowUpTime('09:30');
            setLinkCalendarOnCreate(googleConnected);
            setAssignedAdvisorId(user?.uid || '');
            setShowCreateModal(true);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#C8102E] to-[#B00D28] hover:brightness-110 rounded-xl shadow-[0_4px_12px_-3px_rgba(200,16,46,0.4)] transition-all whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          New Booking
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
          {feedback.type === 'ok' && feedback.text.includes('VIPs') && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('vip-customers')}
              className="font-semibold underline whitespace-nowrap"
            >
              View VIPs
            </button>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="surface-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search name, plate, or model..."
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-[#F4F6FA]/70 border border-slate-200/90 rounded-xl focus:bg-white focus:border-[#0A1428]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterStage}
            onChange={(e) => setFilterStage(e.target.value)}
            className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
          >
            <option value="ALL">All Stages</option>
            {BOOKING_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setFilterOverdueOnly((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              filterOverdueOnly
                ? 'bg-red-50 text-[#C8102E] border-red-200'
                : 'bg-[#F4F6FA]/70 text-slate-600 border-slate-200/90 hover:bg-white'
            }`}
          >
            Overdue
          </button>

          {convertedVipCount > 0 && (
            <button
              type="button"
              onClick={() => setShowConvertedVips((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                showConvertedVips
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-[#F4F6FA]/70 text-slate-600 border-slate-200/90 hover:bg-white'
              }`}
            >
              Converted ({convertedVipCount})
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Bookings List */}
        <div
          className={`${
            selectedBooking ? 'lg:col-span-6' : 'lg:col-span-12'
          } space-y-3`}
        >
          {visibleBookings.map((booking) => {
            const stageIdx = BOOKING_STAGES.indexOf(booking.currentStage);
            const isOverdue = Boolean(
              booking.nextFollowUpDate &&
                booking.nextFollowUpDate < todayIso &&
                booking.currentStage !== 'Delivered'
            );
            const isSelected = selectedBookingId === booking.id;

            return (
              <div
                key={booking.id}
                onClick={() => {
                  setSelectedBookingId(booking.id);
                  setFeedback(null);
                }}
                className={`rounded-2xl p-5 cursor-pointer transition-all ${
                  isSelected
                    ? 'bg-[#FAFBFD] border border-[#0A1428] ring-1 ring-[#0A1428]/10 shadow-[0_6px_18px_-6px_rgba(10,20,40,0.12)]'
                    : 'surface-card hover:border-slate-300'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h3 className="text-base font-semibold text-[#0A1428]">
                        {booking.customerName}
                      </h3>
                      {booking.isDemo && (
                        <span className="text-[11px] font-normal text-amber-700">
                          Demo
                        </span>
                      )}
                      {isOverdue && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C8102E]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#C8102E]" />
                          Overdue
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                      {booking.carModel} · {booking.carNumber || 'Pending'} ·{' '}
                      {booking.nextFollowUpDate || '—'}
                    </p>
                    {(() => {
                      const reminder = bookingReminderMap.get(booking.id);
                      const isBusy = busyCalendarId === booking.id;
                      const isLinked = Boolean(
                        reminder &&
                          reminder.status !== 'Completed' &&
                          reminder.googleCalendarHtmlLink
                      );
                      const needsResync = Boolean(
                        isLinked &&
                          booking.nextFollowUpDate &&
                          reminder?.dueDate !== booking.nextFollowUpDate
                      );

                      if (reminder?.status === 'Completed') {
                        return (
                          <div className="mt-1 text-[11px] font-medium text-emerald-700">
                            Done
                          </div>
                        );
                      }

                      if (isLinked && reminder?.googleCalendarHtmlLink) {
                        return (
                          <div className="mt-1 flex items-center gap-2.5">
                            <a
                              href={reminder.googleCalendarHtmlLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-[#0A1428] whitespace-nowrap"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Calendar
                            </a>
                            {needsResync && booking.nextFollowUpDate && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRequestCalendarSync(
                                    booking,
                                    booking.nextFollowUpDate || ''
                                  );
                                }}
                                className="text-[11px] font-semibold text-amber-700 hover:underline whitespace-nowrap disabled:opacity-50"
                              >
                                {isBusy ? '...' : 'Update'}
                              </button>
                            )}
                          </div>
                        );
                      }

                      if (booking.nextFollowUpDate && booking.currentStage !== 'Delivered') {
                        return (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRequestCalendarSync(
                                booking,
                                booking.nextFollowUpDate || ''
                              );
                            }}
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#0A1428] whitespace-nowrap disabled:opacity-50"
                          >
                            <CalendarPlus className="w-3 h-3" />
                            {isBusy ? '...' : 'Sync'}
                          </button>
                        );
                      }

                      return null;
                    })()}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-medium mr-1 ${
                        booking.currentStage === 'Delivered'
                          ? 'text-emerald-700'
                          : booking.currentStage === 'Pre-Delivery'
                            ? 'text-amber-700'
                            : booking.currentStage === 'Pending Documents'
                              ? 'text-slate-600'
                              : 'text-indigo-700'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          booking.currentStage === 'Delivered'
                            ? 'bg-emerald-600'
                            : booking.currentStage === 'Pre-Delivery'
                              ? 'bg-amber-500'
                              : booking.currentStage === 'Pending Documents'
                                ? 'bg-slate-400'
                                : 'bg-indigo-600'
                        }`}
                      />
                      {STAGE_SHORT_LABELS[booking.currentStage]}
                    </span>
                    {!booking.convertedVipId ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openConvertToVipModal(booking);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-lg whitespace-nowrap"
                        title="Convert to VIP"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        To VIP
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onNavigate) onNavigate('vip-customers');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 hover:underline whitespace-nowrap"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        VIP
                      </button>
                    )}
                    {(isAdmin || booking.ownerId === user?.uid) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(booking);
                        }}
                        className="p-1.5 text-slate-400 hover:text-[#C8102E] rounded-lg hover:bg-red-50"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 6-Stage Progress */}
                <div className="mt-4 grid grid-cols-6 gap-1.5">
                  {BOOKING_STAGES.map((stageName, i) => {
                    const done = i < stageIdx || booking.currentStage === 'Delivered';
                    const active = i === stageIdx && booking.currentStage !== 'Delivered';
                    return (
                      <div key={stageName} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full ${
                            done
                              ? 'bg-emerald-600'
                              : active
                                ? 'bg-[#C8102E]'
                                : 'bg-[#E5EAF2]'
                          }`}
                        />
                        <div
                          className={`text-[10px] truncate ${
                            done || active
                              ? 'font-medium text-[#0A1428]'
                              : 'text-slate-400'
                          }`}
                        >
                          {STAGE_SHORT_LABELS[stageName]}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {visibleBookings.length === 0 && (
            <div className="surface-card rounded-2xl p-10 text-center text-xs text-slate-400">
              No bookings found.
            </div>
          )}
        </div>

        {/* Detail Drawer */}
        {selectedBooking && (
          <div className="lg:col-span-6 surface-card rounded-2xl p-6 divide-y divide-slate-200/60">
            <div className="flex items-start justify-between gap-3 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-[#0A1428]">
                  {selectedBooking.customerName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedBooking.carModel} · {selectedBooking.assignedAdvisorName || 'Advisor'}
                  {selectedBooking.tradeIn && selectedBooking.tradeIn !== 'None'
                    ? ` · ${selectedBooking.tradeIn}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap justify-end">
                {!selectedBooking.convertedVipId ? (
                  <button
                    type="button"
                    onClick={() => openConvertToVipModal(selectedBooking)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-[#C8102E] to-[#B00D28] hover:brightness-110 rounded-lg whitespace-nowrap shadow-xs"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    To VIP
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate && onNavigate('vip-customers')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:underline whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    VIP
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleNotifyAdvisor(selectedBooking)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-lg whitespace-nowrap"
                >
                  <Bell className="w-3.5 h-3.5" />
                  Notify
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBookingId(null)}
                  className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {selectedBooking.currentStage === 'Delivered' && !isAdmin && (
              <div className="py-3 text-xs text-slate-500">
                Completed & locked (Admin only).
              </div>
            )}

            {/* Quick Fields */}
            <div className="py-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Plate
                </label>
                <input
                  type="text"
                  disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                  value={selectedBooking.carNumber || ''}
                  onChange={(e) =>
                    updateBookingProgress(selectedBooking, {
                      carNumber: e.target.value.toUpperCase().slice(0, 30),
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Follow-Up
                </label>
                <input
                  type="date"
                  disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                  value={selectedBooking.nextFollowUpDate || ''}
                  onChange={(e) =>
                    updateBookingProgress(selectedBooking, {
                      nextFollowUpDate: e.target.value,
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Stage
                </label>
                <select
                  disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                  value={selectedBooking.currentStage}
                  onChange={(e) =>
                    updateBookingProgress(selectedBooking, {
                      currentStage: e.target.value as BookingStage,
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {BOOKING_STAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Follow-Up Calendar Sync */}
            {(() => {
              const reminder = bookingReminderMap.get(selectedBooking.id);
              const isBusy = busyCalendarId === selectedBooking.id;
              const isLinked = Boolean(
                reminder &&
                  reminder.status !== 'Completed' &&
                  reminder.googleCalendarHtmlLink
              );
              const followDate = selectedBooking.nextFollowUpDate || '';

              return (
                <div className="py-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      Calendar Reminder
                    </span>
                    {isLinked && reminder?.googleCalendarHtmlLink && (
                      <a
                        href={reminder.googleCalendarHtmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#0A1428] whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="time"
                      value={followUpTime}
                      onChange={(e) => setFollowUpTime(e.target.value)}
                      aria-label="Reminder time"
                      className="px-2 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                    />
                    <select
                      value={followUpAlertMins}
                      onChange={(e) => setFollowUpAlertMins(Number(e.target.value))}
                      aria-label="Alert lead time"
                      className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                    >
                      <option value={15}>15m</option>
                      <option value={30}>30m</option>
                      <option value={60}>1h</option>
                      <option value={1440}>1d</option>
                    </select>
                    <button
                      type="button"
                      disabled={isBusy || !followDate}
                      onClick={() =>
                        handleRequestCalendarSync(selectedBooking, followDate)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-lg whitespace-nowrap disabled:opacity-50"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                      {isBusy ? '...' : isLinked ? 'Update' : 'Sync'}
                    </button>

                    {isLinked && reminder && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleMarkReminderDone(selectedBooking, reminder)}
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
                              booking: selectedBooking,
                              reminder,
                              date: followDate,
                              time: followUpTime,
                              reminderMinutes: followUpAlertMins,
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

            {/* A. Pending Documents */}
            <div className="py-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900">A. Documents</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    ['documentCollection', 'Collection'],
                    ['documentVerification', 'Loan'],
                    ['agreementSigning', 'Agreement'],
                  ] as const
                ).map(([key, label]) => {
                  const isVerification = key === 'documentVerification';
                  const rawVal = selectedBooking.pendingDocuments?.[key] || 'Pending';
                  const currentValue = isVerification
                    ? rawVal === 'Approved' || rawVal === 'Completed'
                      ? 'Approved'
                      : 'Pending'
                    : rawVal;
                  const options = isVerification
                    ? VERIFICATION_STATUS_OPTIONS
                    : STEP_STATUS_OPTIONS;

                  return (
                    <div key={key}>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        {label}
                      </label>
                      <select
                        disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                        value={currentValue}
                        onChange={(e) =>
                          updateBookingProgress(selectedBooking, {
                            pendingDocuments: {
                              documentCollection:
                                selectedBooking.pendingDocuments?.documentCollection ||
                                'Pending',
                              documentVerification:
                                selectedBooking.pendingDocuments?.documentVerification ||
                                'Pending',
                              agreementSigning:
                                selectedBooking.pendingDocuments?.agreementSigning ||
                                'Pending',
                              date: selectedBooking.pendingDocuments?.date || '',
                              remarks: selectedBooking.pendingDocuments?.remarks || '',
                              [key]: e.target.value as
                                | StepStatus
                                | DocumentVerificationStatus,
                            },
                          })
                        }
                        className="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                      >
                        {options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
              <input
                type="text"
                disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                placeholder="Notes..."
                value={selectedBooking.pendingDocuments?.remarks || ''}
                onChange={(e) =>
                  updateBookingProgress(selectedBooking, {
                    pendingDocuments: {
                      documentCollection:
                        selectedBooking.pendingDocuments?.documentCollection || 'Pending',
                      documentVerification:
                        selectedBooking.pendingDocuments?.documentVerification ||
                        'Pending',
                      agreementSigning:
                        selectedBooking.pendingDocuments?.agreementSigning || 'Pending',
                      date: selectedBooking.pendingDocuments?.date || '',
                      remarks: e.target.value,
                    },
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            {/* B. Request Stock */}
            <div className="py-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">B. Stock</span>
                <div className="flex items-center gap-2">
                  <select
                    disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                    value={selectedBooking.requestStock?.status || 'Pending'}
                    onChange={(e) =>
                      updateBookingProgress(selectedBooking, {
                        requestStock: {
                          ...selectedBooking.requestStock,
                          status: e.target.value as StepStatus,
                        },
                      })
                    }
                    className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white"
                  >
                    {STEP_STATUS_OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <input
                type="text"
                disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                placeholder="Notes..."
                value={selectedBooking.requestStock?.remarks || ''}
                onChange={(e) =>
                  updateBookingProgress(selectedBooking, {
                    requestStock: {
                      status: selectedBooking.requestStock?.status || 'Pending',
                      date: selectedBooking.requestStock?.date || '',
                      remarks: e.target.value,
                    },
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            {/* C. LOU */}
            <div className="py-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">C. LOU</span>
                <div className="flex items-center gap-2">
                  <select
                    disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                    value={selectedBooking.louDate?.status || 'Pending'}
                    onChange={(e) =>
                      updateBookingProgress(selectedBooking, {
                        louDate: {
                          ...selectedBooking.louDate,
                          status: e.target.value as StepStatus,
                        },
                      })
                    }
                    className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white"
                  >
                    {STEP_STATUS_OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                    value={selectedBooking.louDate?.date || ''}
                    onChange={(e) =>
                      updateBookingProgress(selectedBooking, {
                        louDate: {
                          status: selectedBooking.louDate?.status || 'Pending',
                          remarks: selectedBooking.louDate?.remarks || '',
                          date: e.target.value,
                        },
                      })
                    }
                    className="text-xs font-mono border border-slate-200 rounded-lg px-2 py-1"
                  />
                </div>
              </div>
              <input
                type="text"
                disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                placeholder="Bank / LOU notes..."
                value={selectedBooking.louDate?.remarks || ''}
                onChange={(e) =>
                  updateBookingProgress(selectedBooking, {
                    louDate: {
                      status: selectedBooking.louDate?.status || 'Pending',
                      date: selectedBooking.louDate?.date || '',
                      remarks: e.target.value,
                    },
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            {/* D. Allocation */}
            <div className="py-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">D. Allocation</span>
                <div className="flex items-center gap-2">
                  <select
                    disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                    value={selectedBooking.allocation?.status || 'Pending'}
                    onChange={(e) =>
                      updateBookingProgress(selectedBooking, {
                        allocation: {
                          ...selectedBooking.allocation,
                          status: e.target.value as StepStatus,
                        },
                      })
                    }
                    className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white"
                  >
                    {STEP_STATUS_OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                  placeholder="Chassis No."
                  value={selectedBooking.allocation?.chassisNo || ''}
                  onChange={(e) =>
                    updateBookingProgress(selectedBooking, {
                      allocation: {
                        status: selectedBooking.allocation?.status || 'Pending',
                        date: selectedBooking.allocation?.date || '',
                        remarks: selectedBooking.allocation?.remarks || '',
                        chassisNo: e.target.value,
                      },
                    })
                  }
                  className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
                />
                <input
                  type="text"
                  disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                  placeholder="Notes..."
                  value={selectedBooking.allocation?.remarks || ''}
                  onChange={(e) =>
                    updateBookingProgress(selectedBooking, {
                      allocation: {
                        status: selectedBooking.allocation?.status || 'Pending',
                        date: selectedBooking.allocation?.date || '',
                        chassisNo: selectedBooking.allocation?.chassisNo || '',
                        remarks: e.target.value,
                      },
                    })
                  }
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            {/* E. Pre-Delivery Checklist */}
            <div className="py-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900">E. Pre-Delivery</h3>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    ['pdc', 'PDC'],
                    ['freeGift', 'Gift'],
                    ['ucm', 'UCM'],
                    ['tinted', 'Tint'],
                  ] as const
                ).map(([key, label]) => {
                  const checked = Boolean(selectedBooking.preDelivery?.[key]);
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                      onClick={() =>
                        updateBookingProgress(selectedBooking, {
                          preDelivery: {
                            pdc: Boolean(selectedBooking.preDelivery?.pdc),
                            freeGift: Boolean(selectedBooking.preDelivery?.freeGift),
                            ucm: Boolean(selectedBooking.preDelivery?.ucm),
                            tinted: Boolean(selectedBooking.preDelivery?.tinted),
                            date: selectedBooking.preDelivery?.date || '',
                            remarks: selectedBooking.preDelivery?.remarks || '',
                            [key]: !checked,
                          },
                        })
                      }
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                        checked
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      {checked ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* F. Delivery */}
            <div className="pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900">F. Delivery</h3>
                <div className="flex items-center gap-2">
                  {selectedBooking.currentStage !== 'Delivered' && (
                    <button
                      type="button"
                      onClick={() =>
                        updateBookingProgress(selectedBooking, {
                          currentStage: 'Delivered',
                          delivery: {
                            status: 'Completed',
                            deliveryDate:
                              selectedBooking.delivery?.deliveryDate || todayIso,
                            completedDetails:
                              selectedBooking.delivery?.completedDetails ||
                              'Handed over.',
                            remarks: selectedBooking.delivery?.remarks || '',
                          },
                        })
                      }
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                    >
                      Mark Delivered
                    </button>
                  )}
                </div>
              </div>
              <textarea
                rows={2}
                disabled={selectedBooking.currentStage === 'Delivered' && !isAdmin}
                placeholder="Handover notes..."
                value={selectedBooking.delivery?.completedDetails || ''}
                onChange={(e) =>
                  updateBookingProgress(selectedBooking, {
                    delivery: {
                      status: selectedBooking.delivery?.status || 'Pending',
                      deliveryDate: selectedBooking.delivery?.deliveryDate || '',
                      remarks: selectedBooking.delivery?.remarks || '',
                      completedDetails: e.target.value,
                    },
                  })
                }
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
              <div className="flex items-center justify-end">
                {!selectedBooking.convertedVipId ? (
                  <button
                    type="button"
                    onClick={() => openConvertToVipModal(selectedBooking)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#C8102E] to-[#B00D28] hover:brightness-110 rounded-xl shadow-[0_4px_12px_-3px_rgba(200,16,46,0.35)] whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Convert to VIP
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate && onNavigate('vip-customers')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:underline whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Open in VIPs
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* New Booking Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200/80 rounded-2xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">New Booking</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateBooking} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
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
                    value={carModel}
                    onChange={(e) => setCarModel(e.target.value as CarModel)}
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
                    Plate
                  </label>
                  <input
                    type="text"
                    value={carNumber}
                    onChange={(e) => setCarNumber(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div className="sm:col-span-2">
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
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Trade-In
                </label>
                <input
                  type="text"
                  value={tradeIn}
                  onChange={(e) => setTradeIn(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div className="p-3 rounded-xl bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={linkCalendarOnCreate}
                    onChange={(e) => setLinkCalendarOnCreate(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Sync Follow-Up to Calendar
                </label>
                {linkCalendarOnCreate && (
                  <input
                    type="time"
                    value={modalFollowUpTime}
                    onChange={(e) => setModalFollowUpTime(e.target.value)}
                    className="px-2 py-1 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                )}
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl"
                >
                  {saving ? 'Saving...' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Convert to VIP Modal */}
      {convertVipTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl bg-white border border-slate-200/80 rounded-2xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Convert to VIP</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {convertVipTarget.customerName} · {convertVipTarget.carModel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConvertVipTarget(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmConvertToVip} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Phone *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={5}
                    maxLength={30}
                    value={vipPhone}
                    onChange={(e) => setVipPhone(e.target.value)}
                    placeholder="0123456789"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Plate *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={20}
                    value={vipPlate}
                    onChange={(e) => setVipPlate(e.target.value.toUpperCase())}
                    placeholder="VAA 1234"
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Reg Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={vipRegDate}
                    onChange={(e) => setVipRegDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Insurance Expiry *
                  </label>
                  <input
                    type="date"
                    required
                    value={vipInsExpiry}
                    onChange={(e) => setVipInsExpiry(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Road Tax Expiry *
                  </label>
                  <input
                    type="date"
                    required
                    value={vipRoadTaxExpiry}
                    onChange={(e) => setVipRoadTaxExpiry(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Remarks
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={vipRemarks}
                  onChange={(e) => setVipRemarks(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConvertVipTarget(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={convertingVip}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#C8102E] hover:bg-[#a50d25] rounded-xl disabled:opacity-60"
                >
                  {convertingVip ? 'Converting...' : 'Create VIP'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Booking?"
        description={`Remove ${deleteTarget?.customerName} (${deleteTarget?.carModel})?`}
        confirmLabel="Delete"
        loading={busyDelete}
        onConfirm={handleDeleteBooking}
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
            ? `Remove event for ${calendarConfirmAction?.booking.customerName}?`
            : `Update event for ${calendarConfirmAction?.booking.customerName} to ${calendarConfirmAction?.date}?`
        }
        confirmLabel={calendarConfirmAction?.mode === 'unlink' ? 'Remove' : 'Update'}
        destructive={calendarConfirmAction?.mode === 'unlink'}
        loading={busyCalendarConfirm}
        onConfirm={handleConfirmCalendarAction}
        onCancel={() => setCalendarConfirmAction(null)}
      />

      <ManageModelsModal
        open={showModelModal}
        onClose={() => setShowModelModal(false)}
        onModelAdded={(addedName) => setCarModel(addedName)}
      />
    </div>
  );
};
