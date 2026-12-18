import { Component, computed, inject, signal } from '@angular/core';
import {
  AlertController,
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ToastController
} from '@ionic/angular';
import { ApiService, SignedInDevice } from '../../core/api.service';
import { formatDateTime, timeAgo } from '../../core/format';
import { apiErrorMessage } from '../../core/http-error';

@Component({
  selector: 'app-sessions',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner, IonRefresher, IonRefresherContent],
  styleUrls: ['./profile-shared.scss'],
  styles: `
    .device {
      align-items: flex-start;
    }

    .device .pf-icon {
      margin-top: 2px;
      color: var(--bc-primary);
    }

    .device .pf-title {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .sign-out {
      flex: none;
      align-self: center;
      padding: 7px 12px;
      border: 1px solid #fecaca;
      border-radius: 999px;
      background: #fff;
      color: var(--ion-color-danger);
      font-size: var(--bc-fs-sm);
      font-weight: 600;
      cursor: pointer;
    }

    .loading {
      display: flex;
      justify-content: center;
      padding: 28px 0;
    }
  `,
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/profile" /></ion-buttons>
        <ion-title>Active sessions</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="pf-page">
      <ion-refresher slot="fixed" (ionRefresh)="load($event)"><ion-refresher-content /></ion-refresher>
      <div class="pf-body">
        <p class="pf-intro">These devices are signed in to your account. A sign-in lasts 12 hours. If you don't recognise a device, sign it out and change your password.</p>

        @if (loading() && !devices().length) {
          <div class="loading"><ion-spinner name="crescent" /></div>
        } @else if (error()) {
          <p class="pf-message error" role="alert">{{ error() }}</p>
        } @else {
          <section class="pf-card">
            @for (item of devices(); track item.id) {
              <div class="pf-row static device">
                <ion-icon class="pf-icon" [name]="isPhone(item) ? 'phone-portrait-outline' : 'laptop-outline'" />
                <span class="pf-text">
                  <span class="pf-title">
                    {{ item.device }}
                    @if (item.current) { <span class="pf-badge success">This device</span> }
                  </span>
                  <span class="pf-sub">{{ item.platform }}{{ item.current ? '' : ' · Active ' + timeAgo(item.lastActiveAt) }}</span>
                  <span class="pf-sub">Signed in {{ formatDateTime(item.signedInAt) }}</span>
                </span>
                @if (!item.current) {
                  <button type="button" class="sign-out" [disabled]="busy()" (click)="endOne(item)">Sign out</button>
                }
              </div>
            } @empty {
              <div class="pf-row static"><span class="pf-text"><span class="pf-sub">No other devices are signed in.</span></span></div>
            }
          </section>

          @if (devices().length && others() === 0) {
            <p class="pf-intro">No other devices are signed in.</p>
          }
          @if (others() > 0) {
            <button type="button" class="pf-button danger" [disabled]="busy()" (click)="endOthers()">
              @if (busy()) { <ion-spinner name="crescent" /> } @else { Sign out of all other devices }
            </button>
          }
        }
      </div>
    </ion-content>
  `
})
export class SessionsPage {
  private api = inject(ApiService);
  private alerts = inject(AlertController);
  private toast = inject(ToastController);
  formatDateTime = formatDateTime;
  timeAgo = timeAgo;

  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  devices = signal<SignedInDevice[]>([]);
  loading = signal(true);
  busy = signal(false);
  error = signal('');
  others = computed(() => this.devices().filter((item) => !item.current).length);

  constructor() {
    void this.load();
  }

  isPhone(item: SignedInDevice) {
    return /Android|iPhone|iPad|app/i.test(`${item.device} ${item.platform}`);
  }

  async load(event?: CustomEvent) {
    this.loading.set(true);
    try {
      const res = await this.api.sessions().toPromise();
      this.devices.set(res?.items || []);
      this.error.set('');
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not load your devices'));
    } finally {
      this.loading.set(false);
      (event?.target as HTMLIonRefresherElement | undefined)?.complete();
    }
  }

  async endOne(item: SignedInDevice) {
    if (!(await this.confirm(`Sign out ${item.device}?`, 'That device will need to sign in again.'))) return;
    await this.run(() => this.api.endSession(item.id).toPromise(), `${item.device} signed out`);
  }

  async endOthers() {
    const count = this.others();
    if (!(await this.confirm('Sign out of all other devices?', `${count} ${count === 1 ? 'device' : 'devices'} will need to sign in again.`))) return;
    await this.run(() => this.api.endOtherSessions().toPromise(), 'Other devices signed out');
  }

  private async run(action: () => Promise<unknown>, success: string) {
    this.busy.set(true);
    try {
      await action();
      await this.load();
      const toast = await this.toast.create({ message: success, duration: 2000, color: 'success' });
      await toast.present();
    } catch (e) {
      const toast = await this.toast.create({ message: apiErrorMessage(e, 'Could not sign out that device'), duration: 2600, color: 'danger' });
      await toast.present();
    } finally {
      this.busy.set(false);
    }
  }

  private async confirm(header: string, message: string) {
    const alert = await this.alerts.create({
      header,
      message,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Sign out', role: 'destructive' }
      ]
    });
    await alert.present();
    return (await alert.onDidDismiss()).role === 'destructive';
  }
}
