import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createNeonStore, normalizeDatabaseUrl, resolveSafeUploadPath } = require('../server/neon-store.js');

function createFakePgPool() {
  const snapshots = new Map();
  const files = new Map();
  let queryCount = 0;

  return {
    snapshots,
    files,
    getQueryCount: () => queryCount,
    resetQueryCount: () => {
      queryCount = 0;
    },
    async query(sql, params = []) {
      queryCount++;
      const text = sql.trim();
      if (text.startsWith('CREATE TABLE')) return { rows: [] };
      if (text.startsWith('SELECT key, data, sha256 FROM kk_db_snapshots')) {
        return { rows: Array.from(snapshots.values()) };
      }
      if (text.startsWith('SELECT rel_path, sha256, data FROM kk_uploaded_files')) {
        return { rows: Array.from(files.values()) };
      }
      if (text.startsWith('INSERT INTO kk_db_snapshots')) {
        const [key, data, sha256] = params;
        snapshots.set(key, { key, data: Buffer.from(data), sha256 });
        return { rows: [] };
      }
      if (text.startsWith('INSERT INTO kk_uploaded_files')) {
        const [rel_path, mime_type, size_bytes, sha256, data] = params;
        files.set(rel_path, { rel_path, mime_type, size_bytes, sha256, data: Buffer.from(data) });
        return { rows: [] };
      }
      if (text.startsWith('DELETE FROM kk_uploaded_files')) {
        files.delete(params[0]);
        return { rows: [] };
      }
      throw new Error(`Unexpected SQL: ${text}`);
    },
    async end() {}
  };
}

async function run() {
  // 1. URL normalization
  const neonCfg = normalizeDatabaseUrl(
    'postgresql://user:pass@ep-cool-forest.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require'
  );
  assert.deepEqual(neonCfg.ssl, { rejectUnauthorized: true });
  assert.equal(neonCfg.connectionString.includes('sslmode='), false);
  assert.equal(neonCfg.connectionString.includes('channel_binding='), false);

  const localCfg = normalizeDatabaseUrl('postgres://user:pass@127.0.0.1:5432/kkonnect');
  assert.equal(localCfg.ssl, false);

  // 2. Path traversal protection
  const base = path.join(os.tmpdir(), 'kk-path-check');
  assert.equal(resolveSafeUploadPath(base, '../secret.txt'), null);
  assert.equal(resolveSafeUploadPath(base, 'content/../../secret.txt'), null);
  assert.equal(resolveSafeUploadPath(base, '/etc/passwd'), null);
  assert.ok(resolveSafeUploadPath(base, 'content/brand-logo.png')?.endsWith(path.join('content', 'brand-logo.png')));

  // 3. Full backup -> Render wipe -> restore cycle
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-neon-test-'));
  try {
    const dataDir = path.join(tmpDir, 'data');
    const uploadDir = path.join(tmpDir, 'uploads');
    const dbPath = path.join(dataDir, 'app.sqlite');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(path.join(uploadDir, 'content'), { recursive: true });
    fs.mkdirSync(path.join(uploadDir, 'releases'), { recursive: true });

    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL; CREATE TABLE brands (id INTEGER PRIMARY KEY, name TEXT, logo_url TEXT);');
    db.prepare('INSERT INTO brands (id, name, logo_url) VALUES (?, ?, ?)').run(1, 'Custom Brand', '/uploads/content/custom.png');

    const keyBytes = Buffer.from(JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'abc', y: 'def' }));
    fs.writeFileSync(path.join(dataDir, 'release-signing.jwk.json'), keyBytes);
    const logoBytes = Buffer.from('FAKE-PNG-BRAND-LOGO');
    fs.writeFileSync(path.join(uploadDir, 'content', 'custom.png'), logoBytes);
    // APK in releases/ must be skipped by default
    fs.writeFileSync(path.join(uploadDir, 'releases', 'app.apk'), Buffer.from('BIG-APK'));

    const fakePool = createFakePgPool();
    const store1 = createNeonStore({ dbPath, dataDir, uploadDir, pool: fakePool });
    store1.attach(db);
    await store1.syncNow();

    assert.equal(fakePool.snapshots.has('app.sqlite'), true);
    assert.equal(fakePool.snapshots.has('release-signing.jwk.json'), true);
    assert.equal(fakePool.files.has('content/custom.png'), true);
    assert.equal(fakePool.files.has('releases/app.apk'), false);

    // Unchanged sync must skip all upserts
    fakePool.resetQueryCount();
    await store1.syncNow();
    assert.equal(fakePool.getQueryCount(), 0);

    // Deleting a file removes it from Neon
    fs.unlinkSync(path.join(uploadDir, 'content', 'custom.png'));
    await store1.syncNow();
    assert.equal(fakePool.files.has('content/custom.png'), false);

    // Re-add file and edit brand, sync again
    fs.writeFileSync(path.join(uploadDir, 'content', 'custom-v2.png'), Buffer.from('V2-LOGO'));
    db.prepare('UPDATE brands SET name = ?, logo_url = ? WHERE id = 1').run('Updated Brand V2', '/uploads/content/custom-v2.png');
    await store1.syncNow();
    db.close();

    // Simulate Render Free ephemeral disk wipe
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(uploadDir, { recursive: true, force: true });

    // Restore from Neon on a fresh container
    const store2 = createNeonStore({ dbPath, dataDir, uploadDir, pool: fakePool });
    const result = await store2.restore();
    assert.equal(result.restoredDb, true);
    assert.equal(result.restoredKey, true);
    assert.equal(result.restoredFiles, 1);

    const restoredDb = new DatabaseSync(dbPath);
    const brand = restoredDb.prepare('SELECT id, name, logo_url FROM brands WHERE id = 1').get();
    restoredDb.close();
    assert.equal(brand.name, 'Updated Brand V2');
    assert.equal(brand.logo_url, '/uploads/content/custom-v2.png');
    assert.equal(fs.readFileSync(path.join(uploadDir, 'content', 'custom-v2.png')).toString(), 'V2-LOGO');
    assert.equal(fs.readFileSync(path.join(dataDir, 'release-signing.jwk.json')).toString(), keyBytes.toString());

    console.log('ALL NEON STORE TESTS PASSED (URL, traversal, WAL sync, dedupe, delete, wipe+restore)');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
