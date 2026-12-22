import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent, IonIcon, IonSpinner } from '@ionic/angular';
import { Observable, firstValueFrom } from 'rxjs';
import { PoweredByComponent } from '../../components/powered-by.component';
import { RegisterStepsComponent } from '../../components/register-steps.component';
import { ApiService, type RegistrationState } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { apiErrorMessage } from '../../core/http-error';
import { clearRegistration, readRegistration } from '../../core/registration-session';

type View = 'loading' | 'details' | 'email' | 'password' | 'done' | 'ended';

const STEP_NUMBER: Record<View, number> = { loading: 2, details: 2, email: 3, password: 4, done: 5, ended: 1 };

/**
 * First-time registration after the Buyer Code (see WelcomePage): confirm details, verify the
 * registered email, create a password. The server keeps the progress and refuses skipped steps;
 * this screen only shows the step it reports, or an earlier one after Back.
 */
@Component({
  selector: 'app-register',
  standalone: true,
  imports: [FormsModule, IonContent, IonIcon, IonSpinner, PoweredByComponent, RegisterStepsComponent],
  // The hero, sheet, pill fields, buttons and messages of the sign-in screen, plus this page's own.
  styleUrls: ['./login.page.scss', './register.page.scss'],
  template: `
    <ion-content class="login-page">
      <div class="login-shell registration">
        <header class="login-hero compact">
          <svg class="hero-swirl" viewBox="0 0 160 200" aria-hidden="true">
            <path d="M150 4C112 18 96 52 116 74c18 20 46 6 38-16-9-24-52-20-72 8-24 34-6 78-44 104" />
          </svg>
          <span class="bc-logo-plate hero-brand"><img src="assets/brand/krishna-overseas-logo.png" alt="Krishna Overseas Inc." /></span>
        </header>

        <main class="login-sheet">
          <div class="sheet-inner">
            <app-register-steps [current]="stepNumber()" />

            @switch (view()) {
              @case ('loading') {
                <div class="loading"><ion-spinner name="crescent" /></div>
                @if (error()) {
                  <p class="form-message error" role="alert">{{ error() }}</p>
                  <div class="actions"><button type="button" class="primary-button" (click)="load()">Try again</button></div>
                }
              }

              @case ('details') {
                <h2>Confirm your details</h2>
                <p class="sheet-sub">These are the details registered for {{ state()?.buyer?.buyerCode }}.</p>
                <dl class="buyer-details">
                  @for (row of details(); track row.label) {
                    <div [class.wide]="row.wide"><dt>{{ row.label }}</dt><dd>{{ row.value || row.empty || 'Not provided' }}</dd></div>
                  }
                </dl>
                <p class="hint">Something wrong? Contact support before you continue.</p>
                @if (error()) { <p class="form-message error" role="alert">{{ error() }}</p> }
                <div class="actions">
                  <button type="button" class="primary-button" [disabled]="busy()" (click)="confirmDetails()">
                    @if (busy()) { <ion-spinner name="crescent" /> } @else { Confirm Details }
                  </button>
                  <button type="button" class="back-button" [disabled]="busy()" (click)="backToCode()">Back</button>
                </div>
              }

              @case ('email') {
                <h2>Verify your email</h2>
                <p class="sheet-sub">{{
                  emailVerified()
                    ? 'You can continue to the next step.'
                    : codeSent()
                      ? 'Enter the 6-digit code to verify this email address.'
                      : 'We will send a 6-digit code to your registered email address.'
                }}</p>
                <form (ngSubmit)="submitEmail()">
                  <label class="field readonly">
                    <ion-icon name="mail-outline" />
                    <input type="email" [value]="state()?.email || ''" readonly aria-label="Registered email address" />
                    <ion-icon class="lock" name="lock-closed-outline" aria-hidden="true" />
                  </label>

                  @if (emailVerified()) {
                    <p class="form-message success" role="status">Your email address is verified.</p>
                  } @else if (codeSent()) {
                    @if (!state()?.otp?.emailed) {
                      <p class="form-message notice" role="status">
                        Test mode: this app is not set up to send email.
                        @if (devCode()) { Your code is <strong>{{ devCode() }}</strong> } @else { Use Resend OTP to see a new code. }
                      </p>
                    } @else if (!error()) {
                      <p class="form-message success" role="status">A verification code has been sent to your registered email address.</p>
                    }
                    <label class="field">
                      <ion-icon name="keypad-outline" />
                      <input
                        class="pin-input"
                        type="text"
                        name="otp"
                        inputmode="numeric"
                        maxlength="6"
                        autocomplete="one-time-code"
                        placeholder="6-digit code"
                        aria-label="6-digit verification code"
                        [(ngModel)]="otp"
                        (ngModelChange)="error.set('')"
                      />
                    </label>
                    <div class="form-row">
                      <span class="expiry" [class.expired]="!expiresIn()">{{
                        expiresIn() ? 'Code expires in ' + clock(expiresIn()) : 'This code has expired'
                      }}</span>
                      <button type="button" class="link-button" [disabled]="busy() || resendIn() > 0" (click)="sendCode()">
                        {{ resendIn() ? 'Resend OTP in ' + resendIn() + 's' : 'Resend OTP' }}
                      </button>
                    </div>
                  }
                  @if (error()) { <p class="form-message error" role="alert">{{ error() }}</p> }

                  <div class="actions">
                    <button type="submit" class="primary-button" [disabled]="busy()">
                      @if (busy()) {
                        <ion-spinner name="crescent" />
                      } @else {
                        {{ emailVerified() ? 'Continue' : codeSent() ? 'Verify OTP' : 'Verify Email' }}
                      }
                    </button>
                    <button type="button" class="back-button" [disabled]="busy()" (click)="show('details')">Back</button>
                  </div>
                </form>
              }

              @case ('password') {
                <h2>Create your password</h2>
                <p class="sheet-sub">You will log in with {{ state()?.email }} and this password.</p>
                <form (ngSubmit)="createAccount()">
                  <!-- Lets password managers save the login name with the password. -->
                  <input type="email" autocomplete="username" [value]="state()?.email || ''" readonly hidden />
                  @for (box of passwordFields; track box.name) {
                    <label class="field">
                      <ion-icon name="lock-closed-outline" />
                      <input
                        [type]="showPassword() ? 'text' : 'password'"
                        [name]="box.name"
                        [attr.name]="box.name"
                        autocomplete="new-password"
                        [placeholder]="box.label"
                        [attr.aria-label]="box.label"
                        [ngModel]="box.value()"
                        (ngModelChange)="box.value.set($event); error.set('')"
                      />
                      <button
                        type="button"
                        class="field-toggle"
                        [attr.aria-label]="showPassword() ? 'Hide passwords' : 'Show passwords'"
                        (click)="showPassword.set(!showPassword())"
                      >
                        <ion-icon [name]="showPassword() ? 'eye-off-outline' : 'eye-outline'" />
                      </button>
                    </label>
                  }
                  <ul class="password-rules" aria-label="Password requirements">
                    @for (rule of passwordRules(); track rule.label) {
                      <li [class.met]="rule.met">
                        <ion-icon [name]="rule.met ? 'checkmark-circle-outline' : 'ellipse-outline'" aria-hidden="true" />{{ rule.label }}
                      </li>
                    }
                  </ul>
                  @if (error()) { <p class="form-message error" role="alert">{{ error() }}</p> }
                  <div class="actions">
                    <button type="submit" class="primary-button" [disabled]="busy()">
                      @if (busy()) { <ion-spinner name="crescent" /> } @else { Create Account }
                    </button>
                    <button type="button" class="back-button" [disabled]="busy()" (click)="show('email')">Back</button>
                  </div>
                </form>
              }

              @case ('done') {
                <div class="finished" role="status">
                  <ion-icon name="checkmark-circle-outline" aria-hidden="true" />
                  <h2>Account created</h2>
                  <p class="sheet-sub">Your account has been created successfully. You can now log in.</p>
                </div>
                <div class="actions"><button type="button" class="primary-button" (click)="goToLogin()">Go to Login</button></div>
              }

              @case ('ended') {
                <h2>Start again</h2>
                <p class="sheet-sub">{{ error() || 'Enter your Buyer Code to start your registration.' }}</p>
                <div class="actions"><button type="button" class="primary-button" (click)="backToCode()">Enter Buyer Code</button></div>
              }
            }
          </div>
          <app-powered-by class="sheet-footer" />
        </main>
      </div>
    </ion-content>
  `
})
export class RegisterPage implements OnDestroy {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private token = '';

  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  view = signal<View>('loading');
  state = signal<RegistrationState | null>(null);
  busy = signal(false);
  error = signal('');
  devCode = signal('');
  showPassword = signal(false);
  otp = '';
  private password = signal('');
  private confirm = signal('');
  passwordFields = [
    { name: 'password', label: 'New password', value: this.password },
    { name: 'confirm', label: 'Confirm password', value: this.confirm }
  ];

  stepNumber = computed(() => STEP_NUMBER[this.view()]);
  emailVerified = computed(() => this.state()?.step === 'password');
  codeSent = computed(() => !!this.state()?.otp);

  /** Read-only details, straight from the buyer's record. */
  details = computed(() => {
    const buyer = this.state()?.buyer;
    if (!buyer) return [];
    return [
      { label: 'Buyer Name', value: buyer.name, wide: true },
      { label: 'Company / Business Name', value: buyer.company, wide: true },
      { label: 'Email ID', value: buyer.maskedEmail, wide: true },
      { label: 'Mobile Number', value: buyer.maskedMobile, wide: false },
      { label: 'Sales Person', value: buyer.salesPerson, wide: false, empty: 'Not assigned yet' },
      { label: 'Address', value: buyer.address, wide: true },
      { label: 'City', value: buyer.city, wide: false },
      { label: 'State', value: buyer.state, wide: false },
      { label: 'Country', value: buyer.country, wide: false },
      { label: 'PIN Code', value: buyer.postalCode, wide: false }
    ];
  });

  /** The server's password rules (registrationPasswordError in server/index.js), ticked off as they are met. */
  passwordRules = computed(() => {
    const password = this.password();
    const bytes = new TextEncoder().encode(password).length;
    return [
      { label: '12 to 72 characters', met: password.length >= 12 && bytes <= 72 },
      { label: 'Uppercase and lowercase letters', met: /[a-z]/.test(password) && /[A-Z]/.test(password) },
      { label: 'At least one number', met: /\d/.test(password) },
      { label: 'At least one symbol, such as @ # $ !', met: /[^A-Za-z0-9]/.test(password) },
      { label: 'Both passwords match', met: !!password && password === this.confirm() }
    ];
  });

  // Clocks for the emailed code: when it expires and can be sent again, against a time updated every second.
  private expiresAt = signal(0);
  private resendAt = signal(0);
  private now = signal(Date.now());
  private timer = setInterval(() => this.now.set(Date.now()), 1000);
  expiresIn = computed(() => Math.max(0, Math.ceil((this.expiresAt() - this.now()) / 1000)));
  resendIn = computed(() => Math.max(0, Math.ceil((this.resendAt() - this.now()) / 1000)));

  ngOnDestroy() {
    clearInterval(this.timer);
  }

  ionViewWillEnter() {
    void this.load();
  }

  clock(seconds: number) {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  show(view: View) {
    this.error.set('');
    this.view.set(view);
  }

  /** Opens the step the server says this registration has reached. */
  async load() {
    this.show('loading');
    this.token = readRegistration()?.token || '';
    if (!this.token) return this.show('ended');
    await this.run(this.api.registrationState(this.token), 'Could not load your registration', (state) => this.show(state.step));
  }

  confirmDetails() {
    return this.run(this.api.confirmRegistrationDetails(this.token), 'Could not confirm your details', () => this.show('email'));
  }

  submitEmail() {
    if (this.emailVerified()) return this.show('password');
    return this.codeSent() ? this.verifyCode() : this.sendCode();
  }

  sendCode() {
    return this.run(this.api.sendRegistrationOtp(this.token), 'Could not send the code', (state) => {
      this.otp = '';
      this.devCode.set(state.devOtp || '');
    });
  }

  private verifyCode() {
    const code = this.otp.trim();
    if (!/^\d{6}$/.test(code)) return this.error.set('Enter the 6-digit code.');
    return this.run(this.api.verifyRegistrationOtp(this.token, code), 'Could not verify the code', () => {
      this.otp = '';
      this.devCode.set('');
      this.show('password');
    });
  }

  async createAccount() {
    const missing = this.passwordRules().filter((rule) => !rule.met);
    if (missing.length) {
      const onlyMismatch = missing.length === 1 && missing[0]?.label === 'Both passwords match';
      return this.error.set(onlyMismatch ? 'The passwords do not match.' : 'Your password does not meet all the requirements above.');
    }
    this.error.set('');
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.register({ registrationToken: this.token, password: this.password() }));
      clearRegistration();
      this.password.set('');
      this.confirm.set('');
      this.show('done');
    } catch (error) {
      this.fail(error, 'Could not create your account');
    } finally {
      this.busy.set(false);
    }
  }

  backToCode() {
    void this.router.navigateByUrl('/welcome');
  }

  goToLogin(notice = '') {
    const id = this.state()?.email || this.state()?.buyer.buyerCode;
    this.auth.sessionNotice.set(notice);
    void this.router.navigate(['/login'], { queryParams: id ? { id } : {}, replaceUrl: true });
  }

  /** Runs one step and keeps the state it returns. */
  private async run(request: Observable<RegistrationState>, fallback: string, done: (state: RegistrationState) => void) {
    this.error.set('');
    this.busy.set(true);
    try {
      const state = await firstValueFrom(request);
      const now = Date.now();
      this.state.set(state);
      this.now.set(now);
      this.expiresAt.set(now + (state.otp?.expiresIn ?? 0) * 1000);
      this.resendAt.set(now + (state.otp?.resendIn ?? 0) * 1000);
      done(state);
    } catch (error) {
      this.fail(error, fallback);
    } finally {
      this.busy.set(false);
    }
  }

  private fail(error: unknown, fallback: string) {
    const message = apiErrorMessage(error, fallback);
    const code = error instanceof HttpErrorResponse ? error.error?.code : '';
    if (code === 'linked') {
      clearRegistration();
      return this.goToLogin(message);
    }
    if (code === 'session') {
      clearRegistration();
      this.view.set('ended');
    }
    this.error.set(message);
  }
}
