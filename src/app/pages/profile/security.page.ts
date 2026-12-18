import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { FingerprintService } from '../../core/fingerprint.service';
import { formatDate } from '../../core/format';
import { apiErrorMessage } from '../../core/http-error';

@Component({
  selector: 'app-security',
  standalone: true,
  imports: [FormsModule, RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner],
  styleUrls: ['./profile-shared.scss'],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/profile" /></ion-buttons>
        <ion-title>Security</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="pf-page">
      <div class="pf-body">
        <p class="pf-label">How you sign in</p>
        <section class="pf-card">
          <div class="pf-row static">
            <ion-icon class="pf-icon" name="lock-closed-outline" />
            <span class="pf-text">
              <span class="pf-title">Buyer ID or email, and password</span>
              <span class="pf-sub">{{ auth.user()?.passwordChangedAt ? 'Password changed ' + formatDate(auth.user()?.passwordChangedAt) : 'Password set when you activated the app' }}</span>
            </span>
          </div>
          <a class="pf-row" routerLink="/security/pin">
            <ion-icon class="pf-icon" name="key-outline" />
            <span class="pf-text">
              <span class="pf-title">Buyer ID and Security PIN</span>
              <span class="pf-sub">{{ auth.user()?.hasPin ? 'On' : 'Off: set a 4-digit PIN for quicker sign-in' }}</span>
            </span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <a class="pf-row" routerLink="/security/fingerprint">
            <ion-icon class="pf-icon" name="finger-print-outline" />
            <span class="pf-text">
              <span class="pf-title">Fingerprint</span>
              <span class="pf-sub">{{ fingerprint.unavailable() || (fingerprint.record()?.userId === auth.user()?.id ? 'On for this phone' : 'Off: set it up for quicker sign-in') }}</span>
            </span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <a class="pf-row" routerLink="/sessions">
            <ion-icon class="pf-icon" name="laptop-outline" />
            <span class="pf-text"><span class="pf-title">Active sessions</span><span class="pf-sub">See and sign out devices</span></span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
        </section>

        <p class="pf-label">Change password</p>
        <form class="pf-card padded" (ngSubmit)="submit()">
          <label class="pf-field">
            <span>Current password</span>
            <input name="current" type="password" autocomplete="current-password" [(ngModel)]="currentPassword" />
          </label>
          <label class="pf-field">
            <span>New password</span>
            <input name="next" type="password" autocomplete="new-password" [(ngModel)]="newPassword" />
            <small>At least 8 characters.</small>
          </label>
          <label class="pf-field">
            <span>Confirm new password</span>
            <input name="confirm" type="password" autocomplete="new-password" [(ngModel)]="confirmPassword" />
          </label>

          @if (codeSentTo()) {
            <p class="pf-message info">
              We sent a 6-digit code to {{ codeSentTo() }}.
              @if (devCode()) { <br />Test code: <strong>{{ devCode() }}</strong> }
            </p>
            <label class="pf-field">
              <span>Verification code</span>
              <input name="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" [(ngModel)]="otp" />
            </label>
          }

          @if (error()) { <p class="pf-message error" role="alert">{{ error() }}</p> }
          @if (done()) { <p class="pf-message success" role="status">{{ done() }}</p> }

          <button type="submit" class="pf-button" [disabled]="busy()">
            @if (busy()) { <ion-spinner name="crescent" /> } @else { {{ codeSentTo() ? 'Change password' : 'Send verification code' }} }
          </button>
          @if (codeSentTo()) {
            <button type="button" class="pf-button outline" [disabled]="busy()" (click)="sendCode()">Send a new code</button>
          }
        </form>
        <p class="pf-intro">Changing your password signs you out on your other devices and turns off fingerprint sign-in there.</p>
      </div>
    </ion-content>
  `
})
export class SecurityPage {
  private api = inject(ApiService);
  auth = inject(AuthService);
  fingerprint = inject(FingerprintService);
  formatDate = formatDate;

  currentPassword = '';
  newPassword = '';
  confirmPassword = '';
  otp = '';
  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  codeSentTo = signal('');
  devCode = signal('');
  busy = signal(false);
  error = signal('');
  done = signal('');

  async submit() {
    this.done.set('');
    if (!this.currentPassword) return this.error.set('Enter your current password.');
    if (this.newPassword.length < 8) return this.error.set('The new password needs at least 8 characters.');
    if (this.newPassword !== this.confirmPassword) return this.error.set('The new passwords do not match.');
    if (this.newPassword === this.currentPassword) return this.error.set('Choose a password different from your current one.');
    if (!this.codeSentTo()) return this.sendCode();
    if (!/^\d{6}$/.test(this.otp.trim())) return this.error.set('Enter the 6-digit code we sent you.');

    this.error.set('');
    this.busy.set(true);
    try {
      const res = await this.api
        .changePassword({ currentPassword: this.currentPassword, newPassword: this.newPassword, otp: this.otp.trim() })
        .toPromise();
      if (res?.user) this.auth.updateUser(res.user);
      const others = res?.signedOutDevices || 0;
      this.done.set(
        others ? `Password changed. ${others} other ${others === 1 ? 'device was' : 'devices were'} signed out.` : 'Password changed.'
      );
      this.currentPassword = this.newPassword = this.confirmPassword = this.otp = '';
      this.codeSentTo.set('');
      this.devCode.set('');
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not change your password'));
    } finally {
      this.busy.set(false);
    }
  }

  async sendCode() {
    this.error.set('');
    this.busy.set(true);
    try {
      const res = await this.api.sensitiveOtp().toPromise();
      this.codeSentTo.set(res?.maskedEmail || 'your email');
      this.devCode.set(res?.devOtp || '');
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not send a verification code'));
    } finally {
      this.busy.set(false);
    }
  }
}
