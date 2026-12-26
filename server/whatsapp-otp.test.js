'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const {
  generateOtp,
  normalizePhoneE164,
  maskPhoneE164,
  hashOtp,
  verifyOtpHash,
  sendWhatsAppOtp,
  createWhatsAppOtpService,
  KriscelWaError
} = require('./whatsapp-otp');

const TEST_SECRET = 'unit-test-hmac-secret-never-used-in-prod';

function makeTestDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE whatsapp_otps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      consumed_at TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return db;
}

test('generateOtp produces a 6-digit numeric CSPRNG string', () => {
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const code = generateOtp();
    assert.match(code, /^\d{6}$/);
    seen.add(code);
  }
  assert.ok(seen.size > 30, 'expected high uniqueness across 40 generated OTPs');
});

test('normalizePhoneE164 handles valid and invalid phone inputs', () => {
  assert.equal(normalizePhoneE164('+91 98765 43210'), '+919876543210');
  assert.equal(normalizePhoneE164('9876543210'), '+919876543210');
  assert.equal(normalizePhoneE164('9876543210', '+971'), '+9719876543210');
  assert.equal(normalizePhoneE164('971501234567'), '+971501234567');
  assert.equal(normalizePhoneE164('+(44) 7911-123456'), '+447911123456');
  assert.throws(() => normalizePhoneE164('12345'), (e) => e instanceof KriscelWaError && e.code === 'INVALID_PHONE');
  assert.throws(() => normalizePhoneE164('abc1234567'), (e) => e instanceof KriscelWaError && e.code === 'INVALID_PHONE');
  assert.throws(() => normalizePhoneE164('+0123456789'), (e) => e instanceof KriscelWaError && e.code === 'INVALID_PHONE');
  assert.throws(() => normalizePhoneE164('+1234567890123456'), (e) => e instanceof KriscelWaError && e.code === 'INVALID_PHONE');
});

test('maskPhoneE164 hides middle digits', () => {
  const masked = maskPhoneE164('+919876543210');
  assert.ok(masked.startsWith('+91'));
  assert.ok(masked.endsWith('3210'));
  assert.ok(masked.includes('•'));
  assert.ok(!masked.includes('987654'));
});

test('hashOtp and verifyOtpHash use keyed HMAC-SHA256 and timing-safe checks', () => {
  const h = hashOtp('+919876543210', '482913', TEST_SECRET);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.notEqual(h, '482913');
  assert.equal(verifyOtpHash('+919876543210', '482913', h, TEST_SECRET), true);
  assert.equal(verifyOtpHash('+919876543210', '482914', h, TEST_SECRET), false);
  assert.equal(verifyOtpHash('+919876543211', '482913', h, TEST_SECRET), false);
  assert.equal(verifyOtpHash('+919876543210', '482913', 'short', TEST_SECRET), false);
  assert.equal(verifyOtpHash('+919876543210', '482913', 'z'.repeat(64), TEST_SECRET), false);
});

test('sendWhatsAppOtp sends exact Kriscel WA payload and headers', async () => {
  let captured = null;
  const result = await sendWhatsAppOtp('+919876543210', '482913', {
    env: {
      KRISCELWA_API_URL: 'https://api.kriscelwa.online/api/v1/',
      KRISCELWA_API_KEY: 'wa_test_secret_key',
      KRISCELWA_OTP_TEMPLATE: 'login_otp_auth',
      KRISCELWA_OTP_LANGUAGE: 'en_US',
      KRISCELWA_PHONE_NUMBER_ID: '1234567890'
    },
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: { messageId: 'msg-1', metaMessageId: 'wamid.123', status: 'SENT', to: '+919876543210' }
        })
      };
    }
  });
  assert.equal(captured.url, 'https://api.kriscelwa.online/api/v1/otp/send');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers['X-API-Key'], 'wa_test_secret_key');
  assert.deepEqual(JSON.parse(captured.init.body), {
    phone: '+919876543210',
    otp: '482913',
    templateName: 'login_otp_auth',
    language: 'en_US',
    phoneNumberId: '1234567890'
  });
  assert.equal(result.metaMessageId, 'wamid.123');
});

test('sendWhatsAppOtp maps Kriscel WA errors without leaking API key or OTP', async () => {
  const errorCodes = [
    'INVALID_PHONE',
    'TEMPLATE_NOT_FOUND',
    'TEMPLATE_NOT_APPROVED',
    'INVALID_TEMPLATE_CATEGORY',
    'INSUFFICIENT_BALANCE',
    'PHONE_AMBIGUOUS',
    'UNAUTHORIZED',
    'OTP_SEND_FAILED'
  ];
  const secretKey = 'wa_super_secret_never_leak';
  const otp = '654321';
  for (const code of errorCodes) {
    await assert.rejects(
      () =>
        sendWhatsAppOtp('+919876543210', otp, {
          env: {
            KRISCELWA_API_KEY: secretKey,
            KRISCELWA_OTP_TEMPLATE: 'login_otp'
          },
          fetchImpl: async () => ({
            ok: false,
            status: code === 'UNAUTHORIZED' ? 401 : 400,
            json: async () => ({ success: false, error: { code, message: `raw ${secretKey} ${otp}` } })
          })
        }),
      (err) => {
        assert.ok(err instanceof KriscelWaError);
        assert.equal(err.code, code);
        assert.ok(!err.message.includes(secretKey));
        assert.ok(!err.message.includes(otp));
        return true;
      }
    );
  }
});

test('service enforces single-use verification and never exposes plain OTP', async () => {
  const db = makeTestDb();
  let now = Date.parse('2026-12-26T06:00:00Z');
  let sentOtp = '';
  const service = createWhatsAppOtpService({
    db,
    getSecret: () => TEST_SECRET,
    nowFn: () => now,
    sendOtpFn: async (_phone, otp) => {
      sentOtp = otp;
    }
  });

  const res = await service.requestOtp({ rawPhone: '9876543210', ip: '10.0.0.1' });
  assert.equal(res.ok, true);
  assert.equal('otp' in res, false);
  assert.ok(!JSON.stringify(res).includes(sentOtp));

  const row = db.prepare('SELECT otp_hash FROM whatsapp_otps').get();
  assert.notEqual(row.otp_hash, sentOtp);

  const verified = service.verifyOtp({ rawPhone: '+919876543210', otp: sentOtp });
  assert.equal(verified.phone, '+919876543210');

  // Replay fails because the OTP is single-use.
  assert.throws(() => service.verifyOtp({ rawPhone: '+919876543210', otp: sentOtp }), (e) => e.status === 400);
});

test('service enforces 5-minute expiry', async () => {
  const db = makeTestDb();
  let now = Date.parse('2026-12-26T06:00:00Z');
  let sentOtp = '';
  const service = createWhatsAppOtpService({
    db,
    getSecret: () => TEST_SECRET,
    nowFn: () => now,
    sendOtpFn: async (_phone, otp) => {
      sentOtp = otp;
    }
  });

  await service.requestOtp({ rawPhone: '+919876543210', ip: '10.0.0.2' });
  now += 5 * 60 * 1000 + 1000;
  assert.throws(
    () => service.verifyOtp({ rawPhone: '+919876543210', otp: sentOtp }),
    (e) => e.status === 400 && /expired/i.test(e.message)
  );
});

test('service locks OTP after 5 wrong attempts', async () => {
  const db = makeTestDb();
  let now = Date.parse('2026-12-26T06:00:00Z');
  let sentOtp = '';
  const service = createWhatsAppOtpService({
    db,
    getSecret: () => TEST_SECRET,
    nowFn: () => now,
    sendOtpFn: async (_phone, otp) => {
      sentOtp = otp;
    }
  });

  await service.requestOtp({ rawPhone: '+919876543210', ip: '10.0.0.3' });
  const wrongOtp = sentOtp === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) {
    assert.throws(() => service.verifyOtp({ rawPhone: '+919876543210', otp: wrongOtp }), (e) => e.status === 400);
  }
  assert.throws(
    () => service.verifyOtp({ rawPhone: '+919876543210', otp: wrongOtp }),
    (e) => e.status === 429 && /too many/i.test(e.message)
  );
  // Even the correct OTP fails after the 5th wrong attempt invalidated the record.
  assert.throws(() => service.verifyOtp({ rawPhone: '+919876543210', otp: sentOtp }), (e) => e.status === 400);
});

test('service enforces resend cooldown and hourly per-phone/IP limits', async () => {
  const db = makeTestDb();
  let now = Date.parse('2026-12-26T06:00:00Z');
  const service = createWhatsAppOtpService({
    db,
    getSecret: () => TEST_SECRET,
    nowFn: () => now,
    sendOtpFn: async () => {},
    settingsFn: () => ({ resendCooldown: 60, maxPerHour: 5 })
  });

  await service.requestOtp({ rawPhone: '+919876543210', ip: '10.0.0.4' });
  now += 20 * 1000;
  await assert.rejects(
    () => service.requestOtp({ rawPhone: '+919876543210', ip: '10.0.0.4' }),
    (e) => e.status === 429 && e.payload?.retryAfter === 40
  );

  for (let i = 0; i < 4; i++) {
    now += 61 * 1000;
    await service.requestOtp({ rawPhone: '+919876543210', ip: '10.0.0.4' });
  }
  now += 61 * 1000;
  await assert.rejects(
    () => service.requestOtp({ rawPhone: '+919876543210', ip: '10.0.0.4' }),
    (e) => e.status === 429 && /too many otp/i.test(e.message)
  );
  // Same IP cannot bypass the hourly limit with a different phone number.
  await assert.rejects(
    () => service.requestOtp({ rawPhone: '+919876543299', ip: '10.0.0.4' }),
    (e) => e.status === 429 && /this device/i.test(e.message)
  );
});

test('service invalidates pending OTP if Kriscel WA send fails', async () => {
  const db = makeTestDb();
  const service = createWhatsAppOtpService({
    db,
    getSecret: () => TEST_SECRET,
    sendOtpFn: async () => {
      throw new KriscelWaError('INSUFFICIENT_BALANCE', 'WhatsApp OTP service is temporarily unavailable.', 503);
    }
  });

  await assert.rejects(
    () => service.requestOtp({ rawPhone: '+919876543210', ip: '10.0.0.5' }),
    (e) => e.code === 'INSUFFICIENT_BALANCE' && e.status === 503
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM whatsapp_otps').get().c, 0);
});
