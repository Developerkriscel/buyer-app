import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.token()) return true;
  return router.createUrlTree(['/login']);
};

export const buyerGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.token() && auth.isBuyer()) return true;
  if (auth.isStaff()) return router.createUrlTree(['/admin/dashboard']);
  if (auth.isGuest()) auth.sessionNotice.set('That page is for buyers. Log in with your Buyer ID to open it.');
  return router.createUrlTree(['/login']);
};

/** The guest pages (/guest/...): anyone not signed in. Opening one starts guest browsing; signed-in users go to their own home. */
export const guestModeGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.token()) return router.createUrlTree([auth.homeForRole(auth.user()?.role)]);
  auth.startGuest();
  return true;
};

/**
 * Where the app opens: the signed-in home, the guest home after Continue as Guest, Admin Login after staff used this
 * device, otherwise Welcome.
 */
export const startPage = () => {
  const auth = inject(AuthService);
  if (auth.token()) return auth.homeForRole(auth.user()?.role);
  if (auth.isGuest()) return '/guest/home';
  return auth.loginAs() === 'admin' ? '/login' : '/welcome';
};

export const staffGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.token() && auth.isStaff()) return true;
  if (auth.isBuyer()) return router.createUrlTree(['/tabs/home']);
  return router.createUrlTree(['/login']);
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.token()) return true;
  return router.createUrlTree([auth.homeForRole(auth.user()?.role)]);
};
