'use strict';
/**
 * node:sqlite's DatabaseSync, on sql.js (SQLite compiled to WebAssembly), so the API's own
 * server/db.js and route code run unchanged inside the app.
 *
 * Covers what the server uses: new DatabaseSync(path), db.exec(sql), db.prepare(sql) and a
 * statement's run/get/all with positional (?) or named parameters.
 */

let SQL = null;
let initialBytes = null;
let onChange = null;
let current = null;

/** Called by the app before the API starts: the sql.js module, the saved database (or null) and a change listener. */
function configure(options) {
  SQL = options.SQL;
  initialBytes = options.bytes || null;
  onChange = options.onChange || null;
}

/** The database the API opened. */
function currentDb() {
  if (!current) throw new Error('The offline database is not open yet');
  return current;
}

function toSqlValue(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'bigint') return Number(value);
  // sql.js binds blobs only from plain Uint8Arrays (a Buffer is a subclass).
  if (value instanceof Uint8Array && value.constructor !== Uint8Array) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return value;
}

function isNamedParams(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Uint8Array);
}

function bindings(args) {
  if (args.length === 1 && isNamedParams(args[0])) {
    // node:sqlite accepts bare names ({ id }); sql.js needs the prefix used in the SQL.
    const named = {};
    for (const [key, raw] of Object.entries(args[0])) {
      const value = toSqlValue(raw);
      if (/^[:@$]/.test(key)) named[key] = value;
      else named[`:${key}`] = named[`@${key}`] = named[`$${key}`] = value;
    }
    return named;
  }
  return args.map(toSqlValue);
}

const READ_ONLY = /^\s*(SELECT|WITH|PRAGMA\s+\w+\s*(\(|;|$))/i;
const WRITES = /\b(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;

class StatementSync {
  constructor(db, sql) {
    this._db = db;
    this._sql = String(sql);
    this._readOnly = READ_ONLY.test(this._sql) && !WRITES.test(this._sql);
    // Compile now, as node:sqlite does, so SQL errors surface at prepare().
    db._statement(this._sql);
  }

  _ready(args) {
    const stmt = this._db._statement(this._sql);
    stmt.reset();
    if (args.length) stmt.bind(bindings(args));
    return stmt;
  }

  run(...args) {
    const stmt = this._ready(args);
    try {
      while (stmt.step()) {
        // Drain any rows (INSERT ... RETURNING).
      }
    } finally {
      stmt.reset();
    }
    const db = this._db;
    const changes = db._raw.getRowsModified();
    const lastInsertRowid = db._lastInsertRowid();
    db._changed();
    return { changes, lastInsertRowid };
  }

  get(...args) {
    const stmt = this._ready(args);
    try {
      return stmt.step() ? stmt.getAsObject() : undefined;
    } finally {
      stmt.reset();
      if (!this._readOnly) this._db._changed();
    }
  }

  all(...args) {
    const stmt = this._ready(args);
    const rows = [];
    try {
      while (stmt.step()) rows.push(stmt.getAsObject());
    } finally {
      stmt.reset();
      if (!this._readOnly) this._db._changed();
    }
    return rows;
  }

  iterate(...args) {
    return this.all(...args)[Symbol.iterator]();
  }
}

const MAX_CACHED_STATEMENTS = 400;

class DatabaseSync {
  constructor(_path, _options) {
    if (!SQL) throw new Error('The offline database engine is not loaded');
    this._raw = new SQL.Database(initialBytes || undefined);
    initialBytes = null;
    this._cache = new Map();
    current = this;
  }

  exec(sql) {
    // The database lives in memory and is saved whole (see exportBytes), so it keeps the default
    // rollback journal: a WAL file would not be part of the saved copy.
    const text = String(sql).replace(/PRAGMA\s+journal_mode\s*=\s*WAL\s*;?/gi, '');
    if (text.trim()) this._raw.exec(text);
    this._changed();
  }

  prepare(sql) {
    return new StatementSync(this, sql);
  }

  close() {
    this._clearCache();
    this._raw.close();
    if (current === this) current = null;
  }

  /** The whole database file, to save between launches. */
  exportBytes() {
    // sql.js closes and reopens the database to export it: statements are freed and
    // per-connection settings reset, so put foreign_keys back afterwards.
    const foreignKeys = this._raw.exec('PRAGMA foreign_keys')[0]?.values[0][0];
    this._clearCache();
    const bytes = this._raw.export();
    if (foreignKeys) this._raw.exec('PRAGMA foreign_keys = ON');
    return bytes;
  }

  _statement(sql) {
    let stmt = this._cache.get(sql);
    if (stmt) return stmt;
    stmt = this._raw.prepare(sql);
    if (this._cache.size >= MAX_CACHED_STATEMENTS) {
      const [oldestSql, oldest] = this._cache.entries().next().value;
      oldest.free();
      this._cache.delete(oldestSql);
    }
    this._cache.set(sql, stmt);
    return stmt;
  }

  _lastInsertRowid() {
    const stmt = this._statement('SELECT last_insert_rowid() AS id');
    stmt.reset();
    try {
      return stmt.step() ? stmt.get()[0] : 0;
    } finally {
      stmt.reset();
    }
  }

  _clearCache() {
    for (const stmt of this._cache.values()) {
      try {
        stmt.free();
      } catch {
        // Already freed.
      }
    }
    this._cache.clear();
  }

  _changed() {
    if (onChange) onChange();
  }
}

module.exports = { DatabaseSync, StatementSync, configure, currentDb };
