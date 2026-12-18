import type { LocalBackend } from './local-backend.types';

/**
 * Where the API runs. In this (default) build the app calls the API server over the network.
 * The offline build (angular.json configuration "offline") replaces this file with
 * local-backend.offline.ts, which runs the API inside the app.
 */
export const OFFLINE_MODE = false;

/** Starts the in-app API before the app shows its first screen. Nothing to start here. */
export async function startLocalBackend(): Promise<void> {}

/** The in-app API, or null to call the API server. */
export function localBackend(): LocalBackend | null {
  return null;
}
