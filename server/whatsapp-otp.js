'use strict';

const crypto = require('crypto');

const DEFAULT_API_URL = 'https://api.kriscelwa.online/api/v1';
const DEFAULT_LANGUAGE = 'en_US';
const DEFAULT_VALIDITY_MINUTES = 5;
const DEFAULT_COOLDOWN_SECONDS = 60;
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_MAX_PER_HOUR = 5;

const KRISCELWA_ERROR_MESSAGES = {
  INVALID_PHONE: 'Enter a valid WhatsApp mobile number with country code.',
  TEMPLATE_NOT_FOUND: 'WhatsApp OTP template is not configured properly on the server.',
  TEMPLATE_NOT_APPROVED: 'WhatsApp OTP template is pending approval.',
  INVALID_TEMPLATE_CATEGORY: 'WhatsApp OTP template must use the AUTHENTICATION category.',
  INSUFFICIENT_BALANCE: 'WhatsApp OTP service is temporarily unavailable. Please try another login method.',
  PHONE_AMBIGUOUS: 'WhatsApp sender configuration requires a phone number ID.',
  UNAUTHORIZED: 'WhatsApp OTP service authentication failed.',
  OTP_SEND_FAILED: 'Could not send the WhatsApp OTP. Please try again in a moment.'
};

class KriscelWaError extends Error {
  constructor(code, message, status = 502) {
    super(message);
    this.name = 'KriscelWaError';
    this.code = code;
    this.status = status;
  }
}

function httpError(status, message, payload) {
  const err = new Error(message);
  err.status = status;
  if (payload) err.payload = payload;
  return err;
}

/** Generates a 6-digit numeric OTP using a CSPRNG. Never log or return the plain value. */
function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Normalizes a phone number to strict E.164 format (+ followed by 10–15 digits).
 * Accepts "+91 98765 43210", "9876543210" (uses defaultCountryCode), or "919876543210".
 */
function normalizePhoneE164(raw, defaultCountryCode = '+91') {
  const cleaned = String(raw || '').trim().replace(/[\s\-().]/g, '');
  if (!cleaned) {
    throw new KriscelWaError('INVALID_PHONE', KRISCELWA_ERROR_MESSAGES.INVALID_PHONE, 400);
  }
  const cc = String(defaultCountryCode || '+91').trim().replace(/[^\d+]/g, '');
  const normalizedCc = cc.startsWith('+') ? cc : `+${cc}`;

  let candidate = cleaned;
  if (!candidate.startsWith('+')) {
    if (!/^\d+$/.test(candidate)) {
      throw new KriscelWaError('INVALID_PHONE', KRISCELWA_ERROR_MESSAGES.INVALID_PHONE, 400);
    }
    if (candidate.length === 10) {
      candidate = `${normalizedCc}${candidate}`;
    } else if (candidate.length >= 11 && candidate.length <= 15) {
      candidate = `+${candidate}`;
    } else {
      throw new KriscelWaError('INVALID_PHONE', KRISCELWA_ERROR_MESSAGES.INVALID_PHONE, 400);
    }
  }

  if (!/^\+[1-9]\d{9,14}$/.test(candidate)) {
    throw new KriscelWaError('INVALID_PHONE', KRISCELWA_ERROR_MESSAGES.INVALID_PHONE, 400);
  }
  return candidate;
}

/** Masks a normalized E.164 phone number for UI display (e.g. "+91••••••3210"). */
function maskPhoneE164(phone) {
  const p = String(phone || '');
  if (p.length <= 6) return p;
  const ccMatch = p.match(/^(\+\d{1,3})/);
  const prefix = ccMatch ? ccMatch[1] : p.slice(0, 3);
  const tail = p.slice(-4);
  const maskedLen = Math.max(4, p.length - prefix.length - tail.length);
  return `${prefix}${'•'.repeat(maskedLen)}${tail}`;
}

/** Returns a keyed HMAC-SHA256 hex digest bound to the normalized phone number and OTP. */
function hashOtp(phone, otp, secret) {
  if (!secret) throw new Error('OTP hashing secret is required');
  const keyPhone = String(phone || '').trim();
  return crypto
    .createHmac('sha256', secret)
    .update(`wa-otp:${keyPhone}:${String(otp || '')}`)
    .digest('hex');
}

/** Constant-time verification of a plain OTP against its stored HMAC-SHA256 hex digest. */
function verifyOtpHash(phone, otp, expectedHash, secret) {
  if (typeof expectedHash !== 'string' || !/^[0-9a-f]{64}$/i.test(expectedHash)) return false;
  if (typeof otp !== 'string' && typeof otp !== 'number') return false;
  const givenHex = hashOtp(phone, String(otp), secret);
  const givenBuf = Buffer.from(givenHex, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (givenBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(givenBuf, expectedBuf);
}

/** True when Kriscel WA server environment variables are configured. */
function kriscelWaConfigured(env = process.env) {
  return Boolean(String(env.KRISCELWA_API_KEY || '').trim() && String(env.KRISCELWA_OTP_TEMPLATE || '').trim());
}

/**
 * Sends a WhatsApp OTP via the Kriscel WA API from the server only.
 * Never logs or returns the plain OTP or API key.
 */
async function sendWhatsAppOtp(phone, otp, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  if (typeof options.sender === 'function') {
    return options.sender(phone, otp, options);
  }
  if (env.NODE_ENV !== 'production' && typeof globalThis.__KKONNECT_WHATSAPP_SENDER__ === 'function') {
    return globalThis.__KKONNECT_WHATSAPP_SENDER__(phone, otp, options);
  }

  const normalizedPhone = normalizePhoneE164(phone, options.defaultCountryCode || '+91');
  const code = String(otp || '').trim();
  if (!/^[A-Za-z0-9]{4,8}$/.test(code)) {
    throw new KriscelWaError('INVALID_OTP', 'OTP must be 4 to 8 alphanumeric characters.', 400);
  }

  const apiUrl = String(env.KRISCELWA_API_URL || DEFAULT_API_URL).trim().replace(/\/+$/, '');
  const apiKey = String(env.KRISCELWA_API_KEY || '').trim();
  const templateName = String(options.templateName || env.KRISCELWA_OTP_TEMPLATE || '').trim();
  const language = String(options.language || env.KRISCELWA_OTP_LANGUAGE || DEFAULT_LANGUAGE).trim() || DEFAULT_LANGUAGE;
  const phoneNumberId = String(options.phoneNumberId || env.KRISCELWA_PHONE_NUMBER_ID || '').trim();

  if (!apiKey || !templateName) {
    throw new KriscelWaError(
      'NOT_CONFIGURED',
      'WhatsApp OTP is not configured on this server. Please log in with Password, PIN, or Fingerprint.',
      503
    );
  }

  const payload = {
    phone: normalizedPhone,
    otp: code,
    templateName,
    language
  };
  if (phoneNumberId) payload.phoneNumberId = phoneNumberId;
  if (typeof options.includeButton === 'boolean') payload.includeButton = options.includeButton;

  let res;
  try {
    res = await fetchImpl(`${apiUrl}/otp/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': apiKey
      },
      body: JSON.stringify(payload)
    });
  } catch {
    throw new KriscelWaError('OTP_SEND_FAILED', KRISCELWA_ERROR_MESSAGES.OTP_SEND_FAILED, 502);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || !data || data.success !== true) {
    const rawCode = String(data?.error?.code || 'OTP_SEND_FAILED');
    const safeCode = KRISCELWA_ERROR_MESSAGES[rawCode] ? rawCode : 'OTP_SEND_FAILED';
    const status = res.status >= 400 && res.status < 500 ? (safeCode === 'UNAUTHORIZED' || safeCode === 'INSUFFICIENT_BALANCE' ? 503 : res.status) : 502;
    const message = KRISCELWA_ERROR_MESSAGES[safeCode];
    // Log only the error code, never the OTP, API key, or raw body.
    console.error(`[whatsapp-otp] Kriscel WA send failed: code=${rawCode} http=${res.status}`);
    throw new KriscelWaError(safeCode, message, status);
  }

  return {
    messageId: data.data?.messageId || null,
    metaMessageId: data.data?.metaMessageId || null,
    status: data.data?.status || 'SENT',
    to: normalizedPhone
  };
}

function toSqlTimestamp(ms) {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

function fromSqlTimestamp(ts) {
  if (!ts) return 0;
  return new Date(`${String(ts).replace(' ', 'T')}Z`).getTime();
}

/**
 * Creates a reusable WhatsApp OTP challenge manager backed by SQLite.
 * Handles CSPRNG generation, HMAC-SHA256 hashing, 5-min expiry, 60s resend cooldown,
 * hourly per-phone & per-IP limits, max 5 wrong attempts, single-use consumption,
 * and automatic cleanup on provider failure.
 */
function createWhatsAppOtpService({
  db,
  getSecret,
  sendOtpFn = sendWhatsAppOtp,
  nowFn = () => Date.now(),
  settingsFn = () => ({})
}) {
  function cfg() {
    const s = settingsFn() || {};
    return {
      validityMinutes: Number(s.validityMinutes || DEFAULT_VALIDITY_MINUTES),
      resendCooldown: Number(s.resendCooldown || DEFAULT_COOLDOWN_SECONDS),
      maxAttempts: Number(s.maxAttempts || DEFAULT_MAX_ATTEMPTS),
      maxPerHour: Number(s.maxPerHour || DEFAULT_MAX_PER_HOUR)
    };
  }

  async function requestOtp({ rawPhone, defaultCountryCode = '+91', ip = '' }) {
    const phone = normalizePhoneE164(rawPhone, defaultCountryCode);
    const settings = cfg();
    const nowMs = nowFn();
    const nowSql = toSqlTimestamp(nowMs);
    const hourAgoSql = toSqlTimestamp(nowMs - 60 * 60 * 1000);

    // Resend cooldown per phone.
    const latest = db
      .prepare('SELECT id, created_at, consumed_at FROM whatsapp_otps WHERE phone = ? ORDER BY id DESC LIMIT 1')
      .get(phone);
    if (latest && !latest.consumed_at) {
      const elapsedSec = (nowMs - fromSqlTimestamp(latest.created_at)) / 1000;
      if (elapsedSec < settings.resendCooldown) {
        const wait = Math.max(1, Math.ceil(settings.resendCooldown - elapsedSec));
        throw httpError(429, `Please wait ${wait}s before requesting another OTP.`, { retryAfter: wait });
      }
    }

    // Hourly send cap per phone.
    const phoneSent = db
      .prepare('SELECT COUNT(*) AS c FROM whatsapp_otps WHERE phone = ? AND created_at >= ?')
      .get(phone, hourAgoSql).c;
    if (phoneSent >= settings.maxPerHour) {
      throw httpError(429, 'Too many OTP requests for this number. Please try again in an hour.');
    }

    // Hourly send cap per IP.
    const cleanIp = String(ip || '').trim();
    if (cleanIp) {
      const ipSent = db
        .prepare('SELECT COUNT(*) AS c FROM whatsapp_otps WHERE ip_address = ? AND created_at >= ?')
        .get(cleanIp, hourAgoSql).c;
      if (ipSent >= settings.maxPerHour) {
        throw httpError(429, 'Too many OTP requests from this device. Please try again in an hour.');
      }
    }

    const otp = generateOtp();
    const otpHash = hashOtp(phone, otp, getSecret());
    const expiresAtSql = toSqlTimestamp(nowMs + settings.validityMinutes * 60 * 1000);

    // Invalidate any earlier unconsumed OTPs for this phone.
    db.prepare('UPDATE whatsapp_otps SET consumed_at = ? WHERE phone = ? AND consumed_at IS NULL').run(nowSql, phone);

    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO whatsapp_otps(phone, otp_hash, expires_at, attempts, max_attempts, ip_address, created_at)
         VALUES (?, ?, ?, 0, ?, ?, ?)`
      )
      .run(phone, otpHash, expiresAtSql, settings.maxAttempts, cleanIp || null, nowSql);

    try {
      await sendOtpFn(phone, otp);
    } catch (err) {
      // Remove the pending OTP if Kriscel WA delivery failed so it cannot be used or block retries.
      db.prepare('DELETE FROM whatsapp_otps WHERE id = ?').run(lastInsertRowid);
      throw err;
    }

    return {
      ok: true,
      maskedPhone: maskPhoneE164(phone),
      expiresIn: settings.validityMinutes * 60,
      resendIn: settings.resendCooldown
    };
  }

  function verifyOtp({ rawPhone, defaultCountryCode = '+91', otp }) {
    const phone = normalizePhoneE164(rawPhone, defaultCountryCode);
    const code = String(otp ?? '').trim();
    if (!/^\d{6}$/.test(code)) {
      throw httpError(400, 'Enter the 6-digit OTP.');
    }

    const nowMs = nowFn();
    const nowSql = toSqlTimestamp(nowMs);
    const row = db
      .prepare('SELECT * FROM whatsapp_otps WHERE phone = ? AND consumed_at IS NULL ORDER BY id DESC LIMIT 1')
      .get(phone);
    if (!row) {
      throw httpError(400, 'No active OTP found. Please request a new code.');
    }

    if (fromSqlTimestamp(row.expires_at) <= nowMs) {
      db.prepare('UPDATE whatsapp_otps SET consumed_at = ? WHERE id = ?').run(nowSql, row.id);
      throw httpError(400, 'This OTP has expired. Please request a new one.');
    }

    if (row.attempts >= row.max_attempts) {
      db.prepare('UPDATE whatsapp_otps SET consumed_at = ? WHERE id = ?').run(nowSql, row.id);
      throw httpError(429, 'Too many incorrect attempts. Please request a new OTP.');
    }

    if (!verifyOtpHash(phone, code, row.otp_hash, getSecret())) {
      const nextAttempts = row.attempts + 1;
      const left = row.max_attempts - nextAttempts;
      if (left <= 0) {
        db.prepare('UPDATE whatsapp_otps SET attempts = ?, consumed_at = ? WHERE id = ?').run(nextAttempts, nowSql, row.id);
        throw httpError(429, 'Too many incorrect attempts. Please request a new OTP.');
      }
      db.prepare('UPDATE whatsapp_otps SET attempts = ? WHERE id = ?').run(nextAttempts, row.id);
      throw httpError(400, `Incorrect OTP. ${left} ${left === 1 ? 'attempt' : 'attempts'} remaining.`);
    }

    // Single-use atomic consumption.
    const update = db
      .prepare('UPDATE whatsapp_otps SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL')
      .run(nowSql, row.id);
    if (!update.changes) {
      throw httpError(400, 'This OTP has already been used. Please request a new one.');
    }

    return { ok: true, phone };
  }

  return { requestOtp, verifyOtp };
}

module.exports = {
  KriscelWaError,
  generateOtp,
  normalizePhoneE164,
  maskPhoneE164,
  hashOtp,
  verifyOtpHash,
  kriscelWaConfigured,
  sendWhatsAppOtp,
  createWhatsAppOtpService
};
