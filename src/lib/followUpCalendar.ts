import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from './firebase';
import {
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  updateGoogleCalendarEvent,
} from './googleWorkspace';
import { Reminder } from '../types';

export interface SyncFollowUpParams {
  kind: 'Lead Follow Up' | 'Booking Follow Up';
  targetId: string;
  targetCollection: 'leads' | 'bookings';
  customerName: string;
  phone?: string;
  model: string;
  carPlateNumber?: string;
  nextFollowUpDate: string;
  followUpTime?: string; // HH:mm, e.g. '09:30'
  reminderMinutes?: number;
  notes?: string;
  assignedAdvisorId: string;
  ownerId: string;
  visibleToUids: string[];
  isDemo: boolean;
  existingReminder?: Reminder | null;
}

export function getFollowUpReminderId(
  targetCollection: 'leads' | 'bookings',
  targetId: string
): string {
  return `followup_${targetCollection === 'leads' ? 'lead' : 'booking'}_${targetId}`;
}

export function pickActiveFollowUpReminder(
  reminders: Reminder[],
  targetCollection: 'leads' | 'bookings',
  targetId: string
): Reminder | null {
  const expectedType =
    targetCollection === 'leads' ? 'Lead Follow Up' : 'Booking Follow Up';
  const matches = reminders.filter(
    (r) =>
      r.targetCollection === targetCollection &&
      r.targetId === targetId &&
      r.type === expectedType
  );
  if (matches.length === 0) return null;

  const active = matches.filter((r) => r.status !== 'Completed');
  const pool = active.length > 0 ? active : matches;
  return (
    pool.find((r) => Boolean(r.googleCalendarEventId || r.googleCalendarHtmlLink)) ||
    pool[0]
  );
}

export async function syncFollowUpToGoogleCalendar(
  params: SyncFollowUpParams
): Promise<{
  reminderId: string;
  eventId: string;
  htmlLink: string;
  updatedExisting: boolean;
}> {
  const {
    kind,
    targetId,
    targetCollection,
    customerName,
    phone,
    model,
    carPlateNumber,
    nextFollowUpDate,
    followUpTime = '09:30',
    reminderMinutes = 30,
    notes,
    assignedAdvisorId,
    ownerId,
    visibleToUids,
    isDemo,
    existingReminder,
  } = params;

  if (!nextFollowUpDate || !/^\d{4}-\d{2}-\d{2}$/.test(nextFollowUpDate)) {
    throw new Error('Please choose a valid Next Follow-Up Date first.');
  }

  const baseReminderId = getFollowUpReminderId(targetCollection, targetId);
  const canReuseExisting =
    Boolean(existingReminder) && existingReminder?.status !== 'Completed';
  let reminderId = canReuseExisting && existingReminder ? existingReminder.id : baseReminderId;

  const startDateTime = `${nextFollowUpDate}T${followUpTime}`;
  const endObj = new Date(startDateTime);
  endObj.setMinutes(endObj.getMinutes() + 30);
  const endDateTime = endObj.toISOString();

  const summary =
    kind === 'Lead Follow Up'
      ? `[Proton Lead Follow-Up] ${customerName} — ${model}`
      : `[Proton Booking Follow-Up] ${customerName} — ${model}${carPlateNumber ? ` (${carPlateNumber})` : ''}`;

  const descriptionLines = [
    `Reminder Type: ${kind}`,
    `Customer: ${customerName}`,
    phone ? `Phone / WhatsApp: ${phone}` : '',
    `Model: Proton ${model}`,
    carPlateNumber ? `Car Number: ${carPlateNumber}` : '',
    notes ? `Notes: ${notes}` : '',
  ].filter(Boolean);

  let reminderRef = doc(db, 'reminders', reminderId);
  let snapExists = false;
  let eventId =
    canReuseExisting && existingReminder?.googleCalendarEventId
      ? existingReminder.googleCalendarEventId
      : '';
  let htmlLink =
    canReuseExisting && existingReminder?.googleCalendarHtmlLink
      ? existingReminder.googleCalendarHtmlLink
      : '';

  try {
    const snap = await getDoc(reminderRef);
    if (snap.exists()) {
      const snapData = snap.data();
      if (snapData?.status === 'Completed') {
        reminderId = `${baseReminderId}_${Date.now()}`.slice(0, 128);
        reminderRef = doc(db, 'reminders', reminderId);
        snapExists = false;
        eventId = '';
        htmlLink = '';
      } else {
        snapExists = true;
        if (!eventId && typeof snapData?.googleCalendarEventId === 'string') {
          eventId = snapData.googleCalendarEventId;
        }
        if (!htmlLink && typeof snapData?.googleCalendarHtmlLink === 'string') {
          htmlLink = snapData.googleCalendarHtmlLink;
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `reminders/${reminderId}`);
  }

  let updatedExisting = false;

  if (eventId) {
    const updated = await updateGoogleCalendarEvent(eventId, {
      summary,
      description: descriptionLines.join('\n'),
      startDateTime: new Date(startDateTime).toISOString(),
      endDateTime,
    });
    eventId = updated.eventId;
    htmlLink = updated.htmlLink;
    updatedExisting = true;
  } else {
    const created = await createGoogleCalendarEvent({
      summary,
      description: descriptionLines.join('\n'),
      startDateTime: new Date(startDateTime).toISOString(),
      endDateTime,
      reminderMinutes,
    });
    eventId = created.eventId;
    htmlLink = created.htmlLink;
  }

  const safeTitle = (summary.trim() || 'Follow-Up Reminder').slice(0, 200);
  const safeCustomerName = (customerName.trim() || 'Customer').slice(0, 120);
  const safePlate = (carPlateNumber?.trim() || 'N/A').slice(0, 20);
  const safeEventId = eventId.slice(0, 200);
  const safeHtmlLink = htmlLink.slice(0, 500);

  try {
    if (snapExists) {
      await updateDoc(reminderRef, {
        title: safeTitle,
        customerName: safeCustomerName,
        carPlateNumber: safePlate,
        dueDate: nextFollowUpDate,
        daysBefore: 0,
        status: 'Notified',
        googleCalendarEventId: safeEventId,
        googleCalendarHtmlLink: safeHtmlLink,
        assignedAdvisorId,
        visibleToUids,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(reminderRef, {
        type: kind,
        targetId,
        targetCollection,
        title: safeTitle,
        customerName: safeCustomerName,
        carPlateNumber: safePlate,
        dueDate: nextFollowUpDate,
        daysBefore: 0,
        status: 'Notified',
        googleCalendarEventId: safeEventId,
        googleCalendarHtmlLink: safeHtmlLink,
        assignedAdvisorId,
        ownerId,
        visibleToUids,
        isDemo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `reminders/${reminderId}`);
  }

  return { reminderId, eventId: safeEventId, htmlLink: safeHtmlLink, updatedExisting };
}

export async function completeFollowUpReminder(reminder: Reminder): Promise<void> {
  try {
    await updateDoc(doc(db, 'reminders', reminder.id), {
      status: 'Completed',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reminders/${reminder.id}`);
  }
}

export async function unlinkFollowUpCalendarEvent(reminder: Reminder): Promise<void> {
  if (reminder.googleCalendarEventId) {
    await deleteGoogleCalendarEvent(reminder.googleCalendarEventId);
  }
  try {
    await updateDoc(doc(db, 'reminders', reminder.id), {
      googleCalendarEventId: '',
      googleCalendarHtmlLink: '',
      status: 'Pending',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reminders/${reminder.id}`);
  }
}
