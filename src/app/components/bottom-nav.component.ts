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
  { key: 'containers', label: 'Containers', icon: 'boat', path: '/containers', sections: [] },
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
      /* The page's section: a soft blue pill, like the home screen's highlights. */
      button.active {
        background: #dbeafe;
        color: #2563eb;
        font-weight: 700;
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
            <ion-icon [name]="active() === item.key ? item.icon : item.icon + '-outline'" aria-hidden="true" />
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
