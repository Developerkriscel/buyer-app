'use strict';
/** The parts of Node's crypto module the API (and bcryptjs) use, on Web Crypto and @noble/hashes. */
const { Buffer } = require('buffer');
const { sha256 } = require('@noble/hashes/sha2');
const { hmac } = require('@noble/hashes/hmac');

function getRandomValues(array) {
  return globalThis.crypto.getRandomValues(array);
}

function randomBytes(size) {
  return Buffer.from(getRandomValues(new Uint8Array(size)));
}

function randomUUID() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  // randomUUID needs a secure context; build a version 4 UUID by hand otherwise.
  const bytes = getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Buffer.from(bytes).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A uniform random integer from min up to (not including) max. */
function randomInt(min, max) {
  if (max === undefined) [min, max] = [0, min];
  const range = max - min;
  // Skip the values that would make the low results slightly more likely.
  const limit = Math.floor(0x100000000 / range) * range;
  let value;
  do value = getRandomValues(new Uint32Array(1))[0];
  while (value >= limit);
  return min + (value % range);
}

function toBytes(data, encoding) {
  return typeof data === 'string' ? Buffer.from(data, encoding || 'utf8') : Buffer.from(data);
}

function checkAlgorithm(algorithm) {
  if (String(algorithm).toLowerCase() !== 'sha256') throw new Error(`Digest not supported offline: ${algorithm}`);
}

function digester(hash) {
  return {
    update(data, encoding) {
      hash.update(toBytes(data, encoding));
      return this;
    },
    digest(encoding) {
      const out = Buffer.from(hash.digest());
      return encoding ? out.toString(encoding) : out;
    }
  };
}

function createHash(algorithm) {
  checkAlgorithm(algorithm);
  return digester(sha256.create());
}

function createHmac(algorithm, secret) {
  checkAlgorithm(algorithm);
  return digester(hmac.create(sha256, toBytes(secret)));
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length');
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

module.exports = {
  randomBytes,
  randomInt,
  randomUUID,
  createHash,
  createHmac,
  timingSafeEqual,
  getRandomValues,
  webcrypto: globalThis.crypto
};
