const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Optional settings (SMTP, JWT_SECRET; see .env.example). Loaded first: the modules below read them.
const envFile = path.join(__dirname, '..', '.env');
if (typeof process.loadEnvFile === 'function' && fs.existsSync(envFile)) process.loadEnvFile(envFile);

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const { getDb, getSetting, setSetting, nextSeq, uploadDir, assignProductBrands, passwordProblem, isProduction } = require('./db');
const {
  TOKEN_HOURS,
  signUser,
  authRequired,
  requirePerm,
  hasPerm,
  ROLE_PERMS,
  assertBuyerAccess,
  otpSettings,
  serverSecret
} = require('./auth');
const { mailConfigured, sendMail } = require('./mail');
const { smsConfigured, sendSms } = require('./sms');
const { kriscelWaConfigured, normalizePhoneE164, createWhatsAppOtpService } = require('./whatsapp-otp');
const { streamInvoicePdf, streamReceiptPdf } = require('./pdf');
const containerTracking = require('./containers');
const { registerContentRoutes, VISIBLE_CATEGORIES, VISIBLE_PRODUCT, PRODUCT_BRAND_NAME, runStatus } = require('./content');
const { registerUpdateRoutes } = require('./updates');
const { legalDocument, legalPage, deletionPage } = require('./legal');

const db = getDb();
const app = express();
const PORT = process.env.PORT || 3000;
const PRODUCTION = isProduction();
const neonStore = globalThis.__KKONNECT_NEON_STORE__ || null;
const whatsappOtp = createWhatsAppOtpService({
  db,
  getSecret: serverSecret,
  settingsFn: () => otpSettings(db)
});

// Persist SQLite + uploaded files to Neon after every successful state-changing request.
if (neonStore && neonStore.enabled) {
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      res.on('finish', () => {
        if (res.statusCode < 400) neonStore.scheduleSync(150);
      });
    }
    next();
  });
}

// A live server runs behind nginx on the same machine: the visitor's address then comes from X-Forwarded-For
// (req.ip), so the limits on wrong tries count each visitor and not nginx.
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(cors(corsOptions()));
app.use(express.json({ limit: '8mb' }));

/**
 * Which web pages may call the API from a browser. While testing, any. On a live server: the Android app
 * (https://localhost), an iPhone app (capacitor://localhost), the server's own address (PUBLIC_URL, where the web
 * Admin Panel is) and any in CORS_ORIGINS (comma-separated). This only limits browsers: sign-in and the limits on
 * wrong tries protect the API from everything else.
 */
function corsOptions() {
  if (!PRODUCTION) return undefined;
  const allowed = new Set(['https://localhost', 'capacitor://localhost']);
  for (const origin of [process.env.PUBLIC_URL, ...String(process.env.CORS_ORIGINS || '').split(',')]) {
    try {
      if (origin && origin.trim()) allowed.add(new URL(origin.trim()).origin);
    } catch {
      console.warn(`Ignoring ${origin}: not a web address (PUBLIC_URL, CORS_ORIGINS)`);
    }
  }
  return { origin: (origin, done) => done(null, !origin || allowed.has(origin)) };
}

// ---- Uploaded files (/uploads/...) ----
// Product, category, brand and content pictures are public. Files that belong to a person (enquiry and complaint
// attachments, profile photos) are private: the API hands out links signed with the server's secret, which work
// for about a week (privateUploadUrl), and anything else gets 403.
const PRIVATE_UPLOADS = new Set(['attachments', 'avatars']);
const SIGNED_LINK_DAYS = 7;
// Shown in the page itself (pictures and PDFs); anything else is downloaded, so it cannot run as a web page here.
const SHOWN_UPLOADS = /\.(jpe?g|png|webp|gif|pdf)$/i;

function uploadSignature(file, expires) {
  return crypto.createHmac('sha256', serverSecret()).update(`upload:${file}:${expires}`).digest('hex').slice(0, 40);
}

/** A signed link to a private upload. It stays the same all day, so the app can cache the picture. */
function privateUploadUrl(folder, name) {
  const day = 24 * 60 * 60;
  const expires = (Math.floor(Date.now() / 1000 / day) + 1 + SIGNED_LINK_DAYS) * day;
  const file = `${folder}/${name}`;
  return `/uploads/${folder}/${encodeURIComponent(name)}?expires=${expires}&sig=${uploadSignature(file, expires)}`;
}

function uploadAccess(req, res, next) {
  const parts = req.path.split('/').filter(Boolean);
  if (PRIVATE_UPLOADS.has(parts[0])) {
    let name = '';
    try {
      name = parts.length === 2 ? decodeURIComponent(parts[1]) : '';
    } catch {
      name = '';
    }
    const expires = Number(req.query.expires);
    const given = Buffer.from(String(req.query.sig || ''));
    const wanted = Buffer.from(name ? uploadSignature(`${parts[0]}/${name}`, expires) : '');
    const valid = name && Number.isInteger(expires) && expires * 1000 > Date.now() && given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
    if (!valid) return res.status(403).json({ error: 'This link has expired. Open the file again from the app.' });
  }
  if (!SHOWN_UPLOADS.test(req.path)) res.setHeader('Content-Disposition', 'attachment');
  if (!/\.pdf$/i.test(req.path)) res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  next();
}

app.use('/uploads', uploadAccess, express.static(uploadDir));

// ---- Limits on wrong tries ----
// Wrong passwords, PINs and other failed tries, counted per key for 15 minutes from the first. Once a key reaches
// its limit the request is refused until those minutes are over. Kept in memory: restarting the API clears them.
const WRONG_TRY_MINUTES = 15;
const wrongTries = new Map();

/** The visitor's address (behind nginx, from X-Forwarded-For: see trust proxy above). */
function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}

/** Minutes until every [key, limit] is under its limit again, or 0 when none has reached it. */
function wrongTryWait(limits) {
  const now = Date.now();
  let wait = 0;
  for (const [key, max] of limits) {
    const entry = wrongTries.get(key);
    if (!entry) continue;
    if (now >= entry.resetAt) wrongTries.delete(key);
    else if (entry.count >= max) wait = Math.max(wait, Math.ceil((entry.resetAt - now) / 60000));
  }
  return wait;
}

function countWrongTry(limits) {
  const now = Date.now();
  if (wrongTries.size > 20000) {
    for (const [key, entry] of wrongTries) if (now >= entry.resetAt) wrongTries.delete(key);
  }
  for (const [key] of limits) {
    const entry = wrongTries.get(key);
    if (!entry || now >= entry.resetAt) wrongTries.set(key, { count: 1, resetAt: now + WRONG_TRY_MINUTES * 60000 });
    else entry.count++;
  }
}

/**
 * Sign-in limits: 5 wrong tries for one account from one address, 30 from one address (any accounts) and 20 for one
 * account (from anywhere). The last stops a spread-out attack on one account without letting a stranger lock its owner out for long.
 */
function signInLimits(req, user, identifier) {
  const ip = clientIp(req);
  const account = user ? `user:${user.id}` : `name:${identifier.toLowerCase().replace(/[^a-z0-9@.]/g, '')}`;
  return [
    [`sign-in:${ip}:${account}`, 5],
    [`sign-in-ip:${ip}`, 30],
    [`sign-in-account:${account}`, 20]
  ];
}

function tooManyTries(res, wait) {
  return res.status(429).json({
    error: `Too many wrong tries. Please wait ${wait} minute${wait === 1 ? '' : 's'}, or reset your password with Forgot password.`
  });
}

// Compared with when an account does not exist, so a wrong name takes as long to answer as a wrong password.
let dummyPasswordHash = '';
function passwordMatches(user, password) {
  if (user && user.password_hash) return bcrypt.compareSync(password, user.password_hash);
  dummyPasswordHash ||= bcrypt.hashSync(crypto.randomBytes(12).toString('hex'), 10);
  bcrypt.compareSync(password, dummyPasswordHash);
  return false;
}

function pinProblem(rawPin) {
  const pin = String(rawPin || '');
  if (!/^\d{4}$|^\d{6}$/.test(pin)) return 'PIN must be 4 or 6 digits.';
  if (
    /^(\d)\1+$/.test(pin) ||
    '0123456789'.includes(pin) ||
    '9876543210'.includes(pin)
  ) {
    return 'Choose a stronger PIN (avoid repeated or sequential digits like 1111 or 1234).';
  }
  return '';
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, path.join(uploadDir, 'attachments')),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').slice(0, 8);
    cb(null, `${Date.now()}-${crypto.randomBytes(9).toString('hex')}${ext}`);
  }
});
// Photos, PDFs, Word and Excel files, and plain text. Not web pages or SVG pictures, which could run scripts.
const ATTACHMENT_TYPES = /^image\/(jpe?g|png|webp|gif|heic|heif)$|^application\/pdf$|msword|officedocument|^text\/(plain|csv)$/;
const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ATTACHMENT_TYPES.test(file.mimetype);
    cb(ok ? null : new Error('File type not allowed'), ok);
  }
});

// Profile photos: one small image per user, kept in uploads/avatars. Held in memory first so the
// file's own bytes can be checked before anything is written.
const AVATAR_DIR = path.join(uploadDir, 'avatars');
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
const avatarUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: AVATAR_MAX_BYTES, files: 1 } });

/** jpg, png or webp from the file's first bytes, or null when it is not one of those. */
function imageKind(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function removeAvatarFile(name) {
  if (!name) return;
  try {
    fs.unlinkSync(path.join(AVATAR_DIR, path.basename(name)));
  } catch {
    // Already gone.
  }
}

function logActivity(actor, action, detail) {
  db.prepare('INSERT INTO activities(actor,action,detail) VALUES (?,?,?)').run(actor || 'system', action, detail || '');
}

// Preferences a user can set in the app. dateFormat uses Angular-style tokens; the app formats dates with it.
const DATE_FORMATS = ['d MMM yyyy', 'dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd'];
const DEFAULT_PREFERENCES = {
  dateFormat: 'd MMM yyyy',
  timeFormat: '12h',
  notifications: { orders: true, invoices: true, offers: true, announcements: true, support: true }
};

function preferencesOf(user) {
  let saved = {};
  try {
    saved = user?.preferences ? JSON.parse(user.preferences) : {};
  } catch {
    saved = {};
  }
  const notifications = { ...DEFAULT_PREFERENCES.notifications };
  for (const topic of Object.keys(notifications)) {
    if (typeof saved.notifications?.[topic] === 'boolean') notifications[topic] = saved.notifications[topic];
  }
  return {
    dateFormat: DATE_FORMATS.includes(saved.dateFormat) ? saved.dateFormat : DEFAULT_PREFERENCES.dateFormat,
    timeFormat: saved.timeFormat === '24h' ? '24h' : '12h',
    notifications
  };
}

// The preference switch that covers each kind of notification. Kinds not listed (system, manual) always go out.
const NOTIFICATION_TOPICS = {
  order: 'orders',
  invoice: 'invoices',
  payment: 'invoices',
  campaign: 'offers',
  offer: 'offers',
  announcement: 'announcements',
  enquiry: 'support',
  complaint: 'support'
};

function wantsNotification(buyerId, userId, type) {
  const topic = NOTIFICATION_TOPICS[type];
  if (!topic) return true;
  const user = userId
    ? db.prepare('SELECT preferences FROM users WHERE id = ?').get(userId)
    : buyerId
      ? db.prepare(`SELECT preferences FROM users WHERE buyer_id = ? AND role = 'buyer'`).get(buyerId)
      : null;
  return !user || preferencesOf(user).notifications[topic];
}

function notify({ buyerId, userId, title, body, type, entityType, entityId }) {
  if (!wantsNotification(buyerId, userId, type)) return;
  db.prepare(
    `INSERT INTO notifications(buyer_id,user_id,title,body,type,entity_type,entity_id) VALUES (?,?,?,?,?,?,?)`
  ).run(buyerId || null, userId || null, title, body, type, entityType || null, entityId || null);
}

function maskEmail(email) {
  const [u, d] = String(email).split('@');
  if (!d) return '***';
  const vis = u.slice(0, 2);
  return `${vis}${'*'.repeat(Math.max(3, u.length - 2))}@${d}`;
}

/** An email with the second half of its name hidden: priya.sharma@acme.com → priya.••••••@acme.com. */
function halfMaskEmail(email) {
  const at = String(email || '').lastIndexOf('@');
  if (at < 1) return null;
  const name = email.slice(0, at);
  const shown = Math.floor(name.length / 2);
  return name.slice(0, shown) + '•'.repeat(name.length - shown) + email.slice(at);
}

/** A phone number with all but its last 4 digits hidden: 9000000010 → ••••••0010. */
function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length <= 4) return '•'.repeat(digits.length);
  return '•'.repeat(digits.length - 4) + digits.slice(-4);
}

/** Sample names, until sales people come from the sales person API. */
const SAMPLE_SALES_PEOPLE = ['Rahul Verma', 'Neha Kapoor', 'Amit Joshi', 'Pooja Iyer', 'Vikram Singh', 'Sneha Reddy'];

/** The sales person aligned with a buyer. For now a sample name, always the same for a buyer: replace with the sales person API. */
function salesPersonFor(buyer) {
  return SAMPLE_SALES_PEOPLE[buyer.id % SAMPLE_SALES_PEOPLE.length];
}

function registrationTokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function registrationRateLimited(req, action, limit) {
  const now = new Date();
  const fingerprint = crypto.createHash('sha256').update(`${action}:${clientIp(req)}`).digest('hex');
  const record = db.prepare('SELECT * FROM registration_rate_limits WHERE fingerprint = ?').get(fingerprint);
  const startedAt = record ? new Date(record.window_started_at) : null;
  const expired = !startedAt || Number.isNaN(startedAt.getTime()) || now.getTime() - startedAt.getTime() >= 15 * 60 * 1000;

  if (expired) {
    db.prepare(
      `INSERT INTO registration_rate_limits(fingerprint,attempts,window_started_at) VALUES (?,?,?)
       ON CONFLICT(fingerprint) DO UPDATE SET attempts=excluded.attempts, window_started_at=excluded.window_started_at`
    ).run(fingerprint, 1, now.toISOString());
    db.prepare('DELETE FROM registration_rate_limits WHERE window_started_at < ?').run(
      new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()
    );
    return false;
  }
  if (record.attempts >= limit) return true;
  db.prepare('UPDATE registration_rate_limits SET attempts = attempts + 1 WHERE fingerprint = ?').run(fingerprint);
  return false;
}

function findRegistrationChallenge(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) return null;
  const challenge = db
    .prepare('SELECT * FROM registration_challenges WHERE token_hash = ? AND consumed = 0')
    .get(registrationTokenHash(token));
  return challenge && new Date(challenge.expires_at) > new Date() ? challenge : null;
}

function registrationPasswordError(password) {
  return passwordProblem(password);
}

function paginate(req) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 20));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function refreshInvoiceStatus(invoiceId) {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  if (!inv) return;
  const pending = inv.total_amount - inv.paid_amount;
  let status = inv.status;
  if (inv.paid_amount <= 0) status = new Date(inv.due_date) < new Date() ? 'Overdue' : 'Pending';
  else if (pending <= 0.009) status = 'Paid';
  else status = new Date(inv.due_date) < new Date() ? 'Overdue' : 'Partially Paid';
  db.prepare('UPDATE invoices SET status = ? WHERE id = ?').run(status, invoiceId);
}

function publicUser(u) {
  if (!u) return null;
  const buyer = u.buyer_id ? db.prepare('SELECT * FROM buyers WHERE id = ?').get(u.buyer_id) : null;
  return {
    id: u.id,
    appUserId: u.app_user_id,
    email: u.email,
    role: u.role,
    status: u.status,
    buyer: buyer
      ? {
          id: buyer.id,
          buyerCode: buyer.buyer_code,
          name: buyer.name,
          company: buyer.company,
          mobile: buyer.mobile,
          email: buyer.email,
          address: buyer.address,
          city: buyer.city,
          state: buyer.state,
          country: buyer.country,
          postalCode: buyer.postal_code,
          gst: buyer.gst,
          groupName: buyer.group_name,
          status: buyer.status
        }
      : null,
    permissions: ROLE_PERMS[u.role] || [],
    memberSince: u.created_at,
    lastLoginAt: u.last_login_at || null,
    passwordChangedAt: u.password_changed_at || null,
    hasPassword: !!u.password_hash,
    hasPin: !!u.pin_hash,
    pinLength: u.pin_hash ? (u.pin_length || 4) : null,
    hasBiometric: !!db
      .prepare('SELECT 1 FROM fingerprint_devices WHERE user_id = ? AND revoked_at IS NULL LIMIT 1')
      .get(u.id),
    preferences: preferencesOf(u),
    avatarUrl: u.avatar_path ? privateUploadUrl('avatars', u.avatar_path) : null
  };
}

function userById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

/** A readable name for the device a request comes from, read from its User-Agent. */
function describeDevice(userAgent) {
  const ua = String(userAgent || '');
  let os = 'Unknown device';
  let model = '';
  const android = ua.match(/Android\s([\d.]+)(?:;\s*([^;)]+))?/);
  if (android) {
    os = `Android ${android[1]}`;
    const name = (android[2] || '').replace(/\s*Build\/.*$/, '').trim();
    // Browsers that trim their User-Agent report the phone model as "K".
    if (name && !/^(K|wv|Mobile)$/i.test(name)) model = name;
  } else if (/iPad/.test(ua)) os = 'iPad';
  else if (/iPhone/.test(ua)) os = 'iPhone';
  else if (/Windows/.test(ua)) os = 'Windows PC';
  else if (/Macintosh|Mac OS X/.test(ua)) os = 'Mac';
  else if (/CrOS/.test(ua)) os = 'Chromebook';
  else if (/Linux/.test(ua)) os = 'Linux PC';
  // Android's WebView marks itself "wv": that is the Buyer Connect app, not a browser.
  const client = /;\s*wv\)/.test(ua)
    ? 'KKonnect app'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /OPR\//.test(ua)
        ? 'Opera'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Firefox\//.test(ua)
            ? 'Firefox'
            : /Safari\//.test(ua)
              ? 'Safari'
              : 'Browser';
  return { device: model || os, platform: model ? `${os} · ${client}` : client };
}

/** Records a sign-in from this request's device and returns its token. fingerprintId is the phone's fingerprint sign-in, if on. */
function startSession(req, user, fingerprintId) {
  const id = crypto.randomUUID();
  const { device, platform } = describeDevice(req.headers['user-agent']);
  const ip = String(req.ip || '').replace(/^::ffff:/, '');
  db.prepare('INSERT INTO user_sessions(id,user_id,device,platform,ip,fingerprint_id) VALUES (?,?,?,?,?,?)').run(
    id,
    user.id,
    device,
    platform,
    ip,
    fingerprintId || null
  );
  db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(user.id);
  return signUser(user, id);
}

function hashSecret(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest('hex');
}

/** The fingerprint sign-in of the phone a session runs on, or null. */
function sessionFingerprint(sessionId) {
  if (!sessionId) return null;
  return db.prepare('SELECT fingerprint_id FROM user_sessions WHERE id = ?').get(sessionId)?.fingerprint_id || null;
}

/** Turns off fingerprint sign-in on the user's phones, except keepId (if given). */
function endFingerprints(userId, keepId) {
  db.prepare(
    `UPDATE fingerprint_devices SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL AND id IS NOT ?`
  ).run(userId, keepId || null);
}

/** Turns off one of the user's fingerprint sign-ins; returns whether it was on. */
function endFingerprint(userId, id) {
  return !!db
    .prepare(`UPDATE fingerprint_devices SET revoked_at = datetime('now') WHERE id = ? AND user_id = ? AND revoked_at IS NULL`)
    .run(id, userId).changes;
}

/**
 * Ends the user's other sign-ins that have not expired yet; returns how many. Their phones can no
 * longer sign back in with a fingerprint, including phones whose sign-in had already expired.
 */
function endOtherSessions(userId, keepSessionId) {
  endFingerprints(userId, sessionFingerprint(keepSessionId));
  return Number(
    db
      .prepare(
        `UPDATE user_sessions SET revoked_at = datetime('now')
         WHERE user_id = ? AND revoked_at IS NULL AND id IS NOT ? AND created_at > datetime('now', ?)`
      )
      .run(userId, keepSessionId || null, `-${TOKEN_HOURS} hours`).changes
  );
}

function writeMail(to, subject, text) {
  const file = path.join(__dirname, 'mail-outbox.json');
  let items = [];
  if (fs.existsSync(file)) {
    try {
      items = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      items = [];
    }
  }
  items.unshift({ to, subject, text, at: new Date().toISOString() });
  fs.writeFileSync(file, JSON.stringify(items.slice(0, 100), null, 2));
}

/** An error for the app to show: `code` lets it react (e.g. go to sign-in) without reading the message. */
function httpError(status, message, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.payload = { code };
  return error;
}

function generateOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

/** What is stored for a one-time code. Keyed with the server's secret: a plain hash of 6 digits is quick to reverse. */
function otpHash(email, purpose, code) {
  return crypto
    .createHmac('sha256', serverSecret())
    .update(`${purpose}:${String(email).toLowerCase()}:${code}`)
    .digest('hex');
}

/** The newest code for an email and purpose that has not been used or replaced, or undefined. */
function activeOtp(email, purpose) {
  return db
    .prepare(`SELECT * FROM otps WHERE lower(email) = lower(?) AND purpose = ? AND consumed = 0 ORDER BY id DESC LIMIT 1`)
    .get(String(email || ''), purpose);
}

/** Emails a new one-time code, which replaces any earlier one for the same purpose. */
async function sendOtp(email, purpose, buyerId) {
  const cfg = otpSettings(db);
  if (!mailConfigured() && process.env.NODE_ENV === 'production') {
    throw httpError(503, 'Verification emails are not set up on this server. Please contact support.');
  }
  const last = db
    .prepare(`SELECT * FROM otps WHERE email = ? AND purpose = ? ORDER BY id DESC LIMIT 1`)
    .get(email, purpose);
  if (last) {
    const elapsed = (Date.now() - new Date(last.created_at + 'Z').getTime()) / 1000;
    if (elapsed < cfg.resendCooldown && !last.consumed) {
      const wait = Math.ceil(cfg.resendCooldown - elapsed);
      const err = new Error(`Please wait ${wait}s before resending OTP`);
      err.status = 429;
      err.payload = { retryAfter: wait };
      throw err;
    }
  }
  const sentLastHour = db
    .prepare(`SELECT COUNT(*) AS count FROM otps WHERE lower(email) = lower(?) AND purpose = ? AND created_at >= datetime('now', '-1 hour')`)
    .get(email, purpose).count;
  if (sentLastHour >= cfg.maxPerHour) throw httpError(429, 'Too many codes requested. Please try again in an hour.');

  const code = generateOtp();
  const expires = new Date(Date.now() + cfg.validityMinutes * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
  db.prepare('UPDATE otps SET consumed = 1 WHERE lower(email) = lower(?) AND purpose = ? AND consumed = 0').run(email, purpose);
  const { lastInsertRowid } = db
    .prepare(`INSERT INTO otps(email,code,purpose,buyer_id,expires_at,max_attempts) VALUES (?,?,?,?,?,?)`)
    .run(email, otpHash(email, purpose, code), purpose, buyerId || null, expires, cfg.maxAttempts);
  if (mailConfigured()) {
    try {
      await sendMail(
        email,
        'Your KKonnect verification code',
        `Your KKonnect verification code is ${code}.\n\n` +
          `It expires in ${cfg.validityMinutes} minutes. Never share it with anyone. If you did not ask for it, ignore this email.`
      );
    } catch (error) {
      console.error('Could not send a verification code:', error.message);
      // The code never arrived: drop it, so trying again does not have to wait.
      db.prepare('DELETE FROM otps WHERE id = ?').run(lastInsertRowid);
      throw httpError(502, 'We could not send the verification email. Please try again in a moment.');
    }
  } else {
    // For testing without a mail server. Not written to the mail outbox file: codes are never saved as plain text.
    console.log(`[no SMTP] ${purpose} code for ${email}: ${code}`);
  }
  return { code, expires, cfg };
}

function verifyOtp(email, purpose, code, { consume = true } = {}) {
  const row = activeOtp(email, purpose);
  if (!row) {
    const err = new Error('No active OTP. Please request a new one.');
    err.status = 400;
    throw err;
  }
  const expiresAt = new Date(`${row.expires_at.replace(' ', 'T')}Z`);
  if (expiresAt < new Date()) {
    const err = new Error('This OTP has expired. Please request a new one.');
    err.status = 400;
    throw err;
  }
  if (row.attempts >= row.max_attempts) {
    const err = new Error('Too many incorrect attempts. Request a new OTP.');
    err.status = 429;
    throw err;
  }
  const given = Buffer.from(otpHash(row.email, purpose, String(code ?? '').trim()), 'hex');
  const expected = Buffer.from(row.code, 'hex');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    db.prepare('UPDATE otps SET attempts = attempts + 1 WHERE id = ?').run(row.id);
    const left = row.max_attempts - row.attempts - 1;
    const err = new Error(
      left > 0 ? `Incorrect OTP. ${left} ${left === 1 ? 'attempt' : 'attempts'} remaining.` : 'Too many incorrect attempts. Request a new OTP.'
    );
    err.status = 400;
    throw err;
  }
  if (consume) db.prepare('UPDATE otps SET consumed = 1 WHERE id = ?').run(row.id);
  return row;
}

function saveAttachments(files, ownerType, ownerId) {
  const insert = db.prepare(
    `INSERT INTO attachments(owner_type,owner_id,filename,original_name,mime) VALUES (?,?,?,?,?)`
  );
  for (const f of files || []) {
    insert.run(ownerType, ownerId, f.filename, f.originalname, f.mimetype);
  }
}

function attachmentsOf(ownerType, ownerId) {
  return db
    .prepare('SELECT * FROM attachments WHERE owner_type = ? AND owner_id = ? ORDER BY id DESC')
    .all(ownerType, ownerId)
    .map((a) => ({
      id: a.id,
      name: a.original_name,
      url: privateUploadUrl('attachments', a.filename),
      mime: a.mime
    }));
}

function mapInvoice(row) {
  const pending = Math.max(0, row.total_amount - row.paid_amount);
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    buyerId: row.buyer_id,
    orderId: row.order_id,
    invoiceDate: row.invoice_date,
    dueDate: row.due_date,
    totalAmount: row.total_amount,
    paidAmount: row.paid_amount,
    pendingAmount: pending,
    status: row.status,
    notes: row.notes
  };
}

app.get('/api/health', (_req, res) => {
  const storage = neonStore ? neonStore.status() : { enabled: false, storage: 'local', lastSyncAt: null };
  res.json({
    ok: true,
    name: getSetting(db, 'appName', 'KKonnect'),
    storage: storage.storage,
    lastSyncAt: storage.lastSyncAt || null
  });
});

app.get('/api/settings/public', (_req, res) => {
  res.json({
    appName: getSetting(db, 'appName', 'KKonnect'),
    supportEmail: getSetting(db, 'supportEmail', ''),
    supportPhone: getSetting(db, 'supportPhone', ''),
    supportDepartments: [
      {
        key: 'sales',
        name: 'Sales',
        contactName: getSetting(db, 'supportSalesName', 'Rahul Sharma'),
        email: getSetting(db, 'supportSalesEmail', '') || getSetting(db, 'supportEmail', 'sales@koiindia.com')
      },
      {
        key: 'finance',
        name: 'Finance',
        contactName: getSetting(db, 'supportFinanceName', 'Anil'),
        email: getSetting(db, 'supportFinanceEmail', 'anilaccounts@koiindia.com')
      },
      {
        key: 'shipment',
        name: 'Shipment',
        contactName: getSetting(db, 'supportShipmentName', 'Deepak Deesor'),
        email: getSetting(db, 'supportShipmentEmail', 'deepak.deesor@koiindia.com')
      }
    ].filter((d) => String(d.email || '').trim()),
    escalation: escalationContact(),
    otpValidityMinutes: Number(getSetting(db, 'otpValidityMinutes', '5')),
    otpResendCooldownSeconds: Number(getSetting(db, 'otpResendCooldownSeconds', '60')),
    whatsappOtpEnabled:
      kriscelWaConfigured() ||
      (process.env.NODE_ENV !== 'production' && typeof globalThis.__KKONNECT_WHATSAPP_SENDER__ === 'function'),
    // Where the app's invoices, orders and catalog come from, shown on the profile screen.
    dataSource: getSetting(db, 'dataSource', 'Demo data')
  });
});

app.post('/api/support/buyer-code', (req, res) => {
  const { message, contact } = req.body || {};
  if (!message) return res.status(400).json({ error: 'Please describe how we can help' });
  // Anyone can send this form: at most 5 from one address in 15 minutes.
  const limits = [[`buyer-code-help:${clientIp(req)}`, 5]];
  const wait = wrongTryWait(limits);
  if (wait) return res.status(429).json({ error: `You have sent several requests. Please wait ${wait} minute${wait === 1 ? '' : 's'}, or call us.` });
  countWrongTry(limits);
  db.prepare('INSERT INTO support_requests(type,message,contact) VALUES (?,?,?)').run(
    'buyer_code',
    message,
    contact || null
  );
  res.json({ ok: true, message: 'Support request submitted. Our team will contact you.' });
});

// ---- First-time registration ----
// Buyer Code -> confirm details -> email code -> password. Progress lives in registration_challenges,
// found by a random token the app holds. Every step takes the buyer from that row, never from the request,
// and checks the step before it was done, so a request cannot skip a step or reach another buyer.

/** How long a registration can pause between steps. */
const REGISTRATION_MINUTES = 15;

function registrationExpiry() {
  return new Date(Date.now() + REGISTRATION_MINUTES * 60 * 1000).toISOString();
}

/** Throws unless this buyer may register now. */
function assertCanRegister(buyer) {
  if (!buyer) throw httpError(404, 'Invalid Buyer Code. Please enter a valid code.', 'invalid');
  if (db.prepare('SELECT id FROM users WHERE buyer_id = ?').get(buyer.id)) {
    throw httpError(409, 'This Buyer Code is already registered. Please log in.', 'linked');
  }
  if (buyer.status !== 'active') throw httpError(400, 'This buyer account is inactive', 'inactive');
  if (buyer.code_status === 'expired' || (buyer.code_expires_at && new Date(buyer.code_expires_at) < new Date())) {
    throw httpError(400, 'This Buyer Code has expired', 'expired');
  }
  if (buyer.code_status !== 'active') throw httpError(400, 'This Buyer Code is inactive', 'inactive');
}

/** The registration a request's token belongs to, and its buyer. */
function loadRegistration(req) {
  const challenge = findRegistrationChallenge(req.body?.registrationToken);
  if (!challenge) throw httpError(400, 'Your registration session has expired. Please start again with your Buyer Code.', 'session');
  const buyer = db.prepare('SELECT * FROM buyers WHERE id = ?').get(challenge.buyer_id);
  assertCanRegister(buyer);
  return { challenge, buyer };
}

function registrationStep(challenge) {
  if (!challenge.details_confirmed) return 'details';
  return challenge.contact_verified ? 'password' : 'email';
}

/**
 * What the app shows. Before the buyer confirms their details, the email is sent with half its name hidden;
 * the full email follows only after they confirm. The mobile number is never sent in full.
 */
function registrationState(tokenHash) {
  const challenge = db.prepare('SELECT * FROM registration_challenges WHERE token_hash = ?').get(tokenHash);
  const buyer = db.prepare('SELECT * FROM buyers WHERE id = ?').get(challenge.buyer_id);
  const step = registrationStep(challenge);
  const seconds = (time) => Math.round((new Date(`${String(time).replace(' ', 'T')}Z`).getTime() - Date.now()) / 1000);
  const emailVerified =
    Boolean(challenge.contact_verified) ||
    Boolean(challenge.email_verified_value && String(challenge.email_verified_value).toLowerCase() === String(buyer.email || '').toLowerCase());
  const mobileVerified = Boolean(
    challenge.mobile_verified_value && mobileMatchKey(challenge.mobile_verified_value) === mobileMatchKey(buyer.mobile)
  );
  const state = {
    step,
    buyer: {
      buyerCode: buyer.buyer_code,
      name: buyer.name,
      company: buyer.company,
      maskedEmail: halfMaskEmail(buyer.email),
      maskedMobile: maskPhone(buyer.mobile),
      salesPerson: salesPersonFor(buyer),
      address: buyer.address,
      city: buyer.city,
      state: buyer.state,
      country: buyer.country,
      postalCode: buyer.postal_code
    },
    contactVerified: {
      email: emailVerified,
      mobile: mobileVerified
    },
    delivery: {
      email: mailConfigured() || (process.env.NODE_ENV !== 'production' && typeof globalThis.__KKONNECT_MAIL_SENDER__ === 'function'),
      sms: smsConfigured()
    }
  };
  const cfg = otpSettings(db);
  for (const channel of ['email', 'mobile']) {
    const pending = activeContactChange(tokenHash, channel);
    if (!pending) continue;
    const key = channel === 'email' ? 'emailChange' : 'mobileChange';
    state[key] = {
      maskedTarget: channel === 'email' ? halfMaskEmail(pending.new_value) : maskPhone(pending.new_value),
      expiresIn: Math.max(0, seconds(pending.expires_at)),
      resendIn: Math.max(0, seconds(pending.created_at) + cfg.resendCooldown),
      delivered: channel === 'email' ? state.delivery.email : state.delivery.sms
    };
  }
  if (step === 'details') return state;
  state.email = buyer.email;
  const otp = step === 'email' ? activeOtp(buyer.email, 'registration') : null;
  if (otp) {
    state.otp = {
      expiresIn: Math.max(0, seconds(otp.expires_at)),
      resendIn: Math.max(0, seconds(otp.created_at) + cfg.resendCooldown),
      emailed: mailConfigured()
    };
  }
  return state;
}

function normalizeEmailValue(raw) {
  const email = String(raw || '').trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw httpError(400, 'Enter a valid email address.');
  }
  return email;
}

function normalizeMobileValue(raw) {
  const cleaned = String(raw || '').trim().replace(/[\s\-()]/g, '');
  if (!/^\+?\d{7,15}$/.test(cleaned)) {
    throw httpError(400, 'Enter a valid mobile number (7 to 15 digits).');
  }
  return cleaned;
}

function mobileMatchKey(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function contactChangeOtpHash(channel, tokenHash, newValue, code) {
  return crypto
    .createHmac('sha256', serverSecret())
    .update(`contact-change:${channel}:${tokenHash}:${String(newValue).toLowerCase()}:${code}`)
    .digest('hex');
}

function activeContactChange(tokenHash, channel) {
  return db
    .prepare(
      `SELECT * FROM contact_changes
       WHERE token_hash = ? AND channel = ? AND consumed = 0
       ORDER BY id DESC LIMIT 1`
    )
    .get(tokenHash, channel);
}

function assertEmailAvailable(email, buyerId) {
  const otherBuyer = db.prepare('SELECT id FROM buyers WHERE lower(email) = lower(?) AND id != ?').get(email, buyerId);
  if (otherBuyer) throw httpError(409, 'This email address is already registered with another buyer account.');
  const existingUser = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(email);
  if (existingUser) throw httpError(409, 'This email address already has an active account.');
}

function assertMobileAvailable(mobile, buyerId) {
  const key = mobileMatchKey(mobile);
  if (!key) throw httpError(400, 'Enter a valid mobile number.');
  const others = db.prepare('SELECT id, mobile FROM buyers WHERE id != ?').all(buyerId);
  if (others.some((row) => mobileMatchKey(row.mobile) === key)) {
    throw httpError(409, 'This mobile number is already registered with another buyer account.');
  }
}

async function sendContactChangeOtp({ req, channel }) {
  const { challenge, buyer } = loadRegistration(req);
  if (registrationRateLimited(req, `contact-${channel}`, 15)) {
    throw httpError(429, 'Too many verification requests. Please try again in 15 minutes.');
  }

  const isEmail = channel === 'email';
  const rawValue = isEmail ? req.body?.email : req.body?.mobile;
  const newValue = isEmail ? normalizeEmailValue(rawValue) : normalizeMobileValue(rawValue);

  if (isEmail) {
    if (String(buyer.email || '').trim().toLowerCase() === newValue) {
      throw httpError(400, 'Enter a new email address different from your registered email.');
    }
    assertEmailAvailable(newValue, buyer.id);
    const hasEmailHook = process.env.NODE_ENV !== 'production' && typeof globalThis.__KKONNECT_MAIL_SENDER__ === 'function';
    if (!mailConfigured() && !hasEmailHook) {
      throw httpError(503, 'Email verification is not configured on this server. Please contact support.');
    }
  } else {
    if (mobileMatchKey(buyer.mobile) === mobileMatchKey(newValue)) {
      throw httpError(400, 'Enter a new mobile number different from your registered mobile number.');
    }
    assertMobileAvailable(newValue, buyer.id);
    if (!smsConfigured()) {
      throw httpError(503, 'SMS verification is not configured on this server. Please contact support.');
    }
  }

  const cfg = otpSettings(db);
  const last = db
    .prepare(
      `SELECT * FROM contact_changes
       WHERE token_hash = ? AND channel = ?
       ORDER BY id DESC LIMIT 1`
    )
    .get(challenge.token_hash, channel);
  if (last) {
    const elapsed = (Date.now() - new Date(`${last.created_at.replace(' ', 'T')}Z`).getTime()) / 1000;
    if (elapsed < cfg.resendCooldown && !last.consumed) {
      const wait = Math.ceil(cfg.resendCooldown - elapsed);
      const err = new Error(`Please wait ${wait}s before resending OTP`);
      err.status = 429;
      err.payload = { retryAfter: wait };
      throw err;
    }
  }

  const sentLastHour = db
    .prepare(
      `SELECT COUNT(*) AS count FROM contact_changes
       WHERE buyer_id = ? AND channel = ? AND created_at >= datetime('now', '-1 hour')`
    )
    .get(buyer.id, channel).count;
  if (sentLastHour >= cfg.maxPerHour) {
    throw httpError(429, 'Too many codes requested. Please try again in an hour.');
  }

  const code = generateOtp();
  const expires = new Date(Date.now() + cfg.validityMinutes * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');

  db.prepare('UPDATE contact_changes SET consumed = 1 WHERE token_hash = ? AND channel = ? AND consumed = 0').run(
    challenge.token_hash,
    channel
  );
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO contact_changes(token_hash, buyer_id, channel, new_value, otp_hash, expires_at, max_attempts)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      challenge.token_hash,
      buyer.id,
      channel,
      newValue,
      contactChangeOtpHash(channel, challenge.token_hash, newValue, code),
      expires,
      cfg.maxAttempts
    );

  const message =
    `Your KKonnect ${isEmail ? 'email change' : 'mobile number change'} verification code is ${code}. ` +
    `It expires in ${cfg.validityMinutes} minutes. Never share it with anyone.`;

  try {
    if (isEmail) {
      if (mailConfigured()) {
        await sendMail(newValue, 'Verify your new KKonnect email address', message);
      } else {
        await globalThis.__KKONNECT_MAIL_SENDER__(newValue, 'Verify your new KKonnect email address', message, { otp: code });
      }
    } else {
      await sendSms(newValue, message, { otp: code });
    }
  } catch (error) {
    console.error(`Could not send ${channel} change verification code:`, error.message);
    db.prepare('DELETE FROM contact_changes WHERE id = ?').run(lastInsertRowid);
    throw httpError(
      502,
      isEmail
        ? 'We could not send the verification email. Please try again in a moment.'
        : 'We could not send the verification SMS. Please try again in a moment.'
    );
  }

  db.prepare('UPDATE registration_challenges SET expires_at = ? WHERE token_hash = ?').run(
    registrationExpiry(),
    challenge.token_hash
  );
  return registrationState(challenge.token_hash);
}

function verifyContactChangeOtp({ req, channel }) {
  const isEmail = channel === 'email';
  const code = String(req.body?.code ?? '').trim();
  if (!/^\d{6}$/.test(code)) throw httpError(400, 'Enter the 6-digit verification code.');

  const { challenge, buyer } = loadRegistration(req);
  const row = activeContactChange(challenge.token_hash, channel);
  if (!row) throw httpError(400, 'No active verification code. Please request a new OTP.');

  const expiresAt = new Date(`${row.expires_at.replace(' ', 'T')}Z`);
  if (expiresAt < new Date()) {
    db.prepare('UPDATE contact_changes SET consumed = 1 WHERE id = ?').run(row.id);
    throw httpError(400, 'This OTP has expired. Please request a new one.');
  }
  if (row.attempts >= row.max_attempts) {
    throw httpError(429, 'Too many incorrect attempts. Please request a new OTP.');
  }

  const given = Buffer.from(contactChangeOtpHash(channel, challenge.token_hash, row.new_value, code), 'hex');
  const expected = Buffer.from(row.otp_hash, 'hex');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    db.prepare('UPDATE contact_changes SET attempts = attempts + 1 WHERE id = ?').run(row.id);
    const left = row.max_attempts - row.attempts - 1;
    throw httpError(
      400,
      left > 0
        ? `Incorrect OTP. ${left} ${left === 1 ? 'attempt' : 'attempts'} remaining.`
        : 'Too many incorrect attempts. Please request a new OTP.'
    );
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    if (isEmail) {
      assertEmailAvailable(row.new_value, buyer.id);
      const oldEmail = buyer.email;
      db.prepare('UPDATE buyers SET email = ? WHERE id = ?').run(row.new_value, buyer.id);
      db.prepare(`UPDATE otps SET consumed = 1 WHERE lower(email) = lower(?) AND purpose = 'registration' AND consumed = 0`).run(
        oldEmail
      );
      db.prepare(
        `UPDATE registration_challenges
         SET email_verified_value = ?, contact_verified = CASE WHEN details_confirmed = 1 THEN 1 ELSE contact_verified END, expires_at = ?
         WHERE token_hash = ?`
      ).run(row.new_value, registrationExpiry(), challenge.token_hash);
    } else {
      assertMobileAvailable(row.new_value, buyer.id);
      db.prepare('UPDATE buyers SET mobile = ? WHERE id = ?').run(row.new_value, buyer.id);
      db.prepare(
        `UPDATE registration_challenges
         SET mobile_verified_value = ?, expires_at = ?
         WHERE token_hash = ?`
      ).run(row.new_value, registrationExpiry(), challenge.token_hash);
    }
    db.prepare(
      `UPDATE contact_changes SET consumed = 1, verified = 1, verified_at = datetime('now') WHERE id = ?`
    ).run(row.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  logActivity(
    buyer.buyer_code,
    isEmail ? 'email_change' : 'mobile_change',
    isEmail ? `Updated registered email to ${halfMaskEmail(row.new_value)}` : `Updated registered mobile to ${maskPhone(row.new_value)}`
  );
  return registrationState(challenge.token_hash);
}

function sendError(res, error) {
  if (!error.status) console.error(error);
  res
    .status(error.status || 500)
    .json({ error: error.status ? error.message : 'Something went wrong. Please try again.', ...(error.payload || {}) });
}

// Step 1. Sending the token of a registration in progress for the same code continues it.
app.post('/api/auth/buyer-code/validate', (req, res) => {
  try {
    const code = String(req.body?.buyerCode || '').trim().toUpperCase();
    if (!code) throw httpError(400, 'Enter your Buyer Code');
    if (registrationRateLimited(req, 'buyer-code', 20)) {
      throw httpError(429, 'Too many verification requests. Try again in 15 minutes.');
    }
    const buyer = db.prepare('SELECT * FROM buyers WHERE buyer_code = ?').get(code);
    assertCanRegister(buyer);

    const current = findRegistrationChallenge(req.body?.registrationToken);
    if (current?.buyer_id === buyer.id) {
      return res.json({ ok: true, registrationToken: req.body.registrationToken, ...registrationState(current.token_hash) });
    }
    const registrationToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = registrationTokenHash(registrationToken);
    db.prepare('DELETE FROM registration_challenges WHERE expires_at <= ? OR consumed = 1').run(new Date().toISOString());
    db.prepare('INSERT INTO registration_challenges(token_hash,buyer_id,expires_at) VALUES (?,?,?)').run(
      tokenHash,
      buyer.id,
      registrationExpiry()
    );
    res.json({ ok: true, registrationToken, ...registrationState(tokenHash) });
  } catch (e) {
    sendError(res, e);
  }
});

// Where a registration has got to, e.g. after the app reloads.
app.post('/api/auth/registration/state', (req, res) => {
  try {
    const { challenge } = loadRegistration(req);
    res.json(registrationState(challenge.token_hash));
  } catch (e) {
    sendError(res, e);
  }
});

// Step 2: the buyer confirmed the details are theirs.
app.post('/api/auth/registration/confirm', (req, res) => {
  try {
    const { challenge, buyer } = loadRegistration(req);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(buyer.email || ''))) {
      throw httpError(400, 'No valid email address is registered for this Buyer Code. Please contact support.', 'email');
    }
    if (db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(buyer.email)) {
      throw httpError(409, 'The email address registered for this Buyer Code already has an account. Please contact support.', 'email');
    }
    if (!challenge.details_confirmed) {
      const emailAlreadyVerified =
        challenge.email_verified_value &&
        String(challenge.email_verified_value).toLowerCase() === String(buyer.email || '').toLowerCase();
      db.prepare(
        'UPDATE registration_challenges SET details_confirmed = 1, contact_verified = CASE WHEN ? = 1 THEN 1 ELSE contact_verified END, expires_at = ? WHERE token_hash = ?'
      ).run(emailAlreadyVerified ? 1 : 0, registrationExpiry(), challenge.token_hash);
    }
    res.json(registrationState(challenge.token_hash));
  } catch (e) {
    sendError(res, e);
  }
});

// Change Email Address & Mobile Number during Buyer ID verification (OTP-verified before updating DB).
app.post('/api/auth/registration/email/otp/send', async (req, res) => {
  try {
    res.json(await sendContactChangeOtp({ req, channel: 'email' }));
  } catch (e) {
    sendError(res, e);
  }
});

app.post('/api/auth/registration/email/otp/verify', (req, res) => {
  try {
    res.json(verifyContactChangeOtp({ req, channel: 'email' }));
  } catch (e) {
    sendError(res, e);
  }
});

app.post('/api/auth/registration/mobile/otp/send', async (req, res) => {
  try {
    res.json(await sendContactChangeOtp({ req, channel: 'mobile' }));
  } catch (e) {
    sendError(res, e);
  }
});

app.post('/api/auth/registration/mobile/otp/verify', (req, res) => {
  try {
    res.json(verifyContactChangeOtp({ req, channel: 'mobile' }));
  } catch (e) {
    sendError(res, e);
  }
});

app.post('/api/auth/registration/contact-change/cancel', (req, res) => {
  try {
    const { challenge } = loadRegistration(req);
    const channel = String(req.body?.channel || '').trim();
    if (!['email', 'mobile'].includes(channel)) throw httpError(400, 'Invalid contact field.');
    db.prepare('UPDATE contact_changes SET consumed = 1 WHERE token_hash = ? AND channel = ? AND consumed = 0').run(
      challenge.token_hash,
      channel
    );
    res.json(registrationState(challenge.token_hash));
  } catch (e) {
    sendError(res, e);
  }
});

// Step 3: a code to the registered email, then the code back. A new code replaces the last one.
app.post('/api/auth/registration/otp/send', async (req, res) => {
  try {
    const { challenge, buyer } = loadRegistration(req);
    const step = registrationStep(challenge);
    if (step === 'details') throw httpError(403, 'Confirm your details first', 'step');
    if (step === 'password') return res.json(registrationState(challenge.token_hash));
    const { code, cfg } = await sendOtp(buyer.email, 'registration', buyer.id);
    db.prepare('UPDATE registration_challenges SET expires_at = ? WHERE token_hash = ?').run(registrationExpiry(), challenge.token_hash);
    res.json({ ...registrationState(challenge.token_hash), ...(cfg.echo ? { devOtp: code } : {}) });
  } catch (e) {
    sendError(res, e);
  }
});

app.post('/api/auth/registration/otp/verify', (req, res) => {
  try {
    const { challenge, buyer } = loadRegistration(req);
    const step = registrationStep(challenge);
    if (step === 'details') throw httpError(403, 'Confirm your details first', 'step');
    if (step === 'email') {
      const code = String(req.body?.code ?? '').trim();
      if (!/^\d{6}$/.test(code)) throw httpError(400, 'Enter the 6-digit code from the email');
      verifyOtp(buyer.email, 'registration', code);
      db.prepare('UPDATE registration_challenges SET contact_verified = 1, expires_at = ? WHERE token_hash = ?').run(
        registrationExpiry(),
        challenge.token_hash
      );
    }
    res.json(registrationState(challenge.token_hash));
  } catch (e) {
    sendError(res, e);
  }
});

// Older unauthenticated way to verify a contact — needed no code, so it must stay disabled.
app.post('/api/auth/registration/contact', (_req, res) => {
  res.status(410).json({ error: 'This endpoint is no longer available. Please update the app.' });
});

// Step 4a: prepares a device-bound biometric credential during registration.
// The server stores ONLY a SHA-256 hash of the random secret (and optional public key) —
// never biometric data or templates. The credential cannot log in until /api/auth/register commits.
app.post('/api/auth/register/biometric/prepare', (req, res) => {
  try {
    const { challenge, buyer } = loadRegistration(req);
    if (registrationStep(challenge) !== 'password') {
      throw httpError(403, 'Verify your registered email before setting up login methods', 'step');
    }
    const id = crypto.randomUUID();
    const secret = crypto.randomBytes(32).toString('hex');
    const publicKey = req.body?.publicKey ? String(req.body.publicKey).slice(0, 4096) : null;
    const { device, platform } = describeDevice(req.headers['user-agent']);
    db.prepare('DELETE FROM pending_biometrics WHERE token_hash = ? AND consumed = 0').run(challenge.token_hash);
    db.prepare(
      'INSERT INTO pending_biometrics(id, token_hash, buyer_id, secret_hash, public_key, device, platform) VALUES (?,?,?,?,?,?,?)'
    ).run(id, challenge.token_hash, buyer.id, hashSecret(secret), publicKey, device, platform);
    res.json({ id, secret, device, platform });
  } catch (e) {
    sendError(res, e);
  }
});

app.delete('/api/auth/register/biometric', (req, res) => {
  try {
    const challenge = findRegistrationChallenge(req.body?.registrationToken || req.query?.registrationToken);
    if (challenge) {
      db.prepare('DELETE FROM pending_biometrics WHERE token_hash = ? AND consumed = 0').run(challenge.token_hash);
    }
    res.json({ ok: true });
  } catch (e) {
    sendError(res, e);
  }
});

// Step 4: creates the app account for the verified buyer using ANY 1, 2, or all 3 methods:
// Password, 4/6-digit PIN, and/or device-bound Biometric login. At least ONE is required.
app.post('/api/auth/register', (req, res) => {
  try {
    const body = req.body || {};
    const password = body.password != null ? String(body.password) : '';
    const pin = body.pin != null ? String(body.pin).trim() : '';
    const biometricId = body.biometricId ? String(body.biometricId).trim() : '';
    const biometricSecret = body.biometricSecret ? String(body.biometricSecret).trim() : '';

    const wantsPassword = password.length > 0;
    const wantsPin = pin.length > 0;
    const wantsBiometric = Boolean(biometricId && biometricSecret);

    if (!wantsPassword && !wantsPin && !wantsBiometric) {
      throw httpError(
        400,
        'Choose at least one login method to secure your account: Password, PIN, or Fingerprint/Face ID.'
      );
    }

    let buyer;
    let appUserId;
    let newUserId;
    db.exec('BEGIN IMMEDIATE');
    try {
      const registration = loadRegistration(req);
      buyer = registration.buyer;
      const challenge = registration.challenge;
      if (registrationStep(challenge) !== 'password') {
        throw httpError(403, 'Verify your registered email before creating your login credentials', 'step');
      }
      if (wantsPassword) {
        const passwordError = registrationPasswordError(password);
        if (passwordError) throw httpError(400, passwordError);
      }
      if (wantsPin) {
        const pinError = pinProblem(pin);
        if (pinError) throw httpError(400, pinError);
      }
      let pendingBio = null;
      if (wantsBiometric) {
        pendingBio = db
          .prepare('SELECT * FROM pending_biometrics WHERE id = ? AND token_hash = ? AND consumed = 0')
          .get(biometricId, challenge.token_hash);
        const givenHash = Buffer.from(hashSecret(biometricSecret), 'hex');
        const expectedHash = pendingBio ? Buffer.from(pendingBio.secret_hash, 'hex') : null;
        if (!pendingBio || !expectedHash || givenHash.length !== expectedHash.length || !crypto.timingSafeEqual(givenHash, expectedHash)) {
          throw httpError(400, 'Biometric setup could not be verified. Please enable it again or skip it.');
        }
      }
      if (db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(buyer.email)) {
        throw httpError(409, 'The email address registered for this Buyer Code already has an account. Please contact support.', 'email');
      }

      appUserId = nextSeq(db, 'APP', 'users', 'app_user_id');
      const insertResult = db
        .prepare(
          `INSERT INTO users(app_user_id, email, password_hash, pin_hash, pin_length, role, buyer_id, status)
           VALUES (?, ?, ?, ?, ?, 'buyer', ?, 'active')`
        )
        .run(
          appUserId,
          buyer.email,
          wantsPassword ? bcrypt.hashSync(password, 10) : '',
          wantsPin ? bcrypt.hashSync(pin, 10) : null,
          wantsPin ? pin.length : null,
          buyer.id
        );
      newUserId = Number(insertResult.lastInsertRowid);

      if (pendingBio) {
        db.prepare(
          `INSERT INTO fingerprint_devices(id, user_id, secret_hash, public_key, device, platform)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          pendingBio.id,
          newUserId,
          pendingBio.secret_hash,
          pendingBio.public_key || null,
          pendingBio.device || 'Mobile device',
          pendingBio.platform || 'unknown'
        );
        db.prepare('UPDATE pending_biometrics SET consumed = 1 WHERE token_hash = ?').run(challenge.token_hash);
      }

      db.prepare(`UPDATE buyers SET registration_status = 'completed' WHERE id = ?`).run(buyer.id);
      // Ends any other registration started for the same buyer too.
      db.prepare('UPDATE registration_challenges SET consumed = 1 WHERE buyer_id = ?').run(buyer.id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    const enabled = [
      wantsPassword && 'password',
      wantsPin && `${pin.length}-digit PIN`,
      wantsBiometric && 'biometric'
    ]
      .filter(Boolean)
      .join(', ');
    logActivity(buyer.email, 'register', `Linked ${buyer.buyer_code} to ${appUserId} (${enabled})`);
    notify({
      buyerId: buyer.id,
      userId: newUserId,
      title: 'Welcome to KKonnect',
      body: 'Your account is active. Explore invoices, orders, and exclusive offers.',
      type: 'system'
    });
    res.json({
      ok: true,
      userId: newUserId,
      email: buyer.email,
      methods: { password: wantsPassword, pin: wantsPin, pinLength: wantsPin ? pin.length : null, biometric: wantsBiometric },
      message: 'Your account has been created successfully. You can now log in.'
    });
  } catch (e) {
    sendError(res, e);
  }
});

// Finds the account for a sign-in name: an email, a Buyer ID / Buyer Code (e.g. BC-1001) or an app User ID (e.g. APP-00001).
// Codes are compared without case, spaces or dashes, so "bc1001" matches "BC-1001".
function findUserForLogin(identifier) {
  if (identifier.includes('@')) {
    return db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(identifier);
  }
  const code = identifier.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) return null;
  return db
    .prepare(
      `SELECT u.* FROM users u
       LEFT JOIN buyers b ON b.id = u.buyer_id
       WHERE replace(upper(u.app_user_id), '-', '') = ?
          OR (u.role = 'buyer' AND replace(replace(upper(b.buyer_code), '-', ''), ' ', '') = ?)
       LIMIT 1`
    )
    .get(code, code);
}

const PIN_MAX_ATTEMPTS = 5;

// Signs in with a password, or with the account's 4-digit Security PIN when `pin` is sent instead.
app.post('/api/auth/login', (req, res) => {
  const body = req.body || {};
  const identifier = String(body.identifier ?? body.email ?? '').trim();
  const password = body.password != null ? String(body.password) : '';
  const pin = body.pin != null ? String(body.pin) : '';
  if (!identifier || (!password && !pin)) {
    return res.status(400).json({ error: pin === '' && body.pin != null ? 'Enter your PIN' : 'Buyer ID or email, and password, are required' });
  }
  const user = findUserForLogin(identifier);
  const limits = signInLimits(req, user, identifier);
  const wait = wrongTryWait(limits);
  if (wait) return tooManyTries(res, wait);
  if (pin) {
    if (!user) {
      countWrongTry(limits);
      return res.status(401).json({ error: 'Invalid Buyer ID or PIN' });
    }
    if (!user.pin_hash) return res.status(400).json({ error: 'PIN sign-in is not set up for this account. Log in with another method or recover your account.' });
    if (user.status !== 'active') return res.status(403).json({ error: 'Account is deactivated' });
    if (user.pin_failed_attempts >= PIN_MAX_ATTEMPTS) {
      return res.status(423).json({
        error: user.password_hash
          ? 'PIN sign-in is locked after too many wrong tries. Sign in with your password to unlock it.'
          : 'PIN sign-in is locked after too many wrong tries. Use Forgot password / Account Recovery to regain access.'
      });
    }
    if (!bcrypt.compareSync(pin, user.pin_hash)) {
      countWrongTry(limits);
      const attempts = user.pin_failed_attempts + 1;
      db.prepare('UPDATE users SET pin_failed_attempts = ? WHERE id = ?').run(attempts, user.id);
      const left = PIN_MAX_ATTEMPTS - attempts;
      return res.status(401).json({
        error: left > 0
          ? `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`
          : user.password_hash
            ? 'Wrong PIN. PIN sign-in is now locked: sign in with your password to unlock it.'
            : 'Wrong PIN. PIN sign-in is now locked: use Forgot password / Account Recovery to regain access.'
      });
    }
  } else {
    if (user && !user.password_hash) {
      return res.status(400).json({
        error: 'This account does not have a password configured. Log in with your PIN, Fingerprint/Face ID, or use Forgot password to recover your account.'
      });
    }
    if (!passwordMatches(user, password)) {
      countWrongTry(limits);
      return res.status(401).json({ error: 'Invalid Buyer ID, email or password' });
    }
    if (user.status !== 'active') return res.status(403).json({ error: 'Account is deactivated' });
  }
  // A successful sign-in (with the password too) clears wrong PIN tries, and this device's wrong tries for the account.
  wrongTries.delete(limits[0][0]);
  db.prepare('UPDATE users SET pin_failed_attempts = 0 WHERE id = ?').run(user.id);
  // The phone names its fingerprint sign-in (if on), so this session is tied to it. fingerprintLinked
  // tells the phone whether that is still on: it may have been turned off from another device.
  const fingerprint = body.fingerprintId
    ? db
        .prepare('SELECT id FROM fingerprint_devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL')
        .get(String(body.fingerprintId), user.id)
    : null;
  const token = startSession(req, user, fingerprint?.id);
  res.json({ token, user: publicUser(userById(user.id)), fingerprintLinked: !!fingerprint });
});

// Signs in with the secret a phone unlocked with its fingerprint sensor (see POST /api/auth/fingerprint).
app.post('/api/auth/login/fingerprint', (req, res) => {
  const id = String(req.body?.id || '');
  const hash = hashSecret(req.body?.secret || '');
  const fingerprint = db.prepare('SELECT * FROM fingerprint_devices WHERE id = ? AND revoked_at IS NULL').get(id);
  if (!fingerprint || !crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(fingerprint.secret_hash, 'hex'))) {
    return res.status(401).json({
      error: 'Fingerprint sign-in was turned off for this phone. Sign in with your password, then turn it on again in Profile.'
    });
  }
  const user = userById(fingerprint.user_id);
  if (user?.status !== 'active') return res.status(403).json({ error: 'Account is deactivated' });
  db.prepare(`UPDATE fingerprint_devices SET last_used_at = datetime('now') WHERE id = ?`).run(fingerprint.id);
  const token = startSession(req, user, fingerprint.id);
  res.json({ token, user: publicUser(userById(user.id)) });
});

function findBuyerUserByPhone(e164Phone) {
  const targetKey = mobileMatchKey(e164Phone);
  if (!targetKey) return null;
  const rows = db
    .prepare(
      `SELECT u.*, b.mobile AS buyer_mobile
       FROM users u
       JOIN buyers b ON b.id = u.buyer_id
       WHERE u.role = 'buyer' AND b.mobile IS NOT NULL AND b.mobile != ''`
    )
    .all();
  return rows.find((row) => mobileMatchKey(row.buyer_mobile) === targetKey) || null;
}

// WhatsApp OTP login (send-only via Kriscel WA API; verified server-side with HMAC-SHA256 + timingSafeEqual).
app.post('/api/auth/otp/send', async (req, res) => {
  try {
    const body = req.body || {};
    const phone = normalizePhoneE164(body.phone, body.countryCode || '+91');
    const user = findBuyerUserByPhone(phone);
    if (!user) {
      throw httpError(404, 'No buyer account found for this mobile number. Please register with your Buyer Code first.');
    }
    if (user.status !== 'active') {
      throw httpError(403, 'Account is deactivated');
    }
    const result = await whatsappOtp.requestOtp({
      rawPhone: phone,
      defaultCountryCode: body.countryCode || '+91',
      ip: req.ip || req.socket?.remoteAddress || ''
    });
    res.json(result);
  } catch (e) {
    sendError(res, e);
  }
});

app.post('/api/auth/otp/verify', (req, res) => {
  try {
    const body = req.body || {};
    const verified = whatsappOtp.verifyOtp({
      rawPhone: body.phone,
      defaultCountryCode: body.countryCode || '+91',
      otp: body.otp ?? body.code
    });
    const user = findBuyerUserByPhone(verified.phone);
    if (!user) {
      throw httpError(404, 'No buyer account found for this mobile number.');
    }
    if (user.status !== 'active') {
      throw httpError(403, 'Account is deactivated');
    }
    db.prepare('UPDATE users SET pin_failed_attempts = 0 WHERE id = ?').run(user.id);
    const fingerprint = body.fingerprintId
      ? db
          .prepare('SELECT id FROM fingerprint_devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL')
          .get(String(body.fingerprintId), user.id)
      : null;
    const token = startSession(req, user, fingerprint?.id);
    res.json({ token, user: publicUser(userById(user.id)), fingerprintLinked: !!fingerprint });
  } catch (e) {
    sendError(res, e);
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    // Each request may email a code: at most 10 from one address in 15 minutes (each email has its own hourly limit too).
    const limits = [[`forgot-password:${clientIp(req)}`, 10]];
    const wait = wrongTryWait(limits);
    if (wait) return res.status(429).json({ error: `Too many requests. Please wait ${wait} minute${wait === 1 ? '' : 's'} and try again.` });
    countWrongTry(limits);
    const email = String(req.body?.email || '').trim();
    const user = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email);
    if (!user) return res.json({ ok: true, message: 'If the email exists, an OTP was sent.' });
    const result = await sendOtp(user.email, 'reset', user.buyer_id);
    res.json({
      ok: true,
      maskedEmail: maskEmail(user.email),
      ...(result.cfg.echo ? { devOtp: result.code } : {})
    });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message, ...(e.payload || {}) });
  }
});

app.post('/api/auth/reset-password', (req, res) => {
  try {
    const { email, code, password } = req.body || {};
    if (!password || String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    verifyOtp(email, 'reset', code);
    db.prepare(
      `UPDATE users SET password_hash = ?, password_changed_at = datetime('now'), pin_failed_attempts = 0 WHERE lower(email) = lower(?)`
    ).run(bcrypt.hashSync(password, 10), email);
    // A reset password signs the account out everywhere, and turns off fingerprint sign-in on every phone.
    db.prepare(
      `UPDATE fingerprint_devices SET revoked_at = datetime('now')
       WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE lower(email) = lower(?))`
    ).run(email);
    db.prepare(
      `UPDATE user_sessions SET revoked_at = datetime('now')
       WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE lower(email) = lower(?))`
    ).run(email);
    res.json({ ok: true });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.get('/api/auth/me', authRequired(db), (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/logout', authRequired(db), (req, res) => {
  if (req.user.sessionId) {
    db.prepare(`UPDATE user_sessions SET revoked_at = datetime('now') WHERE id = ? AND revoked_at IS NULL`).run(req.user.sessionId);
  }
  res.json({ ok: true });
});

// Devices signed in to this account whose sign-in has not expired; this device first.
app.get('/api/auth/sessions', authRequired(db), (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, device, platform, ip, created_at, last_seen_at FROM user_sessions
       WHERE user_id = ? AND revoked_at IS NULL AND created_at > datetime('now', ?)
       ORDER BY (id = ?) DESC, last_seen_at DESC`
    )
    .all(req.user.id, `-${TOKEN_HOURS} hours`, req.user.sessionId || '');
  res.json({
    items: rows.map((row) => ({
      id: row.id,
      device: row.device,
      platform: row.platform,
      ip: row.ip,
      signedInAt: row.created_at,
      lastActiveAt: row.last_seen_at,
      current: row.id === req.user.sessionId
    }))
  });
});

app.delete('/api/auth/sessions/:id', authRequired(db), (req, res) => {
  const info = db
    .prepare(`UPDATE user_sessions SET revoked_at = datetime('now') WHERE id = ? AND user_id = ? AND revoked_at IS NULL`)
    .run(req.params.id, req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'That device is already signed out' });
  // That phone must not get back in with a fingerprint. An older sign-in on this same phone leaves it on.
  const fingerprintId = sessionFingerprint(req.params.id);
  if (fingerprintId && fingerprintId !== sessionFingerprint(req.user.sessionId)) endFingerprint(req.user.id, fingerprintId);
  res.json({ ok: true });
});

app.post('/api/auth/sessions/end-others', authRequired(db), (req, res) => {
  res.json({ ok: true, ended: endOtherSessions(req.user.id, req.user.sessionId) });
});

// Sets or changes the Security PIN (4 or 6 digits). Requires the password when the account has one.
app.put('/api/auth/pin', authRequired(db), (req, res) => {
  const password = String(req.body?.password || '');
  const pin = String(req.body?.pin || '').trim();
  const user = userById(req.user.id);
  if (user.password_hash && !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(400).json({ error: 'Password is incorrect' });
  }
  const pinError = pinProblem(pin);
  if (pinError) return res.status(400).json({ error: pinError });
  db.prepare('UPDATE users SET pin_hash = ?, pin_length = ?, pin_failed_attempts = 0 WHERE id = ?').run(
    bcrypt.hashSync(pin, 10),
    pin.length,
    user.id
  );
  logActivity(user.email, 'pin_set', `${pin.length}-digit Security PIN set`);
  res.json({ ok: true, user: publicUser(userById(user.id)) });
});

app.delete('/api/auth/pin', authRequired(db), (req, res) => {
  const user = userById(req.user.id);
  const hasBio = !!db.prepare('SELECT 1 FROM fingerprint_devices WHERE user_id = ? AND revoked_at IS NULL LIMIT 1').get(user.id);
  if (!user.password_hash && !hasBio) {
    return res.status(400).json({ error: 'Set a password or enable biometric login before removing your PIN.' });
  }
  db.prepare('UPDATE users SET pin_hash = NULL, pin_length = NULL, pin_failed_attempts = 0 WHERE id = ?').run(req.user.id);
  logActivity(req.user.email, 'pin_removed', 'Security PIN turned off');
  res.json({ ok: true, user: publicUser(userById(req.user.id)) });
});

// Turns on fingerprint sign-in for the phone making the request. Requires the account password when the account has one.
app.post('/api/auth/fingerprint', authRequired(db), (req, res) => {
  const user = userById(req.user.id);
  if (user.password_hash && !bcrypt.compareSync(String(req.body?.password || ''), user.password_hash)) {
    return res.status(400).json({ error: 'Password is incorrect' });
  }
  const id = crypto.randomUUID();
  const secret = crypto.randomBytes(32).toString('hex');
  const { device, platform } = describeDevice(req.headers['user-agent']);
  db.prepare('INSERT INTO fingerprint_devices(id,user_id,secret_hash,device,platform) VALUES (?,?,?,?,?)').run(
    id,
    user.id,
    hashSecret(secret),
    device,
    platform
  );
  const replaced = sessionFingerprint(req.user.sessionId);
  if (replaced) endFingerprint(user.id, replaced);
  if (req.user.sessionId) db.prepare('UPDATE user_sessions SET fingerprint_id = ? WHERE id = ?').run(id, req.user.sessionId);
  logActivity(user.email, 'fingerprint_on', `Fingerprint sign-in turned on: ${device}`);
  res.json({ id, secret });
});

app.delete('/api/auth/fingerprint/:id', authRequired(db), (req, res) => {
  if (endFingerprint(req.user.id, req.params.id)) logActivity(req.user.email, 'fingerprint_off', 'Fingerprint sign-in turned off');
  res.json({ ok: true });
});

app.patch('/api/profile/preferences', authRequired(db), (req, res) => {
  const user = userById(req.user.id);
  const current = preferencesOf(user);
  const body = req.body || {};
  if (body.dateFormat != null && !DATE_FORMATS.includes(body.dateFormat)) return res.status(400).json({ error: 'Unknown date format' });
  if (body.timeFormat != null && !['12h', '24h'].includes(body.timeFormat)) return res.status(400).json({ error: 'Unknown time format' });
  const notifications = { ...current.notifications };
  for (const [topic, on] of Object.entries(body.notifications || {})) {
    if (topic in notifications && typeof on === 'boolean') notifications[topic] = on;
  }
  const next = {
    dateFormat: body.dateFormat ?? current.dateFormat,
    timeFormat: body.timeFormat ?? current.timeFormat,
    notifications
  };
  db.prepare('UPDATE users SET preferences = ? WHERE id = ?').run(JSON.stringify(next), user.id);
  res.json({ ok: true, user: publicUser(userById(user.id)) });
});

app.post('/api/auth/change-password', authRequired(db), (req, res) => {
  const { currentPassword, newPassword, otp } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(currentPassword || '', user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  if (!newPassword || newPassword.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  try {
    verifyOtp(user.email, 'sensitive', otp);
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message || 'Additional verification required' });
  }
  db.prepare(`UPDATE users SET password_hash = ?, password_changed_at = datetime('now') WHERE id = ?`).run(
    bcrypt.hashSync(newPassword, 10),
    user.id
  );
  // A new password signs out every other device; this one stays signed in.
  const signedOutDevices = endOtherSessions(user.id, req.user.sessionId);
  logActivity(user.email, 'password_changed', `Signed out ${signedOutDevices} other device(s)`);
  res.json({ ok: true, signedOutDevices, user: publicUser(userById(user.id)) });
});

app.post('/api/auth/sensitive-otp', authRequired(db), async (req, res) => {
  try {
    const result = await sendOtp(req.user.email, 'sensitive', req.user.buyerId);
    res.json({ ok: true, maskedEmail: maskEmail(req.user.email), ...(result.cfg.echo ? { devOtp: result.code } : {}) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message, ...(e.payload || {}) });
  }
});

app.patch('/api/profile', authRequired(db), (req, res) => {
  if (req.user.role !== 'buyer') return res.status(400).json({ error: 'Only buyers can edit this profile' });
  const allowed = ['mobile', 'address'];
  const buyer = db.prepare('SELECT * FROM buyers WHERE id = ?').get(req.user.buyerId);
  const rawMobile = req.body.mobile != null ? String(req.body.mobile).trim().replace(/[\s\-()]/g, '') : buyer.mobile;
  const address = req.body.address != null ? req.body.address : buyer.address;
  if (!/^\+?\d{7,15}$/.test(String(rawMobile))) return res.status(400).json({ error: 'Enter a valid mobile number (7 to 15 digits)' });
  db.prepare('UPDATE buyers SET mobile = ?, address = ? WHERE id = ?').run(rawMobile, address, buyer.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: publicUser(user), permittedFields: allowed });
});

// Sets the signed-in user's profile photo (form field "photo": a JPEG, PNG or WebP of at most 5 MB).
app.post('/api/profile/avatar', authRequired(db), (req, res) => {
  avatarUpload.single('photo')(req, res, (err) => {
    if (err) {
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      return res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'The photo must be 5 MB or smaller' : 'Could not read the photo' });
    }
    if (!req.file) return res.status(400).json({ error: 'Choose a photo' });
    const kind = imageKind(req.file.buffer);
    if (!kind) return res.status(400).json({ error: 'The photo must be a JPEG, PNG or WebP image' });
    // A new name each time, so the app and any cache show the new photo at once.
    const name = `u${req.user.id}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${kind}`;
    fs.writeFileSync(path.join(AVATAR_DIR, name), req.file.buffer);
    const previous = db.prepare('SELECT avatar_path FROM users WHERE id = ?').get(req.user.id)?.avatar_path;
    db.prepare('UPDATE users SET avatar_path = ? WHERE id = ?').run(name, req.user.id);
    removeAvatarFile(previous);
    logActivity(req.user.email, 'avatar_changed', 'Profile photo updated');
    res.json({ ok: true, user: publicUser(userById(req.user.id)) });
  });
});

// Removes the profile photo; the app shows initials again.
app.delete('/api/profile/avatar', authRequired(db), (req, res) => {
  const previous = db.prepare('SELECT avatar_path FROM users WHERE id = ?').get(req.user.id)?.avatar_path;
  db.prepare('UPDATE users SET avatar_path = NULL WHERE id = ?').run(req.user.id);
  removeAvatarFile(previous);
  if (previous) logActivity(req.user.email, 'avatar_removed', 'Profile photo removed');
  res.json({ ok: true, user: publicUser(userById(req.user.id)) });
});

app.post('/api/profile/correction', authRequired(db), (req, res) => {
  db.prepare('INSERT INTO support_requests(buyer_id,type,message,contact) VALUES (?,?,?,?)').run(
    req.user.buyerId || null,
    'profile_correction',
    req.body.message || '',
    req.user.email
  );
  res.json({ ok: true });
});

function scopedBuyerId(req) {
  if (req.user.role === 'buyer') return req.user.buyerId;
  return req.query.buyerId ? Number(req.query.buyerId) : null;
}

app.get('/api/dashboard', authRequired(db), (req, res) => {
  if (req.user.role !== 'buyer') return res.status(403).json({ error: 'Buyer dashboard only' });
  const bid = req.user.buyerId;
  const outstanding = db
    .prepare(`SELECT COALESCE(SUM(total_amount - paid_amount),0) AS v FROM invoices WHERE buyer_id = ?`)
    .get(bid).v;
  const unread = db.prepare(`SELECT COUNT(*) AS c FROM notifications WHERE buyer_id = ? AND read_flag = 0`).get(bid).c;
  const invoices = db.prepare(`SELECT COUNT(*) AS c FROM invoices WHERE buyer_id = ?`).get(bid).c;
  const orders = db.prepare(`SELECT COUNT(*) AS c FROM orders WHERE buyer_id = ?`).get(bid).c;
  const banners = db
    .prepare(`SELECT * FROM campaigns WHERE active = 1 ORDER BY featured DESC, id DESC LIMIT 5`)
    .all();
  const featured = db.prepare(`SELECT * FROM products WHERE featured = 1 LIMIT 8`).all();
  const recent = db
    .prepare(
      `SELECT p.* FROM recently_viewed r JOIN products p ON p.id = r.product_id WHERE r.buyer_id = ? ORDER BY r.viewed_at DESC LIMIT 8`
    )
    .all(bid);
  const announcements = db
    .prepare(
      `SELECT a.* FROM announcements a
       WHERE a.published = 1 AND (a.target = 'all' OR a.id IN (SELECT announcement_id FROM announcement_buyers WHERE buyer_id = ?))
       ORDER BY a.published_at DESC LIMIT 5`
    )
    .all(bid);
  const offers = offersFor(req.user).slice(0, 6);
  const sales = db.prepare(`SELECT * FROM campaigns WHERE active = 1 ORDER BY id DESC LIMIT 6`).all();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({
    user: publicUser(user),
    stats: { outstanding, unread, invoices, orders },
    banners,
    featured,
    recentlyViewed: recent,
    announcements,
    offers,
    sales
  });
});

app.get('/api/invoices', authRequired(db), (req, res) => {
  const { page, pageSize, offset } = paginate(req);
  const bid = scopedBuyerId(req);
  if (req.user.role === 'buyer' && !bid) return res.status(403).json({ error: 'Forbidden' });
  if (req.user.role !== 'buyer' && !hasPerm(req.user.role, 'invoices')) return res.status(403).json({ error: 'Forbidden' });
  const clauses = [];
  const params = [];
  if (bid) {
    clauses.push('buyer_id = ?');
    params.push(bid);
  }
  if (req.query.status) {
    clauses.push('status = ?');
    params.push(req.query.status);
  }
  if (req.query.q) {
    clauses.push('invoice_number LIKE ?');
    params.push(`%${req.query.q}%`);
  }
  if (req.query.from) {
    clauses.push('invoice_date >= ?');
    params.push(req.query.from);
  }
  if (req.query.to) {
    clauses.push('invoice_date <= ?');
    params.push(req.query.to);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM invoices ${where}`).get(...params).c;
  const rows = db
    .prepare(`SELECT * FROM invoices ${where} ORDER BY invoice_date DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, offset)
    .map(mapInvoice);
  const outstanding = db
    .prepare(
      `SELECT COALESCE(SUM(total_amount - paid_amount),0) AS v FROM invoices ${bid ? 'WHERE buyer_id = ?' : ''}`
    )
    .get(...(bid ? [bid] : [])).v;
  res.json({ items: rows, total, page, pageSize, outstanding });
});

app.get('/api/invoices/:id', authRequired(db), (req, res) => {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
  if (!inv) return res.status(404).json({ error: 'Invoice not found' });
  try {
    assertBuyerAccess(req, inv.buyer_id);
  } catch {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (req.user.role !== 'buyer' && !hasPerm(req.user.role, 'invoices')) return res.status(403).json({ error: 'Forbidden' });
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(inv.id);
  const payments = db.prepare('SELECT * FROM payments WHERE invoice_id = ? ORDER BY paid_at DESC').all(inv.id);
  const order = inv.order_id ? db.prepare('SELECT * FROM orders WHERE id = ?').get(inv.order_id) : null;
  res.json({ invoice: mapInvoice(inv), items, payments, order });
});

app.get('/api/invoices/:id/pdf', authRequired(db), (req, res) => {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
  if (!inv) return res.status(404).json({ error: 'Invoice not found' });
  try {
    assertBuyerAccess(req, inv.buyer_id);
  } catch {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const buyer = db.prepare('SELECT * FROM buyers WHERE id = ?').get(inv.buyer_id);
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(inv.id);
  const payments = db.prepare('SELECT * FROM payments WHERE invoice_id = ?').all(inv.id);
  streamInvoicePdf(res, inv, buyer, items, payments);
});

app.get('/api/payments', authRequired(db), (req, res) => {
  const bid = scopedBuyerId(req);
  if (req.user.role === 'buyer' && !bid) return res.status(403).json({ error: 'Forbidden' });
  if (req.user.role !== 'buyer' && !hasPerm(req.user.role, 'invoices') && !hasPerm(req.user.role, 'payments')) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const rows = bid
    ? db.prepare('SELECT * FROM payments WHERE buyer_id = ? ORDER BY paid_at DESC').all(bid)
    : db.prepare('SELECT * FROM payments ORDER BY paid_at DESC LIMIT 200').all();
  res.json({ items: rows });
});

app.get('/api/payments/:id/receipt', authRequired(db), (req, res) => {
  const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Receipt not found' });
  try {
    assertBuyerAccess(req, p.buyer_id);
  } catch {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(p.invoice_id);
  const buyer = db.prepare('SELECT * FROM buyers WHERE id = ?').get(p.buyer_id);
  streamReceiptPdf(res, p, inv, buyer);
});

/* ---- Lists behind Quick Access on the buyer's Home: shipments, order updates and documents ---- */

/** The signed-in buyer's id. Anyone else gets a 403 and null. */
function buyerOnly(req, res) {
  if (req.user.role === 'buyer' && req.user.buyerId) return req.user.buyerId;
  res.status(403).json({ error: 'Buyers only' });
  return null;
}

// Every shipment of the buyer's orders, newest first, with its order and the order's latest update.
// Shipments with a container number are the buyer's containers.
app.get('/api/shipments', authRequired(db), (req, res) => {
  const bid = buyerOnly(req, res);
  if (!bid) return;
  const items = db
    .prepare(
      `SELECT s.id, s.order_id AS orderId, o.order_number AS orderNumber, o.ordered_at AS orderedAt,
              s.courier, s.tracking_number AS trackingNumber, s.current_status AS status, s.expected_delivery AS eta,
              s.container_number AS containerNumber, s.container_size AS containerSize, s.vessel, s.bl_number AS blNumber,
              s.port_of_loading AS portOfLoading, s.port_of_discharge AS portOfDischarge, s.shipped_at AS shippedAt,
              t.status AS lastStatus, t.note AS lastNote, t.occurred_at AS lastUpdateAt
       FROM shipments s
       JOIN orders o ON o.id = s.order_id
       LEFT JOIN tracking_events t
         ON t.id = (SELECT id FROM tracking_events WHERE order_id = o.id ORDER BY occurred_at DESC, id DESC LIMIT 1)
       WHERE o.buyer_id = ?
       ORDER BY COALESCE(s.shipped_at, o.ordered_at) DESC, s.id DESC`
    )
    .all(bid);
  res.json({ items });
});

// The latest updates on the buyer's orders, newest first: each order's tracking events.
app.get('/api/order-updates', authRequired(db), (req, res) => {
  const bid = buyerOnly(req, res);
  if (!bid) return;
  const items = db
    .prepare(
      `SELECT t.id, t.order_id AS orderId, o.order_number AS orderNumber, t.status, t.note, t.occurred_at AS occurredAt
       FROM tracking_events t
       JOIN orders o ON o.id = t.order_id
       WHERE o.buyer_id = ?
       ORDER BY t.occurred_at DESC, t.id DESC
       LIMIT 200`
    )
    .all(bid);
  res.json({ items });
});

// The buyer's documents, newest first: invoices (PDF at /api/invoices/:id/pdf) and payment receipts
// (PDF at /api/payments/:id/receipt).
app.get('/api/documents', authRequired(db), (req, res) => {
  const bid = buyerOnly(req, res);
  if (!bid) return;
  const invoices = db
    .prepare(
      `SELECT id, invoice_number AS number, invoice_date AS date, total_amount AS amount, status
       FROM invoices WHERE buyer_id = ? ORDER BY invoice_date DESC, id DESC`
    )
    .all(bid);
  const receipts = db
    .prepare(
      `SELECT p.id, p.receipt_number AS number, p.paid_at AS date, p.amount, p.method, i.invoice_number AS invoiceNumber
       FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id
       WHERE p.buyer_id = ? ORDER BY p.paid_at DESC, p.id DESC`
    )
    .all(bid);
  res.json({ invoices, receipts });
});

/* ---- Container tracking: the buyer's containers with counts, filters and each one's journey (server/containers.js) ---- */

// A buyer's containers: the shipments of their orders that have a container number, with the order and its first invoice.
const CONTAINER_ROWS = `
  SELECT s.*, o.order_number, o.ordered_at, o.status AS order_status, o.po_number,
         fi.id AS invoice_id, fi.invoice_number,
         (SELECT COUNT(*) FROM invoices WHERE order_id = o.id) AS invoice_count,
         (SELECT GROUP_CONCAT(invoice_number, ' ') FROM invoices WHERE order_id = o.id) AS invoice_numbers
  FROM shipments s
  JOIN orders o ON o.id = s.order_id
  LEFT JOIN invoices fi ON fi.id = (SELECT id FROM invoices WHERE order_id = o.id ORDER BY invoice_date, id LIMIT 1)
  WHERE o.buyer_id = ? AND COALESCE(s.container_number, '') <> ''`;

const utcToday = () => new Date().toISOString().slice(0, 10);

function buyerContainers(buyerId) {
  const events = new Map();
  for (const event of db
    .prepare('SELECT t.* FROM tracking_events t JOIN orders o ON o.id = t.order_id WHERE o.buyer_id = ?')
    .all(buyerId)) {
    if (!events.has(event.order_id)) events.set(event.order_id, []);
    events.get(event.order_id).push(event);
  }
  const today = utcToday();
  return db
    .prepare(CONTAINER_ROWS)
    .all(buyerId)
    .map((row) => ({ row, container: containerTracking.describeContainer(row, events.get(row.order_id) || [], today) }));
}

// The list behind the Containers screen. The summary counts every container of the buyer; the items are one
// page of those that match: status (a summary card's group, upcoming or delayed), a search of container and
// invoice numbers, and a date range on the booking, departure or ETA date.
app.get('/api/containers', authRequired(db), (req, res) => {
  const bid = buyerOnly(req, res);
  if (!bid) return;
  const { STATUS_FILTERS, DATE_FIELDS, SORTS, summarize } = containerTracking;
  const q = req.query;
  const status = String(q.status || 'all');
  const dateField = String(q.dateField || 'booking');
  const sort = String(q.sort || 'booking_desc');
  const from = q.from ? String(q.from) : '';
  const to = q.to ? String(q.to) : '';
  const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
  if (!Object.hasOwn(STATUS_FILTERS, status)) return res.status(400).json({ error: 'Unknown status' });
  if (!Object.hasOwn(DATE_FIELDS, dateField)) return res.status(400).json({ error: 'Unknown date field' });
  if (!Object.hasOwn(SORTS, sort)) return res.status(400).json({ error: 'Unknown sort order' });
  if ((from && !isDay(from)) || (to && !isDay(to))) return res.status(400).json({ error: 'Dates must be YYYY-MM-DD' });
  if (from && to && from > to) return res.status(400).json({ error: 'The start date is after the end date' });
  const search = String(q.q || '').trim().toLowerCase().slice(0, 40);
  const pageSize = Math.min(50, Math.max(1, parseInt(q.pageSize, 10) || 10));

  const all = buyerContainers(bid);
  const field = DATE_FIELDS[dateField];
  const matches = all
    .filter(({ row, container }) => {
      if (!STATUS_FILTERS[status](container)) return false;
      if (search && !`${row.container_number} ${row.invoice_numbers || ''}`.toLowerCase().includes(search)) return false;
      if (from || to) {
        const day = container[field] ? String(container[field]).slice(0, 10) : null;
        if (!day || (from && day < from) || (to && day > to)) return false;
      }
      return true;
    })
    .map(({ container }) => container)
    .sort(SORTS[sort]);
  const total = matches.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, parseInt(q.page, 10) || 1));
  const items = matches.slice((page - 1) * pageSize, page * pageSize).map(({ timeline, ...item }) => item);
  res.json({ items, total, page, pageSize, pages, summary: summarize(all.map(({ container }) => container)) });
});

// One container in full: its journey, dates, voyage and cargo. Another buyer's container is not found.
app.get('/api/containers/:id', authRequired(db), (req, res) => {
  const bid = buyerOnly(req, res);
  if (!bid) return;
  const id = Number(req.params.id);
  const row = Number.isInteger(id) && id > 0 ? db.prepare(`${CONTAINER_ROWS} AND s.id = ?`).get(bid, id) : null;
  if (!row) return res.status(404).json({ error: 'Container not found' });
  const events = db.prepare('SELECT * FROM tracking_events WHERE order_id = ?').all(row.order_id);
  const container = containerTracking.describeContainer(row, events, utcToday());
  const products = db
    .prepare(
      `SELECT oi.name, oi.sku, oi.qty, p.pack_size AS packSize
       FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ? ORDER BY oi.id`
    )
    .all(row.order_id);
  const units = new Set(products.map((item) => containerTracking.packUnit(item.packSize)));
  const buyer = db.prepare('SELECT name, company FROM buyers WHERE id = ?').get(bid);
  res.json({
    ...container,
    bookingNumber: row.booking_number || null,
    poNumber: row.po_number || null,
    blNumber: row.bl_number || null,
    invoices: db.prepare('SELECT id, invoice_number AS number FROM invoices WHERE order_id = ? ORDER BY invoice_date, id').all(row.order_id),
    shippingLine: row.shipping_line || null,
    vessel: row.vessel || null,
    voyageNumber: row.voyage_number || null,
    supplierName: row.supplier_name || null,
    buyerName: buyer?.company || null,
    buyerContact: buyer?.name || null,
    products,
    totalQuantity: products.length ? products.reduce((sum, item) => sum + (Number(item.qty) || 0), 0) : null,
    quantityUnit: units.size === 1 ? [...units][0] : 'units',
    weightKg: row.gross_weight_kg ?? null,
    packages: row.packages || null,
    courier: row.courier || null,
    trackingNumber: row.tracking_number || null,
    trackingUrl: row.tracking_url || null,
    transshipmentPort: row.transshipment_port || null,
    transshipmentLoadingDate: row.transshipment_loading_date || null,
    isfNumber: row.isf_number || null,
    docsSentCourier: row.docs_sent_courier || null,
    docsSentMail: row.docs_sent_mail || null,
    blSurrender: row.bl_surrender || null,
    seawayBl: row.seaway_bl || null,
    obl: row.obl || null
  });
});

// The facts behind the buyer's Analytics screen: their orders (with the products in them), invoices and payments.
// The app works out every total, chart and comparison from these for the period the buyer picks.
app.get('/api/analytics', authRequired(db), (req, res) => {
  const bid = scopedBuyerId(req);
  if (req.user.role === 'buyer' && !bid) return res.status(403).json({ error: 'Forbidden' });
  if (req.user.role !== 'buyer' && !(hasPerm(req.user.role, 'orders') && hasPerm(req.user.role, 'invoices'))) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (!bid) return res.status(400).json({ error: 'Choose a buyer' });
  const items = db
    .prepare(
      `SELECT oi.order_id, oi.product_id, oi.name, oi.sku, oi.qty, oi.unit_price, COALESCE(sc.name, c.name) AS category
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN categories sc ON sc.id = p.subcategory_id
       WHERE o.buyer_id = ?
       ORDER BY oi.id`
    )
    .all(bid);
  const itemsByOrder = new Map();
  for (const item of items) {
    if (!itemsByOrder.has(item.order_id)) itemsByOrder.set(item.order_id, []);
    itemsByOrder.get(item.order_id).push({
      productId: item.product_id,
      name: item.name,
      sku: item.sku,
      category: item.category || null,
      qty: Number(item.qty) || 0,
      amount: (Number(item.qty) || 0) * (Number(item.unit_price) || 0)
    });
  }
  const orders = db
    .prepare('SELECT id, order_number, status, ordered_at, total_amount FROM orders WHERE buyer_id = ? ORDER BY ordered_at')
    .all(bid)
    .map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      status: o.status,
      orderedAt: o.ordered_at,
      totalAmount: Number(o.total_amount) || 0,
      items: itemsByOrder.get(o.id) || []
    }));
  const invoices = db
    .prepare(
      `SELECT id, invoice_number, order_id, invoice_date, due_date, total_amount, paid_amount, status
       FROM invoices WHERE buyer_id = ? ORDER BY invoice_date`
    )
    .all(bid)
    .map((i) => ({
      id: i.id,
      invoiceNumber: i.invoice_number,
      orderId: i.order_id,
      invoiceDate: i.invoice_date,
      dueDate: i.due_date,
      totalAmount: Number(i.total_amount) || 0,
      paidAmount: Number(i.paid_amount) || 0,
      status: i.status
    }));
  const payments = db
    .prepare(
      `SELECT p.id, p.invoice_id, i.invoice_number, p.amount, p.method, p.paid_at, p.receipt_number
       FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id
       WHERE p.buyer_id = ? ORDER BY p.paid_at`
    )
    .all(bid)
    .map((p) => ({
      id: p.id,
      invoiceId: p.invoice_id,
      invoiceNumber: p.invoice_number,
      amount: Number(p.amount) || 0,
      method: p.method,
      paidAt: p.paid_at,
      receiptNumber: p.receipt_number
    }));
  const creditNotes = db
    .prepare(
      `SELECT cn.id, cn.credit_note_number, cn.invoice_id, i.invoice_number, cn.issued_at, cn.amount, cn.adjusted_amount, cn.reason
       FROM credit_notes cn LEFT JOIN invoices i ON i.id = cn.invoice_id
       WHERE cn.buyer_id = ? ORDER BY cn.issued_at`
    )
    .all(bid)
    .map((c) => ({
      id: c.id,
      number: c.credit_note_number,
      invoiceId: c.invoice_id,
      invoiceNumber: c.invoice_number,
      issuedAt: c.issued_at,
      amount: Number(c.amount) || 0,
      adjustedAmount: Number(c.adjusted_amount) || 0,
      reason: c.reason
    }));
  // Container (sea-freight) shipments only; their invoices are the ones billing the same order.
  const shipments = db
    .prepare(
      `SELECT s.*, o.order_number, o.ordered_at
       FROM shipments s JOIN orders o ON o.id = s.order_id
       WHERE o.buyer_id = ? AND COALESCE(s.container_number, '') <> ''
       ORDER BY COALESCE(s.shipped_at, o.ordered_at)`
    )
    .all(bid)
    .map((s) => ({
      id: s.id,
      orderId: s.order_id,
      orderNumber: s.order_number,
      orderedAt: s.ordered_at,
      containerNumber: s.container_number,
      containerSize: s.container_size,
      vessel: s.vessel,
      blNumber: s.bl_number,
      portOfLoading: s.port_of_loading,
      portOfDischarge: s.port_of_discharge,
      shippedAt: s.shipped_at,
      eta: s.expected_delivery,
      status: s.current_status
    }));
  res.json({ generatedAt: new Date().toISOString(), orders, invoices, payments, creditNotes, shipments });
});

app.get('/api/orders', authRequired(db), (req, res) => {
  const bid = scopedBuyerId(req);
  if (req.user.role === 'buyer' && !bid) return res.status(403).json({ error: 'Forbidden' });
  if (req.user.role !== 'buyer' && !hasPerm(req.user.role, 'orders')) return res.status(403).json({ error: 'Forbidden' });
  const { page, pageSize, offset } = paginate(req);
  const clauses = [];
  const params = [];
  if (bid) {
    clauses.push('buyer_id = ?');
    params.push(bid);
  }
  if (req.query.status) {
    clauses.push('status = ?');
    params.push(req.query.status);
  }
  // Search matches the order number or a product in the order. % and _ are searched for as typed.
  const q = String(req.query.q || '').trim().slice(0, 100);
  const searchSql =
    "(order_number LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = orders.id AND oi.name LIKE ? ESCAPE '\\'))";
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  if (q) {
    clauses.push(searchSql);
    params.push(like, like);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM orders ${where}`).get(...params).c;
  // item_count: how many products (order lines) the order has.
  const items = db
    .prepare(
      `SELECT orders.*, (SELECT COUNT(*) FROM order_items WHERE order_items.order_id = orders.id) AS item_count
       FROM orders ${where} ORDER BY ordered_at DESC LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset);
  // The app's status filters: every status the buyer's orders have, newest first, and how many orders in
  // each match the search. Not narrowed by the chosen status, so the other filters keep their counts.
  const statuses = db
    .prepare(
      `SELECT status, ${q ? `SUM(CASE WHEN ${searchSql} THEN 1 ELSE 0 END)` : 'COUNT(*)'} AS count
       FROM orders ${bid ? 'WHERE buyer_id = ?' : ''} GROUP BY status ORDER BY MAX(ordered_at) DESC`
    )
    .all(...(q ? [like, like] : []), ...(bid ? [bid] : []));
  res.json({ items, total, page, pageSize, statuses });
});

app.get('/api/orders/:id', authRequired(db), (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  try {
    assertBuyerAccess(req, order.buyer_id);
  } catch {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  const shipment = db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(order.id);
  const timeline = db.prepare('SELECT * FROM tracking_events WHERE order_id = ? ORDER BY occurred_at').all(order.id);
  res.json({ order, items, shipment, timeline });
});

// Buyer orders are numbered after the highest ORD- number so far.
function nextOrderNumber() {
  let highest = 10000;
  for (const row of db.prepare(`SELECT order_number FROM orders WHERE order_number GLOB 'ORD-[0-9]*'`).all()) {
    const n = Number(row.order_number.slice(4));
    if (Number.isInteger(n) && n > highest) highest = n;
  }
  return `ORD-${highest + 1}`;
}

const MAX_ORDER_LINES = 50;
const MAX_LINE_QTY = 999;

/**
 * Reads the cart lines an order or enquiry was sent with: [{ productId, qty }]. Returns { items }, each
 * with its catalog product, or { error, productId? } to send back with a 400.
 */
function readCartLines(lines, { allowOutOfStock = false } = {}) {
  if (!Array.isArray(lines) || !lines.length) return { error: 'Choose at least one product' };
  // One line per product: a product sent twice is added up.
  const qtyById = new Map();
  for (const line of lines) {
    const productId = Number(line?.productId);
    const qty = Number(line?.qty);
    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(qty) || qty < 1) {
      return { error: 'Each item needs a product and a quantity of at least 1' };
    }
    qtyById.set(productId, (qtyById.get(productId) || 0) + qty);
  }
  if (qtyById.size > MAX_ORDER_LINES) return { error: `Up to ${MAX_ORDER_LINES} products at a time` };
  if ([...qtyById.values()].some((qty) => qty > MAX_LINE_QTY)) {
    return { error: `Up to ${MAX_LINE_QTY} of a product at a time. For more, mention it in your message.` };
  }
  const findProduct = db.prepare('SELECT id, sku, name, price, availability FROM products WHERE id = ?');
  const items = [];
  for (const [productId, qty] of qtyById) {
    const product = findProduct.get(productId);
    if (!product) {
      return { error: 'A product you asked about is no longer in the catalog.', productId };
    }
    if (!allowOutOfStock && /out of stock/i.test(product.availability || '')) {
      return { error: `${product.name} is out of stock. Remove it and try again.`, productId };
    }
    items.push({ product, qty });
  }
  return { items };
}

// A buyer places an order from the app. Every price comes from the catalog, never from the app.
// The app has no cart and sends enquiries instead; this stays for other clients.
app.post('/api/orders', authRequired(db), (req, res) => {
  if (req.user.role !== 'buyer' || !req.user.buyerId) return res.status(403).json({ error: 'Buyers only' });
  const body = req.body || {};
  const note = String(body.note || '').trim();
  if (note.length > 500) return res.status(400).json({ error: 'Keep the note under 500 characters' });
  const cart = readCartLines(body.items);
  if (cart.error) return res.status(400).json(cart);
  const items = cart.items;
  if (items.some(({ product }) => product.price == null)) {
    return res.status(409).json({ error: 'One or more products need a quote. Send an enquiry to confirm pricing.' });
  }
  const total = Math.round(items.reduce((sum, { product, qty }) => sum + product.price * qty, 0) * 100) / 100;
  // The app sends the total it showed. If a price changed since, the buyer sees the new prices before ordering.
  if (body.expectedTotal != null && Math.abs(Number(body.expectedTotal) - total) > 0.5) {
    return res.status(409).json({
      error: 'Some prices have changed. Check the new total and place the order again.',
      prices: items.map(({ product }) => ({ productId: product.id, price: product.price })),
      total
    });
  }

  const buyer = db.prepare('SELECT address FROM buyers WHERE id = ?').get(req.user.buyerId);
  let order;
  db.exec('BEGIN IMMEDIATE');
  try {
    const orderNumber = nextOrderNumber();
    const info = db
      .prepare(
        `INSERT INTO orders(order_number,buyer_id,status,ordered_at,expected_delivery,total_amount,notes,delivery_address)
         VALUES (?,?,'Placed',datetime('now'),NULL,?,?,?)`
      )
      .run(orderNumber, req.user.buyerId, total, note || null, buyer?.address || null);
    const addItem = db.prepare('INSERT INTO order_items(order_id,product_id,name,sku,qty,unit_price) VALUES (?,?,?,?,?,?)');
    for (const { product, qty } of items) {
      addItem.run(info.lastInsertRowid, product.id, product.name, product.sku, qty, product.price);
    }
    db.prepare("INSERT INTO tracking_events(order_id,status,note,occurred_at) VALUES (?,?,?,datetime('now'))").run(
      info.lastInsertRowid,
      'Placed',
      'Order placed in the app'
    );
    db.exec('COMMIT');
    order = { id: Number(info.lastInsertRowid), orderNumber };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  notify({
    buyerId: req.user.buyerId,
    title: 'Order placed',
    body: `${order.orderNumber} for ₹${total.toLocaleString('en-IN', { maximumFractionDigits: 2 })} has been received. We will confirm it soon.`,
    type: 'order',
    entityType: 'order',
    entityId: order.id
  });
  logActivity(req.user.email, 'order', order.orderNumber);
  res.json({ ok: true, id: order.id, orderNumber: order.orderNumber, total });
});

app.get('/api/enquiries', authRequired(db), (req, res) => {
  const bid = scopedBuyerId(req);
  if (req.user.role === 'buyer' && !bid) return res.status(403).json({ error: 'Forbidden' });
  if (req.user.role !== 'buyer' && !hasPerm(req.user.role, 'enquiries')) return res.status(403).json({ error: 'Forbidden' });
  const { page, pageSize, offset } = paginate(req);
  const clauses = [];
  const params = [];
  if (bid) {
    clauses.push('buyer_id = ?');
    params.push(bid);
  }
  if (req.query.status) {
    clauses.push('status = ?');
    params.push(req.query.status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM enquiries ${where}`).get(...params).c;
  const items = db
    .prepare(`SELECT * FROM enquiries ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, offset);
  res.json({ items, total, page, pageSize });
});

app.get('/api/enquiries/:id', authRequired(db), (req, res) => {
  const row = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Enquiry not found' });
  try {
    assertBuyerAccess(req, row.buyer_id);
  } catch {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const messages = db.prepare('SELECT * FROM enquiry_messages WHERE enquiry_id = ? ORDER BY created_at').all(row.id);
  const items = db.prepare('SELECT * FROM enquiry_items WHERE enquiry_id = ? ORDER BY id').all(row.id);
  res.json({ enquiry: row, messages, items, attachments: attachmentsOf('enquiry', row.id) });
});

app.post('/api/enquiries', authRequired(db), upload.array('files', 6), (req, res) => {
  // Uploaded files are saved before these checks; a refused enquiry must not leave them behind.
  const refuse = (status, error, extra = {}) => {
    for (const file of req.files || []) fs.unlink(file.path, () => {});
    return res.status(status).json({ error, ...extra });
  };
  if (req.user.role !== 'buyer') return refuse(403, 'Buyers only');
  const category = String(req.body?.category || '').trim();
  const subject = String(req.body?.subject || '').trim();
  const description = String(req.body?.description || '').trim();
  let productId = req.body?.productId ? Number(req.body.productId) : null;
  if (!category || !subject || !description) return refuse(400, 'Category, subject and description are required');
  if (category.length > 40 || subject.length > 120 || description.length > 2000) {
    return refuse(400, 'Keep the subject under 120 characters and the message under 2000');
  }
  if (productId !== null && !db.prepare('SELECT 1 FROM products WHERE id = ?').get(productId)) {
    return refuse(400, 'That product is not in the catalog');
  }
  // An enquiry about products lists them as JSON: [{ productId, qty }]. Out-of-stock products may be
  // asked about.
  let items = [];
  if (req.body?.items) {
    let lines;
    try {
      lines = JSON.parse(String(req.body.items));
    } catch {
      return refuse(400, 'The product list could not be read');
    }
    const cart = readCartLines(lines, { allowOutOfStock: true });
    if (cart.error) return refuse(400, cart.error, cart.productId ? { productId: cart.productId } : {});
    items = cart.items;
    if (productId === null && items.length === 1) productId = items[0].product.id;
  }
  const reference = `ENQ-${String(Date.now()).slice(-6)}`;
  let info;
  db.exec('BEGIN IMMEDIATE');
  try {
    info = db
      .prepare(
        `INSERT INTO enquiries(reference,buyer_id,category,subject,description,product_id,status) VALUES (?,?,?,?,?,?, 'Submitted')`
      )
      .run(reference, req.user.buyerId, category, subject, description, productId || null);
    db.prepare('INSERT INTO enquiry_messages(enquiry_id,author_role,author_name,body) VALUES (?,?,?,?)').run(
      info.lastInsertRowid,
      'buyer',
      req.user.email,
      description
    );
    const addItem = db.prepare('INSERT INTO enquiry_items(enquiry_id,product_id,name,sku,qty,unit_price) VALUES (?,?,?,?,?,?)');
    for (const { product, qty } of items) {
      addItem.run(info.lastInsertRowid, product.id, product.name, product.sku, qty, product.price ?? 0);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    for (const file of req.files || []) fs.unlink(file.path, () => {});
    throw err;
  }
  saveAttachments(req.files, 'enquiry', info.lastInsertRowid);
  logActivity(req.user.email, 'enquiry', reference);
  res.json({ ok: true, id: Number(info.lastInsertRowid), reference });
});

app.get('/api/complaints', authRequired(db), (req, res) => {
  const bid = scopedBuyerId(req);
  if (req.user.role === 'buyer' && !bid) return res.status(403).json({ error: 'Forbidden' });
  if (req.user.role !== 'buyer' && !hasPerm(req.user.role, 'complaints')) return res.status(403).json({ error: 'Forbidden' });
  const { page, pageSize, offset } = paginate(req);
  const clauses = [];
  const params = [];
  if (bid) {
    clauses.push('buyer_id = ?');
    params.push(bid);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM complaints ${where}`).get(...params).c;
  const items = db
    .prepare(`SELECT * FROM complaints ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, offset);
  res.json({ items, total, page, pageSize });
});

app.get('/api/complaints/:id', authRequired(db), (req, res) => {
  const row = db.prepare('SELECT * FROM complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Complaint not found' });
  try {
    assertBuyerAccess(req, row.buyer_id);
  } catch {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const updates = db.prepare('SELECT * FROM complaint_updates WHERE complaint_id = ? ORDER BY created_at').all(row.id);
  res.json({ complaint: row, updates, attachments: attachmentsOf('complaint', row.id) });
});

app.post('/api/complaints', authRequired(db), upload.array('files', 6), (req, res) => {
  if (req.user.role !== 'buyer') return res.status(403).json({ error: 'Buyers only' });
  const { category, description } = req.body || {};
  if (!category || !description) return res.status(400).json({ error: 'Category and description are required' });
  const ticket = `CMP-${String(Date.now()).slice(-6)}`;
  const info = db
    .prepare(`INSERT INTO complaints(ticket_id,buyer_id,category,description,status) VALUES (?,?,?,?, 'Submitted')`)
    .run(ticket, req.user.buyerId, category, description);
  db.prepare('INSERT INTO complaint_updates(complaint_id,status,note,author_name) VALUES (?,?,?,?)').run(
    info.lastInsertRowid,
    'Submitted',
    'Complaint registered',
    req.user.email
  );
  saveAttachments(req.files, 'complaint', info.lastInsertRowid);
  res.json({ ok: true, id: Number(info.lastInsertRowid), ticketId: ticket });
});

// A buyer escalating a problem with their sales person. Saved as a complaint, so staff and the buyer track it
// like any other, and emailed to the MD (ESCALATION_EMAIL in .env); the app then dials the escalation contact.
const SALES_ESCALATION = 'Sales person escalation';
const SALES_ESCALATION_REASONS = [
  'No reply or follow-up',
  'Wrong price or information',
  'Order or delivery delay',
  'Behaviour',
  'Something else'
];
const SALES_ESCALATIONS_PER_DAY = 3;

/** The MD's mailbox for escalations: ESCALATION_EMAIL in .env, several separated by commas. Never sent to the app. */
function escalationEmails() {
  return String(process.env.ESCALATION_EMAIL || '')
    .split(',')
    .map((address) => address.trim())
    .filter((address) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(address));
}

/**
 * Who escalations go to: settings escalationName and escalationPhone, or the support number until one is set.
 * byEmail: whether escalations are also emailed to them (SMTP and ESCALATION_EMAIL set up in .env).
 */
function escalationContact() {
  return {
    name: getSetting(db, 'escalationName', '') || 'MD',
    phone: getSetting(db, 'escalationPhone', '') || getSetting(db, 'supportPhone', ''),
    email: getSetting(db, 'escalationEmail', '') || getSetting(db, 'supportEmail', ''),
    byEmail: mailConfigured() && escalationEmails().length > 0
  };
}

/** A value for one line of an email: no line breaks. */
const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/**
 * Emails an escalation to the MD, after the buyer has had their answer. Replies go to the buyer.
 * Whether it was sent goes to the activity log; the escalation itself is already saved as a complaint.
 */
async function emailEscalation({ ticket, reason, salesPerson, details, buyerId, userEmail, contact }) {
  try {
    const to = escalationEmails();
    if (!mailConfigured() || !to.length) {
      console.log(`[escalation] ${ticket} saved, not emailed: set up SMTP and ESCALATION_EMAIL in .env`);
      return;
    }
    const buyer = db.prepare('SELECT name, company, buyer_code, email, mobile FROM buyers WHERE id = ?').get(buyerId) || {};
    const buyerEmail = oneLine(buyer.email || userEmail);
    const sent = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    const subject = `Escalation ${ticket}: ${oneLine(buyer.company || buyer.name)} (${oneLine(buyer.buyer_code)}) - ${reason}`;
    const text = [
      `${contact.name},`,
      '',
      'A buyer has escalated a problem with their sales person in KKonnect.',
      '',
      `Ticket:        ${ticket}`,
      `Buyer:         ${oneLine(buyer.name)}, ${oneLine(buyer.company)} (${oneLine(buyer.buyer_code)})`,
      `Email:         ${buyerEmail}`,
      `Mobile:        ${oneLine(buyer.mobile)}`,
      `Sales person:  ${salesPerson || 'Not named by the buyer'}`,
      `Problem:       ${reason}`,
      `Sent:          ${sent} IST`,
      '',
      'What happened:',
      details,
      '',
      `Reply to this email to answer ${oneLine(buyer.name) || 'the buyer'} directly. The buyer may also email you directly.`,
      `It is saved as complaint ${ticket}, which the buyer follows under Complaints in the app.`
    ].join('\n');
    await sendMail(to.join(', '), subject, text, { replyTo: buyerEmail || undefined });
    logActivity('system', 'escalation email', `${ticket}: emailed to ${contact.name}`);
  } catch (error) {
    console.error(`Could not email escalation ${ticket}:`, error.message);
    try {
      logActivity('system', 'escalation email failed', `${ticket}: ${error.message}`);
    } catch {
      // The console has it.
    }
  }
}

function newComplaintTicket() {
  for (;;) {
    const ticket = `CMP-${String(crypto.randomInt(0, 1000000)).padStart(6, '0')}`;
    if (!db.prepare('SELECT 1 FROM complaints WHERE ticket_id = ?').get(ticket)) return ticket;
  }
}

app.post('/api/escalations/sales', authRequired(db), (req, res) => {
  if (req.user.role !== 'buyer' || !req.user.buyerId) return res.status(403).json({ error: 'Buyers only' });
  const reason = String(req.body?.reason || '').trim();
  const salesPerson = String(req.body?.salesPerson || '').trim().replace(/\s+/g, ' ');
  const details = String(req.body?.details || '').trim();
  const contact = escalationContact();
  if (!SALES_ESCALATION_REASONS.includes(reason)) return res.status(400).json({ error: 'Choose what the problem is' });
  if (salesPerson.length > 80) return res.status(400).json({ error: "Keep the sales person's name under 80 characters" });
  if (details.length < 10) return res.status(400).json({ error: 'Tell us what happened, in at least 10 characters' });
  if (details.length > 1000) return res.status(400).json({ error: 'Keep the details under 1000 characters' });
  const sentToday = db
    .prepare(`SELECT COUNT(*) AS c FROM complaints WHERE buyer_id = ? AND category = ? AND created_at >= datetime('now', '-1 day')`)
    .get(req.user.buyerId, SALES_ESCALATION).c;
  if (sentToday >= SALES_ESCALATIONS_PER_DAY) {
    return res.status(429).json({ error: `You have sent ${SALES_ESCALATIONS_PER_DAY} escalations today. Please email ${contact.name} instead.`, contact });
  }
  const ticket = newComplaintTicket();
  const description = `Reason: ${reason}\n${salesPerson ? `Sales person: ${salesPerson}\n` : ''}\n${details}`;
  const id = Number(
    db
      .prepare(`INSERT INTO complaints(ticket_id,buyer_id,category,description,status) VALUES (?,?,?,?, 'Submitted')`)
      .run(ticket, req.user.buyerId, SALES_ESCALATION, description).lastInsertRowid
  );
  db.prepare('INSERT INTO complaint_updates(complaint_id,status,note,author_name) VALUES (?,?,?,?)').run(
    id,
    'Submitted',
    `Escalated to ${contact.name}`,
    req.user.email
  );
  logActivity(req.user.email, 'escalation', `${ticket}: ${reason}${salesPerson ? ` (${salesPerson})` : ''}`);
  notify({
    buyerId: req.user.buyerId,
    title: 'Escalation received',
    body: `${ticket}: your escalation about your sales person has been sent to ${contact.name}.`,
    type: 'complaint',
    entityType: 'complaint',
    entityId: id
  });
  res.json({ ok: true, id, ticketId: ticket, contact });
  void emailEscalation({ ticket, reason, salesPerson, details, buyerId: req.user.buyerId, userEmail: req.user.email, contact });
});

app.post('/api/complaints/:id/reopen', authRequired(db), (req, res) => {
  const row = db.prepare('SELECT * FROM complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Complaint not found' });
  try {
    assertBuyerAccess(req, row.buyer_id);
  } catch {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (row.status !== 'Closed' && row.status !== 'Resolved') {
    return res.status(400).json({ error: 'Only closed complaints can be reopened' });
  }
  db.prepare(`UPDATE complaints SET status = 'In Progress' WHERE id = ?`).run(row.id);
  db.prepare('INSERT INTO complaint_updates(complaint_id,status,note,author_name) VALUES (?,?,?,?)').run(
    row.id,
    'In Progress',
    req.body.note || 'Reopened by buyer',
    req.user.email
  );
  res.json({ ok: true });
});

app.get('/api/announcements', authRequired(db), (req, res) => {
  const bid = req.user.buyerId;
  let items;
  if (req.user.role === 'buyer') {
    items = db
      .prepare(
        `SELECT a.* FROM announcements a
         WHERE a.published = 1 AND (a.target = 'all' OR a.id IN (SELECT announcement_id FROM announcement_buyers WHERE buyer_id = ?))
         ORDER BY published_at DESC`
      )
      .all(bid);
  } else if (hasPerm(req.user.role, 'announcements') || hasPerm(req.user.role, 'dashboard')) {
    items = db.prepare('SELECT * FROM announcements ORDER BY published_at DESC').all();
  } else {
    return res.status(403).json({ error: 'Forbidden' });
  }
  res.json({ items });
});

app.get('/api/announcements/:id', authRequired(db), (req, res) => {
  const row = db.prepare('SELECT * FROM announcements WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  res.json({ announcement: row });
});

app.get('/api/notifications', authRequired(db), (req, res) => {
  const { page, pageSize, offset } = paginate(req);
  let total;
  let items;
  if (req.user.role === 'buyer') {
    total = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE buyer_id = ?').get(req.user.buyerId).c;
    items = db
      .prepare('SELECT * FROM notifications WHERE buyer_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(req.user.buyerId, pageSize, offset);
  } else if (hasPerm(req.user.role, 'notifications')) {
    total = db.prepare('SELECT COUNT(*) AS c FROM notifications').get().c;
    items = db.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT ? OFFSET ?').all(pageSize, offset);
  } else {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const unread = req.user.role === 'buyer'
    ? db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE buyer_id = ? AND read_flag = 0').get(req.user.buyerId).c
    : 0;
  res.json({ items, total, page, pageSize, unread });
});

app.get('/api/notifications/unread-count', authRequired(db), (req, res) => {
  if (req.user.role !== 'buyer') return res.json({ unread: 0 });
  const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE buyer_id = ? AND read_flag = 0').get(req.user.buyerId).c;
  res.json({ unread });
});

app.post('/api/notifications/:id/read', authRequired(db), (req, res) => {
  const n = db.prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id);
  if (!n) return res.status(404).json({ error: 'Not found' });
  try {
    assertBuyerAccess(req, n.buyer_id);
  } catch {
    return res.status(403).json({ error: 'Forbidden' });
  }
  db.prepare('UPDATE notifications SET read_flag = 1 WHERE id = ?').run(n.id);
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', authRequired(db), (req, res) => {
  if (req.user.role !== 'buyer') return res.status(403).json({ error: 'Forbidden' });
  db.prepare('UPDATE notifications SET read_flag = 1 WHERE buyer_id = ?').run(req.user.buyerId);
  res.json({ ok: true });
});

app.get('/api/notifications/:id', authRequired(db), (req, res) => {
  const n = db.prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id);
  if (!n) return res.status(404).json({ error: 'Not found' });
  try {
    assertBuyerAccess(req, n.buyer_id);
  } catch {
    return res.status(403).json({ error: 'Forbidden' });
  }
  db.prepare('UPDATE notifications SET read_flag = 1 WHERE id = ?').run(n.id);
  res.json({ notification: { ...n, read_flag: 1 } });
});

app.get('/api/catalog/categories', (_req, res) => {
  // Only categories switched on in the Admin Panel (and under a department that is on).
  const items = db
    .prepare(`SELECT * FROM categories WHERE id IN (${VISIBLE_CATEGORIES}) ORDER BY sort_order IS NULL, sort_order, name`)
    .all();
  res.json({ items });
});

app.get('/api/catalog/products', (req, res) => {
  const { page, pageSize, offset } = paginate(req);
  // Products of switched-off categories are not listed.
  const clauses = [VISIBLE_PRODUCT];
  const params = [];
  if (req.query.q) {
    clauses.push('(name LIKE ? OR sku LIKE ? OR description LIKE ?)');
    params.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`);
  }
  if (req.query.brand) {
    clauses.push('name LIKE ?');
    params.push(`%${req.query.brand}%`);
  }
  // A brand from the Admin Panel (switched on): its products, each of which has that one brand (assignProductBrands).
  if (req.query.brandId) {
    const brand = db.prepare('SELECT id FROM brands WHERE id = ? AND active = 1').get(Number(req.query.brandId));
    clauses.push(brand ? 'p.brand_id = ?' : '0');
    if (brand) params.push(Number(brand.id));
  }
  if (req.query.categoryId) {
    clauses.push('(category_id = ? OR subcategory_id = ?)');
    params.push(Number(req.query.categoryId), Number(req.query.categoryId));
  }
  if (req.query.availability) {
    clauses.push('availability = ?');
    params.push(req.query.availability);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const sort =
    req.query.sort === 'price_asc'
      ? 'price ASC'
      : req.query.sort === 'price_desc'
        ? 'price DESC'
        : req.query.sort === 'name'
          ? 'name ASC'
          : req.query.sort === 'catalog'
            ? // Catalog order: by department, then subcategory (products without one last), then name.
              `(SELECT sort_order FROM categories c WHERE c.id = p.category_id),
               COALESCE((SELECT sort_order FROM categories c WHERE c.id = p.subcategory_id), 1000000),
               name ASC`
            : 'featured DESC, id DESC';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM products p ${where}`).get(...params).c;
  const items = db
    .prepare(`SELECT p.*, ${PRODUCT_BRAND_NAME} FROM products p ${where} ORDER BY ${sort} LIMIT ? OFFSET ?`)
    .all(...params, pageSize, offset);
  res.json({ items, total, page, pageSize });
});

app.get('/api/catalog/products/:id', authRequired(db), (req, res) => {
  const p = db.prepare(`SELECT p.*, ${PRODUCT_BRAND_NAME} FROM products p WHERE p.id = ?`).get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  const specs = db.prepare('SELECT * FROM product_specs WHERE product_id = ?').all(p.id);
  if (req.user.role === 'buyer' && req.user.buyerId) {
    db.prepare('INSERT INTO recently_viewed(buyer_id,product_id) VALUES (?,?)').run(req.user.buyerId, p.id);
  }
  res.json({ product: p, specs });
});

app.get('/api/sales', authRequired(db), (_req, res) => {
  const items = db.prepare('SELECT * FROM campaigns ORDER BY starts_at DESC').all();
  res.json({ items });
});

app.get('/api/sales/:id', authRequired(db), (req, res) => {
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.id);
  if (!campaign) return res.status(404).json({ error: 'Not found' });
  const products = db
    .prepare(
      `SELECT p.* FROM campaign_products cp JOIN products p ON p.id = cp.product_id WHERE cp.campaign_id = ?`
    )
    .all(campaign.id);
  res.json({ campaign, products });
});

/**
 * Offers this user may see: switched on and within their dates, in the Admin Panel's order. All of them for staff;
 * for a buyer, those for everyone, their group, or them.
 */
function offersFor(user) {
  const all = db
    .prepare('SELECT * FROM offers WHERE active = 1 ORDER BY sort_order IS NULL, sort_order, id DESC')
    .all()
    .filter((o) => runStatus(o) === 'live');
  if (user.role !== 'buyer') return all;
  const buyer = db.prepare('SELECT group_name FROM buyers WHERE id = ?').get(user.buyerId);
  return all.filter((o) => {
    if (o.audience === 'all') return true;
    if (o.audience === 'group') return !!buyer && buyer.group_name === o.group_name;
    return !!db.prepare('SELECT 1 FROM offer_buyers WHERE offer_id = ? AND buyer_id = ?').get(o.id, user.buyerId);
  });
}

app.get('/api/offers', authRequired(db), (req, res) => {
  res.json({ items: offersFor(req.user) });
});

app.get('/api/offers/:id', authRequired(db), (req, res) => {
  const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(req.params.id);
  if (!offer) return res.status(404).json({ error: 'Not found' });
  res.json({ offer });
});

// Admin Panel content (categories, brands, About us, promotions, featured products, exclusive offers) and what
// the buyer's Home reads from it.
registerContentRoutes({ app, db, authRequired, hasPerm, multer, imageKind, uploadDir, offersFor, logActivity, getSetting, setSetting });

/* ---------------- Admin ---------------- */

app.get('/api/admin/dashboard', authRequired(db), requirePerm('dashboard'), (_req, res) => {
  const totalBuyers = db.prepare('SELECT COUNT(*) AS c FROM buyers').get().c;
  const activeBuyers = db.prepare(`SELECT COUNT(*) AS c FROM buyers WHERE status = 'active'`).get().c;
  const totalInvoices = db.prepare('SELECT COUNT(*) AS c FROM invoices').get().c;
  const outstanding = db.prepare('SELECT COALESCE(SUM(total_amount - paid_amount),0) AS v FROM invoices').get().v;
  const totalOrders = db.prepare('SELECT COUNT(*) AS c FROM orders').get().c;
  const pendingEnquiries = db.prepare(`SELECT COUNT(*) AS c FROM enquiries WHERE status NOT IN ('Closed','Responded')`).get().c;
  const openComplaints = db.prepare(`SELECT COUNT(*) AS c FROM complaints WHERE status NOT IN ('Closed','Resolved')`).get().c;
  const recent = db.prepare('SELECT * FROM activities ORDER BY id DESC LIMIT 12').all();
  res.json({
    stats: { totalBuyers, activeBuyers, totalInvoices, outstanding, totalOrders, pendingEnquiries, openComplaints },
    recent
  });
});

app.get('/api/admin/buyers', authRequired(db), requirePerm('buyers'), (req, res) => {
  const q = req.query.q ? `%${req.query.q}%` : null;
  const items = q
    ? db.prepare(`SELECT * FROM buyers WHERE buyer_code LIKE ? OR name LIKE ? OR company LIKE ? ORDER BY id DESC`).all(q, q, q)
    : db.prepare('SELECT * FROM buyers ORDER BY id DESC').all();
  const linked = db.prepare('SELECT buyer_id, app_user_id, email FROM users WHERE role = ?').all('buyer');
  res.json({
    items: items.map((b) => ({
      ...b,
      linkedAccount: linked.find((u) => u.buyer_id === b.id) || null
    }))
  });
});

app.post('/api/admin/buyers', authRequired(db), requirePerm('buyers'), (req, res) => {
  const b = req.body || {};
  if (!b.buyerCode || !b.name || !b.company || !b.email || !b.mobile || !b.address) {
    return res.status(400).json({ error: 'Missing required buyer fields' });
  }
  try {
    const info = db
      .prepare(
        `INSERT INTO buyers(buyer_code,name,company,mobile,email,address,city,state,country,postal_code,gst,status,code_status,code_expires_at,group_name)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        String(b.buyerCode).toUpperCase(),
        b.name,
        b.company,
        b.mobile,
        b.email,
        b.address,
        b.city || null,
        b.state || null,
        b.country || null,
        b.postalCode || b.postal_code || null,
        b.gst || null,
        b.status || 'active',
        b.codeStatus || 'active',
        b.codeExpiresAt || null,
        b.groupName || 'standard'
      );
    logActivity(req.user.email, 'buyer.create', b.buyerCode);
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  } catch {
    res.status(400).json({ error: 'Could not create buyer. Code or email may already exist.' });
  }
});

app.patch('/api/admin/buyers/:id', authRequired(db), requirePerm('buyers'), (req, res) => {
  const b = db.prepare('SELECT * FROM buyers WHERE id = ?').get(req.params.id);
  if (!b) return res.status(404).json({ error: 'Not found' });
  const n = {
    ...b,
    ...req.body,
    postal_code: req.body?.postalCode ?? req.body?.postal_code ?? b.postal_code
  };
  db.prepare(
    `UPDATE buyers SET name=?, company=?, mobile=?, email=?, address=?, city=?, state=?, country=?, postal_code=?, gst=?, status=?, code_status=?, code_expires_at=?, group_name=? WHERE id=?`
  ).run(
    n.name,
    n.company,
    n.mobile,
    n.email,
    n.address,
    n.city ?? b.city,
    n.state ?? b.state,
    n.country ?? b.country,
    n.postal_code ?? b.postal_code,
    n.gst,
    n.status || b.status,
    n.codeStatus || n.code_status || b.code_status,
    n.codeExpiresAt || n.code_expires_at || b.code_expires_at,
    n.groupName || n.group_name || b.group_name,
    b.id
  );
  res.json({ ok: true });
});

app.post('/api/admin/buyer-codes/generate', authRequired(db), requirePerm('buyers'), (_req, res) => {
  const c = db.prepare('SELECT COUNT(*) AS c FROM buyers').get().c;
  res.json({ buyerCode: `BC-${1000 + c + 1}` });
});

app.post('/api/admin/invoices', authRequired(db), requirePerm('invoices'), (req, res) => {
  const b = req.body || {};
  if (!b.buyerId || !b.invoiceNumber || b.totalAmount == null) return res.status(400).json({ error: 'Missing invoice fields' });
  const info = db
    .prepare(
      `INSERT INTO invoices(invoice_number,buyer_id,order_id,invoice_date,due_date,total_amount,paid_amount,status,notes)
       VALUES (?,?,?,?,?,?,0,'Pending',?)`
    )
    .run(b.invoiceNumber, b.buyerId, b.orderId || null, b.invoiceDate, b.dueDate, b.totalAmount, b.notes || null);
  for (const item of b.items || []) {
    db.prepare('INSERT INTO invoice_items(invoice_id,description,qty,unit_price) VALUES (?,?,?,?)').run(
      info.lastInsertRowid,
      item.description,
      item.qty,
      item.unitPrice
    );
  }
  refreshInvoiceStatus(Number(info.lastInsertRowid));
  const buyer = db.prepare('SELECT * FROM buyers WHERE id = ?').get(b.buyerId);
  const user = db.prepare('SELECT * FROM users WHERE buyer_id = ?').get(b.buyerId);
  notify({
    buyerId: b.buyerId,
    userId: user?.id,
    title: 'New invoice generated',
    body: `${b.invoiceNumber} is now available.`,
    type: 'invoice',
    entityType: 'invoice',
    entityId: Number(info.lastInsertRowid)
  });
  writeMail(buyer?.email, 'New invoice', `${b.invoiceNumber} has been generated.`);
  logActivity(req.user.email, 'invoice.create', b.invoiceNumber);
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.post('/api/admin/invoices/:id/payment', authRequired(db), requirePerm('invoices'), (req, res) => {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
  if (!inv) return res.status(404).json({ error: 'Not found' });
  const amount = Number(req.body.amount);
  if (!(amount > 0)) return res.status(400).json({ error: 'Invalid amount' });
  const receipt = `RCPT-${Date.now().toString().slice(-6)}`;
  db.prepare(
    `INSERT INTO payments(invoice_id,buyer_id,amount,method,paid_at,reference,receipt_number) VALUES (?,?,?,?,datetime('now'),?,?)`
  ).run(inv.id, inv.buyer_id, amount, req.body.method || 'NEFT', req.body.reference || null, receipt);
  db.prepare('UPDATE invoices SET paid_amount = paid_amount + ? WHERE id = ?').run(amount, inv.id);
  refreshInvoiceStatus(inv.id);
  notify({
    buyerId: inv.buyer_id,
    title: 'Payment received',
    body: `₹${amount} posted against ${inv.invoice_number}.`,
    type: 'payment',
    entityType: 'invoice',
    entityId: inv.id
  });
  res.json({ ok: true, receipt });
});

/** A date from an admin form ("YYYY-MM-DD" or a full time) in the database's format, or null when missing or invalid. */
function adminDate(value) {
  if (!value) return null;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 19).replace('T', ' ');
}

app.post('/api/admin/credit-notes', authRequired(db), requirePerm('invoices'), (req, res) => {
  const b = req.body || {};
  const number = String(b.creditNoteNumber || '').trim();
  const amount = Number(b.amount);
  const adjusted = Number(b.adjustedAmount || 0);
  const reason = String(b.reason || '').trim();
  const buyer = db.prepare('SELECT id FROM buyers WHERE id = ?').get(b.buyerId);
  if (!buyer) return res.status(400).json({ error: 'Choose a buyer' });
  if (!number || !reason) return res.status(400).json({ error: 'Credit note number and reason are required' });
  if (!(amount > 0)) return res.status(400).json({ error: 'Enter an amount above zero' });
  if (!(adjusted >= 0 && adjusted <= amount)) return res.status(400).json({ error: 'The adjusted amount must be between zero and the amount' });
  if (b.invoiceId && !db.prepare('SELECT 1 FROM invoices WHERE id = ? AND buyer_id = ?').get(b.invoiceId, buyer.id)) {
    return res.status(400).json({ error: "That invoice is not this buyer's" });
  }
  if (db.prepare('SELECT 1 FROM credit_notes WHERE credit_note_number = ?').get(number)) {
    return res.status(409).json({ error: 'A credit note with this number already exists' });
  }
  const issuedAt = b.issuedAt ? adminDate(b.issuedAt) : adminDate(new Date().toISOString());
  if (!issuedAt) return res.status(400).json({ error: 'Invalid issue date' });
  const id = Number(
    db
      .prepare(
        'INSERT INTO credit_notes(credit_note_number,buyer_id,invoice_id,issued_at,amount,adjusted_amount,reason) VALUES (?,?,?,?,?,?,?)'
      )
      .run(number, buyer.id, b.invoiceId || null, issuedAt, amount, adjusted, reason).lastInsertRowid
  );
  notify({
    buyerId: buyer.id,
    title: 'Credit note issued',
    body: `${number}: ₹${amount} for ${reason}.`,
    type: 'invoice',
    entityType: b.invoiceId ? 'invoice' : null,
    entityId: b.invoiceId || null
  });
  logActivity(req.user.email, 'credit-note.create', number);
  res.json({ ok: true, id });
});

// Records how much of a credit note has been set off against invoices so far.
app.patch('/api/admin/credit-notes/:id', authRequired(db), requirePerm('invoices'), (req, res) => {
  const note = db.prepare('SELECT * FROM credit_notes WHERE id = ?').get(req.params.id);
  if (!note) return res.status(404).json({ error: 'Not found' });
  const adjusted = Number(req.body?.adjustedAmount);
  if (!(adjusted >= 0 && adjusted <= note.amount)) {
    return res.status(400).json({ error: 'The adjusted amount must be between zero and the amount' });
  }
  db.prepare('UPDATE credit_notes SET adjusted_amount = ? WHERE id = ?').run(adjusted, note.id);
  logActivity(req.user.email, 'credit-note.adjust', `${note.credit_note_number}: ${adjusted}`);
  res.json({ ok: true });
});

// Container details for an order's shipment (one per order), created if the order has none yet.
// With a stage (server/containers.js), it also records that step of the journey: when (stageAt, default now),
// where (location) and a note; the shipment's status follows the stage.
app.put('/api/admin/orders/:id/container', authRequired(db), requirePerm('orders'), (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  const text = (value, max = 80) => (value == null ? null : String(value).trim().slice(0, max) || null);
  const containerNumber = text(b.containerNumber, 20)?.toUpperCase();
  if (!containerNumber) return res.status(400).json({ error: 'Container number is required' });
  for (const field of ['shippedAt', 'eta', 'stageAt']) {
    if (b[field] && !adminDate(b[field])) return res.status(400).json({ error: `Invalid ${field}` });
  }
  const weight = b.grossWeightKg == null || b.grossWeightKg === '' ? null : Number(b.grossWeightKg);
  if (weight != null && !(weight >= 0)) return res.status(400).json({ error: 'Invalid grossWeightKg' });
  const stage = b.stage == null ? null : [...containerTracking.STAGES, containerTracking.CANCELLED].find((s) => s.key === b.stage);
  if (b.stage != null && !stage) return res.status(400).json({ error: 'Unknown stage' });
  const stageAt = adminDate(b.stageAt) || new Date().toISOString().slice(0, 19).replace('T', ' ');
  const ship = db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(order.id);
  const values = {
    container_number: containerNumber,
    container_size: text(b.containerSize, 20) ?? ship?.container_size ?? null,
    vessel: text(b.vessel) ?? ship?.vessel ?? null,
    bl_number: text(b.blNumber, 40) ?? ship?.bl_number ?? null,
    port_of_loading: text(b.portOfLoading) ?? ship?.port_of_loading ?? null,
    port_of_discharge: text(b.portOfDischarge) ?? ship?.port_of_discharge ?? null,
    shipped_at: adminDate(b.shippedAt) ?? ship?.shipped_at ?? null,
    expected_delivery: adminDate(b.eta) ?? ship?.expected_delivery ?? null,
    current_status: text(b.status, 40) ?? ship?.current_status ?? 'Booked',
    tracking_number: ship?.tracking_number || containerNumber,
    courier: ship?.courier || 'Sea freight',
    container_type: text(b.containerType, 40) ?? ship?.container_type ?? null,
    booking_number: text(b.bookingNumber, 40) ?? ship?.booking_number ?? null,
    shipping_line: text(b.shippingLine) ?? ship?.shipping_line ?? null,
    voyage_number: text(b.voyageNumber, 20) ?? ship?.voyage_number ?? null,
    current_location: text(b.currentLocation) ?? text(b.location) ?? ship?.current_location ?? null,
    supplier_name: text(b.supplierName) ?? ship?.supplier_name ?? null,
    gross_weight_kg: weight ?? ship?.gross_weight_kg ?? null,
    packages: text(b.packages, 120) ?? ship?.packages ?? null,
    transshipment_port: text(b.transshipmentPort, 160) ?? ship?.transshipment_port ?? null,
    transshipment_loading_date: adminDate(b.transshipmentLoadingDate) ?? ship?.transshipment_loading_date ?? null,
    tracking_url: text(b.trackingUrl, 500) ?? ship?.tracking_url ?? null,
    isf_number: text(b.isfNumber, 160) ?? ship?.isf_number ?? null,
    docs_sent_courier: text(b.docsSentCourier, 200) ?? ship?.docs_sent_courier ?? null,
    docs_sent_mail: text(b.docsSentMail, 200) ?? ship?.docs_sent_mail ?? null,
    bl_surrender: text(b.blSurrender, 120) ?? ship?.bl_surrender ?? null,
    seaway_bl: text(b.seawayBl, 120) ?? ship?.seaway_bl ?? null,
    obl: text(b.obl, 120) ?? ship?.obl ?? null,
    updated_at: new Date().toISOString().slice(0, 19).replace('T', ' ')
  };
  if (stage) {
    values.current_status = stage.status;
    if (stage.key === 'departed' && !values.shipped_at) values.shipped_at = stageAt;
  }
  const columns = Object.keys(values);
  if (ship) {
    db.prepare(`UPDATE shipments SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(values), ship.id);
  } else {
    db.prepare(`INSERT INTO shipments(order_id, ${columns.join(', ')}) VALUES (?, ${columns.map(() => '?').join(', ')})`).run(
      order.id,
      ...Object.values(values)
    );
  }
  if (text(b.poNumber, 40)) db.prepare('UPDATE orders SET po_number = ? WHERE id = ?').run(text(b.poNumber, 40), order.id);
  if (stage) {
    db.prepare('INSERT INTO tracking_events(order_id,status,note,occurred_at,stage,location) VALUES (?,?,?,?,?,?)').run(
      order.id,
      stage.label,
      text(b.note, 300) || stage.label,
      stageAt,
      stage.key,
      text(b.location)
    );
    const orderStatus = { departed: 'In Transit', in_transit: 'In Transit', delivered: 'Delivered', cancelled: 'Cancelled' }[stage.key];
    if (orderStatus) db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(orderStatus, order.id);
  }
  notify({
    buyerId: order.buyer_id,
    title: 'Container shipment updated',
    body: `${order.order_number}: container ${containerNumber} is ${values.current_status}.`,
    type: 'order',
    entityType: 'order',
    entityId: order.id
  });
  logActivity(req.user.email, 'order.container', `${order.order_number}: ${containerNumber} ${values.current_status}`);
  res.json({ ok: true });
});

app.post('/api/admin/orders', authRequired(db), requirePerm('orders'), (req, res) => {
  const b = req.body || {};
  const info = db
    .prepare(
      `INSERT INTO orders(order_number,buyer_id,status,ordered_at,expected_delivery,total_amount) VALUES (?,?,?,?,?,?)`
    )
    .run(b.orderNumber, b.buyerId, b.status || 'Processing', b.orderedAt, b.expectedDelivery || null, b.totalAmount || 0);
  db.prepare("INSERT INTO tracking_events(order_id,status,note,occurred_at) VALUES (?,?,?,datetime('now'))").run(
    info.lastInsertRowid,
    b.status || 'Processing',
    'Order created'
  );
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.patch('/api/admin/orders/:id/status', authRequired(db), requirePerm('orders'), (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Not found' });
  const status = req.body.status;
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, order.id);
  db.prepare("INSERT INTO tracking_events(order_id,status,note,occurred_at) VALUES (?,?,?,datetime('now'))").run(
    order.id,
    status,
    req.body.note || status
  );
  if (req.body.trackingNumber || req.body.courier) {
    const ship = db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(order.id);
    if (ship) {
      db.prepare('UPDATE shipments SET tracking_number=?, courier=?, current_status=?, expected_delivery=? WHERE id=?').run(
        req.body.trackingNumber || ship.tracking_number,
        req.body.courier || ship.courier,
        status,
        req.body.expectedDelivery || ship.expected_delivery,
        ship.id
      );
    } else {
      db.prepare('INSERT INTO shipments(order_id,tracking_number,courier,expected_delivery,current_status) VALUES (?,?,?,?,?)').run(
        order.id,
        req.body.trackingNumber || null,
        req.body.courier || null,
        req.body.expectedDelivery || null,
        status
      );
    }
  }
  notify({
    buyerId: order.buyer_id,
    title: 'Order status updated',
    body: `${order.order_number} is now ${status}.`,
    type: 'order',
    entityType: 'order',
    entityId: order.id
  });
  res.json({ ok: true });
});

app.post('/api/admin/enquiries/:id/respond', authRequired(db), requirePerm('enquiries'), (req, res) => {
  const row = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  db.prepare('INSERT INTO enquiry_messages(enquiry_id,author_role,author_name,body) VALUES (?,?,?,?)').run(
    row.id,
    req.user.role,
    req.user.email,
    req.body.body || ''
  );
  db.prepare(`UPDATE enquiries SET status = ?, assigned_to = ? WHERE id = ?`).run(req.body.status || 'Responded', req.user.id, row.id);
  notify({
    buyerId: row.buyer_id,
    title: 'Enquiry response received',
    body: `A response was added to ${row.reference}.`,
    type: 'enquiry',
    entityType: 'enquiry',
    entityId: row.id
  });
  res.json({ ok: true });
});

app.post('/api/admin/complaints/:id/update', authRequired(db), requirePerm('complaints'), (req, res) => {
  const row = db.prepare('SELECT * FROM complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE complaints SET status = ?, resolution = ?, assigned_to = ? WHERE id = ?').run(
    req.body.status || row.status,
    req.body.resolution != null ? req.body.resolution : row.resolution,
    req.user.id,
    row.id
  );
  db.prepare('INSERT INTO complaint_updates(complaint_id,status,note,author_name) VALUES (?,?,?,?)').run(
    row.id,
    req.body.status || row.status,
    req.body.note || req.body.resolution || 'Updated',
    req.user.email
  );
  notify({
    buyerId: row.buyer_id,
    title: 'Complaint status updated',
    body: `${row.ticket_id} is now ${req.body.status || row.status}.`,
    type: 'complaint',
    entityType: 'complaint',
    entityId: row.id
  });
  res.json({ ok: true });
});

app.post('/api/admin/announcements', authRequired(db), requirePerm('announcements'), (req, res) => {
  const b = req.body || {};
  const info = db
    .prepare(`INSERT INTO announcements(title,description,type,image_url,published,target) VALUES (?,?,?,?,?,?)`)
    .run(b.title, b.description, b.type || 'Update', b.imageUrl || null, b.published === false ? 0 : 1, b.target || 'all');
  for (const id of b.buyerIds || []) {
    db.prepare('INSERT INTO announcement_buyers(announcement_id,buyer_id) VALUES (?,?)').run(info.lastInsertRowid, id);
  }
  const buyers =
    b.target === 'all'
      ? db.prepare('SELECT id FROM buyers WHERE status = ?').all('active')
      : (b.buyerIds || []).map((id) => ({ id }));
  for (const buyer of buyers) {
    notify({
      buyerId: buyer.id,
      title: 'New company announcement',
      body: b.title,
      type: 'announcement',
      entityType: 'announcement',
      entityId: Number(info.lastInsertRowid)
    });
  }
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.patch('/api/admin/announcements/:id', authRequired(db), requirePerm('announcements'), (req, res) => {
  const a = db.prepare('SELECT * FROM announcements WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE announcements SET title=?, description=?, type=?, published=?, target=? WHERE id=?').run(
    req.body.title ?? a.title,
    req.body.description ?? a.description,
    req.body.type ?? a.type,
    req.body.published === false ? 0 : 1,
    req.body.target ?? a.target,
    a.id
  );
  res.json({ ok: true });
});

app.post('/api/admin/notifications', authRequired(db), requirePerm('notifications'), (req, res) => {
  const { title, body, buyerIds, all } = req.body || {};
  if (!title || !body) return res.status(400).json({ error: 'Title and body required' });
  const targets = all ? db.prepare('SELECT id FROM buyers WHERE status = ?').all('active') : (buyerIds || []).map((id) => ({ id }));
  for (const t of targets) {
    notify({ buyerId: t.id, title, body, type: 'manual' });
  }
  res.json({ ok: true, sent: targets.length });
});

app.post('/api/admin/products', authRequired(db), requirePerm('catalog'), (req, res) => {
  const b = req.body || {};
  if (!b.sku || !b.name || !b.categoryId) return res.status(400).json({ error: 'Missing product fields' });
  const info = db
    .prepare(
      `INSERT INTO products(sku,name,description,category_id,subcategory_id,price,mrp,availability,featured,image_url,pack_size)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      b.sku,
      b.name,
      b.description || '',
      b.categoryId,
      b.subcategoryId || null,
      b.price || 0,
      b.mrp || null,
      b.availability || 'In Stock',
      b.featured ? 1 : 0,
      b.imageUrl || '/assets/products/1.svg',
      b.packSize ? String(b.packSize).trim() || null : null
    );
  for (const s of b.specs || []) {
    db.prepare('INSERT INTO product_specs(product_id,spec_key,spec_value) VALUES (?,?,?)').run(info.lastInsertRowid, s.key, s.value);
  }
  assignProductBrands(db, Number(info.lastInsertRowid));
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.patch('/api/admin/products/:id', authRequired(db), requirePerm('catalog'), (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Not found' });
  db.prepare(
    `UPDATE products SET name=?, description=?, price=?, mrp=?, availability=?, featured=?, category_id=?, subcategory_id=?, pack_size=? WHERE id=?`
  ).run(
    req.body.name ?? p.name,
    req.body.description ?? p.description,
    req.body.price ?? p.price,
    req.body.mrp ?? p.mrp,
    req.body.availability ?? p.availability,
    req.body.featured != null ? (req.body.featured ? 1 : 0) : p.featured,
    req.body.categoryId ?? p.category_id,
    // Moving a product to another category clears its old subcategory unless a new one is given.
    req.body.subcategoryId !== undefined
      ? req.body.subcategoryId || null
      : req.body.categoryId != null && Number(req.body.categoryId) !== Number(p.category_id)
        ? null
        : p.subcategory_id,
    req.body.packSize !== undefined ? String(req.body.packSize || '').trim() || null : p.pack_size,
    p.id
  );
  // A new name can mean another brand.
  assignProductBrands(db, p.id);
  res.json({ ok: true });
});

app.post('/api/admin/categories', authRequired(db), requirePerm('catalog'), (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Category name is required' });
  const info = db
    .prepare('INSERT INTO categories(name,parent_id,description,sort_order,image_url) VALUES (?,?,?,?,?)')
    .run(name, b.parentId || null, b.description || null, b.sortOrder != null ? Number(b.sortOrder) : null, b.imageUrl || null);
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.patch('/api/admin/categories/:id', authRequired(db), requirePerm('catalog'), (req, res) => {
  const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Category not found' });
  const b = req.body || {};
  const name = b.name != null ? String(b.name).trim() : c.name;
  if (!name) return res.status(400).json({ error: 'Category name is required' });
  db.prepare('UPDATE categories SET name=?, parent_id=?, description=?, sort_order=?, image_url=? WHERE id=?').run(
    name,
    b.parentId !== undefined ? b.parentId || null : c.parent_id,
    b.description !== undefined ? b.description || null : c.description,
    b.sortOrder !== undefined ? (b.sortOrder == null ? null : Number(b.sortOrder)) : c.sort_order,
    // The category banner: an app asset path (assets/catalog/...) or an uploaded image (/uploads/...).
    b.imageUrl !== undefined ? b.imageUrl || null : c.image_url,
    c.id
  );
  res.json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(c.id) });
});

app.post('/api/admin/campaigns', authRequired(db), requirePerm('sales'), (req, res) => {
  const b = req.body || {};
  const info = db
    .prepare(
      `INSERT INTO campaigns(title,subtitle,banner,kind,starts_at,ends_at,active,featured) VALUES (?,?,?,?,?,?,?,?)`
    )
    .run(b.title, b.subtitle || '', b.banner || 'eos', b.kind || 'seasonal', b.startsAt, b.endsAt, b.active === false ? 0 : 1, b.featured ? 1 : 0);
  for (const pid of b.productIds || []) {
    db.prepare('INSERT INTO campaign_products(campaign_id,product_id) VALUES (?,?)').run(info.lastInsertRowid, pid);
  }
  const buyers = db.prepare('SELECT id FROM buyers WHERE status = ?').all('active');
  for (const buyer of buyers) {
    notify({ buyerId: buyer.id, title: 'New sales campaign', body: b.title, type: 'campaign', entityType: 'campaign', entityId: Number(info.lastInsertRowid) });
  }
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.patch('/api/admin/campaigns/:id', authRequired(db), requirePerm('sales'), (req, res) => {
  const c = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE campaigns SET title=?, subtitle=?, kind=?, starts_at=?, ends_at=?, active=?, featured=? WHERE id=?').run(
    req.body.title ?? c.title,
    req.body.subtitle ?? c.subtitle,
    req.body.kind ?? c.kind,
    req.body.startsAt ?? c.starts_at,
    req.body.endsAt ?? c.ends_at,
    req.body.active != null ? (req.body.active ? 1 : 0) : c.active,
    req.body.featured != null ? (req.body.featured ? 1 : 0) : c.featured,
    c.id
  );
  res.json({ ok: true });
});

app.post('/api/admin/offers', authRequired(db), requirePerm('offers'), (req, res) => {
  const b = req.body || {};
  const info = db
    .prepare(
      `INSERT INTO offers(title,description,discount_type,discount_value,coupon_code,terms,starts_at,ends_at,active,audience,group_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      b.title,
      b.description || '',
      b.discountType || 'percent',
      b.discountValue || 0,
      b.couponCode || null,
      b.terms || '',
      b.startsAt,
      b.endsAt,
      b.active === false ? 0 : 1,
      b.audience || 'all',
      b.groupName || null
    );
  for (const id of b.buyerIds || []) {
    db.prepare('INSERT INTO offer_buyers(offer_id,buyer_id) VALUES (?,?)').run(info.lastInsertRowid, id);
  }
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.get('/api/admin/users', authRequired(db), requirePerm('users'), (_req, res) => {
  const items = db
    .prepare(`SELECT id, app_user_id, email, role, buyer_id, status, created_at FROM users ORDER BY id`)
    .all();
  res.json({ items, roles: Object.keys(ROLE_PERMS) });
});

app.post('/api/admin/users', authRequired(db), (req, res) => {
  if (req.user.role !== 'super_admin' && req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  const b = req.body || {};
  if (!b.email || !b.password || !b.role) return res.status(400).json({ error: 'Missing user fields' });
  if (b.role === 'super_admin' && req.user.role !== 'super_admin') return res.status(403).json({ error: 'Forbidden' });
  const appUserId = nextSeq(db, b.role === 'buyer' ? 'APP' : 'ADM', 'users');
  try {
    const info = db
      .prepare(`INSERT INTO users(app_user_id,email,password_hash,role,buyer_id,status) VALUES (?,?,?,?,?,?)`)
      .run(appUserId, b.email, bcrypt.hashSync(b.password, 10), b.role, b.buyerId || null, b.status || 'active');
    if (b.buyerId) db.prepare(`UPDATE buyers SET registration_status = 'completed' WHERE id = ?`).run(b.buyerId);
    res.json({ ok: true, id: Number(info.lastInsertRowid), appUserId });
  } catch {
    res.status(400).json({ error: 'That email is already in use, or that buyer already has an account' });
  }
});

app.patch('/api/admin/users/:id', authRequired(db), (req, res) => {
  if (req.user.role !== 'super_admin' && req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE users SET role = ?, status = ? WHERE id = ?').run(req.body.role || u.role, req.body.status || u.status, u.id);
  res.json({ ok: true });
});

app.get('/api/admin/settings', authRequired(db), (req, res) => {
  if (req.user.role !== 'super_admin') return res.status(403).json({ error: 'Only Super Admin can manage settings' });
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  rows.forEach((r) => (map[r.key] = r.value));
  res.json({ settings: map });
});

app.patch('/api/admin/settings', authRequired(db), (req, res) => {
  if (req.user.role !== 'super_admin') return res.status(403).json({ error: 'Only Super Admin can manage settings' });
  for (const [k, v] of Object.entries(req.body || {})) setSetting(db, k, v);
  res.json({ ok: true });
});

app.get('/api/admin/reports/:type', authRequired(db), requirePerm('reports'), (req, res) => {
  const type = req.params.type;
  let items = [];
  if (type === 'buyers') items = db.prepare('SELECT buyer_code,name,company,status,group_name FROM buyers').all();
  else if (type === 'invoices') items = db.prepare('SELECT invoice_number,buyer_id,total_amount,paid_amount,status,due_date FROM invoices').all();
  else if (type === 'payments') items = db.prepare('SELECT receipt_number,invoice_id,amount,method,paid_at FROM payments').all();
  else if (type === 'orders') items = db.prepare('SELECT order_number,buyer_id,status,total_amount,ordered_at FROM orders').all();
  else if (type === 'enquiries') items = db.prepare('SELECT reference,buyer_id,category,status,created_at FROM enquiries').all();
  else if (type === 'complaints') items = db.prepare('SELECT ticket_id,buyer_id,category,status,created_at FROM complaints').all();
  else if (type === 'activity') items = db.prepare('SELECT actor,action,detail,created_at FROM activities ORDER BY id DESC LIMIT 200').all();
  else return res.status(404).json({ error: 'Unknown report' });
  res.json({ items });
});

// ── Guest user registration & login (public) ──────────────────────────────────

app.post('/api/public/guest/register', (req, res) => {
  const { full_name, email, mobile, company } = req.body || {};
  if (!full_name || !email || !mobile || !company) {
    return res.status(400).json({ error: 'All fields are required: full_name, email, mobile, company' });
  }
  const trimmed = {
    full_name: full_name.trim(),
    email: email.trim().toLowerCase(),
    mobile: mobile.trim(),
    company: company.trim()
  };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed.email)) {
    return res.status(400).json({ error: 'Invalid email address' });
  }
  if (!/^\+?[\d\s\-()]{7,20}$/.test(trimmed.mobile)) {
    return res.status(400).json({ error: 'Invalid mobile number' });
  }

  const existingByEmail = db.prepare('SELECT id, mobile FROM guest_users WHERE email = ?').get(trimmed.email);
  const existingByMobile = db.prepare('SELECT id, email FROM guest_users WHERE mobile = ?').get(trimmed.mobile);
  if (existingByEmail || existingByMobile) {
    return res.status(409).json({ error: 'An account with this email or mobile number already exists. Please log in instead.' });
  }

  const guest_id = 'G-' + crypto.randomUUID().slice(0, 8).toUpperCase();
  db.prepare(
    `INSERT INTO guest_users (guest_id, full_name, email, mobile, company) VALUES (?, ?, ?, ?, ?)`
  ).run(guest_id, trimmed.full_name, trimmed.email, trimmed.mobile, trimmed.company);

  const guest = db.prepare('SELECT * FROM guest_users WHERE guest_id = ?').get(guest_id);
  const jwt = require('jsonwebtoken');
  const token = jwt.sign(
    { guestId: guest.id, guestUuid: guest.guest_id, role: 'guest', email: guest.email },
    serverSecret(),
    { expiresIn: `${TOKEN_HOURS}h` }
  );
  res.json({
    token,
    guest: { id: guest.id, guest_id: guest.guest_id, full_name: guest.full_name, email: guest.email, mobile: guest.mobile, company: guest.company }
  });
});

app.post('/api/public/guest/login', (req, res) => {
  const { identifier } = req.body || {};
  if (!identifier || !identifier.trim()) {
    return res.status(400).json({ error: 'Please provide your email or mobile number' });
  }
  const val = identifier.trim().toLowerCase();
  const guest = db.prepare('SELECT * FROM guest_users WHERE LOWER(email) = ? OR mobile = ?').get(val, identifier.trim());
  if (!guest) {
    return res.status(404).json({ error: 'No guest account found. Please register first.' });
  }
  if (guest.status !== 'active') {
    return res.status(403).json({ error: 'Your account has been deactivated. Please contact support.' });
  }
  db.prepare(`UPDATE guest_users SET last_login_at = datetime('now') WHERE id = ?`).run(guest.id);

  const jwt = require('jsonwebtoken');
  const token = jwt.sign(
    { guestId: guest.id, guestUuid: guest.guest_id, role: 'guest', email: guest.email },
    serverSecret(),
    { expiresIn: `${TOKEN_HOURS}h` }
  );
  res.json({
    token,
    guest: { id: guest.id, guest_id: guest.guest_id, full_name: guest.full_name, email: guest.email, mobile: guest.mobile, company: guest.company }
  });
});

// ── Admin guest-user management ────────────────────────────────────────────────

app.get('/api/admin/guest-users', authRequired(db), requirePerm('buyers'), (req, res) => {
  const { q, status } = req.query;
  let sql = 'SELECT * FROM guest_users WHERE 1=1';
  const params = [];
  if (status) { sql += ' AND status = ?'; params.push(status); }
  if (q) {
    sql += ' AND (full_name LIKE ? OR email LIKE ? OR mobile LIKE ? OR company LIKE ? OR guest_id LIKE ?)';
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }
  sql += ' ORDER BY id DESC';
  res.json({ items: db.prepare(sql).all(...params) });
});

app.get('/api/admin/guest-users/:id', authRequired(db), requirePerm('buyers'), (req, res) => {
  const guest = db.prepare('SELECT * FROM guest_users WHERE id = ?').get(req.params.id);
  if (!guest) return res.status(404).json({ error: 'Guest not found' });
  res.json(guest);
});

app.patch('/api/admin/guest-users/:id', authRequired(db), requirePerm('buyers'), (req, res) => {
  const guest = db.prepare('SELECT * FROM guest_users WHERE id = ?').get(req.params.id);
  if (!guest) return res.status(404).json({ error: 'Guest not found' });

  const allowed = ['full_name', 'email', 'mobile', 'company', 'status'];
  const updates = [];
  const vals = [];
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      let v = req.body[key];
      if (key === 'email') {
        v = v.trim().toLowerCase();
        const dup = db.prepare('SELECT id FROM guest_users WHERE email = ? AND id != ?').get(v, guest.id);
        if (dup) return res.status(409).json({ error: 'Email already in use by another guest' });
      }
      if (key === 'mobile') {
        v = v.trim();
        const dup = db.prepare('SELECT id FROM guest_users WHERE mobile = ? AND id != ?').get(v, guest.id);
        if (dup) return res.status(409).json({ error: 'Mobile already in use by another guest' });
      }
      updates.push(`${key} = ?`);
      vals.push(v);
    }
  }
  if (!updates.length) return res.status(400).json({ error: 'No fields to update' });
  vals.push(guest.id);
  db.prepare(`UPDATE guest_users SET ${updates.join(', ')} WHERE id = ?`).run(...vals);
  res.json(db.prepare('SELECT * FROM guest_users WHERE id = ?').get(guest.id));
});

app.delete('/api/admin/guest-users/:id', authRequired(db), requirePerm('buyers'), (req, res) => {
  const guest = db.prepare('SELECT * FROM guest_users WHERE id = ?').get(req.params.id);
  if (!guest) return res.status(404).json({ error: 'Guest not found' });
  db.prepare('DELETE FROM guest_users WHERE id = ?').run(guest.id);
  res.json({ ok: true });
});

registerUpdateRoutes(app, db, {
  authRequired,
  requirePerm,
  logActivity,
  uploadDir,
  dataDir: require('./db').dataDir
});

// ---- Privacy Policy, Terms of Use and account deletion ----

/** The contact details the policies give (Admin Panel settings) and the server's web address (PUBLIC_URL). */
function legalContext() {
  return {
    email: getSetting(db, 'supportEmail', ''),
    phone: getSetting(db, 'supportPhone', ''),
    publicUrl: String(process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '')
  };
}

// The app's Privacy policy and Terms screens, for anyone (guests too).
app.get('/api/legal/:kind', (req, res) => {
  const doc = legalDocument(req.params.kind, legalContext());
  if (!doc) return res.status(404).json({ error: 'Not found' });
  res.json(doc);
});

/** A public web page: nothing on it loads from elsewhere, and other sites cannot frame it. */
function sendWebPage(res, html, status = 200) {
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).type('html').send(html);
}

// Public web pages for Google Play and anyone without the app (nginx sends these addresses to the API).
app.get('/privacy', (_req, res) => sendWebPage(res, legalPage(legalDocument('privacy', legalContext()))));
app.get('/terms', (_req, res) => sendWebPage(res, legalPage(legalDocument('terms', legalContext()))));
app.get('/delete-account', (_req, res) => sendWebPage(res, deletionPage(legalContext())));

/**
 * Deletes a buyer's app account and what the app keeps about its use: sign-ins, fingerprint and PIN sign-in,
 * profile photo, preferences, notifications, recently viewed products and pending codes. The buyer's record and
 * trade records (orders, invoices, payments, enquiries, complaints, containers) are Krishna Overseas's business
 * records and stay; the Buyer Code can be registered again.
 */
function deleteBuyerAccount(user, where) {
  const buyer = db.prepare('SELECT buyer_code FROM buyers WHERE id = ?').get(user.buyer_id);
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM fingerprint_devices WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM notifications WHERE user_id = ? OR buyer_id = ?').run(user.id, user.buyer_id);
    db.prepare('DELETE FROM recently_viewed WHERE buyer_id = ?').run(user.buyer_id);
    db.prepare('DELETE FROM otps WHERE lower(email) = lower(?)').run(user.email);
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    db.prepare(`UPDATE buyers SET registration_status = 'pending' WHERE id = ?`).run(user.buyer_id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  removeAvatarFile(user.avatar_path);
  logActivity('system', 'account_deleted', `${buyer?.buyer_code || 'Buyer'}: app account ${user.app_user_id} deleted by the buyer ${where}`);
}

// Profile > Delete account: a buyer deletes their own app account, confirming with their password.
app.post('/api/account/delete', authRequired(db), (req, res) => {
  const user = userById(req.user.id);
  if (user.role !== 'buyer') return res.status(403).json({ error: 'Staff accounts are removed by a Super Admin in the Admin Panel.' });
  const password = String(req.body?.password || '');
  if (!password) return res.status(400).json({ error: 'Enter your password' });
  const limits = signInLimits(req, user, user.email);
  const wait = wrongTryWait(limits);
  if (wait) return tooManyTries(res, wait);
  // 400, not 401: the app signs out on a 401.
  if (!passwordMatches(user, password)) {
    countWrongTry(limits);
    return res.status(400).json({ error: 'Wrong password' });
  }
  deleteBuyerAccount(user, 'in the app');
  res.json({ ok: true });
});

// The web page's form (/delete-account): the Buyer ID or email and password, for someone without the app.
app.post('/delete-account', express.urlencoded({ extended: false, limit: '4kb' }), (req, res) => {
  const identifier = String(req.body?.identifier || '').trim().slice(0, 200);
  const password = String(req.body?.password || '');
  const show = (status, state) => sendWebPage(res, deletionPage(legalContext(), { identifier, ...state }), status);
  if (!identifier || !password) return show(400, { error: 'Enter your Buyer ID or email, and your password.' });
  if (req.body?.confirm !== 'yes') return show(400, { error: 'Tick the box to confirm that you want to delete your account.' });
  const user = findUserForLogin(identifier);
  const limits = signInLimits(req, user, identifier);
  const wait = wrongTryWait(limits);
  if (wait) return show(429, { error: `Too many wrong tries. Please wait ${wait} minute${wait === 1 ? '' : 's'} and try again.` });
  if (!passwordMatches(user, password)) {
    countWrongTry(limits);
    return show(401, { error: 'The Buyer ID, email or password is not right.' });
  }
  if (user.role !== 'buyer') return show(403, { error: 'This is a staff account. A Super Admin removes staff accounts in the Admin Panel.' });
  deleteBuyerAccount(user, 'on the web');
  show(200, { done: true, identifier: '' });
});

// Serve the built web/PWA app (server/public) from the same origin when present.
// Guarded with fs.existsSync so the offline-api bundle (which has no server/public files) is unaffected.
const pwaDir = path.join(__dirname, 'public');
const pwaIndex = path.join(pwaDir, 'index.html');
if (typeof express.static === 'function' && fs.existsSync(pwaIndex)) {
  const NO_CACHE_FILES = new Set(['index.html', 'sw.js', 'manifest.webmanifest', 'version.json']);
  app.use(
    express.static(pwaDir, {
      index: 'index.html',
      setHeaders(res, filePath) {
        const name = path.basename(filePath);
        if (NO_CACHE_FILES.has(name)) {
          res.setHeader('Cache-Control', 'no-cache');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=604800');
        }
      }
    })
  );
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const p = req.path || '';
    if (
      p.startsWith('/api/') ||
      p.startsWith('/uploads/') ||
      p.startsWith('/download/') ||
      p === '/privacy' ||
      p === '/terms' ||
      p === '/delete-account' ||
      path.extname(p)
    ) {
      return next();
    }
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(pwaIndex);
  });
}

app.use((err, _req, res, _next) => {
  res.status(400).json({ error: err.message || 'Request failed' });
});

module.exports = { app, db, PORT };

if (!globalThis.__KKONNECT_DEFER_LISTEN__) {
  if (process.argv.includes('--seed-only')) {
    console.log('Database ready at', require('./db').dbPath);
    process.exit(0);
  }

  app.listen(PORT, () => {
    console.log(`KKonnect API http://127.0.0.1:${PORT}`);
  });
}
