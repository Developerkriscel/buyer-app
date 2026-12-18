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
import { ApiService, BuyerShipment } from '../../core/api.service';
import { formatDate, formatDateTime } from '../../core/format';
import { statusBadge } from '../../core/status-badge';

/** Shipment Tracking (Quick Access on Home): where each shipment is. Each opens its order, with the full timeline. */
@Component({
  selector: 'app-shipments',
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
        <ion-title class="oe-title">Shipment Tracking</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="bc-page">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="oe-body">
        @if (!loaded()) {
          <div class="oe-status"><ion-spinner name="crescent" /></div>
        } @else if (failed()) {
          <div class="tk-retry">
            <p class="oe-note">Your shipments could not be loaded.</p>
            <button type="button" class="oe-more" (click)="load()">Try again</button>
          </div>
        } @else if (!items().length) {
          <p class="oe-note">No shipments yet. They show here once an order is dispatched.</p>
        } @else {
          @for (section of sections(); track section.title) {
            @if (section.items.length) {
              <h2 class="tk-section-title">{{ section.title }} <small>{{ section.items.length }}</small></h2>
              @for (item of section.items; track item.id) {
                <a class="oe-card" [routerLink]="item.containerNumber ? ['/containers', item.id] : ['/orders', item.orderId]">
                  <div class="oe-top">
                    <div class="tk-head">
                      <span class="tk-icon"><ion-icon [name]="item.containerNumber ? 'boat-outline' : 'navigate-outline'" aria-hidden="true" /></span>
                      <div class="oe-heading">
                        <strong>Order <span class="oe-ref">#{{ item.orderNumber }}</span></strong>
                        <span class="tk-sub">{{ carrier(item) }}</span>
                      </div>
                    </div>
                    <span [class]="'oe-chip chip-' + badge(statusOf(item)).tone">
                      <ion-icon [name]="badge(statusOf(item)).icon" aria-hidden="true" />{{ statusOf(item) }}
                    </span>
                  </div>
                  @if (item.lastNote || item.lastStatus) {
                    <p class="tk-latest">
                      {{ item.lastNote || item.lastStatus }}
                      @if (item.lastUpdateAt) {
                        <small>Latest update · {{ formatDateTime(item.lastUpdateAt) }}</small>
                      }
                    </p>
                  }
                  <div class="oe-bottom">
                    <span class="oe-meta">
                      @if (cancelled(item)) {
                        <span class="oe-fill">Will not ship</span>
                      } @else if (item.eta) {
                        <span class="oe-fill">{{ delivered(item) ? 'Due' : 'Expected' }} <strong>{{ formatDate(item.eta) }}</strong></span>
                      } @else {
                        <span class="oe-fill">See the full timeline</span>
                      }
                    </span>
                    <ion-icon class="oe-chevron" name="chevron-forward-outline" aria-hidden="true" />
                  </div>
                </a>
              }
            }
          }
        }
      </div>
    </ion-content>
  `
})
export class ShipmentsPage {
  private api = inject(ApiService);

  items = signal<BuyerShipment[]>([]);
  loaded = signal(false);
  failed = signal(false);

  sections = computed(() => [
    { title: 'On the way', items: this.items().filter((item) => !this.delivered(item) && !this.cancelled(item)) },
    { title: 'Delivered', items: this.items().filter((item) => this.delivered(item)) },
    { title: 'Cancelled', items: this.items().filter((item) => this.cancelled(item)) }
  ]);

  badge = statusBadge;
  formatDate = formatDate;
  formatDateTime = formatDateTime;

  constructor() {
    void this.load();
  }

  /** Quiet: keep showing the list while it reloads (pull to refresh). */
  async load(quiet = false) {
    if (!quiet) this.loaded.set(false);
    this.failed.set(false);
    try {
      const res = await firstValueFrom(this.api.shipments());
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

  statusOf(item: BuyerShipment) {
    return item.status || item.lastStatus || 'Processing';
  }

  /** Delivered, not just out for delivery. */
  delivered(item: BuyerShipment) {
    const status = this.statusOf(item);
    return /deliver/i.test(status) && !/out for deliver/i.test(status);
  }

  cancelled(item: BuyerShipment) {
    return /cancel/i.test(this.statusOf(item));
  }

  /** "BlueDart · BDX482910IN", or the container for sea freight. */
  carrier(item: BuyerShipment) {
    if (item.containerNumber) return ['Container ' + item.containerNumber, item.vessel].filter(Boolean).join(' · ');
    return [item.courier, item.trackingNumber].filter(Boolean).join(' · ') || 'Tracking details to follow';
  }
}
