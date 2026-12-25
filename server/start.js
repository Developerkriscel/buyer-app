'use strict';

const fs = require('fs');
const path = require('path');

// Load .env.local then .env (process.loadEnvFile never overwrites already-set env vars,
// so precedence is: runtime env > .env.local > .env).
if (typeof process.loadEnvFile === 'function') {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(__dirname, '..', name);
    if (fs.existsSync(file)) process.loadEnvFile(file);
  }
}

const { dbPath, dataDir, uploadDir } = require('./db');
const { createNeonStore } = require('./neon-store');

async function main() {
  const store = createNeonStore({ dbPath, dataDir, uploadDir });

  if (store.enabled) {
    console.log('[NEON] DATABASE_URL detected — restoring persisted state before startup...');
    await store.restore();
  } else {
    console.log('[STORAGE] DATABASE_URL not set — using local SQLite storage.');
  }

  // Expose the store to server/index.js without making server/index.js import `pg`
  // (which keeps scripts/build-offline-api.mjs completely unaffected).
  globalThis.__KKONNECT_NEON_STORE__ = store;
  globalThis.__KKONNECT_DEFER_LISTEN__ = true;

  const { app, db, PORT } = require('./index.js');

  if (process.argv.includes('--seed-only')) {
    if (store.enabled) {
      store.attach(db);
      await store.syncNow();
    }
    console.log('Database ready at', dbPath);
    if (store.enabled) await store.close();
    process.exit(0);
  }

  if (store.enabled) {
    store.attach(db);
    // Push the initial database (and generated signing key if new) immediately on boot.
    await store.syncNow();
    console.log('[NEON] Initial snapshot verified in Neon PostgreSQL.');
  }

  const server = app.listen(PORT, () => {
    console.log(`Krishna Konnect API http://127.0.0.1:${PORT} (storage: ${store.enabled ? 'neon' : 'local'})`);
  });

  // Periodic safety net sync every 5 minutes in case background updates occur outside HTTP mutations.
  const periodicTimer = store.enabled
    ? setInterval(() => {
        store.syncNow().catch(() => {});
      }, 5 * 60 * 1000)
    : null;
  if (periodicTimer && typeof periodicTimer.unref === 'function') periodicTimer.unref();

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[SERVER] ${signal} received — flushing state before exit...`);
    if (periodicTimer) clearInterval(periodicTimer);
    try {
      server.close();
    } catch {
      // ignore
    }
    await store.close();
    process.exit(0);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[SERVER] Fatal startup error:', err);
  process.exit(1);
});
