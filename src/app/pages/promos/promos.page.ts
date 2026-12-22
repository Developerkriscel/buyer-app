import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar } from '@ionic/angular';
import { ContentLinkDirective } from '../../components/content/content-link.directive';
import { ApiService } from '../../core/api.service';
import { mediaUrl } from '../../core/media-url';

interface Offer {
  id: number;
  name?: string;
  title?: string;
  description?: string;
  summary?: string;
  discount_type?: string;
  discount_value?: number;
  coupon_code?: string;
  /** Set in Admin Panel > Exclusive Offers: the banner, and where the offer's button goes. */
  image_url?: string | null;
  link_url?: string | null;
  button_text?: string | null;
}

interface Product {
  id: number;
  name: string;
  image_url?: string | null;
}

@Component({
  selector: 'app-promos',
  standalone: true,
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, ContentLinkDirective],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/home" /></ion-buttons>
        <ion-title>{{ title }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="bc-page">
      @if (kind === 'offers') {
        <main class="deal-page">
          <section class="deal-hero" aria-label="Deals of the day">
            <span class="deal-coin deal-coin-left">₹</span>
            <span class="deal-coin deal-coin-right">₹</span>
            <span class="deal-coin deal-coin-small">₹</span>
            <h1>DEALS</h1>
            <p>✦ &nbsp; OF THE DAY &nbsp; ✦</p>
          </section>

          <section class="deal-carousel" aria-label="Available offers">
            @for (item of items(); track item.id) {
              @let matchedProduct = offerProduct(item);
              @let matchedImage = offerImage(item);
              <article class="deal-card">
                <div class="deal-media">
                  @if (matchedImage; as image) {
                    <img [src]="image" [alt]="matchedProduct?.name || item.title || 'Offer product'" />
                  } @else {
                    <div class="deal-art-placeholder">
                      <span class="placeholder-spark">✦</span>
                      <ion-icon name="pricetag-outline" aria-hidden="true" />
                      <span class="placeholder-spark placeholder-spark-bottom">✦</span>
                    </div>
                  }
                  <span class="deal-discount">{{ discountLabel(item) }}</span>
                </div>
                <div class="deal-copy">
                  <strong>{{ item.title || ('Offer #' + item.id) }}</strong>
                  <p>{{ item.summary || item.description || 'An exclusive offer for your business.' }}</p>
                  @if (item.coupon_code) {
                    <span class="deal-code">CODE: {{ item.coupon_code }}</span>
                  }
                  <div class="deal-action-row">
                    <span class="deal-available"><i></i> Available now</span>
                    @if (item.link_url) {
                      <!-- The admin's link and button text (Admin Panel > Exclusive Offers). -->
                      <a [appContentLink]="item.link_url">
                        {{ (item.button_text || 'View offer').toUpperCase() }}
                        <ion-icon name="chevron-forward-outline" aria-hidden="true" />
                      </a>
                    } @else {
                      <a [routerLink]="offerProduct(item) ? ['/product', offerProduct(item)!.id] : ['/tabs/catalog']">
                        {{ item.button_text ? item.button_text.toUpperCase() : matchedProduct ? 'VIEW PRODUCT' : 'SHOP CATALOG' }}
                        <ion-icon name="chevron-forward-outline" aria-hidden="true" />
                      </a>
                    }
                  </div>
                </div>
              </article>
            } @empty {
              <p class="deal-empty">No offers available right now.</p>
            }
          </section>

          <section class="deal-footer">
            <h2>Your regulars, now cheaper</h2>
            <p>Stock more, spend less</p>
          </section>
        </main>
      } @else {
        <div class="sales-list">
          @for (item of items(); track item.id) {
            <div class="list-row">
              <div>
                <strong>{{ item.title || item.name || ('Promo #' + item.id) }}</strong>
                <div class="muted">{{ item.summary || item.description || '' }}</div>
              </div>
            </div>
          } @empty {
            <p class="muted">No {{ title.toLowerCase() }} right now.</p>
          }
        </div>
      }
    </ion-content>
  `,
  styles: [`
    ion-toolbar {
      --background: #fff;
      --border-width: 0;
    }

    ion-content {
      --background: #f5f7f1;
    }

    .deal-page {
      min-height: 100%;
      padding-bottom: 28px;
      background: #f5f7f1;
    }

    .deal-hero {
      position: relative;
      display: flex;
      min-height: 220px;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      color: #263c2c;
      background:
        radial-gradient(ellipse at 50% 115%, rgba(255, 255, 255, .88), transparent 59%),
        linear-gradient(180deg, #dfe9cd 0%, #f7f8e8 100%);
    }

    .deal-hero::before,
    .deal-hero::after {
      position: absolute;
      width: 160px;
      height: 160px;
      border: 1px solid rgba(60, 82, 56, .12);
      border-radius: 50%;
      content: '';
    }

    .deal-hero::before { top: -75px; left: -35px; }
    .deal-hero::after { right: -46px; bottom: -95px; }

    .deal-hero h1 {
      z-index: 1;
      margin: 4px 0 8px;
      color: #304b31;
      font-size: clamp(42px, 13vw, 64px);
      font-weight: 900;
      letter-spacing: .035em;
      line-height: 1;
      text-shadow: 2px 2px #f7f8e8, 4px 4px rgba(40, 68, 40, .35);
    }

    .deal-hero p {
      z-index: 1;
      margin: 0;
      padding: 8px 14px;
      border: 1px solid #4c6545;
      border-radius: 4px;
      color: #304b31;
      font-size: 17px;
      font-weight: 850;
      letter-spacing: .03em;
    }

    .deal-coin {
      position: absolute;
      display: grid;
      width: 56px;
      height: 56px;
      place-items: center;
      border: 2px solid rgba(47, 68, 45, .52);
      border-radius: 50%;
      color: #3c573b;
      font-size: 31px;
      font-weight: 800;
      box-shadow: inset 0 0 0 4px rgba(255, 255, 255, .28), 0 2px 7px rgba(32, 54, 34, .12);
      opacity: .72;
    }

    .deal-coin-left { top: 27px; left: 13%; transform: rotate(-18deg); }
    .deal-coin-right { top: 28px; right: 10%; transform: rotate(15deg); }
    .deal-coin-small { bottom: 17px; left: 4%; width: 42px; height: 42px; font-size: 24px; }

    .deal-carousel {
      display: flex;
      gap: 16px;
      overflow-x: auto;
      padding: 18px 24px 30px;
      scroll-snap-type: x mandatory;
      scrollbar-width: none;
    }

    .deal-carousel::-webkit-scrollbar { display: none; }

    .deal-card {
      position: relative;
      flex: 0 0 min(78vw, 340px);
      overflow: visible;
      padding: 9px;
      border: 1px solid #e3e8df;
      border-radius: 27px;
      background: #fff;
      box-shadow: 0 8px 24px rgba(42, 59, 41, .08);
      scroll-snap-align: center;
    }

    .deal-media {
      position: relative;
      height: min(72vw, 310px);
      min-height: 240px;
      overflow: visible;
      border-radius: 21px;
      background: linear-gradient(145deg, #b5c6b0, #3e5944);
    }

    .deal-media > img {
      width: 100%;
      height: 100%;
      border-radius: 21px;
      background: #fff;
      object-fit: contain;
    }

    .deal-art-placeholder {
      position: relative;
      display: grid;
      width: 100%;
      height: 100%;
      place-items: center;
      overflow: hidden;
      border-radius: 21px;
      color: #e8eedf;
      background: radial-gradient(ellipse at 50% 25%, #8da68a, #405a45 78%);
    }

    .deal-art-placeholder ion-icon { font-size: 92px; opacity: .88; }
    .placeholder-spark { position: absolute; top: 18%; left: 20%; color: #f2f2d8; font-size: 25px; }
    .placeholder-spark-bottom { top: auto; right: 19%; bottom: 18%; left: auto; font-size: 18px; }

    .deal-discount {
      position: absolute;
      top: -16px;
      left: -13px;
      display: grid;
      width: 88px;
      height: 88px;
      padding: 12px;
      place-items: center;
      clip-path: polygon(50% 0%, 61% 13%, 78% 6%, 82% 24%, 99% 31%, 90% 49%, 100% 65%, 82% 73%, 84% 92%, 64% 88%, 50% 100%, 37% 87%, 18% 94%, 17% 75%, 0 65%, 10% 49%, 1% 32%, 19% 23%, 22% 5%, 40% 13%);
      color: #1d291d;
      background: #f4f3d7;
      font-size: 17px;
      font-weight: 900;
      line-height: 1.1;
      text-align: center;
      filter: drop-shadow(0 4px 5px rgba(0, 0, 0, .18));
    }

    .deal-copy { padding: 12px 4px 4px; }
    .deal-copy > strong { display: block; color: #172016; font-size: 18px; font-weight: 700; }
    .deal-copy > p { min-height: 38px; margin: 5px 0 9px; color: #687268; font-size: 14px; line-height: 1.4; }

    .deal-code {
      display: inline-flex;
      margin-bottom: 10px;
      padding: 5px 9px;
      border: 1px dashed #91a28b;
      border-radius: 7px;
      color: #3d5f3e;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: .05em;
    }

    .deal-action-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .deal-available { display: flex; align-items: center; gap: 6px; color: #64855c; font-size: 12px; font-weight: 700; }
    .deal-available i { width: 8px; height: 8px; border-radius: 50%; background: #74a35d; }
    .deal-action-row a {
      display: inline-flex;
      min-height: 44px;
      align-items: center;
      gap: 5px;
      padding: 0 13px;
      border: 1.5px solid #4b7050;
      border-radius: 12px;
      color: #426747;
      font-size: 12px;
      font-weight: 800;
      text-decoration: none;
    }

    .deal-action-row a ion-icon { font-size: 16px; }
    .deal-empty { flex: 1 0 100%; padding: 28px 8px; color: #64748b; text-align: center; }
    .deal-footer { padding: 22px 24px 8px; background: linear-gradient(180deg, #e8f1d8, #f5f7f1); }
    .deal-footer h2 { margin: 0; color: #18211a; font-size: 22px; }
    .deal-footer p { margin: 6px 0 0; color: #4d704c; font-weight: 600; }
    .sales-list { padding: 16px; }
  `]
})
export class PromosPage {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  kind = this.route.snapshot.url[0]?.path || 'sales';
  title = this.kind === 'offers' ? 'Offers' : 'Sales';
  items = signal<Offer[]>([]);
  products = signal<Product[]>([]);

  constructor() {
    const req = this.kind === 'offers' ? this.api.offers() : this.api.sales();
    void req
      .toPromise()
      .then((res) => this.items.set(res?.items || res?.data || res || []))
      .catch(() => this.items.set([]));
    if (this.kind === 'offers') {
      void this.api.products({ pageSize: 100 }).toPromise()
        .then((res) => this.products.set(res?.items || []))
        .catch(() => this.products.set([]));
    }
  }

  offerProduct(offer: Offer) {
    const excluded = new Set(['deal', 'offer', 'flat', 'save', 'off', 'extra', 'additional', 'buyer', 'group', 'order', 'eligible', 'your', 'the', 'for', 'on', 'and', 'next', 'welcome']);
    const words = `${offer.title || ''} ${offer.description || ''}`.toLowerCase().match(/[a-z0-9]+/g) || [];
    const terms = new Set(words.filter((word) => word.length > 2 && !excluded.has(word)));
    let best: Product | null = null;
    let bestScore = 0;
    for (const product of this.products()) {
      if (!product.image_url || product.image_url.endsWith('/dummy-product.svg') || product.image_url === 'dummy-product.svg') continue;
      const productWords = product.name.toLowerCase().match(/[a-z0-9]+/g) || [];
      const score = productWords.filter((word) => terms.has(word)).length;
      if (score > bestScore) {
        best = product;
        bestScore = score;
      }
    }
    return bestScore ? best : null;
  }

  /** The offer's own banner from the Admin Panel, otherwise a picture of the product it is about. */
  offerImage(offer: Offer) {
    return mediaUrl(offer.image_url) || mediaUrl(this.offerProduct(offer)?.image_url);
  }

  discountLabel(offer: Offer) {
    return offer.discount_type === 'percent' && offer.discount_value
      ? `${offer.discount_value}% OFF`
      : 'DEAL OF THE DAY';
  }
}
