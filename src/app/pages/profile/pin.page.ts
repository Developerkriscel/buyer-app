import { Component, inject, signal } from '@angular/core';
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
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { apiErrorMessage } from '../../core/http-error';

@Component({
  selector: 'app-pin',
  standalone: true,
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner],
  styleUrls: ['./profile-shared.scss'],
  styles: `
    .pin-status {
      display: flex;
      align-items: center;
      gap: 14px;
    }

    .pin-status ion-icon {
      flex: none;
      font-size: 32px;
      color: var(--bc-muted);
    }

    .pin-status.on ion-icon {
      color: var(--ion-color-success);
    }
  `,
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/profile" /></ion-buttons>
        <ion-title>Security PIN</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="pf-page">
      <div class="pf-body">
        <section class="pf-card padded">
          <div class="pin-status" [class.on]="hasPin()">
            <ion-icon [name]="hasPin() ? 'checkmark-circle-outline' : 'key-outline'" />
            <span class="pf-text">
              <span class="pf-title">{{ hasPin() ? 'PIN sign-in is on' : 'PIN sign-in is off' }}</span>
              <span class="pf-sub">
                {{ hasPin()
                  ? 'On the sign-in screen, tap "Login with PIN instead" and enter your Buyer ID and PIN.'
                  : 'Set a 4-digit PIN to sign in with your Buyer ID and PIN instead of your password.' }}
              </span>
            </span>
          </div>
        </section>
        @if (done()) { <p class="pf-message success" role="status">{{ done() }}</p> }

        @if (formOpen() || !hasPin()) {
          <p class="pf-label">{{ hasPin() ? 'Change PIN' : 'Set up PIN' }}</p>
          <form class="pf-card padded" (ngSubmit)="save()">
            <label class="pf-field">
              <span>Account password</span>
              <input name="password" type="password" autocomplete="current-password" [(ngModel)]="password" />
              <small>We ask for your password to confirm it's you.</small>
            </label>
            <label class="pf-field pf-pin">
              <span>New 4-digit PIN</span>
              <input name="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" [(ngModel)]="pin" />
            </label>
            <label class="pf-field pf-pin">
              <span>Enter the PIN again</span>
              <input name="confirm" type="password" inputmode="numeric" maxlength="4" autocomplete="off" [(ngModel)]="confirmPin" />
            </label>
            @if (error()) { <p class="pf-message error" role="alert">{{ error() }}</p> }
            <button type="submit" class="pf-button" [disabled]="busy()">
              @if (busy()) { <ion-spinner name="crescent" /> } @else { Save PIN }
            </button>
            @if (hasPin()) {
              <button type="button" class="pf-button outline" (click)="formOpen.set(false)">Cancel</button>
            }
          </form>
          <p class="pf-intro">Avoid easy PINs such as 1111 or 1234. After 5 wrong tries, PIN sign-in locks until you sign in with your password.</p>
        } @else {
          @if (error()) { <p class="pf-message error" role="alert">{{ error() }}</p> }
          <button type="button" class="pf-button outline" (click)="openForm()">Change PIN</button>
          <button type="button" class="pf-button danger" [disabled]="busy()" (click)="remove()">Turn off PIN sign-in</button>
        }
      </div>
    </ion-content>
  `
})
export class PinPage {
  private api = inject(ApiService);
  private alerts = inject(AlertController);
  private auth = inject(AuthService);

  hasPin = () => !!this.auth.user()?.hasPin;
  password = '';
  pin = '';
  confirmPin = '';
  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  formOpen = signal(false);
  busy = signal(false);
  error = signal('');
  done = signal('');

  openForm() {
    this.done.set('');
    this.error.set('');
    this.formOpen.set(true);
  }

  async save() {
    if (!this.password) return this.error.set('Enter your account password.');
    if (!/^\d{4}$/.test(this.pin)) return this.error.set('The PIN must be 4 digits.');
    if (this.pin !== this.confirmPin) return this.error.set('The two PINs do not match.');
    this.error.set('');
    this.busy.set(true);
    const replacing = this.hasPin();
    try {
      const res = await this.api.setPin(this.password, this.pin).toPromise();
      if (res?.user) this.auth.updateUser(res.user);
      this.password = this.pin = this.confirmPin = '';
      this.formOpen.set(false);
      this.done.set(replacing ? 'PIN changed.' : 'PIN set. You can now sign in with your Buyer ID and PIN.');
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not save your PIN'));
    } finally {
      this.busy.set(false);
    }
  }

  async remove() {
    const alert = await this.alerts.create({
      header: 'Turn off PIN sign-in?',
      message: 'You will sign in with your password only.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Turn off', role: 'destructive' }
      ]
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'destructive') return;
    this.error.set('');
    this.busy.set(true);
    try {
      const res = await this.api.removePin().toPromise();
      if (res?.user) this.auth.updateUser(res.user);
      this.done.set('PIN sign-in is off.');
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not turn off your PIN'));
    } finally {
      this.busy.set(false);
    }
  }
}
