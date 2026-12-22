'use strict';
/**
 * Enough of Express to run server/index.js inside the app: routes with :params, middleware
 * (including mounted and error-handling middleware), req.query/params/body/headers and
 * res.status/json/send/end. app.handle(request) runs one request and resolves with the response.
 */
const fs = require('fs');
const path = require('path');

let lastApp = null;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Express matches case-insensitively and ignores one trailing slash. */
function compileRoute(route) {
  const keys = [];
  const source = String(route)
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        keys.push(segment.slice(1));
        return '([^/]+?)';
      }
      return escapeRegExp(segment);
    })
    .join('/');
  return { regex: new RegExp(`^${source}/?$`, 'i'), keys };
}

/** Express 5's default ("simple") query parser: repeated keys become arrays. */
function parseQuery(searchParams) {
  const query = {};
  for (const [name, value] of searchParams) {
    if (!(name in query)) query[name] = value;
    else if (Array.isArray(query[name])) query[name].push(value);
    else query[name] = [query[name], value];
  }
  return query;
}

function createRequest(request) {
  const url = new URL(request.url, 'https://localhost');
  const headers = {};
  for (const [name, value] of Object.entries(request.headers || {})) headers[name.toLowerCase()] = String(value);
  const socket = { remoteAddress: '127.0.0.1' };
  return {
    method: String(request.method || 'GET').toUpperCase(),
    url: url.pathname + url.search,
    originalUrl: url.pathname + url.search,
    path: url.pathname,
    baseUrl: '',
    query: parseQuery(url.searchParams),
    params: {},
    headers,
    body: request.body,
    ip: '127.0.0.1',
    ips: [],
    protocol: 'https',
    secure: true,
    hostname: 'localhost',
    socket,
    connection: socket,
    _form: request.form || null,
    get(name) {
      return this.headers[String(name).toLowerCase()];
    },
    header(name) {
      return this.get(name);
    }
  };
}

function createResponse(done) {
  const res = {
    statusCode: 200,
    headers: {},
    headersSent: false,
    finished: false,
    locals: {},
    _chunks: [],
    status(code) {
      this.statusCode = Number(code);
      return this;
    },
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = String(value);
      return this;
    },
    getHeader(name) {
      return this.headers[String(name).toLowerCase()];
    },
    set(name, value) {
      if (typeof name === 'object') for (const [key, val] of Object.entries(name)) this.setHeader(key, val);
      else this.setHeader(name, value);
      return this;
    },
    header(name, value) {
      return this.set(name, value);
    },
    type(type) {
      return this.setHeader('content-type', type.includes('/') ? type : fs.mimeOf(`file.${type}`));
    },
    json(body) {
      if (!this.getHeader('content-type')) this.setHeader('content-type', 'application/json; charset=utf-8');
      // Through JSON and back, as a network response would be.
      return finish(body === undefined ? null : JSON.parse(JSON.stringify(body)));
    },
    send(body) {
      if (body !== null && typeof body === 'object' && !(body instanceof Uint8Array)) return this.json(body);
      if (typeof body === 'string' && !this.getHeader('content-type')) this.setHeader('content-type', 'text/html; charset=utf-8');
      return finish(body ?? null);
    },
    sendStatus(code) {
      this.statusCode = Number(code);
      return this.send(String(code));
    },
    write(chunk) {
      this._chunks.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
      return true;
    },
    end(data) {
      if (data != null) this.write(data);
      if (!this._chunks.length) return finish(null);
      if (this._chunks.length === 1) return finish(this._chunks[0]);
      const total = this._chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of this._chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      return finish(bytes);
    },
    on() {
      return this;
    },
    once() {
      return this;
    },
    emit() {
      return false;
    }
  };

  function finish(body) {
    if (res.finished) return res;
    res.finished = true;
    res.headersSent = true;
    done({ status: res.statusCode, headers: { ...res.headers }, body });
    return res;
  }

  return res;
}

function createApp() {
  const layers = [];

  const app = {};
  const addRoute = (method) => (route, ...handlers) => {
    const { regex, keys } = compileRoute(route);
    for (const fn of handlers.flat()) layers.push({ method, regex, keys, fn });
    return app;
  };

  app.get = addRoute('GET');
  app.post = addRoute('POST');
  app.put = addRoute('PUT');
  app.patch = addRoute('PATCH');
  app.delete = addRoute('DELETE');
  app.all = addRoute(null);
  app.use = (...args) => {
    const mount = typeof args[0] === 'string' ? args.shift().replace(/\/$/, '') : '';
    for (const fn of args.flat()) layers.push({ mount, fn });
    return app;
  };
  app.set = () => app;
  app.enable = () => app;
  app.disable = () => app;
  // Requests come from app.handle instead of a socket.
  app.listen = () => ({ close() {} });

  app.handle = (request) =>
    new Promise((resolve) => {
      const req = createRequest(request);
      const res = createResponse(resolve);
      const fullPath = req.path;
      let index = 0;

      const next = (error) => {
        if (res.finished) return;
        while (index < layers.length) {
          const layer = layers[index++];
          if (layer.regex) {
            if (layer.method && layer.method !== req.method && !(layer.method === 'GET' && req.method === 'HEAD')) continue;
            const match = layer.regex.exec(fullPath);
            if (!match) continue;
            req.params = {};
            layer.keys.forEach((name, i) => (req.params[name] = decodeURIComponent(match[i + 1])));
          } else if (layer.mount) {
            const lower = fullPath.toLowerCase();
            const mount = layer.mount.toLowerCase();
            if (lower !== mount && !lower.startsWith(`${mount}/`)) continue;
          }
          const handlesErrors = layer.fn.length === 4;
          if (error ? !handlesErrors : handlesErrors) continue;
          run(layer, error);
          return;
        }
        if (error) res.status(error.status || error.statusCode || 500).json({ error: error.message || 'Request failed' });
        else res.status(404).json({ error: `Cannot ${req.method} ${fullPath}` });
      };

      const run = (layer, error) => {
        let called = false;
        if (layer.mount) {
          req.baseUrl = layer.mount;
          req.path = fullPath.slice(layer.mount.length) || '/';
        }
        const proceed = (err) => {
          if (called) return;
          called = true;
          req.baseUrl = '';
          req.path = fullPath;
          next(err);
        };
        try {
          const result = error ? layer.fn(error, req, res, proceed) : layer.fn(req, res, proceed);
          // Express 5 passes a rejected promise from a handler to the error handlers.
          if (result && typeof result.then === 'function') result.then(undefined, (err) => proceed(err || new Error('Request failed')));
        } catch (err) {
          proceed(err);
        }
      };

      next();
    });

  lastApp = app;
  return app;
}

function express() {
  return createApp();
}

// Bodies arrive already parsed (JSON objects, or FormData for multer).
express.json = () => (_req, _res, next) => next();
express.urlencoded = () => (_req, _res, next) => next();

/** Serves files from the in-app file store (see fs.js). */
express.static = (root) => (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  let file;
  try {
    file = fs.readVirtualFile(path.join(root, decodeURIComponent(req.path)));
  } catch {
    file = null;
  }
  if (!file) return next();
  res.setHeader('content-type', file.mime);
  res.end(file.data);
};

/** The app server/index.js created. */
express.lastApp = () => lastApp;

module.exports = express;
