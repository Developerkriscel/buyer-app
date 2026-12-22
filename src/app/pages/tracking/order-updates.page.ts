import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSpinner,
  IonTitle,
  IonToolbar
} from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, OrderUpdate } from '../../core/api.service';
import { formatDate, formatTimeAs, displayPrefs, parseApiDate } from '../../core/format';
import { statusBadge } from '../../core/status-badge';

/** Dot colours for each status tone, matching the chips on the order pages. */
const DOT_COLOURS: Record<string, string> = {
  blue: 'background:#dbeafe;color:#1d4ed8',
  green: 'background:#dcfce7;color:#15803d',
  amber: 'background:#fef3c7;color:#b45309',
  red: 'background:#fee2e2;color:#b91c1c',
  grey: 'background:#f1f5f9;color:#475569'
};

/** Order Updates (Quick Access on Home): every update on the buyer's orders, newest first, a day at a time. */
@Component({
  selector: 'app-order-updates',
  standalone: true,
  imports: [
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonContent,
    IonIcon,
    IonSpinner,
    IonRefresher,
    IonRefresherContent
  ],
  styleUrls: ['../orders/orders-shared.scss', './tracking-shared.scss'],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/tabs/home" /></ion-buttons>
        <ion-title class="oe-title">Order Updates</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="bc-page">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="oe-body">
        @if (!loaded()) {
          <div class="oe-status"><ion-spinner name="crescent" /></div>
        } @else if (failed()) {
          <div class="tk-retry">
            <p class="oe-note">Your order updates could not be loaded.</p>
            <button type="button" class="oe-more" (click)="load()">Try again</button>
          </div>
        } @else {
          @for (day of days(); track day.label) {
            <h2 class="tk-section-title">{{ day.label }}</h2>
            <ol class="tk-timeline">
              @for (update of day.updates; track update.id) {
                <li>
                  <a class="tk-event" [routerLink]="['/orders', update.orderId]">
                    <span class="tk-rail">
                      <span class="tk-dot" [style]="dot(update.status)">
                        <ion-icon [name]="badge(update.status).icon" aria-hidden="true" />
                      </span>
                      <span class="tk-line"></span>
                    </span>
                    <span class="tk-event-body">
                      <span class="tk-event-top">
                        <strong>{{ update.status }}</strong>
                        <time>{{ time(update.occurredAt) }}</time>
                      </span>
                      @if (update.note) {
                        <p>{{ update.note }}</p>
                      }
                      <span class="tk-event-order">Order #{{ update.orderNumber }}</span>
                    </span>
                  </a>
                </li>
              }
            </ol>
          } @empty {
            <p class="oe-note">No updates yet. Updates on your orders show here.</p>
          }
        }
      </div>
    </ion-content>
  `
})
export class OrderUpdatesPage {
  private api = inject(ApiService);

  private items = signal<OrderUpdate[]>([]);
  loaded = signal(false);
  failed = signal(false);

  /** Today, Yesterday, then dates; the server sends the newest first. */
  days = computed(() => {
    const days: { label: string; updates: OrderUpdate[] }[] = [];
    for (const update of this.items()) {
      const label = this.dayLabel(update.occurredAt);
      const last = days.at(-1);
      if (last?.label === label) last.updates.push(update);
      else days.push({ label, updates: [update] });
    }
    return days;
  });

  badge = statusBadge;

  constructor() {
    void this.load();
  }

  /** Quiet: keep showing the list while it reloads (pull to refresh). */
  async load(quiet = false) {
    if (!quiet) this.loaded.set(false);
    this.failed.set(false);
    try {
      const res = await firstValueFrom(this.api.orderUpdates());
      this.items.set(res?.items || []);
    } catch {
      this.failed.set(true);
    } finally {
      this.loaded.set(true);
    }
  }

  async refresh(event: Event) {
    await this.load(true);
    await (event.target as HTMLIonRefresherElement | null)?.complete();
  }

  dot(status: string) {
    return DOT_COLOURS[statusBadge(status).tone];
  }

  time(value: string) {
    const date = parseApiDate(value);
    return date ? formatTimeAs(date, displayPrefs().timeFormat) : '';
  }

  private dayLabel(value: string) {
    const date = parseApiDate(value);
    if (!date) return 'Earlier';
    const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((startOf(new Date()) - startOf(date)) / 86_400_000);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    return formatDate(value);
  }
}
