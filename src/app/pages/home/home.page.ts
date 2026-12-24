import { Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonMenu, IonRefresher, IonRefresherContent, IonSearchbar, MenuController } from '@ionic/angular';
import { FilterTabsComponent, allProductsLabel } from '../../components/filter-tabs.component';
import { PhotoEnquiryButtonComponent } from '../../components/photo-enquiry-button.component';
import { AboutContentComponent } from '../../components/content/about-content.component';
import { ContentLinkDirective } from '../../components/content/content-link.directive';
import { OfferCardComponent } from '../../components/content/offer-card.component';
import { ApiService, type HomeContent, type PublicBrand } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { UpdateService } from '../../core/update.service';
import { UpdateButtonComponent } from '../../components/update-button.component';
import { categoryIcon } from '../../core/category-icons';
import { parseApiDate } from '../../core/format';
import { mediaUrl } from '../../core/media-url';

interface Category {
  id: number;
  name: string;
  parent_id: number | null;
  description?: string | null;
  /** Banner shown above the category's products. */
  image_url?: string | null;
}

interface Product {
  id: number;
  name: string;
  sku: string;
  price: number;
  mrp?: number;
  category_id: number;
  subcategory_id?: number | null;
  image_url?: string | null;
  availability?: string;
  featured?: number;
  /** Featured on Home with its price (Admin Panel > Featured Products). */
  show_price?: boolean;
}

interface HomeDashboard {
  stats?: {
    outstanding?: number;
    unread?: number;
    invoices?: number;
    orders?: number;
  };
  banners?: Campaign[];
  sales?: Campaign[];
  offers?: Offer[];
}

interface Campaign {
  id: number;
  title?: string;
  subtitle?: string;
  kind?: string;
  starts_at?: string;
  ends_at?: string;
}

interface Offer {
  id: number;
  title?: string;
  description?: string;
  discount_type?: string;
  discount_value?: number;
  coupon_code?: string;
}

/** One card in the Promotions carousel: a promotion from the Admin Panel. */
interface PromoSlide {
  key: string;
  tone: 'blue' | 'indigo' | 'emerald' | 'ocean';
  /** The picture on the right: the promotion's own photo, shopping cards, or a start-date calendar. */
  art: 'photo' | 'cards' | 'calendar';
  image?: string | null;
  kicker: string;
  title: string;
  subtitle: string;
  cta: string;
  /** Where the card goes (a page of the app or a web address); without one, the sale's page. */
  link: string | null;
  fallback: string;
  month?: string;
  day?: string;
}

/** How long a promotion stays before the carousel moves on, and how long it waits after the buyer swipes. */
const PROMO_INTERVAL_MS = 5000;
const PROMO_PAUSE_MS = 9000;

/** Labels for campaign kinds set by the admin. */
const CAMPAIGN_KINDS: Record<string, string> = {
  seasonal: 'Seasonal sale',
  flash: 'Flash sale',
  clearance: 'Clearance',
  festival: 'Festive sale',
  upcoming: 'Coming soon'
};

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [
    RouterLink,
    IonContent,
    IonIcon,
    IonMenu,
    IonRefresher,
    IonRefresherContent,
    IonSearchbar,
    PhotoEnquiryButtonComponent,
    AboutContentComponent,
    ContentLinkDirective,
    OfferCardComponent,
    FilterTabsComponent,
    UpdateButtonComponent
  ],
  // The tiles, promotion card and product card are shared with the Admin Panel's preview; home.page.scss comes last.
  styleUrls: ['./home-tiles.scss', './home-promo.scss', './home-product.scss', './home.page.scss'],
  template: `
    <ion-menu class="buyer-menu" menuId="buyer-menu" contentId="home-menu-content" side="start">
      <div class="drawer-header">
        <div class="drawer-brand">
          <img class="drawer-logo" src="assets/brand/kkonnect-logo.png" alt="KKonnect" />
          <small>KKonnect · Shopping for your business</small>
        </div>
        <div class="drawer-buyer">
          <span class="buyer-avatar">{{ buyerInitials }}</span>
          <span><strong>{{ buyerName }}</strong><small>{{ buyerCode }}</small></span>
        </div>
      </div>
      <ion-content class="drawer-content">
        <nav class="drawer-nav" aria-label="Main menu">
          <span class="drawer-heading">SHOP</span>
          <a class="drawer-link" routerLink="/tabs/home" (click)="closeMenu()"><ion-icon name="home-outline" />Home</a>
          <a class="drawer-link" routerLink="/tabs/catalog" (click)="closeMenu()"><ion-icon name="storefront-outline" />Product</a>
          <a class="drawer-link drawer-link-featured" routerLink="/tabs/offers" (click)="closeMenu()"><ion-icon name="sparkles-outline" /><span>Exclusive offers</span></a>

          <span class="drawer-heading">ORDERS & SUPPORT</span>
         
          <a class="drawer-link" routerLink="/invoices" (click)="closeMenu()"><ion-icon name="receipt-outline" />Invoices and payments</a>
          <a class="drawer-link" routerLink="/enquiries" (click)="closeMenu()"><ion-icon name="chatbubbles-outline" />Enquiries</a>
          <a class="drawer-link" routerLink="/complaints" (click)="closeMenu()"><ion-icon name="alert-circle-outline" />Complaints</a>
          <a class="drawer-link" routerLink="/notifications" (click)="closeMenu()"><ion-icon name="notifications-outline" />Notifications</a>

          <span class="drawer-heading">INSIGHTS</span>
          <a class="drawer-link" routerLink="/analytics" (click)="closeMenu()"><ion-icon name="stats-chart-outline" />Analytics</a>

          <span class="drawer-heading">ACCOUNT</span>
          <a class="drawer-link" routerLink="/tabs/profile" (click)="closeMenu()"><ion-icon name="person-outline" />Profile</a>
          <a class="drawer-link" routerLink="/account" (click)="closeMenu()"><ion-icon name="card-outline" />Account details</a>
          <a class="drawer-link" routerLink="/help" (click)="closeMenu()"><ion-icon name="help-circle-outline" />Help & support</a>
          <button class="drawer-link drawer-logout" type="button" (click)="auth.logout()"><ion-icon name="log-out-outline" />Log out</button>
        </nav>
      </ion-content>
    </ion-menu>

    <ion-content id="home-menu-content" class="shop-home">
      <ion-refresher slot="fixed" (ionRefresh)="load($event)">
        <ion-refresher-content />
      </ion-refresher>

      <div class="home-shell">
        <!-- The delivery address and shortcuts are in the app's top bar, above every page. -->
        <header class="shop-header">
          <div class="search-row">
            <button class="header-action menu-trigger" type="button" aria-label="Open menu" (click)="openMenu()">
              <ion-icon name="menu-outline" />
            </button>
            <!-- One white bar: the search field, and the camera to enquire with a photo. -->
            <div class="search-box">
              <ion-searchbar
                class="shop-search"
                placeholder="Search products"
                [debounce]="200"
                (ionInput)="onSearch($event)"
              />
              <app-photo-enquiry-button />
            </div>
          </div>
        </header>

        <main class="home-content">
          @if (updates.hasUpdateBadge()) {
            <div style="margin-bottom:12px">
              <app-update-button variant="card" />
            </div>
          }
          @if (error()) {
            <p class="load-error">{{ error() }}</p>
          }

         

          <!-- About us (Admin Panel > About Us), above the categories: heading, text, photos and highlights. -->
          @if (content()?.about; as about) {
            @if (about.blocks.length) {
              <app-about-content [heading]="about.heading" [blocks]="about.blocks" />
            }
          }

          <section class="department-section">
            <div class="section-heading">
              <div>
               
                <h2>Categories</h2>
              </div>
              <a routerLink="/tabs/catalog">VIEW ALL <ion-icon name="arrow-forward-outline" /></a>
            </div>
            @if (parentCategories().length) {
              <div class="department-grid">
                <button
                  type="button"
                  class="department-card page-start"
                  [class.selected]="showAll()"
                  [style.grid-row]="categoryTileRow(0)"
                  [style.grid-column]="categoryTileColumn(0)"
                  (click)="selectAll()"
                >
                  <span class="department-art tone-blue">
                    <ion-icon name="apps-outline" />
                  </span>
                  <span class="department-name">All</span>
                </button>
                <!-- The "All" tile is the first tile, so the departments start at tile 1. -->
                @for (category of parentCategories(); track category.id; let i = $index) {
                  <button
                    type="button"
                    class="department-card"
                    [class.selected]="isCategoryActive(category)"
                    [class.page-start]="(i + 1) % 2 === 0"
                    [style.grid-row]="categoryTileRow(i + 1)"
                    [style.grid-column]="categoryTileColumn(i + 1)"
                    (click)="selectCategory(category.id)"
                  >
                    @if (mediaUrl(category.image_url); as picture) {
                      <span class="department-art brand-photo"><img [src]="picture" alt="" loading="lazy" decoding="async" /></span>
                    } @else {
                      <span class="department-art" [class]="categoryTone(category.name)">
                        <ion-icon [name]="categoryIcon(category.name)" />
                      </span>
                    }
                    <span class="department-name">{{ category.name }}</span>
                  </button>
                }
              </div>
            } @else {
              <p class="empty-note">Categories will appear here once they are added.</p>
            }
          </section>

          <!-- Our brands (Admin Panel > Brands), in round tiles like the categories above (pages of four). Each opens the catalog on that brand. -->
          @if (brands().length) {
            <section class="department-section brand-section" aria-labelledby="brands-title">
              <div class="section-heading">
                <div>
                  <h2 id="brands-title">Our Brands</h2>
                </div>
                <a routerLink="/tabs/catalog">VIEW ALL <ion-icon name="arrow-forward-outline" /></a>
              </div>
              <div class="department-grid">
                @for (brand of brands(); track brand.id; let i = $index) {
                  <a
                    class="department-card brand-card"
                    [class.page-start]="i % 2 === 0"
                    [style.grid-row]="categoryTileRow(i)"
                    [style.grid-column]="categoryTileColumn(i)"
                    routerLink="/tabs/catalog"
                    [queryParams]="{ brand: brand.name }"
                    [attr.aria-label]="brand.name + ' products'"
                  >
                    @if (mediaUrl(brand.logoUrl); as logo) {
                      <span class="department-art brand-photo"><img [src]="logo" alt="" loading="lazy" decoding="async" /></span>
                    } @else {
                      <span class="department-art" [class]="categoryTone(brand.name)"><ion-icon [name]="brand.icon" aria-hidden="true" /></span>
                    }
                    <span class="department-name brand-name">{{ brand.name }}</span>
                  </a>
                }
              </div>
            </section>
          }

          <!-- Quick Access: six shortcuts. Each whole card opens its page; Back returns here. -->
          <section class="quick-section" aria-labelledby="quick-title">
            <div class="section-heading">
              <div>
                <h2 id="quick-title">Quick Access</h2>
              </div>
            </div>
            <nav class="quick-grid" aria-labelledby="quick-title">
              @for (link of quickLinks; track link.path) {
                <a class="quick-card" [routerLink]="link.path">
                  <span [class]="'quick-icon quick-' + link.tone"><ion-icon [name]="link.icon" aria-hidden="true" /></span>
                  <span class="quick-label">{{ link.label }}</span>
                </a>
              }
            </nav>
          </section>

          <!-- Promotions (Admin Panel > Promotions): the ones switched on and within their dates. -->
          @if (promoSlides().length) {
          <section class="promo-section" aria-label="Promotions">
            <div class="promo-eyebrow">
              <span>PROMOTIONS</span>
              <span class="live-pill"><i></i> LIVE PICKS</span>
            </div>
            <div
              #promoTrack
              class="promo-track"
              aria-roledescription="carousel"
              (scroll)="onPromoScroll()"
              (pointerdown)="pausePromos()"
              (touchstart)="pausePromos()"
            >
              @for (slide of promoSlides(); track slide.key; let i = $index) {
                <a
                  class="promo-card"
                  [attr.data-tone]="slide.tone"
                  [appContentLink]="slide.link"
                  [fallback]="slide.fallback"
                  role="group"
                  aria-roledescription="slide"
                  [attr.aria-label]="(i + 1) + ' of ' + promoSlides().length + ': ' + slide.title"
                >
                  <div class="promo-copy">
                    <p class="promo-kicker">{{ slide.kicker }}</p>
                    <h2>{{ slide.title }}</h2>
                    @if (slide.subtitle) {
                      <p class="promo-subtitle">{{ slide.subtitle }}</p>
                    }
                    <span class="promo-cta">{{ slide.cta }} <ion-icon name="arrow-forward-outline" /></span>
                  </div>
                  <div class="promo-art" [class.has-photo]="slide.art === 'photo'" aria-hidden="true">
                    @if (slide.art === 'photo') {
                      <img [src]="slide.image" alt="" loading="lazy" decoding="async" />
                    } @else {
                    <div class="art-orbit orbit-one"></div>
                    <div class="art-orbit orbit-two"></div>
                    @switch (slide.art) {
                      @case ('calendar') {
                        <div class="art-calendar">
                          <span class="cal-month">{{ slide.month }}</span>
                          <b class="cal-day">{{ slide.day }}</b>
                          <span class="cal-note">STARTS</span>
                        </div>
                        <span class="art-sticker">EARLY<br />ACCESS</span>
                      }
                      @default {
                        <div class="art-card card-back"><ion-icon name="bag-handle-outline" /></div>
                        <div class="art-card card-front">
                          <span>BC</span>
                          <ion-icon name="sparkles-outline" />
                        </div>
                        <span class="art-sticker">FRESH<br />PICKS</span>
                      }
                    }
                    }
                  </div>
                </a>
              }
            </div>
            @if (promoSlides().length > 1) {
              <div class="carousel-dots">
                @for (slide of promoSlides(); track slide.key; let i = $index) {
                  <button
                    type="button"
                    [class.selected]="i === promoIndex()"
                    [attr.aria-label]="'Show promotion ' + (i + 1)"
                    [attr.aria-current]="i === promoIndex() ? 'true' : null"
                    (click)="showPromo(i, true)"
                  ></button>
                }
              </div>
            }
          </section>

          }

          <!-- Featured products (Admin Panel > Featured Products), or the products of a category or search. -->
          <section #productsSection class="products-section">
            <div class="section-heading">
              <div>
                <span class="section-eyebrow">PICKS FOR YOUR STORE</span>
                <h2>{{ productHeading() }}</h2>
                @if (selectedCategory()?.description; as description) {
                  <p class="category-description">{{ description }}</p>
                }
              </div>
              <a routerLink="/tabs/catalog">SHOP ALL <ion-icon name="arrow-forward-outline" /></a>
            </div>
            @if (selectedCategory(); as category) {
              @if (mediaUrl(category.image_url); as banner) {
                <img class="category-banner" [src]="banner" [alt]="category.name" />
              }
            }
            <!-- A chosen tile: "All Frozen Products" (always), then the brands sold in Frozen. Each tab narrows the products below. -->
            @if (showAll() || selectedCategory()) {
              <app-filter-tabs
                class="inline brand-tabs"
                [items]="tileBrands()"
                [selectedId]="selectedBrandId()"
                [allLabel]="allProductsLabel(selectedCategory()?.name)"
                [label]="(selectedCategory()?.name || 'Product') + ' brands'"
                (picked)="selectBrand($event)"
              />
            }
            <div class="product-row">
              @for (product of visibleProducts(); track product.id) {
                <a class="shop-product" [routerLink]="['/product', product.id]">
                  <div class="product-art" [class]="productTone(product.id)" [class.has-product-image]="!!productImageFor(product)">
                    <span class="product-tag">{{ product.availability || 'IN DEMAND' }}</span>
                    @if (productImageFor(product); as image) {
                      <img class="product-photo" [src]="image" [alt]="product.name" (error)="markProductImageBroken(product.id)" />
                    } @else {
                      <ion-icon [name]="productIcon(product)" />
                      <span class="product-initials">{{ initials(product.name) }}</span>
                    }
                  </div>
                  <div class="product-info">
                    <strong>{{ product.name }}</strong>
                    @if (product.show_price && product.price) {
                      <span class="product-price">₹{{ money(product.price) }}</span>
                    }
                  </div>
                </a>
              } @empty {
                <p class="empty-note">{{ isFiltering() ? 'No products match this selection.' : 'No featured products yet.' }}</p>
              }
            </div>
          </section>

       

          <section class="account-strip">
            <div class="account-icon"><ion-icon name="receipt-outline" /></div>
            <div>
              <span class="section-eyebrow">ACCOUNT SNAPSHOT</span>
              <strong>{{ dashboard()?.stats?.orders || 0 }} orders · {{ dashboard()?.stats?.invoices || 0 }} invoices</strong>
            </div>
            <a routerLink="/invoices" aria-label="View invoices"><ion-icon name="chevron-forward-outline" /></a>
          </section>
        </main>
      </div>
    </ion-content>
  `
})
export class HomePage {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private menuController = inject(MenuController);
  updates = inject(UpdateService);

  /** Quick Access cards, in order. Every icon is registered in app.component.ts. */
  readonly quickLinks = [
    { label: 'Total Containers', path: '/containers', icon: 'boat-outline', tone: 'blue' },
    { label: 'Orders', path: '/orders', icon: 'cube-outline', tone: 'indigo' },
    { label: 'Order Updates', path: '/order-updates', icon: 'time-outline', tone: 'amber' },
    { label: 'Shipment', path: '/shipments', icon: 'navigate-outline', tone: 'cyan' },
    { label: 'Documents', path: '/documents', icon: 'document-text-outline', tone: 'green' },
    { label: 'Complaints', path: '/complaints', icon: 'alert-circle-outline', tone: 'rose' }
  ];

  dashboard = signal<HomeDashboard | null>(null);
  /** About us, brands, promotions, featured products and exclusive offers, as managed in the Admin Panel. */
  content = signal<HomeContent | null>(null);
  brands = computed(() => this.content()?.brands ?? []);
  offers = computed(() => this.content()?.offers ?? []);
  categories = signal<Category[]>([]);
  products = signal<Product[]>([]);
  private brokenProductImages = signal(new Set<number>());
  error = signal('');
  searchQuery = signal('');
  selectedCategoryId = signal<number | null>(null);
  /** The "All" tile: every product instead of only the featured ones. */
  showAll = signal(false);
  /** A brand tab under the chosen tile; null: "All … Products". */
  selectedBrandId = signal<number | null>(null);
  /** Only the latest choice may fill the products, when taps come faster than the answers. */
  private productsRequest = 0;
  promoIndex = signal(0);
  private promoTrack = viewChild<ElementRef<HTMLElement>>('promoTrack');
  private productsSection = viewChild<ElementRef<HTMLElement>>('productsSection');
  private promoTimer: ReturnType<typeof setInterval> | null = null;
  private promoPausedUntil = 0;

  parentCategories = computed(() => this.categories().filter((category) => category.parent_id === null));
  selectedCategory = computed(() => this.categories().find((item) => item.id === this.selectedCategoryId()) || null);
  /** The brand tabs of the chosen tile: every brand under "All", the brands sold in a category under that category. */
  tileBrands = computed(() => {
    const category = this.selectedCategory();
    if (!category && !this.showAll()) return [];
    return this.brands().filter((brand) => !category || brand.departments.includes(category.name));
  });
  visibleProducts = computed(() => {
    const categoryId = this.selectedCategoryId();
    const categories = this.categories();
    const matchingIds = categoryId === null
      ? null
      : new Set([categoryId, ...categories.filter((item) => item.parent_id === categoryId).map((item) => item.id)]);
    const query = this.searchQuery().trim().toLowerCase();
    // Nothing chosen: the featured products, in the Admin Panel's order.
    if (!this.isFiltering()) {
      return (this.content()?.featured ?? []).slice(0, 8).map(
        (p): Product => ({ ...p, price: p.price ?? 0, mrp: p.mrp ?? undefined, image_url: p.image_url, availability: p.availability ?? undefined, featured: 1 })
      );
    }
    return this.products()
      .filter((product) => !matchingIds || matchingIds.has(product.category_id) || matchingIds.has(product.subcategory_id ?? -1))
      .filter((product) => !query || `${product.name} ${product.sku}`.toLowerCase().includes(query))
      .slice(0, this.showAll() ? 20 : 8);
  });
  isFiltering = computed(() => this.showAll() || this.selectedCategoryId() !== null || this.searchQuery().trim() !== '');
  productHeading = computed(() => {
    if (this.searchQuery().trim()) return 'Search results';
    if (this.showAll()) return 'All products';
    return this.selectedCategory()?.name || 'Featured products';
  });

  get buyerName() {
    return this.auth.user()?.buyer?.name || this.auth.user()?.email || 'Buyer';
  }

  get buyerCode() {
    return this.auth.user()?.buyer?.buyerCode || 'Buyer account';
  }

  get buyerInitials() {
    return this.buyerName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  }

  constructor() {
    void this.load();
    inject(DestroyRef).onDestroy(() => this.stopPromos());
  }

  async openMenu() {
    await this.menuController.open('buyer-menu');
  }

  async closeMenu() {
    await this.menuController.close('buyer-menu');
  }

  /** Promotions carousel: the promotions running today, in the Admin Panel's order. */
  promoSlides = computed<PromoSlide[]>(() =>
    (this.content()?.promotions ?? []).map((promotion, index): PromoSlide => {
      const start = parseApiDate(promotion.startsAt);
      const upcoming = promotion.kind === 'upcoming';
      const image = mediaUrl(promotion.imageUrl);
      return {
        key: `promotion-${promotion.id}`,
        tone: upcoming ? 'indigo' : index % 3 === 2 ? 'ocean' : 'blue',
        art: image ? 'photo' : upcoming ? 'calendar' : 'cards',
        image,
        kicker: CAMPAIGN_KINDS[promotion.kind] || promotion.kind || 'This week',
        title: promotion.title,
        subtitle: promotion.description,
        cta: (promotion.buttonText || '').trim() || (upcoming ? 'PREVIEW' : 'VIEW SALE'),
        link: promotion.linkUrl,
        fallback: `/sales/${promotion.id}`,
        month: start?.toLocaleString('en-IN', { month: 'short' }).toUpperCase(),
        day: start ? String(start.getDate()) : undefined
      };
    })
  );

  // Ionic keeps the Home tab alive in the background: move the carousel only while it is on screen.
  ionViewDidEnter() {
    this.startPromos();
  }

  ionViewWillLeave() {
    this.stopPromos();
  }

  private startPromos() {
    this.stopPromos();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.promoTimer = setInterval(() => {
      const count = this.promoSlides().length;
      if (count < 2 || document.hidden || Date.now() < this.promoPausedUntil) return;
      this.showPromo((this.promoIndex() + 1) % count);
    }, PROMO_INTERVAL_MS);
  }

  private stopPromos() {
    if (this.promoTimer) clearInterval(this.promoTimer);
    this.promoTimer = null;
  }

  /** The buyer is swiping or tapping: hold the carousel where they put it for a while. */
  pausePromos() {
    this.promoPausedUntil = Date.now() + PROMO_PAUSE_MS;
  }

  showPromo(index: number, byUser = false) {
    if (byUser) this.pausePromos();
    const track = this.promoTrack()?.nativeElement;
    const slide = track?.children[index] as HTMLElement | undefined;
    if (!track || !slide) return;
    track.scrollTo({ left: slide.offsetLeft, behavior: 'smooth' });
    this.promoIndex.set(index);
  }

  /** Keeps the dots on the card nearest the scroll position, as the buyer swipes. */
  onPromoScroll() {
    const track = this.promoTrack()?.nativeElement;
    if (!track) return;
    let nearest = 0;
    let distance = Infinity;
    Array.from(track.children).forEach((child, index) => {
      const gap = Math.abs((child as HTMLElement).offsetLeft - track.scrollLeft);
      if (gap < distance) {
        distance = gap;
        nearest = index;
      }
    });
    if (nearest !== this.promoIndex()) this.promoIndex.set(nearest);
  }

  isCategoryActive(category: Category) {
    const selected = this.selectedCategoryId();
    return selected === category.id || this.categories().some((item) => item.id === selected && item.parent_id === category.id);
  }

  selectAll() {
    this.selectedCategoryId.set(null);
    this.selectedBrandId.set(null);
    this.showAll.update((value) => !value);
    void this.loadProductsForCategory(null);
    if (this.showAll()) this.scrollToProducts();
  }

  selectCategory(categoryId: number) {
    this.showAll.set(false);
    this.selectedBrandId.set(null);
    this.selectedCategoryId.update((current) => (current === categoryId ? null : categoryId));
    void this.loadProductsForCategory(this.selectedCategoryId());
    if (this.selectedCategoryId() !== null) this.scrollToProducts();
  }

  /** A brand tab: that brand's products in the chosen category; null: all of the category's products. */
  selectBrand(brand: PublicBrand | null) {
    const brandId = brand?.id ?? null;
    if (this.selectedBrandId() === brandId) return;
    this.selectedBrandId.set(brandId);
    void this.loadProductsForCategory(this.selectedCategoryId());
  }

  /** The products of a category (or all), narrowed to the chosen brand tab. */
  private productParams(categoryId: number | null) {
    const params: Record<string, string | number> = { pageSize: 50 };
    if (categoryId !== null) params['categoryId'] = categoryId;
    if (this.selectedBrandId() !== null) params['brandId'] = this.selectedBrandId()!;
    return params;
  }

  private async loadProductsForCategory(categoryId: number | null) {
    const request = ++this.productsRequest;
    try {
      const res = await this.api.products(this.productParams(categoryId)).toPromise();
      if (request !== this.productsRequest) return;
      this.products.set(res?.items || []);
    } catch {
      // Keep the products already on screen if a category refresh fails.
    }
  }

  // The products are further down, below the promotions: bring them into view, with the
  // department's subcategories above them when it has any.
  private scrollToProducts() {
    setTimeout(() => {
      this.productsSection()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  onSearch(event: CustomEvent<{ value?: string | null }>) {
    this.searchQuery.set(event.detail.value || '');
  }

  categoryIcon = categoryIcon;
  mediaUrl = mediaUrl;
  allProductsLabel = allProductsLabel;

  // Catalog categories are laid out in pages of four: two per line, two lines, read left to right.
  // The first page fills the screen and the rest scroll sideways.
  categoryTileRow(index: number) {
    return String(Math.floor((index % 4) / 2) + 1);
  }

  categoryTileColumn(index: number) {
    return String(Math.floor(index / 4) * 2 + (index % 2) + 1);
  }

  categoryTone(name: string) {
    const tones = ['blue', 'amber', 'indigo', 'emerald', 'cyan'];
    const index = name.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % tones.length;
    return `tone-${tones[index]}`;
  }

  productTone(id: number) {
    return `product-tone-${id % 4}`;
  }

  productImageFor(product: Product) {
    const image = product.image_url?.trim();
    if (!image || image.endsWith('/dummy-product.svg') || image === 'dummy-product.svg' || this.brokenProductImages().has(product.id)) return null;
    return mediaUrl(image);
  }

  markProductImageBroken(id: number) {
    this.brokenProductImages.update((ids) => {
      if (ids.has(id)) return ids;
      return new Set(ids).add(id);
    });
  }

  productIcon(product: Product) {
    const categoryId = product.subcategory_id ?? product.category_id;
    const category = this.categories().find((item) => item.id === categoryId);
    return this.categoryIcon(category?.name || 'product');
  }

  initials(name: string) {
    return name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  }

  money(value?: number) {
    return Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  async load(ev?: CustomEvent) {
    this.error.set('');
    const productsRequest = ++this.productsRequest;
    const [dashboard, categories, products, content] = await Promise.allSettled([
      this.api.dashboard().toPromise(),
      this.api.categories().toPromise(),
      this.api.products(this.productParams(this.selectedCategoryId())).toPromise(),
      this.api.homeContent().toPromise()
    ]);
    const errors: string[] = [];

    if (dashboard.status === 'fulfilled' && dashboard.value) {
      this.dashboard.set(dashboard.value);
    } else {
      errors.push('Your dashboard is unavailable right now.');
    }
    if (categories.status === 'fulfilled') {
      this.categories.set(categories.value?.items || []);
    } else {
      errors.push('Categories could not be loaded.');
    }
    if (products.status === 'fulfilled') {
      // A tile or brand tapped meanwhile has already asked for its own products.
      if (productsRequest === this.productsRequest) this.products.set(products.value?.items || []);
    } else {
      errors.push('Products could not be loaded.');
    }
    if (content.status === 'fulfilled' && content.value) {
      this.content.set(content.value);
    } else {
      errors.push('Some sections could not be loaded.');
    }
    this.error.set(errors.join(' '));
    (ev?.target as HTMLIonRefresherElement | undefined)?.complete();
  }
}
