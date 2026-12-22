import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonTitle,
  IonToolbar
} from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { categoryIcon, categoryTone } from '../../core/category-icons';
import { mediaUrl } from '../../core/media-url';

interface Product {
  id: number;
  name: string;
  description?: string | null;
  price: number;
  mrp?: number | null;
  sku?: string | null;
  category_id: number;
  subcategory_id?: number | null;
  pack_size?: string | null;
  image_url?: string | null;
  availability?: string | null;
}

interface Spec {
  id: number;
  spec_key: string;
  spec_value: string;
}

interface Category {
  id: number;
  name: string;
}

@Component({
  selector: 'app-product',
  standalone: true,
  imports: [
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonContent,
    IonFooter,
    IonIcon,
    IonSpinner
  ],
  styles: [
    `
      ion-toolbar {
        --background: #fff;
        --border-width: 0;
      }
      .pd-body {
        padding: 12px 16px 24px;
      }
      .pd-hero {
        display: grid;
        aspect-ratio: 16 / 10;
        overflow: hidden;
        place-items: center;
        border-radius: 18px;
      }
      .pd-hero ion-icon {
        font-size: 64px;
      }
      .pd-hero img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .eyebrow {
        display: flex;
        align-items: center;
        gap: 4px;
        margin: 16px 0 4px;
        color: #64748b;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.12em;
        text-transform: uppercase;
      }
      .eyebrow ion-icon {
        color: #2563eb;
        font-size: 13px;
      }
      h1 {
        margin: 0;
        color: #0f172a;
        font-size: var(--bc-fs-lg);
        font-weight: 700;
        line-height: 1.3;
      }
      .pack {
        margin: 4px 0 0;
        color: #64748b;
        font-size: var(--bc-fs-sm);
      }
      .stock {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        margin-top: 8px;
        font-size: var(--bc-fs-xs);
        font-weight: 600;
      }
      .stock::before {
        content: '';
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: currentColor;
      }
      .stock-green {
        color: #15803d;
      }
      .stock-amber {
        color: #b45309;
      }
      .stock-red {
        color: #b91c1c;
      }
      .section-label {
        margin: 22px 0 8px;
        color: #64748b;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.12em;
        text-transform: uppercase;
      }
      .description {
        margin: 0;
        color: #334155;
        font-size: var(--bc-fs-sm);
        line-height: 1.55;
        white-space: pre-line;
      }
      .specs {
        overflow: hidden;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        background: #fff;
      }
      .spec {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 14px;
        font-size: var(--bc-fs-sm);
      }
      .spec + .spec {
        border-top: 1px solid #f1f5f9;
      }
      .spec span {
        color: #64748b;
      }
      .spec strong {
        color: #0f172a;
        font-weight: 600;
        text-align: right;
      }
      .enquire {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-top: 22px;
        padding: 12px 14px;
        border: 1px solid #bfdbfe;
        border-radius: 14px;
        background: #eff6ff;
        color: inherit;
        text-decoration: none;
      }
      .enquire-icon {
        display: grid;
        width: 36px;
        height: 36px;
        flex: none;
        place-items: center;
        border-radius: 10px;
        background: #2563eb;
        color: #fff;
        font-size: 18px;
      }
      .enquire-text {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
      }
      .enquire-text strong {
        color: #0f172a;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
      }
      .enquire-text span {
        color: #64748b;
        font-size: var(--bc-fs-xs);
      }
      .enquire > ion-icon {
        color: #94a3b8;
      }
      .status {
        display: flex;
        justify-content: center;
        padding: 48px 0;
      }
      .note {
        margin: 32px 0;
        color: #64748b;
        font-size: var(--bc-fs-sm);
        text-align: center;
      }
      ion-footer.action-footer {
        display: flex;
        gap: 10px;
        padding: 10px 16px calc(10px + var(--ion-safe-area-bottom, 0px));
        background: #fff;
        border-top: 1px solid #eef2f7;
      }
      .action-footer button {
        display: inline-flex;
        flex: 1;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 46px;
        padding: 0 10px;
        border-radius: 12px;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
        cursor: pointer;
      }
      .action-footer button ion-icon {
        flex: none;
        font-size: 18px;
      }
      .enquiry-button {
        border: 1px solid #2563eb;
        background: #2563eb;
        color: #fff;
        box-shadow: 0 6px 16px rgba(37, 99, 235, 0.25);
      }
      .tone-blue {
        background: linear-gradient(145deg, #dbeafe, #bfdbfe);
        color: #1d4ed8;
      }
      .tone-amber {
        background: linear-gradient(145deg, #fef3c7, #fde68a);
        color: #b45309;
      }
      .tone-indigo {
        background: linear-gradient(145deg, #e0e7ff, #c7d2fe);
        color: #4338ca;
      }
      .tone-emerald {
        background: linear-gradient(145deg, #d1fae5, #a7f3d0);
        color: #047857;
      }
      .tone-cyan {
        background: linear-gradient(145deg, #cffafe, #a5f3fc);
        color: #0e7490;
      }
    `
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" [defaultHref]="guest ? '/guest/catalog' : '/tabs/catalog'" /></ion-buttons>
        <ion-title>Product</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="bc-page">
      @if (product(); as item) {
        <div class="pd-body">
          <div class="pd-hero" [class]="'pd-hero ' + tone()">
            @if (image(); as src) {
              <img [src]="src" [alt]="item.name" (error)="imageBroken.set(true)" />
            } @else {
              <ion-icon [name]="icon()" aria-hidden="true" />
            }
          </div>

          <p class="eyebrow">
            {{ categoryLine() }}
            @if (isFrozen()) {
              <ion-icon name="snow-outline" aria-hidden="true" />
            }
          </p>
          <h1>{{ item.name }}</h1>
          @if (item.pack_size) {
            <p class="pack">Pack: {{ item.pack_size }}</p>
          }
          <span class="stock" [class]="'stock stock-' + stockTone()">{{ item.availability || 'In Stock' }}</span>

          @if (guest) {
            <a class="enquire" routerLink="/login">
              <span class="enquire-icon"><ion-icon name="lock-closed-outline" aria-hidden="true" /></span>
              <span class="enquire-text">
                <strong>Want a quote?</strong>
                <span>Log in as a buyer to send an enquiry about this product.</span>
              </span>
              <ion-icon name="chevron-forward-outline" aria-hidden="true" />
            </a>
          }

          @if (item.description) {
            <p class="section-label">About this product</p>
            <p class="description">{{ item.description }}</p>
          }
          @if (specs().length) {
            <p class="section-label">Details</p>
            <div class="specs">
              @for (spec of specs(); track spec.id) {
                <div class="spec"><span>{{ spec.spec_key }}</span><strong>{{ spec.spec_value }}</strong></div>
              }
            </div>
          }

         
        </div>
      } @else if (failed()) {
        <p class="note">This product could not be loaded. Go back and try again.</p>
      } @else {
        <div class="status"><ion-spinner name="crescent" /></div>
      }
    </ion-content>

    <!-- Buyers see the details only: no quantity and no Send enquiry here. Guests are asked to log in. -->
    @if (product() && guest) {
      <ion-footer class="action-footer">
        <button type="button" class="enquiry-button" (click)="loginAsBuyer()">
          <ion-icon name="log-in-outline" aria-hidden="true" />Login as Buyer
        </button>
      </ion-footer>
    }
  `
})
export class ProductPage {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  /** Opened from the guest pages: it asks guests to log in as a buyer. */
  readonly guest = !!this.route.snapshot.data['guest'];

  id = Number(this.route.snapshot.paramMap.get('id'));
  product = signal<Product | null>(null);
  specs = signal<Spec[]>([]);
  categories = signal<Category[]>([]);
  failed = signal(false);
  imageBroken = signal(false);

  private categoryName = (id?: number | null) => (id == null ? '' : this.categories().find((item) => item.id === id)?.name || '');
  department = computed(() => this.categoryName(this.product()?.category_id));
  subcategory = computed(() => this.categoryName(this.product()?.subcategory_id));
  categoryLine = computed(() => [this.department(), this.subcategory()].filter(Boolean).join(' · '));
  isFrozen = computed(() => this.department().toLowerCase().includes('frozen'));
  icon = computed(() => categoryIcon(this.subcategory() || this.department()));
  tone = computed(() => categoryTone(this.subcategory() || this.department() || this.product()?.name));
  image = computed(() => (this.imageBroken() ? null : mediaUrl(this.product()?.image_url)));
  stockTone = computed(() => {
    const availability = (this.product()?.availability || '').toLowerCase();
    if (availability.includes('out of stock')) return 'red';
    if (availability.includes('limited')) return 'amber';
    return 'green';
  });

  constructor() {
    void this.load();
  }

  private async load() {
    try {
      const [res, categories] = await Promise.all([
        firstValueFrom(this.guest ? this.api.publicProduct(this.id) : this.api.product(this.id)),
        firstValueFrom(this.api.categories()).catch(() => null)
      ]);
      this.categories.set(categories?.items || []);
      this.specs.set(res?.specs || []);
      this.product.set(res?.product || null);
      this.failed.set(!res?.product);
    } catch {
      this.failed.set(true);
    }
  }

  loginAsBuyer() {
    void this.router.navigateByUrl('/login');
  }


}
