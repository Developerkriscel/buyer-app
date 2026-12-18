'use strict';
/**
 * The parts of Node's fs module the API uses (uploaded photos and attachments, the dev mail outbox),
 * kept in a table of the app's own database so they are saved with it.
 */
const { Buffer } = require('buffer');
const path = require('path');
const sqlite = require('node:sqlite');

const TABLE = 'offline_files';
let preparedFor = null;

function db() {
  const database = sqlite.currentDb();
  if (preparedFor !== database) {
    database.exec(`CREATE TABLE IF NOT EXISTS ${TABLE} (
      path TEXT PRIMARY KEY,
      mime TEXT NOT NULL,
      data BLOB NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    preparedFor = database;
  }
  return database;
}

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

function key(file) {
  return path.resolve(String(file));
}

function notFound(file) {
  const error = new Error(`ENOENT: no such file or directory, '${file}'`);
  error.code = 'ENOENT';
  return error;
}

/** A stored file's bytes and type, or null. */
function readVirtualFile(file) {
  const row = db().prepare(`SELECT mime, data FROM ${TABLE} WHERE path = ?`).get(key(file));
  return row ? { data: row.data, mime: row.mime } : null;
}

function writeVirtualFile(file, bytes, mime) {
  db()
    .prepare(
      `INSERT INTO ${TABLE}(path, mime, data) VALUES (?,?,?)
       ON CONFLICT(path) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = datetime('now')`
    )
    .run(key(file), mime || mimeOf(file), bytes);
}

function existsSync(file) {
  return !!db().prepare(`SELECT 1 AS found FROM ${TABLE} WHERE path = ?`).get(key(file));
}

function readFileSync(file, options) {
  const found = readVirtualFile(file);
  if (!found) throw notFound(file);
  const data = Buffer.from(found.data);
  const encoding = typeof options === 'string' ? options : options?.encoding;
  return encoding ? data.toString(encoding) : data;
}

function writeFileSync(file, data, options) {
  const encoding = (typeof options === 'string' ? options : options?.encoding) || 'utf8';
  const bytes = typeof data === 'string' ? Buffer.from(data, encoding) : Buffer.from(data);
  writeVirtualFile(file, bytes);
}

function unlinkSync(file) {
  const { changes } = db().prepare(`DELETE FROM ${TABLE} WHERE path = ?`).run(key(file));
  if (!changes) throw notFound(file);
}

function unlink(file, callback) {
  let error = null;
  try {
    unlinkSync(file);
  } catch (caught) {
    error = caught;
  }
  if (typeof callback === 'function') queueMicrotask(() => callback(error));
}

// Folders are implied by file paths.
function mkdirSync() {}

module.exports = {
  existsSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  unlink,
  mkdirSync,
  readVirtualFile,
  writeVirtualFile,
  mimeOf
};
