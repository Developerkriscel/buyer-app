import {
  HttpErrorResponse,
  HttpEvent,
  HttpEventType,
  HttpHeaders,
  HttpRequest,
  HttpResponse
} from '@angular/common/http';
import { Observable } from 'rxjs';
import type { OfflineApi, OfflineResponse } from '../offline/offline-api';
import type { LocalBackend } from './local-backend.types';

/**
 * Offline build: the Buyer Connect API runs inside the app, so it needs no server, Wi-Fi or internet.
 *
 * The API code is server/index.js itself, bundled by scripts/build-offline-api.mjs, on an SQLite
 * database (sql.js) that is kept in this device's IndexedDB. A fresh install starts from the demo
 * database built with the app (offline/seed.sqlite). Data stays on the device: each phone has its own.
 */
export const OFFLINE_MODE = true;

/** IndexedDB database and key holding the saved SQLite file. */
const STORE_DB = 'buyer-connect-offline';
const STORE = 'files';
const DATABASE_KEY = 'database';

/** Wait this long after a change before saving, so a burst of writes is saved once. */
const SAVE_DELAY_MS = 150;

let api: OfflineApi | null = null;
let startError: string | null = null;
let inFlight = 0;
let dirty = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> = Promise.resolve();
const mediaUrls = new Map<string, string>();

/** A file shipped with the app in /offline (the database engine and the demo database). */
function assetUrl(file: string) {
  return new URL(`offline/${file}`, document.baseURI).href;
}

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(STORE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readSavedDatabase(): Promise<Uint8Array | null> {
  const db = await openStore();
  try {
    return await new Promise<Uint8Array | null>((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(DATABASE_KEY);
      request.onsuccess = () => resolve(request.result instanceof Uint8Array ? request.result : null);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function writeSavedDatabase(bytes: Uint8Array): Promise<void> {
  const db = await openStore();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(bytes, DATABASE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function demoDatabase(): Promise<Uint8Array | null> {
  try {
    const response = await fetch(assetUrl('seed.sqlite'));
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  } catch {
    // The API creates the demo data itself (slower).
    return null;
  }
}

function scheduleSave() {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveNow(), SAVE_DELAY_MS);
}

/** Saves the database if it changed. Waits while a request is still being answered. */
function saveNow(): Promise<void> {
  if (!api || !dirty) return saving;
  if (inFlight > 0) {
    scheduleSave();
    return saving;
  }
  dirty = false;
  const bytes = api.exportDatabase();
  saving = saving
    .then(() => writeSavedDatabase(bytes))
    .catch((error: unknown) => {
      dirty = true;
      console.error('Could not save the app data on this device', error);
    });
  return saving;
}

export async function startLocalBackend(): Promise<void> {
  try {
    const [{ default: initSqlJs }, { startOfflineApi }] = await Promise.all([
      import('sql.js'),
      import('../offline/offline-api')
    ]);
    const SQL = await initSqlJs({ locateFile: assetUrl });
    const saved = await readSavedDatabase().catch((error: unknown) => {
      console.error('Could not read the saved app data', error);
      return null;
    });
    api = startOfflineApi({ SQL, bytes: saved ?? (await demoDatabase()), onChange: scheduleSave });
    // Keep the first copy (and anything the API's startup migrations changed).
    scheduleSave();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void saveNow();
    });
  } catch (error) {
    startError = error instanceof Error ? error.message : String(error);
    console.error('The offline API did not start', error);
  }
}

function headersOf(req: HttpRequest<unknown>) {
  const headers: Record<string, string> = { 'user-agent': navigator.userAgent };
  for (const name of req.headers.keys()) headers[name.toLowerCase()] = req.headers.get(name) ?? '';
  return headers;
}

function text(bytes: Uint8Array) {
  return new TextDecoder().decode(bytes);
}

/** The response body in the form the request asked for, as HttpClient would give it. */
function bodyFor(req: HttpRequest<unknown>, res: OfflineResponse): unknown {
  const data = res.body;
  const type = res.headers['content-type'] || 'application/json';
  const bytes = data instanceof Uint8Array ? new Uint8Array(data) : null;
  const asText = () => (bytes ? text(bytes) : typeof data === 'string' ? data : JSON.stringify(data ?? null));
  switch (req.responseType) {
    case 'blob':
      return new Blob([bytes ?? asText()], { type });
    case 'arraybuffer':
      return (bytes ?? new TextEncoder().encode(asText())).buffer;
    case 'text':
      return asText();
    default:
      if (bytes || typeof data === 'string') {
        try {
          return JSON.parse(asText());
        } catch {
          return asText();
        }
      }
      return data ?? null;
  }
}

function errorResponse(req: HttpRequest<unknown>, status: number, message: string) {
  return new HttpErrorResponse({
    error: { error: message },
    status,
    statusText: 'Error',
    url: req.urlWithParams
  });
}

const backend: LocalBackend = {
  handle(req) {
    return new Observable<HttpEvent<unknown>>((observer) => {
      let open = true;
      if (!api) {
        observer.error(errorResponse(req, 503, `Could not open the data stored on this device. ${startError ?? ''}`.trim()));
        return;
      }
      observer.next({ type: HttpEventType.Sent });
      const form = req.body instanceof FormData ? req.body : null;
      // Through JSON and back, as the request body would go over the network.
      const body = form || req.body == null ? undefined : JSON.parse(JSON.stringify(req.body));
      inFlight++;
      api
        .handle({ method: req.method, url: req.urlWithParams, headers: headersOf(req), body, form })
        .then(
          (res) => {
            if (!open) return;
            const init = {
              body: bodyFor(req, res),
              headers: new HttpHeaders(res.headers),
              status: res.status,
              statusText: res.status < 400 ? 'OK' : 'Error',
              url: req.urlWithParams
            };
            if (res.status >= 200 && res.status < 300) {
              observer.next(new HttpResponse(init));
              observer.complete();
            } else {
              observer.error(new HttpErrorResponse({ ...init, error: init.body }));
            }
          },
          (error: unknown) => {
            console.error('Offline API error', req.method, req.urlWithParams, error);
            if (open) observer.error(errorResponse(req, 500, 'Something went wrong. Please try again.'));
          }
        )
        .finally(() => {
          inFlight--;
          if (dirty) scheduleSave();
        });
      return () => {
        open = false;
      };
    });
  },

  mediaUrl(path) {
    const known = mediaUrls.get(path);
    if (known) return known;
    const file = api?.readFile(path.split('?')[0]);
    if (!file) return path;
    const url = URL.createObjectURL(new Blob([new Uint8Array(file.data)], { type: file.mime }));
    mediaUrls.set(path, url);
    return url;
  }
};

/** The in-app API. */
export function localBackend(): LocalBackend {
  return backend;
}
