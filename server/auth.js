const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { getSetting, dataDir } = require('./db');
const { mailConfigured } = require('./mail');

let secret = '';

/**
 * The key that signs sign-in tokens and hashes one-time codes: JWT_SECRET, or else a random one made
 * on first use and kept in server/data/jwt.secret. Never a fixed value, which would let anyone who has read this file forge a sign-in.
 */
function serverSecret() {
  if (secret) return secret;
  secret = process.env.JWT_SECRET || '';
  if (secret) return secret;
  const file = path.join(dataDir, 'jwt.secret');
  if (fs.existsSync(file)) secret = fs.readFileSync(file, 'utf8').trim();
  if (!secret) {
    secret = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(file, secret, { mode: 0o600 });
  }
  return secret;
}

const ROLE_PERMS = {
  super_admin: ['*'],
  admin: [
    'dashboard',
    'buyers',
    'invoices',
    'orders',
    'enquiries',
    'complaints',
    'announcements',
    'notifications',
    'catalog',
    'sales',
    'offers',
    'reports',
    'users',
    // The Admin Panel's About us section (company content).
    'content',
    // Central in-app update & release management.
    'releases'
  ],
  accounts: ['dashboard', 'invoices', 'payments', 'reports'],
  sales: ['dashboard', 'buyers', 'catalog', 'sales', 'offers', 'enquiries'],
  support: ['dashboard', 'enquiries', 'complaints'],
  buyer: ['self']
};

const TOKEN_HOURS = 12;

/** Signs a token for one sign-in; sessionId is its user_sessions row, so the sign-in can be ended early. */
function signUser(user, sessionId) {
  return jwt.sign(
    {
      id: user.id,
      role: user.role,
      buyerId: user.buyer_id || null,
      appUserId: user.app_user_id,
      email: user.email,
      ...(sessionId ? { sid: sessionId } : {})
    },
    serverSecret(),
    { expiresIn: `${TOKEN_HOURS}h` }
  );
}

function authRequired(db) {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    try {
      const payload = jwt.verify(token, serverSecret());
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.id);
      if (!user || user.status !== 'active') {
        return res.status(401).json({ error: 'Account is not active' });
      }
      // Tokens issued before sessions were tracked carry no sid; they stay valid until they expire.
      if (payload.sid) {
        const session = db.prepare('SELECT id, revoked_at, last_seen_at FROM user_sessions WHERE id = ? AND user_id = ?').get(payload.sid, user.id);
        if (!session || session.revoked_at) {
          return res.status(401).json({ error: 'You were signed out on this device. Please sign in again.' });
        }
        // Record activity at most once a minute.
        if (Date.now() - new Date(`${session.last_seen_at.replace(' ', 'T')}Z`).getTime() > 60_000) {
          db.prepare(`UPDATE user_sessions SET last_seen_at = datetime('now') WHERE id = ?`).run(session.id);
        }
      }
      req.user = {
        id: user.id,
        role: user.role,
        buyerId: user.buyer_id,
        appUserId: user.app_user_id,
        email: user.email,
        name: user.email,
        sessionId: payload.sid || null
      };
      next();
    } catch {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
  };
}

function hasPerm(role, perm) {
  const list = ROLE_PERMS[role] || [];
  return list.includes('*') || list.includes(perm);
}

function requirePerm(perm) {
  return (req, res, next) => {
    if (req.user?.role === 'buyer' && perm === 'self') return next();
    if (!hasPerm(req.user?.role, perm)) {
      return res.status(403).json({ error: 'You do not have permission for this action' });
    }
    next();
  };
}

function buyerScope(req, requestedBuyerId) {
  if (req.user.role === 'buyer') return req.user.buyerId;
  if (requestedBuyerId) return Number(requestedBuyerId);
  return null;
}

function assertBuyerAccess(req, buyerId) {
  if (req.user.role === 'buyer' && Number(buyerId) !== Number(req.user.buyerId)) {
    const err = new Error('Forbidden');
    err.status = 403;
    throw err;
  }
}

function otpSettings(db) {
  return {
    validityMinutes: Number(getSetting(db, 'otpValidityMinutes', '5')),
    resendCooldown: Number(getSetting(db, 'otpResendCooldownSeconds', '60')),
    maxAttempts: Number(getSetting(db, 'otpMaxAttempts', '5')),
    maxPerHour: Number(getSetting(db, 'otpMaxPerHour', '5')),
    // Show the code on screen, for testing: only while the server has no way to email it.
    echo: !mailConfigured() && process.env.NODE_ENV !== 'production' && getSetting(db, 'allowDevOtpEcho', 'true') === 'true'
  };
}

module.exports = {
  TOKEN_HOURS,
  signUser,
  authRequired,
  requirePerm,
  hasPerm,
  ROLE_PERMS,
  buyerScope,
  assertBuyerAccess,
  otpSettings,
  serverSecret
};
