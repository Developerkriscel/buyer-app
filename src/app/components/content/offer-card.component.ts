import { Component, computed, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import type { HomeOffer } from '../../core/api.service';
import { mediaUrl } from '../../core/media-url';
import { ContentLinkDirective } from './content-link.directive';

/** The fields of an offer the card shows; the Admin Panel's preview passes its form. */
export type OfferCardData = Pick<HomeOffer, 'title' | 'description' | 'discountType' | 'discountValue' | 'couponCode' | 'imageUrl' | 'buttonText' | 'linkUrl' | 'endsAt'>;

/**
 * One Exclusive Offer on Home: its banner, discount, title, text, coupon code and button. The whole card is a link
 * to where the admin pointed it (the Offers page when no link is set).
 */
@Component({
  selector: 'app-offer-card',
  standalone: true,
  imports: [IonIcon, ContentLinkDirective],
  template: `
    @let o = offer();
    <a class="offer-card" [appContentLink]="o.linkUrl" fallback="/offers" [inert]="preview()" [attr.aria-label]="(o.title || 'Offer') + '. ' + cta()">
      <div class="offer-media">
        @if (image(); as src) {
          <img [src]="src" alt="" loading="lazy" decoding="async" />
        } @else {
          <div class="offer-art" aria-hidden="true">
            <span class="spark one">✦</span>
            <ion-icon name="pricetag-outline" />
            <span class="spark two">✦</span>
          </div>
        }
        @if (badge(); as label) {
          <span class="offer-badge">{{ label }}</span>
        }
      </div>
      <div class="offer-body">
        <strong class="offer-title">{{ o.title || 'Offer title' }}</strong>
        @if (o.description) {
          <p>{{ o.description }}</p>
        }
        @if (o.couponCode) {
          <span class="offer-code">CODE: {{ o.couponCode }}</span>
        }
        <span class="offer-foot">
          @if (until(); as day) {
            <small>Valid till {{ day }}</small>
          }
          <span class="offer-button">{{ cta() }} <ion-icon name="arrow-forward-outline" aria-hidden="true" /></span>
        </span>
      </div>
    </a>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .offer-card {
        display: flex;
        height: 100%;
        flex-direction: column;
        overflow: hidden;
        border: 1px solid #fde68a;
        border-radius: 18px;
        background: #fff;
        box-shadow: 0 6px 18px rgba(15, 23, 42, 0.07);
        color: #0f172a;
        text-decoration: none;
        transition:
          transform 0.15s ease,
          box-shadow 0.15s ease;
        -webkit-tap-highlight-color: transparent;
      }
      .offer-card:active {
        transform: scale(0.98);
      }
      .offer-card:focus-visible {
        outline: 2px solid #f59e0b;
        outline-offset: 2px;
      }
      @media (hover: hover) {
        .offer-card:hover {
          box-shadow: 0 12px 26px rgba(180, 83, 9, 0.16);
          transform: translateY(-2px);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .offer-card,
        .offer-card:hover,
        .offer-card:active {
          transform: none;
        }
      }
      .offer-media {
        position: relative;
        aspect-ratio: 16 / 9;
        background: linear-gradient(135deg, #fef3c7 0%, #fde68a 55%, #fbbf24 100%);
      }
      .offer-media img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .offer-art {
        position: relative;
        display: grid;
        height: 100%;
        place-items: center;
        color: #b45309;
      }
      .offer-art ion-icon {
        font-size: 46px;
      }
      .spark {
        position: absolute;
        color: #fff;
        font-size: 18px;
      }
      .spark.one {
        top: 18%;
        left: 22%;
      }
      .spark.two {
        right: 24%;
        bottom: 20%;
        font-size: 13px;
      }
      .offer-badge {
        position: absolute;
        top: 10px;
        left: 10px;
        padding: 5px 10px;
        border-radius: 999px;
        background: #dc2626;
        box-shadow: 0 4px 10px rgba(220, 38, 38, 0.3);
        color: #fff;
        font-size: var(--bc-fs-xs);
        font-weight: 800;
        letter-spacing: 0.04em;
      }
      .offer-body {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: 6px;
        padding: 12px 14px 14px;
      }
      .offer-title {
        font-size: var(--bc-fs-md);
        font-weight: 700;
        line-height: 1.3;
      }
      .offer-body p {
        display: -webkit-box;
        margin: 0;
        overflow: hidden;
        color: #475569;
        font-size: var(--bc-fs-sm);
        line-height: 1.45;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        line-clamp: 2;
      }
      .offer-code {
        align-self: flex-start;
        padding: 3px 8px;
        border: 1px dashed #f59e0b;
        border-radius: 8px;
        background: #fffbeb;
        color: #92400e;
        font-size: var(--bc-fs-xs);
        font-weight: 700;
        letter-spacing: 0.04em;
      }
      .offer-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: auto;
        padding-top: 4px;
      }
      .offer-foot small {
        color: #64748b;
        font-size: var(--bc-fs-xs);
      }
      .offer-button {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-left: auto;
        padding: 7px 12px;
        border-radius: 999px;
        background: #0f172a;
        color: #fff;
        font-size: var(--bc-fs-xs);
        font-weight: 700;
        letter-spacing: 0.04em;
        white-space: nowrap;
      }
    `
  ]
})
export class OfferCardComponent {
  offer = input.required<OfferCardData>();
  /** In the Admin Panel: show where it goes without going there. */
  preview = input(false);

  image = computed(() => mediaUrl(this.offer().imageUrl));
  cta = computed(() => (this.offer().buttonText || '').trim() || 'View offer');
  badge = computed(() => {
    const { discountType, discountValue } = this.offer();
    if (discountType === 'percent' && discountValue) return `${discountValue}% OFF`;
    if (discountType === 'flat' && discountValue) return `₹${Number(discountValue).toLocaleString('en-IN')} OFF`;
    return 'DEAL';
  });
  // An offer runs to the end of its last day on the calendar, so the day is read as written (not as a UTC time).
  until = computed(() => {
    const [year, month, day] = String(this.offer().endsAt || '').slice(0, 10).split('-').map(Number);
    if (!year || !month || !day) return '';
    return new Date(year, month - 1, day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  });
}
