import { Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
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
import { arrowBackOutline, cloudOfflineOutline, informationCircleOutline, removeOutline } from 'ionicons/icons';
import { firstValueFrom } from 'rxjs';
import { BreadcrumbsComponent, type Crumb } from '../../components/breadcrumbs.component';
import { ApiService, type ContainerDetail, type ContainerStage } from '../../core/api.service';
import { formatDate, formatDateTime, parseApiDate } from '../../core/format';
import { apiErrorMessage } from '../../core/http-error';
import { CATEGORY_TONES, type ContainerTone, STAGE_ICONS, etaNote, packLine } from './container-ui';

/** One label and value in a details section. kind marks the values drawn specially. */
interface Fact {
  label: string;
  value?: string | null;
  kind?: 'status' | 'invoices' | 'eta' | 'products' | 'buyer' | 'link';
  mono?: boolean;
  wide?: boolean;
  /** What to say when there is no value. */
  empty?: string;
}

const STATE_TEXT: Record<ContainerStage['state'], string> = {
  done: 'Completed',
  current: 'Current stage',
  upcoming: 'Upcoming',
  skipped: 'Not reached'
};

/** One container: where it is on its journey (timeline), its dates, voyage and cargo. */
@Component({
  selector: 'app-container-detail',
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
  styleUrls: ['./container-shared.scss', './container-detail.page.scss'],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/containers" /></ion-buttons>
        <ion-title class="ct-title">Container Details</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="bc-page">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="ct-wrap">
        <app-breadcrumbs [items]="crumbs" />

        @if (!detail()) {
          @if (missing()) {
            <section class="ct-state">
              <span class="ct-state-icon tone-indigo"><ion-icon name="cube-outline" aria-hidden="true" /></span>
              <h2>Container not found</h2>
              <p>It may have been removed, or it belongs to another account.</p>
              <button type="button" class="ct-button" (click)="backToList()">Back to containers</button>
            </section>
          } @else if (error()) {
            <section class="ct-state" role="alert">
              <span class="ct-state-icon tone-red"><ion-icon name="cloud-offline-outline" aria-hidden="true" /></span>
              <h2>Couldn't load this container</h2>
              <p>{{ error() }}</p>
              <button type="button" class="ct-button" (click)="load()">Try again</button>
            </section>
          } @else {
            <div class="ct-loading" role="status" aria-label="Loading the container"><ion-spinner name="crescent" /></div>
          }
        } @else if (detail(); as c) {
          <section [class]="'cd-hero tone-' + tone()" aria-labelledby="cd-number">
            <div class="cd-hero-top">
              <span class="cd-hero-icon"><ion-icon [name]="stageIcon()" aria-hidden="true" /></span>
              <div class="cd-hero-name">
                <p class="cd-eyebrow">Container</p>
                <h1 id="cd-number" class="ct-number">{{ c.containerNumber }}</h1>
                <p class="cd-hero-sub">{{ heroLine() }}</p>
              </div>
              <span [class]="'ct-chip cd-hero-chip tone-' + tone()"><ion-icon [name]="stageIcon()" aria-hidden="true" />{{ c.stageLabel }}</span>
            </div>

            <div class="cd-route" [class.cancelled]="c.category === 'cancelled'">
              <div class="cd-port">
                <small>Origin port</small>
                <strong>{{ c.originPort || '—' }}</strong>
                <span>{{ c.departureDate ? 'Departed ' + formatDate(c.departureDate) : 'Not departed yet' }}</span>
              </div>
              <div class="cd-track" role="img" [attr.aria-label]="trackLabel()">
                <span class="cd-track-line"><span class="cd-track-fill" [style.width.%]="progress()"></span></span>
                <span class="cd-ship" [style.left]="'clamp(14px, ' + progress() + '%, calc(100% - 14px))'"><ion-icon name="boat-outline" aria-hidden="true" /></span>
              </div>
              <div class="cd-port end">
                <small>Destination port</small>
                <strong>{{ c.destinationPort || '—' }}</strong>
                <span>{{ arrivalLine() }}</span>
              </div>
            </div>

            <div class="cd-highlights">
              <div [class]="'cd-box tone-' + headline().tone">
                <small>{{ headline().label }}</small>
                <strong>{{ headline().value }}</strong>
                @if (headline().note; as note) {
                  <span [class]="'ct-note tone-' + note.tone">{{ note.text }}</span>
                }
              </div>
              <div class="cd-box tone-indigo">
                <small>Current location</small>
                <strong><ion-icon name="location-outline" aria-hidden="true" />{{ c.currentLocation || '—' }}</strong>
                <span class="cd-box-sub">Updated {{ formatDateTime(c.lastUpdated) }}</span>
              </div>
            </div>

            @if (c.category === 'cancelled') {
              <p class="cd-cancelled" role="note">
                <ion-icon name="close-circle-outline" aria-hidden="true" />
                <span>
                  <strong>Cancelled{{ c.cancelledAt ? ' on ' + formatDate(c.cancelledAt) : '' }}.</strong>
                  {{ c.cancelNote || 'This container will not ship.' }}
                </span>
              </p>
            }
          </section>

          <div class="cd-grid">
            <!-- 4. The journey. Beside the details on wide screens; straight after the summary on phones. -->
            <section class="cd-card cd-side" aria-labelledby="cd-journey">
              <h2 id="cd-journey"><ion-icon name="time-outline" aria-hidden="true" />Shipment Tracking</h2>
              <ol class="cd-timeline">
                @for (step of c.timeline; track step.key) {
                  <li [class]="'cd-step ' + step.state" [attr.aria-current]="step.state === 'current' ? 'step' : null">
                    <span class="cd-marker" aria-hidden="true"><ion-icon [name]="markerIcon(step)" /></span>
                    <div class="cd-step-body">
                      <div class="cd-step-top">
                        <strong>{{ step.label }}</strong>
                        @if (step.state === 'done') {
                          <span class="sr-only">{{ stateText(step) }}</span>
                        } @else {
                          <span class="cd-state">{{ stateText(step) }}</span>
                        }
                      </div>
                      @if (step.at) {
                        <span class="cd-step-meta"><ion-icon name="calendar-outline" aria-hidden="true" />{{ formatDateTime(step.at) }}</span>
                      } @else if (expected(step); as when) {
                        <span class="cd-step-meta"><ion-icon name="calendar-outline" aria-hidden="true" />Expected {{ when }}</span>
                      }
                      @if (step.location && step.state !== 'upcoming' && step.state !== 'skipped') {
                        <span class="cd-step-meta"><ion-icon name="location-outline" aria-hidden="true" />{{ step.location }}</span>
                      }
                      @if (step.note && (step.state === 'done' || step.state === 'current')) {
                        <p>{{ step.note }}</p>
                      }
                    </div>
                  </li>
                }
              </ol>
              <ul class="cd-legend" aria-label="Key">
                <li class="done"><span></span>Completed</li>
                <li class="current"><span></span>Current</li>
                <li class="upcoming"><span></span>Upcoming</li>
              </ul>
            </section>

            <div class="cd-main">
              @for (section of sections(); track section.id) {
                <section class="cd-card" [attr.aria-labelledby]="section.id">
                  <h2 [id]="section.id"><ion-icon [name]="section.icon" aria-hidden="true" />{{ section.title }}</h2>
                  <dl class="cd-facts">
                    @for (fact of section.facts; track fact.label) {
                      <div [class.wide]="fact.wide">
                        <dt>{{ fact.label }}</dt>
                        <dd [class.ct-number]="fact.mono && fact.value">
                          @switch (fact.kind) {
                            @case ('status') {
                              <span [class]="'ct-chip tone-' + tone()"><ion-icon [name]="stageIcon()" aria-hidden="true" />{{ c.stageLabel }}</span>
                              @if (c.delayed) {
                                <span class="ct-note tone-red">Delayed</span>
                              }
                            }
                            @case ('invoices') {
                              @for (invoice of c.invoices; track invoice.id) {
                                <a class="cd-link" [routerLink]="['/invoices', invoice.id]">{{ invoice.number }}</a>
                              } @empty {
                                <span class="muted">Not issued yet</span>
                              }
                            }
                            @case ('eta') {
                              @if (c.eta) {
                                <strong class="cd-eta" [class.late]="c.delayed">{{ formatDate(c.eta) }}</strong>
                                @if (etaNote(c); as note) {
                                  <span [class]="'ct-note tone-' + note.tone">{{ note.text }}</span>
                                }
                              } @else {
                                <span class="muted">To be confirmed</span>
                              }
                            }
                            @case ('products') {
                              @if (c.products.length) {
                                <ul class="cd-products">
                                  @for (item of c.products; track $index) {
                                    <li>
                                      <span>{{ item.name }}</span>
                                      <small>{{ packLine(item.qty, item.packSize) }}</small>
                                    </li>
                                  }
                                </ul>
                              } @else {
                                <span class="muted">Not recorded</span>
                              }
                            }
                            @case ('buyer') {
                              @if (c.buyerName) {
                                <span class="cd-two">{{ c.buyerName }}<small>{{ c.buyerContact }}</small></span>
                              } @else {
                                <span class="muted">Not recorded</span>
                              }
                            }
                            @case ('link') {
                              @if (fact.value) {
                                <a class="cd-link" [href]="fact.value" target="_blank" rel="noopener noreferrer">Open tracking link</a>
                              } @else {
                                <span class="muted">{{ fact.empty || 'Not available' }}</span>
                              }
                            }
                            @default {
                              @if (fact.value) {
                                {{ fact.value }}
                              } @else {
                                <span class="muted">{{ fact.empty || 'Not recorded' }}</span>
                              }
                            }
                          }
                        </dd>
                      </div>
                    }
                  </dl>
                  @if (section.id === 'cd-basic') {
                    <a class="cd-order" [routerLink]="['/orders', c.orderId]">
                      View order #{{ c.orderNumber }}<ion-icon name="chevron-forward-outline" aria-hidden="true" />
                    </a>
                  }
                </section>
              }
            </div>
          </div>

          <button type="button" class="cd-back" (click)="backToList()">
            <ion-icon name="arrow-back-outline" aria-hidden="true" />Back to containers
          </button>
        }
      </div>
    </ion-content>
  `
})
export class ContainerDetailPage {
  private api = inject(ApiService);
  private nav = inject(NavController);
  private id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));

  readonly crumbs: Crumb[] = [{ label: 'Dashboard', link: '/tabs/home' }, { label: 'Containers', link: '/containers' }, { label: 'Container Details' }];

  detail = signal<ContainerDetail | null>(null);
  error = signal('');
  missing = signal(false);

  formatDate = formatDate;
  formatDateTime = formatDateTime;
  etaNote = (c: ContainerDetail) => etaNote(c);
  number = (value: number | null | undefined) => (value ?? 0).toLocaleString('en-IN');
  packLine = packLine;

  tone = computed<ContainerTone>(() => CATEGORY_TONES[this.detail()?.category || 'in_transit']);
  stageIcon = computed(() => STAGE_ICONS[this.detail()?.stage || 'booked']);

  heroLine = computed(() => {
    const c = this.detail();
    if (!c) return '';
    return [c.containerType || c.containerSize, c.shippingLine, c.vessel && `${c.vessel}${c.voyageNumber ? ` · voyage ${c.voyageNumber}` : ''}`]
      .filter(Boolean)
      .join(' · ');
  });

  arrivalLine = computed(() => {
    const c = this.detail();
    if (!c) return '';
    if (c.arrivalDate) return `Arrived ${formatDate(c.arrivalDate)}`;
    if (c.category === 'cancelled') return 'Will not arrive';
    return c.eta ? `ETA ${formatDate(c.eta)}` : 'ETA to be confirmed';
  });

  /** How far along the route the ship is drawn: by time between departure and ETA while at sea. */
  progress = computed(() => {
    const c = this.detail();
    if (!c || c.category === 'cancelled') return 0;
    if (c.arrivalDate || ['arrived', 'customs', 'out_for_delivery', 'delivered'].includes(c.stage)) return 100;
    if (!c.departureDate) return c.stage === 'stuffed' ? 4 : 0;
    const start = parseApiDate(c.departureDate)?.getTime();
    const end = parseApiDate(c.eta)?.getTime();
    if (!start || !end || end <= start) return 50;
    const share = (Date.now() - start) / (end - start);
    return Math.round(8 + Math.min(1, Math.max(0, share)) * 82);
  });

  trackLabel = computed(() => {
    const c = this.detail();
    if (!c) return '';
    if (c.category === 'cancelled') return 'Cancelled before it sailed';
    const p = this.progress();
    return p >= 100 ? 'Reached the destination port' : p === 0 ? 'Not sailed yet' : `About ${p}% of the way to the destination port`;
  });

  /** The big figure in the summary: the ETA, or when it arrived, was delivered or cancelled. */
  headline = computed(() => {
    const c = this.detail()!;
    const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
    if (c.category === 'cancelled') {
      return { label: 'Cancelled', value: c.cancelledAt ? formatDate(c.cancelledAt) : '—', tone: 'red' as ContainerTone, note: null };
    }
    const timing = c.lateDays
      ? { text: `${days(c.lateDays)} after the ETA`, tone: 'amber' as ContainerTone }
      : { text: 'On time', tone: 'green' as ContainerTone };
    if (c.deliveryDate) return { label: 'Delivered', value: formatDate(c.deliveryDate), tone: 'green' as ContainerTone, note: c.arrivalDate ? timing : null };
    if (c.arrivalDate) return { label: 'Arrived at port', value: formatDate(c.arrivalDate), tone: 'blue' as ContainerTone, note: timing };
    return {
      label: 'Expected arrival (ETA)',
      value: c.eta ? formatDate(c.eta) : 'To be confirmed',
      tone: (c.delayed ? 'red' : 'teal') as ContainerTone,
      note: etaNote(c)
    };
  });

  sections = computed(() => {
    const c = this.detail();
    if (!c) return [];
    const cancelled = c.category === 'cancelled';
    const pending = cancelled ? 'Not reached' : 'Not yet';
    const date = (value: string | null) => (value ? formatDate(value) : null);
    const weight = c.weightKg != null ? `${this.number(c.weightKg)} kg gross` : null;
    const quantity = c.totalQuantity != null ? `${this.number(c.totalQuantity)} ${c.quantityUnit}` : null;
    return [
      {
        id: 'cd-basic',
        title: 'Basic Container Information',
        icon: 'information-circle-outline',
        facts: [
          { label: 'Container Number', value: c.containerNumber, mono: true },
          { label: 'Container Type', value: c.containerType || c.containerSize },
          { label: 'Container Status', kind: 'status' },
          { label: 'Booking Number', value: c.bookingNumber, mono: true },
          { label: 'Invoice Number', kind: 'invoices' },
          { label: 'Purchase Order Number', value: c.poNumber, mono: true }
        ] as Fact[]
      },
      {
        id: 'cd-dates',
        title: 'Important Dates',
        icon: 'calendar-outline',
        facts: [
          { label: 'Booking Date', value: date(c.bookingDate) },
          { label: 'Loading Date', value: date(c.loadingDate), empty: pending },
          { label: 'SOB (Departure Date)', value: date(c.departureDate), empty: pending },
          { label: 'Transshipment Loading Date', value: date(c.transshipmentLoadingDate ?? null), empty: 'N/A' },
          { label: 'Expected Arrival Date (ETA)', kind: 'eta' },
          { label: 'Actual Arrival Date', value: date(c.arrivalDate), empty: pending },
          { label: 'Delivery Date', value: date(c.deliveryDate), empty: pending }
        ] as Fact[]
      },
      {
        id: 'cd-shipment',
        title: 'Shipment Information',
        icon: 'boat-outline',
        facts: [
          { label: 'Shipping Line', value: c.shippingLine },
          { label: 'Vessel Name', value: c.vessel },
          { label: 'Voyage Number', value: c.voyageNumber, mono: true },
          { label: 'Bill of Lading', value: c.blNumber, mono: true, empty: cancelled ? 'Not issued' : 'Issued when it sails' },
          { label: 'Origin Port', value: c.originPort },
          { label: 'Transshipment Port', value: c.transshipmentPort ?? null, empty: 'Direct / None' },
          { label: 'Destination Port', value: c.destinationPort },
          { label: 'Document Courier', value: c.courier ?? null },
          { label: 'Courier Tracking #', value: c.trackingNumber ?? null, mono: true },
          { label: 'Live Tracking URL', value: c.trackingUrl ?? null, kind: 'link' },
          { label: 'Current Location', value: c.currentLocation },
          { label: 'Last Updated', value: c.lastUpdated ? formatDateTime(c.lastUpdated) : null }
        ] as Fact[]
      },
      {
        id: 'cd-export-docs',
        title: 'Export & BL Documents',
        icon: 'document-text-outline',
        facts: [
          { label: 'ISF Number / Filing Date', value: c.isfNumber ?? null, mono: true },
          { label: 'Documents Sent (Courier)', value: c.docsSentCourier ?? null },
          { label: 'Documents Sent (Email)', value: c.docsSentMail ?? null },
          { label: 'BL Surrender', value: c.blSurrender ?? null },
          { label: 'Seaway BL', value: c.seawayBl ?? null },
          { label: 'OBL', value: c.obl ?? null }
        ] as Fact[]
      },
      {
        id: 'cd-cargo',
        title: 'Additional Information',
        icon: 'cube-outline',
        facts: [
          { label: 'Supplier Name', value: c.supplierName },
          { label: 'Buyer Name', kind: 'buyer' },
          { label: 'Product Description', kind: 'products', wide: true },
          { label: 'Total Quantity', value: quantity },
          { label: 'Weight', value: weight },
          { label: 'Package Details', value: c.packages, wide: true }
        ] as Fact[]
      }
    ];
  });

  constructor() {
    addIcons({ arrowBackOutline, cloudOfflineOutline, informationCircleOutline, removeOutline });
    void this.load();
  }

  async load() {
    this.error.set('');
    this.missing.set(false);
    if (!Number.isInteger(this.id) || this.id <= 0) {
      this.missing.set(true);
      return;
    }
    try {
      this.detail.set(await firstValueFrom(this.api.container(this.id)));
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 404) this.missing.set(true);
      else this.error.set(apiErrorMessage(error, 'The container could not be loaded.'));
    }
  }

  async refresh(event: Event) {
    await this.load();
    await (event.target as HTMLIonRefresherElement | null)?.complete();
  }

  backToList() {
    void this.nav.navigateBack('/containers');
  }

  stateText(step: ContainerStage) {
    return STATE_TEXT[step.state];
  }

  markerIcon(step: ContainerStage) {
    if (step.state === 'done') return 'checkmark-outline';
    if (step.state === 'skipped') return 'remove-outline';
    return STAGE_ICONS[step.key];
  }

  /** For the arrival stage still to come: the ETA. */
  expected(step: ContainerStage) {
    const c = this.detail();
    if (!c || step.state !== 'upcoming' || step.key !== 'arrived' || !c.eta) return null;
    return formatDate(c.eta);
  }
}
