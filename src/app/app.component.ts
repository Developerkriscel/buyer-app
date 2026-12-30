import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { filter, map } from 'rxjs';
import { BottomNavComponent, type NavItem } from './components/bottom-nav.component';
import { GuestTopBarComponent } from './components/guest-top-bar.component';
import { TopBarComponent } from './components/top-bar.component';
import { UpdateModalComponent } from './components/update-modal.component';
import { PwaInstallBannerComponent } from './components/pwa-install-banner.component';
import { AuthService } from './core/auth.service';
import { UpdateService } from './core/update.service';
import { addIcons } from 'ionicons';
import {
  homeOutline,
  appsOutline,
  snowOutline,
  cameraOutline,
  imagesOutline,
  sendOutline,
  home,
  cube,
  boat,
  sparkles,
  storefront,
  person,
  informationCircleOutline,
  removeOutline,
  trashOutline,
  bagCheckOutline,
  locationOutline,
  carOutline,
  closeCircleOutline,
  closeCircle,
  leaf,
  headset,
  call,
  mail,
  chatbubbles,
  chatbubbleEllipsesOutline,
  attachOutline,
  closeOutline,
  triangleOutline,
  discOutline,
  layersOutline,
  ellipseOutline,
  pintOutline,
  flaskOutline,
  menuOutline,
  location,
  chevronDownOutline,
  heartOutline,
  personCircleOutline,
  arrowForwardOutline,
  bagHandleOutline,
  shirtOutline,
  pricetagOutline,
  gridOutline,
  personOutline,
  notificationsOutline,
  searchOutline,
  receiptOutline,
  cubeOutline,
  chatbubblesOutline,
  alertCircleOutline,
  megaphoneOutline,
  pricetagsOutline,
  sparklesOutline,
  logOutOutline,
  lockClosedOutline,
  helpCircleOutline,
  chevronForwardOutline,
  arrowBackOutline,
  mailOutline,
  logoWhatsapp,
  storefrontOutline,
  cardOutline,
  timeOutline,
  calendarOutline,
  boatOutline,
  navigateOutline,
  ribbonOutline,
  checkmarkCircleOutline,
  checkmarkOutline,
  addOutline,
  downloadOutline,
  shareOutline,
  settingsOutline,
  flashOutline,
  restaurantOutline,
  nutritionOutline,
  basketOutline,
  pizzaOutline,
  cafeOutline,
  iceCreamOutline,
  leafOutline,
  flameOutline,
  giftOutline,
  fastFoodOutline,
  waterOutline,
  flowerOutline,
  eyeOutline,
  eyeOffOutline,
  headsetOutline,
  copyOutline,
  createOutline,
  idCardOutline,
  keyOutline,
  fingerPrintOutline,
  optionsOutline,
  laptopOutline,
  phonePortraitOutline,
  documentTextOutline,
  shieldCheckmarkOutline,
  serverOutline,
  keypadOutline,
  statsChartOutline,
  logInOutline,
  informationCircle,
  arrowUpCircleOutline,
  cloudDownloadOutline,
  warningOutline,
  checkmarkCircle,
  openOutline,
  rocketOutline,
  refreshOutline,
  arrowUndoOutline
} from 'ionicons/icons';

/** Pages without the top and bottom bars. */
const NO_CHROME = ['/welcome', '/login', '/register', '/forgot', '/admin'];

/** The guest pages' bottom bar; Login as Buyer and Profile are in the guest top bar's menu. */
const GUEST_NAV: NavItem[] = [
  { key: 'home', label: 'Home', icon: 'home', path: '/guest/home', sections: [] },
  { key: 'catalog', label: 'Catalog', icon: 'storefront', path: '/guest/catalog', sections: ['/guest/product'] },
  { key: 'featured', label: 'Featured', icon: 'sparkles', path: '/guest/featured', sections: [] },
  { key: 'about', label: 'About Us', icon: 'information-circle', path: '/guest/about', sections: [] },
  { key: 'support', label: 'Support', icon: 'headset', path: '/guest/support', sections: [] }
];

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [IonApp, IonRouterOutlet, TopBarComponent, GuestTopBarComponent, BottomNavComponent, UpdateModalComponent, PwaInstallBannerComponent],
  styles: [
    `
      ion-app {
        --bc-top-bar-height: calc(var(--ion-safe-area-top, 0px) + 60px);
        --bc-bottom-nav-space: calc(var(--ion-safe-area-bottom, 0px) + 74px);
      }
      /*
       * Buyer pages sit between the top bar and the bottom bar, which already cover the status bar and
       * the phone's gesture area.
       */
      ion-router-outlet.buyer-chrome {
        top: var(--bc-top-bar-height);
        bottom: var(--bc-bottom-nav-space);
        --ion-safe-area-top: 0px;
        --ion-safe-area-bottom: 0px;
      }
      /* Desktop guests have the pages in the top bar, so no bottom bar. */
      @media (min-width: 1024px) {
        ion-router-outlet.guest-chrome {
          bottom: 0;
        }
        .guest-nav {
          display: none;
        }
      }
    `
  ],
  template: `
    <ion-app>
      @if (showChrome()) {
        <app-top-bar />
      } @else if (showGuestChrome()) {
        <app-guest-top-bar />
      }
      <ion-router-outlet [class.buyer-chrome]="showChrome() || showGuestChrome()" [class.guest-chrome]="showGuestChrome()"></ion-router-outlet>
      @if (showChrome()) {
        <app-bottom-nav />
      } @else if (showGuestChrome()) {
        <app-bottom-nav class="guest-nav" [items]="guestNav" />
      }
      <app-pwa-install-banner [hasBottomNav]="showChrome() || showGuestChrome()" />
      <app-update-modal />
    </ion-app>
  `
})
export class AppComponent {
  private auth = inject(AuthService);
  private router = inject(Router);
  private updates = inject(UpdateService);
  private url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects)
    ),
    { initialValue: this.router.url }
  );
  /** Every signed-in buyer page has the top and bottom bars; sign-in pages and the staff area do not. */
  showChrome = computed(() => this.auth.isBuyer() && !NO_CHROME.some((prefix) => this.url().startsWith(prefix)));
  /** Guest pages (Continue as Guest) have their own top bar, with Login as Buyer, and bottom bar. */
  showGuestChrome = computed(() => !this.auth.token() && this.url().startsWith('/guest') && !this.url().startsWith('/guest/register') && !this.url().startsWith('/guest/login'));
  readonly guestNav = GUEST_NAV;

  constructor() {
    addIcons({
      homeOutline,
      appsOutline,
      snowOutline,
      cameraOutline,
      imagesOutline,
      sendOutline,
      home,
      cube,
      boat,
      sparkles,
      storefront,
      person,
      informationCircleOutline,
      removeOutline,
      trashOutline,
      bagCheckOutline,
      locationOutline,
      carOutline,
      closeCircleOutline,
      closeCircle,
      leaf,
      headset,
      call,
      mail,
      logoWhatsapp,
      chatbubbles,
      chatbubbleEllipsesOutline,
      attachOutline,
      closeOutline,
      triangleOutline,
      discOutline,
      layersOutline,
      ellipseOutline,
      pintOutline,
      flaskOutline,
      menuOutline,
      location,
      chevronDownOutline,
      heartOutline,
      personCircleOutline,
      arrowForwardOutline,
      bagHandleOutline,
      shirtOutline,
      pricetagOutline,
      gridOutline,
      personOutline,
      notificationsOutline,
      searchOutline,
      receiptOutline,
      cubeOutline,
      chatbubblesOutline,
      alertCircleOutline,
      megaphoneOutline,
      pricetagsOutline,
      sparklesOutline,
      logOutOutline,
      lockClosedOutline,
      helpCircleOutline,
      chevronForwardOutline,
      arrowBackOutline,
      mailOutline,
      storefrontOutline,
      cardOutline,
      timeOutline,
      calendarOutline,
      boatOutline,
      navigateOutline,
      ribbonOutline,
      checkmarkCircleOutline,
      checkmarkOutline,
      addOutline,
      downloadOutline,
      shareOutline,
      settingsOutline,
      flashOutline,
      restaurantOutline,
      nutritionOutline,
      basketOutline,
      pizzaOutline,
      cafeOutline,
      iceCreamOutline,
      leafOutline,
      flameOutline,
      giftOutline,
      fastFoodOutline,
      waterOutline,
      flowerOutline,
      eyeOutline,
      eyeOffOutline,
      headsetOutline,
      copyOutline,
      createOutline,
      idCardOutline,
      keyOutline,
      fingerPrintOutline,
      optionsOutline,
      laptopOutline,
      phonePortraitOutline,
      documentTextOutline,
      shieldCheckmarkOutline,
      serverOutline,
      keypadOutline,
      statsChartOutline,
      logInOutline,
      informationCircle,
      arrowUpCircleOutline,
      cloudDownloadOutline,
      warningOutline,
      checkmarkCircle,
      openOutline,
      rocketOutline,
      refreshOutline,
      arrowUndoOutline
    });
    void this.updates.initialize();
  }
}
