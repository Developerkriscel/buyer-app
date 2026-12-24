import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AlertController,
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ToastController
} from '@ionic/angular';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { apiErrorMessage } from '../../core/http-error';

/**
 * Profile > Delete account: a buyer deletes their own app account, after confirming with their password.
 * The same can be done without the app on the server's /delete-account web page (see server/legal.js).
 */
@Component({
  selector: 'app-delete-account',
  standalone: true,
  imports: [FormsModule, RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner],
  styleUrls: ['./profile-shared.scss'],
  styles: `
    .warning {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }

    .warning ion-icon {
      flex: none;
      font-size: 28px;
      color: var(--ion-color-danger);
    }

    .warning h2 {
      margin: 0 0 4px;
      font-size: 17px;
    }

    .warning p {
      margin: 0;
    }

    .list {
      margin: 6px 0 0;
      padding-left: 20px;
    }

    .list li {
      margin: 4px 0;
    }

    .check {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin: 4px 0 14px;
      font-size: 14px;
    }

    .check input {
      margin-top: 3px;
      width: 18px;
      height: 18px;
      flex: none;
    }

    a {
      color: var(--ion-color-primary);
    }
  `,
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/profile" /></ion-buttons>
        <ion-title>Delete account</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="pf-page">
      <div class="pf-body">
        <section class="pf-card padded warning">
          <ion-icon name="alert-circle-outline" aria-hidden="true" />
          <div>
            <h2>Delete your Buyer Connect account?</h2>
            <p class="pf-sub">This cannot be undone. You will be signed out on every device.</p>
          </div>
        </section>

        <p class="pf-label">What is deleted</p>
        <section class="pf-card padded">
          <ul class="list">
            <li>Your app account: sign-in with your Buyer ID or email, your password, PIN and fingerprint sign-in.</li>
            <li>Your profile photo, preferences, notifications, recently viewed products and the record of your sign-ins.</li>
          </ul>
        </section>

        <p class="pf-label">What is kept</p>
        <section class="pf-card padded">
          <p class="pf-sub">
            Your company's buyer record and trade records (orders, invoices, payments, credit notes and shipments), and the enquiries
            and complaints you sent, stay with Krishna Overseas: we must keep these business records as the law requires. Your
            Buyer Code stays valid, so you can register again later.
          </p>
          <p class="pf-sub"><a routerLink="/privacy">Read the Privacy Policy</a></p>
        </section>

        <form class="pf-card padded" (ngSubmit)="confirm()">
          <label class="pf-field">
            <span>Account password</span>
            <input name="password" type="password" autocomplete="current-password" [(ngModel)]="password" />
            <small>We ask for your password to confirm it's you.</small>
          </label>
          <label class="check">
            <input name="understood" type="checkbox" [(ngModel)]="understood" />
            <span>I understand that my account will be deleted at once and cannot be restored.</span>
          </label>
          @if (error()) { <p class="pf-message error" role="alert">{{ error() }}</p> }
          <button type="submit" class="pf-button danger" [disabled]="busy()">
            @if (busy()) { <ion-spinner name="crescent" /> } @else { Delete my account }
          </button>
        </form>
      </div>
    </ion-content>
  `
})
export class DeleteAccountPage {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private alerts = inject(AlertController);
  private toast = inject(ToastController);

  password = '';
  understood = false;
  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  busy = signal(false);
  error = signal('');

  async confirm() {
    if (!this.password) return this.error.set('Enter your account password.');
    if (!this.understood) return this.error.set('Tick the box to confirm that you want to delete your account.');
    this.error.set('');
    const alert = await this.alerts.create({
      header: 'Delete your account?',
      message: 'Your app account is deleted at once and cannot be restored.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete', role: 'destructive' }
      ]
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'destructive') return;

    this.busy.set(true);
    try {
      await this.api.deleteAccount(this.password).toPromise();
      this.password = '';
      await this.auth.accountDeleted();
      const toast = await this.toast.create({ message: 'Your account has been deleted.', duration: 3500, position: 'top', color: 'success' });
      await toast.present();
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not delete your account'));
    } finally {
      this.busy.set(false);
    }
  }
}
