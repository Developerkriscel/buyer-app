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
import { COUNTRY_CODES, joinPhoneNumber } from '../../core/country-codes';
import { FingerprintCredential, FingerprintError, FingerprintService } from '../../core/fingerprint.service';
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
          <span class="bc-logo-plate hero-brand"><img src="assets/brand/kkonnect-logo.png" alt="KKonnect" /></span>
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
                    @if (row.editable === 'email') {
                      <div class="wide">
                        <div class="detail-row-head">
                          <dt>{{ row.label }}</dt>
                          <div class="detail-actions">
                            @if (emailChangeVerified()) {
                              <span class="verified-badge"><ion-icon name="checkmark-circle" aria-hidden="true" />Verified</span>
                            }
                            <button
                              type="button"
                              class="edit-chip"
                              [disabled]="busy() || emailBusy()"
                              (click)="editingEmail() ? cancelEmailEdit() : openEmailEdit()"
                            >
                              <ion-icon [name]="editingEmail() ? 'close-outline' : 'create-outline'" aria-hidden="true" />
                              {{ editingEmail() ? 'Close' : 'Edit' }}
                            </button>
                          </div>
                        </div>
                        <dd>{{ row.value || 'Not provided' }}</dd>
                        @if (emailChangeSuccess() && !editingEmail()) {
                          <p class="contact-edit-msg success" role="status">{{ emailChangeSuccess() }}</p>
                        }
                        @if (editingEmail()) {
                          <div class="contact-edit-card">
                            <div class="contact-edit-head">
                              <strong>Change Email Address</strong>
                            </div>
                            <p class="contact-edit-note">
                              {{
                                emailOtpSent()
                                  ? 'Enter the 6-digit OTP sent to ' + (state()?.emailChange?.maskedTarget || newEmail()) + '.'
                                  : 'We will send a 6-digit verification code to your new email address before updating it.'
                              }}
                            </p>
                            <label class="field">
                              <ion-icon name="mail-outline" />
                              <input
                                type="email"
                                name="newEmail"
                                autocomplete="email"
                                placeholder="New email address"
                                aria-label="New email address"
                                [disabled]="emailBusy() || emailOtpSent()"
                                [ngModel]="newEmail()"
                                (ngModelChange)="newEmail.set($event); emailChangeError.set('')"
                              />
                            </label>
                            @if (emailOtpSent()) {
                              <label class="field">
                                <ion-icon name="keypad-outline" />
                                <input
                                  class="pin-input"
                                  type="text"
                                  name="emailOtp"
                                  inputmode="numeric"
                                  maxlength="6"
                                  autocomplete="one-time-code"
                                  placeholder="6-digit OTP"
                                  aria-label="Email verification OTP"
                                  [disabled]="emailBusy()"
                                  [ngModel]="emailOtp()"
                                  (ngModelChange)="emailOtp.set($event); emailChangeError.set('')"
                                />
                              </label>
                              <div class="form-row">
                                <span class="expiry" [class.expired]="!emailExpiresIn()">{{
                                  emailExpiresIn() ? 'Expires in ' + clock(emailExpiresIn()) : 'OTP expired'
                                }}</span>
                                <button
                                  type="button"
                                  class="link-button"
                                  [disabled]="emailBusy() || emailResendIn() > 0"
                                  (click)="sendEmailChange()"
                                >
                                  {{ emailResendIn() ? 'Resend in ' + emailResendIn() + 's' : 'Resend OTP' }}
                                </button>
                              </div>
                            }
                            @if (emailChangeError()) {
                              <p class="contact-edit-msg error" role="alert">{{ emailChangeError() }}</p>
                            }
                            <div class="contact-edit-actions">
                              @if (!emailOtpSent()) {
                                <button type="button" class="primary-button" [disabled]="emailBusy()" (click)="sendEmailChange()">
                                  @if (emailBusy()) { <ion-spinner name="crescent" /> } @else { Send OTP }
                                </button>
                              } @else {
                                <button type="button" class="primary-button" [disabled]="emailBusy()" (click)="verifyEmailChange()">
                                  @if (emailBusy()) { <ion-spinner name="crescent" /> } @else { Verify Email OTP }
                                </button>
                              }
                              <button type="button" class="back-button" [disabled]="emailBusy()" (click)="cancelEmailEdit()">Cancel</button>
                            </div>
                          </div>
                        }
                      </div>
                    } @else if (row.editable === 'mobile') {
                      <div class="wide">
                        <div class="detail-row-head">
                          <dt>{{ row.label }}</dt>
                          <div class="detail-actions">
                            @if (mobileChangeVerified()) {
                              <span class="verified-badge"><ion-icon name="checkmark-circle" aria-hidden="true" />Verified</span>
                            }
                            <button
                              type="button"
                              class="edit-chip"
                              [disabled]="busy() || mobileBusy()"
                              (click)="editingMobile() ? cancelMobileEdit() : openMobileEdit()"
                            >
                              <ion-icon [name]="editingMobile() ? 'close-outline' : 'create-outline'" aria-hidden="true" />
                              {{ editingMobile() ? 'Close' : 'Edit' }}
                            </button>
                          </div>
                        </div>
                        <dd>{{ row.value || 'Not provided' }}</dd>
                        @if (mobileChangeSuccess() && !editingMobile()) {
                          <p class="contact-edit-msg success" role="status">{{ mobileChangeSuccess() }}</p>
                        }
                        @if (editingMobile()) {
                          <div class="contact-edit-card">
                            <div class="contact-edit-head">
                              <strong>Change Mobile Number</strong>
                            </div>
                            <p class="contact-edit-note">
                              {{
                                mobileOtpSent()
                                  ? 'Enter the 6-digit OTP sent to ' + (state()?.mobileChange?.maskedTarget || newMobile()) + '.'
                                  : 'We will send a 6-digit verification code via SMS to your new mobile number before updating it.'
                              }}
                            </p>
                            <label class="field">
                              <select
                                class="cc-select"
                                name="mobileCountryCode"
                                aria-label="Country code"
                                [disabled]="mobileBusy() || mobileOtpSent()"
                                [ngModel]="mobileCountryCode()"
                                (ngModelChange)="mobileCountryCode.set($event); mobileChangeError.set('')"
                              >
                                @for (c of countryCodes; track c.iso) {
                                  <option [value]="c.code">{{ c.flag }} {{ c.code }}</option>
                                }
                              </select>
                              <input
                                type="tel"
                                name="newMobile"
                                inputmode="numeric"
                                autocomplete="tel-national"
                                placeholder="Mobile number"
                                aria-label="New mobile number"
                                [disabled]="mobileBusy() || mobileOtpSent()"
                                [ngModel]="newMobile()"
                                (ngModelChange)="newMobile.set($event); mobileChangeError.set('')"
                              />
                            </label>
                            @if (mobileOtpSent()) {
                              <label class="field">
                                <ion-icon name="keypad-outline" />
                                <input
                                  class="pin-input"
                                  type="text"
                                  name="mobileOtp"
                                  inputmode="numeric"
                                  maxlength="6"
                                  autocomplete="one-time-code"
                                  placeholder="6-digit OTP"
                                  aria-label="Mobile verification OTP"
                                  [disabled]="mobileBusy()"
                                  [ngModel]="mobileOtp()"
                                  (ngModelChange)="mobileOtp.set($event); mobileChangeError.set('')"
                                />
                              </label>
                              <div class="form-row">
                                <span class="expiry" [class.expired]="!mobileExpiresIn()">{{
                                  mobileExpiresIn() ? 'Expires in ' + clock(mobileExpiresIn()) : 'OTP expired'
                                }}</span>
                                <button
                                  type="button"
                                  class="link-button"
                                  [disabled]="mobileBusy() || mobileResendIn() > 0"
                                  (click)="sendMobileChange()"
                                >
                                  {{ mobileResendIn() ? 'Resend in ' + mobileResendIn() + 's' : 'Resend OTP' }}
                                </button>
                              </div>
                            }
                            @if (mobileChangeError()) {
                              <p class="contact-edit-msg error" role="alert">{{ mobileChangeError() }}</p>
                            }
                            <div class="contact-edit-actions">
                              @if (!mobileOtpSent()) {
                                <button type="button" class="primary-button" [disabled]="mobileBusy()" (click)="sendMobileChange()">
                                  @if (mobileBusy()) { <ion-spinner name="crescent" /> } @else { Send OTP }
                                </button>
                              } @else {
                                <button type="button" class="primary-button" [disabled]="mobileBusy()" (click)="verifyMobileChange()">
                                  @if (mobileBusy()) { <ion-spinner name="crescent" /> } @else { Verify Mobile OTP }
                                </button>
                              }
                              <button type="button" class="back-button" [disabled]="mobileBusy()" (click)="cancelMobileEdit()">Cancel</button>
                            </div>
                          </div>
                        }
                      </div>
                    } @else {
                      <div [class.wide]="row.wide"><dt>{{ row.label }}</dt><dd>{{ row.value || row.empty || 'Not provided' }}</dd></div>
                    }
                  }
                </dl>
                <p class="hint">{{
                  hasPendingContactEdit()
                    ? 'Verify or cancel your pending email/mobile change before continuing.'
                    : 'Use Edit above to update and verify your email or mobile number before continuing.'
                }}</p>
                @if (error()) { <p class="form-message error" role="alert">{{ error() }}</p> }
                <div class="actions">
                  <button
                    type="button"
                    class="primary-button"
                    [disabled]="busy() || emailBusy() || mobileBusy() || hasPendingContactEdit()"
                    (click)="confirmDetails()"
                  >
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
                <h2>Create Your Login Credentials</h2>
                <p class="sheet-sub">
                  Choose at least one login method to secure your account. You can select Password, PIN, Fingerprint/Face ID, or combine them.
                </p>
                <form (ngSubmit)="createAccount()">
                  <!-- Lets password managers save the login name with the password. -->
                  <input type="email" autocomplete="username" [value]="state()?.email || ''" readonly hidden />

                  <!-- 1. Password (Optional) -->
                  <section class="auth-method-card" [class.enabled]="passwordValid()">
                    <div class="auth-method-head">
                      <div>
                        <strong>Password</strong>
                        <span class="optional-tag">Optional</span>
                      </div>
                      @if (passwordValid()) {
                        <span class="verified-badge"><ion-icon name="checkmark-circle" aria-hidden="true" />Enabled</span>
                      }
                    </div>
                    <p class="auth-method-sub">Use a strong password to log in from any device.</p>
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
                    @if (passwordStarted()) {
                      <div class="strength-wrap" aria-label="Password strength">
                        <div class="strength-track">
                          <span class="strength-fill" [class]="'strength-' + passwordStrength().level" [style.width.%]="passwordStrength().pct"></span>
                        </div>
                        <span class="strength-label">{{ passwordStrength().label }}</span>
                      </div>
                      <ul class="password-rules" aria-label="Password requirements">
                        @for (rule of passwordRules(); track rule.label) {
                          <li [class.met]="rule.met">
                            <ion-icon [name]="rule.met ? 'checkmark-circle-outline' : 'ellipse-outline'" aria-hidden="true" />{{ rule.label }}
                          </li>
                        }
                      </ul>
                    }
                  </section>

                  <!-- 2. PIN (Optional) -->
                  <section class="auth-method-card" [class.enabled]="pinValid()">
                    <div class="auth-method-head">
                      <div>
                        <strong>PIN Login</strong>
                        <span class="optional-tag">Optional</span>
                      </div>
                      @if (pinValid()) {
                        <span class="verified-badge"><ion-icon name="checkmark-circle" aria-hidden="true" />Enabled</span>
                      }
                    </div>
                    <p class="auth-method-sub">Choose a 4-digit or 6-digit PIN for quick sign-in.</p>
                    <div class="pin-length-toggle" role="radiogroup" aria-label="PIN length">
                      <button
                        type="button"
                        [class.active]="pinLength() === 4"
                        (click)="setPinLength(4)"
                      >4-Digit PIN</button>
                      <button
                        type="button"
                        [class.active]="pinLength() === 6"
                        (click)="setPinLength(6)"
                      >6-Digit PIN</button>
                    </div>
                    <label class="field">
                      <ion-icon name="keypad-outline" />
                      <input
                        class="pin-input"
                        [type]="showPin() ? 'text' : 'password'"
                        name="regPin"
                        inputmode="numeric"
                        [attr.maxlength]="pinLength()"
                        autocomplete="off"
                        [placeholder]="'Enter ' + pinLength() + '-digit PIN'"
                        [attr.aria-label]="'Enter ' + pinLength() + '-digit PIN'"
                        [ngModel]="pin()"
                        (ngModelChange)="onPinInput($event, 'pin')"
                      />
                      <button
                        type="button"
                        class="field-toggle"
                        [attr.aria-label]="showPin() ? 'Hide PIN' : 'Show PIN'"
                        (click)="showPin.set(!showPin())"
                      >
                        <ion-icon [name]="showPin() ? 'eye-off-outline' : 'eye-outline'" />
                      </button>
                    </label>
                    <label class="field">
                      <ion-icon name="keypad-outline" />
                      <input
                        class="pin-input"
                        [type]="showPin() ? 'text' : 'password'"
                        name="regPinConfirm"
                        inputmode="numeric"
                        [attr.maxlength]="pinLength()"
                        autocomplete="off"
                        [placeholder]="'Confirm ' + pinLength() + '-digit PIN'"
                        [attr.aria-label]="'Confirm ' + pinLength() + '-digit PIN'"
                        [ngModel]="pinConfirm()"
                        (ngModelChange)="onPinInput($event, 'confirm')"
                      />
                    </label>
                    @if (pinStarted() && pinError()) {
                      <p class="contact-edit-msg error" role="alert">{{ pinError() }}</p>
                    }
                  </section>

                  <!-- 3. Biometric Login (Optional) -->
                  <section class="auth-method-card" [class.enabled]="biometricEnabled()">
                    <div class="auth-method-head">
                      <div>
                        <strong>Biometric Login</strong>
                        <span class="optional-tag">Optional</span>
                      </div>
                      @if (biometricEnabled()) {
                        <span class="verified-badge"><ion-icon name="checkmark-circle" aria-hidden="true" />Enabled</span>
                      }
                    </div>
                    <p class="auth-method-sub">
                      @if (biometricEnabled()) {
                        Fingerprint / Face ID is enabled on this device. No biometric data is ever stored on the server.
                      } @else if (biometricUnavailableReason()) {
                        {{ biometricUnavailableReason() }}. You can also enable it later in Profile settings.
                      } @else {
                        Use your device's Fingerprint or Face ID for fast, hardware-secured sign-in.
                      }
                    </p>
                    @if (biometricError()) {
                      <p class="contact-edit-msg error" role="alert">{{ biometricError() }}</p>
                    }
                    <div class="contact-edit-actions">
                      @if (biometricEnabled()) {
                        <button type="button" class="back-button" [disabled]="busy() || biometricBusy()" (click)="removeBiometricSetup()">
                          Disable Biometric Login
                        </button>
                      } @else {
                        <button
                          type="button"
                          class="back-button bio-button"
                          [disabled]="busy() || biometricBusy() || !!biometricUnavailableReason()"
                          (click)="enableBiometricSetup()"
                        >
                          @if (biometricBusy()) {
                            <ion-spinner name="crescent" />
                          } @else {
                            <ion-icon name="finger-print-outline" aria-hidden="true" /> Enable Fingerprint / Face ID
                          }
                        </button>
                      }
                    </div>
                  </section>

                  <p class="auth-summary" [class.ready]="canCreateAccount()">
                    @if (enabledMethodsLabel()) {
                      Enabled: <strong>{{ enabledMethodsLabel() }}</strong>
                    } @else {
                      No login method configured yet — enable at least one above.
                    }
                  </p>

                  @if (error()) { <p class="form-message error" role="alert">{{ error() }}</p> }
                  <div class="actions">
                    <button type="submit" class="primary-button" [disabled]="busy() || biometricBusy() || !canCreateAccount()">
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
  private fingerprint = inject(FingerprintService);
  private router = inject(Router);
  private token = '';

  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  view = signal<View>('loading');
  state = signal<RegistrationState | null>(null);
  busy = signal(false);
  error = signal('');
  devCode = signal('');
  showPassword = signal(false);
  showPin = signal(false);
  otp = '';
  private password = signal('');
  private confirm = signal('');
  passwordFields = [
    { name: 'password', label: 'Create password', value: this.password },
    { name: 'confirm', label: 'Confirm password', value: this.confirm }
  ];

  // Optional 4/6-digit PIN setup
  pinLength = signal<4 | 6>(4);
  pin = signal('');
  pinConfirm = signal('');

  // Optional native biometric setup (device-bound credential, never biometric templates)
  biometricBusy = signal(false);
  biometricError = signal('');
  private biometricCred = signal<FingerprintCredential | null>(null);
  biometricEnabled = computed(() => !!this.biometricCred());
  biometricUnavailableReason = computed(() => {
    const support = this.fingerprint.support();
    if (support === 'ready') return '';
    if (support === 'not-enrolled') return 'No Fingerprint or Face ID is enrolled in your phone settings yet.';
    return this.fingerprint.unavailable() || 'Biometric login is not supported on this device.';
  });

  stepNumber = computed(() => STEP_NUMBER[this.view()]);
  emailVerified = computed(() => this.state()?.step === 'password' || !!this.state()?.contactVerified?.email);
  emailChangeVerified = computed(() => !!this.state()?.contactVerified?.email);
  mobileChangeVerified = computed(() => !!this.state()?.contactVerified?.mobile);
  codeSent = computed(() => !!this.state()?.otp);

  // Independent state for Change Email Address & Change Mobile Number OTP flows.
  editingEmail = signal(false);
  emailOtpSent = signal(false);
  emailBusy = signal(false);
  emailChangeError = signal('');
  emailChangeSuccess = signal('');
  newEmail = signal('');
  emailOtp = signal('');
  private emailExpiresAt = signal(0);
  private emailResendAt = signal(0);

  countryCodes = COUNTRY_CODES;
  mobileCountryCode = signal('+91');
  editingMobile = signal(false);
  mobileOtpSent = signal(false);
  mobileBusy = signal(false);
  mobileChangeError = signal('');
  mobileChangeSuccess = signal('');
  newMobile = signal('');
  mobileOtp = signal('');
  private mobileExpiresAt = signal(0);
  private mobileResendAt = signal(0);

  hasPendingContactEdit = computed(
    () => this.editingEmail() || this.editingMobile() || !!this.state()?.emailChange || !!this.state()?.mobileChange
  );

  /** Details from the buyer's record, with independent OTP-verified Edit actions for email and mobile. */
  details = computed(() => {
    const buyer = this.state()?.buyer;
    if (!buyer) return [];
    return [
      { label: 'Buyer Name', value: buyer.name, wide: true, editable: '' },
      { label: 'Company / Business Name', value: buyer.company, wide: true, editable: '' },
      { label: 'Email ID', value: buyer.maskedEmail, wide: true, editable: 'email' },
      { label: 'Mobile Number', value: buyer.maskedMobile, wide: true, editable: 'mobile' },
      { label: 'Sales Person', value: buyer.salesPerson, wide: false, empty: 'Not assigned yet', editable: '' },
      { label: 'Address', value: buyer.address, wide: true, editable: '' },
      { label: 'City', value: buyer.city, wide: false, editable: '' },
      { label: 'State', value: buyer.state, wide: false, editable: '' },
      { label: 'Country', value: buyer.country, wide: false, editable: '' },
      { label: 'PIN Code', value: buyer.postalCode, wide: false, editable: '' }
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

  passwordStarted = computed(() => !!this.password() || !!this.confirm());
  passwordValid = computed(() => this.passwordStarted() && this.passwordRules().every((r) => r.met));
  passwordStrength = computed(() => {
    const met = this.passwordRules().filter((r) => r.met).length;
    if (met <= 2) return { level: 'weak', pct: 33, label: 'Weak' };
    if (met <= 4) return { level: 'fair', pct: 66, label: 'Medium' };
    return { level: 'strong', pct: 100, label: 'Strong' };
  });

  pinStarted = computed(() => !!this.pin() || !!this.pinConfirm());
  pinError = computed(() => {
    if (!this.pinStarted()) return '';
    const p = this.pin();
    const c = this.pinConfirm();
    const len = this.pinLength();
    if (!new RegExp(`^\\d{${len}}$`).test(p)) return `Enter a ${len}-digit PIN.`;
    if (/^(\d)\1+$/.test(p) || '0123456789'.includes(p) || '9876543210'.includes(p)) {
      return 'Choose a stronger PIN (avoid 1111, 1234, etc.).';
    }
    if (c !== p) return 'Both PINs must match.';
    return '';
  });
  pinValid = computed(() => this.pinStarted() && !this.pinError());

  enabledMethodsLabel = computed(() => {
    const parts: string[] = [];
    if (this.passwordValid()) parts.push('Password');
    if (this.pinValid()) parts.push(`${this.pinLength()}-Digit PIN`);
    if (this.biometricEnabled()) parts.push('Biometric Login');
    return parts.join(' + ');
  });

  canCreateAccount = computed(() => {
    const anyEnabled = this.passwordValid() || this.pinValid() || this.biometricEnabled();
    if (!anyEnabled) return false;
    // Block submission if a started optional method is incomplete or invalid.
    if (this.passwordStarted() && !this.passwordValid()) return false;
    if (this.pinStarted() && !this.pinValid()) return false;
    return true;
  });

  // Clocks for the emailed code: when it expires and can be sent again, against a time updated every second.
  private expiresAt = signal(0);
  private resendAt = signal(0);
  private now = signal(Date.now());
  private timer = setInterval(() => this.now.set(Date.now()), 1000);
  expiresIn = computed(() => Math.max(0, Math.ceil((this.expiresAt() - this.now()) / 1000)));
  resendIn = computed(() => Math.max(0, Math.ceil((this.resendAt() - this.now()) / 1000)));
  emailExpiresIn = computed(() => Math.max(0, Math.ceil((this.emailExpiresAt() - this.now()) / 1000)));
  emailResendIn = computed(() => Math.max(0, Math.ceil((this.emailResendAt() - this.now()) / 1000)));
  mobileExpiresIn = computed(() => Math.max(0, Math.ceil((this.mobileExpiresAt() - this.now()) / 1000)));
  mobileResendIn = computed(() => Math.max(0, Math.ceil((this.mobileResendAt() - this.now()) / 1000)));

  ngOnDestroy() {
    clearInterval(this.timer);
  }

  ionViewWillEnter() {
    void this.fingerprint.refreshSupport();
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
    if (this.hasPendingContactEdit()) {
      return this.error.set('Verify or cancel your pending email/mobile change before continuing.');
    }
    return this.run(this.api.confirmRegistrationDetails(this.token), 'Could not confirm your details', (state) =>
      this.show(state.step)
    );
  }

  openEmailEdit() {
    this.emailChangeError.set('');
    this.emailChangeSuccess.set('');
    this.emailOtp.set('');
    this.editingEmail.set(true);
    this.emailOtpSent.set(!!this.state()?.emailChange);
  }

  async cancelEmailEdit() {
    this.emailChangeError.set('');
    this.editingEmail.set(false);
    this.emailOtpSent.set(false);
    this.emailOtp.set('');
    this.newEmail.set('');
    if (this.state()?.emailChange) {
      this.emailBusy.set(true);
      try {
        this.applyState(await firstValueFrom(this.api.cancelContactChange(this.token, 'email')));
      } catch {
        // Keep closed cleanly.
      } finally {
        this.emailBusy.set(false);
      }
    }
  }

  async sendEmailChange() {
    const email = this.newEmail().trim().toLowerCase();
    if (!email && !this.state()?.emailChange) {
      return this.emailChangeError.set('Enter a valid new email address.');
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return this.emailChangeError.set('Enter a valid email address.');
    }
    this.emailChangeError.set('');
    this.emailChangeSuccess.set('');
    this.emailBusy.set(true);
    try {
      const target = email || this.newEmail().trim().toLowerCase();
      if (!target) {
        this.emailChangeError.set('Enter your new email address to resend the OTP.');
        return;
      }
      const state = await firstValueFrom(this.api.sendEmailChangeOtp(this.token, target));
      this.applyState(state);
      this.emailOtp.set('');
      this.emailOtpSent.set(true);
    } catch (error) {
      this.emailChangeError.set(apiErrorMessage(error, 'Could not send email verification OTP'));
    } finally {
      this.emailBusy.set(false);
    }
  }

  async verifyEmailChange() {
    const code = this.emailOtp().trim();
    if (!/^\d{6}$/.test(code)) return this.emailChangeError.set('Enter the 6-digit OTP.');
    this.emailChangeError.set('');
    this.emailBusy.set(true);
    try {
      const state = await firstValueFrom(this.api.verifyEmailChangeOtp(this.token, code));
      this.applyState(state);
      this.editingEmail.set(false);
      this.emailOtpSent.set(false);
      this.emailOtp.set('');
      this.newEmail.set('');
      this.emailChangeSuccess.set('Email address updated and verified.');
    } catch (error) {
      this.emailChangeError.set(apiErrorMessage(error, 'Could not verify email OTP'));
    } finally {
      this.emailBusy.set(false);
    }
  }

  openMobileEdit() {
    this.mobileChangeError.set('');
    this.mobileChangeSuccess.set('');
    this.mobileOtp.set('');
    this.editingMobile.set(true);
    this.mobileOtpSent.set(!!this.state()?.mobileChange);
  }

  async cancelMobileEdit() {
    this.mobileChangeError.set('');
    this.editingMobile.set(false);
    this.mobileOtpSent.set(false);
    this.mobileOtp.set('');
    this.newMobile.set('');
    if (this.state()?.mobileChange) {
      this.mobileBusy.set(true);
      try {
        this.applyState(await firstValueFrom(this.api.cancelContactChange(this.token, 'mobile')));
      } catch {
        // Keep closed cleanly.
      } finally {
        this.mobileBusy.set(false);
      }
    }
  }

  async sendMobileChange() {
    const nationalDigits = this.newMobile().replace(/\D/g, '');
    if (!nationalDigits) {
      return this.mobileChangeError.set('Enter a valid new mobile number.');
    }
    const cleaned = joinPhoneNumber(this.mobileCountryCode(), nationalDigits);
    if (!/^\+?\d{7,15}$/.test(cleaned)) {
      return this.mobileChangeError.set('Enter a valid mobile number (7 to 15 digits total).');
    }
    this.mobileChangeError.set('');
    this.mobileChangeSuccess.set('');
    this.mobileBusy.set(true);
    try {
      const state = await firstValueFrom(this.api.sendMobileChangeOtp(this.token, cleaned));
      this.applyState(state);
      this.mobileOtp.set('');
      this.mobileOtpSent.set(true);
    } catch (error) {
      this.mobileChangeError.set(apiErrorMessage(error, 'Could not send mobile verification OTP'));
    } finally {
      this.mobileBusy.set(false);
    }
  }

  async verifyMobileChange() {
    const code = this.mobileOtp().trim();
    if (!/^\d{6}$/.test(code)) return this.mobileChangeError.set('Enter the 6-digit OTP.');
    this.mobileChangeError.set('');
    this.mobileBusy.set(true);
    try {
      const state = await firstValueFrom(this.api.verifyMobileChangeOtp(this.token, code));
      this.applyState(state);
      this.editingMobile.set(false);
      this.mobileOtpSent.set(false);
      this.mobileOtp.set('');
      this.newMobile.set('');
      this.mobileChangeSuccess.set('Mobile number updated and verified.');
    } catch (error) {
      this.mobileChangeError.set(apiErrorMessage(error, 'Could not verify mobile OTP'));
    } finally {
      this.mobileBusy.set(false);
    }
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

  setPinLength(len: 4 | 6) {
    this.pinLength.set(len);
    this.pin.set('');
    this.pinConfirm.set('');
    this.error.set('');
  }

  onPinInput(value: string, which: 'pin' | 'confirm') {
    const digits = String(value || '').replace(/\D/g, '').slice(0, this.pinLength());
    if (which === 'pin') this.pin.set(digits);
    else this.pinConfirm.set(digits);
    this.error.set('');
  }

  async enableBiometricSetup() {
    this.biometricError.set('');
    this.error.set('');
    this.biometricBusy.set(true);
    try {
      const cred = await this.fingerprint.enrollForRegistration(this.token);
      this.biometricCred.set(cred);
    } catch (error) {
      this.biometricError.set(
        error instanceof FingerprintError ? error.message : apiErrorMessage(error, 'Could not enable biometric login.')
      );
    } finally {
      this.biometricBusy.set(false);
    }
  }

  async removeBiometricSetup() {
    this.biometricBusy.set(true);
    try {
      await this.fingerprint.cancelRegistrationEnrollment(this.token);
      this.biometricCred.set(null);
      this.biometricError.set('');
    } finally {
      this.biometricBusy.set(false);
    }
  }

  async createAccount() {
    if (this.passwordStarted() && !this.passwordValid()) {
      const missing = this.passwordRules().filter((rule) => !rule.met);
      const onlyMismatch = missing.length === 1 && missing[0]?.label === 'Both passwords match';
      return this.error.set(onlyMismatch ? 'The passwords do not match.' : 'Complete all password requirements or clear the password fields.');
    }
    if (this.pinStarted() && !this.pinValid()) {
      return this.error.set(this.pinError() || 'Complete your PIN or clear the PIN fields.');
    }
    if (!this.passwordValid() && !this.pinValid() && !this.biometricEnabled()) {
      return this.error.set('Choose at least one login method: Password, PIN, or Fingerprint/Face ID.');
    }

    const bio = this.biometricCred();
    const payload: {
      registrationToken: string;
      password?: string;
      pin?: string;
      biometricId?: string;
      biometricSecret?: string;
    } = { registrationToken: this.token };
    if (this.passwordValid()) payload.password = this.password();
    if (this.pinValid()) payload.pin = this.pin();
    if (bio) {
      payload.biometricId = bio.id;
      payload.biometricSecret = bio.secret;
    }

    this.error.set('');
    this.busy.set(true);
    try {
      const res = await firstValueFrom(this.api.register(payload));
      if (bio && res.methods?.biometric) {
        this.fingerprint.saveEnrolledRecord(bio.id, res.userId, this.state()?.buyer?.name || res.email);
      }
      clearRegistration();
      this.password.set('');
      this.confirm.set('');
      this.pin.set('');
      this.pinConfirm.set('');
      this.biometricCred.set(null);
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

  private applyState(state: RegistrationState) {
    const now = Date.now();
    this.state.set(state);
    this.now.set(now);
    this.expiresAt.set(now + (state.otp?.expiresIn ?? 0) * 1000);
    this.resendAt.set(now + (state.otp?.resendIn ?? 0) * 1000);
    this.emailExpiresAt.set(now + (state.emailChange?.expiresIn ?? 0) * 1000);
    this.emailResendAt.set(now + (state.emailChange?.resendIn ?? 0) * 1000);
    this.mobileExpiresAt.set(now + (state.mobileChange?.expiresIn ?? 0) * 1000);
    this.mobileResendAt.set(now + (state.mobileChange?.resendIn ?? 0) * 1000);
    if (state.emailChange && !this.editingEmail()) {
      this.editingEmail.set(true);
      this.emailOtpSent.set(true);
    }
    if (state.mobileChange && !this.editingMobile()) {
      this.editingMobile.set(true);
      this.mobileOtpSent.set(true);
    }
  }

  /** Runs one step and keeps the state it returns. */
  private async run(request: Observable<RegistrationState>, fallback: string, done: (state: RegistrationState) => void) {
    this.error.set('');
    this.busy.set(true);
    try {
      const state = await firstValueFrom(request);
      this.applyState(state);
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
