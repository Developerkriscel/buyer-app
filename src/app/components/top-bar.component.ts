import { Component, DestroyRef, computed, inject } from '@angular/core';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { filter } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { UnreadService } from '../core/unread.service';
import { UpdateButtonComponent } from './update-button.component';

/**
 * Welcome line with the buyer's name and company, and shortcuts (notifications, offers, profile), above every buyer page.
 * The app shell shows it once; pages slide in underneath.
 */
@Component({
  selector: 'app-top-bar',
  standalone: true,
  imports: [RouterLink, IonIcon, UpdateButtonComponent],
  styles: [
    `
      :host {
        position: absolute;
        top: 0;
        right: 0;
        left: 0;
        z-index: 20;
        display: block;
        height: var(--bc-top-bar-height);
        padding-top: var(--ion-safe-area-top, 0px);
        background: linear-gradient(
          to bottom,
          #1e3a8a 0,
          #1e3a8a var(--ion-safe-area-top, 0px),
          #dbeafe var(--ion-safe-area-top, 0px),
          #dbeafe 100%
        );
        color: #0f172a;
      }
      .top-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        max-width: 760px;
        height: 100%;
        margin: 0 auto;
        padding: 0 18px;
      }
      .delivery-address {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        color: inherit;
        text-decoration: none;
      }
      .delivery-address > ion-icon:first-child {
        flex: none;
        color: #2563eb;
        font-size: 22px;
      }
      .address-copy {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }
      .address-copy strong,
      .address-copy span {
        overflow: hidden;
        max-width: 270px;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .address-copy strong {
        font-size: var(--bc-fs-md);
      }
      .address-copy span {
        color: #64748b;
        font-size: var(--bc-fs-sm);
      }
      .address-chevron {
        flex: none;
        color: #64748b;
        font-size: 15px;
      }
      .header-actions {
        display: flex;
        flex: none;
        align-items: center;
        gap: 4px;
      }
      .header-action {
        position: relative;
        display: grid;
        flex: none;
        width: 32px;
        height: 38px;
        place-items: center;
        color: #1e293b;
        text-decoration: none;
      }
      .header-action ion-icon {
        font-size: 22px;
      }
      .action-badge {
        position: absolute;
        top: 0;
        right: -2px;
        display: grid;
        min-width: 18px;
        height: 18px;
        padding: 0 4px;
        place-items: center;
        border-radius: 9px;
        background: #2563eb;
        color: #fff;
        font-size: 11px;
        font-weight: 700;
      }
      .hey-word {
        display: inline-block;
        font-family: var(--bc-font-display);
        transform-origin: 70% 80%;
        background: none;
        color: #db2777;
        font-weight: 800;
        letter-spacing: 0.01em;
        animation:
          hey-wave 2.4s ease-in-out infinite,
          hey-colors 4s ease-in-out infinite;
      }
      @keyframes hey-wave {
        0%, 60%, 100% { transform: rotate(0deg) scale(1); }
        12% { transform: rotate(-12deg) scale(1.1); }
        24% { transform: rotate(12deg) scale(1.14); }
        36% { transform: rotate(-8deg) scale(1.08); }
        48% { transform: rotate(6deg) scale(1.04); }
      }
      @keyframes hey-colors {
        0%, 100% { color: #db2777; }
        25% { color: #ec4899; }
        50% { color: #f97316; }
        75% { color: #65a30d; }
      }
      @media (prefers-reduced-motion: reduce) {
        .hey-word {
          animation: none;
          color: #db2777;
        }
      }
      @media (max-width: 360px) {
        .top-bar {
          padding: 0 12px;
        }
      }
      @media (min-width: 600px) {
        .top-bar {
          padding: 0 24px;
        }
      }
    `
  ],
  template: `
    <div class="top-bar">
      <a class="delivery-address" routerLink="/account" aria-label="View your account">
        <ion-icon name="location" aria-hidden="true" />
        <span class="address-copy">
          <strong><span class="hey-word">Hey</span>@if (buyerName()) {, {{ buyerName() }}}</strong>
          <span>{{ company() }}</span>
        </span>
        <ion-icon class="address-chevron" name="chevron-down-outline" aria-hidden="true" />
      </a>
      <nav class="header-actions" aria-label="Shortcuts">
        <app-update-button variant="icon" />
        <a class="header-action" routerLink="/notifications" [attr.aria-label]="'Notifications, ' + unread.count() + ' unread'">
          <ion-icon name="notifications-outline" aria-hidden="true" />
          @if (unread.count() > 0) {
            <span class="action-badge" aria-hidden="true">{{ unread.count() > 99 ? '99+' : unread.count() }}</span>
          }
        </a>
        <a class="header-action" routerLink="/offers" aria-label="Offers">
          <ion-icon name="heart-outline" aria-hidden="true" />
        </a>
        <a class="header-action" routerLink="/tabs/profile" aria-label="Profile">
          <ion-icon name="person-circle-outline" aria-hidden="true" />
        </a>
      </nav>
    </div>
  `
})
export class TopBarComponent {
  private auth = inject(AuthService);
  unread = inject(UnreadService);

  buyerName = computed(() => this.auth.user()?.buyer?.name?.trim() || '');
  company = computed(() => this.auth.user()?.buyer?.company || 'Your business');

  constructor() {
    // Check the unread count now and after each page change, e.g. on leaving Notifications.
    this.unread.refresh();
    const sub = inject(Router)
      .events.pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => this.unread.refresh());
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }
}
