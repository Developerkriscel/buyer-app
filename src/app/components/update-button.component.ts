import { Component, Input, inject } from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  arrowUpCircleOutline,
  checkmarkCircleOutline,
  cloudDownloadOutline,
  refreshOutline,
  warningOutline
} from 'ionicons/icons';
import { UpdateService } from '../core/update.service';

/**
 * Reusable "Update Application" button accessible WITHOUT authentication.
 *
 * Variants:
 * - "pill": compact button for Login, Welcome, Guest Login, and Admin bars.
 * - "card": full-width interactive row for Profile, Guest Profile, and Dashboards.
 * - "icon": subtle top-bar button with an update dot badge when a new version is available.
 */
@Component({
  selector: 'app-update-button',
  standalone: true,
  imports: [IonIcon, IonSpinner],
  styles: [
    `
      :host {
        display: block;
      }

      /* Pill variant (Login / Welcome / Guest Login / Admin) */
      .upd-pill {
        display: flex;
        width: 100%;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        border: 1px solid #cbd5e1;
        border-radius: 14px;
        background: #f8fafc;
        color: #0f172a;
        cursor: pointer;
        font: inherit;
        font-size: var(--bc-fs-sm);
        text-align: left;
        transition: border-color 0.15s, background 0.15s, box-shadow 0.15s;
      }
      .upd-pill:hover {
        border-color: #93c5fd;
        background: #eff6ff;
      }
      .upd-pill.has-update {
        border-color: #22c55e;
        background: #f0fdf4;
        box-shadow: 0 2px 10px rgba(34, 197, 94, 0.14);
      }
      .upd-pill.mandatory {
        border-color: #ef4444;
        background: #fef2f2;
      }
      .upd-pill-left {
        display: flex;
        min-width: 0;
        align-items: center;
        gap: 10px;
      }
      .upd-pill-icon {
        display: grid;
        flex: none;
        width: 34px;
        height: 34px;
        place-items: center;
        border-radius: 10px;
        background: #e2e8f0;
        color: #334155;
        font-size: 19px;
      }
      .upd-pill.has-update .upd-pill-icon {
        background: #dcfce7;
        color: #15803d;
      }
      .upd-pill.mandatory .upd-pill-icon {
        background: #fee2e2;
        color: #b91c1c;
      }
      .upd-copy {
        display: grid;
        min-width: 0;
        gap: 1px;
      }
      .upd-copy strong {
        color: #0f172a;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
      }
      .upd-copy small {
        overflow: hidden;
        color: #64748b;
        font-size: var(--bc-fs-xs);
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .upd-badge {
        flex: none;
        padding: 4px 9px;
        border-radius: 999px;
        background: #e2e8f0;
        color: #334155;
        font-size: 11px;
        font-weight: 700;
        white-space: nowrap;
      }
      .upd-badge.success {
        background: #16a34a;
        color: #fff;
      }
      .upd-badge.danger {
        background: #dc2626;
        color: #fff;
      }
      .upd-badge.ok {
        background: #dbeafe;
        color: #1d4ed8;
      }

      /* Card variant (Profile / Admin Dashboard / Guest Profile) */
      .upd-card {
        display: flex;
        width: 100%;
        align-items: center;
        gap: 12px;
        padding: 14px 16px;
        border: 1px solid #e2e8f0;
        border-radius: 16px;
        background: #fff;
        color: #0f172a;
        cursor: pointer;
        font: inherit;
        text-align: left;
        transition: border-color 0.15s, box-shadow 0.15s;
      }
      .upd-card:hover {
        border-color: #93c5fd;
        box-shadow: 0 4px 14px rgba(37, 99, 235, 0.08);
      }
      .upd-card.has-update {
        border-color: #86efac;
        background: linear-gradient(180deg, #ffffff 0%, #f0fdf4 100%);
      }
      .upd-card.mandatory {
        border-color: #fca5a5;
        background: linear-gradient(180deg, #ffffff 0%, #fef2f2 100%);
      }
      .upd-card .upd-copy {
        flex: 1;
      }
      .upd-card .upd-copy strong {
        font-size: var(--bc-fs-md);
      }
      .upd-card .upd-pill-icon {
        width: 40px;
        height: 40px;
        border-radius: 12px;
        background: #eff6ff;
        color: #2563eb;
        font-size: 22px;
      }

      /* Icon variant (Top bar) */
      .upd-icon-btn {
        position: relative;
        display: grid;
        width: 34px;
        height: 38px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 10px;
        background: transparent;
        color: #1e293b;
        cursor: pointer;
      }
      .upd-icon-btn.has-update {
        color: #15803d;
      }
      .upd-icon-btn.mandatory {
        color: #dc2626;
      }
      .upd-icon-btn ion-icon {
        font-size: 22px;
      }
      .upd-dot {
        position: absolute;
        top: 5px;
        right: 4px;
        width: 9px;
        height: 9px;
        border: 2px solid #eff6ff;
        border-radius: 50%;
        background: #16a34a;
      }
      .upd-dot.danger {
        background: #dc2626;
      }
    `
  ],
  template: `
    @if (!update.isIosNative()) {
    @if (variant === 'icon') {
      <button
        type="button"
        class="upd-icon-btn"
        [class.has-update]="update.hasUpdateBadge()"
        [class.mandatory]="update.forceUpdate()"
        [attr.aria-label]="update.hasUpdateBadge() ? 'Update available: v' + update.latestVersion() : 'Update Application, current v' + update.installedVersion()"
        title="Update Application"
        (click)="update.openModal()"
      >
        <ion-icon [name]="update.hasUpdateBadge() ? 'cloud-download-outline' : 'arrow-up-circle-outline'" aria-hidden="true" />
        @if (update.hasUpdateBadge()) {
          <span class="upd-dot" [class.danger]="update.forceUpdate()" aria-hidden="true"></span>
        }
      </button>
    } @else {
      <button
        type="button"
        [class]="variant === 'card' ? 'upd-card' : 'upd-pill'"
        [class.has-update]="update.hasUpdateBadge()"
        [class.mandatory]="update.forceUpdate()"
        (click)="update.openModal()"
      >
        <span class="upd-pill-left">
          <span class="upd-pill-icon" aria-hidden="true">
            @if (update.status() === 'checking') {
              <ion-spinner name="crescent" />
            } @else if (update.forceUpdate() && update.hasUpdateBadge()) {
              <ion-icon name="warning-outline" />
            } @else if (update.hasUpdateBadge()) {
              <ion-icon name="cloud-download-outline" />
            } @else if (update.status() === 'installed' || update.status() === 'up-to-date') {
              <ion-icon name="checkmark-circle-outline" />
            } @else {
              <ion-icon name="arrow-up-circle-outline" />
            }
          </span>
          <span class="upd-copy">
            <strong>Update Application</strong>
            <small>
              Current v{{ update.installedVersion() }}
              @if (update.latestVersion() && update.hasUpdateBadge()) {
                · Latest v{{ update.latestVersion() }}
              } @else if (update.status() === 'up-to-date') {
                · Up to date
              } @else if (update.status() === 'installed') {
                · Updated
              } @else {
                · Check for updates
              }
            </small>
          </span>
        </span>
        @if (update.forceUpdate() && update.hasUpdateBadge()) {
          <span class="upd-badge danger">Required</span>
        } @else if (update.hasUpdateBadge()) {
          <span class="upd-badge success">Update</span>
        } @else if (update.status() === 'up-to-date' || update.status() === 'installed') {
          <span class="upd-badge ok">Latest</span>
        } @else {
          <span class="upd-badge">Check</span>
        }
      </button>
    }
    }
  `
})
export class UpdateButtonComponent {
  @Input() variant: 'pill' | 'card' | 'icon' = 'pill';
  update = inject(UpdateService);

  constructor() {
    addIcons({ arrowUpCircleOutline, checkmarkCircleOutline, cloudDownloadOutline, refreshOutline, warningOutline });
  }
}
