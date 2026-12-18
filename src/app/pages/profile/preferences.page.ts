import { Component, computed, inject, signal } from '@angular/core';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToggle,
  IonToolbar,
  ToastController
} from '@ionic/angular';
import { ApiService } from '../../core/api.service';
import { AuthService, NotificationTopic, UserPreferences } from '../../core/auth.service';
import { DateFormat, TimeFormat, formatDateAs, formatTimeAs } from '../../core/format';
import { apiErrorMessage } from '../../core/http-error';

const DATE_FORMATS: { value: DateFormat; label: string }[] = [
  { value: 'd MMM yyyy', label: 'Day, month name, year' },
  { value: 'dd/MM/yyyy', label: 'DD/MM/YYYY' },
  { value: 'MM/dd/yyyy', label: 'MM/DD/YYYY' },
  { value: 'yyyy-MM-dd', label: 'YYYY-MM-DD' }
];

const TIME_FORMATS: { value: TimeFormat; label: string }[] = [
  { value: '12h', label: '12-hour' },
  { value: '24h', label: '24-hour' }
];

const TOPICS: { key: NotificationTopic; title: string; sub: string; icon: string }[] = [
  { key: 'orders', title: 'Orders and deliveries', sub: 'Order confirmed, dispatched, delivered', icon: 'cube-outline' },
  { key: 'invoices', title: 'Invoices and payments', sub: 'New invoices and payments received', icon: 'receipt-outline' },
  { key: 'offers', title: 'Offers and campaigns', sub: 'New sales campaigns and exclusive offers', icon: 'pricetags-outline' },
  { key: 'announcements', title: 'Announcements', sub: 'News from Krishna Overseas', icon: 'megaphone-outline' },
  { key: 'support', title: 'Enquiries and complaints', sub: 'Replies and status updates', icon: 'chatbubbles-outline' }
];

const DEFAULT_PREFERENCES: UserPreferences = {
  dateFormat: 'd MMM yyyy',
  timeFormat: '12h',
  notifications: { orders: true, invoices: true, offers: true, announcements: true, support: true }
};

@Component({
  selector: 'app-preferences',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonToggle],
  styleUrls: ['./profile-shared.scss'],
  styles: `
    .choice .tick {
      flex: none;
      width: 22px;
      height: 22px;
      border: 2px solid #cbd5e1;
      border-radius: 50%;
    }

    .choice.selected .tick {
      border: 7px solid var(--bc-primary);
    }

    ion-toggle {
      flex: none;
      --track-background-checked: var(--bc-primary);
    }
  `,
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/profile" /></ion-buttons>
        <ion-title>Preferences</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="pf-page">
      <div class="pf-body">
        <p class="pf-label">Date format</p>
        <section class="pf-card" role="radiogroup" aria-label="Date format">
          @for (option of dateFormats; track option.value) {
            <button
              type="button"
              class="pf-row choice"
              role="radio"
              [class.selected]="prefs().dateFormat === option.value"
              [attr.aria-checked]="prefs().dateFormat === option.value"
              (click)="save({ dateFormat: option.value })"
            >
              <span class="pf-text"><span class="pf-title">{{ dateExample(option.value) }}</span><span class="pf-sub">{{ option.label }}</span></span>
              <span class="tick"></span>
            </button>
          }
        </section>

        <p class="pf-label">Time format</p>
        <section class="pf-card" role="radiogroup" aria-label="Time format">
          @for (option of timeFormats; track option.value) {
            <button
              type="button"
              class="pf-row choice"
              role="radio"
              [class.selected]="prefs().timeFormat === option.value"
              [attr.aria-checked]="prefs().timeFormat === option.value"
              (click)="save({ timeFormat: option.value })"
            >
              <span class="pf-text"><span class="pf-title">{{ timeExample(option.value) }}</span><span class="pf-sub">{{ option.label }}</span></span>
              <span class="tick"></span>
            </button>
          }
        </section>

        <p class="pf-label">Notifications</p>
        <section class="pf-card">
          @for (topic of topics; track topic.key) {
            <div class="pf-row static">
              <ion-icon class="pf-icon" [name]="topic.icon" />
              <span class="pf-text"><span class="pf-title">{{ topic.title }}</span><span class="pf-sub">{{ topic.sub }}</span></span>
              <ion-toggle
                [checked]="prefs().notifications[topic.key]"
                [attr.aria-label]="topic.title"
                (ionChange)="setTopic(topic.key, $event.detail.checked)"
              />
            </div>
          }
        </section>
        <p class="pf-intro">These are the notifications in the app's Notifications list. Account and security messages always come through.</p>
      </div>
    </ion-content>
  `
})
export class PreferencesPage {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private toast = inject(ToastController);

  dateFormats = DATE_FORMATS;
  timeFormats = TIME_FORMATS;
  topics = TOPICS;
  private now = new Date();
  /** Shown at once when a choice is tapped; put back if saving fails. */
  private pending = signal<UserPreferences | null>(null);
  prefs = computed(() => this.pending() || this.auth.user()?.preferences || DEFAULT_PREFERENCES);

  dateExample(format: DateFormat) {
    return formatDateAs(this.now, format);
  }

  timeExample(format: TimeFormat) {
    return formatTimeAs(this.now, format);
  }

  setTopic(topic: NotificationTopic, on: boolean) {
    if (this.prefs().notifications[topic] === on) return;
    void this.save({ notifications: { ...this.prefs().notifications, [topic]: on } });
  }

  async save(change: Partial<UserPreferences>) {
    const before = this.prefs();
    this.pending.set({ ...before, ...change });
    try {
      const res = await this.api.savePreferences(change).toPromise();
      if (res?.user) this.auth.updateUser(res.user);
      this.pending.set(null);
    } catch (e) {
      this.pending.set(null);
      const toast = await this.toast.create({ message: apiErrorMessage(e, 'Could not save your preference'), duration: 2600, color: 'danger' });
      await toast.present();
    }
  }
}
