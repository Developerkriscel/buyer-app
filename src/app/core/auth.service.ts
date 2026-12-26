import { Injectable, computed, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom, tap } from 'rxjs';
import { FingerprintService } from './fingerprint.service';
import { DEFAULT_DISPLAY_PREFS, DateFormat, TimeFormat, displayPrefs } from './format';

export type Role = 'super_admin' | 'admin' | 'accounts' | 'sales' | 'support' | 'buyer';

export interface BuyerProfile {
  id: number;
  buyerCode: string;
  name: string;
  company: string;
  mobile: string;
  email: string;
  address: string;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  postalCode?: string | null;
  gst?: string | null;
  groupName?: string;
  status?: string;
}

/** Kinds of in-app notification a user can switch off in Preferences. */
export type NotificationTopic = 'orders' | 'invoices' | 'offers' | 'announcements' | 'support';

export interface UserPreferences {
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  notifications: Record<NotificationTopic, boolean>;
}

export interface SessionUser {
  id: number;
  appUserId: string;
  email: string;
  role: Role;
  status: string;
  buyer: BuyerProfile | null;
  permissions: string[];
  /** When the app account was activated (API timestamp). */
  memberSince?: string;
  lastLoginAt?: string | null;
  passwordChangedAt?: string | null;
  /** Whether a Security PIN is set, for signing in with Buyer ID + PIN. */
  hasPin?: boolean;
  preferences?: UserPreferences;
  /** The profile photo (/uploads/avatars/...), or null to show initials. */
  avatarUrl?: string | null;
}

interface SignInResult {
  token: string;
  user: SessionUser;
  /** Whether the fingerprint sign-in this phone named is still on for this account. */
  fingerprintLinked?: boolean;
}

const TOKEN_KEY = 'bc_token';
const USER_KEY = 'bc_user';
/** Set while someone browses without an account (Continue as Guest), so the app reopens on the guest home. */
const GUEST_KEY = 'bc_guest';
const GUEST_TOKEN_KEY = 'bc_guest_token';
const GUEST_USER_KEY = 'bc_guest_user';

export interface GuestUser {
  id: number;
  guest_id: string;
  full_name: string;
  email: string;
  mobile: string;
  company: string;
}

/** "admin" after Admin Login was chosen or staff signed in on this device, so the login screen opens as Admin Login. */
const LOGIN_AS_KEY = 'bc_login_as';

/** Which login the login screen shows: the buyers' (Buyer ID) or Admin Login (staff, with their email). */
export type LoginAs = 'buyer' | 'admin';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private tokenSig = signal<string | null>(localStorage.getItem(TOKEN_KEY));
  private userSig = signal<SessionUser | null>(this.readUser());

  token = computed(() => this.tokenSig());
  user = computed(() => this.userSig());
  isBuyer = computed(() => this.userSig()?.role === 'buyer');
  isStaff = computed(() => !!this.userSig() && this.userSig()!.role !== 'buyer');
  private guestSig = signal(localStorage.getItem(GUEST_KEY) === '1');
  private guestTokenSig = signal<string | null>(localStorage.getItem(GUEST_TOKEN_KEY));
  private guestUserSig = signal<GuestUser | null>(this.readGuestUser());
  /** Browsing as a guest: no buyer account signed in. Includes both anonymous and registered guests. */
  isGuest = computed(() => this.guestSig() && !this.tokenSig());
  /** A registered guest who has a token (registered or logged in). */
  isRegisteredGuest = computed(() => !!this.guestTokenSig() && this.guestSig());
  guestUser = computed(() => this.guestUserSig());
  private loginAsSig = signal<LoginAs>(localStorage.getItem(LOGIN_AS_KEY) === 'admin' ? 'admin' : 'buyer');
  /** The login screen's form: the buyers' or Admin Login. Follows the last choice or sign-in on this device. */
  loginAs = computed(() => this.loginAsSig());
  /** Why the user was signed out without asking, shown on the login screen. */
  sessionNotice = signal('');

  constructor(
    private http: HttpClient,
    private router: Router,
    private fingerprint: FingerprintService
  ) {
    this.applyDisplayPrefs(this.userSig());
  }

  private applyDisplayPrefs(user: SessionUser | null) {
    const prefs = user?.preferences;
    displayPrefs.set(prefs ? { dateFormat: prefs.dateFormat, timeFormat: prefs.timeFormat } : DEFAULT_DISPLAY_PREFS);
  }

  private readUser(): SessionUser | null {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? (JSON.parse(raw) as SessionUser) : null;
    } catch {
      return null;
    }
  }

  private readGuestUser(): GuestUser | null {
    try {
      const raw = localStorage.getItem(GUEST_USER_KEY);
      return raw ? (JSON.parse(raw) as GuestUser) : null;
    } catch {
      return null;
    }
  }

  setSession(token: string, user: SessionUser) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    this.tokenSig.set(token);
    this.userSig.set(user);
    this.applyDisplayPrefs(user);
    this.sessionNotice.set('');
    this.setGuest(false);
    this.setLoginAs('buyer');
  }

  /** Shows the buyers' login or Admin Login next time the login screen opens (Admin Login on Welcome or Login). */
  setLoginAs(as: LoginAs) {
    if (as === 'admin') localStorage.setItem(LOGIN_AS_KEY, 'admin');
    else localStorage.removeItem(LOGIN_AS_KEY);
    this.loginAsSig.set(as);
  }

  /** Continue as Guest: browse without an account. Signing in ends it. */
  startGuest() {
    this.setGuest(true);
    // A guest who logs in is a buyer.
    this.setLoginAs('buyer');
    // A notice from an earlier visit to the login screen no longer applies.
    this.sessionNotice.set('');
  }

  endGuest() {
    this.setGuest(false);
    this.clearGuestSession();
  }

  setGuestSession(token: string, guest: GuestUser) {
    localStorage.setItem(GUEST_TOKEN_KEY, token);
    localStorage.setItem(GUEST_USER_KEY, JSON.stringify(guest));
    this.guestTokenSig.set(token);
    this.guestUserSig.set(guest);
    this.setGuest(true);
    this.sessionNotice.set('');
  }

  clearGuestSession() {
    localStorage.removeItem(GUEST_TOKEN_KEY);
    localStorage.removeItem(GUEST_USER_KEY);
    this.guestTokenSig.set(null);
    this.guestUserSig.set(null);
  }

  private setGuest(on: boolean) {
    if (on) localStorage.setItem(GUEST_KEY, '1');
    else localStorage.removeItem(GUEST_KEY);
    this.guestSig.set(on);
  }

  /** Replaces the saved user with a fresh copy from the API (after a profile, PIN or preference change). */
  updateUser(user: SessionUser) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    this.userSig.set(user);
    this.applyDisplayPrefs(user);
  }

  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    this.tokenSig.set(null);
    this.userSig.set(null);
    this.applyDisplayPrefs(null);
  }

  /** Ends a session the server has rejected, keeping a notice (the server's reason, if it gave one) for the login screen. */
  expireSession(reason?: string) {
    this.clear();
    this.sessionNotice.set(reason || 'Your session has expired. Please sign in again.');
  }

  /** Signs in with a Buyer ID (e.g. BC-1001), an app User ID (e.g. APP-00001) or an email. */
  login(identifier: string, password: string) {
    // `email` is also sent so an API that predates Buyer ID sign-in still accepts email sign-ins.
    return this.signIn({ identifier, email: identifier, password });
  }

  /** Signs in with a Buyer ID or email and the 4-digit Security PIN set in Profile. */
  loginWithPin(identifier: string, pin: string) {
    return this.signIn({ identifier, pin });
  }

  /** Requests a 6-digit WhatsApp OTP via Kriscel WA (sent server-side only). */
  sendWhatsAppOtp(phone: string, countryCode = '+91') {
    return this.http.post<{ ok: true; maskedPhone: string; expiresIn: number; resendIn: number }>('/api/auth/otp/send', {
      phone,
      countryCode
    });
  }

  /** Verifies a 6-digit WhatsApp OTP and starts a normal authenticated session. */
  verifyWhatsAppOtp(phone: string, otp: string, countryCode = '+91') {
    const fingerprint = this.fingerprint.record();
    return this.http
      .post<SignInResult>('/api/auth/otp/verify', { phone, otp, countryCode, fingerprintId: fingerprint?.id })
      .pipe(
        tap((res) => {
          this.setSession(res.token, res.user);
          if (fingerprint?.userId === res.user.id && res.fingerprintLinked === false) void this.fingerprint.forget();
        })
      );
  }

  private signIn(body: Record<string, string>) {
    const fingerprint = this.fingerprint.record();
    return this.http.post<SignInResult>('/api/auth/login', { ...body, fingerprintId: fingerprint?.id }).pipe(
      tap((res) => {
        this.setSession(res.token, res.user);
        // It was turned off from another device, or by a password reset.
        if (fingerprint?.userId === res.user.id && res.fingerprintLinked === false) void this.fingerprint.forget();
      })
    );
  }

  /** Shows the fingerprint prompt and signs in to the account it is set up for. */
  async loginWithFingerprint() {
    const credential = await this.fingerprint.unlock();
    try {
      const res = await firstValueFrom(this.http.post<SignInResult>('/api/auth/login/fingerprint', credential));
      this.setSession(res.token, res.user);
      return res.user;
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401) await this.fingerprint.forget();
      throw error;
    }
  }

  refreshMe() {
    return this.http.get<{ user: SessionUser }>('/api/auth/me').pipe(tap((res) => this.updateUser(res.user)));
  }

  async logout() {
    try {
      await this.http.post('/api/auth/logout', {}).toPromise();
    } catch {
      /* ignore */
    }
    this.clear();
    await this.router.navigateByUrl('/welcome');
  }

  /** After Profile > Delete account: forgets the account on this phone (sign-in, fingerprint, remembered Buyer ID) and opens Welcome. */
  async accountDeleted() {
    const userId = this.user()?.id;
    if (userId != null && this.fingerprint.record()?.userId === userId) await this.fingerprint.forget();
    // Saved by the login screen's "Remember me" (pages/auth/login.page.ts).
    localStorage.removeItem('bc_remember_id');
    localStorage.removeItem('bc_login_method');
    this.clear();
    this.setLoginAs('buyer');
    await this.router.navigateByUrl('/welcome', { replaceUrl: true });
  }

  homeForRole(role?: Role) {
    if (!role) return this.isGuest() ? '/guest/home' : '/welcome';
    return role === 'buyer' ? '/tabs/home' : '/admin/dashboard';
  }
}
