import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,200}$/;

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token || token.length > 4096) return null;
  return token;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });
  app.use(express.json({ limit: '15mb' }));

  // Health Check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'proton-sales-api' });
  });

  // Google Drive: Multipart upload to user's authorized Drive
  app.post('/api/google/drive/upload', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization token is required.' });
      return;
    }

    const { fileName, mimeType, base64Data, docType, customerName, plateNumber } = req.body ?? {};
    if (
      typeof fileName !== 'string' ||
      !fileName.trim() ||
      fileName.length > 200 ||
      typeof mimeType !== 'string' ||
      !mimeType.trim() ||
      mimeType.length > 120 ||
      typeof base64Data !== 'string' ||
      !base64Data.trim()
    ) {
      res.status(400).json({ error: 'Invalid file upload payload.' });
      return;
    }

    const allowedMime = [
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/heic',
    ];
    if (!allowedMime.includes(mimeType)) {
      res.status(400).json({ error: 'Unsupported file type. Please upload PDF, JPEG, PNG, or WEBP.' });
      return;
    }

    try {
      const cleanName = fileName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 150);
      const description = `Proton VIP Customer Document (${String(docType || 'Document').slice(0, 40)}) - ${String(customerName || '').slice(0, 80)} ${String(plateNumber || '').slice(0, 20)}`.trim();

      const boundary = `proton_drive_boundary_${Date.now()}`;
      const metadata = JSON.stringify({
        name: cleanName,
        description,
      });

      const fileBuffer = Buffer.from(base64Data, 'base64');
      if (fileBuffer.byteLength > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'File exceeds 10MB limit.' });
        return;
      }

      const preamble = Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
        'utf-8'
      );
      const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf-8');
      const multipartBody = Buffer.concat([preamble, fileBuffer, epilogue]);

      const googleRes = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink,webContentLink,size,createdTime',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': `multipart/related; boundary=${boundary}`,
          },
          body: multipartBody,
        }
      );

      const data = await googleRes.json();
      if (!googleRes.ok) {
        res.status(googleRes.status).json({
          error: data?.error?.message || 'Google Drive upload failed.',
        });
        return;
      }

      res.json({
        fileId: data.id,
        fileName: data.name,
        mimeType: data.mimeType,
        webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
        webContentLink: data.webContentLink || '',
        createdTime: data.createdTime || new Date().toISOString(),
      });
    } catch (err) {
      console.error('Drive upload error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Internal error while uploading file to Google Drive.' });
    }
  });

  // Google Drive: Delete app-managed file (called only after user confirmation)
  app.delete('/api/google/drive/files/:fileId', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization token is required.' });
      return;
    }

    const fileId = String(req.params.fileId || '');
    if (!SAFE_ID_REGEX.test(fileId)) {
      res.status(400).json({ error: 'Invalid Google Drive file ID.' });
      return;
    }

    try {
      const googleRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!googleRes.ok && googleRes.status !== 404) {
        const errBody = await googleRes.json().catch(() => ({}));
        res.status(googleRes.status).json({
          error: errBody?.error?.message || 'Failed to delete file from Google Drive.',
        });
        return;
      }

      res.json({ deleted: true, fileId });
    } catch (err) {
      console.error('Drive delete error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Internal error while deleting Google Drive file.' });
    }
  });

  // Google Calendar: List upcoming events
  app.get('/api/google/calendar/events', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization token is required.' });
      return;
    }

    try {
      const timeMin = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
      url.searchParams.set('timeMin', timeMin);
      url.searchParams.set('singleEvents', 'true');
      url.searchParams.set('orderBy', 'startTime');
      url.searchParams.set('maxResults', '50');

      const googleRes = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await googleRes.json();
      if (!googleRes.ok) {
        res.status(googleRes.status).json({
          error: data?.error?.message || 'Failed to fetch Google Calendar events.',
        });
        return;
      }

      res.json({ items: data.items || [] });
    } catch (err) {
      console.error('Calendar list error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Internal error while listing Google Calendar events.' });
    }
  });

  // Google Calendar: Create event
  app.post('/api/google/calendar/events', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization token is required.' });
      return;
    }

    const { summary, description, location, startDateTime, endDateTime, allDayDate, reminderMinutes } = req.body ?? {};
    if (typeof summary !== 'string' || !summary.trim() || summary.length > 250) {
      res.status(400).json({ error: 'Valid event summary is required.' });
      return;
    }

    const eventPayload: Record<string, unknown> = {
      summary: summary.trim(),
      description: typeof description === 'string' ? description.slice(0, 2000) : '',
      location: typeof location === 'string' ? location.slice(0, 250) : '',
      reminders: {
        useDefault: false,
        overrides: [
          {
            method: 'popup',
            minutes: typeof reminderMinutes === 'number' && reminderMinutes >= 0 && reminderMinutes <= 40320 ? reminderMinutes : 60,
          },
        ],
      },
    };

    if (typeof allDayDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(allDayDate)) {
      const nextDay = new Date(`${allDayDate}T00:00:00Z`);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const endDateStr = nextDay.toISOString().slice(0, 10);
      eventPayload.start = { date: allDayDate };
      eventPayload.end = { date: endDateStr };
    } else if (typeof startDateTime === 'string' && startDateTime.trim()) {
      const parsedStart = new Date(startDateTime);
      if (Number.isNaN(parsedStart.getTime())) {
        res.status(400).json({ error: 'Invalid startDateTime format.' });
        return;
      }
      const parsedEnd =
        typeof endDateTime === 'string' && endDateTime.trim()
          ? new Date(endDateTime)
          : new Date(parsedStart.getTime() + 60 * 60 * 1000);
      if (Number.isNaN(parsedEnd.getTime())) {
        res.status(400).json({ error: 'Invalid endDateTime format.' });
        return;
      }
      eventPayload.start = { dateTime: parsedStart.toISOString() };
      eventPayload.end = { dateTime: parsedEnd.toISOString() };
    } else {
      res.status(400).json({ error: 'Either allDayDate or startDateTime is required.' });
      return;
    }

    try {
      const googleRes = await fetch(
        'https://www.googleapis.com/calendar/v3/calendars/primary/events',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(eventPayload),
        }
      );
      const data = await googleRes.json();
      if (!googleRes.ok) {
        res.status(googleRes.status).json({
          error: data?.error?.message || 'Failed to create Google Calendar event.',
        });
        return;
      }

      res.json({
        eventId: data.id,
        htmlLink: data.htmlLink || '',
        summary: data.summary,
      });
    } catch (err) {
      console.error('Calendar create error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Internal error while creating Google Calendar event.' });
    }
  });

  // Google Calendar: Update event
  app.patch('/api/google/calendar/events/:eventId', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization token is required.' });
      return;
    }

    const eventId = String(req.params.eventId || '');
    if (!SAFE_ID_REGEX.test(eventId)) {
      res.status(400).json({ error: 'Invalid calendar event ID.' });
      return;
    }

    const { summary, description, location, startDateTime, endDateTime } = req.body ?? {};
    const patchBody: Record<string, unknown> = {};
    if (typeof summary === 'string' && summary.trim()) patchBody.summary = summary.trim().slice(0, 250);
    if (typeof description === 'string') patchBody.description = description.slice(0, 2000);
    if (typeof location === 'string') patchBody.location = location.slice(0, 250);
    if (typeof startDateTime === 'string' && startDateTime.trim()) {
      const parsedStart = new Date(startDateTime);
      if (Number.isNaN(parsedStart.getTime())) {
        res.status(400).json({ error: 'Invalid startDateTime format.' });
        return;
      }
      const parsedEnd =
        typeof endDateTime === 'string' && endDateTime.trim()
          ? new Date(endDateTime)
          : new Date(parsedStart.getTime() + 60 * 60 * 1000);
      if (Number.isNaN(parsedEnd.getTime())) {
        res.status(400).json({ error: 'Invalid endDateTime format.' });
        return;
      }
      patchBody.start = { dateTime: parsedStart.toISOString() };
      patchBody.end = { dateTime: parsedEnd.toISOString() };
    }

    try {
      const googleRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(patchBody),
        }
      );
      const data = await googleRes.json();
      if (!googleRes.ok) {
        res.status(googleRes.status).json({
          error: data?.error?.message || 'Failed to update Google Calendar event.',
        });
        return;
      }

      res.json({
        eventId: data.id,
        htmlLink: data.htmlLink || '',
        summary: data.summary,
      });
    } catch (err) {
      console.error('Calendar update error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Internal error while updating Google Calendar event.' });
    }
  });

  // Google Calendar: Delete event
  app.delete('/api/google/calendar/events/:eventId', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization token is required.' });
      return;
    }

    const eventId = String(req.params.eventId || '');
    if (!SAFE_ID_REGEX.test(eventId)) {
      res.status(400).json({ error: 'Invalid calendar event ID.' });
      return;
    }

    try {
      const googleRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!googleRes.ok && googleRes.status !== 404 && googleRes.status !== 410) {
        const errBody = await googleRes.json().catch(() => ({}));
        res.status(googleRes.status).json({
          error: errBody?.error?.message || 'Failed to delete Google Calendar event.',
        });
        return;
      }
      res.json({ deleted: true, eventId });
    } catch (err) {
      console.error('Calendar delete error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Internal error while deleting Google Calendar event.' });
    }
  });

  // Vite Middleware (Dev) or Static Assets (Prod)
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Proton Sales Management System server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
