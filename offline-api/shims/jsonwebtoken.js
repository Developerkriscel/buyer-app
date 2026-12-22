'use strict';
/** jsonwebtoken's sign, verify and decode for HS256 tokens, as the API uses them. */
const { Buffer } = require('buffer');
const { createHmac, timingSafeEqual } = require('crypto');

class JsonWebTokenError extends Error {
  constructor(message) {
    super(message);
    this.name = 'JsonWebTokenError';
  }
}

class TokenExpiredError extends JsonWebTokenError {
  constructor(message, expiredAt) {
    super(message);
    this.name = 'TokenExpiredError';
    this.expiredAt = expiredAt;
  }
}

function base64url(data) {
  return Buffer.from(data).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function fromBase64url(text) {
  return Buffer.from(String(text).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };

function seconds(span) {
  if (typeof span === 'number') return span;
  const match = /^\s*(\d+(?:\.\d+)?)\s*([smhdw])?[a-z]*\s*$/i.exec(String(span));
  if (!match) throw new Error(`Unsupported expiresIn: ${span}`);
  return Math.floor(Number(match[1]) * UNIT_SECONDS[(match[2] || 's').toLowerCase()]);
}

function signature(secret, data) {
  return base64url(createHmac('sha256', secret).update(data).digest());
}

function sign(payload, secret, options = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { ...payload, iat: now };
  if (options.expiresIn != null) claims.exp = now + seconds(options.expiresIn);
  const data = `${base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${base64url(JSON.stringify(claims))}`;
  return `${data}.${signature(secret, data)}`;
}

function decode(token) {
  try {
    return JSON.parse(fromBase64url(String(token).split('.')[1]).toString('utf8'));
  } catch {
    return null;
  }
}

function verify(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new JsonWebTokenError('jwt malformed');
  const expected = Buffer.from(signature(secret, `${parts[0]}.${parts[1]}`));
  const given = Buffer.from(parts[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new JsonWebTokenError('invalid signature');
  }
  const claims = decode(token);
  if (!claims) throw new JsonWebTokenError('jwt malformed');
  if (typeof claims.exp === 'number' && Math.floor(Date.now() / 1000) >= claims.exp) {
    throw new TokenExpiredError('jwt expired', new Date(claims.exp * 1000));
  }
  return claims;
}

module.exports = { sign, verify, decode, JsonWebTokenError, TokenExpiredError };
