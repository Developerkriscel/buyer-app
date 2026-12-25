import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonSpinner, NavController, ToastController } from '@ionic/angular';
import { PoweredByComponent } from '../../components/powered-by.component';
import { RegisterStepsComponent } from '../../components/register-steps.component';
import { UpdateButtonComponent } from '../../components/update-button.component';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { apiErrorMessage } from '../../core/http-error';
import { readRegistration, saveRegistration } from '../../core/registration-session';

@Component({
  selector: 'app-welcome',
  standalone: true,
  imports: [FormsModule, RouterLink, IonContent, IonIcon, IonSpinner, PoweredByComponent, RegisterStepsComponent, UpdateButtonComponent],
  // Same hero, sheet, field and buttons as the sign-in screen.
  styleUrl: './login.page.scss',
  template: `
    <ion-content class="login-page">
      <div class="login-shell registration">
        <header class="login-hero">
          <svg class="hero-swirl" viewBox="0 0 160 200" aria-hidden="true">
            <path d="M150 4C112 18 96 52 116 74c18 20 46 6 38-16-9-24-52-20-72 8-24 34-6 78-44 104" />
          </svg>
          <span class="bc-logo-plate hero-brand"><img src="assets/brand/kkonnect-logo.png" alt="Krishna Konnect" /></span>
          <h1>Activate your <em>Buyer Code</em> to get started.</h1>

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
            <app-register-steps [current]="1" />
            <h2>Enter your Buyer Code</h2>
            <p class="sheet-sub">First time here? Verify your Buyer Code to create your account.</p>

            <form (ngSubmit)="continue()">
              <label class="field">
                <ion-icon name="id-card-outline" />
                <input
                  class="code-input"
                  type="text"
                  name="buyerCode"
                  autocomplete="off"
                  autocapitalize="characters"
                  spellcheck="false"
                  placeholder="Buyer Code, e.g. BC-2001"
                  aria-label="Buyer Code"
                  [(ngModel)]="code"
                  (ngModelChange)="error.set('')"
                />
              </label>

              @if (error()) {
                <p class="form-message error" role="alert">{{ error() }}</p>
              }

              <button type="submit" class="primary-button" [disabled]="busy()">
                @if (busy()) { <ion-spinner name="crescent" /> } @else { Verify Buyer Code }
              </button>
              <button type="button" class="method-switch" (click)="support()">
                Don't know your code? Contact support
              </button>
            </form>

            <div class="divider"><span>Already registered?</span></div>
            <a class="secondary-button" routerLink="/login" (click)="auth.setLoginAs('buyer')">Login</a>
            <button type="button" class="guest-button" (click)="continueAsGuest()">
              <span class="guest-icon" aria-hidden="true"><ion-icon name="person-outline" /></span>
              <span class="guest-copy"><strong>Continue as Guest</strong><span>Browse the catalog without an account</span></span>
              <ion-icon class="guest-chevron" name="chevron-forward-outline" aria-hidden="true" />
            </button>
            <button type="button" class="guest-button admin-entry" (click)="adminLogin()">
              <span class="guest-icon" aria-hidden="true"><ion-icon name="shield-checkmark-outline" /></span>
              <span class="guest-copy"><strong>Admin Login</strong><span>For Krishna Overseas staff</span></span>
              <ion-icon class="guest-chevron" name="chevron-forward-outline" aria-hidden="true" />
            </button>
            <div style="margin-top:14px">
              <app-update-button variant="pill" />
            </div>
            <p class="legal-links">
              <a routerLink="/privacy">Privacy Policy</a><span aria-hidden="true">·</span><a routerLink="/terms">Terms of Use</a>
            </p>
          </div>
          <app-powered-by class="sheet-footer" />
        </main>
      </div>
    </ion-content>
  `,
  styles: `
    .code-input {
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }

    .code-input::placeholder {
      letter-spacing: normal;
      text-transform: none;
    }

    .legal-links {
      display: flex;
      justify-content: center;
      gap: 8px;
      margin: 18px 0 0;
      font-size: 13px;
      color: var(--bc-muted);
    }

    .legal-links a {
      color: inherit;
      text-decoration: underline;
    }
  `
})
export class WelcomePage {
  private api = inject(ApiService);
  protected auth = inject(AuthService);
  private router = inject(Router);
  private toast = inject(ToastController);
  private nav = inject(NavController);
  // Filled in after Back from the next step.
  code = readRegistration()?.buyerCode || '';
  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  busy = signal(false);
  error = signal('');

  async continue() {
    this.error.set('');
    const code = this.code.trim().toUpperCase();
    if (!code) {
      this.error.set('Enter your Buyer Code');
      return;
    }
    if (code.length > 32 || !/^[A-Z0-9][A-Z0-9 -]*$/.test(code)) {
      this.error.set('A Buyer Code has only letters, numbers and dashes, for example BC-2001');
      return;
    }
    this.busy.set(true);
    try {
      const res = await this.api.validateCode(code, readRegistration()?.token).toPromise();
      if (!res?.registrationToken) throw new Error('Buyer verification response was incomplete');
      saveRegistration({ token: res.registrationToken, buyerCode: res.buyer.buyerCode });
      await this.router.navigateByUrl('/register');
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.error?.code === 'linked') {
        // Already registered: that buyer logs in instead.
        this.auth.sessionNotice.set(e.error.error);
        await this.router.navigate(['/login'], { queryParams: { id: code } });
      } else {
        this.error.set(apiErrorMessage(e, 'Could not validate Buyer Code'));
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** Admin Login: the login screen, for staff with their email and password. */
  adminLogin() {
    this.auth.setLoginAs('admin');
    void this.nav.navigateForward('/login');
  }

  /** Browse the catalog and company pages without an account. */
  continueAsGuest() {
    void this.nav.navigateRoot('/guest/login');
  }

  async support() {
    const contact = prompt('Your email or phone') || '';
    const message = prompt('Tell us your company name and registered mobile') || '';
    if (!message) return;
    try {
      await this.api.supportCode(message, contact).toPromise();
      const t = await this.toast.create({ message: 'Support request sent', duration: 2200, color: 'success' });
      await t.present();
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not send the support request'));
    }
  }
}
