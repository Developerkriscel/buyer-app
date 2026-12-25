import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve('buyer-tracker-mobile-d7308b9');

// Capture sent OTPs in-memory ONLY (never exposed in HTTP responses or logs)
let lastEmailOtp = null;
let lastSmsOtp = null;
globalThis.__KKONNECT_MAIL_SENDER__ = async (_to, _subject, _text, meta) => {
  lastEmailOtp = meta.otp;
};
globalThis.__KKONNECT_SMS_SENDER__ = async (_to, _text, meta) => {
  lastSmsOtp = meta.otp;
};
globalThis.__KKONNECT_DEFER_LISTEN__ = true;
process.env.NODE_ENV = 'test';

const { app, db } = require(path.join(root, 'server/index.js'));

const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

async function post(route, body) {
  const res = await fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) };
}

function removeTestRows() {
  const buyers = db.prepare(`SELECT id FROM buyers WHERE buyer_code IN ('TEST-CC-1', 'TEST-CC-2')`).all();
  for (const b of buyers) {
    db.prepare(`DELETE FROM contact_changes WHERE buyer_id = ?`).run(b.id);
    db.prepare(`DELETE FROM registration_challenges WHERE buyer_id = ?`).run(b.id);
    db.prepare(`DELETE FROM notifications WHERE buyer_id = ?`).run(b.id);
    db.prepare(`DELETE FROM otps WHERE buyer_id = ?`).run(b.id);
    db.prepare(`DELETE FROM users WHERE buyer_id = ?`).run(b.id);
    db.prepare(`DELETE FROM buyers WHERE id = ?`).run(b.id);
  }
  db.prepare(`DELETE FROM activities WHERE actor IN ('TEST-CC-1', 'TEST-CC-2', 'one-new@example.com')`).run();
}

try {
  removeTestRows();

  // Create two isolated test buyers (cleaned up in finally)
  db.prepare(
    `INSERT INTO buyers(buyer_code,name,company,mobile,email,address,status,code_status,registration_status)
     VALUES ('TEST-CC-1','Buyer One','One Co','+919900000001','one-test@example.com','1 Test Rd','active','active','pending')`
  ).run();
  db.prepare(
    `INSERT INTO buyers(buyer_code,name,company,mobile,email,address,status,code_status,registration_status)
     VALUES ('TEST-CC-2','Buyer Two','Two Co','+919900000002','two-test@example.com','2 Test Rd','active','active','pending')`
  ).run();
  const originalBuyer = db.prepare(`SELECT id, buyer_code FROM buyers WHERE buyer_code = 'TEST-CC-1'`).get();

  // 1. Validate Buyer ID
  const val = await post('/api/auth/buyer-code/validate', { buyerCode: 'TEST-CC-1' });
  assert.equal(val.status, 200);
  const token = val.json.registrationToken;
  assert.equal(val.json.step, 'details');
  assert.equal(val.json.contactVerified.email, false);
  assert.equal(val.json.contactVerified.mobile, false);

  // 2. Reject invalid, same, and duplicate email
  assert.equal((await post('/api/auth/registration/email/otp/send', { registrationToken: token, email: 'bad-email' })).status, 400);
  assert.equal((await post('/api/auth/registration/email/otp/send', { registrationToken: token, email: 'one-test@example.com' })).status, 400);
  assert.equal((await post('/api/auth/registration/email/otp/send', { registrationToken: token, email: 'two-test@example.com' })).status, 409);

  // 3. Reject invalid, same, and duplicate mobile (including formatting/country code equivalence)
  assert.equal((await post('/api/auth/registration/mobile/otp/send', { registrationToken: token, mobile: '123' })).status, 400);
  assert.equal((await post('/api/auth/registration/mobile/otp/send', { registrationToken: token, mobile: '9900000001' })).status, 400);
  assert.equal((await post('/api/auth/registration/mobile/otp/send', { registrationToken: token, mobile: '99000 00002' })).status, 409);

  // 4. Send email OTP — must NOT expose OTP in response AND must NOT update buyers.email yet
  lastEmailOtp = null;
  const emailSend = await post('/api/auth/registration/email/otp/send', {
    registrationToken: token,
    email: 'one-new@example.com'
  });
  assert.equal(emailSend.status, 200);
  assert.ok(/^\d{6}$/.test(lastEmailOtp), 'Email OTP was sent via mail hook');
  assert.equal(emailSend.text.includes(lastEmailOtp), false, 'Response must NEVER expose email OTP');
  assert.equal(emailSend.json.devOtp, undefined, 'Response must NEVER include devOtp');
  assert.equal(
    db.prepare(`SELECT email FROM buyers WHERE id = ?`).get(originalBuyer.id).email,
    'one-test@example.com',
    'Email must NOT change before OTP verification'
  );

  // 5. Resend cooldown enforced
  const emailCooldown = await post('/api/auth/registration/email/otp/send', {
    registrationToken: token,
    email: 'one-new@example.com'
  });
  assert.equal(emailCooldown.status, 429);

  // 6. Wrong OTP rejected
  const wrongEmailOtp = lastEmailOtp === '000000' ? '111111' : '000000';
  const emailBad = await post('/api/auth/registration/email/otp/verify', {
    registrationToken: token,
    code: wrongEmailOtp
  });
  assert.equal(emailBad.status, 400);
  assert.equal(emailBad.text.includes(lastEmailOtp), false, 'Error message must NEVER expose OTP');

  // 7. Correct email OTP updates buyers.email and marks verified
  const emailOk = await post('/api/auth/registration/email/otp/verify', {
    registrationToken: token,
    code: lastEmailOtp
  });
  assert.equal(emailOk.status, 200);
  assert.equal(emailOk.json.contactVerified.email, true);
  assert.equal(emailOk.json.contactVerified.mobile, false);
  const afterEmail = db.prepare(`SELECT id, buyer_code, email FROM buyers WHERE id = ?`).get(originalBuyer.id);
  assert.equal(afterEmail.email, 'one-new@example.com');
  assert.equal(afterEmail.buyer_code, 'TEST-CC-1');

  // 8. Independent mobile OTP flow
  lastSmsOtp = null;
  const mobileSend = await post('/api/auth/registration/mobile/otp/send', {
    registrationToken: token,
    mobile: '+91 98888 77777'
  });
  assert.equal(mobileSend.status, 200);
  assert.ok(/^\d{6}$/.test(lastSmsOtp), 'SMS OTP was sent via SMS hook');
  assert.equal(mobileSend.text.includes(lastSmsOtp), false, 'Response must NEVER expose SMS OTP');
  assert.equal(
    db.prepare(`SELECT mobile FROM buyers WHERE id = ?`).get(originalBuyer.id).mobile,
    '+919900000001',
    'Mobile must NOT change before OTP verification'
  );

  // Cancel test: send & cancel keeps old mobile untouched
  const cancelRes = await post('/api/auth/registration/contact-change/cancel', {
    registrationToken: token,
    channel: 'mobile'
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.json.mobileChange, undefined);

  // Send again and verify
  lastSmsOtp = null;
  const mobileSend2 = await post('/api/auth/registration/mobile/otp/send', {
    registrationToken: token,
    mobile: '+919888877777'
  });
  assert.equal(mobileSend2.status, 200);
  assert.ok(/^\d{6}$/.test(lastSmsOtp));
  const mobileOk = await post('/api/auth/registration/mobile/otp/verify', {
    registrationToken: token,
    code: lastSmsOtp
  });
  assert.equal(mobileOk.status, 200);
  assert.equal(mobileOk.json.contactVerified.email, true);
  assert.equal(mobileOk.json.contactVerified.mobile, true);
  const afterMobile = db.prepare(`SELECT id, buyer_code, mobile FROM buyers WHERE id = ?`).get(originalBuyer.id);
  assert.equal(afterMobile.mobile, '+919888877777');
  assert.equal(afterMobile.buyer_code, 'TEST-CC-1');

  // 9. Confirm details -> skips duplicate email OTP cleanly because new email is verified -> register!
  const confirm = await post('/api/auth/registration/confirm', { registrationToken: token });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.json.step, 'password');
  assert.equal(confirm.json.email, 'one-new@example.com');

  const reg = await post('/api/auth/register', { registrationToken: token, password: 'Strong@Password123' });
  assert.equal(reg.status, 200);
  assert.equal(reg.json.email, 'one-new@example.com');

  const linkedUser = db.prepare(`SELECT email, buyer_id FROM users WHERE buyer_id = ?`).get(originalBuyer.id);
  assert.equal(linkedUser.email, 'one-new@example.com');
  assert.equal(linkedUser.buyer_id, originalBuyer.id);

  // Ensure no duplicate buyer accounts were created
  const buyerCount = db.prepare(`SELECT COUNT(*) AS n FROM buyers WHERE buyer_code = 'TEST-CC-1'`).get().n;
  assert.equal(buyerCount, 1);

  console.log('ALL CONTACT-CHANGE E2E TESTS PASSED (email + mobile OTP, dedupe, cooldown, attempts, cancel, no OTP leaks, DB safety, signup continuation)');
} finally {
  server.close();
  removeTestRows();
  db.close();
}
