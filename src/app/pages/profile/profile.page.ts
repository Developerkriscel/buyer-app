import { Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ActionSheetController, IonContent, IonIcon, IonSpinner, ToastController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { camera, cameraOutline, imagesOutline, trashOutline } from 'ionicons/icons';
import { firstValueFrom } from 'rxjs';
import { PoweredByComponent } from '../../components/powered-by.component';
import { UpdateButtonComponent } from '../../components/update-button.component';
import { ApiService } from '../../core/api.service';
import { APP_VERSION } from '../../core/app-info';
import { AuthService } from '../../core/auth.service';
import { FingerprintService } from '../../core/fingerprint.service';
import { formatDate, formatDateTime } from '../../core/format';
import { apiErrorMessage } from '../../core/http-error';
import { mediaUrl } from '../../core/media-url';
import { squarePhoto } from '../../core/shrink-photo';

const ROLE_LABELS: Record<string, string> = {
  buyer: 'Buyer',
  super_admin: 'Super admin',
  admin: 'Admin',
  accounts: 'Accounts',
  sales: 'Sales',
  support: 'Support'
};

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [RouterLink, IonContent, IonIcon, IonSpinner, PoweredByComponent, UpdateButtonComponent],
  styleUrls: ['./profile-shared.scss'],
  styles: `
    .profile-top {
      position: relative;
      padding: 14px 16px 22px;
      overflow: hidden;
      background:
        url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='360' height='300' viewBox='0 0 360 300' fill='none' stroke='%232563eb' stroke-opacity='.10'%3E%3Cpath d='M-20 40c60-30 110 30 170 0s110-40 230 10'/%3E%3Cpath d='M-20 80c60-30 110 30 170 0s110-40 230 10'/%3E%3Cpath d='M-20 120c60-30 110 30 170 0s110-40 230 10'/%3E%3Cpath d='M-20 160c60-30 110 30 170 0s110-40 230 10'/%3E%3Cpath d='M-20 200c60-30 110 30 170 0s110-40 230 10'/%3E%3Cpath d='M-20 240c60-30 110 30 170 0s110-40 230 10'/%3E%3Cpath d='M-20 280c60-30 110 30 170 0s110-40 230 10'/%3E%3C/svg%3E")
          center / cover no-repeat,
        linear-gradient(180deg, #dbeafe 0%, #e8f0fe 60%, #f1f5f9 100%);
    }

    .top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .top-bar h1 {
      margin: 0;
      color: var(--bc-ink);
      font-size: var(--bc-fs-lg);
    }

    .help-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 14px;
      border-radius: 999px;
      background: #fff;
      color: var(--bc-ink);
      font-size: var(--bc-fs-sm);
      font-weight: 600;
      text-decoration: none;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
    }

    .help-pill ion-icon {
      font-size: 18px;
    }

    .identity {
      margin-top: 14px;
      text-align: center;
    }

    .avatar {
      display: inline-grid;
      place-items: center;
      width: 84px;
      height: 84px;
      border: 4px solid rgba(255, 255, 255, 0.9);
      border-radius: 50%;
      background: linear-gradient(135deg, #1e3a8a, #2563eb);
      color: #fff;
      font-size: var(--bc-fs-xl);
      font-weight: 700;
      letter-spacing: 0.02em;
      box-shadow: 0 8px 20px rgba(37, 99, 235, 0.25);
    }

    /* The avatar is a button: tap it to add, change or remove the profile photo. */
    button.avatar {
      position: relative;
      padding: 0;
      font-family: inherit;
      cursor: pointer;
    }

    button.avatar:disabled {
      cursor: progress;
    }

    button.avatar:focus-visible {
      outline: 3px solid var(--bc-primary);
      outline-offset: 3px;
    }

    .avatar img {
      display: block;
      width: 100%;
      height: 100%;
      border-radius: 50%;
      object-fit: cover;
      background: #fff;
    }

    .avatar-busy {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: rgba(15, 23, 42, 0.45);
    }

    .avatar-busy ion-spinner {
      width: 26px;
      height: 26px;
      color: #fff;
    }

    .avatar-edit {
      position: absolute;
      right: -6px;
      bottom: -4px;
      display: grid;
      place-items: center;
      width: 30px;
      height: 30px;
      border: 2px solid #fff;
      border-radius: 50%;
      background: #fff;
      color: var(--bc-primary);
      font-size: 16px;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.18);
    }

    .identity h2 {
      margin: 12px 0 0;
      color: var(--bc-ink);
      font-size: var(--bc-fs-xl);
    }

    .identity p {
      margin: 2px 0 0;
      color: var(--bc-muted);
      font-size: var(--bc-fs-sm);
    }

    .identity-chips {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      margin-top: 12px;
    }

    .identity-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 12px;
      border: 0;
      border-radius: 999px;
      background: #fff;
      color: var(--bc-ink);
      font-size: var(--bc-fs-sm);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
      cursor: pointer;
    }

    .identity-chip ion-icon {
      color: var(--bc-primary);
      font-size: 16px;
    }

    .identity-chip.role {
      background: var(--bc-primary);
      color: #fff;
      cursor: default;
    }

    .identity-chip.active {
      background: #d1fae5;
      color: #047857;
      cursor: default;
    }

    .identity-chip.active::before {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #059669;
      content: '';
    }

    .details {
      margin: 0 0 4px 36px;
      padding: 0 0 8px;
    }

    .details div {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding: 9px 0;
      border-top: 1px dashed #e2e8f0;
    }

    .details dt {
      color: var(--bc-muted);
      font-size: var(--bc-fs-sm);
    }

    .details dd {
      margin: 0;
      color: var(--bc-ink);
      font-size: var(--bc-fs-sm);
      font-weight: 500;
      text-align: right;
      overflow-wrap: anywhere;
    }

    .chip-head {
      border-bottom: 0;
    }

    .chip-links {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: -4px 0 0 36px;
      padding-bottom: 14px;
      border-bottom: 1px solid #eef2f7;
    }

    .chip-link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 10px 8px 12px;
      border: 1px solid #e2e8f0;
      border-radius: 999px;
      color: var(--bc-ink);
      font-size: var(--bc-fs-sm);
      font-weight: 600;
      text-decoration: none;
    }

    .chip-link ion-icon {
      font-size: 16px;
    }

    .chip-link ion-icon:first-child {
      color: var(--bc-primary);
    }

    .chip-link ion-icon:last-child {
      color: #64748b;
    }

    .sub-links {
      margin: -6px 0 0 36px;
    }

    .sub-links .pf-row {
      min-height: 44px;
      padding: 8px 0;
    }

    .count {
      min-width: 22px;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--ion-color-danger);
      color: #fff;
      font-size: var(--bc-fs-xs);
      font-weight: 700;
      text-align: center;
    }

    .logout {
      margin-top: 8px;
    }

    .powered-by {
      margin-top: 6px;
    }

    .version {
      margin: 16px 0 0;
      color: var(--bc-muted);
      font-size: var(--bc-fs-xs);
      font-weight: 600;
      letter-spacing: 0.08em;
      text-align: center;
      text-transform: uppercase;
    }
  `,
  template: `
    <ion-content class="pf-page">
      <header class="profile-top">
        <div class="top-bar">
          <h1>My Profile</h1>
          <a class="help-pill" routerLink="/help"><ion-icon name="headset-outline" />Help</a>
        </div>

        <div class="identity">
          <button
            type="button"
            class="avatar"
            [disabled]="photoBusy()"
            [attr.aria-label]="avatarSrc() ? 'Change profile photo' : 'Add profile photo'"
            (click)="editPhoto()"
          >
            @if (avatarSrc(); as src) {
              <img [src]="src" alt="" (error)="brokenAvatar.set(src)" />
            } @else {
              <span aria-hidden="true">{{ initials() }}</span>
            }
            @if (photoBusy()) {
              <span class="avatar-busy"><ion-spinner name="crescent" /></span>
            }
            <span class="avatar-edit" aria-hidden="true"><ion-icon name="camera" /></span>
          </button>
          <!-- On the phone, "capture" opens the camera; without it, the gallery. -->
          <input #cameraInput type="file" accept="image/*" capture="user" hidden (change)="onPhotoPicked($event)" />
          <input #galleryInput type="file" accept="image/*" hidden (change)="onPhotoPicked($event)" />
          <h2>{{ buyer()?.name || user()?.email }}</h2>
          @if (buyer()?.company) {
            <p>{{ buyer()?.company }}</p>
          }
          <div class="identity-chips">
            <span class="identity-chip role">{{ roleLabel() }}</span>
            @if (buyer()?.buyerCode; as code) {
              <button type="button" class="identity-chip" (click)="copy(code)" [attr.aria-label]="'Copy Buyer Code ' + code">
                {{ code }} <ion-icon name="copy-outline" />
              </button>
            }
            @if (isActive()) {
              <span class="identity-chip active">Active</span>
            }
          </div>
        </div>
      </header>

      <div class="pf-body">
        <section class="pf-card">
          <a class="pf-row" routerLink="/account">
            <ion-icon class="pf-icon" name="create-outline" />
            <span class="pf-text"><span class="pf-title">Edit profile</span><span class="pf-sub">Mobile number and address</span></span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <button type="button" class="pf-row" (click)="detailsOpen.set(!detailsOpen())" [attr.aria-expanded]="detailsOpen()">
            <ion-icon class="pf-icon" name="id-card-outline" />
            <span class="pf-text"><span class="pf-title">Account details</span><span class="pf-sub">User ID, company, membership</span></span>
            <ion-icon class="pf-chevron" [class.open]="detailsOpen()" name="chevron-down-outline" />
          </button>
          @if (detailsOpen()) {
            <dl class="details">
              <div><dt>User ID</dt><dd>{{ user()?.appUserId }}</dd></div>
              @if (buyer(); as b) {
                <div><dt>Mobile</dt><dd>{{ mobile() }}</dd></div>
                <div><dt>Email</dt><dd>{{ b.email }}</dd></div>
              }
              <div><dt>Role</dt><dd>{{ roleLabel() }}</dd></div>
              @if (buyer(); as b) {
                <div><dt>Company</dt><dd>{{ b.company }}</dd></div>
                <div><dt>Buyer account</dt><dd>{{ b.buyerCode }}</dd></div>
                @if (b.gst) {
                  <div><dt>GST</dt><dd>{{ b.gst }}</dd></div>
                }
              }
              <div><dt>Status</dt><dd>{{ isActive() ? 'Active' : 'Inactive' }}</dd></div>
              <div><dt>Member since</dt><dd>{{ formatDate(user()?.memberSince) }}</dd></div>
              <div><dt>Last sign-in</dt><dd>{{ formatDateTime(user()?.lastLoginAt) }}</dd></div>
            </dl>
          }
        </section>

        <section class="pf-card">
          <a class="pf-row" routerLink="/analytics">
            <ion-icon class="pf-icon" name="stats-chart-outline" />
            <span class="pf-text"><span class="pf-title">Analytics</span></span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <a class="pf-row" routerLink="/orders">
            <ion-icon class="pf-icon" name="cube-outline" />
            <span class="pf-text"><span class="pf-title">My orders</span></span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <a class="pf-row" routerLink="/invoices">
            <ion-icon class="pf-icon" name="receipt-outline" />
            <span class="pf-text"><span class="pf-title">Invoices and payments</span></span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <a class="pf-row" routerLink="/enquiries">
            <ion-icon class="pf-icon" name="chatbubbles-outline" />
            <span class="pf-text"><span class="pf-title">Enquiries</span></span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <a class="pf-row" routerLink="/complaints">
            <ion-icon class="pf-icon" name="alert-circle-outline" />
            <span class="pf-text"><span class="pf-title">Complaints</span></span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
        </section>

        <section class="pf-card">
          <div class="pf-row static chip-head">
            <ion-icon class="pf-icon" name="pricetags-outline" />
            <span class="pf-text"><span class="pf-title">Exclusive offers</span></span>
          </div>
          <div class="chip-links">
            <a class="chip-link" routerLink="/offers"><ion-icon name="sparkles-outline" />Exclusive offers<ion-icon name="chevron-forward-outline" /></a>
          </div>
          <a class="pf-row" routerLink="/notifications">
            <ion-icon class="pf-icon" name="notifications-outline" />
            <span class="pf-text"><span class="pf-title">Notifications</span></span>
            @if (unread() > 0) {
              <span class="count">{{ unread() }}</span>
            }
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
        </section>

        <section class="pf-card">
          <a class="pf-row" routerLink="/security">
            <ion-icon class="pf-icon" name="lock-closed-outline" />
            <span class="pf-text">
              <span class="pf-title">Password and security</span>
              <span class="pf-sub">{{ passwordNote() }}</span>
            </span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <a class="pf-row" routerLink="/security/pin">
            <ion-icon class="pf-icon" name="key-outline" />
            <span class="pf-text">
              <span class="pf-title">Security PIN</span>
              <span class="pf-sub">{{ user()?.hasPin ? 'On: sign in with Buyer ID and PIN' : 'Not set up' }}</span>
            </span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <a class="pf-row" routerLink="/security/fingerprint">
            <ion-icon class="pf-icon" name="finger-print-outline" />
            <span class="pf-text">
              <span class="pf-title">Fingerprint</span>
              <span class="pf-sub">{{ fingerprint.unavailable() || (fingerprint.record()?.userId === user()?.id ? 'On: sign in by touching the sensor' : 'Not set up') }}</span>
            </span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <a class="pf-row" routerLink="/preferences">
            <ion-icon class="pf-icon" name="options-outline" />
            <span class="pf-text"><span class="pf-title">Preferences</span><span class="pf-sub">Date and time format, notifications</span></span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <a class="pf-row" routerLink="/sessions">
            <ion-icon class="pf-icon" name="laptop-outline" />
            <span class="pf-text"><span class="pf-title">Active sessions</span><span class="pf-sub">Devices signed in to your account</span></span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          @if (user()?.role === 'buyer') {
            <a class="pf-row" routerLink="/account/delete">
              <ion-icon class="pf-icon" name="trash-outline" />
              <span class="pf-text"><span class="pf-title">Delete account</span><span class="pf-sub">Remove your app account</span></span>
              <ion-icon class="pf-chevron" name="chevron-forward-outline" />
            </a>
          }
        </section>

        <section class="pf-card">
          <a class="pf-row" routerLink="/help">
            <ion-icon class="pf-icon" name="headset-outline" />
            <span class="pf-text"><span class="pf-title">Help centre</span><span class="pf-sub">Contact us and FAQs</span></span>
            <ion-icon class="pf-chevron" name="chevron-forward-outline" />
          </a>
          <button type="button" class="pf-row" (click)="legalOpen.set(!legalOpen())" [attr.aria-expanded]="legalOpen()">
            <ion-icon class="pf-icon" name="document-text-outline" />
            <span class="pf-text"><span class="pf-title">Legal and policies</span></span>
            <ion-icon class="pf-chevron" [class.open]="legalOpen()" name="chevron-down-outline" />
          </button>
          @if (legalOpen()) {
            <div class="sub-links">
              <a class="pf-row" routerLink="/privacy">
                <span class="pf-text"><span class="pf-title">Privacy Policy</span></span>
                <ion-icon class="pf-chevron" name="chevron-forward-outline" />
              </a>
              <a class="pf-row" routerLink="/terms">
                <span class="pf-text"><span class="pf-title">Terms of Use</span></span>
                <ion-icon class="pf-chevron" name="chevron-forward-outline" />
              </a>
            </div>
          }
        </section>

        <section class="pf-card">
          <div class="pf-row static">
            <ion-icon class="pf-icon" name="shield-checkmark-outline" />
            <span class="pf-text"><span class="pf-title">Access</span></span>
            <span class="pf-value">{{ accessLabel() }}</span>
          </div>
          <div class="pf-row static">
            <ion-icon class="pf-icon" name="server-outline" />
            <span class="pf-text"><span class="pf-title">Data source</span></span>
            <span class="pf-value">{{ dataSource() }}</span>
          </div>
        </section>

        <div style="margin-top:12px">
          <app-update-button variant="card" />
        </div>

        <button type="button" class="pf-button danger logout" (click)="auth.logout()">
          <ion-icon name="log-out-outline" />Log out
        </button>
        <p class="version">App version {{ version }}</p>
        <app-powered-by class="powered-by" />
      </div>
    </ion-content>
  `
})
export class ProfilePage {
  private api = inject(ApiService);
  private toast = inject(ToastController);
  private actionSheet = inject(ActionSheetController);
  private cameraInput = viewChild<ElementRef<HTMLInputElement>>('cameraInput');
  private galleryInput = viewChild<ElementRef<HTMLInputElement>>('galleryInput');
  auth = inject(AuthService);
  fingerprint = inject(FingerprintService);

  user = this.auth.user;
  buyer = computed(() => this.user()?.buyer ?? null);
  detailsOpen = signal(false);
  legalOpen = signal(false);
  unread = signal(0);
  dataSource = signal('—');
  version = APP_VERSION;
  formatDate = formatDate;
  formatDateTime = formatDateTime;

  /** Saving or removing the profile photo. */
  photoBusy = signal(false);
  /** The photo just chosen, shown while it uploads. */
  private preview = signal<string | null>(null);
  /** A saved photo that failed to load: initials are shown instead. */
  brokenAvatar = signal<string | null>(null);
  avatarSrc = computed(() => {
    const preview = this.preview();
    if (preview) return preview;
    const url = mediaUrl(this.user()?.avatarUrl);
    return url && url !== this.brokenAvatar() ? url : null;
  });

  constructor() {
    addIcons({ camera, cameraOutline, imagesOutline, trashOutline });
  }

  initials = computed(() => {
    const name = this.buyer()?.name || this.user()?.email || '';
    const parts = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
    return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
  });
  roleLabel = computed(() => ROLE_LABELS[this.user()?.role || ''] || 'User');
  accessLabel = computed(() => (this.user()?.role === 'buyer' ? 'Self-service' : 'Staff'));
  isActive = computed(() => (this.buyer()?.status || this.user()?.status) === 'active');

  /** The mobile number as +91 98765 43210. */
  mobile = computed(() => {
    const digits = (this.buyer()?.mobile || '').replace(/\D/g, '');
    return digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : this.buyer()?.mobile || '—';
  });

  passwordNote = computed(() => {
    const changed = this.user()?.passwordChangedAt;
    return changed ? `Password changed ${formatDate(changed)}` : 'Sign in with Buyer ID and password';
  });

  // Ionic keeps tab pages alive, so reload each time the tab is shown.
  ionViewWillEnter() {
    // Also brings a saved user from before the newer profile fields (last sign-in, PIN) up to date.
    this.auth.refreshMe().subscribe({ error: () => undefined });
    this.api.unread().subscribe({ next: (res) => this.unread.set(res.unread || 0), error: () => undefined });
    this.api.publicSettings().subscribe({ next: (res) => this.dataSource.set(res.dataSource || '—'), error: () => undefined });
  }

  async editPhoto() {
    const hasPhoto = !!this.user()?.avatarUrl;
    const sheet = await this.actionSheet.create({
      header: 'Profile photo',
      buttons: [
        { text: 'Take photo', icon: 'camera-outline', handler: () => this.cameraInput()?.nativeElement.click() },
        { text: 'Choose from gallery', icon: 'images-outline', handler: () => this.galleryInput()?.nativeElement.click() },
        ...(hasPhoto
          ? [{ text: 'Remove photo', icon: 'trash-outline', role: 'destructive', handler: () => void this.removePhoto() }]
          : []),
        { text: 'Cancel', role: 'cancel' }
      ]
    });
    await sheet.present();
  }

  /** Crops the chosen photo to a square, shows it at once and saves it. */
  async onPhotoPicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Cleared, so the same photo can be chosen again.
    input.value = '';
    if (!file) return;
    let photo: Blob;
    try {
      photo = await squarePhoto(file);
    } catch {
      await this.say("That file can't be used as a photo. Choose a JPEG or PNG image.", 'danger');
      return;
    }
    const preview = URL.createObjectURL(photo);
    this.preview.set(preview);
    this.photoBusy.set(true);
    try {
      const res = await firstValueFrom(this.api.uploadAvatar(photo));
      this.auth.updateUser(res.user);
      // Keeps the preview until the saved photo has loaded, so the avatar never flashes empty.
      await preload(mediaUrl(res.user.avatarUrl));
      await this.say('Profile photo updated', 'success');
    } catch (error) {
      await this.say(apiErrorMessage(error, 'Your photo could not be saved. Please try again.'), 'danger');
    } finally {
      this.preview.set(null);
      URL.revokeObjectURL(preview);
      this.photoBusy.set(false);
    }
  }

  private async removePhoto() {
    this.photoBusy.set(true);
    try {
      const res = await firstValueFrom(this.api.removeAvatar());
      this.auth.updateUser(res.user);
      await this.say('Profile photo removed');
    } catch (error) {
      await this.say(apiErrorMessage(error, 'Your photo could not be removed. Please try again.'), 'danger');
    } finally {
      this.photoBusy.set(false);
    }
  }

  private async say(message: string, color?: 'success' | 'danger') {
    const toast = await this.toast.create({ message, duration: 2200, position: 'bottom', color });
    await toast.present();
  }

  async copy(text: string) {
    let message = `Buyer Code ${text} copied`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      message = `Your Buyer Code is ${text}`;
    }
    const toast = await this.toast.create({ message, duration: 1800, position: 'bottom' });
    await toast.present();
  }
}

/** Waits (up to 8 seconds) for an image to load, so it can replace another without a gap. */
function preload(url: string | null) {
  if (!url) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const image = new Image();
    const done = () => resolve();
    image.onload = done;
    image.onerror = done;
    setTimeout(done, 8000);
    image.src = url;
  });
}
