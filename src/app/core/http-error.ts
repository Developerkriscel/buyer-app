import { HttpErrorResponse } from '@angular/common/http';
import { Capacitor } from '@capacitor/core';
import { NATIVE_API_BASE_URL } from './api-base.interceptor';

/** A message a person can act on, for a failed API call. */
export function apiErrorMessage(error: unknown, fallback: string) {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return unreachableMessage();
    return error.error?.error || fallback;
  }
  if ((error as { name?: string } | null)?.name === 'TimeoutError') return unreachableMessage();
  return fallback;
}

function unreachableMessage() {
  return Capacitor.isNativePlatform()
    ? `Can't reach the server at ${NATIVE_API_BASE_URL}. Check that this phone is on the same Wi-Fi as the server and that the API is running.`
    : "Can't reach the server. Check that the API is running.";
}
