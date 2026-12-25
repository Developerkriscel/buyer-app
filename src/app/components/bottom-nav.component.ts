import { Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { IonIcon, NavController } from '@ionic/angular';
import { filter, map } from 'rxjs';

export interface NavItem {
  key: string;
  label: string;
  icon: string;
  /** The page the button opens. */
  path: string;
  /** Other pages that belong to this section, so it stays highlighted there. */
  sections: string[];
}

// Offers and Profile are in the top bar (heart and profile icons); the catalog opens from Home, and Send enquiry
// from a product. Containers has its own button; the other tracking pages belong to Your Orders.
export const BUYER_NAV: NavItem[] = [
  { key: 'home', label: 'Home', icon: 'home', path: '/tabs/home', sections: ['/tabs/catalog', '/product', '/enquire', '/notifications'] },
  { key: 'orders', label: 'Your Orders', icon: 'cube', path: '/tabs/orders', sections: ['/orders', '/invoices', '/enquiries', '/shipments', '/order-updates', '/documents'] },
  { key: 'containers', label: 'Containers', icon: 'container-crane', path: '/containers', sections: [] },
  { key: 'support', label: 'Support', icon: 'headset', path: '/help', sections: ['/complaints'] }
];

/**
 * The rounded bar at the bottom of every buyer page, for the main sections. The app shell shows it
 * once; pages change above it.
 */
@Component({
  selector: 'app-bottom-nav',
  standalone: true,
  imports: [IonIcon],
  styles: [
    `
      :host {
        position: absolute;
        right: 0;
        bottom: 0;
        left: 0;
        z-index: 20;
        display: block;
        height: var(--bc-bottom-nav-space);
        padding: 6px 12px calc(8px + var(--ion-safe-area-bottom, 0px));
        background: #fff;
      }
      nav {
        display: flex;
        align-items: stretch;
        gap: 2px;
        max-width: 560px;
        height: 100%;
        margin: 0 auto;
        padding: 5px;
        border: 1px solid #e8eef7;
        border-radius: 999px;
        background: #fff;
        box-shadow:
          0 8px 24px rgba(15, 23, 42, 0.12),
          0 1px 3px rgba(15, 23, 42, 0.06);
      }
      button {
        display: flex;
        flex: 1;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        min-width: 0;
        padding: 0 4px;
        border: 0;
        border-radius: 999px;
        background: transparent;
        color: #334155;
        font: inherit;
        font-size: var(--bc-fs-xs);
        font-weight: 600;
        line-height: 1.1;
        cursor: pointer;
        transition:
          background-color 0.15s ease,
          color 0.15s ease;
        -webkit-tap-highlight-color: transparent;
      }
      button ion-icon {
        font-size: 22px;
        will-change: transform;
      }
      button .nav-svg {
        display: block;
        width: 24px;
        height: 24px;
        transform-origin: 50% 6%;
        will-change: transform;
      }
      button:nth-child(1) .icon > * {
        animation: bn-pop 2.8s ease-in-out infinite;
      }
      button:nth-child(2) .icon > * {
        animation: bn-float 2.6s ease-in-out infinite;
      }
      button:nth-child(3) .icon > * {
        animation: bn-crane 2.6s ease-in-out infinite;
      }
      button:nth-child(4) .icon > * {
        animation: bn-wiggle 3s ease-in-out infinite;
      }
      @keyframes bn-pop {
        0%, 60%, 100% { transform: translateY(0) scale(1); }
        20% { transform: translateY(-2.5px) scale(1.08); }
        40% { transform: translateY(0) scale(0.97); }
      }
      @keyframes bn-float {
        0%, 100% { transform: translateY(0) rotate(0deg); }
        50% { transform: translateY(-2.5px) rotate(-4deg); }
      }
      @keyframes bn-crane {
        0%   { transform: translateY(-1.5px) rotate(-7deg); }
        25%  { transform: translateY(1.5px) rotate(0deg); }
        50%  { transform: translateY(-2px) rotate(7deg); }
        75%  { transform: translateY(1.5px) rotate(0deg); }
        100% { transform: translateY(-1.5px) rotate(-7deg); }
      }
      @keyframes bn-wiggle {
        0%, 55%, 100% { transform: rotate(0deg); }
        12% { transform: rotate(-10deg); }
        24% { transform: rotate(10deg); }
        36% { transform: rotate(-6deg); }
        46% { transform: rotate(4deg); }
      }
      @media (prefers-reduced-motion: reduce) {
        button .icon > * {
          animation: none !important;
        }
      }
      .icon {
        position: relative;
        display: grid;
      }
      .label {
        overflow: hidden;
        max-width: 100%;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      button:nth-child(1) .icon {
        color: #2563eb;
      }
      button:nth-child(2) .icon {
        color: #4f46e5;
      }
      button:nth-child(3) .icon {
        color: #0891b2;
      }
      button:nth-child(4) .icon {
        color: #ea580c;
      }
      /* The page's section: a matching soft pill and label color. */
      button.active {
        background: #dbeafe;
        color: #2563eb;
        font-weight: 700;
      }
      button:nth-child(2).active {
        background: #e0e7ff;
        color: #4338ca;
      }
      button:nth-child(3).active {
        background: #cffafe;
        color: #0e7490;
      }
      button:nth-child(4).active {
        background: #ffedd5;
        color: #c2410c;
      }
      /* Blue under the pointer, and a little deeper while pressed. */
      @media (any-hover: hover) {
        button:hover {
          background: #eff6ff;
          color: #2563eb;
        }
        button.active:hover {
          background: #dbeafe;
        }
      }
      button:active {
        background: #dbeafe;
        color: #1d4ed8;
      }
      button:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: -2px;
      }
      /* Four buttons on the narrowest phones: a little less room around each, so every label fits. */
      @media (max-width: 359.98px) {
        :host {
          padding-right: 8px;
          padding-left: 8px;
        }
        nav {
          gap: 0;
          padding: 4px;
        }
        button {
          padding: 0 2px;
          font-size: 11px;
        }
      }
    `
  ],
  template: `
    <nav aria-label="Main">
      @for (item of items(); track item.key) {
        <button
          type="button"
          [class.active]="active() === item.key"
          [attr.aria-current]="active() === item.key ? 'page' : null"
          (click)="open(item)"
        >
          <span class="icon">
            @if (item.icon === 'container-crane') {
              <svg class="nav-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="32" y1="3" x2="32" y2="9" />
                <circle cx="32" cy="12" r="3" />
                <path d="M32 15v2.5a3.5 3.5 0 1 1-3.5 3.5" />
                <line x1="32" y1="22" x2="10" y2="33" />
                <line x1="32" y1="22" x2="21" y2="30" />
                <line x1="32" y1="22" x2="43" y2="30" />
                <line x1="32" y1="22" x2="54" y2="33" />
                <polygon points="7,35 21,31 21,55 7,51" [attr.fill]="active() === item.key ? 'currentColor' : 'none'" />
                <line x1="14" y1="33" x2="14" y2="53" [attr.stroke]="active() === item.key ? '#cffafe' : 'currentColor'" stroke-width="2" />
                <line x1="10.8" y1="40" x2="10.8" y2="46" [attr.stroke]="active() === item.key ? '#cffafe' : 'currentColor'" stroke-width="2" />
                <line x1="17.2" y1="40" x2="17.2" y2="46" [attr.stroke]="active() === item.key ? '#cffafe' : 'currentColor'" stroke-width="2" />
                <polygon points="21,31 58,36 58,51 21,55" />
                <line x1="27" y1="35" x2="27" y2="51" />
                <line x1="33" y1="35.6" x2="33" y2="50.5" />
                <line x1="39" y1="36.2" x2="39" y2="50" />
                <line x1="45" y1="36.8" x2="45" y2="49.3" />
                <line x1="51" y1="37.4" x2="51" y2="48.8" />
              </svg>
            } @else {
              <ion-icon [name]="active() === item.key ? item.icon : item.icon + '-outline'" aria-hidden="true" />
            }
          </span>
          <span class="label">{{ item.label }}</span>
        </button>
      }
    </nav>
  `
})
export class BottomNavComponent {
  private nav = inject(NavController);
  private router = inject(Router);
  private url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects)
    ),
    { initialValue: this.router.url }
  );

  /** The buttons: the buyer's sections, or the guest pages' (app.component.ts). */
  items = input<NavItem[]>(BUYER_NAV);
  /** The highlighted section: the page itself, or the section another page belongs to. */
  active = computed(() => {
    const path = this.url().split(/[?#]/)[0];
    const within = (base: string) => path === base || path.startsWith(base + '/');
    const item = this.items().find(({ path: own, sections }) => within(own) || sections.some(within));
    return item?.key ?? null;
  });

  open(item: NavItem) {
    if (this.url().split(/[?#]/)[0] === item.path) return;
    // As the tab bar did: a fresh start in that section, sliding back.
    void this.nav.navigateRoot(item.path, { animated: true, animationDirection: 'back' });
  }
}
