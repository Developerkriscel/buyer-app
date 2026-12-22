// Types for offline-api.js, which scripts/build-offline-api.mjs generates from server/ (npm run build:offline-api).
import type { SqlJsStatic } from 'sql.js';

export interface OfflineRequest {
  method: string;
  /** Path and query, such as /api/orders?page=2. */
  url: string;
  /** Lower-case header names. */
  headers: Record<string, string>;
  /** A JSON body. */
  body?: unknown;
  /** A multipart body (photo uploads). */
  form?: FormData | null;
}

export interface OfflineResponse {
  status: number;
  /** Lower-case header names. */
  headers: Record<string, string>;
  /** Parsed JSON, a string, bytes (files and PDFs) or null. */
  body: unknown;
}

export interface OfflineFile {
  data: Uint8Array;
  mime: string;
}

export interface OfflineApi {
  handle(request: OfflineRequest): Promise<OfflineResponse>;
  /** The whole database, to save on the device. */
  exportDatabase(): Uint8Array;
  /** An uploaded file (/uploads/...), or null. */
  readFile(path: string): OfflineFile | null;
}

/** Opens the database from `bytes` (or creates the demo one) and starts the API. Call once. */
export function startOfflineApi(options: {
  SQL: SqlJsStatic;
  bytes: Uint8Array | null;
  onChange: () => void;
}): OfflineApi;
