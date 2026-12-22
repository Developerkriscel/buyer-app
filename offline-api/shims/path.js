'use strict';
/** The parts of Node's path module the API uses, for POSIX-style paths in the in-app file store. */

function normalize(input) {
  const text = String(input).replace(/\\/g, '/');
  const absolute = text.startsWith('/');
  const parts = [];
  for (const part of text.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (parts.length && parts[parts.length - 1] !== '..') parts.pop();
      else if (!absolute) parts.push('..');
    } else {
      parts.push(part);
    }
  }
  const joined = parts.join('/');
  return absolute ? `/${joined}` : joined || '.';
}

function join(...parts) {
  return normalize(parts.filter((part) => part !== '' && part != null).join('/'));
}

function resolve(...parts) {
  let path = '';
  for (const part of parts) {
    if (!part) continue;
    path = String(part).startsWith('/') ? String(part) : `${path}/${part}`;
  }
  return normalize(path.startsWith('/') ? path : `/${path}`);
}

function basename(path, ext) {
  const base = String(path).replace(/\/+$/, '').split('/').pop() || '';
  return ext && base.endsWith(ext) && base !== ext ? base.slice(0, -ext.length) : base;
}

function dirname(path) {
  const normalized = normalize(path);
  const index = normalized.lastIndexOf('/');
  if (index < 0) return '.';
  return index === 0 ? '/' : normalized.slice(0, index);
}

function extname(path) {
  const base = basename(path);
  const index = base.lastIndexOf('.');
  return index <= 0 ? '' : base.slice(index);
}

const path = { normalize, join, resolve, basename, dirname, extname, sep: '/', delimiter: ':' };
path.posix = path;
module.exports = path;
