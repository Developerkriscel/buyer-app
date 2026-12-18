/**
 * The Buyer Connect API (server/index.js) running inside the app, for the offline build.
 * scripts/build-offline-api.mjs bundles this with the shims in ./shims in place of Express,
 * node:sqlite, multer and the other Node-only modules.
 */
import sqlite from './shims/node-sqlite.js';
import express from './shims/express.js';
import fs from './shims/fs.js';

/**
 * Opens the database (the saved bytes, or a new one that the API migrates and fills with demo data)
 * and registers every API route.
 * @param {{ SQL: object, bytes: Uint8Array | null, onChange: () => void }} options
 */
export function startOfflineApi(options) {
  sqlite.configure(options);
  // Loading the API module runs it: getDb() migrates and seeds, then the routes are added.
  require('../server/index.js');
  const app = express.lastApp();
  if (!app) throw new Error('The API did not start');
  return {
    handle: (request) => app.handle(request),
    exportDatabase: () => sqlite.currentDb().exportBytes(),
    readFile: (file) => fs.readVirtualFile(file)
  };
}
