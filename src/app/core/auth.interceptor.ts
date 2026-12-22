import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';

// Sign-in answers 401 for a wrong password, and sign-out may run with an already expired token:
// neither means the saved session needs ending here.
const SESSION_ENDPOINTS = ['/api/auth/login', '/api/auth/logout'];

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const token = auth.token();
  if (!token) return next(req);
  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })).pipe(
    catchError((error: unknown) => {
      const rejected = error instanceof HttpErrorResponse && error.status === 401;
      // The server no longer accepts the saved sign-in (it lasts 12 hours, it was signed out from another device,
      // or the account was deactivated).
      // Sign out and show the login screen, rather than leaving the app signed in with every screen failing.
      // Checking the token is still current makes several rejected requests sign out only once.
      if (rejected && auth.token() === token && !SESSION_ENDPOINTS.some((path) => req.url.includes(path))) {
        auth.expireSession((error as HttpErrorResponse).error?.error);
        void router.navigateByUrl('/login');
      }
      return throwError(() => error);
    })
  );
};
