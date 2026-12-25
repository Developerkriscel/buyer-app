import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { IonContent, IonIcon, IonMenu, IonSplitPane, MenuController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  closeOutline,
  giftOutline,
  gridOutline,
  informationCircleOutline,
  logOutOutline,
  megaphoneOutline,
  menuOutline,
  peopleOutline,
  phonePortraitOutline,
  pricetagsOutline,
  speedometerOutline,
  starOutline
} from 'ionicons/icons';
import { AuthService } from '../../core/auth.service';
import { UpdateButtonComponent } from '../../components/update-button.component';
import { SECTIONS, canManage } from './content-sections';

/** Wider than this, the menu is a sidebar; up to it (tablets and phones), it slides in from the hamburger. */
const SIDEBAR_FROM = '(min-width: 901px)';

/**
 * The Admin Panel's frame: the menu and the open section. On a computer the menu is a sidebar; on tablets and
 * phones a blue bar with a hamburger button opens it as a drawer (Ionic's split pane and menu).
 */
@Component({
  selector: 'app-admin-layout',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet, IonContent, IonIcon, IonMenu, IonSplitPane, UpdateButtonComponent],
  template: `
    <ion-split-pane contentId="admin-main" [when]="sidebarFrom" (ionSplitPaneVisible)="sidebar.set($event.detail.visible)">
      <ion-menu
        id="admin-menu"
        class="admin-menu"
        menuId="admin-menu"
        contentId="admin-main"
        side="start"
        (ionDidOpen)="menuOpen.set(true)"
        (ionDidClose)="menuOpen.set(false)"
      >
        <ion-content class="admin-nav-content">
          <nav class="admin-nav" aria-label="Admin Panel">
            <div class="admin-brand">
              <span class="bc-logo-plate"><img src="assets/brand/kkonnect-logo.png" alt="KKonnect" /></span>
              <p>KKonnect Admin</p>
              @if (!sidebar()) {
                <button type="button" class="admin-menu-close" aria-label="Close menu" (click)="closeMenu()">
                  <ion-icon name="close-outline" aria-hidden="true" />
                </button>
              }
            </div>
            <div class="admin-links">
              <a routerLink="/admin/dashboard" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="closeMenu()">
                <ion-icon name="speedometer-outline" aria-hidden="true" />Dashboard
              </a>
              @if (sections().length) {
                <p class="admin-group" aria-hidden="true">App content</p>
                @for (section of sections(); track section.key) {
                  <a [routerLink]="'/admin/' + section.path" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="closeMenu()">
                    <ion-icon [name]="section.icon" aria-hidden="true" />{{ section.title }}
                  </a>
                }
              }
              <p class="admin-group" aria-hidden="true">More</p>
              <a routerLink="/admin/buyers" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="closeMenu()">
                <ion-icon name="people-outline" aria-hidden="true" />Buyers
              </a>
              <a routerLink="/admin/guest-users" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="closeMenu()">
                <ion-icon name="people-outline" aria-hidden="true" />Guest Users
              </a>
              @if (canManageReleases()) {
                <a routerLink="/admin/releases" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="closeMenu()">
                  <ion-icon name="cloud-download-outline" aria-hidden="true" />App Releases
                </a>
              }
              <a routerLink="/tabs/home" (click)="closeMenu()"><ion-icon name="phone-portrait-outline" aria-hidden="true" />Customer app</a>
              <button type="button" (click)="closeMenu(); auth.logout()"><ion-icon name="log-out-outline" aria-hidden="true" />Sign out</button>
              <div style="margin-top:12px;padding:0 4px">
                <app-update-button variant="pill" />
              </div>
            </div>
          </nav>
        </ion-content>
      </ion-menu>

      <div class="ion-page" id="admin-main">
        <!-- Tablets and phones: the blue bar with the hamburger. A computer has the sidebar instead. -->
        @if (!sidebar()) {
          <header class="admin-topbar">
            <button
              type="button"
              class="admin-menu-button"
              aria-label="Open menu"
              aria-controls="admin-menu"
              [attr.aria-expanded]="menuOpen()"
              (click)="openMenu()"
            >
              <span class="kk-hamburger" aria-hidden="true"><i></i><i></i><i></i></span>
            </button>
          </header>
        }
        <ion-content class="admin-main-content">
          <main class="admin-main">
            <router-outlet />
          </main>
        </ion-content>
      </div>
    </ion-split-pane>
  `,
  styles: [
    `
      /*
       * The blue picture behind Quick Access on Home (public/assets/banners/quick-access-bg.png), its darker right-hand
       * side showing, under a light navy tint so white text reads on its lightest parts (at least 4.5:1). Behind the
       * menu and the phone bar; the gradient shows while the picture loads.
       */
      .admin-nav-content,
      .admin-topbar {
        --admin-blue:
          linear-gradient(rgba(15, 23, 42, 0.36), rgba(15, 23, 42, 0.36)),
          url('/assets/banners/quick-access-bg.png') right center / cover no-repeat,
          linear-gradient(160deg, #1e40af 0%, #2563eb 55%, #38bdf8 100%);
      }

      /* A wide bar shows a lighter band of the picture: a little more tint, so its title still reads. */
      .admin-topbar {
        --admin-blue:
          linear-gradient(rgba(15, 23, 42, 0.46), rgba(15, 23, 42, 0.46)),
          url('/assets/banners/quick-access-bg.png') right center / cover no-repeat,
          linear-gradient(160deg, #1e40af 0%, #2563eb 55%, #38bdf8 100%);
      }

      /* The sidebar is 240px wide on a computer; the drawer a little wider, up to most of a phone's width. */
      ion-split-pane {
        --side-width: 240px;
        --side-min-width: 240px;
        --side-max-width: 240px;
        --border: 0;
      }

      ion-menu.admin-menu {
        --width: 280px;
        --max-width: 85vw;
      }

      .admin-nav-content {
        --background: var(--admin-blue);
        --color: #fff;
      }

      .admin-nav {
        min-height: 100%;
        padding: 16px 10px 24px;
        background: transparent;
      }

      .admin-brand {
        position: relative;
        padding: 8px 12px 12px;
      }

      .admin-brand p {
        margin: 8px 0 0;
        color: #fff;
        font-weight: 700;
        text-shadow: 0 1px 3px rgba(15, 23, 42, 0.35);
      }

      .admin-menu-close {
        position: absolute;
        top: 0;
        right: 0;
        display: grid;
        width: 40px;
        height: 40px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 12px;
        background: rgba(15, 23, 42, 0.35);
        color: #fff;
        cursor: pointer;
        font-size: 24px;
      }

      .admin-links {
        display: grid;
        gap: 2px;
      }

      .admin-group {
        margin: 14px 12px 4px;
        color: rgba(255, 255, 255, 0.85);
        font-size: var(--bc-fs-xs);
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
      }

      .admin-links a,
      .admin-links button {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        padding: 10px 12px;
        border: 0;
        border-radius: 10px;
        background: transparent;
        color: #fff;
        cursor: pointer;
        font: inherit;
        font-size: var(--bc-fs-md);
        font-weight: 600;
        text-align: left;
        text-decoration: none;
        text-shadow: 0 1px 2px rgba(15, 23, 42, 0.35);
      }

      .admin-links ion-icon {
        flex: none;
        font-size: 18px;
      }

      /* On the blue: hover a light glass, the open page a white pill. */
      .admin-links a:hover,
      .admin-links button:hover {
        background: rgba(255, 255, 255, 0.2);
        color: #fff;
      }

      .admin-links a.active,
      .admin-links a.active:hover {
        background: #fff;
        box-shadow: 0 4px 12px rgba(15, 23, 42, 0.18);
        color: #1d4ed8;
        text-shadow: none;
      }

      /* A navy and white ring: shows on the blue and on the white pill. */
      .admin-links a:focus-visible,
      .admin-links button:focus-visible,
      .admin-menu-close:focus-visible,
      .admin-menu-button:focus-visible {
        outline: 2px solid transparent;
        box-shadow:
          inset 0 0 0 2px #0f172a,
          inset 0 0 0 4px #fff;
      }

      /* Tablets and phones: the blue bar above the open section. */
      .admin-topbar {
        display: flex;
        flex: none;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        padding-top: calc(10px + env(safe-area-inset-top, 0px));
        background: var(--admin-blue);
        color: #fff;
      }

      .admin-topbar p {
        min-width: 0;
        margin: 0;
        overflow: hidden;
        font-weight: 700;
        text-overflow: ellipsis;
        text-shadow: 0 1px 3px rgba(15, 23, 42, 0.35);
        white-space: nowrap;
      }

      .admin-topbar .bc-logo-plate {
        flex: none;
        padding: 0;
        border-radius: 0;
        background: transparent;
        box-shadow: none;
      }

      .admin-topbar .bc-logo-plate img {
        width: 40px;
      }

      .admin-menu-button {
        display: grid;
        flex: none;
        width: 44px;
        height: 44px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 12px;
        background: rgba(15, 23, 42, 0.35);
        color: #fff;
        cursor: pointer;
        font-size: 26px;
      }

      .admin-menu-button:active,
      .admin-menu-close:active {
        background: rgba(15, 23, 42, 0.5);
      }

      .admin-main-content {
        --background: #f1f5f9;
      }

      .admin-main {
        min-width: 0;
        padding: 20px;
      }

      @media (max-width: 900px) {
        .admin-main {
          padding: 14px 12px 24px;
        }
      }
    `
  ]
})
export class AdminLayoutPage {
  auth = inject(AuthService);
  private menu = inject(MenuController);
  readonly sidebarFrom = SIDEBAR_FROM;
  /** The menu is a sidebar (a computer); otherwise it is the drawer behind the hamburger. */
  sidebar = signal(typeof matchMedia === 'function' ? matchMedia(SIDEBAR_FROM).matches : true);
  /** The drawer is open. */
  menuOpen = signal(false);
  /** The content sections this staff member may manage. */
  sections = computed(() => SECTIONS.filter((s) => canManage(s, this.auth.user()?.permissions)));
  /** Whether this staff member may publish/manage app releases. */
  canManageReleases = computed(() => {
    const perms = this.auth.user()?.permissions || [];
    return perms.includes('*') || perms.includes('releases');
  });

  constructor() {
    addIcons({
      closeOutline,
      giftOutline,
      gridOutline,
      informationCircleOutline,
      logOutOutline,
      megaphoneOutline,
      menuOutline,
      peopleOutline,
      phonePortraitOutline,
      pricetagsOutline,
      speedometerOutline,
      starOutline
    });
  }

  async openMenu() {
    await this.menu.open('admin-menu');
  }

  /** After choosing a link in the drawer. A sidebar has nothing to close. */
  async closeMenu() {
    if (!this.sidebar()) await this.menu.close('admin-menu');
  }
}
