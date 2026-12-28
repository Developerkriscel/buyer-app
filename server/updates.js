'use strict';

/**
 * Central In-App Update & Release Management module.
 *
 * Supports:
 * - Public update checks (no auth required) for web/PWA, android, ios and desktop.
 * - Release history / changelog and update telemetry events.
 * - Real SHA-256 package digests and ECDSA P-256 (SHA-256) digital signatures over
 *   the canonical release payload, verifiable in browsers/apps via Web Crypto.
 * - Safe package uploads (uploads/releases/) and streaming downloads with integrity headers.
 * - Authorized release manager endpoints (authRequired + requirePerm('releases')).
 *
 * Offline build note: scripts/build-offline-api.mjs bundles server/index.js with
 * browser shims where node:crypto supports sha256 only and fs has no streams. Every
 * Node-only signing/streaming path is guarded so the offline bundle compiles cleanly.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const PLATFORMS = ['web', 'android', 'ios', 'desktop'];
const PACKAGE_TYPES = ['pwa', 'apk', 'bundle', 'store_url'];
const RELEASE_STATUSES = ['draft', 'published', 'archived'];
const EVENT_TYPES = ['check', 'download_started', 'download_verified', 'install_started', 'install_succeeded', 'failed'];
const MAX_PACKAGE_BYTES = 150 * 1024 * 1024; // 150 MB
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const ALLOWED_PACKAGE_EXT = new Set(['.apk', '.zip', '.json', '.gz', '.tar', '.exe', '.dmg', '.appimage']);

const CANONICAL_FIELDS = [
  'platform',
  'channel',
  'version',
  'versionCode',
  'packageType',
  'packageSize',
  'sha256',
  'externalUrl',
  'mandatory'
];

function parseSemver(version) {
  const match = String(version || '').trim().match(SEMVER_RE);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : []
  };
}

function isValidSemver(version) {
  return !!parseSemver(version);
}

/**
 * Compares two SemVer strings: returns >0 if a > b, <0 if a < b, 0 if equal.
 * Falls back to numeric-aware string compare if either value is not strict SemVer.
 */
function compareVersions(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true });
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;
  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i++) {
    const x = pa.prerelease[i];
    const y = pb.prerelease[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      const diff = Number(x) - Number(y);
      if (diff !== 0) return diff;
    } else if (xn !== yn) {
      return xn ? -1 : 1;
    } else {
      const diff = x.localeCompare(y);
      if (diff !== 0) return diff;
    }
  }
  return 0;
}

function isLocalHostname(hostname) {
  const h = String(hostname || '').toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '10.0.2.2' ||
    /^192\.168\.\d+\.\d+$/.test(h) ||
    /^10\.\d+\.\d+\.\d+$/.test(h)
  );
}

function validateExternalUrl(rawUrl, { allowInsecureLocal = true } = {}) {
  const value = String(rawUrl || '').trim();
  if (!value) return { ok: true, value: null, warning: null };
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, error: 'Download or store URL must be a valid https:// URL.' };
  }
  if (parsed.protocol === 'https:') return { ok: true, value: parsed.toString(), warning: null };
  if (parsed.protocol === 'http:' && allowInsecureLocal && isLocalHostname(parsed.hostname)) {
    return {
      ok: true,
      value: parsed.toString(),
      warning: 'Using HTTP on a local test network. Switch to HTTPS before releasing to customers.'
    };
  }
  return { ok: false, error: 'External update URLs must use HTTPS for security.' };
}

function sha256Hex(bufferOrString) {
  return crypto.createHash('sha256').update(bufferOrString).digest('hex');
}

function canonicalPayloadFor(release) {
  const data = {};
  for (const key of CANONICAL_FIELDS) {
    const val = release[key];
    if (key === 'mandatory') data[key] = Boolean(val);
    else if (key === 'versionCode' || key === 'packageSize') data[key] = Number(val || 0);
    else data[key] = val == null ? '' : String(val);
  }
  return JSON.stringify(data);
}

function canUseNodeEcdsa() {
  return (
    typeof crypto.generateKeyPairSync === 'function' &&
    typeof crypto.createPrivateKey === 'function' &&
    typeof crypto.sign === 'function'
  );
}

/**
 * Loads or generates the server's ECDSA P-256 release signing keypair.
 * Private key stays in server/data/release-signing.jwk.json (mode 0600) or env vars.
 * Public JWK is served via GET /api/updates/public-key so clients verify signatures with Web Crypto.
 */
function loadSigningKeys(dataDir) {
  if (!canUseNodeEcdsa()) {
    return { available: false, keyId: null, publicJwk: null, privateKey: null };
  }
  try {
    if (process.env.RELEASE_SIGNING_PRIVATE_KEY && process.env.RELEASE_SIGNING_PUBLIC_KEY) {
      const privateJwk = JSON.parse(process.env.RELEASE_SIGNING_PRIVATE_KEY);
      const publicJwk = JSON.parse(process.env.RELEASE_SIGNING_PUBLIC_KEY);
      const keyId = sha256Hex(JSON.stringify({ crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y })).slice(0, 16);
      const privateKey = crypto.createPrivateKey({ key: privateJwk, format: 'jwk' });
      return { available: true, keyId, publicJwk: { ...publicJwk, key_ops: ['verify'], ext: true }, privateKey };
    }
    const keyFile = path.join(dataDir, 'release-signing.jwk.json');
    if (fs.existsSync(keyFile)) {
      const saved = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
      const privateKey = crypto.createPrivateKey({ key: saved.privateJwk, format: 'jwk' });
      const keyId = saved.keyId || sha256Hex(JSON.stringify({ crv: saved.publicJwk.crv, x: saved.publicJwk.x, y: saved.publicJwk.y })).slice(0, 16);
      return { available: true, keyId, publicJwk: saved.publicJwk, privateKey };
    }
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const privateJwk = privateKey.export({ format: 'jwk' });
    const publicJwk = { ...publicKey.export({ format: 'jwk' }), key_ops: ['verify'], ext: true };
    const keyId = sha256Hex(JSON.stringify({ crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y })).slice(0, 16);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(
      keyFile,
      JSON.stringify({ keyId, algorithm: 'ECDSA-P256-SHA256', createdAt: new Date().toISOString(), publicJwk, privateJwk }, null, 2),
      { mode: 0o600 }
    );
    return { available: true, keyId, publicJwk, privateKey };
  } catch (err) {
    console.warn('Release signing key could not be loaded:', err.message);
    return { available: false, keyId: null, publicJwk: null, privateKey: null };
  }
}

/** Signs the canonical payload using IEEE P1363 (raw r||s, 64 bytes) for direct Web Crypto compatibility. */
function signCanonical(signingKeys, payload) {
  if (!signingKeys.available || !signingKeys.privateKey) return { signature: null, keyId: null };
  const sig = crypto.sign('sha256', Buffer.from(payload, 'utf8'), {
    key: signingKeys.privateKey,
    dsaEncoding: 'ieee-p1363'
  });
  return { signature: sig.toString('base64'), keyId: signingKeys.keyId };
}

function serializeRelease(row, { includeAdmin = false } = {}) {
  if (!row) return null;
  const downloadUrl = row.package_file ? `/api/updates/download/${row.id}` : null;
  const item = {
    id: row.id,
    platform: row.platform,
    channel: row.channel,
    version: row.version,
    versionCode: Number(row.version_code || 0),
    title: row.title || `KKonnect ${row.version}`,
    releaseNotes: row.release_notes || '',
    mandatory: Boolean(row.mandatory),
    minSupportedVersion: row.min_supported_version || null,
    packageType: row.package_type,
    packageName: row.package_name || null,
    packageSize: Number(row.package_size || 0),
    sha256: row.sha256 || null,
    signature: row.signature || null,
    signingKeyId: row.signing_key_id || null,
    downloadUrl,
    externalUrl: row.external_url || null,
    status: row.status,
    publishedAt: row.published_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
  if (includeAdmin) {
    item.packageFile = row.package_file || null;
    item.createdBy = row.created_by || null;
    item.publishedBy = row.published_by || null;
    item.downloads = Number(row.download_count || 0);
    item.installs = Number(row.install_count || 0);
    item.failures = Number(row.failure_count || 0);
  }
  return item;
}

function pickLatestPublished(db, platform, channel = 'production') {
  const rows = db
    .prepare(
      `SELECT * FROM app_releases
       WHERE platform = ? AND channel = ? AND status = 'published'`
    )
    .all(platform, channel);
  if (!rows.length) return null;
  rows.sort((a, b) => {
    const semverDiff = compareVersions(b.version, a.version);
    if (semverDiff !== 0) return semverDiff;
    return Number(b.version_code || 0) - Number(a.version_code || 0);
  });
  return rows[0];
}

function removeReleaseFile(releasesDir, filename) {
  if (!filename) return;
  try {
    fs.unlinkSync(path.join(releasesDir, path.basename(filename)));
  } catch {
    // Already removed.
  }
}

function safeFileName(original, platform, version) {
  const ext = path.extname(String(original || '')).toLowerCase();
  const safeExt = ALLOWED_PACKAGE_EXT.has(ext) ? ext : platform === 'android' ? '.apk' : '.zip';
  const slug = String(version || 'release').replace(/[^0-9A-Za-z._-]/g, '-');
  return `buyer-connect-${platform}-${slug}-${Date.now()}${safeExt}`;
}

function hashFileSyncOrStream(filePath) {
  const data = fs.readFileSync(filePath);
  return { sha256: sha256Hex(data), size: data.length };
}

function registerUpdateRoutes(app, db, { authRequired, requirePerm, logActivity, uploadDir, dataDir }) {
  const releasesDir = path.join(uploadDir, 'releases');
  fs.mkdirSync(releasesDir, { recursive: true });
  const signingKeys = loadSigningKeys(dataDir);

  // Backfill real ECDSA signatures for seeded baseline releases on real Node server startup.
  if (signingKeys.available) {
    const unsigned = db.prepare(`SELECT * FROM app_releases WHERE signature IS NULL OR signature = ''`).all();
    for (const row of unsigned) {
      const { signature, keyId } = signCanonical(signingKeys, canonicalPayloadFor(serializeRelease(row)));
      if (signature) {
        db.prepare(`UPDATE app_releases SET signature = ?, signing_key_id = ? WHERE id = ?`).run(signature, keyId, row.id);
      }
    }
  }

  const storage =
    typeof multer.diskStorage === 'function'
      ? multer.diskStorage({
          destination: (_req, _file, cb) => cb(null, releasesDir),
          filename: (req, file, cb) => {
            const platform = PLATFORMS.includes(req.body?.platform) ? req.body.platform : 'android';
            const version = req.body?.version || 'pkg';
            cb(null, safeFileName(file.originalname, platform, version));
          }
        })
      : multer.memoryStorage();

  const packageUpload = multer({
    storage,
    limits: { fileSize: MAX_PACKAGE_BYTES, files: 1 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(String(file.originalname || '')).toLowerCase();
      if (!ALLOWED_PACKAGE_EXT.has(ext)) {
        return cb(new Error(`Unsupported package file type (${ext || 'unknown'}). Allowed: .apk, .zip, .json, .exe, .dmg, .AppImage`));
      }
      cb(null, true);
    }
  });

  /** Public signing key so clients verify release manifests via Web Crypto. */
  app.get('/api/updates/public-key', (_req, res) => {
    if (!signingKeys.available) {
      return res.json({ available: false, algorithm: 'ECDSA-P256-SHA256', keyId: null, publicKeyJwk: null });
    }
    res.json({
      available: true,
      algorithm: 'ECDSA-P256-SHA256',
      keyId: signingKeys.keyId,
      publicKeyJwk: signingKeys.publicJwk
    });
  });

  /**
   * Public update check (NO authentication required).
   * Query: platform=web|android|ios|desktop&channel=production&currentVersion=0.2.1&versionCode=3
   */
  app.get('/api/updates/check', (req, res) => {
    const rawPlatform = String(req.query.platform || 'web').toLowerCase();
    const platform = PLATFORMS.includes(rawPlatform) ? rawPlatform : 'web';
    const channel = String(req.query.channel || 'production').trim().toLowerCase() || 'production';
    const currentVersion = String(req.query.currentVersion || '0.0.0').trim();
    const currentVersionCode = Number(req.query.versionCode || 0) || 0;

    const latestRow = pickLatestPublished(db, platform, channel);
    const checkedAt = new Date().toISOString();
    res.set('Cache-Control', 'no-store');

    if (!latestRow) {
      return res.json({
        platform,
        channel,
        currentVersion,
        currentVersionCode,
        latestVersion: currentVersion,
        latestVersionCode: currentVersionCode,
        updateAvailable: false,
        mandatory: false,
        minSupportedVersion: null,
        forceUpdate: false,
        checkedAt,
        release: null,
        canonicalPayload: null,
        publicKeyJwk: signingKeys.publicJwk || null
      });
    }

    const latest = serializeRelease(latestRow);
    const versionDiff = compareVersions(latest.version, currentVersion);
    const codeDiff = latest.versionCode - currentVersionCode;
    const updateAvailable =
      platform === 'android'
        ? versionDiff > 0 || (versionDiff === 0 && currentVersionCode > 0 && codeDiff > 0)
        : versionDiff > 0;

    const belowMin =
      latest.minSupportedVersion && isValidSemver(latest.minSupportedVersion)
        ? compareVersions(currentVersion, latest.minSupportedVersion) < 0
        : false;
    const forceUpdate = Boolean(updateAvailable && (latest.mandatory || belowMin));
    const canonicalPayload = canonicalPayloadFor(latest);

    res.json({
      platform,
      channel,
      currentVersion,
      currentVersionCode,
      latestVersion: latest.version,
      latestVersionCode: latest.versionCode,
      updateAvailable,
      mandatory: Boolean(latest.mandatory),
      minSupportedVersion: latest.minSupportedVersion,
      forceUpdate,
      checkedAt,
      release: latest,
      canonicalPayload,
      publicKeyJwk: signingKeys.publicJwk || null
    });
  });

  /** Public changelog / update history for published releases. */
  app.get('/api/updates/history', (req, res) => {
    const rawPlatform = String(req.query.platform || '').toLowerCase();
    const channel = String(req.query.channel || 'production').trim().toLowerCase() || 'production';
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20) || 20));
    const params = [channel];
    let sql = `SELECT * FROM app_releases WHERE status = 'published' AND channel = ?`;
    if (PLATFORMS.includes(rawPlatform)) {
      sql += ` AND platform = ?`;
      params.push(rawPlatform);
    }
    const rows = db.prepare(sql).all(...params);
    rows.sort((a, b) => {
      const diff = compareVersions(b.version, a.version);
      if (diff !== 0) return diff;
      return String(b.published_at || b.created_at).localeCompare(String(a.published_at || a.created_at));
    });
    res.set('Cache-Control', 'no-store');
    res.json({ items: rows.slice(0, limit).map((r) => serializeRelease(r)) });
  });

  /** Public package download endpoint for published releases only. */
  app.get('/api/updates/download/:id', (req, res) => {
    const row = db
      .prepare(`SELECT * FROM app_releases WHERE id = ? AND status = 'published'`)
      .get(Number(req.params.id));
    if (!row) {
      return res.status(404).json({ error: 'Release package not found or not published.' });
    }
    if (!row.package_file) {
      if (row.external_url && /^https:\/\//i.test(row.external_url)) {
        return res.redirect(302, row.external_url);
      }
      return res.status(404).json({ error: 'Release package not found or not published.' });
    }
    const safeName = path.basename(row.package_file);
    const fullPath = path.join(releasesDir, safeName);
    if (!fs.existsSync(fullPath)) {
      // Render's free disk resets on restart; fall back to the permanent HTTPS URL (e.g. GitHub) if set.
      if (row.external_url && /^https:\/\//i.test(row.external_url)) {
        return res.redirect(302, row.external_url);
      }
      return res.status(404).json({ error: 'Release package file is missing on the server.' });
    }
    const mime =
      safeName.endsWith('.apk')
        ? 'application/vnd.android.package-archive'
        : safeName.endsWith('.zip')
          ? 'application/zip'
          : safeName.endsWith('.json')
            ? 'application/json'
            : 'application/octet-stream';
    const downloadName = row.package_name ? path.basename(row.package_name) : safeName;
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (row.sha256) res.setHeader('X-Content-SHA256', row.sha256);
    if (row.signature) res.setHeader('X-Release-Signature', row.signature);
    if (row.signing_key_id) res.setHeader('X-Release-Key-Id', row.signing_key_id);
    if (row.package_size) res.setHeader('Content-Length', String(row.package_size));

    if (typeof fs.createReadStream === 'function') {
      fs.createReadStream(fullPath).pipe(res);
    } else {
      res.send(fs.readFileSync(fullPath));
    }
  });

  /** Lightweight update event log (accessible without auth so login-screen updates are audited). */
  app.post('/api/updates/events', (req, res) => {
    const rawPlatform = String(req.body?.platform || 'web').toLowerCase();
    const platform = PLATFORMS.includes(rawPlatform) ? rawPlatform : 'web';
    const event = String(req.body?.event || '').toLowerCase();
    if (!EVENT_TYPES.includes(event)) {
      return res.status(400).json({ error: 'Invalid update event type.' });
    }
    const releaseId = req.body?.releaseId ? Number(req.body.releaseId) : null;
    const fromVersion = req.body?.fromVersion ? String(req.body.fromVersion).slice(0, 40) : null;
    const toVersion = req.body?.toVersion ? String(req.body.toVersion).slice(0, 40) : null;
    const deviceInfo = req.body?.deviceInfo
      ? String(req.body.deviceInfo).slice(0, 240)
      : String(req.headers['user-agent'] || '').slice(0, 240);
    const errorMessage = req.body?.errorMessage ? String(req.body.errorMessage).slice(0, 400) : null;
    const userId = req.body?.userId ? Number(req.body.userId) : null;

    db.prepare(
      `INSERT INTO update_events(release_id, platform, from_version, to_version, event, device_info, user_id, error_message)
       VALUES (?,?,?,?,?,?,?,?)`
    ).run(releaseId || null, platform, fromVersion, toVersion, event, deviceInfo, userId || null, errorMessage);
    res.status(201).json({ ok: true });
  });

  // ── Authorized Release Manager endpoints ────────────────────────────────────

  app.get('/api/admin/updates/releases', authRequired(db), requirePerm('releases'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT r.*,
           (SELECT COUNT(*) FROM update_events e WHERE e.release_id = r.id AND e.event = 'download_started') AS download_count,
           (SELECT COUNT(*) FROM update_events e WHERE e.release_id = r.id AND e.event = 'install_succeeded') AS install_count,
           (SELECT COUNT(*) FROM update_events e WHERE e.release_id = r.id AND e.event = 'failed') AS failure_count
         FROM app_releases r
         ORDER BY r.id DESC`
      )
      .all();
    res.json({
      items: rows.map((r) => serializeRelease(r, { includeAdmin: true })),
      signing: {
        available: signingKeys.available,
        algorithm: 'ECDSA-P256-SHA256',
        keyId: signingKeys.keyId
      }
    });
  });

  app.get('/api/admin/updates/events', authRequired(db), requirePerm('releases'), (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50) || 50));
    const rows = db
      .prepare(
        `SELECT id, release_id AS releaseId, platform, from_version AS fromVersion, to_version AS toVersion,
                event, device_info AS deviceInfo, error_message AS errorMessage, created_at AS createdAt
         FROM update_events
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(limit);
    res.json({ items: rows });
  });

  function signReleaseRow(row) {
    const payload = canonicalPayloadFor(serializeRelease(row));
    return signCanonical(signingKeys, payload);
  }

  function handleUpload(req, res, next) {
    const contentType = String(req.headers['content-type'] || '');
    if (!contentType.includes('multipart/form-data')) return next();
    packageUpload.single('package')(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || 'Package upload failed.' });
      next();
    });
  }

  app.post('/api/admin/updates/releases', authRequired(db), requirePerm('releases'), handleUpload, (req, res) => {
    const body = req.body || {};
    const platform = String(body.platform || '').toLowerCase();
    if (!PLATFORMS.includes(platform)) {
      if (req.file?.path) removeReleaseFile(releasesDir, req.file.path);
      return res.status(400).json({ error: 'Platform must be web, android, ios, or desktop.' });
    }
    const channel = String(body.channel || 'production').trim().toLowerCase() || 'production';
    const version = String(body.version || '').trim();
    if (!isValidSemver(version)) {
      if (req.file?.path) removeReleaseFile(releasesDir, req.file.path);
      return res.status(400).json({ error: 'Version must follow SemVer (for example 1.0.1).' });
    }
    const existing = db
      .prepare('SELECT id FROM app_releases WHERE platform = ? AND channel = ? AND version = ?')
      .get(platform, channel, version);
    if (existing) {
      if (req.file?.path) removeReleaseFile(releasesDir, req.file.path);
      return res.status(409).json({ error: `Version ${version} already exists for ${platform} (${channel}).` });
    }

    const maxCodeRow = db
      .prepare('SELECT MAX(version_code) AS maxCode FROM app_releases WHERE platform = ? AND channel = ?')
      .get(platform, channel);
    const parsedCode = Number(body.versionCode || 0);
    const versionCode = Number.isInteger(parsedCode) && parsedCode > 0 ? parsedCode : Number(maxCodeRow?.maxCode || 0) + 1;
    const title = String(body.title || `KKonnect ${version}`).trim().slice(0, 120);
    const releaseNotes = String(body.releaseNotes || '').trim().slice(0, 5000);
    const mandatory = body.mandatory === true || body.mandatory === 'true' || body.mandatory === '1' || body.mandatory === 1 ? 1 : 0;
    const minSupportedVersion = body.minSupportedVersion ? String(body.minSupportedVersion).trim() : null;
    if (minSupportedVersion && !isValidSemver(minSupportedVersion)) {
      if (req.file?.path) removeReleaseFile(releasesDir, req.file.path);
      return res.status(400).json({ error: 'Minimum supported version must follow SemVer (for example 0.2.0).' });
    }

    const defaultPackageType =
      platform === 'android' ? 'apk' : platform === 'ios' ? 'store_url' : platform === 'web' ? 'pwa' : 'bundle';
    const packageType = PACKAGE_TYPES.includes(String(body.packageType || '').toLowerCase())
      ? String(body.packageType).toLowerCase()
      : defaultPackageType;

    const urlCheck = validateExternalUrl(body.externalUrl, { allowInsecureLocal: true });
    if (!urlCheck.ok) {
      if (req.file?.path) removeReleaseFile(releasesDir, req.file.path);
      return res.status(400).json({ error: urlCheck.error });
    }

    let packageFile = null;
    let packageName = null;
    let packageSize = 0;
    let sha256 = body.sha256 ? String(body.sha256).trim().toLowerCase() : null;

    if (req.file) {
      if (req.file.path) {
        packageFile = path.basename(req.file.path);
        const info = hashFileSyncOrStream(req.file.path);
        packageSize = info.size;
        if (sha256 && sha256 !== info.sha256) {
          removeReleaseFile(releasesDir, packageFile);
          return res.status(400).json({ error: 'Provided SHA-256 does not match the uploaded file.' });
        }
        sha256 = info.sha256;
      } else if (req.file.buffer) {
        const name = safeFileName(req.file.originalname, platform, version);
        const target = path.join(releasesDir, name);
        fs.writeFileSync(target, req.file.buffer);
        packageFile = name;
        packageSize = req.file.buffer.length;
        sha256 = sha256Hex(req.file.buffer);
      }
      packageName = path.basename(String(req.file.originalname || packageFile));
    } else if (!sha256) {
      // Deterministic integrity hash for metadata-only PWA / store URL releases.
      sha256 = sha256Hex(`${platform}|${channel}|${version}|${versionCode}|${packageType}|${urlCheck.value || ''}|${releaseNotes}`);
    }

    if (sha256 && !/^[a-f0-9]{64}$/.test(sha256)) {
      if (packageFile) removeReleaseFile(releasesDir, packageFile);
      return res.status(400).json({ error: 'SHA-256 must be a 64-character hex string.' });
    }

    if (platform === 'ios' && !urlCheck.value) {
      return res.status(400).json({ error: 'iOS releases require an official Apple App Store HTTPS URL.' });
    }

    const publishNow = body.publishNow === true || body.publishNow === 'true' || body.publishNow === '1';
    const status = publishNow ? 'published' : 'draft';
    const publishedAt = publishNow ? new Date().toISOString() : null;

    const draftForSign = {
      platform,
      channel,
      version,
      versionCode,
      packageType,
      packageSize,
      sha256,
      externalUrl: urlCheck.value,
      mandatory: Boolean(mandatory)
    };
    const { signature, keyId } = signCanonical(signingKeys, canonicalPayloadFor(draftForSign));

    const result = db
      .prepare(
        `INSERT INTO app_releases(
          platform, channel, version, version_code, title, release_notes, mandatory, min_supported_version,
          package_type, package_file, package_name, package_size, sha256, signature, signing_key_id,
          external_url, status, published_at, created_by, published_by
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        platform,
        channel,
        version,
        versionCode,
        title,
        releaseNotes,
        mandatory,
        minSupportedVersion,
        packageType,
        packageFile,
        packageName,
        packageSize,
        sha256,
        signature,
        keyId,
        urlCheck.value,
        status,
        publishedAt,
        req.user.email,
        publishNow ? req.user.email : null
      );

    logActivity(
      req.user.email,
      publishNow ? 'release published' : 'release created',
      `${platform} v${version} (#${versionCode})${mandatory ? ' [mandatory]' : ''}`
    );

    const created = db.prepare('SELECT * FROM app_releases WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({
      release: serializeRelease(created, { includeAdmin: true }),
      warning: urlCheck.warning || null
    });
  });

  app.patch('/api/admin/updates/releases/:id', authRequired(db), requirePerm('releases'), (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM app_releases WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Release not found.' });
    const body = req.body || {};

    const title = body.title !== undefined ? String(body.title).trim().slice(0, 120) : row.title;
    const releaseNotes = body.releaseNotes !== undefined ? String(body.releaseNotes).trim().slice(0, 5000) : row.release_notes;
    const mandatory = body.mandatory !== undefined ? (body.mandatory ? 1 : 0) : row.mandatory;
    const minSupportedVersion =
      body.minSupportedVersion !== undefined ? (body.minSupportedVersion ? String(body.minSupportedVersion).trim() : null) : row.min_supported_version;
    if (minSupportedVersion && !isValidSemver(minSupportedVersion)) {
      return res.status(400).json({ error: 'Minimum supported version must follow SemVer.' });
    }
    let externalUrl = row.external_url;
    let warning = null;
    if (body.externalUrl !== undefined) {
      const check = validateExternalUrl(body.externalUrl, { allowInsecureLocal: true });
      if (!check.ok) return res.status(400).json({ error: check.error });
      externalUrl = check.value;
      warning = check.warning;
    }

    const updatedModel = {
      ...row,
      title,
      release_notes: releaseNotes,
      mandatory,
      min_supported_version: minSupportedVersion,
      external_url: externalUrl
    };
    const { signature, keyId } = signReleaseRow(updatedModel);

    db.prepare(
      `UPDATE app_releases
       SET title = ?, release_notes = ?, mandatory = ?, min_supported_version = ?, external_url = ?,
           signature = ?, signing_key_id = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(title, releaseNotes, mandatory, minSupportedVersion, externalUrl, signature, keyId, id);

    logActivity(req.user.email, 'release updated', `${row.platform} v${row.version}`);
    res.json({ release: serializeRelease(db.prepare('SELECT * FROM app_releases WHERE id = ?').get(id), { includeAdmin: true }), warning });
  });

  app.post('/api/admin/updates/releases/:id/publish', authRequired(db), requirePerm('releases'), (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM app_releases WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Release not found.' });
    const { signature, keyId } = signReleaseRow(row);
    const publishedAt = new Date().toISOString();
    db.prepare(
      `UPDATE app_releases
       SET status = 'published', published_at = ?, published_by = ?, signature = ?, signing_key_id = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(publishedAt, req.user.email, signature, keyId, id);
    logActivity(req.user.email, 'release published', `${row.platform} v${row.version} (#${row.version_code})`);
    res.json({ release: serializeRelease(db.prepare('SELECT * FROM app_releases WHERE id = ?').get(id), { includeAdmin: true }) });
  });

  app.post('/api/admin/updates/releases/:id/unpublish', authRequired(db), requirePerm('releases'), (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM app_releases WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Release not found.' });
    db.prepare(`UPDATE app_releases SET status = 'archived', updated_at = datetime('now') WHERE id = ?`).run(id);
    logActivity(req.user.email, 'release unpublished', `${row.platform} v${row.version}`);
    res.json({ release: serializeRelease(db.prepare('SELECT * FROM app_releases WHERE id = ?').get(id), { includeAdmin: true }) });
  });

  app.delete('/api/admin/updates/releases/:id', authRequired(db), requirePerm('releases'), (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM app_releases WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Release not found.' });
    if (row.status === 'published') {
      return res.status(400).json({ error: 'Unpublish this release before deleting it.' });
    }
    if (row.package_file) removeReleaseFile(releasesDir, row.package_file);
    db.prepare('DELETE FROM app_releases WHERE id = ?').run(id);
    logActivity(req.user.email, 'release deleted', `${row.platform} v${row.version}`);
    res.json({ ok: true });
  });
}

module.exports = {
  registerUpdateRoutes,
  compareVersions,
  isValidSemver,
  canonicalPayloadFor,
  sha256Hex,
  PLATFORMS,
  PACKAGE_TYPES,
  RELEASE_STATUSES
};
