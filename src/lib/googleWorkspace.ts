import { clearGoogleAccessToken, getGoogleAccessToken } from './firebase';
import { DriveFileMeta } from '../types';

const CALENDAR_EVENTS_ENDPOINT =
  'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const DRIVE_FILES_ENDPOINT = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_ENDPOINT =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink,webContentLink,createdTime';
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,200}$/;

function extractGoogleErrorMessage(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const obj = data as Record<string, unknown>;
  if (obj.error && typeof obj.error === 'object') {
    const nested = obj.error as Record<string, unknown>;
    if (typeof nested.message === 'string') return nested.message;
  }
  if (typeof obj.error === 'string') return obj.error;
  if (typeof obj.error_description === 'string') return obj.error_description;
  if (typeof obj.message === 'string') return obj.message;
  return '';
}

async function parseGoogleApiResponse<T>(res: Response): Promise<T> {
  if (res.status === 204) {
    return {} as T;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiMsg = extractGoogleErrorMessage(data);
    const lower = apiMsg.toLowerCase();

    if (res.status === 401) {
      clearGoogleAccessToken();
      throw new Error(
        'Google authorization expired. Please click "Connect Google" and try again.'
      );
    }
    if (res.status === 403) {
      if (lower.includes('insufficient') || lower.includes('scope')) {
        clearGoogleAccessToken();
        throw new Error(
          'Missing Google Drive or Calendar permissions. Click "Connect Google" and check all permission boxes.'
        );
      }
      if (
        lower.includes('has not been used in project') ||
        lower.includes('it is disabled') ||
        lower.includes('accessnotconfigured')
      ) {
        throw new Error(
          'Google Calendar or Drive API is disabled in your Google Cloud project. Enable both APIs in Google Cloud Console.'
        );
      }
      throw new Error(
        apiMsg ||
          'Google Workspace access denied (403). Ensure your Google email is an authorized Test User and Drive/Calendar APIs are enabled.'
      );
    }
    throw new Error(apiMsg || `Google API request failed with status ${res.status}`);
  }
  return data as T;
}

function requireToken(): string {
  const token = getGoogleAccessToken();
  if (!token) {
    throw new Error(
      'Google Drive & Calendar permission is not active for this session. Click "Connect Google" to authorize.'
    );
  }
  return token;
}

export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadVipDocumentToDrive(params: {
  file: File;
  docType: 'Geran' | 'Insurance Policy';
  customerName: string;
  plateNumber: string;
}): Promise<DriveFileMeta> {
  const token = requireToken();
  const mimeType = params.file.type || 'application/pdf';
  const allowedMime = [
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
  ];
  if (!allowedMime.includes(mimeType)) {
    throw new Error(
      'Unsupported file type. Please upload PDF, JPEG, PNG, or WEBP.'
    );
  }
  if (params.file.size > 10 * 1024 * 1024) {
    throw new Error('File exceeds 10MB limit.');
  }

  const rawName = `${params.plateNumber}_${params.docType.replace(/\s+/g, '_')}_${params.file.name}`;
  const cleanName = rawName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 150);
  const description = `Proton VIP Customer Document (${params.docType.slice(0, 40)}) - ${params.customerName.slice(0, 80)} ${params.plateNumber.slice(0, 20)}`.trim();

  const metadata = {
    name: cleanName,
    description,
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', params.file);

  const res = await fetch(DRIVE_UPLOAD_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });

  const data = await parseGoogleApiResponse<{
    id: string;
    name: string;
    mimeType: string;
    webViewLink?: string;
    createdTime?: string;
  }>(res);

  return {
    fileId: data.id,
    fileName: data.name || cleanName,
    docType: params.docType,
    webViewLink:
      data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
    mimeType: data.mimeType || mimeType,
    uploadedAt: data.createdTime || new Date().toISOString(),
  };
}

export async function deleteDriveFile(fileId: string): Promise<void> {
  const token = requireToken();
  if (!SAFE_ID_REGEX.test(fileId)) {
    throw new Error('Invalid Google Drive file ID.');
  }
  const res = await fetch(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (res.status === 404) return;
  await parseGoogleApiResponse(res);
}

export async function createGoogleCalendarEvent(params: {
  summary: string;
  description?: string;
  location?: string;
  startDateTime?: string;
  endDateTime?: string;
  allDayDate?: string;
  reminderMinutes?: number;
}): Promise<{ eventId: string; htmlLink: string; summary: string }> {
  const token = requireToken();
  const cleanSummary = params.summary.trim().slice(0, 250);
  if (!cleanSummary) {
    throw new Error('Valid event summary is required.');
  }

  const reminderMins =
    typeof params.reminderMinutes === 'number' &&
    params.reminderMinutes >= 0 &&
    params.reminderMinutes <= 40320
      ? params.reminderMinutes
      : 60;

  const eventPayload: Record<string, unknown> = {
    summary: cleanSummary,
    description: typeof params.description === 'string' ? params.description.slice(0, 2000) : '',
    location: typeof params.location === 'string' ? params.location.slice(0, 250) : '',
    reminders: {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: reminderMins }],
    },
  };

  if (
    typeof params.allDayDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(params.allDayDate)
  ) {
    const nextDay = new Date(`${params.allDayDate}T00:00:00Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const endDateStr = nextDay.toISOString().slice(0, 10);
    eventPayload.start = { date: params.allDayDate };
    eventPayload.end = { date: endDateStr };
  } else if (typeof params.startDateTime === 'string' && params.startDateTime.trim()) {
    const parsedStart = new Date(params.startDateTime);
    if (Number.isNaN(parsedStart.getTime())) {
      throw new Error('Invalid start date & time format.');
    }
    const parsedEnd =
      typeof params.endDateTime === 'string' && params.endDateTime.trim()
        ? new Date(params.endDateTime)
        : new Date(parsedStart.getTime() + 60 * 60 * 1000);
    if (Number.isNaN(parsedEnd.getTime())) {
      throw new Error('Invalid end date & time format.');
    }
    eventPayload.start = { dateTime: parsedStart.toISOString() };
    eventPayload.end = { dateTime: parsedEnd.toISOString() };
  } else {
    throw new Error('Either allDayDate or startDateTime is required.');
  }

  const res = await fetch(CALENDAR_EVENTS_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(eventPayload),
  });

  const data = await parseGoogleApiResponse<{
    id: string;
    htmlLink?: string;
    summary?: string;
  }>(res);

  return {
    eventId: data.id,
    htmlLink: data.htmlLink || '',
    summary: data.summary || cleanSummary,
  };
}

export async function updateGoogleCalendarEvent(
  eventId: string,
  params: {
    summary?: string;
    description?: string;
    location?: string;
    startDateTime?: string;
    endDateTime?: string;
    allDayDate?: string;
  }
): Promise<{ eventId: string; htmlLink: string; summary: string }> {
  const token = requireToken();
  if (!SAFE_ID_REGEX.test(eventId)) {
    throw new Error('Invalid calendar event ID.');
  }

  const patchBody: Record<string, unknown> = {};
  if (typeof params.summary === 'string' && params.summary.trim()) {
    patchBody.summary = params.summary.trim().slice(0, 250);
  }
  if (typeof params.description === 'string') {
    patchBody.description = params.description.slice(0, 2000);
  }
  if (typeof params.location === 'string') {
    patchBody.location = params.location.slice(0, 250);
  }
  if (
    typeof params.allDayDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(params.allDayDate)
  ) {
    const nextDay = new Date(`${params.allDayDate}T00:00:00Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const endDateStr = nextDay.toISOString().slice(0, 10);
    patchBody.start = { date: params.allDayDate };
    patchBody.end = { date: endDateStr };
  } else if (typeof params.startDateTime === 'string' && params.startDateTime.trim()) {
    const parsedStart = new Date(params.startDateTime);
    if (Number.isNaN(parsedStart.getTime())) {
      throw new Error('Invalid start date & time format.');
    }
    const parsedEnd =
      typeof params.endDateTime === 'string' && params.endDateTime.trim()
        ? new Date(params.endDateTime)
        : new Date(parsedStart.getTime() + 60 * 60 * 1000);
    if (Number.isNaN(parsedEnd.getTime())) {
      throw new Error('Invalid end date & time format.');
    }
    patchBody.start = { dateTime: parsedStart.toISOString() };
    patchBody.end = { dateTime: parsedEnd.toISOString() };
  }

  const res = await fetch(`${CALENDAR_EVENTS_ENDPOINT}/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(patchBody),
  });

  if (
    (res.status === 404 || res.status === 410) &&
    params.summary &&
    (params.startDateTime || params.allDayDate)
  ) {
    return createGoogleCalendarEvent({
      summary: params.summary,
      description: params.description,
      location: params.location,
      startDateTime: params.startDateTime,
      endDateTime: params.endDateTime,
      allDayDate: params.allDayDate,
    });
  }

  const data = await parseGoogleApiResponse<{
    id: string;
    htmlLink?: string;
    summary?: string;
  }>(res);

  return {
    eventId: data.id,
    htmlLink: data.htmlLink || '',
    summary: data.summary || params.summary || '',
  };
}

export async function deleteGoogleCalendarEvent(eventId: string): Promise<void> {
  const token = requireToken();
  if (!SAFE_ID_REGEX.test(eventId)) {
    throw new Error('Invalid calendar event ID.');
  }
  const res = await fetch(`${CALENDAR_EVENTS_ENDPOINT}/${encodeURIComponent(eventId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (res.status === 404 || res.status === 410) return;
  await parseGoogleApiResponse(res);
}
