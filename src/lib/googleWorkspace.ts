import { clearGoogleAccessToken, getGoogleAccessToken } from './firebase';
import { DriveFileMeta } from '../types';

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) {
      clearGoogleAccessToken();
      throw new Error(
        'Google authorization expired. Please click "Connect Google" in the top bar and try again.'
      );
    }
    if (res.status === 403) {
      const apiMsg = typeof data?.error === 'string' ? data.error : '';
      if (apiMsg.toLowerCase().includes('insufficient')) {
        clearGoogleAccessToken();
        throw new Error(
          'Missing Google Drive or Calendar permissions. Click "Connect Google" and check all permission boxes.'
        );
      }
      throw new Error(
        apiMsg ||
          'Google Workspace access denied (403). Ensure your Google email is an authorized Test User and Drive/Calendar APIs are enabled.'
      );
    }
    throw new Error(data?.error || `Request failed with status ${res.status}`);
  }
  return data as T;
}

function requireToken(): string {
  const token = getGoogleAccessToken();
  if (!token) {
    throw new Error(
      'Google Drive & Calendar permission is not active for this session. Click "Connect Google" in the top bar to authorize.'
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
  const base64Data = await fileToBase64(params.file);

  const res = await fetch('/api/google/drive/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      fileName: `${params.plateNumber}_${params.docType.replace(/\s+/g, '_')}_${params.file.name}`,
      mimeType: params.file.type || 'application/pdf',
      base64Data,
      docType: params.docType,
      customerName: params.customerName,
      plateNumber: params.plateNumber,
    }),
  });

  const data = await parseJsonResponse<{
    fileId: string;
    fileName: string;
    mimeType: string;
    webViewLink: string;
    createdTime: string;
  }>(res);

  return {
    fileId: data.fileId,
    fileName: data.fileName,
    docType: params.docType,
    webViewLink: data.webViewLink,
    mimeType: data.mimeType,
    uploadedAt: data.createdTime,
  };
}

export async function deleteDriveFile(fileId: string): Promise<void> {
  const token = requireToken();
  const res = await fetch(`/api/google/drive/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  await parseJsonResponse(res);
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
  const res = await fetch('/api/google/calendar/events', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res);
}

export async function updateGoogleCalendarEvent(
  eventId: string,
  params: {
    summary?: string;
    description?: string;
    location?: string;
    startDateTime?: string;
    endDateTime?: string;
  }
): Promise<{ eventId: string; htmlLink: string; summary: string }> {
  const token = requireToken();
  const res = await fetch(`/api/google/calendar/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res);
}

export async function deleteGoogleCalendarEvent(eventId: string): Promise<void> {
  const token = requireToken();
  const res = await fetch(`/api/google/calendar/events/${encodeURIComponent(eventId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  await parseJsonResponse(res);
}
