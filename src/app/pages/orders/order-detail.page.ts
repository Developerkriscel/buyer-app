import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { formatDate, formatDateTime, formatMoney } from '../../core/format';
import { statusBadge } from '../../core/status-badge';

interface Order {
  id: number;
  order_number: string;
  status: string;
  ordered_at: string;
  expected_delivery?: string | null;
  total_amount: number;
  notes?: string | null;
  delivery_address?: string | null;
}

interface OrderItem {
  id: number;
  product_id?: number | null;
  name: string;
  sku?: string | null;
  qty: number;
  unit_price: number;
}

interface Shipment {
  courier?: string | null;
  tracking_number?: string | null;
  current_status?: string | null;
  expected_delivery?: string | null;
}

interface TrackingEvent {
  id: number;
  status: string;
  note?: string | null;
  occurred_at: string;
}

@Component({
  selector: 'app-order-detail',
  standalone: true,
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner],
  styleUrls: ['./orders-shared.scss'],
  styles: [
    `
      .od-label {
        margin: 20px 4px 10px;
        color: #64748b;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.12em;
        text-transform: uppercase;
      }
      .od-delivery {
        display: flex;
        align-items: center;
        gap: 6px;
        margin: 12px 0 0;
        padding-top: 10px;
        border-top: 1px solid #f1f5f9;
        color: #475569;
        font-size: var(--bc-fs-sm);
      }
      .od-delivery ion-icon {
        color: #2563eb;
        font-size: 16px;
      }
      .od-delivery strong {
        color: #0f172a;
        font-weight: 600;
      }
      .od-item {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 0;
      }
      .od-item + .od-item {
        border-top: 1px solid #f1f5f9;
      }
      .od-item-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .od-item-name {
        color: #1e293b;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        line-height: 1.35;
        text-decoration: none;
      }
      a.od-item-name {
        color: #1d4ed8;
      }
      .od-item-meta {
        color: #64748b;
        font-size: var(--bc-fs-xs);
      }
      .od-item-total {
        flex: none;
        color: #0f172a;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
      }
      .od-total {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        margin-top: 4px;
        padding-top: 10px;
        border-top: 1px dashed #e2e8f0;
        color: #0f172a;
        font-size: var(--bc-fs-md);
        font-weight: 700;
      }
      .od-text {
        margin: 0;
        color: #334155;
        font-size: var(--bc-fs-sm);
        line-height: 1.5;
        white-space: pre-line;
      }
      .od-row {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 4px 0;
        color: #64748b;
        font-size: var(--bc-fs-sm);
      }
      .od-row strong {
        color: #0f172a;
        font-weight: 600;
        text-align: right;
        overflow-wrap: anywhere;
      }
      .od-timeline {
        position: relative;
        padding-left: 22px;
      }
      .od-event {
        position: relative;
        padding-bottom: 14px;
      }
      .od-event:last-child {
        padding-bottom: 0;
      }
      .od-event::before {
        content: '';
        position: absolute;
        top: 4px;
        left: -18px;
        width: 10px;
        height: 10px;
        border: 2px solid #2563eb;
        border-radius: 50%;
        background: #fff;
      }
      .od-event:first-child::before {
        background: #2563eb;
      }
      .od-event:not(:last-child)::after {
        content: '';
        position: absolute;
        top: 18px;
        bottom: 0;
        left: -12px;
        width: 2px;
        background: #dbeafe;
      }
      .od-event strong {
        display: block;
        color: #0f172a;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
      }
      .od-event span {
        color: #64748b;
        font-size: var(--bc-fs-xs);
      }
    `
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/orders" /></ion-buttons>
        <ion-title class="oe-title">Order</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="bc-page">
      <div class="oe-body">
        @if (order(); as item) {
          <section class="oe-card">
            <div class="oe-top">
              <div class="oe-heading">
                <strong>Order <span class="oe-ref">#{{ item.order_number }}</span></strong>
                <span class="oe-date">Placed {{ formatDateTime(item.ordered_at) }}</span>
              </div>
              <span [class]="'oe-chip chip-' + badge(item.status).tone">
                <ion-icon [name]="badge(item.status).icon" aria-hidden="true" />{{ item.status }}
              </span>
            </div>
            <p class="od-delivery">
              <ion-icon name="car-outline" aria-hidden="true" />
              @if (expectedDelivery(); as date) {
                Expected delivery <strong>{{ formatDate(date) }}</strong>
              } @else {
                Delivery date will be confirmed soon
              }
            </p>
          </section>

          <p class="od-label">Products</p>
          <section class="oe-card">
            @for (line of items(); track line.id) {
              <div class="od-item">
                <div class="od-item-info">
                  @if (line.product_id) {
                    <a class="od-item-name" [routerLink]="['/product', line.product_id]">{{ line.name }}</a>
                  } @else {
                    <span class="od-item-name">{{ line.name }}</span>
                  }
                  <span class="od-item-meta">{{ line.qty }} × ₹{{ formatMoney(line.unit_price) }}</span>
                </div>
                <span class="od-item-total">₹{{ formatMoney(line.qty * line.unit_price) }}</span>
              </div>
            } @empty {
              <p class="od-text">No products are listed for this order.</p>
            }
            <div class="od-total"><span>Order total</span><span>₹{{ formatMoney(item.total_amount) }}</span></div>
          </section>

          @if (item.delivery_address) {
            <p class="od-label">Deliver to</p>
            <section class="oe-card"><p class="od-text">{{ item.delivery_address }}</p></section>
          }
          @if (item.notes) {
            <p class="od-label">Your note</p>
            <section class="oe-card"><p class="od-text">{{ item.notes }}</p></section>
          }
          @if (shipment(); as ship) {
            <p class="od-label">Shipment</p>
            <section class="oe-card">
              @if (ship.courier) {
                <div class="od-row"><span>Courier</span><strong>{{ ship.courier }}</strong></div>
              }
              @if (ship.tracking_number) {
                <div class="od-row"><span>Tracking number</span><strong>{{ ship.tracking_number }}</strong></div>
              }
              @if (ship.current_status) {
                <div class="od-row"><span>Status</span><strong>{{ ship.current_status }}</strong></div>
              }
            </section>
          }
          @if (timeline().length) {
            <p class="od-label">Order updates</p>
            <section class="oe-card">
              <div class="od-timeline">
                @for (event of timeline(); track event.id) {
                  <div class="od-event">
                    <strong>{{ event.status }}</strong>
                    <span>{{ event.note && event.note !== event.status ? event.note + ' · ' : '' }}{{ formatDateTime(event.occurred_at) }}</span>
                  </div>
                }
              </div>
            </section>
          }
        } @else if (failed()) {
          <p class="oe-note">This order could not be loaded. Go back and try again.</p>
        } @else {
          <div class="oe-status"><ion-spinner name="crescent" /></div>
        }
      </div>
    </ion-content>
  `
})
export class OrderDetailPage {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);

  order = signal<Order | null>(null);
  items = signal<OrderItem[]>([]);
  shipment = signal<Shipment | null>(null);
  /** Newest update first. */
  timeline = signal<TrackingEvent[]>([]);
  failed = signal(false);
  expectedDelivery = computed(() => this.shipment()?.expected_delivery || this.order()?.expected_delivery || null);

  formatDate = formatDate;
  formatDateTime = formatDateTime;
  formatMoney = formatMoney;
  badge = statusBadge;

  constructor() {
    void this.load(Number(this.route.snapshot.paramMap.get('id')));
  }

  private async load(id: number) {
    try {
      const res = await firstValueFrom(this.api.order(id));
      this.order.set(res?.order || null);
      this.items.set(res?.items || []);
      this.shipment.set(res?.shipment || null);
      this.timeline.set([...(res?.timeline || [])].reverse());
      this.failed.set(!res?.order);
    } catch {
      this.failed.set(true);
    }
  }
}
