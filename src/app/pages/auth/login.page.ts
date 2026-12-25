import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonSpinner, NavController } from '@ionic/angular';
import { PoweredByComponent } from '../../components/powered-by.component';
import { UpdateButtonComponent } from '../../components/update-button.component';
import { AuthService } from '../../core/auth.service';
import { FingerprintError, FingerprintService } from '../../core/fingerprint.service';
import { apiErrorMessage } from '../../core/http-error';

/** The Buyer ID or email saved by "Remember me", filled in on the next visit. */
const REMEMBERED_ID_KEY = 'bc_remember_id';
/** "pin" after a sign-in with the Security PIN, so the next visit offers the PIN again. */
const LOGIN_METHOD_KEY = 'bc_login_method';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, RouterLink, IonContent, IonIcon, IonSpinner, PoweredByComponent, UpdateButtonComponent],
  styleUrl: './login.page.scss',
  template: `
    <ion-content class="login-page">
      <div class="login-shell">
        <header class="login-hero">
          <svg class="hero-swirl" viewBox="0 0 160 200" aria-hidden="true">
            <path d="M150 4C112 18 96 52 116 74c18 20 46 6 38-16-9-24-52-20-72 8-24 34-6 78-44 104" />
          </svg>
          <span class="bc-logo-plate hero-brand"><img src="assets/brand/kkonnect-logo.png" alt="KKonnect" /></span>
          @if (adminMode()) {
            <h1>Log in to <em>manage</em> the KKonnect app.</h1>
          } @else {
            <h1>Log in to stay <em>on top of</em> your orders</h1>
          }

          <div class="hero-art" aria-hidden="true">
            <span class="art-orbit orbit-one"></span>
            <span class="art-orbit orbit-two"></span>
            <span class="art-card card-back"><ion-icon name="bag-handle-outline" /></span>
            <span class="art-card card-front">
              <img class="card-product-image" src="assets/products/koi/makhana-1.webp" alt="" />
            </span>
            <span class="art-sticker">FRESH<br />PICKS</span>
          </div>
        </header>

        <main class="login-sheet">
          <div class="sheet-inner">
            @if (adminMode()) {
              <h2>Admin Login</h2>
              <p class="sheet-sub">For Krishna Overseas staff, with your work email.</p>
            } @else {
              <h2>Login</h2>
              <p class="sheet-sub">New to KKonnect? <a routerLink="/welcome">Create account</a></p>
            }

            <form (ngSubmit)="submit()">
              <label class="field">
                <ion-icon name="person-outline" />
                <input
                  type="text"
                  name="identifier"
                  autocomplete="username"
                  autocapitalize="off"
                  spellcheck="false"
                  [placeholder]="adminMode() ? 'Email' : 'Buyer ID or email'"
                  [attr.aria-label]="adminMode() ? 'Email' : 'Buyer ID or email'"
                  [(ngModel)]="identifier"
                />
              </label>

              @if (usePin() && !adminMode()) {
                <label class="field">
                  <ion-icon name="keypad-outline" />
                  <input
                    class="pin-input"
                    type="password"
                    name="pin"
                    inputmode="numeric"
                    maxlength="6"
                    autocomplete="off"
                    placeholder="4 or 6-digit PIN"
                    aria-label="4 or 6-digit PIN"
                    [(ngModel)]="pin"
                  />
                </label>
              } @else {
              <label class="field">
                <ion-icon name="lock-closed-outline" />
                <input
                  [type]="showPassword() ? 'text' : 'password'"
                  name="password"
                  autocomplete="current-password"
                  placeholder="Password"
                  aria-label="Password"
                  [(ngModel)]="password"
                />
                <button
                  type="button"
                  class="field-toggle"
                  [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'"
                  (click)="showPassword.set(!showPassword())"
                >
                  <ion-icon [name]="showPassword() ? 'eye-off-outline' : 'eye-outline'" />
                </button>
              </label>
              }

              <div class="form-row">
                <label class="remember">
                  <input type="checkbox" name="remember" [(ngModel)]="remember" />
                  Remember me
                </label>
                <a routerLink="/forgot">Forgot password?</a>
              </div>

              @if (auth.sessionNotice() && !error()) {
                <p class="form-message notice">{{ auth.sessionNotice() }}</p>
              }
              @if (error()) {
                <p class="form-message error" role="alert">{{ error() }}</p>
              }

              <button type="submit" class="primary-button" [disabled]="busy()">
                @if (busy()) { <ion-spinner name="crescent" /> } @else { Login }
              </button>
              @if (fingerprintOn()) {
                <button type="button" class="fingerprint-button" [disabled]="busy()" (click)="signInWithFingerprint()">
                  <ion-icon name="finger-print-outline" /> Login with Fingerprint / Face ID
                </button>
              }
              <!-- Admin Login is with the password only: staff have no Security PIN or fingerprint sign-in. -->
              @if (!adminMode()) {
                <button type="button" class="method-switch" (click)="switchMethod()">
                  {{ usePin() ? 'Login with password instead' : 'Login with PIN instead' }}
                </button>
              }
            </form>

            @if (adminMode()) {
              <button type="button" class="method-switch buyer-switch" (click)="showBuyerLogin()">Buyer? Log in with your Buyer ID</button>
            } @else {
              <div class="divider"><span>First time here?</span></div>
              <a class="secondary-button" routerLink="/welcome">Register with Buyer Code</a>
              <button type="button" class="guest-button" (click)="continueAsGuest()">
                <span class="guest-icon" aria-hidden="true"><ion-icon name="person-outline" /></span>
                <span class="guest-copy"><strong>Continue as Guest</strong><span>Browse the catalog without an account</span></span>
                <ion-icon class="guest-chevron" name="chevron-forward-outline" aria-hidden="true" />
              </button>
              <button type="button" class="guest-button admin-entry" (click)="showAdminLogin()">
                <span class="guest-icon" aria-hidden="true"><ion-icon name="shield-checkmark-outline" /></span>
                <span class="guest-copy"><strong>Admin Login</strong><span>For Krishna Overseas staff</span></span>
                <ion-icon class="guest-chevron" name="chevron-forward-outline" aria-hidden="true" />
              </button>
            }
            <div style="margin-top:14px">
              <app-update-button variant="pill" />
            </div>
          </div>
          <app-powered-by class="sheet-footer" />
        </main>
      </div>
    </ion-content>
  `
})
export class LoginPage {
  protected auth = inject(AuthService);
  private router = inject(Router);
  private fingerprint = inject(FingerprintService);
  private nav = inject(NavController);
  private remembered = localStorage.getItem(REMEMBERED_ID_KEY) || '';
  // ?id= comes from the Welcome screen when an already activated Buyer Code is entered there.
  private givenId = inject(ActivatedRoute).snapshot.queryParamMap.get('id');
  private content = viewChild(IonContent);
  /** Admin Login (staff, with their email) instead of the buyers' login: AuthService.loginAs. */
  adminMode = computed(() => this.auth.loginAs() === 'admin');
  // Admin Login asks for an email, so a remembered Buyer ID is left out there.
  identifier = this.givenId || (this.adminMode() && !this.remembered.includes('@') ? '' : this.remembered);
  password = '';
  pin = '';
  remember = !!this.remembered;
  /** Sign in with the 4-digit Security PIN (set in Profile) instead of the password. */
  usePin = signal(localStorage.getItem(LOGIN_METHOD_KEY) === 'pin');
  // Signals, so the screen updates when an async sign-in finishes (the app runs without zone.js).
  busy = signal(false);
  error = signal('');
  showPassword = signal(false);
  fingerprintOn = computed(() => !this.adminMode() && !!this.fingerprint.record() && this.fingerprint.support() === 'ready');

  constructor() {
    // Opened from Welcome with a Buyer Code that is already registered: that is a buyer.
    if (this.givenId) this.auth.setLoginAs('buyer');
  }

  /** Asks for the fingerprint as the screen opens, unless it was opened to sign in to a given account. */
  async ionViewDidEnter() {
    await this.fingerprint.refreshSupport();
    if (this.fingerprintOn() && !this.givenId) await this.signInWithFingerprint();
  }

  async signInWithFingerprint() {
    if (this.busy()) return;
    this.error.set('');
    this.busy.set(true);
    try {
      const user = await this.auth.loginWithFingerprint();
      await this.router.navigateByUrl(this.auth.homeForRole(user.role));
    } catch (e) {
      this.error.set(e instanceof FingerprintError ? e.message : apiErrorMessage(e, 'Sign in failed'));
    } finally {
      this.busy.set(false);
    }
  }

  continueAsGuest() {
    void this.nav.navigateRoot('/guest/login');
  }

  /** Admin Login: the same screen, for staff with their email and password. */
  showAdminLogin() {
    this.auth.setLoginAs('admin');
    if (!this.identifier.includes('@')) this.identifier = '';
    this.error.set('');
    void this.content()?.scrollToTop(300);
  }

  showBuyerLogin() {
    this.auth.setLoginAs('buyer');
    if (!this.identifier) this.identifier = this.remembered;
    this.error.set('');
    void this.content()?.scrollToTop(300);
  }

  switchMethod() {
    this.usePin.set(!this.usePin());
    this.error.set('');
  }

  async submit() {
    const identifier = this.identifier.trim();
    const withPin = this.usePin() && !this.adminMode();
    if (!identifier || (withPin ? !this.pin : !this.password)) {
      this.error.set(
        withPin
          ? 'Enter your Buyer ID or email, and your PIN.'
          : this.adminMode()
            ? 'Enter your email and password.'
            : 'Enter your Buyer ID or email, and your password.'
      );
      return;
    }
    if (withPin && !/^\d{4}$|^\d{6}$/.test(this.pin)) {
      this.error.set('Enter your 4 or 6-digit PIN.');
      return;
    }
    this.error.set('');
    this.busy.set(true);
    let res;
    try {
      res = withPin
        ? await this.auth.loginWithPin(identifier, this.pin).toPromise()
        : await this.auth.login(identifier, this.password).toPromise();
      if (this.remember) localStorage.setItem(REMEMBERED_ID_KEY, identifier);
      else localStorage.removeItem(REMEMBERED_ID_KEY);
      localStorage.setItem(LOGIN_METHOD_KEY, withPin ? 'pin' : 'password');
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Sign in failed'));
      this.busy.set(false);
      return;
    }
    try {
      await this.router.navigateByUrl(this.auth.homeForRole(res?.user.role));
    } catch (navErr) {
      console.error('Navigation after login failed:', navErr);
      window.location.hash = `#${this.auth.homeForRole(res?.user.role)}`;
      window.location.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
