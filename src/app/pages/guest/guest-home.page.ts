import { Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent, IonSpinner } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { FilterTabsComponent, allProductsLabel } from '../../components/filter-tabs.component';
import { AboutContentComponent } from '../../components/content/about-content.component';
import { ContentLinkDirective, resolveContentLink } from '../../components/content/content-link.directive';
import { GuestLoginCtaComponent } from '../../components/guest/guest-login-cta.component';
import { ProductCardComponent } from '../../components/product-card.component';
import { ApiService, type PublicBrand, type PublicHome, type PublicProduct } from '../../core/api.service';
import { categoryIcon, categoryTone } from '../../core/category-icons';
import { parseApiDate } from '../../core/format';
import { mediaUrl } from '../../core/media-url';

/** One card of the Promotions carousel, as on the buyer's Home (home.page.ts). */
interface PromoSlide {
  key: string;
  tone: 'blue' | 'indigo' | 'emerald' | 'ocean';
  art: 'photo' | 'cards' | 'calendar';
  image?: string | null;
  kicker: string;
  title: string;
  subtitle: string;
  cta: string;
  link: string;
  month?: string;
  day?: string;
}

/** How long a promotion stays before the carousel moves on, and how long it waits after a swipe. */
const PROMO_INTERVAL_MS = 5000;
const PROMO_PAUSE_MS = 9000;

const CAMPAIGN_KINDS: Record<string, string> = {
  seasonal: 'Seasonal sale',
  flash: 'Flash sale',
  clearance: 'Clearance',
  festival: 'Festive sale',
  upcoming: 'Coming soon'
};

/**
 * Where a promotion takes a guest. A web address, the catalog, a product and Home open as set in the Admin Panel
 * (the guest's own pages); a sale and the other buyer pages need an account, so those open Login.
 */
export function guestPromoLink(link: string | null | undefined): string {
  const target = resolveContentLink(link, '/login');
  if (target.web) return target.web;
  const page = target.page || '/login';
  if (/^\/tabs\/catalog(\?|$)/.test(page)) return page.replace('/tabs/catalog', '/guest/catalog');
  if (/^\/product\/\d+$/.test(page)) return `/guest${page}`;
  if (/^\/tabs\/home(\?|$)/.test(page)) return '/guest/home';
  if (page.startsWith('/guest/')) return page;
  return '/login';
}

interface Category {
  id: number;
  name: string;
  parent_id: number | null;
  description?: string | null;
  image_url?: string | null;
}

/** How many products Home shows: featured or a category's, and with "All" more. As on the buyer's Home. */
const HOME_PRODUCTS = 8;
const ALL_PRODUCTS = 20;

/**
 * Where Continue as Guest leads: About us, catalog categories, our brands, promotions and featured products, all
 * from the Admin Panel, without an account. The categories are the buyer Home's round tiles (home-tiles.scss) and work the same way:
 * a tile shows that category's products in the products section below, with a tab per brand sold there
 * ("All Frozen Products", then Frozen's brands), and tapping it again goes back to the featured ones.
 */
@Component({
  selector: 'app-guest-home',
  standalone: true,
  imports: [
    RouterLink,
    IonContent,
    IonIcon,
    IonRefresher,
    IonRefresherContent,
    IonSpinner,
    AboutContentComponent,
    ProductCardComponent,
    GuestLoginCtaComponent,
    FilterTabsComponent,
    ContentLinkDirective
  ],
  styleUrls: ['../home/home-tiles.scss', '../home/home-promo.scss', './guest.scss'],
  styles: [
    `
      .hero {
        position: relative;
        overflow: hidden;
        padding: 20px 18px 22px;
        border-radius: 24px;
        background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 55%, #2563eb 100%);
        box-shadow: 0 14px 32px rgba(30, 58, 138, 0.25);
        color: #fff;
      }
      .hero::before,
      .hero::after {
        content: '';
        position: absolute;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 50%;
        pointer-events: none;
      }
      .hero::before {
        top: -70px;
        right: -50px;
        width: 220px;
        height: 220px;
      }
      .hero::after {
        right: 30px;
        bottom: -90px;
        width: 160px;
        height: 160px;
      }
      .guest-label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin: 0;
        padding: 5px 12px 5px 8px;
        border: 1px solid rgba(255, 255, 255, 0.28);
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.14);
        font-size: var(--bc-fs-xs);
        font-weight: 600;
      }
      .guest-label ion-icon {
        font-size: 18px;
      }
      .hero h1 {
        margin: 14px 0 0;
        font-size: var(--bc-fs-xl);
        font-weight: 800;
        line-height: 1.2;
      }
      .hero-text {
        max-width: 520px;
        margin: 6px 0 0;
        color: rgba(255, 255, 255, 0.86);
        font-size: var(--bc-fs-sm);
        line-height: 1.5;
      }
      .hero-actions {
        position: relative;
        z-index: 1;
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 16px;
      }
      .hero-actions a {
        display: inline-flex;
        flex: 1 1 150px;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 46px;
        padding: 0 16px;
        border-radius: 999px;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
        text-decoration: none;
        white-space: nowrap;
      }
      .hero-actions ion-icon {
        font-size: 18px;
      }
      .hero-primary {
        background: #fff;
        color: #1d4ed8;
      }
      .hero-secondary {
        border: 1.5px solid rgba(255, 255, 255, 0.6);
        color: #fff;
      }

      /* The buyer Home's category grid (home.page.scss): two lines of round tiles, in pages of four, scrolling sideways.
         Each tile's row and column come from the template. A column that does not fit peeks in as a swipe hint. */
      .department-grid {
        display: grid;
        grid-template-rows: repeat(2, auto);
        grid-auto-columns: 92px;
        gap: 10px 8px;
        overflow-x: auto;
        margin: 0 -16px;
        padding: 2px 16px 8px;
        scrollbar-width: none;
        scroll-snap-type: x mandatory;
        scroll-padding-inline: 16px;
      }
      .department-grid::-webkit-scrollbar {
        display: none;
      }
      .department-card:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: 2px;
      }
      .category-banner {
        display: block;
        width: 100%;
        max-width: 760px;
        aspect-ratio: 1280 / 633;
        margin: 0 0 12px;
        border-radius: 16px;
        background: #f1f5f9;
        object-fit: cover;
        box-shadow: 0 6px 18px rgba(15, 23, 42, 0.08);
      }

      @media (any-hover: hover) {
        .hero-primary:hover {
          background: #eff6ff;
        }
        .hero-secondary:hover {
          background: rgba(255, 255, 255, 0.12);
        }
      }
      @media (min-width: 600px) {
        .department-grid {
          margin: 0 -24px;
          padding: 2px 24px 8px;
          scroll-padding-inline: 24px;
        }
      }
      @media (min-width: 720px) {
        .hero {
          padding: 32px 32px 30px;
        }
        .hero h1 {
          font-size: var(--bc-fs-2xl);
        }
        .hero-text {
          font-size: var(--bc-fs-md);
        }
        .hero-actions a {
          flex: none;
          min-width: 180px;
        }
      }
      @media (min-width: 1024px) {
        .hero {
          padding: 40px 44px;
        }
      }
    `
  ],
  template: `
    <ion-content class="guest-page">
      <ion-refresher slot="fixed" (ionRefresh)="load($event)">
        <ion-refresher-content />
      </ion-refresher>

      <div class="guest-shell">
        <section class="hero" aria-labelledby="guest-hero-title">
          <p class="guest-label"><ion-icon name="person-circle-outline" aria-hidden="true" />You are browsing as a Guest.</p>
          <h1 id="guest-hero-title">Explore our product</h1>
          <p class="hero-text">Browse our product categories, featured products and company details. No account needed.</p>
          <div class="hero-actions">
            <a class="hero-primary" routerLink="/login"><ion-icon name="log-in-outline" aria-hidden="true" />Login as Buyer</a>
            <a class="hero-secondary" routerLink="/guest/catalog"><ion-icon name="storefront-outline" aria-hidden="true" />Browse catalog</a>
          </div>
        </section>

        @if (error()) {
          <p class="load-error guest-section" role="alert">
            {{ error() }}<button type="button" class="retry" (click)="load()">Try again</button>
          </p>
        }

        <!-- A. About us (Admin Panel > About Us), above the categories as on the buyer's Home: heading, text, photos and highlights. -->
        @if (home()?.about; as about) {
          @if (about.blocks.length) {
            <app-about-content [heading]="about.heading || 'About us'" [blocks]="about.blocks" />
          }
        }

        <!-- B. Catalog categories (Admin Panel > Catalog), as on the buyer's Home: "All", then each department. -->
        <section class="guest-section department-section" aria-labelledby="guest-categories-title">
          <div class="section-head">
            <div>
              <h2 id="guest-categories-title">Categories</h2>
            </div>
            <a routerLink="/guest/catalog">VIEW ALL <ion-icon name="arrow-forward-outline" aria-hidden="true" /></a>
          </div>
          @if (departments().length) {
            <div class="department-grid">
              <button
                type="button"
                class="department-card page-start"
                [class.selected]="showAll()"
                [attr.aria-pressed]="showAll()"
                [style.grid-row]="tileRow(0)"
                [style.grid-column]="tileColumn(0)"
                (click)="selectAll()"
              >
                <span class="department-art tone-blue">
                  <ion-icon name="apps-outline" aria-hidden="true" />
                </span>
                <span class="department-name">All</span>
              </button>
              <!-- The "All" tile is the first tile, so the departments start at tile 1. -->
              @for (category of departments(); track category.id; let i = $index) {
                <button
                  type="button"
                  class="department-card"
                  [class.selected]="selectedId() === category.id"
                  [attr.aria-pressed]="selectedId() === category.id"
                  [class.page-start]="(i + 1) % 2 === 0"
                  [style.grid-row]="tileRow(i + 1)"
                  [style.grid-column]="tileColumn(i + 1)"
                  (click)="selectCategory(category.id)"
                >
                  @if (picture(category); as src) {
                    <span class="department-art brand-photo"><img [src]="src" alt="" loading="lazy" decoding="async" (error)="markBroken(category.id)" /></span>
                  } @else {
                    <span class="department-art" [class]="tone(category.name)">
                      <ion-icon [name]="icon(category.name)" aria-hidden="true" />
                    </span>
                  }
                  <span class="department-name">{{ category.name }}</span>
                </button>
              }
            </div>
          } @else if (loading()) {
            <div class="loading"><ion-spinner name="crescent" /></div>
          } @else if (!error()) {
            <p class="empty-note">Categories will appear here once they are added.</p>
          }
        </section>

        <!-- C. Our brands (Admin Panel > Brands), as on the buyer's Home: round tiles in pages of four. Each opens the guest catalog on that brand. -->
        @if (brands().length) {
          <section class="guest-section department-section brand-section" aria-labelledby="guest-brands-title">
            <div class="section-head">
              <div>
                <h2 id="guest-brands-title">Our Brands</h2>
              </div>
              <a routerLink="/guest/catalog">VIEW ALL <ion-icon name="arrow-forward-outline" aria-hidden="true" /></a>
            </div>
            <div class="department-grid">
              @for (brand of brands(); track brand.id; let i = $index) {
                <a
                  class="department-card brand-card"
                  [class.page-start]="i % 2 === 0"
                  [style.grid-row]="tileRow(i)"
                  [style.grid-column]="tileColumn(i)"
                  routerLink="/guest/catalog"
                  [queryParams]="{ brand: brand.name }"
                  [attr.aria-label]="brand.name + ' products'"
                >
                  @if (media(brand.logoUrl); as logo) {
                    <span class="department-art brand-photo"><img [src]="logo" alt="" loading="lazy" decoding="async" /></span>
                  } @else {
                    <span class="department-art" [class]="tone(brand.name)"><ion-icon [name]="brand.icon" aria-hidden="true" /></span>
                  }
                  <span class="department-name brand-name">{{ brand.name }}</span>
                </a>
              }
            </div>
          </section>
        }

        <!-- D. Promotions (Admin Panel > Promotions), as on the buyer's Home: the live ones, one card at a time. -->
        @if (promoSlides().length) {
          <section class="guest-section promo-section" aria-label="Promotions">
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
                  fallback="/login"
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
                      @if (slide.art === 'calendar') {
                        <div class="art-calendar">
                          <span class="cal-month">{{ slide.month }}</span>
                          <b class="cal-day">{{ slide.day }}</b>
                          <span class="cal-note">STARTS</span>
                        </div>
                        <span class="art-sticker">EARLY<br />ACCESS</span>
                      } @else {
                        <div class="art-card card-back"><ion-icon name="bag-handle-outline" /></div>
                        <div class="art-card card-front">
                          <span>BC</span>
                          <ion-icon name="sparkles-outline" />
                        </div>
                        <span class="art-sticker">FRESH<br />PICKS</span>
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

        <!-- E. Featured products (Admin Panel > Featured Products), or the products of the category chosen above. -->
        <section #productsSection class="guest-section products-section" aria-labelledby="guest-products-title">
          <div class="section-head">
            <div aria-live="polite">
              <h2 id="guest-products-title">{{ productHeading() }}</h2>
              @if (productNote(); as note) {
                <p>{{ note }}</p>
              }
            </div>
            @if (filtering() || featured().length) {
              <a [routerLink]="viewAll().path" [queryParams]="viewAll().params">VIEW ALL <ion-icon name="arrow-forward-outline" aria-hidden="true" /></a>
            }
          </div>
          @if (selectedCategory(); as category) {
            @if (picture(category); as banner) {
              <img class="category-banner" [src]="banner" [alt]="category.name" />
            }
          }
          <!-- A chosen tile: "All Frozen Products" (always), then the brands sold in Frozen. Each tab narrows the products below. -->
          @if (filtering()) {
            <app-filter-tabs
              class="inline brand-tabs"
              [items]="tileBrands()"
              [selectedId]="selectedBrand()?.id ?? null"
              [allLabel]="allProductsLabel(selectedCategory()?.name)"
              [label]="(selectedCategory()?.name || 'Product') + ' brands'"
              (picked)="selectBrand($event)"
            />
          }
          @if (productsLoading()) {
            <div class="loading"><ion-spinner name="crescent" /></div>
          } @else if (shownProducts().length) {
            <div class="product-grid">
              @for (product of shownProducts(); track product.id) {
                <app-product-card [product]="product" [link]="['/guest/product', product.id]" />
              }
            </div>
          } @else if (filtering()) {
            <p class="empty-note">{{ pickFailed() ? 'Products could not be loaded. Please try again.' : emptyNote() }}</p>
          } @else if (!error()) {
            <p class="empty-note">No featured products yet.</p>
          }
        </section>

        <app-guest-login-cta class="guest-cta" />
      </div>
    </ion-content>
  `
})
export class GuestHomePage {
  private api = inject(ApiService);
  private productsSection = viewChild<ElementRef<HTMLElement>>('productsSection');

  categories = signal<Category[]>([]);
  home = signal<PublicHome | null>(null);
  loading = signal(true);
  error = signal('');
  private broken = signal(new Set<number>());

  /** The tile chosen: a department, or "All" (every product). Neither: the featured products. */
  selectedId = signal<number | null>(null);
  showAll = signal(false);
  /** The brands (Admin Panel > Brands), and the brand tab chosen under the tile; null: "All … Products". */
  brands = signal<PublicBrand[]>([]);
  selectedBrand = signal<PublicBrand | null>(null);
  /** Products of the chosen tile; null while they load. */
  private picked = signal<PublicProduct[] | null>(null);
  pickFailed = signal(false);
  /** Only the latest tile's products may fill the list, when taps come faster than the answers. */
  private requestId = 0;

  departments = computed(() => this.categories().filter((category) => category.parent_id === null));
  featured = computed(() => this.home()?.featured ?? []);
  selectedCategory = computed(() => this.categories().find((category) => category.id === this.selectedId()) || null);
  filtering = computed(() => this.showAll() || this.selectedId() !== null);
  /** The brand tabs of the chosen tile: every brand under "All", the brands sold in a category under that category. */
  tileBrands = computed(() => {
    const category = this.selectedCategory();
    if (!category && !this.showAll()) return [];
    return this.brands().filter((brand) => !category || brand.departments.includes(category.name));
  });
  emptyNote = computed(() => {
    const brand = this.selectedBrand()?.name;
    const category = this.selectedCategory()?.name;
    if (brand) return category ? `No ${brand} products in ${category} yet.` : `No ${brand} products yet.`;
    return category ? 'No products in this category yet.' : 'No products in the catalog yet.';
  });
  productsLoading = computed(() => (this.filtering() ? this.picked() === null : this.loading() && !this.featured().length));
  shownProducts = computed(() =>
    this.filtering() ? (this.picked() ?? []).slice(0, this.showAll() ? ALL_PRODUCTS : HOME_PRODUCTS) : this.featured().slice(0, HOME_PRODUCTS)
  );
  productHeading = computed(() => (this.showAll() ? 'All Products' : this.selectedCategory()?.name || 'Featured Products'));
  productNote = computed(() => {
    if (this.showAll()) return 'Every product in our product.';
    if (this.selectedCategory()) return this.selectedCategory()!.description || '';
    return 'Picked by our team.';
  });
  /** VIEW ALL: the whole catalog on the chosen category and brand, or every featured product. */
  viewAll = computed(() => {
    const id = this.selectedId();
    const brand = this.selectedBrand()?.name;
    const params: Record<string, string | number> = {};
    if (id !== null) params['category'] = id;
    if (brand) params['brand'] = brand;
    return this.filtering() ? { path: '/guest/catalog', params } : { path: '/guest/featured', params };
  });

  /** Promotions carousel: the live promotions, in the Admin Panel's order. Tapping one: see guestPromoLink. */
  promoSlides = computed<PromoSlide[]>(() =>
    (this.home()?.promotions ?? []).map((promotion, index): PromoSlide => {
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
        link: guestPromoLink(promotion.linkUrl),
        month: start?.toLocaleString('en-IN', { month: 'short' }).toUpperCase(),
        day: start ? String(start.getDate()) : undefined
      };
    })
  );
  promoIndex = signal(0);
  private promoTrack = viewChild<ElementRef<HTMLElement>>('promoTrack');
  private promoTimer: ReturnType<typeof setInterval> | null = null;
  private promoPausedUntil = 0;

  constructor() {
    void this.load();
    inject(DestroyRef).onDestroy(() => this.stopPromos());
  }

  // The carousel moves on by itself only while this page is on screen.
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

  /** The guest is swiping or tapping: hold the carousel where they put it for a while. */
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

  /** Keeps the dots on the card nearest the scroll position, as the guest swipes. */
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

  async load(event?: CustomEvent) {
    this.loading.set(true);
    this.error.set('');
    const [categories, home, brands] = await Promise.allSettled([
      firstValueFrom(this.api.categories()),
      firstValueFrom(this.api.publicHome()),
      firstValueFrom(this.api.catalogBrands())
    ]);
    if (categories.status === 'fulfilled') this.categories.set(categories.value?.items || []);
    if (home.status === 'fulfilled') this.home.set(home.value);
    // Without the brands the tiles still work, only without brand tabs.
    if (brands.status === 'fulfilled') this.brands.set(brands.value?.items || []);
    const brand = this.selectedBrand();
    if (brand) this.selectedBrand.set(this.brands().find((item) => item.id === brand.id) || null);
    if (categories.status === 'rejected' || home.status === 'rejected') {
      this.error.set('Some sections could not be loaded. Check your connection.');
    }
    this.loading.set(false);
    if (this.filtering()) void this.loadPicked(this.selectedId());
    (event?.target as HTMLIonRefresherElement | undefined)?.complete();
  }

  selectAll() {
    this.selectedId.set(null);
    this.selectedBrand.set(null);
    this.showAll.update((value) => !value);
    if (this.showAll()) this.pick(null);
  }

  selectCategory(categoryId: number) {
    this.showAll.set(false);
    this.selectedBrand.set(null);
    this.selectedId.update((current) => (current === categoryId ? null : categoryId));
    const selected = this.selectedId();
    if (selected !== null) this.pick(selected);
  }

  /** A brand tab: that brand's products in the chosen category; null: all of the category's products. */
  selectBrand(brand: PublicBrand | null) {
    if (this.selectedBrand() === brand) return;
    this.selectedBrand.set(brand);
    void this.loadPicked(this.selectedId());
  }

  private pick(categoryId: number | null) {
    void this.loadPicked(categoryId);
    // The products are further down, below the categories: bring them into view.
    setTimeout(() => this.productsSection()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  private async loadPicked(categoryId: number | null) {
    const requestId = ++this.requestId;
    this.picked.set(null);
    this.pickFailed.set(false);
    const params: Record<string, string | number> = { pageSize: 50 };
    if (categoryId !== null) params['categoryId'] = categoryId;
    if (this.selectedBrand()) params['brandId'] = this.selectedBrand()!.id;
    try {
      const res = await firstValueFrom(this.api.products(params));
      if (requestId !== this.requestId) return;
      this.picked.set((res?.items || []).map((product: PublicProduct) => this.asPublic(product)));
    } catch {
      if (requestId !== this.requestId) return;
      this.picked.set([]);
      this.pickFailed.set(true);
    }
  }

  /** The fields a guest card shows, with the category names; never the price. */
  private asPublic(product: PublicProduct): PublicProduct {
    const name = (id: number | null) => (id == null ? null : this.categories().find((category) => category.id === id)?.name || null);
    return {
      id: product.id,
      name: product.name,
      sku: product.sku,
      description: product.description,
      pack_size: product.pack_size,
      image_url: product.image_url,
      availability: product.availability,
      category_id: product.category_id,
      subcategory_id: product.subcategory_id,
      category_name: name(product.category_id),
      subcategory_name: name(product.subcategory_id),
      brand_id: product.brand_id ?? null,
      brand_name: product.brand_name ?? null
    };
  }

  picture(category: Category) {
    return this.broken().has(category.id) ? null : mediaUrl(category.image_url);
  }

  markBroken(id: number) {
    this.broken.update((ids) => new Set(ids).add(id));
  }

  // As on the buyer's Home: pages of four tiles, two per line, two lines, read left to right.
  tileRow(index: number) {
    return String(Math.floor((index % 4) / 2) + 1);
  }

  tileColumn(index: number) {
    return String(Math.floor(index / 4) * 2 + (index % 2) + 1);
  }

  icon = categoryIcon;
  tone = categoryTone;
  media = mediaUrl;
  allProductsLabel = allProductsLabel;
}
