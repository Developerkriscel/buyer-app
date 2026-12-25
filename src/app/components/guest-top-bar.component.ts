import { Component, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { filter, map } from 'rxjs';

interface GuestLink {
  label: string;
  path: string;
  icon: string;
  /** Other pages that belong to this one, so it stays highlighted there. */
  sections?: string[];
}

/** The guest menu, in order. Every icon is registered in app.component.ts. */
const LINKS: GuestLink[] = [
  { label: 'Home', path: '/guest/home', icon: 'home-outline' },
  { label: 'Catalog', path: '/guest/catalog', icon: 'storefront-outline', sections: ['/guest/product'] },
  { label: 'About Us', path: '/guest/about', icon: 'information-circle-outline' },
  { label: 'Featured Products', path: '/guest/featured', icon: 'sparkles-outline' },
  { label: 'Login as Buyer', path: '/login', icon: 'log-in-outline' },
  { label: 'Support', path: '/guest/support', icon: 'headset-outline' },
  { label: 'Profile', path: '/guest/profile', icon: 'person-outline' }
];

/**
 * The bar above every guest page: the menu, the logo and Login as Buyer. Wide screens show the menu's pages in the
 * bar itself; phones open them from the menu button. The app shell shows it once; pages slide in underneath.
 */
@Component({
  selector: 'app-guest-top-bar',
  standalone: true,
  imports: [RouterLink, IonIcon],
  host: { '[class.menu-open]': 'open()' },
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
        border-bottom: 1px solid #bfdbfe;
        background: linear-gradient(
          to bottom,
          #1e3a8a 0,
          #1e3a8a var(--ion-safe-area-top, 0px),
          #dbeafe var(--ion-safe-area-top, 0px),
          #dbeafe 100%
        );
        color: #0f172a;
      }
      /* Above the bottom bar and the pages while the menu is open. */
      :host(.menu-open) {
        z-index: 1000;
      }
      .bar {
        display: flex;
        align-items: center;
        gap: 8px;
        max-width: 1120px;
        height: 100%;
        margin: 0 auto;
        padding: 0 12px;
      }
      .menu-button {
        display: grid;
        flex: none;
        width: 40px;
        height: 40px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 12px;
        background: transparent;
        color: #1e293b;
        cursor: pointer;
      }
      .menu-button ion-icon {
        font-size: 24px;
      }
      .brand {
        display: flex;
        flex: none;
        align-items: center;
      }
      .brand img {
        display: block;
        width: auto;
        height: 32px;
      }
      .guest-chip {
        display: none;
        flex: none;
        align-items: center;
        gap: 4px;
        padding: 4px 10px;
        border-radius: 999px;
        background: #dbeafe;
        color: #1d4ed8;
        font-size: var(--bc-fs-xs);
        font-weight: 700;
      }
      .guest-chip ion-icon {
        font-size: 15px;
      }
      .inline-nav {
        display: none;
      }
      .login-button {
        display: inline-flex;
        flex: none;
        align-items: center;
        gap: 6px;
        min-height: 40px;
        margin-left: auto;
        padding: 0 14px;
        border-radius: 999px;
        background: var(--bc-primary, #2563eb);
        box-shadow: 0 6px 16px rgba(37, 99, 235, 0.28);
        color: #fff;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
        text-decoration: none;
        white-space: nowrap;
      }
      .login-button ion-icon {
        font-size: 18px;
      }
      .login-button:focus-visible,
      .menu-button:focus-visible,
      .inline-nav a:focus-visible,
      .drawer a:focus-visible,
      .drawer button:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: 2px;
      }

      .backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.45);
        animation: fade 0.18s ease-out;
      }
      .drawer {
        position: fixed;
        top: 0;
        bottom: 0;
        left: 0;
        display: flex;
        width: min(320px, 86vw);
        flex-direction: column;
        overflow-y: auto;
        padding: calc(var(--ion-safe-area-top, 0px) + 14px) 14px calc(var(--ion-safe-area-bottom, 0px) + 18px);
        background: #fff;
        box-shadow: 12px 0 32px rgba(15, 23, 42, 0.18);
        animation: slide 0.22s ease-out;
      }
      .drawer-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .drawer-head img {
        display: block;
        width: 86px;
        height: auto;
      }
      .drawer-close {
        display: grid;
        width: 40px;
        height: 40px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 12px;
        background: #f1f5f9;
        color: #334155;
        cursor: pointer;
      }
      .drawer-close ion-icon {
        font-size: 22px;
      }
      .drawer-guest {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 14px 0 10px;
        padding: 10px 12px;
        border-radius: 12px;
        background: #eff6ff;
        color: #1d4ed8;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
      }
      .drawer-guest ion-icon {
        flex: none;
        font-size: 20px;
      }
      .drawer nav {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .drawer-link {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 48px;
        padding: 0 12px;
        border-radius: 12px;
        color: #1e293b;
        font-size: var(--bc-fs-md);
        font-weight: 600;
        text-decoration: none;
      }
      .drawer-link ion-icon {
        flex: none;
        color: #64748b;
        font-size: 21px;
      }
      .drawer-link.active {
        background: #eff6ff;
        color: #1d4ed8;
      }
      .drawer-link.active ion-icon {
        color: #2563eb;
      }
      .drawer-link.login {
        margin: 6px 0;
        background: var(--bc-primary, #2563eb);
        color: #fff;
      }
      .drawer-link.login ion-icon {
        color: #fff;
      }
      .drawer-register {
        margin-top: auto;
        padding: 16px 12px 0;
        color: #2563eb;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        text-decoration: none;
      }
      @keyframes slide {
        from {
          transform: translateX(-100%);
        }
      }
      @keyframes fade {
        from {
          opacity: 0;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .drawer,
        .backdrop {
          animation: none;
        }
      }
      @media (any-hover: hover) {
        .drawer-link:not(.login):hover,
        .inline-nav a:hover {
          background: #eff6ff;
          color: #1d4ed8;
        }
        .login-button:hover,
        .drawer-link.login:hover {
          background: #1d4ed8;
        }
      }

      @media (max-width: 359.98px) {
        .bar {
          gap: 4px;
          padding: 0 8px;
        }
        .brand img {
          height: 26px;
        }
        .login-button {
          padding: 0 12px;
        }
        .login-button ion-icon {
          display: none;
        }
      }
      @media (min-width: 480px) {
        .guest-chip {
          display: inline-flex;
        }
      }
      @media (min-width: 600px) {
        .bar {
          padding: 0 20px;
        }
      }
      /* Desktop: the pages in the bar, and no menu button (the bottom bar is hidden too, app.component.ts). */
      @media (min-width: 1024px) {
        .menu-button {
          display: none;
        }
        .brand img {
          height: 36px;
        }
        .inline-nav {
          display: flex;
          align-items: center;
          gap: 2px;
          margin-left: auto;
        }
        .inline-nav a {
          padding: 8px 12px;
          border-radius: 999px;
          color: #334155;
          font-size: var(--bc-fs-sm);
          font-weight: 600;
          text-decoration: none;
          white-space: nowrap;
        }
        .inline-nav a.active {
          background: #dbeafe;
          color: #1d4ed8;
        }
        .login-button {
          margin-left: 8px;
        }
      }
    `
  ],
  template: `
    <div class="bar">
      <button
        #menuButton
        type="button"
        class="menu-button"
        aria-label="Open menu"
        aria-controls="guest-menu"
        [attr.aria-expanded]="open()"
        (click)="show()"
      >
        <span class="kk-hamburger" aria-hidden="true"><i></i><i></i><i></i></span>
      </button>
      <span class="guest-chip"><ion-icon name="person-circle-outline" aria-hidden="true" />Guest</span>
      <nav class="inline-nav" aria-label="Main">
        @for (link of barLinks; track link.path) {
          <a [routerLink]="link.path" [class.active]="isActive(link)" [attr.aria-current]="isActive(link) ? 'page' : null">{{ link.label }}</a>
        }
      </nav>
      <a class="login-button" routerLink="/login"><ion-icon name="log-in-outline" aria-hidden="true" />Login as Buyer</a>
    </div>

    @if (open()) {
      <div class="backdrop" (click)="hide()"></div>
      <aside
        #drawer
        id="guest-menu"
        class="drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        (keydown.escape)="hide()"
        (keydown.tab)="keepFocus($any($event))"
      >
        <div class="drawer-head">
          <img src="assets/brand/kkonnect-mark.png" alt="KKonnect" />
          <button type="button" class="drawer-close" aria-label="Close menu" (click)="hide()">
            <ion-icon name="close-outline" aria-hidden="true" />
          </button>
        </div>
        <p class="drawer-guest"><ion-icon name="person-circle-outline" aria-hidden="true" />You are browsing as a Guest.</p>
        <nav aria-label="Menu">
          @for (link of links; track link.path) {
            <a
              class="drawer-link"
              [class.login]="link.path === '/login'"
              [class.active]="isActive(link)"
              [attr.aria-current]="isActive(link) ? 'page' : null"
              [routerLink]="link.path"
              (click)="hide(false)"
            >
              <ion-icon [name]="link.icon" aria-hidden="true" />{{ link.label }}
            </a>
          }
        </nav>
        <a class="drawer-register" routerLink="/welcome" (click)="hide(false)">New buyer? Register with your Buyer Code</a>
      </aside>
    }
  `
})
export class GuestTopBarComponent {
  private router = inject(Router);
  private menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');
  private drawer = viewChild<ElementRef<HTMLElement>>('drawer');
  private url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects)
    ),
    { initialValue: this.router.url }
  );

  readonly links = LINKS;
  /** In the bar on wide screens: Login as Buyer has its own button there. */
  readonly barLinks = LINKS.filter((link) => link.path !== '/login');
  open = signal(false);

  constructor() {
    const sub = this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => this.open.set(false));
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  isActive(link: GuestLink) {
    const path = this.url().split(/[?#]/)[0];
    const within = (base: string) => path === base || path.startsWith(base + '/');
    return within(link.path) || (link.sections ?? []).some(within);
  }

  show() {
    this.open.set(true);
    setTimeout(() => this.drawer()?.nativeElement.querySelector<HTMLElement>('.drawer-link')?.focus());
  }

  /** Closes the menu; back to the menu button unless a link was chosen. */
  hide(refocus = true) {
    this.open.set(false);
    if (refocus) setTimeout(() => this.menuButton()?.nativeElement.focus());
  }

  /** Tab stays inside the open menu. */
  keepFocus(event: KeyboardEvent) {
    const items = Array.from(this.drawer()?.nativeElement.querySelectorAll<HTMLElement>('a, button') ?? []);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
