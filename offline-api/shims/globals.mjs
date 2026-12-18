// Node globals the API code reads (injected by scripts/build-offline-api.mjs).
import { Buffer } from 'buffer';

export const process = {
  env: {},
  argv: [],
  platform: 'browser',
  versions: {},
  exit() {},
  cwd: () => '/',
  nextTick: (fn, ...args) => queueMicrotask(() => fn(...args))
};

export { Buffer };
