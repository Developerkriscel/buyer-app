import { HttpInterceptorFn } from '@angular/common/http';
import { Capacitor } from '@capacitor/core';
import { timeout } from 'rxjs';
import { localBackend } from './local-backend';

/**
 * Where the Android app reaches the Buyer Connect API, in the online build (npm run cap:sync:online): the live
 * server, over https only (the app does not allow plain http). The browser build keeps relative URLs and uses the
 * dev proxy (proxy.conf.json) instead. The offline build (npm run apk) runs the API inside the app and does not use this.
 * Change this and rebuild the app when the server address changes.
 */
export const NATIVE_API_BASE_URL = 'https://buyer-connect-api.onrender.com';

/** Give up on an API call that gets no answer (45s allows Render free-tier instances time to wake up). */
const API_TIMEOUT_MS = 45000;
/** Uploads (photos with an enquiry) take longer on a slow connection. */
const UPLOAD_TIMEOUT_MS = 120000;

function isApiPath(url: string) {
  return url.startsWith('/api/') || url.startsWith('/uploads/');
}

export const apiBaseInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApiPath(req.url)) return next(req);
  // The offline build answers API calls inside the app (localApiInterceptor), so it keeps relative URLs.
  const toServer = Capacitor.isNativePlatform() && !localBackend();
  const request = toServer ? req.clone({ url: NATIVE_API_BASE_URL + req.url }) : req;
  return next(request).pipe(timeout(req.body instanceof FormData ? UPLOAD_TIMEOUT_MS : API_TIMEOUT_MS));
};

/**
 * Offline build: answers API calls from the API running inside the app instead of the network.
 * Register it last, so the other interceptors (the sign-in token) have already run.
 */
export const localApiInterceptor: HttpInterceptorFn = (req, next) => {
  const local = localBackend();
  return local && isApiPath(req.url) ? local.handle(req) : next(req);
};
