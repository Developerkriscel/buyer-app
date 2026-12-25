import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonIcon, IonSpinner } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  cloudUploadOutline,
  checkmarkCircleOutline,
  rocketOutline,
  shieldCheckmarkOutline,
  trashOutline,
  arrowUndoOutline,
  refreshOutline
} from 'ionicons/icons';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { apiErrorMessage } from '../../core/http-error';
import type { AppRelease, UpdateEventRow, UpdatePlatform } from '../../core/update.types';

/**
 * Admin Release Management console (/admin/releases).
 * Restricted to authorized release managers (super_admin and admin via "releases" permission).
 */
@Component({
  selector: 'app-releases-admin',
  standalone: true,
  imports: [FormsModule, IonIcon, IonSpinner],
  styles: [
    `
      :host {
        display: block;
        max-width: 1180px;
      }
      .ra-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 18px;
      }
      .ra-head h1 {
        margin: 0;
        font-size: var(--bc-fs-xl);
      }
      .ra-head p {
        margin: 4px 0 0;
        color: var(--bc-muted);
        font-size: var(--bc-fs-sm);
      }
      .ra-key-badge {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 8px 12px;
        border: 1px solid #bbf7d0;
        border-radius: 12px;
        background: #f0fdf4;
        color: #166534;
        font-size: 12px;
        font-weight: 600;
      }
      .ra-card {
        padding: 18px;
        border: 1px solid #e2e8f0;
        border-radius: 16px;
        background: #fff;
        margin-bottom: 18px;
      }
      .ra-card h2 {
        margin: 0 0 12px;
        font-size: var(--bc-fs-lg);
      }
      .ra-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
        gap: 12px;
      }
      .ra-field {
        display: grid;
        gap: 5px;
      }
      .ra-field.full {
        grid-column: 1 / -1;
      }
      .ra-field label {
        color: #334155;
        font-size: var(--bc-fs-xs);
        font-weight: 700;
      }
      .ra-field input,
      .ra-field select,
      .ra-field textarea {
        width: 100%;
        padding: 10px 12px;
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        background: #fff;
        color: #0f172a;
        font: inherit;
        font-size: var(--bc-fs-sm);
      }
      .ra-field textarea {
        min-height: 92px;
        resize: vertical;
      }
      .ra-toggles {
        display: flex;
        flex-wrap: wrap;
        gap: 18px;
        margin-top: 12px;
        font-size: var(--bc-fs-sm);
      }
      .ra-toggles label {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        cursor: pointer;
        font-weight: 600;
      }
      .ra-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 14px;
      }
      .ra-btn {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 10px 16px;
        border: 0;
        border-radius: 10px;
        cursor: pointer;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
      }
      .ra-btn.primary {
        background: #2563eb;
        color: #fff;
      }
      .ra-btn.success {
        background: #16a34a;
        color: #fff;
      }
      .ra-btn.warn {
        background: #fef3c7;
        color: #92400e;
      }
      .ra-btn.danger {
        background: #fee2e2;
        color: #991b1b;
      }
      .ra-btn.ghost {
        border: 1px solid #cbd5e1;
        background: #fff;
        color: #0f172a;
      }
      .ra-msg {
        margin: 12px 0 0;
        padding: 10px 12px;
        border-radius: 10px;
        font-size: var(--bc-fs-sm);
      }
      .ra-msg.ok {
        background: #f0fdf4;
        color: #166534;
        border: 1px solid #86efac;
      }
      .ra-msg.err {
        background: #fef2f2;
        color: #991b1b;
        border: 1px solid #fca5a5;
      }
      .ra-list {
        display: grid;
        gap: 10px;
      }
      .ra-rel {
        display: grid;
        gap: 8px;
        padding: 14px;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        background: #f8fafc;
      }
      .ra-rel-top {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .ra-rel-title {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .ra-badge {
        padding: 3px 9px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
      }
      .ra-badge.published {
        background: #dcfce7;
        color: #166534;
      }
      .ra-badge.draft {
        background: #dbeafe;
        color: #1e40af;
      }
      .ra-badge.archived {
        background: #e2e8f0;
        color: #475569;
      }
      .ra-badge.mandatory {
        background: #fee2e2;
        color: #991b1b;
      }
      .ra-rel pre {
        margin: 0;
        color: #334155;
        font-family: inherit;
        font-size: var(--bc-fs-sm);
        white-space: pre-wrap;
      }
      .ra-meta {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        color: #64748b;
        font-size: 12px;
      }
      .ra-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
      }
      .ra-table-wrap {
        overflow-x: auto;
      }
      table.ra-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }
      table.ra-table th,
      table.ra-table td {
        padding: 8px 10px;
        border-bottom: 1px solid #e2e8f0;
        text-align: left;
      }
      table.ra-table th {
        color: #64748b;
        font-weight: 700;
      }
    `
  ],
  template: `
    <div class="ra-head">
      <div>
        <h1>App Releases &amp; Updates</h1>
        <p>Publish signed releases for Web/PWA, Android APK, iOS App Store, and Desktop installations.</p>
      </div>
      @if (signingKeyId()) {
        <span class="ra-key-badge">
          <ion-icon name="shield-checkmark-outline" aria-hidden="true" />
          Signing Active · ECDSA P-256 · {{ signingKeyId() }}
        </span>
      }
    </div>

    @if (!canManage()) {
      <div class="ra-card">
        <p class="ra-msg err">Only authorized release managers (Admin or Super Admin) can publish or manage releases.</p>
      </div>
    } @else {
      <section class="ra-card">
        <h2>Publish New Release</h2>
        <form (ngSubmit)="createRelease()">
          <div class="ra-grid">
            <div class="ra-field">
              <label for="rel-platform">Platform</label>
              <select id="rel-platform" name="platform" [(ngModel)]="platform">
                <option value="web">Web / PWA</option>
                <option value="android">Android (APK)</option>
                <option value="ios">iOS (App Store URL)</option>
                <option value="desktop">Desktop</option>
              </select>
            </div>
            <div class="ra-field">
              <label for="rel-version">Version (SemVer)</label>
              <input id="rel-version" name="version" [(ngModel)]="version" placeholder="e.g. 0.2.2 or 1.0.1" required />
            </div>
            <div class="ra-field">
              <label for="rel-code">Build / Version Code</label>
              <input id="rel-code" name="versionCode" type="number" min="1" [(ngModel)]="versionCode" placeholder="Auto" />
            </div>
            <div class="ra-field">
              <label for="rel-min">Min Supported Version (optional)</label>
              <input id="rel-min" name="minSupportedVersion" [(ngModel)]="minSupportedVersion" placeholder="e.g. 0.2.0" />
            </div>
            <div class="ra-field full">
              <label for="rel-title">Release Title</label>
              <input id="rel-title" name="title" [(ngModel)]="title" placeholder="e.g. Krishna Konnect 1.0.5" />
            </div>
            <div class="ra-field full">
              <label for="rel-notes">What's New / Release Notes</label>
              <textarea
                id="rel-notes"
                name="releaseNotes"
                [(ngModel)]="releaseNotes"
                placeholder="• Improved order tracking&#10;• Bug fixes and faster startup"
              ></textarea>
            </div>
            <div class="ra-field">
              <label for="rel-url">
                {{ platform === 'ios' ? 'Apple App Store URL (HTTPS required)' : 'External Download / Store URL (optional)' }}
              </label>
              <input id="rel-url" name="externalUrl" [(ngModel)]="externalUrl" placeholder="https://..." />
            </div>
            <div class="ra-field">
              <label for="rel-file">Upload Package (.apk, .zip — optional for PWA)</label>
              <input id="rel-file" type="file" accept=".apk,.zip,.json,.exe,.dmg,.AppImage" (change)="onFilePicked($event)" />
            </div>
          </div>

          <div class="ra-toggles">
            <label><input type="checkbox" name="mandatory" [(ngModel)]="mandatory" /> Mandatory Update</label>
            <label><input type="checkbox" name="publishNow" [(ngModel)]="publishNow" /> Publish immediately to all users</label>
          </div>

          @if (message()) {
            <p class="ra-msg ok">{{ message() }}</p>
          }
          @if (error()) {
            <p class="ra-msg err">{{ error() }}</p>
          }

          <div class="ra-actions">
            <button type="submit" class="ra-btn primary" [disabled]="busy()">
              @if (busy()) {
                <ion-spinner name="crescent" style="width:16px;height:16px" /> Saving…
              } @else {
                <ion-icon name="rocket-outline" /> {{ publishNow ? 'Sign & Publish Release' : 'Save Draft Release' }}
              }
            </button>
            <button type="button" class="ra-btn ghost" (click)="refresh()">
              <ion-icon name="refresh-outline" /> Refresh
            </button>
          </div>
        </form>
      </section>

      <section class="ra-card">
        <h2>Release History ({{ releases().length }})</h2>
        @if (!releases().length) {
          <p class="muted">No releases created yet.</p>
        } @else {
          <div class="ra-list">
            @for (rel of releases(); track rel.id) {
              <article class="ra-rel">
                <div class="ra-rel-top">
                  <div class="ra-rel-title">
                    <strong>{{ rel.platform.toUpperCase() }} v{{ rel.version }}</strong>
                    <span class="ra-meta">Build #{{ rel.versionCode }}</span>
                    <span class="ra-badge" [class]="rel.status">{{ rel.status }}</span>
                    @if (rel.mandatory) {
                      <span class="ra-badge mandatory">Mandatory</span>
                    }
                  </div>
                  <div class="ra-actions" style="margin:0">
                    @if (rel.status !== 'published') {
                      <button type="button" class="ra-btn success" (click)="publish(rel)">
                        <ion-icon name="checkmark-circle-outline" /> Publish
                      </button>
                    } @else {
                      <button type="button" class="ra-btn warn" (click)="unpublish(rel)">
                        <ion-icon name="arrow-undo-outline" /> Unpublish
                      </button>
                    }
                    @if (rel.status !== 'published') {
                      <button type="button" class="ra-btn danger" (click)="remove(rel)">
                        <ion-icon name="trash-outline" /> Delete
                      </button>
                    }
                  </div>
                </div>
                <pre>{{ rel.releaseNotes || rel.title }}</pre>
                <div class="ra-meta">
                  <span>Type: {{ rel.packageType }}</span>
                  @if (rel.packageName) { <span>File: {{ rel.packageName }} ({{ formatSize(rel.packageSize) }})</span> }
                  <span>Downloads: {{ rel.downloads ?? 0 }}</span>
                  <span>Installs: {{ rel.installs ?? 0 }}</span>
                  <span>Failures: {{ rel.failures ?? 0 }}</span>
                  @if (rel.signingKeyId) { <span>Key: {{ rel.signingKeyId }}</span> }
                </div>
                @if (rel.sha256) {
                  <div class="ra-mono" style="color:#64748b">SHA-256: {{ rel.sha256 }}</div>
                }
              </article>
            }
          </div>
        }
      </section>

      <section class="ra-card">
        <h2>Recent Update Events</h2>
        @if (!events().length) {
          <p class="muted">No device update events recorded yet.</p>
        } @else {
          <div class="ra-table-wrap">
            <table class="ra-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Platform</th>
                  <th>Event</th>
                  <th>From → To</th>
                  <th>Error / Note</th>
                </tr>
              </thead>
              <tbody>
                @for (ev of events(); track ev.id) {
                  <tr>
                    <td>{{ ev.createdAt }}</td>
                    <td>{{ ev.platform }}</td>
                    <td>{{ ev.event }}</td>
                    <td>{{ ev.fromVersion || '—' }} → {{ ev.toVersion || '—' }}</td>
                    <td>{{ ev.errorMessage || '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    }
  `
})
export class ReleasesAdminPage {
  private http = inject(HttpClient);
  private auth = inject(AuthService);

  canManage = computed(() => {
    const perms = this.auth.user()?.permissions || [];
    return perms.includes('*') || perms.includes('releases');
  });

  releases = signal<AppRelease[]>([]);
  events = signal<UpdateEventRow[]>([]);
  signingKeyId = signal<string | null>(null);
  busy = signal(false);
  message = signal('');
  error = signal('');

  platform: UpdatePlatform = 'web';
  version = '';
  versionCode: number | null = null;
  minSupportedVersion = '';
  title = '';
  releaseNotes = '';
  externalUrl = '';
  mandatory = false;
  publishNow = true;
  selectedFile: File | null = null;

  constructor() {
    addIcons({
      cloudUploadOutline,
      checkmarkCircleOutline,
      rocketOutline,
      shieldCheckmarkOutline,
      trashOutline,
      arrowUndoOutline,
      refreshOutline
    });
    if (this.canManage()) void this.refresh();
  }

  onFilePicked(event: Event) {
    const input = event.target as HTMLInputElement;
    this.selectedFile = input.files?.[0] || null;
  }

  async refresh() {
    try {
      const [relRes, evRes] = await Promise.all([
        firstValueFrom(this.http.get<{ items: AppRelease[]; signing?: { keyId: string | null } }>('/api/admin/updates/releases')),
        firstValueFrom(this.http.get<{ items: UpdateEventRow[] }>('/api/admin/updates/events?limit=30'))
      ]);
      this.releases.set(relRes.items || []);
      this.signingKeyId.set(relRes.signing?.keyId || null);
      this.events.set(evRes.items || []);
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not load releases.'));
    }
  }

  async createRelease() {
    this.error.set('');
    this.message.set('');
    if (!this.version.trim()) {
      this.error.set('Enter a SemVer version such as 0.2.2 or 1.0.1.');
      return;
    }
    this.busy.set(true);
    try {
      let res: { release: AppRelease; warning?: string | null };
      if (this.selectedFile) {
        const form = new FormData();
        form.append('platform', this.platform);
        form.append('version', this.version.trim());
        if (this.versionCode) form.append('versionCode', String(this.versionCode));
        if (this.minSupportedVersion.trim()) form.append('minSupportedVersion', this.minSupportedVersion.trim());
        form.append('title', this.title.trim() || `Krishna Konnect ${this.version.trim()}`);
        form.append('releaseNotes', this.releaseNotes.trim());
        form.append('externalUrl', this.externalUrl.trim());
        form.append('mandatory', String(this.mandatory));
        form.append('publishNow', String(this.publishNow));
        form.append('package', this.selectedFile);
        res = await firstValueFrom(this.http.post<{ release: AppRelease; warning?: string | null }>('/api/admin/updates/releases', form));
      } else {
        res = await firstValueFrom(
          this.http.post<{ release: AppRelease; warning?: string | null }>('/api/admin/updates/releases', {
            platform: this.platform,
            version: this.version.trim(),
            versionCode: this.versionCode || undefined,
            minSupportedVersion: this.minSupportedVersion.trim() || undefined,
            title: this.title.trim() || `Krishna Konnect ${this.version.trim()}`,
            releaseNotes: this.releaseNotes.trim(),
            externalUrl: this.externalUrl.trim() || undefined,
            mandatory: this.mandatory,
            publishNow: this.publishNow
          })
        );
      }
      this.message.set(
        `Release ${res.release.platform} v${res.release.version} ${res.release.status === 'published' ? 'signed and published' : 'saved as draft'}.` +
          (res.warning ? ` Warning: ${res.warning}` : '')
      );
      this.version = '';
      this.versionCode = null;
      this.title = '';
      this.releaseNotes = '';
      this.externalUrl = '';
      this.selectedFile = null;
      await this.refresh();
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not create release.'));
    } finally {
      this.busy.set(false);
    }
  }

  async publish(rel: AppRelease) {
    this.error.set('');
    this.message.set('');
    try {
      await firstValueFrom(this.http.post(`/api/admin/updates/releases/${rel.id}/publish`, {}));
      this.message.set(`Published ${rel.platform} v${rel.version}.`);
      await this.refresh();
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not publish release.'));
    }
  }

  async unpublish(rel: AppRelease) {
    this.error.set('');
    this.message.set('');
    try {
      await firstValueFrom(this.http.post(`/api/admin/updates/releases/${rel.id}/unpublish`, {}));
      this.message.set(`Unpublished ${rel.platform} v${rel.version} (rolled back).`);
      await this.refresh();
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not unpublish release.'));
    }
  }

  async remove(rel: AppRelease) {
    if (!confirm(`Delete ${rel.platform} v${rel.version}?`)) return;
    this.error.set('');
    this.message.set('');
    try {
      await firstValueFrom(this.http.delete(`/api/admin/updates/releases/${rel.id}`));
      this.message.set(`Deleted ${rel.platform} v${rel.version}.`);
      await this.refresh();
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not delete release.'));
    }
  }

  formatSize(bytes: number): string {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
}
