import { Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular';
import { FilterTabsComponent } from '../../components/filter-tabs.component';
import { PhotoEnquiryButtonComponent } from '../../components/photo-enquiry-button.component';
import { ProductCardComponent, type CardProduct } from '../../components/product-card.component';
import { ApiService, type PublicBrand } from '../../core/api.service';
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
  description?: string | null;
  category_id: number;
  subcategory_id?: number | null;
  /** How the product is packed, e.g. "100 pcs (≈ 25 g)". */
  pack_size?: string | null;
  image_url?: string | null;
  availability?: string | null;
  /** The product's one brand, while that brand is switched on. */
  brand_id?: number | null;
  brand_name?: string | null;
}

const PAGE_SIZE = 50;

/** A category id from ?category=, or null. */
function categoryParam(value: string | null) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * The catalog: the main categories down the side ("All Products", then the departments of Admin Panel > Catalog),
 * a row of the brands sold in the chosen category on top ("All Brands" first), and the products as cards.
 * No subcategory level here. Choosing a category starts again on "All Brands". Buyers and guests share it (guests: no photo enquiry).
 */
@Component({
  selector: 'app-catalog',
  standalone: true,
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonIcon,
    IonContent,
    IonSpinner,
    FilterTabsComponent,
    ProductCardComponent,
    PhotoEnquiryButtonComponent
  ],
  styles: [
    `
      ion-toolbar {
        --background: #fff;
        --border-width: 0;
      }
      ion-title.catalog-title {
        text-align: center;
      }
      .catalog-search-action {
        display: grid;
        width: 40px;
        height: 40px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: transparent;
        color: #2563eb;
        font-size: 22px;
        cursor: pointer;
      }
      .search-toolbar {
        padding: 16px 0;
        background: #f1f5f9;
      }
      .os-search {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 48px;
        margin: 0 16px;
        padding: 0 4px 0 14px;
        border: 1px solid #cbd5e1;
        border-radius: 14px;
        background: #fff;
        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
        cursor: text;
      }
      .os-search:focus-within {
        border-color: #2563eb;
        box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
      }
      .os-search > ion-icon {
        flex: none;
        color: #64748b;
        font-size: 20px;
      }
      .os-search input {
        flex: 1;
        min-width: 0;
        height: 100%;
        padding: 0;
        border: 0;
        outline: 0;
        background: transparent;
        color: #0f172a;
        font: inherit;
        font-size: var(--bc-fs-md);
      }
      .os-search input::placeholder { color: #94a3b8; }
      .os-search input::-webkit-search-cancel-button { display: none; }
      .os-search-clear {
        display: grid;
        flex: none;
        width: 40px;
        height: 40px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 10px;
        background: transparent;
        color: #94a3b8;
        font-size: 20px;
        cursor: pointer;
      }

      /* The brand tabs stay at the top and the category list at the side; only the products scroll. */
      .catalog-content {
        display: flex;
        height: 100%;
        min-height: 0;
        flex-direction: column;
        background: #fff;
      }
      app-filter-tabs {
        flex: none;
      }
      .catalog-layout {
        display: flex;
        flex: 1;
        min-height: 0;
      }
      .cat-rail {
        flex: none;
        width: 104px;
        overflow-y: auto;
        padding-bottom: 16px;
        background: #f8fafc;
        border-right: 1px solid #eef2f7;
        scrollbar-width: none;
      }
      .cat-rail::-webkit-scrollbar {
        display: none;
      }
      .rail-item {
        position: relative;
        display: block;
        width: 100%;
        padding: 14px 6px 14px 10px;
        border: 0;
        background: transparent;
        color: #475569;
        font: inherit;
        font-size: var(--bc-fs-xs);
        font-weight: 600;
        line-height: 1.3;
        text-align: left;
        cursor: pointer;
        overflow-wrap: break-word;
      }
      .rail-item + .rail-item {
        border-top: 1px solid #eef2f7;
      }
      .rail-item.active {
        background: #fff;
        color: #2563eb;
        font-weight: 700;
      }
      .rail-item.active::before {
        content: '';
        position: absolute;
        top: 10px;
        bottom: 10px;
        left: 0;
        width: 3px;
        border-radius: 0 3px 3px 0;
        background: #2563eb;
      }
      .rail-item:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: -2px;
      }
      .catalog-list {
        flex: 1;
        min-width: 0;
        min-height: 0;
        overflow-y: auto;
      }
      .catalog-inner {
        max-width: 1280px;
        margin: 0 auto;
        padding: 14px 10px 28px 12px;
      }
      .list-head {
        margin-bottom: 10px;
      }
      /* Small uppercase labels, the same style as the home screen's section labels. */
      .eyebrow {
        display: block;
        min-height: 1.3em;
        color: #64748b;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.12em;
        line-height: 1.3;
        text-transform: uppercase;
      }
      .list-head h2 {
        margin: 2px 0 0;
        color: #0f172a;
        font-size: var(--bc-fs-lg);
        font-weight: 700;
        line-height: 1.25;
      }
      .description {
        max-width: 760px;
        margin: 0 0 10px;
        color: #64748b;
        font-size: var(--bc-fs-sm);
        line-height: 1.45;
      }
      .category-banner {
        display: block;
        width: 100%;
        max-width: 760px;
        aspect-ratio: 1280 / 633;
        margin: 4px 0 14px;
        border-radius: 14px;
        background: #f1f5f9;
        object-fit: cover;
      }
      /* The product cards: one below the other on a phone (each a row: picture, then details), side by side when wider. */
      .product-grid {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 10px;
      }
      .list-status {
        display: flex;
        justify-content: center;
        padding: 32px 0;
      }
      .empty {
        margin: 16px 0;
        color: #64748b;
        font-size: var(--bc-fs-sm);
      }
      .load-more {
        display: block;
        width: 100%;
        max-width: 420px;
        margin: 18px auto 0;
        padding: 11px;
        border: 1px solid #bfdbfe;
        border-radius: 12px;
        background: #eff6ff;
        color: #2563eb;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        cursor: pointer;
      }
      .load-more:disabled {
        opacity: 0.6;
      }
      @media (min-width: 600px) {
        .cat-rail {
          width: 150px;
        }
        .rail-item {
          padding: 14px 12px 14px 16px;
        }
        .catalog-inner {
          padding: 18px 20px 32px;
        }
        .product-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }
      }
      @media (min-width: 900px) {
        .cat-rail {
          width: 180px;
        }
        .product-grid {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }
      @media (min-width: 1200px) {
        .product-grid {
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 16px;
        }
      }
    `
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" [defaultHref]="guest ? '/guest/home' : '/tabs/home'" /></ion-buttons>
        <ion-title class="catalog-title">Our Product</ion-title>
        <ion-buttons slot="end">
          <button
            type="button"
            class="catalog-search-action"
            [attr.aria-label]="searchOpen() ? 'Close search' : 'Search products'"
            [attr.aria-expanded]="searchOpen()"
            (click)="toggleSearch()"
          >
            <ion-icon [name]="searchOpen() ? 'close-outline' : 'search-outline'" aria-hidden="true" />
          </button>
        </ion-buttons>
      </ion-toolbar>
      @if (searchOpen()) {
        <div class="search-toolbar">
          <label class="os-search">
            <ion-icon name="search-outline" aria-hidden="true" />
            <input
              #searchBox
              type="search"
              enterkeyhint="search"
              autocomplete="off"
              maxlength="100"
              placeholder="Search products"
              aria-label="Search products"
              [value]="query()"
              (input)="onSearchInput(searchBox.value)"
              (keydown.enter)="load(); searchBox.blur()"
            />
            @if (query()) {
              <button type="button" class="os-search-clear" aria-label="Clear search" (click)="clearSearch(); searchBox.focus()">
                <ion-icon name="close-circle" aria-hidden="true" />
              </button>
            }
            @if (!guest) {
              <app-photo-enquiry-button />
            }
          </label>
        </div>
      }
    </ion-header>

    <ion-content [scrollY]="false">
      <div class="catalog-content">
        <!-- The brands sold in the chosen main category (every brand under "All Products"). -->
        <app-filter-tabs
          class="brand-tabs"
          allLabel="All Brands"
          [label]="(department()?.name || 'All') + ' brands'"
          [items]="visibleBrandTabs()"
          [selectedId]="selectedBrand()?.id ?? null"
          (picked)="selectBrand($event)"
        />

        <div class="catalog-layout">
          <!-- The main categories, down the side. No subcategories. -->
          <nav class="cat-rail" aria-label="Categories">
            <button type="button" class="rail-item" [class.active]="!department()" [attr.aria-pressed]="!department()" (click)="select(null)">
              All Products
            </button>
            @for (item of departments(); track item.id) {
              <button
                type="button"
                class="rail-item"
                [class.active]="department()?.id === item.id"
                [attr.aria-pressed]="department()?.id === item.id"
                (click)="select(item.id)"
              >
                {{ item.name }}
              </button>
            }
          </nav>

          <section #list class="catalog-list" aria-labelledby="catalog-list-title">
            <div class="catalog-inner">
              <div class="list-head" aria-live="polite">
                <span class="eyebrow">
                  @if (!loading() || products().length) {
                    {{ total() }} {{ total() === 1 ? 'Product' : 'Products' }}
                  }
                </span>
                <h2 id="catalog-list-title">{{ heading() }}</h2>
              </div>
              @if (selectedBrand()?.description; as about) {
                <p class="description">{{ about }}</p>
              }
              @if (department(); as category) {
                @if (category.description && !selectedBrand()) {
                  <p class="description">{{ category.description }}</p>
                }
                @if (mediaUrl(category.image_url); as banner) {
                  <img class="category-banner" [src]="banner" [alt]="category.name" />
                }
              }

              @if (cards().length) {
                <div class="product-grid">
                  @for (product of cards(); track product.id) {
                    <app-product-card [product]="product" [link]="productLink(product)" [compact]="true" />
                  }
                </div>
              } @else if (loading()) {
                <div class="list-status"><ion-spinner name="crescent" /></div>
              } @else {
                <p class="empty">{{ emptyMessage() }}</p>
              }

              @if (hasMore()) {
                <button type="button" class="load-more" [disabled]="loadingMore()" (click)="loadMore()">
                  {{ loadingMore() ? 'Loading…' : 'Show more products' }}
                </button>
              }
            </div>
          </section>
        </div>
      </div>
    </ion-content>
  `
})
export class CatalogPage {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  /** Opened from the guest pages: products open the guest product page, and there is no photo enquiry. */
  readonly guest = !!this.route.snapshot.data['guest'];
  private list = viewChild<ElementRef<HTMLElement>>('list');
  private searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');

  /** The brands switched on in the Admin Panel, in its order, each with the categories it sells in. */
  brandTabs = signal<PublicBrand[]>([]);
  /** A brand asked for (?brand=LOF, maybe with ?category=) before the brands arrived. */
  private pendingBrand: { label: string; categoryId: number | null } | null = null;

  categories = signal<Category[]>([]);
  products = signal<Product[]>([]);
  total = signal(0);
  /** The chosen main category; null: "All". */
  selectedId = signal<number | null>(categoryParam(this.route.snapshot.queryParamMap.get('category')));
  /** The chosen brand; null: "All Brands". */
  selectedBrand = signal<PublicBrand | null>(null);
  query = signal('');
  searchOpen = signal(false);
  loading = signal(true);
  loadingMore = signal(false);
  loadFailed = signal(false);
  private page = 1;
  /** Only the latest request may fill the list, when taps come faster than the answers. */
  private requestId = 0;
  private searchTimer?: ReturnType<typeof setTimeout>;

  /** The main categories, in the Admin Panel's order. */
  departments = computed(() => this.categories().filter((category) => category.parent_id === null));
  department = computed(() => this.departmentOf(this.selectedId()));
  /** The brand tabs: every brand under "All", in a category only the brands with products there. */
  visibleBrandTabs = computed(() => {
    const name = this.department()?.name;
    return this.brandTabs().filter((brand) => !name || brand.departments.includes(name));
  });
  heading = computed(() => {
    const category = this.department()?.name;
    const brand = this.selectedBrand()?.name;
    if (brand) return category ? `${category} · ${brand}` : brand;
    return category || 'All Products';
  });
  /** The products as cards show them: with their category's name. */
  cards = computed<CardProduct[]>(() =>
    this.products().map((product) => ({
      ...product,
      category_name: this.categoryName(product.category_id),
      subcategory_name: this.categoryName(product.subcategory_id)
    }))
  );
  hasMore = computed(() => !this.loading() && this.products().length < this.total());
  mediaUrl = mediaUrl;

  constructor() {
    void this.api
      .categories()
      .toPromise()
      .then((res) => {
        this.categories.set(res?.items || []);
        // An old link to a subcategory opens its main category.
        const department = this.departmentOf(this.selectedId());
        if (department && department.id !== this.selectedId()) {
          this.selectedId.set(department.id);
          void this.load();
        }
      })
      .catch(() => this.categories.set([]));
    void this.load();
    void this.api
      .catalogBrands()
      .toPromise()
      .then((res) => {
        this.brandTabs.set(res?.items || []);
        const pending = this.pendingBrand;
        this.pendingBrand = null;
        if (pending) this.openBrand(pending.label, pending.categoryId);
      })
      .catch(() => this.brandTabs.set([]));
    // A brand picked on Home arrives as ?brand=LOF, a category from the guest home as ?category=<id>, and a
    // brand within a category as both. Also when this page is already open.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const category = categoryParam(params.get('category'));
      if (category !== null) this.select(category);
      this.openBrand(params.get('brand'), category);
    });

    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => clearTimeout(this.searchTimer));
  }

  /** A main category (null: All). Its brand tabs start again on "All Brands". */
  select(categoryId: number | null) {
    const id = this.departmentOf(categoryId)?.id ?? categoryId;
    if (this.selectedId() === id && !this.selectedBrand()) return;
    this.selectedId.set(id);
    this.selectedBrand.set(null);
    this.list()?.nativeElement.scrollTo({ top: 0 });
    void this.load();
  }

  /** The main category of a category: the category itself, or its parent. */
  private departmentOf(categoryId: number | null) {
    const category = this.categories().find((item) => item.id === categoryId);
    if (!category || category.parent_id === null) return category || null;
    return this.categories().find((item) => item.id === category.parent_id) || null;
  }

  /** The brand's products: in every category, or only in the category asked for when the brand sells there. */
  private openBrand(label: string | null, categoryId: number | null = null) {
    const wanted = (label || '').trim().toLowerCase();
    if (!wanted) return;
    if (!this.brandTabs().length) {
      this.pendingBrand = { label: wanted, categoryId };
      return;
    }
    const brand = this.brandTabs().find((item) => item.name.toLowerCase() === wanted);
    if (!brand) return;
    const department = this.departmentOf(categoryId);
    if (department && !brand.departments.includes(department.name)) return;
    clearTimeout(this.searchTimer);
    this.query.set('');
    this.searchOpen.set(false);
    this.selectedId.set(department?.id ?? categoryId);
    this.selectedBrand.set(brand);
    this.list()?.nativeElement.scrollTo({ top: 0 });
    void this.load();
  }

  /** A brand within the chosen category; null: "All Brands". */
  selectBrand(brand: PublicBrand | null) {
    if (this.selectedBrand() === brand) return;
    this.selectedBrand.set(brand);
    this.list()?.nativeElement.scrollTo({ top: 0 });
    void this.load();
  }

  toggleSearch() {
    const open = !this.searchOpen();
    this.searchOpen.set(open);
    if (open) {
      setTimeout(() => this.searchBox()?.nativeElement.focus(), 150);
    } else {
      clearTimeout(this.searchTimer);
      if (this.query()) {
        this.query.set('');
        void this.load();
      }
    }
  }

  onSearchInput(value: string) {
    this.query.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.load(), 350);
  }

  clearSearch() {
    clearTimeout(this.searchTimer);
    this.query.set('');
    void this.load();
  }

  async load() {
    const requestId = ++this.requestId;
    this.page = 1;
    this.loading.set(true);
    try {
      const res = await this.api.products(this.params(1)).toPromise();
      if (requestId !== this.requestId) return;
      this.products.set(res?.items || []);
      this.total.set(Number(res?.total) || 0);
      this.loadFailed.set(false);
    } catch {
      if (requestId !== this.requestId) return;
      this.products.set([]);
      this.total.set(0);
      this.loadFailed.set(true);
    } finally {
      if (requestId === this.requestId) this.loading.set(false);
    }
  }

  async loadMore() {
    const requestId = this.requestId;
    this.loadingMore.set(true);
    try {
      const res = await this.api.products(this.params(this.page + 1)).toPromise();
      if (requestId !== this.requestId) return;
      this.page += 1;
      this.products.update((items) => [...items, ...(res?.items || [])]);
    } catch {
      // The button stays, so the buyer can try again.
    } finally {
      this.loadingMore.set(false);
    }
  }

  private params(page: number) {
    const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE, sort: 'catalog' };
    if (this.query().trim()) params['q'] = this.query().trim();
    if (this.selectedId() !== null) params['categoryId'] = this.selectedId()!;
    if (this.selectedBrand()) params['brandId'] = this.selectedBrand()!.id;
    return params;
  }

  emptyMessage() {
    const category = this.department()?.name;
    const brand = this.selectedBrand()?.name;
    if (this.loadFailed()) return 'Products could not be loaded. Please try again later.';
    if (this.query()) return category ? `No products in ${category} match "${this.query()}".` : `No products match "${this.query()}".`;
    if (brand) return category ? `No ${brand} products in ${category} yet.` : `No ${brand} products in the catalog yet.`;
    return category ? `No products in ${category} yet.` : 'No products in the catalog yet.';
  }

  productLink(product: { id: number }) {
    return this.guest ? ['/guest/product', product.id] : ['/product', product.id];
  }

  private categoryName(id?: number | null) {
    return id == null ? '' : this.categories().find((category) => category.id === id)?.name || '';
  }
}
