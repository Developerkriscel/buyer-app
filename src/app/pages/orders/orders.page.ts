import { Component, computed, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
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
import { firstValueFrom, Observable } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { formatDate, formatMoney } from '../../core/format';
import { statusBadge } from '../../core/status-badge';

type View = 'orders' | 'enquiries';

interface Order {
  id: number;
  order_number: string;
  status: string;
  ordered_at: string;
  total_amount: number;
  /** How many products (order lines) the order has. */
  item_count?: number;
}

/** One status chip: a status the buyer's orders have, and how many of them match the search. */
interface StatusCount {
  status: string;
  count: number;
}

interface Enquiry {
  id: number;
  reference: string;
  category: string;
  subject: string;
  status: string;
  created_at: string;
}

const PAGE_SIZE = 20;

/** A list of orders or enquiries, loaded a page at a time. */
class PagedList<T> {
  items = signal<T[]>([]);
  total = signal(0);
  loaded = signal(false);
  failed = signal(false);
  loadingMore = signal(false);
  /** A reload is on its way, e.g. after the buyer changed a filter. */
  busy = signal(false);
  hasMore = computed(() => this.items().length < this.total());
  private page = 1;
  /** Only the latest reload may fill the list. */
  private requestId = 0;

  /** onFirstPage gets the whole response for page 1, for anything sent with the list (e.g. status counts). */
  constructor(
    private fetch: (params: Record<string, number>) => Observable<any>,
    private onFirstPage?: (res: any) => void
  ) {}

  async reload() {
    const requestId = ++this.requestId;
    this.busy.set(true);
    try {
      const res = await firstValueFrom(this.fetch({ page: 1, pageSize: PAGE_SIZE }));
      if (requestId !== this.requestId) return;
      this.page = 1;
      this.items.set(res?.items || []);
      this.total.set(Number(res?.total) || 0);
      this.failed.set(false);
      this.onFirstPage?.(res);
    } catch {
      // A failed refresh keeps what is already shown.
      if (requestId === this.requestId) this.failed.set(true);
    } finally {
      if (requestId === this.requestId) {
        this.loaded.set(true);
        this.busy.set(false);
      }
    }
  }

  async more() {
    const requestId = this.requestId;
    this.loadingMore.set(true);
    try {
      const res = await firstValueFrom(this.fetch({ page: this.page + 1, pageSize: PAGE_SIZE }));
      if (requestId !== this.requestId) return;
      this.page += 1;
      this.items.update((items) => [...items, ...(res?.items || [])]);
    } catch {
      // The button stays, so the buyer can try again.
    } finally {
      this.loadingMore.set(false);
    }
  }
}

@Component({
  selector: 'app-orders',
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
    IonRefresher,
    IonRefresherContent,
    IonSpinner,
  ],
  styleUrls: ['./orders-shared.scss'],
  styles: [
    `
      /* Search box under the banner, like a shop's search bar. */
      .os-search {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 48px;
        padding: 0 4px 0 14px;
        border: 1px solid #cbd5e1;
        border-radius: 14px;
        background: #fff;
        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
        cursor: text;
      }

      .os-search:focus-within {
        border-color: #2563eb;
        box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
      }

      .os-search > ion-icon {
        flex: none;
        color: #64748b;
        font-size: 20px;
      }

      .os-search input {
        flex: 1;
        min-width: 0;
        height: 100%;
        padding: 0;
        border: 0;
        outline: 0;
        background: transparent;
        color: #0f172a;
        font: inherit;
        font-size: var(--bc-fs-md);
      }

      .os-search input::placeholder {
        color: #94a3b8;
      }

      /* The browser's own clear button; ours is below. */
      .os-search input::-webkit-search-cancel-button {
        display: none;
      }

      .os-search-clear {
        display: grid;
        flex: none;
        width: 40px;
        height: 40px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 10px;
        background: transparent;
        color: #94a3b8;
        font-size: 20px;
        cursor: pointer;
      }

      .oe-section-tabs {
        display: flex;
        gap: 4px;
        margin: 0 0 16px;
        padding: 4px;
        border-radius: 12px;
        background: #e9eef5;
      }

      .oe-section-tab {
        display: flex;
        flex: 1;
        min-height: 42px;
        align-items: center;
        justify-content: center;
        border: 1px solid transparent;
        border-radius: 9px;
        background: transparent;
        color: #334155;
        cursor: pointer;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
      }

      .oe-section-tab.active {
        border-color: #2563eb;
        background: #2563eb;
        box-shadow: 0 2px 7px rgba(37, 99, 235, 0.25);
        color: #fff;
      }

      .orders-search-action {
        display: grid;
        width: 40px;
        height: 40px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: transparent;
        color: #2563eb;
        font-size: 22px;
        cursor: pointer;
      }

      ion-title.oe-title {
        text-align: center;
      }

      /* "Filter by status" and "Clear", where a shop shows "Recent searches". */
      .os-filter-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        min-height: 32px;
        margin: 16px 2px 8px;
      }

      .os-filter-head strong {
        color: #0f172a;
        font-size: var(--bc-fs-md);
        font-weight: 700;
      }

      .os-clear {
        padding: 6px 2px;
        border: 0;
        background: none;
        color: #2563eb;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        cursor: pointer;
      }

      /* One row that scrolls sideways, to the screen's edges. */
      .os-chips {
        display: flex;
        gap: 8px;
        margin: 0 -16px 16px;
        padding: 0 16px 2px;
        overflow-x: auto;
        scrollbar-width: none;
      }

      .os-chips::-webkit-scrollbar {
        display: none;
      }

      .os-chip {
        display: inline-flex;
        flex: none;
        align-items: center;
        gap: 6px;
        height: 38px;
        padding: 0 10px 0 12px;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        background: #fff;
        color: #334155;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 500;
        white-space: nowrap;
        cursor: pointer;
        transition: background-color 0.15s, border-color 0.15s, color 0.15s;
      }

      .os-chip ion-icon {
        color: #64748b;
        font-size: 16px;
      }

      .os-chip.tone-blue ion-icon {
        color: #2563eb;
      }

      .os-chip.tone-green ion-icon {
        color: #16a34a;
      }

      .os-chip.tone-amber ion-icon {
        color: #d97706;
      }

      .os-chip.tone-red ion-icon {
        color: #dc2626;
      }

      .os-count {
        min-width: 20px;
        padding: 1px 6px;
        border-radius: 999px;
        background: #f1f5f9;
        color: #475569;
        font-size: var(--bc-fs-xs);
        font-weight: 600;
        text-align: center;
      }

      @media (hover: hover) {
        .os-chip:hover {
          border-color: #93c5fd;
          background: #eff6ff;
          color: #1d4ed8;
        }
      }

      .os-chip.active {
        border-color: #2563eb;
        background: #eff6ff;
        color: #1d4ed8;
        font-weight: 600;
      }

      .os-chip.active .os-count {
        background: #2563eb;
        color: #fff;
      }

      /* The old list, faded while the filtered one loads. */
      .oe-card.os-stale {
        opacity: 0.55;
        transition: opacity 0.15s;
      }

      .os-empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        margin: 28px 8px;
        color: #64748b;
        font-size: var(--bc-fs-sm);
        text-align: center;
      }

      .os-empty ion-icon {
        color: #94a3b8;
        font-size: 32px;
      }

      .os-empty p {
        margin: 4px 0 2px;
        overflow-wrap: anywhere;
      }
    `
  ],
  template: `
    <!-- The orders and enquiries lists use a centered toolbar title. -->
    @if (view() === 'enquiries') {
      <ion-header>
        <ion-toolbar>
          <ion-buttons slot="start"><ion-back-button text="" defaultHref="/tabs/home" /></ion-buttons>
          <ion-title class="oe-title">My Enquiries</ion-title>
        </ion-toolbar>
      </ion-header>
    } @else {
      <ion-header>
        <ion-toolbar>
          <ion-buttons slot="start"><ion-back-button text="" defaultHref="/tabs/home" /></ion-buttons>
          <ion-title class="oe-title">My Orders</ion-title>
          <ion-buttons slot="end">
            <button
              type="button"
              class="orders-search-action"
              [attr.aria-label]="searchOpen() ? 'Close search' : 'Search orders'"
              [attr.aria-expanded]="searchOpen()"
              (click)="toggleSearch()"
            >
              <ion-icon [name]="searchOpen() ? 'close-outline' : 'search-outline'" aria-hidden="true" />
            </button>
          </ion-buttons>
        </ion-toolbar>
      </ion-header>
    }

    <ion-content class="bc-page">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)">
        <ion-refresher-content />
      </ion-refresher>

      <div class="oe-body">
        <nav class="oe-section-tabs" role="tablist" aria-label="Orders and enquiries">
          <button
            type="button"
            role="tab"
            class="oe-section-tab"
            [class.active]="view() === 'enquiries'"
            [attr.aria-selected]="view() === 'enquiries'"
            (click)="setView('enquiries')"
          >Enquiries</button>
          <button
            type="button"
            role="tab"
            class="oe-section-tab"
            [class.active]="view() === 'orders'"
            [attr.aria-selected]="view() === 'orders'"
            (click)="setView('orders')"
          >Orders</button>
        </nav>

        @if (view() === 'orders') {
          @if (searchOpen()) {
            <label class="os-search">
              <ion-icon name="search-outline" aria-hidden="true" />
              <input
                #searchBox
                type="search"
                enterkeyhint="search"
                autocomplete="off"
                maxlength="100"
                placeholder="Search order no. or product"
                aria-label="Search your orders by order number or product"
                [value]="query()"
                (input)="onSearchInput(searchBox.value)"
                (keydown.enter)="applyFilters(); searchBox.blur()"
              />
              @if (query()) {
                <button type="button" class="os-search-clear" aria-label="Clear search" (click)="clearSearch(); searchBox.focus()">
                  <ion-icon name="close-circle" aria-hidden="true" />
                </button>
              }
            </label>
          }

          @if (statuses().length) {
            <div class="os-filter-head">
              <strong id="os-filter-title">Filter by status</strong>
              @if (query() || statusFilter()) {
                <button type="button" class="os-clear" (click)="clearFilters()">Clear</button>
              }
            </div>
            <div class="os-chips" role="group" aria-labelledby="os-filter-title">
              <button
                type="button"
                class="os-chip"
                [class.active]="!statusFilter()"
                [attr.aria-pressed]="!statusFilter()"
                (click)="setStatus('')"
              >
                <ion-icon name="apps-outline" aria-hidden="true" />All<span class="os-count">{{ allCount() }}</span>
              </button>
              @for (item of statuses(); track item.status) {
                <!-- A status with nothing matching the search is left out, unless it is the one chosen. -->
                @if (item.count || item.status === statusFilter()) {
                  <button
                    type="button"
                    [class]="'os-chip tone-' + badge(item.status).tone"
                    [class.active]="item.status === statusFilter()"
                    [attr.aria-pressed]="item.status === statusFilter()"
                    (click)="setStatus(item.status)"
                  >
                    <ion-icon [name]="badge(item.status).icon" aria-hidden="true" />{{ item.status
                    }}<span class="os-count">{{ item.count }}</span>
                  </button>
                }
              }
            </div>
          }

          @if (orders.failed() && orders.items().length) {
            <p class="oe-note">Could not refresh your orders. Pull down to try again.</p>
          }
          @for (order of orders.items(); track order.id) {
            <a class="oe-card" [class.os-stale]="orders.busy()" [routerLink]="['/orders', order.id]">
              <div class="oe-top">
                <div class="oe-heading">
                  <strong>Order <span class="oe-ref">#{{ order.order_number }}</span></strong>
                  <span class="oe-date">{{ formatDate(order.ordered_at) }}</span>
                </div>
                <span [class]="'oe-chip chip-' + badge(order.status).tone">
                  <ion-icon [name]="badge(order.status).icon" aria-hidden="true" />{{ order.status }}
                </span>
              </div>
              <div class="oe-bottom">
                <span class="oe-meta">
                  @if (order.item_count != null) {
                    <span>{{ order.item_count }} {{ order.item_count === 1 ? 'Product' : 'Products' }}</span>
                  }
                  <span class="oe-fill">Total: <strong>₹{{ formatMoney(order.total_amount) }}</strong></span>
                </span>
                <ion-icon class="oe-chevron" name="chevron-forward-outline" aria-hidden="true" />
              </div>
            </a>
          } @empty {
            @if (!orders.loaded()) {
              <div class="oe-status"><ion-spinner name="crescent" /></div>
            } @else if (orders.failed()) {
              <p class="oe-note">Your orders could not be loaded. Pull down to try again.</p>
            } @else if (filtered()) {
              <div class="os-empty">
                <ion-icon name="search-outline" aria-hidden="true" />
                <p>{{ noMatchMessage() }}</p>
                <button type="button" class="os-clear" (click)="clearFilters()">Show all orders</button>
              </div>
            } @else {
              <p class="oe-note">No orders yet.</p>
            }
          }
          @if (orders.hasMore()) {
            <button type="button" class="oe-more" [disabled]="orders.loadingMore()" (click)="orders.more()">
              {{ orders.loadingMore() ? 'Loading…' : 'Show more orders' }}
            </button>
          }
        } @else {
          <a class="oe-raise" routerLink="/enquiries/new">
            <span class="oe-raise-icon"><ion-icon name="add-outline" aria-hidden="true" /></span>
            <span class="oe-raise-copy">
              <strong>Raise an enquiry</strong>
              <small>Ask about a product, price or delivery. Add photos if it helps.</small>
            </span>
            <ion-icon class="oe-chevron" name="chevron-forward-outline" aria-hidden="true" />
          </a>
          @if (enquiries.failed() && enquiries.items().length) {
            <p class="oe-note">Could not refresh your enquiries. Pull down to try again.</p>
          }
          @for (enquiry of enquiries.items(); track enquiry.id) {
            <a class="oe-card" [routerLink]="['/enquiries', enquiry.id]">
              <div class="oe-top">
                <div class="oe-heading">
                  <strong>Enquiry <span class="oe-ref">#{{ enquiry.reference }}</span></strong>
                  <span class="oe-date">{{ formatDate(enquiry.created_at) }}</span>
                </div>
                <span [class]="'oe-chip chip-' + badge(enquiry.status).tone">
                  <ion-icon [name]="badge(enquiry.status).icon" aria-hidden="true" />{{ enquiry.status }}
                </span>
              </div>
              <div class="oe-bottom">
                <span class="oe-meta">
                  <span>{{ enquiry.category }}</span>
                  <span class="oe-fill">{{ enquiry.subject }}</span>
                </span>
                <ion-icon class="oe-chevron" name="chevron-forward-outline" aria-hidden="true" />
              </div>
            </a>
          } @empty {
            @if (!enquiries.loaded()) {
              <div class="oe-status"><ion-spinner name="crescent" /></div>
            } @else if (enquiries.failed()) {
              <p class="oe-note">Your enquiries could not be loaded. Pull down to try again.</p>
            } @else {
              <p class="oe-note">No enquiries yet.</p>
            }
          }
          @if (enquiries.hasMore()) {
            <button type="button" class="oe-more" [disabled]="enquiries.loadingMore()" (click)="enquiries.more()">
              {{ enquiries.loadingMore() ? 'Loading…' : 'Show more enquiries' }}
            </button>
          }
        }
      </div>
    </ion-content>
  `
})
export class OrdersPage {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);

  /** Orders, or enquiries when opened at /enquiries. Each list has a page of its own. */
  view = signal<View>(this.route.snapshot.data['view'] === 'enquiries' ? 'enquiries' : 'orders');
  searchOpen = signal(false);
  private searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  /** The search box as typed; it is sent a moment after the buyer stops typing. */
  query = signal('');
  /** The search and status the shown orders were loaded with. */
  private search = signal('');
  statusFilter = signal('');
  /** Every status the buyer's orders have, with how many match the search. */
  statuses = signal<StatusCount[]>([]);
  allCount = computed(() => this.statuses().reduce((sum, item) => sum + item.count, 0));
  filtered = computed(() => !!(this.search() || this.statusFilter()));
  noMatchMessage = computed(() => {
    const status = this.statusFilter();
    const search = this.search();
    const orders = status ? `${status} orders` : 'orders';
    return search ? `No ${orders} match “${search}”.` : `No ${orders} right now.`;
  });
  private searchTimer?: ReturnType<typeof setTimeout>;

  orders = new PagedList<Order>(
    (params) => {
      const filters: Record<string, string> = {};
      if (this.search()) filters['q'] = this.search();
      if (this.statusFilter()) filters['status'] = this.statusFilter();
      return this.api.orders({ ...params, ...filters });
    },
    (res) => this.statuses.set(Array.isArray(res?.statuses) ? res.statuses : [])
  );
  enquiries = new PagedList<Enquiry>((params) => this.api.enquiries(params));

  formatDate = formatDate;
  formatMoney = formatMoney;
  badge = statusBadge;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
  }

  toggleSearch() {
    const open = !this.searchOpen();
    this.searchOpen.set(open);
    if (open) {
      setTimeout(() => this.searchBox()?.nativeElement.focus(), 150);
    } else if (this.query() || this.search()) {
      this.query.set('');
      this.applyFilters(true);
    }
  }

  setView(view: View) {
    if (this.view() === view) return;
    clearTimeout(this.searchTimer);
    this.view.set(view);
    if (view === 'enquiries') this.searchOpen.set(false);
    void this.reload();
  }

  onSearchInput(value: string) {
    this.query.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.applyFilters(), 350);
  }

  /** Loads the orders for the search box and chosen status. Without force, only if the search changed. */
  applyFilters(force = false) {
    clearTimeout(this.searchTimer);
    const search = this.query().trim();
    if (!force && search === this.search()) return;
    this.search.set(search);
    void this.orders.reload();
  }

  /** Tapping the chosen status again goes back to All. */
  setStatus(status: string) {
    this.statusFilter.set(this.statusFilter() === status ? '' : status);
    this.applyFilters(true);
  }

  clearSearch() {
    this.query.set('');
    this.applyFilters();
  }

  clearFilters() {
    this.query.set('');
    this.statusFilter.set('');
    this.applyFilters(true);
  }

  // Tab pages stay alive, so the lists are reloaded each time the page is shown.
  ionViewWillEnter() {
    void this.reload();
  }

  async refresh(event: Event) {
    await this.reload();
    (event.target as HTMLIonRefresherElement | null)?.complete();
  }

  private reload() {
    return this.view() === 'orders' ? this.orders.reload() : this.enquiries.reload();
  }
}
