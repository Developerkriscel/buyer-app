import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { categoryIcon, categoryTone } from '../core/category-icons';
import { mediaUrl } from '../core/media-url';

/** What a card shows of a product. Never a price: our team quotes prices. */
export interface CardProduct {
  id: number;
  name: string;
  description?: string | null;
  pack_size?: string | null;
  image_url?: string | null;
  availability?: string | null;
  category_name?: string | null;
  subcategory_name?: string | null;
  brand_name?: string | null;
}

/**
 * A product card: picture, name, brand, category, pack size and a short description, and View Details.
 * Used by the catalog (buyers and guests) and the guest Home and Featured pages. Tapping it opens the product's details.
 */
@Component({
  selector: 'app-product-card',
  standalone: true,
  imports: [RouterLink, IonIcon],
  host: { '[class.compact]': 'compact()' },
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .card {
        display: flex;
        height: 100%;
        flex-direction: column;
        overflow: hidden;
        border: 1px solid #e2e8f0;
        border-radius: 18px;
        background: #fff;
        box-shadow: 0 6px 18px rgba(15, 23, 42, 0.06);
        transition:
          box-shadow 0.15s ease,
          transform 0.15s ease;
      }
      .media-wrap {
        position: relative;
      }
      .media {
        position: relative;
        display: grid;
        aspect-ratio: 4 / 3;
        overflow: hidden;
        place-items: center;
      }
      .media img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .media ion-icon {
        font-size: 44px;
      }
      .tag {
        position: absolute;
        top: 8px;
        left: 8px;
        max-width: calc(100% - 16px);
        overflow: hidden;
        padding: 3px 8px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.92);
        color: #15803d;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-overflow: ellipsis;
        text-transform: uppercase;
        white-space: nowrap;
      }
      .tag.out {
        color: #b91c1c;
      }
      .tag.limited {
        color: #b45309;
      }
      .body {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: 6px;
        padding: 12px 12px 14px;
      }
      h3 {
        margin: 0;
        font-size: var(--bc-fs-md);
        font-weight: 700;
        line-height: 1.3;
      }
      h3 a {
        display: -webkit-box;
        overflow: hidden;
        color: #0f172a;
        text-decoration: none;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
      }
      .labels {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
      }
      .brand,
      .category {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        max-width: 100%;
        overflow: hidden;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.02em;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .brand {
        background: #eff6ff;
        color: #1d4ed8;
      }
      .category {
        background: #f1f5f9;
        color: #475569;
      }
      .category ion-icon {
        flex: none;
        color: #2563eb;
        font-size: 12px;
      }
      .pack {
        color: #475569;
        font-size: var(--bc-fs-xs);
        font-weight: 600;
        line-height: 1.35;
      }
      .desc {
        display: -webkit-box;
        overflow: hidden;
        margin: 0;
        color: #64748b;
        font-size: var(--bc-fs-sm);
        line-height: 1.45;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
      }
      .details {
        display: inline-flex;
        align-items: center;
        align-self: flex-start;
        gap: 4px;
        margin-top: auto;
        padding: 8px 12px;
        border-radius: 999px;
        background: #eff6ff;
        color: #1d4ed8;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
        text-decoration: none;
        white-space: nowrap;
      }
      .desc + .details,
      .pack + .details,
      .labels + .details,
      h3 + .details {
        margin-top: 6px;
      }
      .details ion-icon {
        font-size: 15px;
      }
      /* Two cards side by side on the narrowest phones: the label alone fits. */
      @media (max-width: 359.98px) {
        .body {
          padding: 10px 10px 12px;
        }
        .details {
          padding: 7px 10px;
        }
        .details ion-icon {
          display: none;
        }
      }
      /* Compact (the catalog, beside its category list): on a phone the card is a row, picture first. */
      @media (max-width: 599.98px) {
        :host(.compact) .card {
          flex-direction: row;
          border-radius: 16px;
        }
        :host(.compact) .media-wrap {
          flex: none;
          align-self: flex-start;
          width: 96px;
          padding: 10px 0 10px 10px;
        }
        :host(.compact) .media {
          aspect-ratio: 1;
          border-radius: 12px;
        }
        :host(.compact) .media ion-icon {
          font-size: 30px;
        }
        :host(.compact) .tag {
          top: 4px;
          left: 4px;
          max-width: calc(100% - 8px);
          padding: 2px 6px;
          font-size: 9px;
        }
        :host(.compact) .body {
          min-width: 0;
          gap: 4px;
          padding: 10px 10px 10px 12px;
        }
        :host(.compact) h3 {
          font-size: var(--bc-fs-sm);
        }
        :host(.compact) .desc {
          font-size: var(--bc-fs-xs);
          -webkit-line-clamp: 1;
        }
        :host(.compact) .details {
          padding: 6px 10px;
          font-size: var(--bc-fs-xs);
        }
      }
      /* Compact on the narrowest phones: a smaller picture, so the name and View Details keep their room. */
      @media (max-width: 379.98px) {
        :host(.compact) .media-wrap {
          width: 72px;
          padding: 8px 0 8px 8px;
        }
        :host(.compact) .media ion-icon {
          font-size: 24px;
        }
        :host(.compact) .tag {
          font-size: 8px;
          letter-spacing: 0.02em;
        }
        :host(.compact) .body {
          padding: 8px 8px 10px 10px;
        }
        :host(.compact) .details {
          padding: 6px 8px;
        }
        :host(.compact) .details ion-icon {
          display: none;
        }
      }
      a:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: 2px;
      }
      @media (any-hover: hover) {
        .card:hover {
          box-shadow: 0 12px 28px rgba(15, 23, 42, 0.12);
          transform: translateY(-2px);
        }
        .details:hover {
          background: #2563eb;
          color: #fff;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .card {
          transition: none;
        }
        .card:hover {
          transform: none;
        }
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
    @let item = product();
    <article class="card">
      <div class="media-wrap">
        <a [class]="'media ' + tone()" [routerLink]="link()" tabindex="-1" aria-hidden="true">
          @if (image(); as src) {
            <img [src]="src" alt="" loading="lazy" decoding="async" (error)="broken.set(true)" />
          } @else {
            <ion-icon [name]="icon()" />
          }
          @if (item.availability) {
            <span class="tag" [class.out]="stock() === 'out'" [class.limited]="stock() === 'limited'">{{ item.availability }}</span>
          }
        </a>
      </div>
      <div class="body">
        <h3><a [routerLink]="link()">{{ item.name }}</a></h3>
        @if (item.brand_name || item.category_name) {
          <div class="labels">
            @if (item.brand_name) {
              <span class="brand" title="Brand">{{ item.brand_name }}</span>
            }
            @if (item.category_name) {
              <span class="category" title="Category">
                @if (frozen()) {
                  <ion-icon name="snow-outline" aria-hidden="true" />
                }
                {{ item.category_name }}
              </span>
            }
          </div>
        }
        @if (item.pack_size) {
          <span class="pack">{{ item.pack_size }}</span>
        }
        @if (item.description) {
          <p class="desc">{{ item.description }}</p>
        }
        <a class="details" [routerLink]="link()" [attr.aria-label]="'View details of ' + item.name">
          View Details <ion-icon name="arrow-forward-outline" aria-hidden="true" />
        </a>
      </div>
    </article>
  `
})
export class ProductCardComponent {
  product = input.required<CardProduct>();
  /** Where the card opens: the buyer's or the guest's product page. */
  link = input.required<readonly (string | number)[]>();
  /** On a phone, a row (picture, then details) instead of a tall card: for lists beside a side menu. */
  compact = input(false);
  broken = signal(false);

  private kind = computed(() => this.product().subcategory_name || this.product().category_name || this.product().name);
  icon = computed(() => categoryIcon(this.kind()));
  tone = computed(() => categoryTone(this.kind()));
  frozen = computed(() => (this.product().category_name || '').toLowerCase().includes('frozen'));
  image = computed(() => {
    const path = this.product().image_url?.trim();
    if (!path || this.broken() || path.endsWith('dummy-product.svg')) return null;
    return mediaUrl(path);
  });
  stock = computed(() => {
    const value = (this.product().availability || '').toLowerCase();
    if (value.includes('out of stock')) return 'out';
    return value.includes('limited') ? 'limited' : 'in';
  });
}
