import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve('buyer-tracker-mobile-d7308b9');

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
  return { status: res.status, json: await res.json() };
}

const CODES = Array.from({ length: 9 }, (_, i) => `TEST-MA-${i}`);

function cleanup() {
  for (const code of CODES) {
    const b = db.prepare('SELECT id, email FROM buyers WHERE buyer_code = ?').get(code);
    if (!b) continue;
    const u = db.prepare('SELECT id FROM users WHERE buyer_id = ?').get(b.id);
    if (u) {
      db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(u.id);
      db.prepare('DELETE FROM fingerprint_devices WHERE user_id = ?').run(u.id);
      db.prepare('DELETE FROM notifications WHERE user_id = ?').run(u.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
    }
    db.prepare('DELETE FROM pending_biometrics WHERE buyer_id = ?').run(b.id);
    db.prepare('DELETE FROM registration_challenges WHERE buyer_id = ?').run(b.id);
    db.prepare('DELETE FROM notifications WHERE buyer_id = ?').run(b.id);
    db.prepare('DELETE FROM otps WHERE buyer_id = ?').run(b.id);
    db.prepare('DELETE FROM activities WHERE actor = ?').run(b.email);
    db.prepare('DELETE FROM buyers WHERE id = ?').run(b.id);
  }
}

async function createVerifiedBuyer(code, email, mobile) {
  db.prepare(
    `INSERT INTO buyers(buyer_code,name,company,mobile,email,address,status,code_status,registration_status)
     VALUES (?, ?, 'MultiAuth Co', ?, ?, '1 Auth Rd', 'active', 'active', 'pending')`
  ).run(code, `Buyer ${code}`, mobile, email);

  const val = await post('/api/auth/buyer-code/validate', { buyerCode: code });
  assert.equal(val.status, 200);
  const token = val.json.registrationToken;
  const conf = await post('/api/auth/registration/confirm', { registrationToken: token });
  assert.equal(conf.status, 200);
  // Advance challenge to email-verified step directly for test setup (email OTP itself is already covered by verify-contact-change-e2e)
  db.prepare('UPDATE registration_challenges SET contact_verified = 1, email_verified_value = ? WHERE buyer_id = (SELECT id FROM buyers WHERE buyer_code = ?)').run(email, code);
  return { token, email, code };
}

try {
  cleanup();

  const cases = [
    { idx: 0, pw: false, pin: false, bio: false, pinVal: null, expectedStatus: 400, label: 'None (invalid)' },
    { idx: 1, pw: true,  pin: false, bio: false, pinVal: null, expectedStatus: 200, label: 'Password only' },
    { idx: 2, pw: false, pin: true,  bio: false, pinVal: '4829', expectedStatus: 200, label: '4-digit PIN only' },
    { idx: 3, pw: false, pin: false, bio: true,  pinVal: null, expectedStatus: 200, label: 'Biometric only' },
    { idx: 4, pw: true,  pin: true,  bio: false, pinVal: '739154', expectedStatus: 200, label: 'Password + 6-digit PIN' },
    { idx: 5, pw: true,  pin: false, bio: true,  pinVal: null, expectedStatus: 200, label: 'Password + Biometric' },
    { idx: 6, pw: false, pin: true,  bio: true,  pinVal: '864209', expectedStatus: 200, label: '6-digit PIN + Biometric' },
    { idx: 7, pw: true,  pin: true,  bio: true,  pinVal: '5913', expectedStatus: 200, label: 'All three methods' }
  ];

  for (const c of cases) {
    const code = CODES[c.idx];
    const email = `ma-${c.idx}@test.example`;
    const mobile = `+91970000000${c.idx}`;
    const { token } = await createVerifiedBuyer(code, email, mobile);

    const payload = { registrationToken: token };
    const password = 'Strong@Password123';
    let bioCred = null;

    if (c.pw) payload.password = password;
    if (c.pin) payload.pin = c.pinVal;
    if (c.bio) {
      const prep = await post('/api/auth/register/biometric/prepare', { registrationToken: token });
      assert.equal(prep.status, 200, `Biometric prepare failed for ${c.label}`);
      bioCred = prep.json;
      payload.biometricId = bioCred.id;
      payload.biometricSecret = bioCred.secret;
    }

    const reg = await post('/api/auth/register', payload);
    assert.equal(reg.status, c.expectedStatus, `${c.label}: expected ${c.expectedStatus}, got ${reg.status} (${JSON.stringify(reg.json)})`);
    if (c.expectedStatus !== 200) {
      console.log(`PASS [REJECT] ${c.label}`);
      continue;
    }

    assert.equal(reg.json.methods.password, c.pw);
    assert.equal(reg.json.methods.pin, c.pin);
    assert.equal(reg.json.methods.biometric, c.bio);

    // Check DB never stores plain-text password or PIN
    const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (c.pw) {
      assert.notEqual(userRow.password_hash, password);
      assert.ok(userRow.password_hash.startsWith('$2'));
    } else {
      assert.equal(userRow.password_hash, '');
    }
    if (c.pin) {
      assert.notEqual(userRow.pin_hash, c.pinVal);
      assert.ok(userRow.pin_hash.startsWith('$2'));
      assert.equal(userRow.pin_length, c.pinVal.length);
    } else {
      assert.equal(userRow.pin_hash, null);
    }

    // Verify login works for configured methods & fails for unconfigured ones
    const pwLogin = await post('/api/auth/login', { identifier: code, password });
    assert.equal(pwLogin.status === 200, c.pw, `${c.label}: password login mismatch (${pwLogin.status})`);

    const pinLogin = await post('/api/auth/login', { identifier: code, pin: c.pinVal || '4829' });
    assert.equal(pinLogin.status === 200, c.pin, `${c.label}: PIN login mismatch (${pinLogin.status})`);

    if (c.bio) {
      const bioLogin = await post('/api/auth/login/fingerprint', { id: bioCred.id, secret: bioCred.secret });
      assert.equal(bioLogin.status, 200, `${c.label}: biometric login failed (${bioLogin.status})`);
      assert.equal(bioLogin.json.user.hasPassword, c.pw);
      assert.equal(bioLogin.json.user.hasPin, c.pin);
      assert.equal(bioLogin.json.user.hasBiometric, true);
    }

    console.log(`PASS [ALLOW]  ${c.label}`);
  }

  // Extra negative checks: weak PIN & forged biometric secret
  const extra = await createVerifiedBuyer(CODES[8], 'ma-8@test.example', '+919700000008');
  for (const weak of ['1111', '1234', '111111', '123456', '12345']) {
    const r = await post('/api/auth/register', { registrationToken: extra.token, pin: weak });
    assert.equal(r.status, 400, `Weak PIN ${weak} should be rejected`);
  }
  const badBio = await post('/api/auth/register', {
    registrationToken: extra.token,
    biometricId: 'fake-id',
    biometricSecret: 'fake-secret'
  });
  assert.equal(badBio.status, 400, 'Forged biometric credential must be rejected');

  console.log('ALL 8 AUTH COMBINATION TESTS + WEAK PIN + FORGED BIOMETRIC CHECKS PASSED!');
} finally {
  server.close();
  cleanup();
  db.close();
}
