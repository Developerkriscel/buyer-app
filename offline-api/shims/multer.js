'use strict';
/**
 * multer for requests whose body is a FormData from the app: text fields go to req.body,
 * files to req.file / req.files, with the same limits, filters and error codes.
 */
const { Buffer } = require('buffer');
const fs = require('fs');
const path = require('path');

const MESSAGES = {
  LIMIT_FILE_SIZE: 'File too large',
  LIMIT_FILE_COUNT: 'Too many files',
  LIMIT_UNEXPECTED_FILE: 'Unexpected field'
};

class MulterError extends Error {
  constructor(code, field) {
    super(MESSAGES[code] || code);
    this.name = 'MulterError';
    this.code = code;
    if (field) this.field = field;
  }
}

function callbackValue(fn, req, file) {
  return new Promise((resolve, reject) => fn(req, file, (error, value) => (error ? reject(error) : resolve(value))));
}

function diskStorage(options) {
  return {
    async store(req, file, bytes) {
      const destination =
        typeof options.destination === 'function' ? await callbackValue(options.destination, req, file) : options.destination;
      const filename = options.filename
        ? await callbackValue(options.filename, req, file)
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const filePath = path.join(destination, filename);
      fs.writeVirtualFile(filePath, bytes, file.mimetype);
      Object.assign(file, { destination, filename, path: filePath });
    }
  };
}

function memoryStorage() {
  return {
    async store(_req, file, bytes) {
      file.buffer = Buffer.from(bytes);
    }
  };
}

function addField(body, name, value) {
  if (!(name in body)) body[name] = value;
  else if (Array.isArray(body[name])) body[name].push(value);
  else body[name] = [body[name], value];
}

function multer(options = {}) {
  const storage = options.storage || memoryStorage();
  const limits = options.limits || {};

  const middleware = (accepts, mode) => (req, _res, next) => {
    (async () => {
      const form = req._form;
      if (!form) return;
      const body = {};
      const files = [];
      for (const [name, value] of form.entries()) {
        if (typeof value === 'string') {
          addField(body, name, value);
          continue;
        }
        const max = accepts(name);
        if (max === 0) throw new MulterError('LIMIT_UNEXPECTED_FILE', name);
        if (limits.fileSize && value.size > limits.fileSize) throw new MulterError('LIMIT_FILE_SIZE', name);
        const file = {
          fieldname: name,
          originalname: value.name || 'blob',
          encoding: '7bit',
          mimetype: value.type || 'application/octet-stream',
          size: value.size
        };
        if (options.fileFilter && !(await callbackValue(options.fileFilter, req, file))) continue;
        if (files.filter((f) => f.fieldname === name).length >= max) throw new MulterError('LIMIT_UNEXPECTED_FILE', name);
        if (limits.files && files.length >= limits.files) throw new MulterError('LIMIT_FILE_COUNT', name);
        await storage.store(req, file, new Uint8Array(await value.arrayBuffer()));
        files.push(file);
      }
      req.body = body;
      if (mode === 'single') req.file = files[0];
      else if (mode === 'array') req.files = files;
    })().then(
      () => next(),
      (error) => next(error)
    );
  };

  return {
    single: (field) => middleware((name) => (name === field ? 1 : 0), 'single'),
    array: (field, maxCount = Infinity) => middleware((name) => (name === field ? maxCount : 0), 'array'),
    none: () => middleware(() => 0, 'none'),
    any: () => middleware(() => Infinity, 'array')
  };
}

multer.diskStorage = diskStorage;
multer.memoryStorage = memoryStorage;
multer.MulterError = MulterError;

module.exports = multer;
