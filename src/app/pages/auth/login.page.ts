import { Component, OnDestroy, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonSpinner, NavController } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { PoweredByComponent } from '../../components/powered-by.component';
import { UpdateButtonComponent } from '../../components/update-button.component';
import { AuthService } from '../../core/auth.service';
import { COUNTRY_CODES, joinPhoneNumber } from '../../core/country-codes';
import { FingerprintError, FingerprintService } from '../../core/fingerprint.service';
import { apiErrorMessage } from '../../core/http-error';

/** The Buyer ID or email saved by "Remember me", filled in on the next visit. */
const REMEMBERED_ID_KEY = 'bc_remember_id';
/** "pin" or "whatsapp" after signing in with that method, so the next visit offers it again. */
const LOGIN_METHOD_KEY = 'bc_login_method';
type LoginMethod = 'password' | 'pin' | 'whatsapp';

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

            @if (!adminMode()) {
              <div class="login-tabs" role="tablist" aria-label="Login method">
                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="loginMethod() === 'password'"
                  [class.active]="loginMethod() === 'password'"
                  (click)="selectMethod('password')"
                >Password</button>
                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="loginMethod() === 'pin'"
                  [class.active]="loginMethod() === 'pin'"
                  (click)="selectMethod('pin')"
                >PIN</button>
                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="loginMethod() === 'whatsapp'"
                  [class.active]="loginMethod() === 'whatsapp'"
                  (click)="selectMethod('whatsapp')"
                >WhatsApp OTP</button>
              </div>
            }

            @if (loginMethod() === 'whatsapp' && !adminMode()) {
              <form (ngSubmit)="otpSent() ? verifyOtp() : sendOtp()">
                @if (!otpSent()) {
                  <div class="field phone-field">
                    <select class="cc-select" name="waCountryCode" aria-label="Country code" [(ngModel)]="waCountryCode">
                      @for (c of countryCodes; track c.iso) {
                        <option [value]="c.code">{{ c.flag }} {{ c.code }}</option>
                      }
                    </select>
                    <input
                      type="tel"
                      name="waPhone"
                      inputmode="tel"
                      autocomplete="tel-national"
                      placeholder="WhatsApp mobile number"
                      aria-label="WhatsApp mobile number"
                      [(ngModel)]="waPhone"
                    />
                  </div>
                } @else {
                  <p class="form-message notice wa-sent-note">
                    <ion-icon name="logo-whatsapp" aria-hidden="true" />
                    <span>Enter the 6-digit OTP sent to <strong>{{ waMaskedPhone() }}</strong>.</span>
                  </p>
                  <label class="field">
                    <ion-icon name="shield-checkmark-outline" />
                    <input
                      class="pin-input"
                      type="text"
                      name="waOtp"
                      inputmode="numeric"
                      maxlength="6"
                      autocomplete="one-time-code"
                      placeholder="6-digit OTP"
                      aria-label="6-digit OTP"
                      [(ngModel)]="waOtp"
                    />
                  </label>
                  <div class="form-row wa-meta-row">
                    <button type="button" class="wa-link" (click)="resetOtp()">Change number</button>
                    @if (waResendIn() > 0) {
                      <span class="wa-timer">Resend in {{ waResendIn() }}s</span>
                    } @else {
                      <button type="button" class="wa-link" [disabled]="busy()" (click)="sendOtp()">Resend OTP</button>
                    }
                  </div>
                }

                @if (auth.sessionNotice() && !error()) {
                  <p class="form-message notice">{{ auth.sessionNotice() }}</p>
                }
                @if (error()) {
                  <p class="form-message error" role="alert">{{ error() }}</p>
                }

                <button type="submit" class="primary-button wa-button" [disabled]="busy()">
                  @if (busy()) {
                    <ion-spinner name="crescent" />
                  } @else if (otpSent()) {
                    Verify &amp; Login
                  } @else {
                    <ion-icon name="logo-whatsapp" aria-hidden="true" /> Send OTP on WhatsApp
                  }
                </button>
              </form>
            } @else {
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
            </form>
            }
            @if (fingerprintOn() && loginMethod() === 'whatsapp') {
              <button type="button" class="fingerprint-button" style="margin-top:10px;width:100%" [disabled]="busy()" (click)="signInWithFingerprint()">
                <ion-icon name="finger-print-outline" /> Login with Fingerprint / Face ID
              </button>
            }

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
export class LoginPage implements OnDestroy {
  protected auth = inject(AuthService);
  private router = inject(Router);
  private fingerprint = inject(FingerprintService);
  private nav = inject(NavController);
  private remembered = localStorage.getItem(REMEMBERED_ID_KEY) || '';
  // ?id= comes from the Welcome screen when an already activated Buyer Code is entered there.
  private givenId = inject(ActivatedRoute).snapshot.queryParamMap.get('id');
  private content = viewChild(IonContent);
  readonly countryCodes = COUNTRY_CODES;
  /** Unified login screen: buyers and admins/staff both sign in here; role determines where they land. */
  adminMode = computed(() => false);
  identifier = this.givenId || this.remembered;
  password = '';
  pin = '';
  remember = !!this.remembered;
  /** Active buyer login tab: Password, PIN, or WhatsApp OTP. */
  loginMethod = signal<LoginMethod>(this.readInitialMethod());
  usePin = computed(() => this.loginMethod() === 'pin');
  /** WhatsApp OTP state (server-side send via Kriscel WA API). */
  waCountryCode = '+91';
  waPhone = '';
  waOtp = '';
  otpSent = signal(false);
  waMaskedPhone = signal('');
  waResendIn = signal(0);
  private waTimer: ReturnType<typeof setInterval> | null = null;
  // Signals, so the screen updates when an async sign-in finishes (the app runs without zone.js).
  busy = signal(false);
  error = signal('');
  showPassword = signal(false);
  fingerprintOn = computed(() => !this.adminMode() && !!this.fingerprint.record() && this.fingerprint.support() === 'ready');

  constructor() {
    // Opened from Welcome with a Buyer Code that is already registered: that is a buyer.
    if (this.givenId) this.auth.setLoginAs('buyer');
  }

  ngOnDestroy() {
    this.stopWaTimer();
  }

  private readInitialMethod(): LoginMethod {
    const saved = localStorage.getItem(LOGIN_METHOD_KEY);
    if (saved === 'pin' || saved === 'whatsapp') return saved;
    return 'password';
  }

  selectMethod(method: LoginMethod) {
    this.loginMethod.set(method);
    this.error.set('');
  }

  private startWaTimer(seconds: number) {
    this.stopWaTimer();
    this.waResendIn.set(Math.max(0, Math.ceil(seconds)));
    if (this.waResendIn() <= 0) return;
    this.waTimer = setInterval(() => {
      const next = this.waResendIn() - 1;
      if (next <= 0) {
        this.waResendIn.set(0);
        this.stopWaTimer();
      } else {
        this.waResendIn.set(next);
      }
    }, 1000);
  }

  private stopWaTimer() {
    if (this.waTimer) {
      clearInterval(this.waTimer);
      this.waTimer = null;
    }
  }

  resetOtp() {
    this.otpSent.set(false);
    this.waOtp = '';
    this.waMaskedPhone.set('');
    this.waResendIn.set(0);
    this.stopWaTimer();
    this.error.set('');
  }

  async sendOtp() {
    const digits = this.waPhone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      this.error.set('Enter a valid WhatsApp mobile number.');
      return;
    }
    const phone = joinPhoneNumber(this.waCountryCode, digits);
    this.error.set('');
    this.busy.set(true);
    try {
      const res = await firstValueFrom(this.auth.sendWhatsAppOtp(phone, this.waCountryCode));
      this.waMaskedPhone.set(res.maskedPhone || phone);
      this.waOtp = '';
      this.otpSent.set(true);
      this.startWaTimer(res.resendIn || 60);
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not send OTP on WhatsApp. Please try again.'));
    } finally {
      this.busy.set(false);
    }
  }

  async verifyOtp() {
    const otp = this.waOtp.trim();
    if (!/^\d{6}$/.test(otp)) {
      this.error.set('Enter the 6-digit OTP.');
      return;
    }
    const phone = joinPhoneNumber(this.waCountryCode, this.waPhone.replace(/\D/g, ''));
    this.error.set('');
    this.busy.set(true);
    let res;
    try {
      res = await firstValueFrom(this.auth.verifyWhatsAppOtp(phone, otp, this.waCountryCode));
      this.stopWaTimer();
      localStorage.setItem(LOGIN_METHOD_KEY, 'whatsapp');
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'OTP verification failed.'));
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
    this.selectMethod(this.usePin() ? 'password' : 'pin');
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
