import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButton,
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
import { addIcons } from 'ionicons';
import {
  alertCircleOutline,
  arrowDownOutline,
  arrowUpOutline,
  boatOutline,
  calendarOutline,
  cardOutline,
  cashOutline,
  checkmarkCircleOutline,
  chevronForwardOutline,
  cloudOfflineOutline,
  cubeOutline,
  documentTextOutline,
  hourglassOutline,
  layersOutline,
  listOutline,
  pieChartOutline,
  pricetagsOutline,
  receiptOutline,
  refreshOutline,
  removeOutline,
  returnDownBackOutline,
  statsChartOutline,
  timeOutline,
  trendingUpOutline,
  walletOutline
} from 'ionicons/icons';
import { firstValueFrom } from 'rxjs';
import { BarListComponent, type BarListRow } from '../../components/charts/bar-list.component';
import { ChartCardComponent } from '../../components/charts/chart-card.component';
import { DonutChartComponent, type DonutSlice } from '../../components/charts/donut-chart.component';
import { TimeChartComponent } from '../../components/charts/time-chart.component';
import {
  type ActivityRow,
  type AnalyticsData,
  type ContainerGroup,
  type ContainerRow,
  type CreditNoteRow,
  type OutstandingRow,
  computeAnalytics,
  customRange,
  customRangeError,
  type Granularity,
  type InvoiceState,
  type OrderGroup,
  type PeriodRange,
  PRESETS,
  type PresetKey,
  presetRange,
  rangeLabel,
  type SeriesPoint,
  startOfDay,
  toDayValue
} from '../../core/analytics';
import { ApiService } from '../../core/api.service';
import { displayPrefs, formatDate, formatDateAs, formatMoney } from '../../core/format';
import { apiErrorMessage } from '../../core/http-error';

/** Order groups take the categorical colours in a fixed order, so a group keeps its colour whatever the period. */
const ORDER_COLORS: Record<OrderGroup, string> = {
  completed: '#2563eb',
  processing: '#f47230',
  transit: '#00b894',
  pending: '#f2a600',
  cancelled: '#ee7fac'
};

/** Where a container is; each group keeps its colour whatever the period. */
const CONTAINER_COLORS: Record<ContainerGroup, string> = {
  origin: '#f2a600',
  sailing: '#2563eb',
  arrived: '#f47230',
  delivered: '#00b894'
};

/** Payment states use the status colours, always with an icon and a label. */
const STATE_STYLE: Record<InvoiceState, { color: string; icon: string }> = {
  paid: { color: '#0aac23', icon: 'checkmark-circle-outline' },
  unpaid: { color: '#fbb315', icon: 'time-outline' },
  overdue: { color: '#dc3c3d', icon: 'alert-circle-outline' }
};

const PERIOD_HEADING: Record<Granularity, string> = { hour: 'Hour', day: 'Day', week: 'Week', month: 'Month' };

const HISTORY_SHOWN = 5;
const DEFAULT_PRESET: Exclude<PresetKey, 'custom'> = 'last3Months';

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/**
 * Analytics: the buyer's purchases, orders, payments, invoices and products for a chosen period.
 * Every figure is worked out from the buyer's own records (see core/analytics.ts).
 */
@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonButton,
    IonTitle,
    IonContent,
    IonIcon,
    IonRefresher,
    IonRefresherContent,
    IonSpinner,
    ChartCardComponent,
    TimeChartComponent,
    DonutChartComponent,
    BarListComponent
  ],
  styleUrl: './analytics.page.scss',
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/tabs/profile" /></ion-buttons>
        <ion-title>Analytics</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="load()" [disabled]="busy()" aria-label="Refresh analytics">
            @if (busy() && !loading()) {
              <ion-spinner name="crescent" />
            } @else {
              <ion-icon slot="icon-only" name="refresh-outline" />
            }
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content class="bc-page">
      <ion-refresher slot="fixed" (ionRefresh)="pullRefresh($event)">
        <ion-refresher-content />
      </ion-refresher>

      <div class="an-wrap">
        <!-- One filter row; the period applies to every figure below. -->
        <section class="an-filters" aria-label="Period">
          <div class="an-chips" #chips role="group" aria-label="Choose a period">
            @for (preset of presets; track preset.key) {
              <button type="button" class="an-chip" [class.active]="period() === preset.key" [attr.aria-pressed]="period() === preset.key" (click)="choose(preset.key)">
                @if (preset.key === 'custom') {
                  <ion-icon name="calendar-outline" aria-hidden="true" />
                }
                {{ preset.label }}
              </button>
            }
          </div>
          <p class="an-range">
            <ion-icon name="calendar-outline" aria-hidden="true" />
            <span>{{ rangeText() }}</span>
            @if (summary(); as s) {
              @if (s.hasActivity) {
                <span class="an-dot" aria-hidden="true">·</span><span>Charts by {{ periodHeading(s.granularity).toLowerCase() }}</span>
              }
            }
          </p>
        </section>
        <!-- The custom dates sit below the sticky bar, so they scroll away and leave room on a phone. -->
        @if (period() === 'custom') {
          <div class="an-custom" role="group" aria-label="Custom date range">
            <label>
              <span>From</span>
              <input type="date" [value]="customFrom()" [max]="today()" (change)="setCustom('from', $event)" />
            </label>
            <label>
              <span>To</span>
              <input type="date" [value]="customTo()" [max]="today()" (change)="setCustom('to', $event)" />
            </label>
          </div>
          @if (customError()) {
            <p class="an-field-error" role="alert"><ion-icon name="alert-circle-outline" aria-hidden="true" />{{ customError() }}</p>
          }
        }

        @if (loading()) {
          <div class="an-skeleton" role="status" aria-label="Loading analytics">
            <div class="an-kpis">
              @for (i of [1, 2, 3, 4, 5, 6]; track i) {
                <div class="sk sk-kpi"></div>
              }
            </div>
            <div class="sk sk-chart"></div>
            <div class="an-grid">
              <div class="sk sk-chart"></div>
              <div class="sk sk-chart"></div>
            </div>
          </div>
        } @else if (!data()) {
          <section class="an-state" role="alert">
            <span class="an-state-icon"><ion-icon name="cloud-offline-outline" aria-hidden="true" /></span>
            <h2>Couldn't load analytics</h2>
            <p>{{ loadError() }}</p>
            <button type="button" class="an-button" (click)="load()"><ion-icon name="refresh-outline" aria-hidden="true" />Try again</button>
          </section>
        } @else if (summary(); as s) {
          @if (loadError()) {
            <p class="an-banner" role="alert">
              <ion-icon name="alert-circle-outline" aria-hidden="true" />Couldn't refresh: {{ loadError() }} Showing the figures loaded earlier.
            </p>
          }

          <div class="an-body" [class.refreshing]="busy()" [attr.aria-busy]="busy()">
            <!-- Overview -->
            <section class="an-kpis" aria-label="Overview">
              @for (kpi of kpis(); track kpi.key) {
                <article class="an-kpi">
                  <span class="an-kpi-icon"><ion-icon [name]="kpi.icon" aria-hidden="true" /></span>
                  <span class="an-kpi-label">{{ kpi.label }}</span>
                  <strong class="an-kpi-value">{{ kpi.value }}</strong>
                  <span class="an-kpi-sub" [class.alert]="kpi.alert">
                    @if (kpi.alert) {
                      <ion-icon name="alert-circle-outline" aria-hidden="true" />
                    }
                    {{ kpi.sub }}
                  </span>
                </article>
              }
            </section>

            @if (!s.hasActivity) {
              <section class="an-state">
                <span class="an-state-icon"><ion-icon name="stats-chart-outline" aria-hidden="true" /></span>
                <h2>No activity in this period</h2>
                <p>You have no orders, invoices or payments for {{ rangeText() }}. Try a longer period.</p>
                <div class="an-state-actions">
                  @if (period() !== 'last3Months') {
                    <button type="button" class="an-button" (click)="choose('last3Months')">Last 3 Months</button>
                  }
                  @if (period() !== 'year') {
                    <button type="button" class="an-button secondary" (click)="choose('year')">This Year</button>
                  }
                </div>
              </section>
            } @else {
              

              <!-- At a glance: every section's figures together at the top; the charts and lists follow below. -->
              <div class="an-glance">
                <section class="an-glance-group" aria-labelledby="an-glance-orders">
                  <h2 class="an-glance-title" id="an-glance-orders"><ion-icon name="cube-outline" aria-hidden="true" />Orders</h2>
                  <div class="an-counts six">
                    <article class="an-count">
                      <span class="an-count-label">Total orders</span>
                      <strong>{{ s.orders.total }}</strong>
                    </article>
                    @for (group of s.orders.groups; track group.key) {
                      <article class="an-count">
                        <span class="an-count-label"><i class="an-swatch" [style.background]="orderColor(group.key)"></i>{{ group.label }}</span>
                        <strong>{{ group.count }}</strong>
                      </article>
                    }
                  </div>
                </section>

                <section class="an-glance-group" aria-labelledby="an-glance-containers">
                  <h2 class="an-glance-title" id="an-glance-containers"><ion-icon name="boat-outline" aria-hidden="true" />Container shipments</h2>
                  <div class="an-counts five">
                    <article class="an-count">
                      <span class="an-count-label">Total containers</span>
                      <strong>{{ s.containers.total }}</strong>
                    </article>
                    @for (group of s.containers.groups; track group.key) {
                      <article class="an-count">
                        <span class="an-count-label"><i class="an-swatch" [style.background]="containerColor(group.key)"></i>{{ group.label }}</span>
                        <strong>{{ group.count }}</strong>
                      </article>
                    }
                  </div>
                </section>

                <section class="an-glance-group" aria-labelledby="an-glance-payments">
                  <h2 class="an-glance-title" id="an-glance-payments"><ion-icon name="card-outline" aria-hidden="true" />Payments</h2>
                  <div class="an-stats">
                    <article class="an-stat">
                      <span class="an-stat-label"><ion-icon class="tone-good" name="checkmark-circle-outline" aria-hidden="true" />Paid amount</span>
                      <strong>{{ money(s.payments.received) }}</strong>
                      <span class="an-stat-sub">{{ plural(s.overview.paymentCount, 'payment') }} received</span>
                    </article>
                    <article class="an-stat">
                      <span class="an-stat-label"><ion-icon class="tone-warning" name="time-outline" aria-hidden="true" />Pending amount</span>
                      <strong>{{ money(s.payments.pending) }}</strong>
                      <span class="an-stat-sub">Not yet due</span>
                    </article>
                    <article class="an-stat">
                      <span class="an-stat-label"><ion-icon class="tone-critical" name="alert-circle-outline" aria-hidden="true" />Overdue amount</span>
                      <strong>{{ money(s.payments.overdue) }}</strong>
                      <span class="an-stat-sub">Past the due date</span>
                    </article>
                  </div>
                </section>

                <section class="an-glance-group" aria-labelledby="an-glance-outstanding">
                  <h2 class="an-glance-title" id="an-glance-outstanding"><ion-icon name="hourglass-outline" aria-hidden="true" />Payment outstanding</h2>
                  <p class="an-glance-note">As of today, across all your invoices, whatever the period above.</p>
                  <div class="an-stats four">
                    <article class="an-stat">
                      <span class="an-stat-label"><ion-icon name="wallet-outline" aria-hidden="true" />Total outstanding</span>
                      <strong>{{ money(s.outstanding.total) }}</strong>
                      <span class="an-stat-sub">{{ s.outstanding.invoiceCount ? plural(s.outstanding.invoiceCount, 'invoice') : 'Nothing to pay' }}</span>
                    </article>
                    <article class="an-stat">
                      <span class="an-stat-label"><ion-icon class="tone-critical" name="alert-circle-outline" aria-hidden="true" />Overdue</span>
                      <strong>{{ money(s.outstanding.overdue) }}</strong>
                      <span class="an-stat-sub">{{ s.outstanding.overdueCount ? plural(s.outstanding.overdueCount, 'invoice') + ' past the due date' : 'Nothing overdue' }}</span>
                    </article>
                    <article class="an-stat">
                      <span class="an-stat-label"><ion-icon class="tone-warning" name="time-outline" aria-hidden="true" />Not yet due</span>
                      <strong>{{ money(s.outstanding.notDue) }}</strong>
                      <span class="an-stat-sub">{{ plural(s.outstanding.invoiceCount - s.outstanding.overdueCount, 'invoice') }}</span>
                    </article>
                    <article class="an-stat">
                      <span class="an-stat-label"><ion-icon class="tone-good" name="return-down-back-outline" aria-hidden="true" />Credit notes available</span>
                      <strong>{{ money(s.outstanding.creditAvailable) }}</strong>
                      <span class="an-stat-sub">Not yet set off against invoices</span>
                    </article>
                  </div>
                </section>

                <section class="an-glance-group" aria-labelledby="an-glance-invoices">
                  <h2 class="an-glance-title" id="an-glance-invoices"><ion-icon name="receipt-outline" aria-hidden="true" />Invoices</h2>
                  <div class="an-counts four">
                    <article class="an-count">
                      <span class="an-count-label"><ion-icon name="receipt-outline" aria-hidden="true" />Total invoices</span>
                      <strong>{{ s.invoices.total }}</strong>
                    </article>
                    <article class="an-count">
                      <span class="an-count-label"><ion-icon class="tone-good" name="checkmark-circle-outline" aria-hidden="true" />Paid</span>
                      <strong>{{ s.invoices.paid }}</strong>
                    </article>
                    <article class="an-count">
                      <span class="an-count-label"><ion-icon class="tone-warning" name="time-outline" aria-hidden="true" />Unpaid</span>
                      <strong>{{ s.invoices.unpaid }}</strong>
                    </article>
                    <article class="an-count">
                      <span class="an-count-label"><ion-icon class="tone-critical" name="alert-circle-outline" aria-hidden="true" />Overdue</span>
                      <strong>{{ s.invoices.overdue }}</strong>
                    </article>
                  </div>
                </section>

                <section class="an-glance-group" aria-labelledby="an-glance-credit-notes">
                  <h2 class="an-glance-title" id="an-glance-credit-notes"><ion-icon name="return-down-back-outline" aria-hidden="true" />Credit notes</h2>
                  <div class="an-stats">
                    <article class="an-stat">
                      <span class="an-stat-label"><ion-icon name="document-text-outline" aria-hidden="true" />Issued</span>
                      <strong>{{ money(s.creditNotes.total) }}</strong>
                      <span class="an-stat-sub">{{ plural(s.creditNotes.count, 'credit note') }}</span>
                    </article>
                    <article class="an-stat">
                      <span class="an-stat-label"><ion-icon class="tone-good" name="checkmark-circle-outline" aria-hidden="true" />Adjusted</span>
                      <strong>{{ money(s.creditNotes.adjusted) }}</strong>
                      <span class="an-stat-sub">Set off against invoices</span>
                    </article>
                    <article class="an-stat">
                      <span class="an-stat-label"><ion-icon class="tone-warning" name="time-outline" aria-hidden="true" />Available</span>
                      <strong>{{ money(s.creditNotes.available) }}</strong>
                      <span class="an-stat-sub">Still to set off</span>
                    </article>
                  </div>
                </section>
              </div>

              <!-- Orders -->
              <section class="an-section" aria-labelledby="an-orders">
                <h2 id="an-orders"><ion-icon name="cube-outline" aria-hidden="true" />Orders</h2>
                <div class="an-grid">
                <app-chart-card heading="Orders by status" [sub]="plural(s.orders.total, 'order') + ' in this period'" chartIcon="pie-chart-outline">
                  <div chart>
                    @if (s.orders.total) {
                      <app-donut-chart label="Orders by status" [slices]="orderSlices()" [centerValue]="s.orders.total" [centerLabel]="s.orders.total === 1 ? 'order' : 'orders'" />
                    } @else {
                      <p class="an-none"><ion-icon name="cube-outline" aria-hidden="true" />No orders in this period</p>
                    }
                  </div>
                  <div table>
                    <table class="an-table">
                      <thead>
                        <tr><th scope="col">Status</th><th scope="col" class="num">Orders</th><th scope="col" class="num">Share</th></tr>
                      </thead>
                      <tbody>
                        @for (group of s.orders.groups; track group.key) {
                          <tr>
                            <th scope="row">{{ group.label }}</th>
                            <td class="num">{{ group.count }}</td>
                            <td class="num">{{ share(group.count, s.orders.total) }}</td>
                          </tr>
                        }
                      </tbody>
                      <tfoot>
                        <tr><th scope="row">Total</th><td class="num">{{ s.orders.total }}</td><td class="num">{{ s.orders.total ? '100%' : '—' }}</td></tr>
                      </tfoot>
                    </table>
                  </div>
                </app-chart-card>
                </div>
              </section>

              <!-- Container shipments, and what is paid on each -->
              <section class="an-section" aria-labelledby="an-containers">
                <h2 id="an-containers"><ion-icon name="boat-outline" aria-hidden="true" />Container shipments</h2>
                <div class="an-grid">
                  <section class="an-card" aria-labelledby="an-container-list">
                    <header class="an-card-head">
                      <h3 id="an-container-list">Containers</h3>
                      <span>{{ plural(s.containers.total, 'container') }}</span>
                    </header>
                    @if (s.containers.rows.length) {
                      <ul class="an-list">
                        @for (c of shownContainers(); track c.id) {
                          <li>
                            <a class="an-item" [routerLink]="['/orders', c.orderId]">
                              <span class="an-item-icon"><ion-icon name="boat-outline" [style.color]="containerColor(c.group)" aria-hidden="true" /></span>
                              <span class="an-item-text">
                                <strong>{{ c.containerNumber }}{{ c.containerSize ? ' · ' + c.containerSize : '' }}</strong>
                                @if (containerRoute(c)) {
                                  <small>{{ containerRoute(c) }}</small>
                                }
                                <small>{{ containerLine(c) }}</small>
                              </span>
                              <span class="an-item-side">
                                <span class="an-pill"><i class="an-swatch" [style.background]="containerColor(c.group)"></i>{{ c.status || c.groupLabel }}</span>
                                <span class="an-item-date">{{ etaText(c) }}</span>
                              </span>
                            </a>
                          </li>
                        }
                      </ul>
                      @if (s.containers.rows.length > listShown) {
                        <button type="button" class="an-more" (click)="containersOpen.set(!containersOpen())" [attr.aria-expanded]="containersOpen()">
                          {{ containersOpen() ? 'Show fewer' : 'Show all ' + s.containers.rows.length + ' containers' }}
                        </button>
                      }
                    } @else {
                      <p class="an-none"><ion-icon name="boat-outline" aria-hidden="true" />No container shipments in this period</p>
                    }
                  </section>

                  <section class="an-card" aria-labelledby="an-shipment-payments">
                    <header class="an-card-head">
                      <h3 id="an-shipment-payments">Payments by shipment</h3>
                      <span>{{ money(shipmentsDue()) }} due</span>
                    </header>
                    @if (s.containers.rows.length) {
                      <ul class="an-list">
                        @for (c of shownContainers(); track c.id) {
                          <li>
                            <a class="an-item" [routerLink]="c.firstInvoiceId ? ['/invoices', c.firstInvoiceId] : ['/orders', c.orderId]">
                              <span class="an-item-icon" [class]="'an-item-icon ' + shipmentTone(c)"><ion-icon name="cash-outline" aria-hidden="true" /></span>
                              <span class="an-item-text">
                                <strong>{{ c.containerNumber }}</strong>
                                @if (c.invoiceCount) {
                                  <span class="an-progress" role="img" [attr.aria-label]="share(c.paid, c.invoiced) + ' paid'">
                                    <span [style.width.%]="c.invoiced ? (c.paid / c.invoiced) * 100 : 0"></span>
                                  </span>
                                  <small>Paid {{ money(c.paid) }} of {{ money(c.invoiced) }}</small>
                                } @else {
                                  <small>Not invoiced yet</small>
                                }
                              </span>
                              <span class="an-item-amount" [class]="'an-item-amount ' + shipmentTone(c)">{{ shipmentDueText(c) }}</span>
                            </a>
                          </li>
                        }
                      </ul>
                    } @else {
                      <p class="an-none"><ion-icon name="cash-outline" aria-hidden="true" />No container shipments in this period</p>
                    }
                  </section>
                </div>
              </section>

              <!-- Payments -->
              <section class="an-section" aria-labelledby="an-payments">
                <h2 id="an-payments"><ion-icon name="card-outline" aria-hidden="true" />Payments</h2>
                <div class="an-grid">
                  <app-chart-card heading="Paid vs unpaid" sub="Value of invoices issued in this period" chartIcon="pie-chart-outline">
                    <div chart>
                      @if (s.invoices.total) {
                        <app-donut-chart label="Paid vs unpaid" [inner]="0" [slices]="paymentSlices()" [format]="money" />
                      } @else {
                        <p class="an-none"><ion-icon name="receipt-outline" aria-hidden="true" />No invoices in this period</p>
                      }
                    </div>
                    <div table>
                      <table class="an-table">
                        <thead>
                          <tr><th scope="col">State</th><th scope="col" class="num">Amount</th><th scope="col" class="num">Share</th></tr>
                        </thead>
                        <tbody>
                          @for (part of s.payments.split; track part.key) {
                            <tr>
                              <th scope="row">{{ part.label }}</th>
                              <td class="num">{{ money(part.value) }}</td>
                              <td class="num">{{ share(part.value, splitTotal()) }}</td>
                            </tr>
                          }
                        </tbody>
                        <tfoot>
                          <tr><th scope="row">Invoiced</th><td class="num">{{ money(splitTotal()) }}</td><td class="num">{{ splitTotal() ? '100%' : '—' }}</td></tr>
                        </tfoot>
                      </table>
                    </div>
                  </app-chart-card>

                  <app-chart-card heading="Monthly payments" sub="Payments received per month">
                    <div chart>
                      @if (hasValues(s.payments.monthly)) {
                        <app-time-chart kind="column" label="Monthly payments" [points]="s.payments.monthly" [format]="money" [height]="190" />
                      } @else {
                        <p class="an-none"><ion-icon name="card-outline" aria-hidden="true" />No payments in this period</p>
                      }
                    </div>
                    <div table>
                      <ng-container *ngTemplateOutlet="seriesTable; context: { $implicit: s.payments.monthly, heading: 'Month', value: 'Payments', total: s.payments.received }" />
                    </div>
                  </app-chart-card>

                 
                </div>
              </section>

              <!-- Payment outstanding: as of today, over every invoice -->
              <section class="an-section" aria-labelledby="an-outstanding">
                <h2 id="an-outstanding"><ion-icon name="hourglass-outline" aria-hidden="true" />Payment outstanding</h2>
                <p class="an-section-note">As of today, across all your invoices, whatever the period above.</p>
                <div class="an-grid">
                 

                  <section class="an-card" aria-labelledby="an-outstanding-list">
                    <header class="an-card-head">
                      <h3 id="an-outstanding-list">Outstanding invoices</h3>
                      <a routerLink="/invoices">All invoices<ion-icon name="chevron-forward-outline" aria-hidden="true" /></a>
                    </header>
                    @if (s.outstanding.rows.length) {
                      <ul class="an-list">
                        @for (row of shownOutstanding(); track row.invoiceId) {
                          <li>
                            <a class="an-item" [routerLink]="['/invoices', row.invoiceId]">
                              <span class="an-item-icon" [class]="'an-item-icon ' + (row.daysOverdue ? 'tone-critical' : 'tone-warning')">
                                <ion-icon [name]="row.daysOverdue ? 'alert-circle-outline' : 'time-outline'" aria-hidden="true" />
                              </span>
                              <span class="an-item-text">
                                <strong>{{ row.invoiceNumber }}</strong>
                                <small>{{ outstandingLine(row) }}</small>
                              </span>
                              <span class="an-item-amount" [class.tone-critical]="row.daysOverdue > 0">{{ money(row.balance) }}</span>
                            </a>
                          </li>
                        }
                      </ul>
                      @if (s.outstanding.rows.length > listShown) {
                        <button type="button" class="an-more" (click)="outstandingOpen.set(!outstandingOpen())" [attr.aria-expanded]="outstandingOpen()">
                          {{ outstandingOpen() ? 'Show fewer' : 'Show all ' + s.outstanding.rows.length + ' invoices' }}
                        </button>
                      }
                    } @else {
                      <p class="an-none"><ion-icon name="checkmark-circle-outline" aria-hidden="true" />All your invoices are paid</p>
                    }
                  </section>
                </div>
              </section>

              <!-- Invoices -->
              <section class="an-section" aria-labelledby="an-invoices">
                <h2 id="an-invoices"><ion-icon name="receipt-outline" aria-hidden="true" />Invoices</h2>
                <section class="an-card" aria-labelledby="an-activity">
                  <header class="an-card-head">
                    <h3 id="an-activity">Recent invoice activity</h3>
                    <a routerLink="/invoices">All invoices<ion-icon name="chevron-forward-outline" aria-hidden="true" /></a>
                  </header>
                  @if (s.invoices.activity.length) {
                    <ul class="an-list">
                      @for (event of s.invoices.activity; track event.key) {
                        <li>
                          <a class="an-item" [routerLink]="event.invoiceId ? ['/invoices', event.invoiceId] : null" [class.static]="!event.invoiceId">
                            <span class="an-item-icon" [class]="'an-item-icon ' + activityStyle(event).tone"><ion-icon [name]="activityStyle(event).icon" aria-hidden="true" /></span>
                            <span class="an-item-text">
                              <strong>{{ activityTitle(event) }}</strong>
                              <small>{{ activityLine(event) }}</small>
                            </span>
                            <span class="an-item-date">{{ dayOf(event.at) }}</span>
                          </a>
                        </li>
                      }
                    </ul>
                  } @else {
                    <p class="an-none"><ion-icon name="receipt-outline" aria-hidden="true" />No invoice activity in this period</p>
                  }
                </section>
              </section>

              <!-- Credit notes -->
              <section class="an-section" aria-labelledby="an-credit-notes">
                <h2 id="an-credit-notes"><ion-icon name="return-down-back-outline" aria-hidden="true" />Credit notes</h2>
                <section class="an-card" aria-labelledby="an-credit-list">
                  <header class="an-card-head">
                    <h3 id="an-credit-list">Credit notes in this period</h3>
                    <span>{{ plural(s.creditNotes.count, 'credit note') }}</span>
                  </header>
                  @if (s.creditNotes.rows.length) {
                    <ul class="an-list">
                      @for (note of s.creditNotes.rows; track note.id) {
                        <li>
                          <a class="an-item" [routerLink]="note.invoiceId ? ['/invoices', note.invoiceId] : null" [class.static]="!note.invoiceId">
                            <span class="an-item-icon tone-brand"><ion-icon name="document-text-outline" aria-hidden="true" /></span>
                            <span class="an-item-text">
                              <strong>{{ note.number }} · {{ money(note.amount) }}</strong>
                              <small>{{ creditLine(note) }}</small>
                            </span>
                            <span class="an-item-side">
                              <span class="an-pill"><i class="an-swatch" [style.background]="note.available ? '#fbb315' : '#0aac23'"></i>{{ creditStatus(note) }}</span>
                              <span class="an-item-date">{{ formatDate(note.issuedAt) }}</span>
                            </span>
                          </a>
                        </li>
                      }
                    </ul>
                  } @else {
                    <p class="an-none"><ion-icon name="document-text-outline" aria-hidden="true" />No credit notes in this period</p>
                  }
                </section>
              </section>

              <!-- Products -->
              <section class="an-section" aria-labelledby="an-products">
                <h2 id="an-products"><ion-icon name="pricetags-outline" aria-hidden="true" />Products</h2>
                <div class="an-grid">
                  <app-chart-card heading="Most bought products" sub="Top 5 by quantity purchased">
                    <div chart>
                      @if (productRows().length) {
                        <app-bar-list label="Most bought products, by quantity purchased" [rows]="productRows()" />
                      } @else {
                        <p class="an-none"><ion-icon name="pricetags-outline" aria-hidden="true" />No products purchased in this period</p>
                      }
                    </div>
                    <div table>
                      <table class="an-table">
                        <caption>Quantity purchased by product</caption>
                        <thead>
                          <tr><th scope="col">Product</th><th scope="col" class="num">Qty</th><th scope="col" class="num">Value</th><th scope="col" class="num">Orders</th></tr>
                        </thead>
                        <tbody>
                          @for (product of s.products.rows; track product.key) {
                            <tr>
                              <th scope="row">{{ product.name }}@if (product.category) {<small>{{ product.category }}</small>}</th>
                              <td class="num">{{ product.qty }}</td>
                              <td class="num">{{ money(product.amount) }}</td>
                              <td class="num">{{ product.orders }}</td>
                            </tr>
                          } @empty {
                            <tr><td colspan="4" class="an-table-empty">No products purchased in this period</td></tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  </app-chart-card>

                  <app-chart-card heading="Most purchased categories" sub="By number of orders">
                    <div chart>
                      @if (categoryRows().length) {
                        <app-bar-list label="Most purchased categories by number of orders" [rows]="categoryRows()" color="#2563eb" />
                      } @else {
                        <p class="an-none"><ion-icon name="layers-outline" aria-hidden="true" />No categories purchased in this period</p>
                      }
                    </div>
                    <div table>
                      <table class="an-table">
                        <thead>
                          <tr><th scope="col">Category</th><th scope="col" class="num">Orders</th><th scope="col" class="num">Qty</th><th scope="col" class="num">Value</th></tr>
                        </thead>
                        <tbody>
                          @for (category of s.products.categories; track category.name) {
                            <tr>
                              <th scope="row">{{ category.name }}</th>
                              <td class="num">{{ category.orders }}</td>
                              <td class="num">{{ category.qty }}</td>
                              <td class="num">{{ money(category.amount) }}</td>
                            </tr>
                          } @empty {
                            <tr><td colspan="4" class="an-table-empty">No categories purchased in this period</td></tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  </app-chart-card>
                </div>
              </section>
            }

            <p class="an-footnote">
              Worked out from your orders, invoices, payments, credit notes and container shipments. Purchase values leave out cancelled
              orders; invoices count as overdue once their due date has passed with an amount still to pay. Payment outstanding is as of
              today, across all your invoices.
            </p>
          </div>
        }
      </div>

      <ng-template #seriesTable let-points let-heading="heading" let-value="value" let-total="total">
        <table class="an-table">
          <thead>
            <tr><th scope="col">{{ heading }}</th><th scope="col" class="num">{{ value }}</th></tr>
          </thead>
          <tbody>
            @for (point of asPoints(points); track point.label) {
              <tr><th scope="row">{{ point.label }}</th><td class="num">{{ money(point.value) }}</td></tr>
            }
          </tbody>
          <tfoot>
            <tr><th scope="row">Total</th><td class="num">{{ money(total) }}</td></tr>
          </tfoot>
        </table>
      </ng-template>
    </ion-content>
  `
})
export class AnalyticsPage {
  private api = inject(ApiService);
  private chips = viewChild<ElementRef<HTMLElement>>('chips');

  readonly presets = PRESETS;
  readonly historyShown = HISTORY_SHOWN;
  readonly listShown = HISTORY_SHOWN;
  readonly formatDate = formatDate;
  readonly plural = plural;

  data = signal<AnalyticsData | null>(null);
  /** The first load, before there is anything to show. */
  loading = signal(true);
  /** Any load, including a refresh; the figures already shown stay, faded. */
  busy = signal(false);
  loadError = signal('');
  /** When the figures were loaded; "today" and "this month" are worked out from it. */
  now = signal(new Date());

  period = signal<PresetKey>(DEFAULT_PRESET);
  range = signal<PeriodRange>(presetRange(DEFAULT_PRESET, new Date()));
  customFrom = signal('');
  customTo = signal('');
  customError = computed(() => (this.period() === 'custom' ? customRangeError(this.customFrom(), this.customTo()) : ''));
  historyOpen = signal(false);
  containersOpen = signal(false);
  outstandingOpen = signal(false);

  today = computed(() => toDayValue(this.now()));
  rangeText = computed(() => rangeLabel(this.range(), this.now()));

  summary = computed(() => {
    const data = this.data();
    return data ? computeAnalytics(data, this.range(), this.now(), displayPrefs().timeFormat) : null;
  });

  kpis = computed(() => {
    const s = this.summary();
    if (!s) return [];
    const o = s.overview;
    return [
      {
        key: 'purchase',
        label: 'Total Purchase Value',
        icon: 'wallet-outline',
        value: this.money(o.purchaseValue),
        sub: s.purchase.orderCount ? `Avg ${this.money(s.purchase.averageOrderValue)} per order` : 'No purchases',
        alert: false
      },
      { key: 'orders', label: 'Total Orders', icon: 'cube-outline', value: o.orderCount.toLocaleString('en-IN'), sub: `${o.completedCount} completed`, alert: false },
      { key: 'invoices', label: 'Total Invoices', icon: 'receipt-outline', value: o.invoiceCount.toLocaleString('en-IN'), sub: `${o.paidInvoiceCount} paid in full`, alert: false },
      {
        key: 'pending',
        label: 'Pending Payments',
        icon: 'time-outline',
        value: this.money(o.pendingAmount),
        sub: o.pendingCount ? `${plural(o.pendingCount, 'invoice')} not yet due` : 'Nothing pending',
        alert: false
      },
      { key: 'paid', label: 'Paid Amount', icon: 'checkmark-circle-outline', value: this.money(o.paidAmount), sub: `${plural(o.paymentCount, 'payment')} received`, alert: false },
      {
        key: 'outstanding',
        label: 'Outstanding Amount',
        icon: 'alert-circle-outline',
        value: this.money(o.outstandingAmount),
        sub: o.overdueAmount > 0 ? `${this.money(o.overdueAmount)} overdue` : 'Nothing overdue',
        alert: o.overdueAmount > 0
      }
    ];
  });

  comparison = computed(() => {
    const c = this.summary()?.purchase.comparison;
    if (!c) return { icon: 'remove-outline', text: '' };
    if (c.change === null) {
      return c.current.value > 0
        ? { icon: 'arrow-up-outline', text: `No purchases in ${c.previous.label}` }
        : { icon: 'remove-outline', text: `No purchases in ${c.previous.label} either` };
    }
    if (Math.abs(c.change) < 0.5) return { icon: 'remove-outline', text: `About the same as ${this.money(c.previous.value)}` };
    const pct = Math.abs(c.change) >= 100 ? Math.round(Math.abs(c.change)).toLocaleString('en-IN') : Math.abs(c.change).toFixed(1);
    return {
      icon: c.change > 0 ? 'arrow-up-outline' : 'arrow-down-outline',
      text: `${pct}% ${c.change > 0 ? 'more' : 'less'} than ${this.money(c.previous.value)}`
    };
  });

  orderSlices = computed<DonutSlice[]>(() =>
    (this.summary()?.orders.groups || []).map((g) => ({ key: g.key, label: g.label, value: g.count, color: ORDER_COLORS[g.key] }))
  );

  paymentSlices = computed<DonutSlice[]>(() =>
    (this.summary()?.payments.split || []).map((part) => ({ key: part.key, label: part.label, value: part.value, ...STATE_STYLE[part.key] }))
  );

  splitTotal = computed(() => (this.summary()?.payments.split || []).reduce((total, part) => total + part.value, 0));

  productRows = computed<BarListRow[]>(() =>
    (this.summary()?.products.rows || []).map((p) => ({
      key: p.key,
      label: p.name,
      note: p.category,
      value: p.qty,
      display: plural(p.qty, 'unit'),
      detail: `${this.money(p.amount)} · ${plural(p.orders, 'order')}`
    }))
  );

  categoryRows = computed<BarListRow[]>(() =>
    (this.summary()?.products.categories || []).map((c) => ({
      key: c.name,
      label: c.name,
      value: c.orders,
      display: plural(c.orders, 'order'),
      detail: `${plural(c.qty, 'unit')} · ${this.money(c.amount)}`
    }))
  );

  shownContainers = computed(() => {
    const rows = this.summary()?.containers.rows || [];
    return this.containersOpen() ? rows : rows.slice(0, HISTORY_SHOWN);
  });

  shipmentsDue = computed(() => (this.summary()?.containers.rows || []).reduce((total, c) => total + c.due, 0));

  shownOutstanding = computed(() => {
    const rows = this.summary()?.outstanding.rows || [];
    return this.outstandingOpen() ? rows : rows.slice(0, HISTORY_SHOWN);
  });

  ageingRows = computed<BarListRow[]>(() =>
    (this.summary()?.outstanding.ageing || []).map((band) => ({
      key: band.key,
      label: band.label,
      value: band.amount,
      display: this.money(band.amount),
      detail: plural(band.count, 'invoice'),
      // Not yet due in the pending colour; overdue bands in the overdue colour.
      color: band.key === 'notDue' ? STATE_STYLE.unpaid.color : STATE_STYLE.overdue.color
    }))
  );

  shownHistory = computed(() => {
    const history = this.summary()?.payments.history || [];
    return this.historyOpen() ? history : history.slice(0, HISTORY_SHOWN);
  });

  constructor() {
    addIcons({
      alertCircleOutline,
      arrowDownOutline,
      arrowUpOutline,
      boatOutline,
      calendarOutline,
      cardOutline,
      cashOutline,
      checkmarkCircleOutline,
      chevronForwardOutline,
      cloudOfflineOutline,
      cubeOutline,
      documentTextOutline,
      hourglassOutline,
      layersOutline,
      listOutline,
      pieChartOutline,
      pricetagsOutline,
      receiptOutline,
      refreshOutline,
      removeOutline,
      returnDownBackOutline,
      statsChartOutline,
      timeOutline,
      trendingUpOutline,
      walletOutline
    });
    this.load();
    // The default period's chip may start off-screen on a phone.
    afterNextRender(() => this.revealActiveChip());
  }

  /** A rupee amount, e.g. "₹5,697". An arrow function so charts can call it as their formatter. */
  money = (value: number) => `₹${formatMoney(Math.round((value || 0) * 100) / 100)}`;

  async load() {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const data = await firstValueFrom(this.api.analytics());
      this.now.set(new Date());
      this.data.set({
        orders: data?.orders || [],
        invoices: data?.invoices || [],
        payments: data?.payments || [],
        creditNotes: data?.creditNotes || [],
        shipments: data?.shipments || []
      });
      this.loadError.set('');
      // "Today", "this month" and the rest move with the clock.
      const period = this.period();
      if (period !== 'custom') this.range.set(presetRange(period, this.now()));
    } catch (error) {
      this.loadError.set(apiErrorMessage(error, 'Something went wrong. Please try again.'));
    } finally {
      this.busy.set(false);
      this.loading.set(false);
    }
  }

  async pullRefresh(event: Event) {
    await this.load();
    (event.target as HTMLIonRefresherElement | null)?.complete();
  }

  choose(key: PresetKey) {
    this.period.set(key);
    this.historyOpen.set(false);
    this.containersOpen.set(false);
    requestAnimationFrame(() => this.revealActiveChip());
    if (key !== 'custom') {
      this.range.set(presetRange(key, this.now()));
      return;
    }
    // Start the custom range from the period on show, so the dates are a sensible starting point.
    if (!this.customFrom() || !this.customTo()) {
      const range = this.range();
      const last = new Date(Math.min(range.end.getTime() - 1, this.now().getTime()));
      this.customFrom.set(toDayValue(range.start));
      this.customTo.set(toDayValue(startOfDay(last < range.start ? range.start : last)));
    }
    this.applyCustom();
  }

  setCustom(which: 'from' | 'to', event: Event) {
    const value = (event.target as HTMLInputElement).value;
    (which === 'from' ? this.customFrom : this.customTo).set(value);
    this.applyCustom();
  }

  /** Scrolls the chip row so the chosen period's chip is fully in view. */
  private revealActiveChip() {
    const row = this.chips()?.nativeElement;
    const chip = row?.querySelector<HTMLElement>('.an-chip.active');
    if (!row || !chip) return;
    const start = chip.offsetLeft - 16;
    const end = chip.offsetLeft + chip.offsetWidth + 16 - row.clientWidth;
    if (row.scrollLeft > start) row.scrollLeft = start;
    else if (row.scrollLeft < end) row.scrollLeft = end;
  }

  /** Shows the custom range once it is valid; until then the last valid period stays on show. */
  private applyCustom() {
    const range = customRange(this.customFrom(), this.customTo());
    if (range) this.range.set(range);
  }

  periodHeading(granularity: Granularity) {
    return PERIOD_HEADING[granularity];
  }

  hasValues(points: SeriesPoint[]) {
    return points.some((p) => p.value > 0);
  }

  /** Lets the shared table template read its context as series points. */
  asPoints(points: unknown) {
    return points as SeriesPoint[];
  }

  share(value: number, total: number) {
    if (!total) return '—';
    const pct = (value / total) * 100;
    return value > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`;
  }

  containerColor(key: ContainerGroup) {
    return CONTAINER_COLORS[key];
  }

  containerRoute(c: ContainerRow) {
    return c.portOfLoading && c.portOfDischarge ? `${c.portOfLoading} → ${c.portOfDischarge}` : c.portOfLoading || c.portOfDischarge || '';
  }

  containerLine(c: ContainerRow) {
    return [c.vessel, c.blNumber && `B/L ${c.blNumber}`, c.orderNumber].filter(Boolean).join(' · ');
  }

  etaText(c: ContainerRow) {
    if (c.group === 'delivered') return c.eta ? `Delivered · ETA was ${formatDate(c.eta)}` : 'Delivered';
    if (c.group === 'arrived') return c.eta ? `Arrived · ETA ${formatDate(c.eta)}` : 'Arrived';
    return c.eta ? `ETA ${formatDate(c.eta)}` : c.shippedAt ? `Sailed ${formatDate(c.shippedAt)}` : '';
  }

  shipmentTone(c: ContainerRow) {
    if (!c.invoiceCount) return '';
    if (c.overdue > 0) return 'tone-critical';
    return c.due > 0 ? 'tone-warning' : 'tone-good';
  }

  shipmentDueText(c: ContainerRow) {
    if (!c.invoiceCount) return '—';
    if (c.due <= 0) return 'Paid';
    return c.overdue > 0 ? `${this.money(c.due)} due · overdue` : `${this.money(c.due)} due`;
  }

  outstandingLine(row: OutstandingRow) {
    const due = `Due ${formatDate(row.dueDate)}`;
    return row.daysOverdue ? `${due} · ${plural(row.daysOverdue, 'day')} overdue` : `${due} · not yet due`;
  }

  creditLine(note: CreditNoteRow) {
    return [note.reason, note.invoiceNumber && `against ${note.invoiceNumber}`].filter(Boolean).join(' · ');
  }

  creditStatus(note: CreditNoteRow) {
    if (!note.available) return 'Adjusted';
    return note.adjustedAmount > 0 ? `${this.money(note.available)} left` : 'Available';
  }

  orderColor(key: OrderGroup) {
    return ORDER_COLORS[key];
  }

  paymentLine(payment: { receiptNumber: string | null; method: string | null; invoiceNumber: string | null }) {
    return [payment.receiptNumber, payment.method, payment.invoiceNumber && `for ${payment.invoiceNumber}`].filter(Boolean).join(' · ');
  }

  activityStyle(event: ActivityRow) {
    if (event.kind === 'payment') return { icon: 'cash-outline', tone: 'tone-good' };
    if (event.kind === 'overdue') return { icon: 'alert-circle-outline', tone: 'tone-critical' };
    return { icon: 'document-text-outline', tone: 'tone-brand' };
  }

  activityTitle(event: ActivityRow) {
    if (event.kind === 'payment') return `Payment of ${this.money(event.amount)} received`;
    if (event.kind === 'overdue') return `${event.invoiceNumber} is overdue`;
    return `${event.invoiceNumber} issued`;
  }

  activityLine(event: ActivityRow) {
    if (event.kind === 'payment') return [event.invoiceNumber && `For ${event.invoiceNumber}`, event.detail].filter(Boolean).join(' · ');
    if (event.kind === 'overdue') return `${this.money(event.amount)} unpaid · was due ${formatDate(event.detail)}`;
    return `${this.money(event.amount)} · due ${formatDate(event.detail)}`;
  }

  dayOf(date: Date) {
    return formatDateAs(date, displayPrefs().dateFormat);
  }
}
