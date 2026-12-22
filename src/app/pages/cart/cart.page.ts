import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonTitle,
  IonToolbar,
  NavController,
  ToastController
} from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { QtyStepperComponent } from '../../components/qty-stepper.component';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { CartLine, clampQty } from '../../core/cart.service';
import { categoryIcon, categoryTone } from '../../core/category-icons';
import { apiErrorMessage } from '../../core/http-error';
import { mediaUrl } from '../../core/media-url';

const NOTE_LIMIT = 500;
/** Enquiries sent here are filed under this topic; the enquiry page shows it as "Order enquiry". */
const ENQUIRY_CATEGORY = 'Order';
const DEFAULT_MESSAGE = 'Please confirm the price and availability for this product.';

/** "Cocktail Samosa × 2", or "Cocktail Samosa and 2 more products". */
function enquirySubject(lines: CartLine[]) {
  const [first] = lines;
  const more = lines.length - 1;
  const subject = more ? `${first.name} and ${more} more ${more === 1 ? 'product' : 'products'}` : `${first.name} × ${first.qty}`;
  return subject.length > 120 ? subject.slice(0, 119) + '…' : subject;
}

/**
 * Send enquiry, at /enquire?productId=<id>&qty=<n>: asks the team about one product and quantity. Product cards and
 * the product page no longer link here (buyers use Raise an enquiry, /enquiries/new); a link set in the Admin Panel
 * still can. The team replies with price and availability; no prices are
 * shown here. (This page used to be the cart, which has been removed: buyers only send enquiries.)
 */
@Component({
  selector: 'app-cart',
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
    IonSpinner,
    QtyStepperComponent
  ],
  styles: [
    `
      ion-toolbar {
        --background: #fff;
        --border-width: 0;
      }
      .ct-body {
        padding: 14px 16px 24px;
      }
      .label {
        margin: 20px 4px 8px;
        color: #64748b;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.12em;
        text-transform: uppercase;
      }
      .label:first-child {
        margin-top: 4px;
      }
      .card {
        margin-bottom: 10px;
        padding: 12px;
        border: 1px solid #e2e8f0;
        border-radius: 16px;
        background: #fff;
        box-shadow: 0 4px 14px rgba(15, 23, 42, 0.05);
      }
      .line {
        display: flex;
        gap: 10px;
      }
      .line.bad {
        border-color: #fca5a5;
        background: #fffafa;
      }
      .thumb {
        display: grid;
        width: 56px;
        height: 56px;
        flex: none;
        overflow: hidden;
        place-items: center;
        border-radius: 12px;
      }
      .thumb ion-icon {
        font-size: 26px;
      }
      .thumb img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .line-info {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .line-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
      }
      .line-name {
        color: #1e293b;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        line-height: 1.35;
        text-decoration: none;
      }
      .line-meta {
        color: #64748b;
        font-size: var(--bc-fs-xs);
        line-height: 1.35;
      }
      .line-actions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 6px;
      }
      .line-error {
        margin: 6px 0 0;
        color: #b91c1c;
        font-size: var(--bc-fs-xs);
        font-weight: 600;
      }
      .address {
        display: flex;
        align-items: flex-start;
        gap: 10px;
      }
      .address > ion-icon {
        flex: none;
        margin-top: 1px;
        color: #2563eb;
        font-size: 20px;
      }
      .address div {
        flex: 1;
        min-width: 0;
      }
      .address strong {
        display: block;
        color: #0f172a;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
      }
      .address span {
        color: #475569;
        font-size: var(--bc-fs-xs);
        line-height: 1.45;
      }
      .address a {
        flex: none;
        color: #2563eb;
        font-size: var(--bc-fs-xs);
        font-weight: 600;
        text-decoration: none;
      }
      textarea {
        display: block;
        width: 100%;
        min-height: 76px;
        padding: 10px 12px;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        background: #fff;
        color: #0f172a;
        font: inherit;
        font-size: var(--bc-fs-sm);
        line-height: 1.45;
        resize: vertical;
      }
      textarea:focus {
        border-color: #93c5fd;
        outline: 2px solid #dbeafe;
      }
      .count {
        display: block;
        margin: 4px 4px 0;
        color: #94a3b8;
        font-size: var(--bc-fs-xs);
        text-align: right;
      }
      .sum-row {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 4px 0;
        color: #475569;
        font-size: var(--bc-fs-sm);
      }
      .sum-row strong {
        color: #0f172a;
        font-weight: 600;
        text-align: right;
      }
      .sum-row.total {
        margin-top: 6px;
        padding-top: 10px;
        border-top: 1px dashed #e2e8f0;
        color: #0f172a;
        font-size: var(--bc-fs-md);
        font-weight: 700;
      }
      .sum-row.total strong {
        font-weight: 800;
      }
      .pay-note {
        display: flex;
        gap: 8px;
        margin: 4px 4px 0;
        color: #64748b;
        font-size: var(--bc-fs-xs);
        line-height: 1.45;
      }
      .pay-note ion-icon {
        flex: none;
        margin-top: 1px;
        color: #2563eb;
        font-size: 15px;
      }
      .error {
        margin: 0 0 12px;
        padding: 10px 12px;
        border: 1px solid #fecaca;
        border-radius: 12px;
        background: #fef2f2;
        color: #b91c1c;
        font-size: var(--bc-fs-sm);
        line-height: 1.4;
      }
      .empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: 56px 24px;
        text-align: center;
      }
      .empty-icon {
        display: grid;
        width: 76px;
        height: 76px;
        place-items: center;
        border-radius: 50%;
        background: #eff6ff;
        color: #2563eb;
        font-size: 34px;
      }
      .empty h2 {
        margin: 16px 0 4px;
        color: #0f172a;
        font-size: var(--bc-fs-md);
        font-weight: 700;
      }
      .empty p {
        margin: 0 0 18px;
        color: #64748b;
        font-size: var(--bc-fs-sm);
      }
      .browse {
        padding: 11px 20px;
        border-radius: 12px;
        background: #2563eb;
        color: #fff;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
        text-decoration: none;
      }
      .status {
        display: flex;
        justify-content: center;
        padding: 48px 0;
      }
      ion-footer.send-footer {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 16px calc(10px + var(--ion-safe-area-bottom, 0px));
        background: #fff;
        border-top: 1px solid #eef2f7;
      }
      .footer-total {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
        line-height: 1.25;
      }
      .footer-total strong {
        color: #0f172a;
        font-size: var(--bc-fs-lg);
        font-weight: 800;
      }
      .footer-total span {
        color: #64748b;
        font-size: var(--bc-fs-xs);
      }
      .send {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-width: 150px;
        min-height: 46px;
        padding: 0 18px;
        border: 0;
        border-radius: 12px;
        background: #2563eb;
        box-shadow: 0 6px 16px rgba(37, 99, 235, 0.25);
        color: #fff;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
        cursor: pointer;
      }
      .send:disabled {
        opacity: 0.65;
        cursor: default;
      }
      .send ion-spinner {
        width: 18px;
        height: 18px;
        color: #fff;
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
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/tabs/catalog" /></ion-buttons>
        <ion-title>Enquiry</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="bc-page">
      @if (lines().length) {
        <div class="ct-body">
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }

          <p class="label">Product</p>
          @for (line of lines(); track line.productId) {
            <section class="card line" [class.bad]="badLine() === line.productId">
              <a [class]="'thumb ' + tone(line)" [routerLink]="['/product', line.productId]" tabindex="-1" aria-hidden="true">
                @if (imageFor(line); as src) {
                  <img [src]="src" alt="" (error)="markBroken(line.productId)" />
                } @else {
                  <ion-icon [name]="icon(line)" />
                }
              </a>
              <div class="line-info">
                <div class="line-top">
                  <a class="line-name" [routerLink]="['/product', line.productId]">{{ line.name }}</a>
                </div>
                @if (line.packSize) {
                  <span class="line-meta">Pack: {{ line.packSize }}</span>
                }
                <div class="line-actions">
                  <app-qty-stepper
                    size="sm"
                    [qty]="line.qty"
                    [label]="line.name"
                    (qtyChange)="setQty(line.productId, $event)"
                  />
                </div>
                @if (badLine() === line.productId) {
                  <p class="line-error">This product is no longer in the catalog.</p>
                }
              </div>
            </section>
          }

          <p class="label">Deliver to</p>
          <section class="card address">
            <ion-icon name="location-outline" aria-hidden="true" />
            <div>
              <strong>{{ buyer()?.company || buyer()?.name || 'Your company' }}</strong>
              <span>{{ buyer()?.address || 'No delivery address on your account yet.' }}</span>
            </div>
            <a routerLink="/account">Change</a>
          </section>

          <p class="label">Message for our team (optional)</p>
          <textarea
            [value]="note()"
            [maxLength]="noteLimit"
            placeholder="Ask about price, delivery date, packing or anything else"
            aria-label="Message for our team"
            (input)="note.set($any($event.target).value)"
          ></textarea>
          <span class="count">{{ note().length }}/{{ noteLimit }}</span>

          <p class="label">Summary</p>
          <section class="card">
            <div class="sum-row"><span>Products</span><strong>{{ lines().length }}</strong></div>
            <div class="sum-row"><span>Total quantity</span><strong>{{ packsLabel() }}</strong></div>
            <div class="sum-row total"><span>Price, delivery &amp; taxes</span><strong>In our reply</strong></div>
          </section>
          <p class="pay-note">
            <ion-icon name="information-circle-outline" aria-hidden="true" />
            <span>No payment now. Our team replies to your enquiry with prices, delivery and availability.</span>
          </p>
        </div>
      } @else if (loading()) {
        <div class="status"><ion-spinner name="crescent" /></div>
      } @else {
        <div class="empty">
          <span class="empty-icon"><ion-icon name="alert-circle-outline" aria-hidden="true" /></span>
          <h2>This product could not be loaded</h2>
          <p>{{ error() || 'Go back and try again.' }}</p>
          <a class="browse" routerLink="/tabs/catalog">Browse catalog</a>
        </div>
      }
    </ion-content>

    @if (lines().length) {
      <ion-footer class="send-footer">
        <div class="footer-total">
          <strong>{{ itemsLabel() }}</strong>
          <span>{{ packsLabel() }} · prices in our reply</span>
        </div>
        <button type="button" class="send" [disabled]="sending()" (click)="sendEnquiry()">
          @if (sending()) {
            <ion-spinner name="crescent" /> Sending…
          } @else {
            <ion-icon name="chatbubbles-outline" aria-hidden="true" /> Send enquiry
          }
        </button>
      </ion-footer>
    }
  `
})
export class CartPage {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private nav = inject(NavController);
  private toast = inject(ToastController);
  private route = inject(ActivatedRoute);
  private content = viewChild(IonContent);

  /** The product asked about. */
  readonly productId = Number(this.route.snapshot.queryParamMap.get('productId')) || null;
  private line = signal<CartLine | null>(null);

  lines = computed(() => {
    const line = this.line();
    return line ? [line] : [];
  });
  /** How many packs in all. */
  count = computed(() => this.lines().reduce((sum, line) => sum + line.qty, 0));
  itemsLabel = computed(() => `${this.lines().length} ${this.lines().length === 1 ? 'product' : 'products'}`);
  packsLabel = computed(() => `${this.count()} ${this.count() === 1 ? 'pack' : 'packs'}`);
  buyer = computed(() => this.auth.user()?.buyer || null);

  note = signal('');
  readonly noteLimit = NOTE_LIMIT;
  loading = signal(!!this.productId);
  sending = signal(false);
  error = signal('');
  /** The product the server refused, if any. */
  badLine = signal<number | null>(null);
  private brokenImages = signal(new Set<number>());

  constructor() {
    if (this.productId) void this.loadProduct(this.productId, Number(this.route.snapshot.queryParamMap.get('qty')) || 1);
  }

  private async loadProduct(productId: number, qty: number) {
    try {
      const [res, categories] = await Promise.all([
        firstValueFrom(this.api.product(productId)),
        firstValueFrom(this.api.categories()).catch(() => null)
      ]);
      const product = res?.product;
      if (!product) return;
      const names = new Map<number, string>((categories?.items || []).map((item: { id: number; name: string }) => [item.id, item.name]));
      this.line.set({
        productId: product.id,
        name: product.name,
        price: Number(product.price) || 0,
        mrp: product.mrp ?? null,
        packSize: product.pack_size ?? null,
        imageUrl: product.image_url ?? null,
        category: names.get(product.subcategory_id) || names.get(product.category_id) || null,
        qty: clampQty(qty)
      });
    } catch (err) {
      this.error.set(apiErrorMessage(err, 'This product could not be loaded.'));
    } finally {
      this.loading.set(false);
    }
  }

  setQty(productId: number, qty: number) {
    if (this.badLine() === productId && qty <= 0) this.clearError();
    this.line.update((line) => (line ? { ...line, qty: clampQty(qty) } : line));
  }

  /** Sends the product and quantity to the team as an enquiry, then opens it. */
  async sendEnquiry() {
    const lines = this.lines();
    if (!lines.length || this.sending()) return;
    this.sending.set(true);
    this.clearError();
    const form = new FormData();
    form.append('category', ENQUIRY_CATEGORY);
    form.append('subject', enquirySubject(lines));
    form.append('description', this.note().trim() || DEFAULT_MESSAGE);
    form.append('items', JSON.stringify(lines.map((line) => ({ productId: line.productId, qty: line.qty }))));
    try {
      const res = await firstValueFrom(this.api.createEnquiry(form));
      const toast = await this.toast.create({
        message: `Enquiry ${res.reference} sent. We will reply soon.`,
        duration: 3000,
        position: 'top',
        color: 'success'
      });
      await toast.present();
      await this.nav.navigateForward(['/enquiries', res.id], { replaceUrl: true });
    } catch (err) {
      const body = err instanceof HttpErrorResponse ? err.error : null;
      if (Number.isInteger(body?.productId)) this.badLine.set(body.productId);
      this.error.set(apiErrorMessage(err, 'Your enquiry could not be sent. Please try again.'));
      void this.content()?.scrollToTop(300);
    } finally {
      this.sending.set(false);
    }
  }

  private clearError() {
    this.error.set('');
    this.badLine.set(null);
  }

  icon(line: CartLine) {
    return categoryIcon(line.category);
  }

  tone(line: CartLine) {
    return categoryTone(line.category || line.name);
  }

  imageFor(line: CartLine) {
    return this.brokenImages().has(line.productId) ? null : mediaUrl(line.imageUrl);
  }

  markBroken(id: number) {
    this.brokenImages.update((ids) => new Set(ids).add(id));
  }

}
