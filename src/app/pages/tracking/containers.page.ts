import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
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
  IonToolbar,
  NavController
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { chevronBackOutline, cloudOfflineOutline } from 'ionicons/icons';
import { firstValueFrom } from 'rxjs';
import { BreadcrumbsComponent, type Crumb } from '../../components/breadcrumbs.component';
import type { ContainerDateField, ContainerList, ContainerRow, ContainerSort, ContainerStatusFilter } from '../../core/api.service';
import { ApiService } from '../../core/api.service';
import { formatDate } from '../../core/format';
import { apiErrorMessage } from '../../core/http-error';
import { CATEGORY_TONES, type ContainerTone, STAGE_ICONS, SORT_OPTIONS, STATUS_OPTIONS, etaNote } from './container-ui';

interface SummaryCard {
  filter: ContainerStatusFilter;
  title: string;
  icon: string;
  tone: ContainerTone;
  count: number;
  sub: string;
  alert?: string;
}

const LIST_TITLES: Record<ContainerStatusFilter, string> = {
  all: 'All containers',
  on_water: 'Containers on water',
  in_transit: 'Containers in transit',
  delivered: 'Delivered containers',
  cancelled: 'Cancelled containers',
  upcoming: 'Upcoming arrivals',
  delayed: 'Delayed containers'
};

/**
 * Container tracking (Quick Access on Home): six summary cards over all the buyer's containers, each of which
 * filters the list below to its containers; the list can be searched, filtered by status and date, sorted and
 * paged, and each container opens its details page. The server does the counting, filtering and paging.
 */
@Component({
  selector: 'app-containers',
  standalone: true,
  imports: [
    RouterLink,
    BreadcrumbsComponent,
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
  styleUrls: ['./container-shared.scss', './containers.page.scss'],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/tabs/home" /></ion-buttons>
        <ion-title class="ct-title">Containers</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="bc-page">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="ct-wrap">
        <app-breadcrumbs [items]="crumbs" />
        <header class="ct-intro">
          <h1>Container Tracking</h1>
          <p>Every container on your orders, from booking to delivery.</p>
        </header>

        @if (!list()) {
          @if (error()) {
            <section class="ct-state" role="alert">
              <span class="ct-state-icon tone-red"><ion-icon name="cloud-offline-outline" aria-hidden="true" /></span>
              <h2>Couldn't load your containers</h2>
              <p>{{ error() }}</p>
              <button type="button" class="ct-button" (click)="load()">Try again</button>
            </section>
          } @else {
            <div class="ct-loading" role="status" aria-label="Loading containers"><ion-spinner name="crescent" /></div>
          }
        } @else if (list(); as data) {
          <section class="ct-cards" aria-label="Container summary">
            @for (card of cards(); track card.filter) {
              <button
                type="button"
                [class]="'ct-card tone-' + card.tone"
                [class.active]="status() === card.filter"
                [attr.aria-pressed]="status() === card.filter"
                (click)="pick(card.filter)"
              >
                <span class="ct-card-icon"><ion-icon [name]="card.icon" aria-hidden="true" /></span>
                <span class="ct-card-title">{{ card.title }}</span>
                <strong class="ct-card-count">{{ card.count }}</strong>
                <span class="ct-card-sub">{{ card.sub }}</span>
                @if (card.alert) {
                  <span class="ct-card-alert"><ion-icon name="alert-circle-outline" aria-hidden="true" />{{ card.alert }}</span>
                }
              </button>
            }
          </section>

          <section class="ct-panel" aria-labelledby="ct-list-title" #listTop>
            <div class="ct-panel-head">
              <h2 id="ct-list-title">{{ listTitle() }}</h2>
              <p class="ct-range" aria-live="polite">{{ rangeText() }}</p>
            </div>

            <div class="ct-filters" role="search" aria-label="Find containers">
              <label class="ct-search f-search">
                <ion-icon name="search-outline" aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search by container or invoice number"
                  placeholder="Search container or invoice number"
                  maxlength="40"
                  autocomplete="off"
                  enterkeyhint="search"
                  [value]="search()"
                  (input)="onSearch($event)"
                />
                @if (search()) {
                  <button type="button" class="ct-clear" (click)="clearSearch()" aria-label="Clear search">
                    <ion-icon name="close-outline" aria-hidden="true" />
                  </button>
                }
              </label>
              <label class="ct-field f-status">
                <span>Status</span>
                <select (change)="setStatus($event)">
                  @for (option of statusOptions; track option.value) {
                    <option [value]="option.value" [selected]="option.value === status()">{{ option.label }}</option>
                  }
                </select>
              </label>
              <label class="ct-field f-sort">
                <span>Sort by</span>
                <select (change)="setSort($event)">
                  @for (option of sortOptions; track option.value) {
                    <option [value]="option.value" [selected]="option.value === sort()">{{ option.label }}</option>
                  }
                </select>
              </label>
              <label class="ct-field f-date">
                <span>Filter by date</span>
                <select (change)="setDateField($event)">
                  @for (option of dateFields; track option.value) {
                    <option [value]="option.value" [selected]="option.value === dateField()">{{ option.label }}</option>
                  }
                </select>
              </label>
              <label class="ct-field f-from">
                <span>From</span>
                <input type="date" [value]="from()" [attr.max]="to() || null" (change)="setFrom($event)" />
              </label>
              <label class="ct-field f-to">
                <span>To</span>
                <input type="date" [value]="to()" [attr.min]="from() || null" (change)="setTo($event)" />
              </label>
              <div class="f-clear">
                @if (filtered()) {
                  <button type="button" class="ct-reset" (click)="clearFilters()">
                    <ion-icon name="close-circle-outline" aria-hidden="true" />Clear filters
                  </button>
                }
              </div>
            </div>
            @if (dateError()) {
              <p class="ct-banner" role="alert"><ion-icon name="alert-circle-outline" aria-hidden="true" />{{ dateError() }}</p>
            }
            @if (error()) {
              <p class="ct-banner" role="alert">
                <ion-icon name="alert-circle-outline" aria-hidden="true" />Couldn't refresh: {{ error() }}
                <button type="button" class="ct-link" (click)="load()">Try again</button>
              </p>
            }

            <div class="ct-results" [class.busy]="loading()" [attr.aria-busy]="loading()">
              @if (!data.items.length) {
                <div class="ct-empty">
                  <span class="ct-state-icon tone-indigo"><ion-icon name="cube-outline" aria-hidden="true" /></span>
                  @if (data.summary.total) {
                    <h3>No containers match</h3>
                    <p>Try another search, status or date range.</p>
                    <button type="button" class="ct-button secondary" (click)="clearFilters()">Clear filters</button>
                  } @else {
                    <h3>No containers yet</h3>
                    <p>Containers show here once an order is booked for sea freight.</p>
                  }
                </div>
              } @else {
                <!-- Wide screens: a table. -->
                <div class="ct-table-wrap">
                  <table class="ct-table">
                    <thead>
                      <tr>
                        <th scope="col">Container Number</th>
                        <th scope="col">Invoice Number</th>
                        <th scope="col">Booking Date</th>
                        <th scope="col">Departure Date</th>
                        <th scope="col">ETA</th>
                        <th scope="col">Current Location</th>
                        <th scope="col">Destination Port</th>
                        <th scope="col">Status</th>
                        <th scope="col">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (c of data.items; track c.id) {
                        <tr [class.delayed]="c.delayed" (click)="open(c)">
                          <th scope="row">
                            <span class="ct-number">{{ c.containerNumber }}</span>
                            <small>{{ c.containerType || c.containerSize || 'Container' }}</small>
                          </th>
                          <td [class.muted]="!c.invoiceNumber">{{ invoiceText(c) }}</td>
                          <td>{{ formatDate(c.bookingDate) }}</td>
                          <td [class.muted]="!c.departureDate">{{ c.departureDate ? formatDate(c.departureDate) : 'Not yet' }}</td>
                          <td class="ct-eta">
                            <strong [class.late]="c.delayed">{{ formatDate(c.eta) }}</strong>
                            @if (etaNote(c); as note) {
                              <span [class]="'ct-note tone-' + note.tone">{{ note.text }}</span>
                            }
                          </td>
                          <td>{{ c.currentLocation || '—' }}</td>
                          <td>{{ c.destinationPort || '—' }}</td>
                          <td>
                            <span [class]="'ct-chip tone-' + tone(c)"><ion-icon [name]="stageIcon(c)" aria-hidden="true" />{{ c.stageLabel }}</span>
                          </td>
                          <td>
                            <a
                              class="ct-view"
                              [routerLink]="['/containers', c.id]"
                              (click)="$event.stopPropagation()"
                              [attr.aria-label]="'View details of ' + c.containerNumber"
                            >
                              View details
                            </a>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>

                <!-- Phones and tablets: a card per container. -->
                <ul class="ct-items">
                  @for (c of data.items; track c.id) {
                    <li>
                      <a class="ct-item" [class.delayed]="c.delayed" [routerLink]="['/containers', c.id]">
                        <div class="ct-item-top">
                          <div class="ct-item-name">
                            <strong class="ct-number">{{ c.containerNumber }}</strong>
                            <small>{{ c.containerType || c.containerSize || 'Container' }} · to {{ c.destinationPort || '—' }}</small>
                          </div>
                          <span [class]="'ct-chip tone-' + tone(c)"><ion-icon [name]="stageIcon(c)" aria-hidden="true" />{{ c.stageLabel }}</span>
                        </div>
                        <dl class="ct-item-grid">
                          <div>
                            <dt>Invoice</dt>
                            <dd [class.muted]="!c.invoiceNumber">{{ invoiceText(c) }}</dd>
                          </div>
                          <div>
                            <dt>Booked</dt>
                            <dd>{{ formatDate(c.bookingDate) }}</dd>
                          </div>
                          <div>
                            <dt>Departed</dt>
                            <dd [class.muted]="!c.departureDate">{{ c.departureDate ? formatDate(c.departureDate) : 'Not yet' }}</dd>
                          </div>
                          <div class="ct-eta">
                            <dt>ETA</dt>
                            <dd>
                              <strong [class.late]="c.delayed">{{ formatDate(c.eta) }}</strong>
                              @if (etaNote(c); as note) {
                                <span [class]="'ct-note tone-' + note.tone">{{ note.text }}</span>
                              }
                            </dd>
                          </div>
                          <div class="wide">
                            <dt>Current location</dt>
                            <dd><ion-icon name="location-outline" aria-hidden="true" />{{ c.currentLocation || '—' }}</dd>
                          </div>
                        </dl>
                        <span class="ct-item-foot">View details<ion-icon name="chevron-forward-outline" aria-hidden="true" /></span>
                      </a>
                    </li>
                  }
                </ul>
              }
            </div>

            @if (data.total) {
              <nav class="ct-pager" aria-label="Pages of containers">
                <label class="ct-size">
                  <span>Rows per page</span>
                  <select (change)="setPageSize($event)">
                    @for (size of pageSizes; track size) {
                      <option [value]="size" [selected]="size === pageSize()">{{ size }}</option>
                    }
                  </select>
                </label>
                <div class="ct-pages">
                  <button type="button" class="ct-page" (click)="goTo(data.page - 1)" [disabled]="data.page <= 1 || loading()" aria-label="Previous page">
                    <ion-icon name="chevron-back-outline" aria-hidden="true" />
                  </button>
                  @for (p of pageNumbers(); track p) {
                    <button
                      type="button"
                      class="ct-page"
                      [class.active]="p === data.page"
                      [attr.aria-current]="p === data.page ? 'page' : null"
                      [attr.aria-label]="'Page ' + p"
                      [disabled]="loading()"
                      (click)="goTo(p)"
                    >
                      {{ p }}
                    </button>
                  }
                  <button
                    type="button"
                    class="ct-page"
                    (click)="goTo(data.page + 1)"
                    [disabled]="data.page >= data.pages || loading()"
                    aria-label="Next page"
                  >
                    <ion-icon name="chevron-forward-outline" aria-hidden="true" />
                  </button>
                </div>
                <span class="ct-page-text">Page {{ data.page }} of {{ data.pages }}</span>
              </nav>
            }
          </section>
        }
      </div>
    </ion-content>
  `
})
export class ContainersPage {
  private api = inject(ApiService);
  private nav = inject(NavController);
  private route = inject(ActivatedRoute);
  private content = viewChild(IonContent);
  private listTop = viewChild<ElementRef<HTMLElement>>('listTop');

  readonly crumbs: Crumb[] = [{ label: 'Dashboard', link: '/tabs/home' }, { label: 'Containers' }];
  readonly statusOptions = STATUS_OPTIONS;
  readonly sortOptions = SORT_OPTIONS;
  readonly dateFields: { value: ContainerDateField; label: string }[] = [
    { value: 'booking', label: 'Booking date' },
    { value: 'departure', label: 'Departure date' },
    { value: 'eta', label: 'ETA' }
  ];
  readonly pageSizes = [10, 20, 50];

  search = signal('');
  status = signal<ContainerStatusFilter>('all');
  sort = signal<ContainerSort>('booking_desc');
  dateField = signal<ContainerDateField>('booking');
  from = signal('');
  to = signal('');
  page = signal(1);
  pageSize = signal(10);

  list = signal<ContainerList | null>(null);
  loading = signal(false);
  error = signal('');
  dateError = signal('');

  private request = 0;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  formatDate = formatDate;
  etaNote = (c: ContainerRow) => etaNote(c);

  cards = computed<SummaryCard[]>(() => {
    const s = this.list()?.summary;
    if (!s) return [];
    return [
      { filter: 'all', title: 'Total Containers', icon: 'cube-outline', tone: 'indigo', count: s.total, sub: 'On all your orders' },
      { filter: 'on_water', title: 'On Water', icon: 'boat-outline', tone: 'blue', count: s.onWater, sub: 'At sea now' },
      { filter: 'delivered', title: 'Delivered', icon: 'checkmark-circle-outline', tone: 'green', count: s.delivered, sub: 'Reached you' },
      { filter: 'cancelled', title: 'Cancelled', icon: 'close-circle-outline', tone: 'red', count: s.cancelled, sub: 'Will not ship' },
      { filter: 'in_transit', title: 'In Transit', icon: 'navigate-outline', tone: 'amber', count: s.inTransit, sub: 'At origin, port, customs or on the road' },
      {
        filter: 'upcoming',
        title: 'ETA',
        icon: 'time-outline',
        tone: 'teal',
        count: s.upcoming,
        sub: s.nextEta ? `Next arrival ${formatDate(s.nextEta)}` : 'No arrivals due',
        alert: s.delayed ? `${s.delayed} delayed` : undefined
      }
    ];
  });

  listTitle = computed(() => LIST_TITLES[this.status()]);

  filtered = computed(() => !!this.search().trim() || this.status() !== 'all' || !!this.from() || !!this.to());

  rangeText = computed(() => {
    const data = this.list();
    if (!data || !data.total) return 'No containers to show';
    const start = (data.page - 1) * data.pageSize + 1;
    const end = start + data.items.length - 1;
    return `Showing ${start}–${end} of ${data.total} ${data.total === 1 ? 'container' : 'containers'}`;
  });

  /** Up to five page numbers around the current page. */
  pageNumbers = computed(() => {
    const data = this.list();
    if (!data) return [];
    const first = Math.max(1, Math.min(data.page - 2, data.pages - 4));
    const last = Math.min(data.pages, first + 4);
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });

  constructor() {
    addIcons({ chevronBackOutline, cloudOfflineOutline });
    // A link may open the list already filtered, e.g. /containers?status=on_water.
    const params = this.route.snapshot.queryParamMap;
    const status = params.get('status') as ContainerStatusFilter | null;
    if (status && STATUS_OPTIONS.some((option) => option.value === status)) {
      this.status.set(status);
      if (status === 'upcoming') this.sort.set('eta_asc');
    }
    const search = params.get('q');
    if (search) this.search.set(search.slice(0, 40));
    void this.load();
  }

  /** Back from a container's page: refresh quietly, keeping the filters. */
  ionViewWillEnter() {
    if (this.list()) void this.load();
  }

  async load() {
    const request = ++this.request;
    this.loading.set(true);
    const dates = !!(this.from() || this.to());
    try {
      const data = await firstValueFrom(
        this.api.containers({
          q: this.search().trim() || undefined,
          status: this.status(),
          sort: this.sort(),
          dateField: dates ? this.dateField() : undefined,
          from: this.from() || undefined,
          to: this.to() || undefined,
          page: this.page(),
          pageSize: this.pageSize()
        })
      );
      if (request !== this.request) return;
      this.list.set(data);
      this.page.set(data.page);
      this.error.set('');
    } catch (error) {
      if (request !== this.request) return;
      this.error.set(apiErrorMessage(error, 'Your containers could not be loaded.'));
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  async refresh(event: Event) {
    await this.load();
    await (event.target as HTMLIonRefresherElement | null)?.complete();
  }

  /** A summary card: show just its containers (the ETA card soonest first), then bring the list into view. */
  async pick(filter: ContainerStatusFilter) {
    window.clearTimeout(this.searchTimer);
    this.status.set(filter);
    this.search.set('');
    this.from.set('');
    this.to.set('');
    this.dateError.set('');
    this.sort.set(filter === 'upcoming' ? 'eta_asc' : 'booking_desc');
    this.page.set(1);
    await this.load();
    await this.showList();
  }

  onSearch(event: Event) {
    this.search.set((event.target as HTMLInputElement).value);
    window.clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.apply(), 300);
  }

  clearSearch() {
    window.clearTimeout(this.searchTimer);
    this.search.set('');
    this.apply();
  }

  setStatus(event: Event) {
    this.status.set((event.target as HTMLSelectElement).value as ContainerStatusFilter);
    this.apply();
  }

  setSort(event: Event) {
    this.sort.set((event.target as HTMLSelectElement).value as ContainerSort);
    this.apply();
  }

  setDateField(event: Event) {
    this.dateField.set((event.target as HTMLSelectElement).value as ContainerDateField);
    if (this.from() || this.to()) this.apply();
  }

  setFrom(event: Event) {
    this.from.set((event.target as HTMLInputElement).value);
    this.applyDates();
  }

  setTo(event: Event) {
    this.to.set((event.target as HTMLInputElement).value);
    this.applyDates();
  }

  setPageSize(event: Event) {
    this.pageSize.set(Number((event.target as HTMLSelectElement).value) || 10);
    this.apply();
  }

  clearFilters() {
    window.clearTimeout(this.searchTimer);
    this.search.set('');
    this.status.set('all');
    this.sort.set('booking_desc');
    this.dateField.set('booking');
    this.from.set('');
    this.to.set('');
    this.dateError.set('');
    this.apply();
  }

  async goTo(page: number) {
    const data = this.list();
    if (!data || page < 1 || page > data.pages || page === data.page) return;
    this.page.set(page);
    await this.load();
    await this.showList(true);
  }

  open(c: ContainerRow) {
    void this.nav.navigateForward(['/containers', c.id]);
  }

  invoiceText(c: ContainerRow) {
    if (!c.invoiceNumber) return 'Not issued yet';
    return c.invoiceCount > 1 ? `${c.invoiceNumber} +${c.invoiceCount - 1}` : c.invoiceNumber;
  }

  tone(c: ContainerRow) {
    return CATEGORY_TONES[c.category];
  }

  stageIcon(c: ContainerRow) {
    return STAGE_ICONS[c.stage];
  }

  /** Any filter change starts again from page 1. */
  private apply() {
    this.page.set(1);
    void this.load();
  }

  private applyDates() {
    if (this.from() && this.to() && this.from() > this.to()) {
      this.dateError.set('The From date is after the To date.');
      return;
    }
    this.dateError.set('');
    this.apply();
  }

  /** Brings the list into view: after a card, if it is out of sight; after paging, if its top has scrolled away. */
  private async showList(paging = false) {
    const content = this.content();
    const top = this.listTop()?.nativeElement;
    if (!content || !top) return;
    const scroller = await content.getScrollElement();
    const offset = top.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const visible = offset >= 0 && offset < scroller.clientHeight * 0.6;
    if (visible || (paging && offset >= 0)) return;
    await content.scrollToPoint(0, scroller.scrollTop + offset - 8, 300);
  }
}
