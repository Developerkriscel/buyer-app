import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertController,
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonTitle,
  IonToolbar
} from '@ionic/angular';
import { AuthService } from '../../core/auth.service';
import { FingerprintError, FingerprintService } from '../../core/fingerprint.service';
import { apiErrorMessage } from '../../core/http-error';

@Component({
  selector: 'app-fingerprint',
  standalone: true,
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner],
  styleUrls: ['./profile-shared.scss'],
  styles: `
    .fp-status {
      display: flex;
      align-items: center;
      gap: 14px;
    }

    .fp-status ion-icon {
      flex: none;
      font-size: 32px;
      color: var(--bc-muted);
    }

    .fp-status.on ion-icon {
      color: var(--ion-color-success);
    }

    .after-button {
      margin-top: 12px;
    }
  `,
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/security" /></ion-buttons>
        <ion-title>Fingerprint</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="pf-page">
      <div class="pf-body">
        <section class="pf-card padded">
          <div class="fp-status" [class.on]="isOn()">
            <ion-icon [name]="isOn() ? 'checkmark-circle-outline' : 'finger-print-outline'" />
            <span class="pf-text">
              <span class="pf-title">{{ isOn() ? 'Fingerprint sign-in is on' : 'Fingerprint sign-in is off' }}</span>
              <span class="pf-sub">
                {{ isOn()
                  ? 'On the sign-in screen, touch the sensor to sign in on this phone.'
                  : 'Sign in on this phone with your fingerprint instead of your password.' }}
              </span>
            </span>
          </div>
        </section>
        @if (done()) { <p class="pf-message success" role="status">{{ done() }}</p> }

        @if (isOn()) {
          @if (error()) { <p class="pf-message error" role="alert">{{ error() }}</p> }
          <button type="button" class="pf-button danger" [disabled]="busy()" (click)="turnOff()">
            @if (busy()) { <ion-spinner name="crescent" /> } @else { Turn off fingerprint sign-in }
          </button>
          <p class="pf-intro after-button">If a fingerprint is added to this phone, fingerprint sign-in turns off until you set it up again.</p>
        } @else if (fingerprint.support() === 'none') {
          <p class="pf-message info">Fingerprint sign-in works in the Krishna Konnect app on a phone with a fingerprint sensor.</p>
        } @else if (fingerprint.support() === 'not-enrolled') {
          <p class="pf-message info">No fingerprint is set up on this phone. Add one in the phone's Settings, under Security, then come back here.</p>
        } @else {
          <p class="pf-label">Turn on</p>
          <form class="pf-card padded" (ngSubmit)="turnOn()">
            <label class="pf-field">
              <span>Account password</span>
              <input name="password" type="password" autocomplete="current-password" [(ngModel)]="password" />
              <small>We ask for your password to confirm it's you.</small>
            </label>
            @if (error()) { <p class="pf-message error" role="alert">{{ error() }}</p> }
            <button type="submit" class="pf-button" [disabled]="busy()">
              @if (busy()) { <ion-spinner name="crescent" /> } @else { Turn on fingerprint sign-in }
            </button>
          </form>
          @if (otherAccount(); as name) {
            <p class="pf-intro">This phone's fingerprint now signs in {{ name }}. Turning it on here replaces that.</p>
          }
          <p class="pf-intro">Any fingerprint saved on this phone can then sign in to your account, so turn this on only on your own phone.</p>
        }
      </div>
    </ion-content>
  `
})
export class FingerprintPage {
  private alerts = inject(AlertController);
  private auth = inject(AuthService);
  fingerprint = inject(FingerprintService);

  isOn = computed(() => !!this.auth.user() && this.fingerprint.record()?.userId === this.auth.user()?.id);
  /** Another account that uses this phone's fingerprint. */
  otherAccount = computed(() => (this.isOn() ? '' : this.fingerprint.record()?.name || ''));
  password = '';
  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  busy = signal(false);
  error = signal('');
  done = signal('');

  async turnOn() {
    const user = this.auth.user();
    if (!user) return;
    if (!this.password) return this.error.set('Enter your account password.');
    this.error.set('');
    this.done.set('');
    this.busy.set(true);
    try {
      await this.fingerprint.turnOn({ id: user.id, name: user.buyer?.name || user.email }, this.password);
      this.password = '';
      this.done.set('You can now sign in with your fingerprint.');
    } catch (e) {
      this.error.set(e instanceof FingerprintError ? e.message : apiErrorMessage(e, 'Could not turn on fingerprint sign-in'));
    } finally {
      this.busy.set(false);
    }
  }

  async turnOff() {
    const alert = await this.alerts.create({
      header: 'Turn off fingerprint sign-in?',
      message: 'You will sign in on this phone with your password or PIN.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Turn off', role: 'destructive' }
      ]
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'destructive') return;
    this.error.set('');
    this.done.set('');
    this.busy.set(true);
    try {
      await this.fingerprint.turnOff();
      this.done.set('Fingerprint sign-in is off.');
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not turn off fingerprint sign-in'));
    } finally {
      this.busy.set(false);
    }
  }
}
