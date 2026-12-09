import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Upload,
  ExternalLink,
  Trash2,
  CalendarPlus,
  FileText,
  Edit3,
  X,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from '../lib/firebase';
import {
  uploadVipDocumentToDrive,
  deleteDriveFile,
  createGoogleCalendarEvent,
  updateGoogleCalendarEvent,
} from '../lib/googleWorkspace';
import { useAuth } from '../context/AuthContext';
import { useSalesData } from '../context/SalesDataContext';
import {
  CarModel,
  DriveFileMeta,
  VipCustomer,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { ManageModelsModal } from './ManageModelsModal';

function daysUntil(dateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(`${dateStr}T00:00:00`);
  return Math.ceil((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function subtractDaysIso(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T09:00:00`);
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export const VipCustomerView: React.FC = () => {
  const {
    user,
    profile,
    teamMembers,
    googleConnected,
    googleConnecting,
    connectGoogleWorkspace,
    isAdmin,
  } = useAuth();
  const { filteredVipCustomers, allCarModels, buildVisibleUids } = useSalesData();

  const [searchTerm, setSearchTerm] = useState('');
  const [filterModel, setFilterModel] = useState<string>('ALL');
  const [filterExpiry, setFilterExpiry] = useState<'ALL' | '7' | '14' | '30'>('ALL');

  const [showFormModal, setShowFormModal] = useState(false);
  const [showModelModal, setShowModelModal] = useState(false);
  const [editingVip, setEditingVip] = useState<VipCustomer | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [registrationDate, setRegistrationDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [carModel, setCarModel] = useState<CarModel>('X50');
  const [carPlateNumber, setCarPlateNumber] = useState('');
  const [insuranceExpiryDate, setInsuranceExpiryDate] = useState('');
  const [roadTaxExpiryDate, setRoadTaxExpiryDate] = useState('');
  const [remarks, setRemarks] = useState('');
  const [assignedAdvisorId, setAssignedAdvisorId] = useState('');
  const [saving, setSaving] = useState(false);

  const [selectedVipId, setSelectedVipId] = useState<string | null>(null);
  const selectedVip = useMemo(
    () => filteredVipCustomers.find((v) => v.id === selectedVipId) || null,
    [filteredVipCustomers, selectedVipId]
  );

  const [uploadDocType, setUploadDocType] = useState<'Geran' | 'Insurance Policy'>(
    'Geran'
  );
  const [uploading, setUploading] = useState(false);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const [deleteVipTarget, setDeleteVipTarget] = useState<VipCustomer | null>(null);
  const [deleteFileTarget, setDeleteFileTarget] = useState<{
    vip: VipCustomer;
    file: DriveFileMeta;
  } | null>(null);
  const [busyConfirm, setBusyConfirm] = useState(false);

  const visibleCustomers = useMemo(() => {
    return filteredVipCustomers
      .filter((c) => {
        if (filterModel !== 'ALL' && c.carModel !== filterModel) return false;
        if (filterExpiry !== 'ALL') {
          const limit = Number(filterExpiry);
          const insD = daysUntil(c.insuranceExpiryDate);
          const rtD = daysUntil(c.roadTaxExpiryDate);
          if (insD > limit && rtD > limit) return false;
        }
        if (searchTerm.trim()) {
          const q = searchTerm.toLowerCase();
          return (
            c.customerName.toLowerCase().includes(q) ||
            c.carPlateNumber.toLowerCase().includes(q) ||
            c.phoneNumber.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.insuranceExpiryDate.localeCompare(b.insuranceExpiryDate));
  }, [filteredVipCustomers, filterModel, filterExpiry, searchTerm]);

  const openCreateModal = () => {
    setEditingVip(null);
    setCustomerName('');
    setPhoneNumber('');
    setRegistrationDate(new Date().toISOString().slice(0, 10));
    setCarModel('X50');
    setCarPlateNumber('');
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    const defaultExp = nextYear.toISOString().slice(0, 10);
    setInsuranceExpiryDate(defaultExp);
    setRoadTaxExpiryDate(defaultExp);
    setRemarks('');
    setAssignedAdvisorId(user?.uid || '');
    setActionMsg(null);
    setShowFormModal(true);
  };

  const openEditModal = (vip: VipCustomer) => {
    setEditingVip(vip);
    setCustomerName(vip.customerName);
    setPhoneNumber(vip.phoneNumber);
    setRegistrationDate(vip.registrationDate || '');
    setCarModel(vip.carModel);
    setCarPlateNumber(vip.carPlateNumber);
    setInsuranceExpiryDate(vip.insuranceExpiryDate);
    setRoadTaxExpiryDate(vip.roadTaxExpiryDate);
    setRemarks(vip.remarks || '');
    setAssignedAdvisorId(vip.assignedAdvisorId);
    setActionMsg(null);
    setShowFormModal(true);
  };

  const syncReminderDocs = async (
    vipId: string,
    vipData: {
      customerName: string;
      carPlateNumber: string;
      insuranceExpiryDate: string;
      roadTaxExpiryDate: string;
      assignedAdvisorId: string;
      ownerId: string;
      visibleToUids: string[];
      isDemo: boolean;
    }
  ) => {
    if (!user) return;
    const batch = writeBatch(db);
    const items = [
      {
        id: `${vipId}_ins_30`,
        type: 'Insurance 30d' as const,
        title: `Insurance Expiry (30d prior) - ${vipData.carPlateNumber}`.slice(0, 200),
        dueDate: subtractDaysIso(vipData.insuranceExpiryDate, 30),
        daysBefore: 30,
      },
      {
        id: `${vipId}_ins_14`,
        type: 'Insurance 14d' as const,
        title: `Insurance Expiry (14d prior) - ${vipData.carPlateNumber}`.slice(0, 200),
        dueDate: subtractDaysIso(vipData.insuranceExpiryDate, 14),
        daysBefore: 14,
      },
      {
        id: `${vipId}_ins_7`,
        type: 'Insurance 7d' as const,
        title: `Insurance Expiry (7d prior) - ${vipData.carPlateNumber}`.slice(0, 200),
        dueDate: subtractDaysIso(vipData.insuranceExpiryDate, 7),
        daysBefore: 7,
      },
      {
        id: `${vipId}_roadtax`,
        type: 'Road Tax' as const,
        title: `Road Tax Expiry - ${vipData.carPlateNumber}`.slice(0, 200),
        dueDate: vipData.roadTaxExpiryDate,
        daysBefore: 0,
      },
    ];

    const safeCustomerName = (vipData.customerName.trim() || 'Customer').slice(0, 120);
    const safePlate = (vipData.carPlateNumber.trim() || 'N/A').slice(0, 20);

    for (const item of items) {
      const ref = doc(db, 'reminders', item.id);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const existingData = snap.data();
        if (existingData?.status === 'Completed') {
          continue;
        }
        batch.update(ref, {
          title: item.title,
          customerName: safeCustomerName,
          carPlateNumber: safePlate,
          dueDate: item.dueDate,
          daysBefore: item.daysBefore,
          status: existingData?.status === 'Notified' ? 'Notified' : 'Pending',
          assignedAdvisorId: vipData.assignedAdvisorId,
          visibleToUids: vipData.visibleToUids,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          type: item.type,
          targetId: vipId,
          targetCollection: 'vipCustomers',
          title: item.title,
          customerName: safeCustomerName,
          carPlateNumber: safePlate,
          dueDate: item.dueDate,
          daysBefore: item.daysBefore,
          status: 'Pending',
          assignedAdvisorId: vipData.assignedAdvisorId,
          ownerId: user.uid,
          visibleToUids: vipData.visibleToUids,
          isDemo: vipData.isDemo,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  };

  const handleSaveVip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setActionMsg(null);

    const advisorId = assignedAdvisorId || user.uid;
    const advisorName =
      teamMembers.find((m) => m.uid === advisorId)?.displayName ||
      profile?.displayName ||
      'Advisor';
    const visibleToUids = buildVisibleUids(advisorId);
    const payload = {
      customerName: customerName.trim().slice(0, 120),
      phoneNumber: phoneNumber.trim().slice(0, 30),
      registrationDate: registrationDate.trim().slice(0, 20),
      carModel,
      carPlateNumber: carPlateNumber.trim().toUpperCase().slice(0, 20),
      insuranceExpiryDate,
      roadTaxExpiryDate,
      remarks: remarks.trim().slice(0, 1000),
      assignedAdvisorId: advisorId,
      assignedAdvisorName: advisorName.slice(0, 100),
      visibleToUids,
    };

    try {
      if (editingVip) {
        await updateDoc(doc(db, 'vipCustomers', editingVip.id), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        await syncReminderDocs(editingVip.id, {
          ...payload,
          ownerId: editingVip.ownerId,
          isDemo: editingVip.isDemo,
        });
        setSelectedVipId(editingVip.id);
      } else {
        const createdRef = await addDoc(collection(db, 'vipCustomers'), {
          ...payload,
          driveFiles: [],
          ownerId: user.uid,
          isDemo: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await syncReminderDocs(createdRef.id, {
          ...payload,
          ownerId: user.uid,
          isDemo: false,
        });
        setSelectedVipId(createdRef.id);
      }
      setShowFormModal(false);
    } catch (err) {
      handleFirestoreError(
        err,
        editingVip ? OperationType.UPDATE : OperationType.CREATE,
        'vipCustomers'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedVip) return;

    setUploading(true);
    setActionMsg(null);
    try {
      const uploadedMeta = await uploadVipDocumentToDrive({
        file,
        docType: uploadDocType,
        customerName: selectedVip.customerName,
        plateNumber: selectedVip.carPlateNumber,
      });

      const updatedFiles = [...(selectedVip.driveFiles || []), uploadedMeta].slice(0, 10);
      await updateDoc(doc(db, 'vipCustomers', selectedVip.id), {
        driveFiles: updatedFiles,
        updatedAt: serverTimestamp(),
      });
      setActionMsg({
        type: 'ok',
        text: `${uploadDocType} uploaded to Drive.`,
      });
    } catch (err) {
      setActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmDeleteFile = async () => {
    if (!deleteFileTarget) return;
    setBusyConfirm(true);
    setActionMsg(null);
    try {
      await deleteDriveFile(deleteFileTarget.file.fileId);
      const remaining = (deleteFileTarget.vip.driveFiles || []).filter(
        (f) => f.fileId !== deleteFileTarget.file.fileId
      );
      await updateDoc(doc(db, 'vipCustomers', deleteFileTarget.vip.id), {
        driveFiles: remaining,
        updatedAt: serverTimestamp(),
      });
      setDeleteFileTarget(null);
      setActionMsg({ type: 'ok', text: 'File removed.' });
    } catch (err) {
      setActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Remove failed.',
      });
    } finally {
      setBusyConfirm(false);
    }
  };

  const handleSyncToGoogleCalendar = async (vip: VipCustomer) => {
    if (!user) return;
    setSyncingCalendar(true);
    setActionMsg(null);
    try {
      if (!googleConnected) {
        await connectGoogleWorkspace();
      }
      const eventsToCreate = [
        {
          reminderId: `${vip.id}_ins_30`,
          type: 'Insurance 30d' as const,
          daysBefore: 30,
          date: subtractDaysIso(vip.insuranceExpiryDate, 30),
          summary: `[Proton VIP] 30d Insurance Renewal Alert — ${vip.customerName} (${vip.carPlateNumber})`,
          description: `Model: Proton ${vip.carModel}\nInsurance Expiry: ${vip.insuranceExpiryDate}\nPhone: ${vip.phoneNumber}`,
        },
        {
          reminderId: `${vip.id}_ins_14`,
          type: 'Insurance 14d' as const,
          daysBefore: 14,
          date: subtractDaysIso(vip.insuranceExpiryDate, 14),
          summary: `[Proton VIP] 14d Insurance Renewal Alert — ${vip.customerName} (${vip.carPlateNumber})`,
          description: `Model: Proton ${vip.carModel}\nInsurance Expiry: ${vip.insuranceExpiryDate}\nPhone: ${vip.phoneNumber}`,
        },
        {
          reminderId: `${vip.id}_ins_7`,
          type: 'Insurance 7d' as const,
          daysBefore: 7,
          date: subtractDaysIso(vip.insuranceExpiryDate, 7),
          summary: `[Proton VIP] URGENT 7d Insurance Expiry — ${vip.customerName} (${vip.carPlateNumber})`,
          description: `Model: Proton ${vip.carModel}\nInsurance Expiry: ${vip.insuranceExpiryDate}\nPhone: ${vip.phoneNumber}`,
        },
        {
          reminderId: `${vip.id}_roadtax`,
          type: 'Road Tax' as const,
          daysBefore: 0,
          date: vip.roadTaxExpiryDate,
          summary: `[Proton VIP] Road Tax Expiry — ${vip.customerName} (${vip.carPlateNumber})`,
          description: `Model: Proton ${vip.carModel}\nRoad Tax Expiry: ${vip.roadTaxExpiryDate}\nPhone: ${vip.phoneNumber}`,
        },
      ];

      const safeCustomerName = (vip.customerName.trim() || 'Customer').slice(0, 120);
      const safePlate = (vip.carPlateNumber.trim() || 'N/A').slice(0, 20);
      const safeVisibleUids =
        Array.isArray(vip.visibleToUids) && vip.visibleToUids.length > 0
          ? vip.visibleToUids.slice(0, 20)
          : buildVisibleUids(vip.assignedAdvisorId);

      for (const item of eventsToCreate) {
        let reminderId = item.reminderId;
        let reminderRef = doc(db, 'reminders', reminderId);
        let snapExists = false;
        let existingEventId = '';

        try {
          const snap = await getDoc(reminderRef);
          if (snap.exists()) {
            const snapData = snap.data();
            if (snapData?.status === 'Completed') {
              reminderId = `${item.reminderId}_${Date.now()}`.slice(0, 128);
              reminderRef = doc(db, 'reminders', reminderId);
              snapExists = false;
            } else {
              snapExists = true;
              if (typeof snapData?.googleCalendarEventId === 'string') {
                existingEventId = snapData.googleCalendarEventId;
              }
            }
          }
        } catch (fsErr) {
          handleFirestoreError(fsErr, OperationType.GET, `reminders/${reminderId}`);
        }

        const syncedEvent = existingEventId
          ? await updateGoogleCalendarEvent(existingEventId, {
              summary: item.summary,
              description: item.description,
              allDayDate: item.date,
            })
          : await createGoogleCalendarEvent({
              summary: item.summary,
              description: item.description,
              allDayDate: item.date,
              reminderMinutes: 540,
            });

        const safeTitle = item.summary.slice(0, 200);
        const safeEventId = syncedEvent.eventId.slice(0, 200);
        const safeHtmlLink = syncedEvent.htmlLink.slice(0, 500);

        try {
          if (snapExists) {
            await updateDoc(reminderRef, {
              title: safeTitle,
              customerName: safeCustomerName,
              carPlateNumber: safePlate,
              dueDate: item.date,
              daysBefore: item.daysBefore,
              status: 'Notified',
              googleCalendarEventId: safeEventId,
              googleCalendarHtmlLink: safeHtmlLink,
              assignedAdvisorId: vip.assignedAdvisorId,
              visibleToUids: safeVisibleUids,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(reminderRef, {
              type: item.type,
              targetId: vip.id,
              targetCollection: 'vipCustomers',
              title: safeTitle,
              customerName: safeCustomerName,
              carPlateNumber: safePlate,
              dueDate: item.date,
              daysBefore: item.daysBefore,
              status: 'Notified',
              googleCalendarEventId: safeEventId,
              googleCalendarHtmlLink: safeHtmlLink,
              assignedAdvisorId: vip.assignedAdvisorId,
              ownerId: user.uid,
              visibleToUids: safeVisibleUids,
              isDemo: vip.isDemo,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (fsErr) {
          handleFirestoreError(fsErr, OperationType.WRITE, `reminders/${reminderId}`);
        }
      }

      try {
        await updateDoc(doc(db, 'vipCustomers', vip.id), {
          calendarSyncedAt: new Date().toISOString(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.UPDATE, `vipCustomers/${vip.id}`);
      }

      setActionMsg({
        type: 'ok',
        text: 'Renewal events synced to Google Calendar.',
      });
    } catch (err) {
      setActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Calendar sync failed.',
      });
    } finally {
      setSyncingCalendar(false);
    }
  };

  const handleConfirmDeleteVip = async () => {
    if (!deleteVipTarget) return;
    setBusyConfirm(true);
    try {
      await deleteDoc(doc(db, 'vipCustomers', deleteVipTarget.id));
      if (selectedVipId === deleteVipTarget.id) setSelectedVipId(null);
      setDeleteVipTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `vipCustomers/${deleteVipTarget.id}`);
    } finally {
      setBusyConfirm(false);
    }
  };

  const handleConnectGoogle = async () => {
    setActionMsg(null);
    try {
      const connectedEmail = await connectGoogleWorkspace();
      setActionMsg({
        type: 'ok',
        text: connectedEmail
          ? `Connected to ${connectedEmail} (Google Drive & Calendar).`
          : 'Google Drive & Calendar connected.',
      });
    } catch (err) {
      setActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to connect Google.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[#0A1428]">VIPs</h1>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#C8102E] to-[#B00D28] hover:brightness-110 rounded-xl shadow-[0_4px_12px_-3px_rgba(200,16,46,0.4)] transition-all whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          New VIP
        </button>
      </div>

      {/* Filters */}
      <div className="surface-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search name, plate, or phone..."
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
            value={filterExpiry}
            onChange={(e) =>
              setFilterExpiry(e.target.value as 'ALL' | '7' | '14' | '30')
            }
            className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
          >
            <option value="ALL">All Expiries</option>
            <option value="7">≤ 7 Days</option>
            <option value="14">≤ 14 Days</option>
            <option value="30">≤ 30 Days</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Directory */}
        <div
          className={`${
            selectedVip ? 'lg:col-span-7' : 'lg:col-span-12'
          } surface-card rounded-2xl overflow-hidden`}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6FA]/90 border-b border-slate-200/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-5">Customer</th>
                  <th className="py-3 px-4">Vehicle</th>
                  <th className="py-3 px-4">Insurance</th>
                  <th className="py-3 px-4">Road Tax</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {visibleCustomers.map((vip) => {
                  const insDays = daysUntil(vip.insuranceExpiryDate);
                  const isSelected = selectedVipId === vip.id;
                  return (
                    <tr
                      key={vip.id}
                      onClick={() => {
                        setSelectedVipId(vip.id);
                        setActionMsg(null);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#FAFBFD] shadow-[inset_3px_0_0_#0A1428]'
                          : 'hover:bg-[#F7F9FC]'
                      }`}
                    >
                      <td className="py-3.5 px-5">
                        <div className="font-semibold text-[#0A1428]">
                          {vip.customerName}
                          {vip.isDemo && (
                            <span className="ml-2 text-[11px] font-normal text-amber-700">
                              Demo
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                          {vip.phoneNumber}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-slate-800">{vip.carModel}</div>
                        <div className="text-xs font-mono text-slate-500">
                          {vip.carPlateNumber}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-mono tabular-nums text-xs text-slate-800">
                          {vip.insuranceExpiryDate}
                        </div>
                        <div
                          className={`text-[11px] font-medium mt-0.5 ${
                            insDays <= 7
                              ? 'text-[#C8102E]'
                              : insDays <= 14
                                ? 'text-amber-700'
                                : 'text-slate-400'
                          }`}
                        >
                          {insDays < 0 ? 'Expired' : `${insDays}d`}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-600">
                        {vip.roadTaxExpiryDate}
                      </td>
                      <td
                        className="py-3.5 px-5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(vip)}
                            className="p-1.5 text-slate-400 hover:text-[#0A1428] rounded-lg hover:bg-slate-100"
                            title="Edit"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {(isAdmin || vip.ownerId === user?.uid) && (
                            <button
                              type="button"
                              onClick={() => setDeleteVipTarget(vip)}
                              className="p-1.5 text-slate-400 hover:text-[#C8102E] rounded-lg hover:bg-red-50"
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
                {visibleCustomers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                      No VIPs found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Profile Detail Drawer */}
        {selectedVip && (
          <div className="lg:col-span-5 surface-card rounded-2xl p-6 divide-y divide-slate-200/60">
            <div className="flex items-start justify-between gap-3 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-[#0A1428]">
                  {selectedVip.customerName}
                </h2>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  {selectedVip.carPlateNumber} · {selectedVip.carModel}
                  {selectedVip.registrationDate ? ` · ${selectedVip.registrationDate}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVipId(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {actionMsg && (
              <div className="py-3">
                <div
                  className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
                    actionMsg.type === 'ok'
                      ? 'bg-emerald-50/80 text-emerald-700'
                      : 'bg-red-50/80 text-red-700'
                  }`}
                >
                  {actionMsg.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{actionMsg.text}</span>
                </div>
              </div>
            )}

            {!googleConnected && (
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Connect Google for Drive & Calendar.
                </span>
                <button
                  type="button"
                  disabled={googleConnecting}
                  onClick={handleConnectGoogle}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] disabled:opacity-60 rounded-lg whitespace-nowrap"
                >
                  {googleConnecting ? 'Connecting...' : 'Connect'}
                </button>
              </div>
            )}

            {/* Metadata */}
            <div className="py-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-400 block">Phone</span>
                <span className="font-mono font-medium text-slate-900">
                  {selectedVip.phoneNumber}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Email</span>
                <span className="font-medium text-slate-900 break-all">
                  {selectedVip.email || '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Insurance</span>
                <span className="font-mono font-semibold text-slate-900">
                  {selectedVip.insuranceExpiryDate}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Road Tax</span>
                <span className="font-mono font-semibold text-slate-900">
                  {selectedVip.roadTaxExpiryDate}
                </span>
              </div>
              {selectedVip.remarks && (
                <div className="col-span-2">
                  <span className="text-slate-400 block">Remarks</span>
                  <span className="text-slate-700">{selectedVip.remarks}</span>
                </div>
              )}
            </div>

            {/* Drive Documents */}
            <div className="py-4 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Documents
              </h3>

              <div className="flex items-center gap-2">
                <select
                  value={uploadDocType}
                  onChange={(e) =>
                    setUploadDocType(e.target.value as 'Geran' | 'Insurance Policy')
                  }
                  className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-2"
                >
                  <option value="Geran">Geran</option>
                  <option value="Insurance Policy">Insurance</option>
                </select>

                <label
                  className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl border border-dashed border-slate-300 cursor-pointer transition-colors ${
                    uploading
                      ? 'bg-[#F4F6FA] text-slate-400'
                      : 'bg-[#F4F6FA]/70 text-[#0A1428] hover:bg-[#EAEFF6]'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Uploading...' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    disabled={uploading}
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="space-y-2">
                {(selectedVip.driveFiles || []).map((file) => (
                  <div
                    key={file.fileId}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#F4F6FA]/80 border border-slate-200/50"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-[#0A1428] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 truncate">
                          {file.fileName}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {file.docType} · {file.uploadedAt.slice(0, 10)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <a
                        href={file.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 text-slate-600 hover:text-[#0A1428] rounded-lg"
                        title="Open in Drive"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteFileTarget({ vip: selectedVip, file })
                        }
                        className="p-1.5 text-slate-400 hover:text-[#C8102E] rounded-lg"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                {(selectedVip.driveFiles || []).length === 0 && (
                  <p className="text-xs text-slate-400 py-1">No files uploaded.</p>
                )}
              </div>
            </div>

            {/* Renewal Reminder Schedule */}
            <div className="pt-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Reminders
                </h3>
                {selectedVip.calendarSyncedAt && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Synced
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs font-mono tabular-nums">
                <div className="p-2.5 rounded-xl bg-[#F4F6FA]/80">
                  <div className="text-[11px] text-slate-500 font-sans">30d Prior</div>
                  <div className="font-semibold text-[#0A1428] mt-0.5">
                    {subtractDaysIso(selectedVip.insuranceExpiryDate, 30)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50/60">
                  <div className="text-[11px] text-amber-700 font-sans">14d Prior</div>
                  <div className="font-semibold text-[#0A1428] mt-0.5">
                    {subtractDaysIso(selectedVip.insuranceExpiryDate, 14)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-red-50/70">
                  <div className="text-[11px] text-[#C8102E] font-sans font-medium">7d Prior</div>
                  <div className="font-semibold text-[#C8102E] mt-0.5">
                    {subtractDaysIso(selectedVip.insuranceExpiryDate, 7)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[#F4F6FA]/80">
                  <div className="text-[11px] text-slate-500 font-sans">Road Tax</div>
                  <div className="font-semibold text-[#0A1428] mt-0.5">
                    {selectedVip.roadTaxExpiryDate}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={syncingCalendar}
                onClick={() => handleSyncToGoogleCalendar(selectedVip)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl transition-colors disabled:opacity-60"
              >
                <CalendarPlus className="w-4 h-4" />
                {syncingCalendar ? 'Syncing...' : 'Sync Renewals'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit VIP Modal */}
      {showFormModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white border border-slate-200/80 rounded-2xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingVip ? 'Edit VIP' : 'New VIP'}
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
              onSubmit={handleSaveVip}
              className="p-6 space-y-4 max-h-[80vh] overflow-y-auto"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="0123456789"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Reg Date
                  </label>
                  <input
                    type="date"
                    value={registrationDate}
                    onChange={(e) => setRegistrationDate(e.target.value)}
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
                    Plate *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    value={carPlateNumber}
                    onChange={(e) => setCarPlateNumber(e.target.value)}
                    placeholder="VKL8821"
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Insurance Expiry *
                  </label>
                  <input
                    type="date"
                    required
                    value={insuranceExpiryDate}
                    onChange={(e) => setInsuranceExpiryDate(e.target.value)}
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
                    value={roadTaxExpiryDate}
                    onChange={(e) => setRoadTaxExpiryDate(e.target.value)}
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
                  {saving ? 'Saving...' : editingVip ? 'Update' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteVipTarget)}
        title="Delete VIP?"
        description={`Remove ${deleteVipTarget?.customerName} (${deleteVipTarget?.carPlateNumber})?`}
        confirmLabel="Delete"
        loading={busyConfirm}
        onConfirm={handleConfirmDeleteVip}
        onCancel={() => setDeleteVipTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteFileTarget)}
        title="Delete Drive File?"
        description={`Delete "${deleteFileTarget?.file.fileName}" from Google Drive?`}
        confirmLabel="Delete"
        loading={busyConfirm}
        onConfirm={handleConfirmDeleteFile}
        onCancel={() => setDeleteFileTarget(null)}
      />

      <ManageModelsModal
        open={showModelModal}
        onClose={() => setShowModelModal(false)}
        onModelAdded={(addedName) => setCarModel(addedName)}
      />
    </div>
  );
};
