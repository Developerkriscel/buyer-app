import { Component, inject, signal } from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  checkmarkCircle,
  checkmarkCircleOutline,
  closeOutline,
  cloudDownloadOutline,
  lockClosedOutline,
  openOutline,
  refreshOutline,
  shieldCheckmarkOutline,
  timeOutline,
  warningOutline
} from 'ionicons/icons';
import { UpdateService } from '../core/update.service';

/**
 * Global Update Progress Modal & Update Successful Toast.
 *
 * Mounted once in AppComponent so it is accessible from every screen (including
 * Login, Welcome, Guest, Buyer Dashboard, and Admin Panel) with or without auth.
 */
@Component({
  selector: 'app-update-modal',
  standalone: true,
  imports: [IonIcon, IonSpinner],
  styles: [
    `
      .um-toast {
        position: fixed;
        top: calc(var(--ion-safe-area-top, 0px) + 14px);
        left: 50%;
        z-index: 9999;
        display: flex;
        max-width: min(480px, calc(100vw - 24px));
        align-items: center;
        gap: 10px;
        padding: 12px 16px;
        border: 1px solid #86efac;
        border-radius: 14px;
        background: #f0fdf4;
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);
        color: #14532d;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        transform: translateX(-50%);
      }
      .um-toast ion-icon {
        flex: none;
        color: #16a34a;
        font-size: 22px;
      }
      .um-toast button {
        flex: none;
        border: 0;
        background: transparent;
        color: #166534;
        cursor: pointer;
        font-size: 18px;
      }

      .um-backdrop {
        position: fixed;
        inset: 0;
        z-index: 9990;
        display: grid;
        place-items: center;
        padding: 16px;
        background: rgba(15, 23, 42, 0.58);
        backdrop-filter: blur(4px);
      }

      .um-dialog {
        display: flex;
        width: min(520px, 100%);
        max-height: min(88vh, 760px);
        flex-direction: column;
        overflow: hidden;
        border-radius: 22px;
        background: #fff;
        box-shadow: 0 24px 64px rgba(15, 23, 42, 0.3);
        color: #0f172a;
      }

      .um-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        padding: 18px 20px 14px;
        border-bottom: 1px solid #e2e8f0;
        background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 60%, #2563eb 100%);
        color: #fff;
      }
      .um-head-copy h2 {
        margin: 0;
        font-size: var(--bc-fs-lg);
        font-weight: 700;
      }
      .um-head-copy p {
        margin: 3px 0 0;
        color: rgba(255, 255, 255, 0.84);
        font-size: var(--bc-fs-xs);
      }
      .um-close {
        display: grid;
        width: 34px;
        height: 34px;
        flex: none;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.16);
        color: #fff;
        cursor: pointer;
        font-size: 20px;
      }

      .um-tabs {
        display: flex;
        gap: 6px;
        padding: 10px 20px 0;
        border-bottom: 1px solid #e2e8f0;
        background: #f8fafc;
      }
      .um-tab {
        padding: 8px 12px 10px;
        border: 0;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: #64748b;
        cursor: pointer;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
      }
      .um-tab.active {
        border-bottom-color: #2563eb;
        color: #1d4ed8;
      }

      .um-body {
        display: grid;
        gap: 14px;
        overflow-y: auto;
        padding: 18px 20px;
      }

      .um-versions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }
      .um-vbox {
        padding: 12px 14px;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        background: #f8fafc;
      }
      .um-vbox.latest {
        border-color: #86efac;
        background: #f0fdf4;
      }
      .um-vbox.mandatory {
        border-color: #fca5a5;
        background: #fef2f2;
      }
      .um-vbox span {
        display: block;
        color: #64748b;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
      }
      .um-vbox strong {
        display: block;
        margin-top: 3px;
        color: #0f172a;
        font-size: var(--bc-fs-xl);
      }
      .um-vbox small {
        display: block;
        color: #64748b;
        font-size: 11px;
      }

      .um-badge-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .um-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 11px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 700;
      }
      .um-badge.success {
        background: #dcfce7;
        color: #166534;
      }
      .um-badge.danger {
        background: #fee2e2;
        color: #991b1b;
      }
      .um-badge.info {
        background: #dbeafe;
        color: #1e40af;
      }
      .um-badge.muted {
        background: #f1f5f9;
        color: #475569;
      }

      .um-notes {
        padding: 13px 14px;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        background: #fff;
      }
      .um-notes h3 {
        margin: 0 0 6px;
        color: #0f172a;
        font-size: var(--bc-fs-sm);
      }
      .um-notes pre {
        margin: 0;
        color: #334155;
        font-family: inherit;
        font-size: var(--bc-fs-sm);
        line-height: 1.5;
        white-space: pre-wrap;
      }

      .um-progress-box {
        display: grid;
        gap: 8px;
        padding: 14px;
        border: 1px solid #bfdbfe;
        border-radius: 14px;
        background: #eff6ff;
      }
      .um-progress-top {
        display: flex;
        justify-content: space-between;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        color: #1e3a8a;
      }
      .um-bar {
        height: 10px;
        overflow: hidden;
        border-radius: 999px;
        background: #dbeafe;
      }
      .um-bar > div {
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, #2563eb, #16a34a);
        transition: width 0.2s ease;
      }
      .um-steps {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 6px;
        font-size: 11px;
        text-align: center;
      }
      .um-step {
        padding: 5px 4px;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.7);
        color: #64748b;
        font-weight: 600;
      }
      .um-step.active {
        background: #2563eb;
        color: #fff;
      }
      .um-step.done {
        background: #dcfce7;
        color: #166534;
      }

      .um-security {
        display: grid;
        gap: 6px;
        padding: 12px 14px;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        background: #f8fafc;
        font-size: 12px;
        color: #334155;
      }
      .um-sec-row {
        display: flex;
        align-items: center;
        gap: 7px;
      }
      .um-sec-row ion-icon {
        flex: none;
        font-size: 16px;
        color: #16a34a;
      }
      .um-hash {
        overflow: hidden;
        color: #64748b;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .um-alert {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 12px 14px;
        border-radius: 12px;
        font-size: var(--bc-fs-sm);
        line-height: 1.4;
      }
      .um-alert.error {
        border: 1px solid #fca5a5;
        background: #fef2f2;
        color: #991b1b;
      }
      .um-alert.success {
        border: 1px solid #86efac;
        background: #f0fdf4;
        color: #166534;
      }
      .um-alert ion-icon {
        flex: none;
        margin-top: 2px;
        font-size: 18px;
      }

      .um-history {
        display: grid;
        gap: 10px;
      }
      .um-hitem {
        padding: 12px 14px;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        background: #fff;
      }
      .um-hitem-top {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      .um-hitem-top strong {
        font-size: var(--bc-fs-sm);
      }
      .um-hitem-top span {
        color: #64748b;
        font-size: 11px;
      }
      .um-hitem pre {
        margin: 6px 0 0;
        color: #475569;
        font-family: inherit;
        font-size: 12px;
        line-height: 1.45;
        white-space: pre-wrap;
      }

      .um-foot {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        padding: 14px 20px 18px;
        border-top: 1px solid #e2e8f0;
        background: #f8fafc;
      }
      .um-btn {
        display: inline-flex;
        flex: 1;
        min-height: 46px;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 0 18px;
        border: 0;
        border-radius: 12px;
        cursor: pointer;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
      }
      .um-btn:disabled {
        cursor: not-allowed;
        opacity: 0.65;
      }
      .um-btn.primary {
        background: #2563eb;
        color: #fff;
      }
      .um-btn.success {
        background: #16a34a;
        color: #fff;
      }
      .um-btn.secondary {
        flex: 0 0 auto;
        border: 1px solid #cbd5e1;
        background: #fff;
        color: #0f172a;
      }
    `
  ],
  template: `
    @if (!update.isIosNative()) {
    @if (update.successToast()) {
      <div class="um-toast" role="status" aria-live="polite">
        <ion-icon name="checkmark-circle" aria-hidden="true" />
        <span>{{ update.successToast() }}</span>
        <button type="button" aria-label="Dismiss notification" (click)="update.dismissSuccessToast()">
          <ion-icon name="close-outline" aria-hidden="true" />
        </button>
      </div>
    }

    @if (update.modalOpen()) {
      <div class="um-backdrop" role="dialog" aria-modal="true" aria-labelledby="um-title" (click)="onBackdrop($event)">
        <div class="um-dialog">
          <header class="um-head">
            <div class="um-head-copy">
              <h2 id="um-title">Application Update</h2>
              <p>{{ update.platformLabel() }} · Safe in-place update</p>
            </div>
            @if (!update.forceUpdate() || !update.updateAvailable() || update.status() === 'installed') {
              <button type="button" class="um-close" aria-label="Close update dialog" (click)="update.closeModal()">
                <ion-icon name="close-outline" aria-hidden="true" />
              </button>
            }
          </header>

          <div class="um-tabs" role="tablist">
            <button type="button" class="um-tab" [class.active]="tab() === 'update'" (click)="tab.set('update')">
              Update Status
            </button>
            <button type="button" class="um-tab" [class.active]="tab() === 'history'" (click)="openHistory()">
              Release History
            </button>
          </div>

          <div class="um-body">
            @if (tab() === 'update') {
              <div class="um-versions">
                <div class="um-vbox">
                  <span>Current Version</span>
                  <strong>v{{ update.installedVersion() }}</strong>
                  <small>Build #{{ update.installedVersionCode() }}</small>
                </div>
                <div
                  class="um-vbox"
                  [class.latest]="update.updateAvailable() && !update.forceUpdate()"
                  [class.mandatory]="update.updateAvailable() && update.forceUpdate()"
                >
                  <span>Latest Version</span>
                  <strong>v{{ update.latestVersion() || update.installedVersion() }}</strong>
                  <small>Build #{{ update.latestVersionCode() || update.installedVersionCode() }}</small>
                </div>
              </div>

              <div class="um-badge-row">
                @if (update.forceUpdate() && update.updateAvailable()) {
                  <span class="um-badge danger"><ion-icon name="warning-outline" />Mandatory Update Required</span>
                } @else if (update.updateAvailable()) {
                  <span class="um-badge success"><ion-icon name="cloud-download-outline" />New Update Available</span>
                } @else if (update.status() === 'installed') {
                  <span class="um-badge success"><ion-icon name="checkmark-circle" />Update Successful</span>
                } @else if (update.status() === 'checking') {
                  <span class="um-badge info"><ion-spinner name="crescent" style="width:14px;height:14px" />Checking…</span>
                } @else if (update.status() === 'failed') {
                  <span class="um-badge danger"><ion-icon name="warning-outline" />Check / Update Failed</span>
                } @else {
                  <span class="um-badge info"><ion-icon name="checkmark-circle-outline" />Up to Date</span>
                }

                @if (update.latestRelease()?.packageSize) {
                  <span class="um-badge muted">{{ formatSize(update.latestRelease()!.packageSize) }}</span>
                }
              </div>

              @if (update.status() === 'installed') {
                <div class="um-alert success" role="status">
                  <ion-icon name="checkmark-circle" aria-hidden="true" />
                  <span>{{ update.statusMessage() }} Your account, session, and data were preserved.</span>
                </div>
              }

              @if (update.status() === 'failed' && update.errorMessage()) {
                <div class="um-alert error" role="alert">
                  <ion-icon name="warning-outline" aria-hidden="true" />
                  <span>{{ update.errorMessage() }}</span>
                </div>
              }

              @if (update.isBusy() || update.status() === 'ready-to-install' || update.status() === 'needs-permission') {
                <div class="um-progress-box">
                  <div class="um-progress-top">
                    <span>{{ update.statusMessage() }}</span>
                    <span>{{ update.downloadPercent() }}%</span>
                  </div>
                  <div class="um-bar" role="progressbar" [attr.aria-valuenow]="update.downloadPercent()" aria-valuemin="0" aria-valuemax="100">
                    <div [style.width.%]="update.downloadPercent()"></div>
                  </div>
                  @if (update.totalBytes() > 0) {
                    <small style="color:#334155">
                      {{ formatSize(update.downloadedBytes()) }} of {{ formatSize(update.totalBytes()) }}
                    </small>
                  }
                  <div class="um-steps">
                    <div class="um-step" [class.active]="update.installStage() === 'download'" [class.done]="stageDone('download')">Download</div>
                    <div class="um-step" [class.active]="update.installStage() === 'verify'" [class.done]="stageDone('verify')">Verify</div>
                    <div class="um-step" [class.active]="update.installStage() === 'install'" [class.done]="stageDone('install')">Install</div>
                    <div class="um-step" [class.active]="update.installStage() === 'restart'" [class.done]="stageDone('restart')">Restart</div>
                  </div>
                </div>
              }

              @if (update.latestRelease(); as rel) {
                <div class="um-notes">
                  <h3>What's New in v{{ rel.version }}</h3>
                  <pre>{{ rel.releaseNotes || 'Bug fixes and performance improvements.' }}</pre>
                </div>

                <div class="um-security">
                  <div class="um-sec-row">
                    <ion-icon name="shield-checkmark-outline" aria-hidden="true" />
                    <span>
                      @if (rel.signature) {
                        Digitally signed (ECDSA P-256 · key {{ rel.signingKeyId }})
                      } @else {
                        Integrity protected via SHA-256
                      }
                    </span>
                  </div>
                  <div class="um-sec-row">
                    <ion-icon name="lock-closed-outline" aria-hidden="true" />
                    <span>Preserves your account, login session, settings &amp; saved data</span>
                  </div>
                  @if (rel.sha256) {
                    <div class="um-hash" [title]="rel.sha256">SHA-256: {{ rel.sha256 }}</div>
                  }
                </div>
              }
            } @else {
              <div class="um-history">
                @if (update.historyLoading()) {
                  <p style="text-align:center;color:#64748b"><ion-spinner name="crescent" /> Loading history…</p>
                } @else if (!update.history().length) {
                  <p style="text-align:center;color:#64748b">No published releases yet.</p>
                } @else {
                  @for (item of update.history(); track item.id) {
                    <div class="um-hitem">
                      <div class="um-hitem-top">
                        <strong>v{{ item.version }} <span style="font-weight:500">(Build #{{ item.versionCode }})</span></strong>
                        <span>
                          @if (item.mandatory) { Mandatory · }
                          {{ formatDate(item.publishedAt || item.createdAt) }}
                        </span>
                      </div>
                      <pre>{{ item.releaseNotes || item.title }}</pre>
                    </div>
                  }
                }
              </div>
            }
          </div>

          <footer class="um-foot">
            @if (update.status() === 'needs-permission') {
              <button type="button" class="um-btn success" (click)="update.launchAndroidInstaller()">
                <ion-icon name="cloud-download-outline" />Install Now
              </button>
            } @else if (update.updateAvailable() && update.status() !== 'installed') {
              <button type="button" class="um-btn success" [disabled]="update.isBusy()" (click)="update.startUpdate()">
                @if (update.isBusy()) {
                  <ion-spinner name="crescent" style="width:18px;height:18px" /> Updating…
                } @else if (update.platform() === 'ios') {
                  <ion-icon name="open-outline" /> Open App Store
                } @else if (update.status() === 'failed') {
                  <ion-icon name="refresh-outline" /> Retry Update
                } @else {
                  <ion-icon name="cloud-download-outline" /> Update Now
                }
              </button>
            } @else {
              <button type="button" class="um-btn primary" [disabled]="update.isBusy()" (click)="update.checkForUpdates({ silent: false })">
                @if (update.status() === 'checking') {
                  <ion-spinner name="crescent" style="width:18px;height:18px" /> Checking…
                } @else {
                  <ion-icon name="refresh-outline" /> Check for Updates
                }
              </button>
            }
            @if (!update.forceUpdate() || !update.updateAvailable() || update.status() === 'installed') {
              <button type="button" class="um-btn secondary" (click)="update.closeModal()">Close</button>
            }
          </footer>
        </div>
      </div>
    }
    }
  `
})
export class UpdateModalComponent {
  update = inject(UpdateService);
  tab = signal<'update' | 'history'>('update');

  constructor() {
    addIcons({
      checkmarkCircle,
      checkmarkCircleOutline,
      closeOutline,
      cloudDownloadOutline,
      lockClosedOutline,
      openOutline,
      refreshOutline,
      shieldCheckmarkOutline,
      timeOutline,
      warningOutline
    });
  }

  openHistory() {
    this.tab.set('history');
    void this.update.loadHistory();
  }

  onBackdrop(event: MouseEvent) {
    if (event.target === event.currentTarget) this.update.closeModal();
  }

  stageDone(stage: 'download' | 'verify' | 'install' | 'restart'): boolean {
    const order = ['idle', 'download', 'verify', 'install', 'restart', 'done'];
    return order.indexOf(this.update.installStage()) > order.indexOf(stage);
  }

  formatSize(bytes: number): string {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  formatDate(value: string): string {
    try {
      return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return value;
    }
  }
}
