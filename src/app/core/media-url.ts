import { Capacitor } from '@capacitor/core';
import { NATIVE_API_BASE_URL } from './api-base.interceptor';
import { localBackend } from './local-backend';

/**
 * Turns an image path stored on the server into a URL the app can load.
 * Images that ship with the app (assets/...) load from the app itself. Uploaded images (/uploads/...)
 * come from the API: in the offline build from the API inside the app; otherwise from the API server,
 * which the browser build reaches through the dev proxy and the Android app at NATIVE_API_BASE_URL.
 */
export function mediaUrl(path?: string | null): string | null {
  if (!path) return null;
  if (path.startsWith('/uploads/')) {
    const local = localBackend();
    if (local) return local.mediaUrl(path);
    if (Capacitor.isNativePlatform()) return NATIVE_API_BASE_URL + path;
  }
  // Product and category assets are stored without a leading slash. Make them
  // root-relative so they still load from nested routes such as /catalog/...
  if (path.startsWith('assets/')) return `/${path}`;
  return path;
}
