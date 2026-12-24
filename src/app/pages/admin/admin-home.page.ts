import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, type ContentRunCounts, type ContentSummary } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { UpdateButtonComponent } from '../../components/update-button.component';
import { SECTIONS, type SectionDef } from './content-sections';

/** The Admin Panel's dashboard: buyers and orders, and an overview of each content section with a way in. */
@Component({
  selector: 'app-admin-home',
  standalone: true,
  imports: [RouterLink, IonIcon, UpdateButtonComponent],
  template: `
    <h1 class="ah-title">Dashboard</h1>
    <p class="muted ah-signed">Signed in as {{ auth.user()?.email }} ({{ auth.user()?.role }})</p>
    <div class="stat-grid">
      <div class="bc-card"><strong>{{ dash()?.stats?.totalBuyers ?? '—' }}</strong><div class="muted">Buyers</div></div>
      <div class="bc-card"><strong>{{ dash()?.stats?.totalOrders ?? '—' }}</strong><div class="muted">Orders</div></div>
    </div>
    <div style="margin-top:14px;display:grid;gap:10px">
      <app-update-button variant="card" />
      @if (canManageReleases()) {
        <a class="ah-card" routerLink="/admin/releases" style="grid-template-columns:44px minmax(0,1fr) auto;align-items:center">
          <span class="ah-icon" aria-hidden="true"><ion-icon name="cloud-download-outline" /></span>
          <span class="ah-copy">
            <strong>App Releases &amp; Updates</strong>
            <small>Publish signed releases, manage mandatory updates, and view rollout history</small>
          </span>
          <span class="ah-manage" style="grid-column:auto;margin:0">Manage <ion-icon name="chevron-forward-outline" aria-hidden="true" /></span>
        </a>
      }
    </div>
    @if (error()) {
      <p class="muted">{{ error() }}</p>
    }

    @if (cards().length) {
      <section class="ah-content" aria-labelledby="ah-content-title">
        <div class="ah-content-head">
          <h2 id="ah-content-title">App content</h2>
          <p class="muted">What buyers see on Home and in the catalog. Changes are published as soon as you save them.</p>
        </div>
        <ul class="ah-grid">
          @for (card of cards(); track card.section.key) {
            <li>
              <a class="ah-card" [routerLink]="'/admin/' + card.section.path">
                <span class="ah-icon" aria-hidden="true"><ion-icon [name]="card.section.icon" /></span>
                <span class="ah-copy">
                  <strong>{{ card.section.title }}</strong>
                  <span class="ah-count">{{ card.count }}</span>
                  <small>{{ card.section.where }}</small>
                </span>
                <span class="ah-manage">Manage <ion-icon name="chevron-forward-outline" aria-hidden="true" /></span>
              </a>
            </li>
          }
        </ul>
        @if (summaryError()) {
          <p class="muted">{{ summaryError() }}</p>
        }
      </section>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        max-width: 1180px;
      }

      .ah-title {
        margin: 0 0 4px;
        font-size: var(--bc-fs-xl);
      }

      .ah-signed {
        margin: 0 0 14px;
      }

      .ah-content {
        margin-top: 24px;
      }

      .ah-content-head h2 {
        margin: 0 0 2px;
        font-size: var(--bc-fs-lg);
      }

      .ah-content-head p {
        margin: 0 0 12px;
        font-size: var(--bc-fs-sm);
      }

      .ah-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
        gap: 12px;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .ah-card {
        display: grid;
        height: 100%;
        grid-template-columns: 44px minmax(0, 1fr);
        align-items: start;
        gap: 4px 12px;
        padding: 16px;
        border: 1px solid #e2e8f0;
        border-radius: var(--bc-radius);
        background: #fff;
        color: inherit;
        text-decoration: none;
        transition:
          border-color 0.15s,
          box-shadow 0.15s;
      }

      .ah-card:hover {
        border-color: #93c5fd;
        box-shadow: 0 6px 18px rgba(37, 99, 235, 0.1);
      }

      .ah-card:focus-visible {
        outline: 3px solid rgba(37, 99, 235, 0.45);
      }

      .ah-icon {
        display: grid;
        width: 44px;
        height: 44px;
        place-items: center;
        border-radius: 12px;
        background: #eff6ff;
        color: #2563eb;
        font-size: 22px;
      }

      .ah-copy {
        display: grid;
        gap: 2px;
      }

      .ah-copy strong {
        font-size: var(--bc-fs-md);
      }

      .ah-count {
        color: #1e293b;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
      }

      .ah-copy small {
        color: var(--bc-muted);
        font-size: var(--bc-fs-xs);
      }

      .ah-manage {
        display: inline-flex;
        grid-column: 2;
        align-items: center;
        gap: 2px;
        margin-top: 6px;
        color: #2563eb;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
      }
    `
  ]
})
export class AdminHomePage {
  private api = inject(ApiService);
  auth = inject(AuthService);
  dash = signal<any>(null);
  error = signal('');
  summary = signal<ContentSummary | null>(null);
  summaryError = signal('');

  /** A card for each content section this staff member may manage. */
  cards = computed(() => {
    const summary = this.summary();
    if (!summary) return [];
    return SECTIONS.filter((s) => summary.allowed[s.key]).map((section) => ({ section, count: this.countText(section, summary) }));
  });
  canManageReleases = computed(() => {
    const perms = this.auth.user()?.permissions || [];
    return perms.includes('*') || perms.includes('releases');
  });

  constructor() {
    void firstValueFrom(this.api.adminDashboard())
      .then((res) => this.dash.set(res))
      .catch(() => this.error.set('Admin API is not running.'));
    void firstValueFrom(this.api.adminContentSummary())
      .then((res) => this.summary.set(res))
      .catch(() => this.summaryError.set('The content overview could not be loaded.'));
  }

  private countText(section: SectionDef, s: ContentSummary) {
    const runs = (r: ContentRunCounts) =>
      r.total ? `${r.live} live · ${r.scheduled} scheduled · ${r.expired} expired · ${r.inactive} off` : 'None yet';
    switch (section.key) {
      case 'categories':
        return `${s.categories.active} of ${s.categories.total} shown`;
      case 'brands':
        return `${s.brands.active} of ${s.brands.total} shown`;
      case 'about':
        return `${s.about.active} of ${s.about.total} blocks shown`;
      case 'promotions':
        return runs(s.promotions);
      case 'featured':
        return `${s.featured.active} of ${s.featured.total} shown`;
      case 'offers':
        return runs(s.offers);
    }
  }
}
