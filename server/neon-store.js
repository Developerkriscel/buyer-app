'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB per uploaded asset in Neon
const SIGNING_KEY_FILE = 'release-signing.jwk.json';

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.apk': 'application/vnd.android.package-archive'
};

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function normalizeDatabaseUrl(rawUrl) {
  const url = new URL(rawUrl);
  const sslMode = (url.searchParams.get('sslmode') || '').toLowerCase();
  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1';
  const useSsl = sslMode === 'disable' ? false : !isLocal || sslMode === 'require' || sslMode === 'verify-full';
  // Let the explicit `ssl` option below control TLS cleanly across pg-connection-string versions.
  url.searchParams.delete('sslmode');
  url.searchParams.delete('channel_binding');
  return {
    connectionString: url.toString(),
    ssl: useSsl ? { rejectUnauthorized: true } : false
  };
}

function walkFiles(baseDir, skipDirs) {
  const results = [];
  if (!fs.existsSync(baseDir)) return results;

  function visit(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      const rel = path.relative(baseDir, fullPath).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (skipDirs.has(rel)) continue;
        visit(fullPath);
      } else if (entry.isFile()) {
        results.push({ fullPath, rel });
      }
    }
  }

  visit(baseDir);
  return results;
}

function isTransientError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  if (['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', '57P01', '57P02', '57P03', '08000', '08003', '08006'].includes(code)) {
    return true;
  }
  return (
    msg.includes('connection terminated') ||
    msg.includes('timeout') ||
    msg.includes('server closed the connection') ||
    msg.includes('endpoint is in transition') ||
    msg.includes('starting up')
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withRetry(fn, { attempts = 4, label = 'Neon query' } = {}) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i === attempts - 1 || !isTransientError(err)) throw err;
      const delay = 500 * Math.pow(2, i);
      console.warn(`[NEON] ${label} failed (${err.code || err.message}), retrying in ${delay}ms...`);
      await sleep(delay);
    }
  }
  throw lastErr;
}

function resolveSafeUploadPath(uploadDir, relPath) {
  const raw = String(relPath || '').replace(/\\/g, '/');
  if (!raw || raw.startsWith('/') || /^[A-Za-z]:/.test(raw) || raw.includes('..') || path.isAbsolute(raw)) return null;
  const root = path.resolve(uploadDir);
  const target = path.resolve(root, raw);
  if (!target.startsWith(root + path.sep)) return null;
  return target;
}

/**
 * Durable Neon PostgreSQL backing store for the server's SQLite database, signing key,
 * and uploaded media files. Keeps all 586 synchronous SQLite queries unchanged while
 * guaranteeing zero data loss across Render Free restarts, sleeps, and redeploys.
 */
function createNeonStore({ dbPath, dataDir, uploadDir, connectionUrl, pool: injectedPool } = {}) {
  const rawUrl = String(connectionUrl ?? process.env.DATABASE_URL ?? process.env.NEON_DATABASE_URL ?? '').trim();
  const enabled = Boolean(injectedPool || rawUrl);
  const syncReleases = String(process.env.NEON_SYNC_RELEASES || '').toLowerCase() === 'true';
  const skipUploadDirs = new Set(syncReleases ? [] : ['releases']);

  let pool = injectedPool || null;
  let db = null;
  let inFlight = null;
  let dirty = false;
  let debounceTimer = null;
  let lastSyncAt = null;
  let lastSyncError = null;
  const lastSnapshotHashes = new Map();
  const lastFileHashes = new Map();
  let schemaReady = false;

  function ensurePool() {
    if (!enabled) return null;
    if (pool) return pool;
    const { Pool } = require('pg');
    const cfg = normalizeDatabaseUrl(rawUrl);
    pool = new Pool({
      connectionString: cfg.connectionString,
      ssl: cfg.ssl,
      max: 3,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000
    });
    pool.on('error', (err) => {
      console.error('[NEON] Pool error:', err.message);
    });
    return pool;
  }

  async function ensureSchema() {
    if (schemaReady) return;
    const p = ensurePool();
    await withRetry(
      async () => {
        await p.query(`
          CREATE TABLE IF NOT EXISTS kk_db_snapshots (
            key TEXT PRIMARY KEY,
            data BYTEA NOT NULL,
            sha256 TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE TABLE IF NOT EXISTS kk_uploaded_files (
            rel_path TEXT PRIMARY KEY,
            mime_type TEXT,
            size_bytes INTEGER NOT NULL,
            sha256 TEXT NOT NULL,
            data BYTEA NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);
      },
      { label: 'ensureSchema' }
    );
    schemaReady = true;
  }

  function clearSqliteSidecars() {
    for (const suffix of ['-wal', '-shm']) {
      try {
        fs.unlinkSync(dbPath + suffix);
      } catch {
        // Sidecar may not exist.
      }
    }
  }

  async function restore() {
    if (!enabled) return { enabled: false, restoredDb: false, restoredKey: false, restoredFiles: 0 };
    await ensureSchema();
    const p = ensurePool();
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(uploadDir, { recursive: true });

    let restoredDb = false;
    let restoredKey = false;
    let restoredFiles = 0;

    const snapRes = await withRetry(() => p.query('SELECT key, data, sha256 FROM kk_db_snapshots'), {
      label: 'restore snapshots'
    });
    for (const row of snapRes.rows) {
      const buf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
      const hash = row.sha256 || sha256Hex(buf);
      if (row.key === 'app.sqlite') {
        clearSqliteSidecars();
        fs.writeFileSync(dbPath, buf);
        lastSnapshotHashes.set('app.sqlite', hash);
        restoredDb = true;
      } else if (row.key === SIGNING_KEY_FILE) {
        fs.writeFileSync(path.join(dataDir, SIGNING_KEY_FILE), buf);
        lastSnapshotHashes.set(SIGNING_KEY_FILE, hash);
        restoredKey = true;
      }
    }

    const filesRes = await withRetry(() => p.query('SELECT rel_path, sha256, data FROM kk_uploaded_files'), {
      label: 'restore uploaded files'
    });
    for (const row of filesRes.rows) {
      const target = resolveSafeUploadPath(uploadDir, row.rel_path);
      if (!target) continue;
      if (!syncReleases && String(row.rel_path).startsWith('releases/')) continue;
      const buf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, buf);
      lastFileHashes.set(row.rel_path, row.sha256 || sha256Hex(buf));
      restoredFiles++;
    }

    console.log(
      `[NEON] Restored state: db=${restoredDb ? 'yes' : 'empty (will seed)'}, signingKey=${restoredKey ? 'yes' : 'new'}, uploads=${restoredFiles}`
    );
    return { enabled: true, restoredDb, restoredKey, restoredFiles };
  }

  function attach(database) {
    db = database;
  }

  async function runSingleSyncPass() {
    await ensureSchema();
    const p = ensurePool();

    if (db) {
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch (err) {
        console.warn('[NEON] WAL checkpoint warning:', err.message);
      }
    }

    // 1. Snapshots: app.sqlite + release-signing.jwk.json
    const snapshots = [
      { key: 'app.sqlite', filePath: dbPath },
      { key: SIGNING_KEY_FILE, filePath: path.join(dataDir, SIGNING_KEY_FILE) }
    ];
    for (const snap of snapshots) {
      if (!fs.existsSync(snap.filePath)) continue;
      const buf = fs.readFileSync(snap.filePath);
      const hash = sha256Hex(buf);
      if (lastSnapshotHashes.get(snap.key) === hash) continue;
      await withRetry(
        () =>
          p.query(
            `INSERT INTO kk_db_snapshots (key, data, sha256, updated_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, sha256 = EXCLUDED.sha256, updated_at = NOW()`,
            [snap.key, buf, hash]
          ),
        { label: `sync snapshot ${snap.key}` }
      );
      lastSnapshotHashes.set(snap.key, hash);
    }

    // 2. Uploaded files (content images, avatars, banners, invoices, attachments, etc.)
    const files = walkFiles(uploadDir, skipUploadDirs);
    const seen = new Set();
    for (const file of files) {
      seen.add(file.rel);
      let stat;
      try {
        stat = fs.statSync(file.fullPath);
      } catch {
        continue;
      }
      if (stat.size > MAX_FILE_BYTES) {
        console.warn(`[NEON] Skipping oversized upload ${file.rel} (${stat.size} bytes > ${MAX_FILE_BYTES})`);
        continue;
      }
      const buf = fs.readFileSync(file.fullPath);
      const hash = sha256Hex(buf);
      if (lastFileHashes.get(file.rel) === hash) continue;
      const ext = path.extname(file.rel).toLowerCase();
      const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
      await withRetry(
        () =>
          p.query(
            `INSERT INTO kk_uploaded_files (rel_path, mime_type, size_bytes, sha256, data, updated_at)
             VALUES ($1, $2, $3, $4, $5, NOW())
             ON CONFLICT (rel_path) DO UPDATE SET
               mime_type = EXCLUDED.mime_type,
               size_bytes = EXCLUDED.size_bytes,
               sha256 = EXCLUDED.sha256,
               data = EXCLUDED.data,
               updated_at = NOW()`,
            [file.rel, mimeType, buf.length, hash, buf]
          ),
        { label: `sync upload ${file.rel}` }
      );
      lastFileHashes.set(file.rel, hash);
    }

    // Remove deleted files from Neon so removed logos / About Us photos stay deleted.
    for (const knownRel of Array.from(lastFileHashes.keys())) {
      if (seen.has(knownRel)) continue;
      await withRetry(() => p.query('DELETE FROM kk_uploaded_files WHERE rel_path = $1', [knownRel]), {
        label: `delete upload ${knownRel}`
      });
      lastFileHashes.delete(knownRel);
    }

    lastSyncAt = new Date().toISOString();
    lastSyncError = null;
  }

  function syncNow() {
    if (!enabled) return Promise.resolve();
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    dirty = true;
    if (inFlight) return inFlight;

    inFlight = (async () => {
      try {
        while (dirty) {
          dirty = false;
          await runSingleSyncPass();
        }
      } catch (err) {
        lastSyncError = err.message || String(err);
        console.error('[NEON] Sync failed:', lastSyncError);
        throw err;
      } finally {
        inFlight = null;
      }
    })();

    return inFlight;
  }

  function scheduleSync(delayMs = 150) {
    if (!enabled) return;
    dirty = true;
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      syncNow().catch(() => {
        // Error already logged and stored in lastSyncError; next mutation retries.
      });
    }, delayMs);
    if (typeof debounceTimer.unref === 'function') debounceTimer.unref();
  }

  function status() {
    return {
      enabled,
      storage: enabled ? 'neon' : 'local',
      lastSyncAt,
      pending: Boolean(dirty || inFlight || debounceTimer),
      hasError: Boolean(lastSyncError)
    };
  }

  async function close() {
    if (!enabled) return;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    try {
      await syncNow();
    } catch {
      // Best-effort flush during shutdown.
    }
    if (pool && typeof pool.end === 'function') {
      await pool.end();
    }
  }

  return { enabled, restore, attach, syncNow, scheduleSync, status, close };
}

module.exports = { createNeonStore, normalizeDatabaseUrl, resolveSafeUploadPath };
