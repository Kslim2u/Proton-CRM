import React, { useMemo, useState } from 'react';
import {
  Plus,
  Calendar as CalendarIcon,
  ExternalLink,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from '../lib/firebase';
import {
  createGoogleCalendarEvent,
  updateGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
} from '../lib/googleWorkspace';
import { useAuth } from '../context/AuthContext';
import { useSalesData } from '../context/SalesDataContext';
import {
  TASK_CATEGORIES,
  TASK_STATUSES,
  Task,
  TaskCategory,
  TaskStatus,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';

type ViewMode = 'calendar' | 'weekly' | 'daily';

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const TodoView: React.FC = () => {
  const {
    user,
    profile,
    teamMembers,
    googleConnected,
    googleConnecting,
    connectGoogleWorkspace,
    isAdmin,
  } = useAuth();
  const { filteredTasks, buildVisibleUids } = useSalesData();

  const [viewMode, setViewMode] = useState<ViewMode>('calendar');
  const [anchorDate, setAnchorDate] = useState<string>(() => toLocalIsoDate(new Date()));
  const [filterCategory, setFilterCategory] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  const [showModal, setShowModal] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TaskCategory>('Test Drive Appointment');
  const [dateTime, setDateTime] = useState(`${toLocalIsoDate(new Date())}T10:00`);
  const [location, setLocation] = useState('');
  const [assignedPersonId, setAssignedPersonId] = useState('');
  const [reminderMinutes, setReminderMinutes] = useState(30);
  const [status, setStatus] = useState<TaskStatus>('Pending');
  const [remarks, setRemarks] = useState('');
  const [syncToCalendar, setSyncToCalendar] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const visibleTasks = useMemo(() => {
    return filteredTasks
      .filter((t) => {
        if (filterCategory !== 'ALL' && t.category !== filterCategory) return false;
        if (filterStatus !== 'ALL' && t.status !== filterStatus) return false;
        return true;
      })
      .sort((a, b) => a.dateTime.localeCompare(b.dateTime));
  }, [filteredTasks, filterCategory, filterStatus]);

  const monthGrid = useMemo(() => {
    const base = new Date(`${anchorDate}T00:00:00`);
    const year = base.getFullYear();
    const month = base.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: { dateIso: string | null; dayNum: number | null }[] = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateIso: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(year, month, d);
      cells.push({ dateIso: toLocalIsoDate(dt), dayNum: d });
    }
    return {
      monthTitle: base.toLocaleString('en-US', { month: 'long', year: 'numeric' }),
      cells,
    };
  }, [anchorDate]);

  const weekDays = useMemo(() => {
    const base = new Date(`${anchorDate}T00:00:00`);
    const day = base.getDay();
    const sunday = new Date(base);
    sunday.setDate(base.getDate() - day);

    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(sunday);
      d.setDate(sunday.getDate() + i);
      return {
        dateIso: toLocalIsoDate(d),
        label: d.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
      };
    });
  }, [anchorDate]);

  const shiftDate = (direction: -1 | 1) => {
    const base = new Date(`${anchorDate}T00:00:00`);
    if (viewMode === 'calendar') {
      base.setMonth(base.getMonth() + direction);
    } else if (viewMode === 'weekly') {
      base.setDate(base.getDate() + direction * 7);
    } else {
      base.setDate(base.getDate() + direction);
    }
    setAnchorDate(toLocalIsoDate(base));
  };

  const openCreateModal = (dateOverride?: string) => {
    setEditingTask(null);
    setTitle('');
    setCategory('Test Drive Appointment');
    setDateTime(`${dateOverride || anchorDate}T10:00`);
    setLocation('');
    setAssignedPersonId(user?.uid || '');
    setReminderMinutes(30);
    setStatus('Pending');
    setRemarks('');
    setSyncToCalendar(googleConnected);
    setFeedback(null);
    setShowModal(true);
  };

  const openEditModal = (task: Task) => {
    setEditingTask(task);
    setTitle(task.title);
    setCategory(task.category);
    setDateTime(task.dateTime);
    setLocation(task.location || '');
    setAssignedPersonId(task.assignedPersonId);
    setReminderMinutes(task.reminderMinutes ?? 30);
    setStatus(task.status);
    setRemarks(task.remarks || '');
    setSyncToCalendar(Boolean(task.googleCalendarEventId));
    setFeedback(null);
    setShowModal(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setFeedback(null);

    const personId = assignedPersonId || user.uid;
    const personName =
      teamMembers.find((m) => m.uid === personId)?.displayName ||
      profile?.displayName ||
      'Advisor';

    let calEventId = editingTask?.googleCalendarEventId || '';
    let calHtmlLink = editingTask?.googleCalendarHtmlLink || '';

    try {
      if (syncToCalendar && googleConnected) {
        const eventSummary = `[${category}] ${title.trim()}`;
        const existingContact = editingTask?.customerContact || '';
        const eventDesc = `Customer: ${existingContact || 'N/A'}\nAssigned: ${personName}\nStatus: ${status}\n${remarks}`;

        if (calEventId) {
          const updated = await updateGoogleCalendarEvent(calEventId, {
            summary: eventSummary,
            description: eventDesc,
            location,
            startDateTime: dateTime,
          });
          calEventId = updated.eventId;
          calHtmlLink = updated.htmlLink;
        } else {
          const created = await createGoogleCalendarEvent({
            summary: eventSummary,
            description: eventDesc,
            location,
            startDateTime: dateTime,
            reminderMinutes: Number(reminderMinutes) || 30,
          });
          calEventId = created.eventId;
          calHtmlLink = created.htmlLink;
        }
      }

      const payload = {
        title: title.trim().slice(0, 160),
        category,
        dateTime: dateTime.slice(0, 40),
        customerContact: (editingTask?.customerContact || '').trim().slice(0, 150),
        location: location.trim().slice(0, 200),
        assignedPersonId: personId,
        assignedPersonName: personName.slice(0, 100),
        reminderMinutes: Math.max(0, Math.min(43200, Number(reminderMinutes) || 30)),
        status,
        remarks: remarks.trim().slice(0, 1000),
        googleCalendarEventId: calEventId,
        googleCalendarHtmlLink: calHtmlLink,
        visibleToUids: buildVisibleUids(personId),
      };

      if (editingTask) {
        await updateDoc(doc(db, 'tasks', editingTask.id), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
      } else {
        await addDoc(collection(db, 'tasks'), {
          ...payload,
          ownerId: user.uid,
          isDemo: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      setShowModal(false);
      setFeedback({
        type: 'ok',
        text: calEventId ? 'Saved & synced.' : 'Task saved.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Save failed.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleComplete = async (task: Task) => {
    const nextStatus: TaskStatus =
      task.status === 'Completed' ? 'Pending' : 'Completed';
    try {
      await updateDoc(doc(db, 'tasks', task.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${task.id}`);
    }
  };

  const handleSyncSingleTaskToCalendar = async (task: Task) => {
    setFeedback(null);
    try {
      const created = await createGoogleCalendarEvent({
        summary: `[${task.category}] ${task.title}`,
        description: `Customer: ${task.customerContact || 'N/A'}\nAssigned: ${task.assignedPersonName || ''}\n${task.remarks || ''}`,
        location: task.location || '',
        startDateTime: task.dateTime,
        reminderMinutes: task.reminderMinutes ?? 30,
      });
      await updateDoc(doc(db, 'tasks', task.id), {
        googleCalendarEventId: created.eventId,
        googleCalendarHtmlLink: created.htmlLink,
        updatedAt: serverTimestamp(),
      });
      setFeedback({ type: 'ok', text: `Synced "${task.title}".` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Sync failed.',
      });
    }
  };

  const handleConfirmDeleteTask = async () => {
    if (!deleteTarget) return;
    setBusyDelete(true);
    try {
      if (deleteTarget.googleCalendarEventId && googleConnected) {
        await deleteGoogleCalendarEvent(deleteTarget.googleCalendarEventId);
      }
      await deleteDoc(doc(db, 'tasks', deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Delete failed.',
      });
    } finally {
      setBusyDelete(false);
    }
  };

  const displayedTableTasks =
    viewMode === 'daily'
      ? visibleTasks.filter((t) => t.dateTime.startsWith(anchorDate))
      : visibleTasks;

  const handleConnectGoogle = async () => {
    setFeedback(null);
    try {
      await connectGoogleWorkspace();
      setFeedback({ type: 'ok', text: 'Google Calendar connected.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to connect Google.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[#0A1428]">To Do</h1>

        <div className="flex items-center gap-2">
          {!googleConnected && (
            <button
              type="button"
              disabled={googleConnecting}
              onClick={handleConnectGoogle}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200/90 hover:bg-[#F7F9FC] disabled:opacity-60 rounded-xl shadow-2xs whitespace-nowrap"
            >
              {googleConnecting ? 'Connecting...' : 'Connect Google'}
            </button>
          )}
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#C8102E] to-[#B00D28] hover:brightness-110 rounded-xl shadow-[0_4px_12px_-3px_rgba(200,16,46,0.4)] transition-all whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Task
          </button>
        </div>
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

      {/* Toolbar */}
      <div className="surface-card rounded-2xl p-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#EAEFF6] rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                viewMode === 'calendar'
                  ? 'bg-white text-[#0A1428] shadow-xs'
                  : 'text-slate-600 hover:text-[#0A1428]'
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => setViewMode('weekly')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                viewMode === 'weekly'
                  ? 'bg-white text-[#0A1428] shadow-xs'
                  : 'text-slate-600 hover:text-[#0A1428]'
              }`}
            >
              Week
            </button>
            <button
              type="button"
              onClick={() => setViewMode('daily')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                viewMode === 'daily'
                  ? 'bg-white text-[#0A1428] shadow-xs'
                  : 'text-slate-600 hover:text-[#0A1428]'
              }`}
            >
              Day
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => shiftDate(-1)}
              className="p-1.5 rounded-lg border border-slate-200/90 bg-[#F4F6FA]/70 hover:bg-white"
              aria-label="Previous"
            >
              <ChevronLeft className="w-4 h-4 text-slate-600" />
            </button>
            <input
              type="date"
              value={anchorDate}
              onChange={(e) => e.target.value && setAnchorDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-200/90 rounded-lg bg-[#F4F6FA]/70 focus:bg-white focus:border-[#0A1428]"
            />
            <button
              type="button"
              onClick={() => shiftDate(1)}
              className="p-1.5 rounded-lg border border-slate-200/90 bg-[#F4F6FA]/70 hover:bg-white"
              aria-label="Next"
            >
              <ChevronRight className="w-4 h-4 text-slate-600" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
          >
            <option value="ALL">All Categories</option>
            {TASK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="text-xs font-medium bg-[#F4F6FA]/70 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:border-[#0A1428]"
          >
            <option value="ALL">All Status</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Task List (on top of Calendar / Weekly Views) */}
      <div className="surface-card rounded-2xl overflow-hidden">
        <div className="px-6 py-4 bg-[#F4F6FA]/80 border-b border-slate-200/70 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#0A1428]">
            {viewMode === 'daily' ? anchorDate : 'Tasks'}
          </h2>
          <span className="text-xs font-mono tabular-nums font-semibold text-[#0A1428] bg-white px-2.5 py-0.5 rounded-md border border-slate-200/80">
            {displayedTableTasks.length}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F6FA]/90 border-b border-slate-200/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-5 w-10"></th>
                <th className="py-3 px-4">Task</th>
                <th className="py-3 px-4">When</th>
                <th className="py-3 px-4">Contact / Place</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {displayedTableTasks.map((task) => {
                const locked = task.status === 'Completed' && !isAdmin;
                return (
                  <tr key={task.id} className="hover:bg-[#F7F9FC] transition-colors">
                    <td className="py-3 px-5">
                      <input
                        type="checkbox"
                        checked={task.status === 'Completed'}
                        disabled={locked}
                        onChange={() => handleToggleComplete(task)}
                        className="rounded border-slate-300"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <div
                        className={`font-medium ${
                          task.status === 'Completed'
                            ? 'line-through text-slate-400'
                            : 'text-slate-900'
                        }`}
                      >
                        {task.title}
                        {task.isDemo && (
                          <span className="ml-2 text-[11px] font-normal text-amber-700 no-underline">
                            Demo
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400">{task.category}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600">
                      {task.dateTime.replace('T', ' ')}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div>{task.customerContact || '—'}</div>
                      <div className="text-slate-400">{task.location || '—'}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          task.status === 'Completed'
                            ? 'text-emerald-700'
                            : task.status === 'In Progress'
                              ? 'text-indigo-700'
                              : 'text-amber-700'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            task.status === 'Completed'
                              ? 'bg-emerald-600'
                              : task.status === 'In Progress'
                                ? 'bg-indigo-600'
                                : 'bg-amber-500'
                          }`}
                        />
                        {task.status}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {task.googleCalendarHtmlLink ? (
                          <a
                            href={task.googleCalendarHtmlLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-lg"
                            title="Open Calendar"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSyncSingleTaskToCalendar(task)}
                            className="p-1.5 text-slate-500 hover:text-[#0A1428] hover:bg-slate-100 rounded-lg"
                            title="Sync Calendar"
                          >
                            <CalendarIcon className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => openEditModal(task)}
                          className="p-1.5 text-slate-400 hover:text-[#0A1428] hover:bg-slate-100 rounded-lg disabled:opacity-40"
                          title="Edit"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {(isAdmin || task.ownerId === user?.uid) && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(task)}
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
              {displayedTableTasks.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                    No tasks scheduled.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Calendar View */}
      {viewMode === 'calendar' && (
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="px-6 py-4 bg-[#F4F6FA]/80 border-b border-slate-200/70 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0A1428]">
              {monthGrid.monthTitle}
            </h2>
          </div>
          <div className="grid grid-cols-7 bg-[#F4F6FA]/90 border-b border-slate-200/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-2.5 px-3 text-center">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-200/60">
            {monthGrid.cells.map((cell, idx) => {
              const dayTasks = cell.dateIso
                ? visibleTasks.filter((t) => t.dateTime.startsWith(cell.dateIso!))
                : [];
              const isSelected = cell.dateIso === anchorDate;
              return (
                <div
                  key={idx}
                  onClick={() => cell.dateIso && setAnchorDate(cell.dateIso)}
                  className={`min-h-[104px] p-2 transition-colors ${
                    cell.dateIso
                      ? isSelected
                        ? 'bg-[#FAFBFD] ring-1 ring-inset ring-[#0A1428]/20 cursor-pointer'
                        : 'bg-white hover:bg-[#F7F9FC] cursor-pointer'
                      : 'bg-[#F4F6FA]/60'
                  }`}
                >
                  {cell.dayNum && (
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`text-xs font-mono font-semibold ${
                          isSelected ? 'text-[#C8102E]' : 'text-slate-700'
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCreateModal(cell.dateIso!);
                        }}
                        className="text-xs text-slate-400 hover:text-[#0A1428]"
                      >
                        +
                      </button>
                    </div>
                  )}
                  <div className="space-y-1">
                    {dayTasks.slice(0, 3).map((t) => (
                      <div
                        key={t.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditModal(t);
                        }}
                        className={`px-1.5 py-0.5 rounded text-[11px] truncate font-medium ${
                          t.status === 'Completed'
                            ? 'bg-emerald-50 text-emerald-700 line-through'
                            : t.status === 'In Progress'
                              ? 'bg-indigo-50 text-indigo-800'
                              : 'bg-[#0A1428]/[0.06] text-[#0A1428]'
                        }`}
                      >
                        {t.dateTime.slice(11, 16)} {t.title}
                      </div>
                    ))}
                    {dayTasks.length > 3 && (
                      <div className="text-[10px] text-slate-400 pl-1">
                        +{dayTasks.length - 3}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Weekly View */}
      {viewMode === 'weekly' && (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekDays.map((day) => {
            const dayTasks = visibleTasks.filter((t) =>
              t.dateTime.startsWith(day.dateIso)
            );
            return (
              <div
                key={day.dateIso}
                className="surface-card rounded-2xl overflow-hidden flex flex-col min-h-[240px]"
              >
                <div className="px-3 py-2.5 bg-[#F4F6FA]/85 border-b border-slate-200/70 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0A1428]">{day.label}</span>
                  <button
                    type="button"
                    onClick={() => openCreateModal(day.dateIso)}
                    className="text-xs text-slate-400 hover:text-[#0A1428]"
                  >
                    +
                  </button>
                </div>
                <div className="p-2.5 space-y-2 flex-1">
                  {dayTasks.map((task) => (
                    <div
                      key={task.id}
                      onClick={() => openEditModal(task)}
                      className="p-2 rounded-xl bg-[#F4F6FA]/80 hover:bg-[#EAEFF6] cursor-pointer space-y-0.5 transition-colors"
                    >
                      <div className="text-[11px] font-mono text-slate-500">
                        {task.dateTime.slice(11, 16) || 'All day'}
                      </div>
                      <div className="text-xs font-medium text-[#0A1428]">
                        {task.title}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Task Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl bg-white border border-slate-200/80 rounded-2xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingTask ? 'Edit Task' : 'New Task'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTask} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Title *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="S70 RS Test Drive"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TaskCategory)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {TASK_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Date & Time *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={dateTime}
                    onChange={(e) => setDateTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncToCalendar}
                      disabled={!googleConnected}
                      onChange={(e) => setSyncToCalendar(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Sync Calendar
                  </label>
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
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl"
                >
                  {saving ? 'Saving...' : editingTask ? 'Update' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Task?"
        description={
          deleteTarget?.googleCalendarEventId
            ? `Delete "${deleteTarget?.title}" and remove its Calendar event?`
            : `Delete "${deleteTarget?.title}"?`
        }
        confirmLabel="Delete"
        loading={busyDelete}
        onConfirm={handleConfirmDeleteTask}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
