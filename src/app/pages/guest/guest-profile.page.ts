import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar, NavController } from '@ionic/angular';
import { AuthService } from '../../core/auth.service';
import { UpdateButtonComponent } from '../../components/update-button.component';

/** What a buyer account adds; each is a buyer-only page. */
const BUYER_FEATURES = [
  { icon: 'chatbubbles-outline', text: 'Send enquiries and get quotes' },
  { icon: 'boat-outline', text: 'Track orders, containers and shipments' },
  { icon: 'receipt-outline', text: 'See invoices and payments' },
  { icon: 'alert-circle-outline', text: 'Raise complaints and follow them up' }
];

const LINKS = [
  { path: '/guest/about', icon: 'information-circle-outline', label: 'About Us' },
  { path: '/guest/featured', icon: 'sparkles-outline', label: 'Featured Products' },
  { path: '/guest/support', icon: 'headset-outline', label: 'Support & Help' },
  { path: '/privacy', icon: 'shield-checkmark-outline', label: 'Privacy Policy' },
  { path: '/terms', icon: 'document-text-outline', label: 'Terms of Use' }
];

/** Profile for guests: there is no account, so this offers sign-in, registration and leaving guest browsing. */
@Component({
  selector: 'app-guest-profile',
  standalone: true,
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, UpdateButtonComponent],
  styleUrls: ['./guest.scss'],
  styles: [
    `
      .profile-shell {
        max-width: 640px;
      }
      .identity {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 18px;
        border-radius: 22px;
        background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 55%, #2563eb 100%);
        color: #fff;
      }
      .avatar {
        display: grid;
        width: 56px;
        height: 56px;
        flex: none;
        place-items: center;
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.16);
        font-size: 30px;
      }
      .identity h2 {
        margin: 0;
        font-size: var(--bc-fs-lg);
        font-weight: 700;
      }
      .identity p {
        margin: 2px 0 0;
        color: rgba(255, 255, 255, 0.86);
        font-size: var(--bc-fs-sm);
      }
      .card {
        overflow: hidden;
        border: 1px solid #e2e8f0;
        border-radius: 18px;
        background: #fff;
      }
      .card h3 {
        margin: 0;
        padding: 14px 16px 6px;
        color: #64748b;
        font-size: var(--bc-fs-xs);
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
      }
      .feature,
      .link {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 52px;
        padding: 8px 16px;
        color: #0f172a;
        font-size: var(--bc-fs-md);
        text-decoration: none;
      }
      .feature + .feature,
      .link + .link {
        border-top: 1px solid #f1f5f9;
      }
      .feature > ion-icon:first-child,
      .link > ion-icon:first-child {
        flex: none;
        color: #2563eb;
        font-size: 21px;
      }
      .feature span,
      .link span {
        flex: 1;
      }
      .lock,
      .chevron {
        flex: none;
        color: #94a3b8;
        font-size: 17px;
      }
      .actions {
        display: grid;
        gap: 10px;
        margin-top: 16px;
      }
      .actions a,
      .exit {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        min-height: 50px;
        border-radius: 999px;
        font: inherit;
        font-size: var(--bc-fs-md);
        font-weight: 700;
        text-decoration: none;
        cursor: pointer;
      }
      .primary {
        background: #2563eb;
        box-shadow: 0 8px 18px rgba(37, 99, 235, 0.25);
        color: #fff;
      }
      .secondary {
        border: 1.5px solid #2563eb;
        background: #fff;
        color: #1d4ed8;
      }
      .exit {
        width: 100%;
        margin-top: 24px;
        border: 1px solid #e2e8f0;
        background: #fff;
        color: #475569;
      }
      .exit ion-icon {
        font-size: 19px;
      }
      @media (any-hover: hover) {
        .link:hover {
          background: #f8fafc;
        }
        .exit:hover {
          background: #f1f5f9;
        }
      }
    `
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/guest/home" /></ion-buttons>
        <ion-title>Profile</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="guest-page">
      <div class="guest-shell profile-shell">
        <section class="identity" aria-label="Your profile">
          <span class="avatar" aria-hidden="true"><ion-icon name="person-outline" /></span>
          <div>
            @if (guestUser()) {
              <h2>{{ guestUser()!.full_name }}</h2>
              <p>{{ guestUser()!.email }}</p>
            } @else {
              <h2>Guest</h2>
              <p>You are browsing as a Guest.</p>
            }
          </div>
        </section>

        @if (guestUser()) {
          <section class="card guest-section" aria-labelledby="guest-info-title">
            <h3 id="guest-info-title">Your Details</h3>
            <div class="feature"><ion-icon name="mail-outline" aria-hidden="true" /><span>{{ guestUser()!.email }}</span></div>
            <div class="feature"><ion-icon name="call-outline" aria-hidden="true" /><span>{{ guestUser()!.mobile }}</span></div>
            <div class="feature"><ion-icon name="business-outline" aria-hidden="true" /><span>{{ guestUser()!.company }}</span></div>
          </section>
        }

        <section class="card guest-section" aria-labelledby="guest-features-title">
          <h3 id="guest-features-title">With a buyer account you can</h3>
          @for (feature of features; track feature.text) {
            <div class="feature">
              <ion-icon [name]="feature.icon" aria-hidden="true" />
              <span>{{ feature.text }}</span>
              <ion-icon class="lock" name="lock-closed-outline" aria-label="Buyers only" />
            </div>
          }
        </section>

        <div class="actions">
          <a class="primary" routerLink="/login"><ion-icon name="log-in-outline" aria-hidden="true" />Login as Buyer</a>
          <a class="secondary" routerLink="/welcome">Register with Buyer Code</a>
        </div>

        <nav class="card guest-section" aria-label="More">
          @for (link of links; track link.path) {
            <a class="link" [routerLink]="link.path">
              <ion-icon [name]="link.icon" aria-hidden="true" />
              <span>{{ link.label }}</span>
              <ion-icon class="chevron" name="chevron-forward-outline" aria-hidden="true" />
            </a>
          }
        </nav>

        <div style="margin-top:12px">
          <app-update-button variant="card" />
        </div>

        <button type="button" class="exit" (click)="exit()"><ion-icon name="log-out-outline" aria-hidden="true" />Exit guest mode</button>
      </div>
    </ion-content>
  `
})
export class GuestProfilePage {
  private auth = inject(AuthService);
  private nav = inject(NavController);
  readonly features = BUYER_FEATURES;
  readonly links = LINKS;
  guestUser = computed(() => this.auth.guestUser());

  /** Back to the start screen; the app stops opening on the guest pages. */
  exit() {
    this.auth.endGuest();
    void this.nav.navigateRoot('/welcome', { animationDirection: 'back' });
  }
}
