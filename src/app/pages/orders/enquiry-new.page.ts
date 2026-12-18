import { Component, OnDestroy, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonTitle,
  IonToolbar,
  NavController,
  ToastController
} from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { apiErrorMessage } from '../../core/http-error';
import { PendingPhotos } from '../../core/pending-photos';
import { shrinkPhoto } from '../../core/shrink-photo';

interface ProductOption {
  id: number;
  name: string;
  sku?: string;
  pack_size?: string | null;
}

interface Photo {
  id: number;
  file: File;
  /** A local preview of the photo, until the enquiry is sent. */
  url: string;
}

/** The server takes up to 6 files of up to 8 MB each with an enquiry. */
const MAX_PHOTOS = 6;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

@Component({
  selector: 'app-enquiry-new',
  standalone: true,
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner],
  styleUrls: ['../profile/profile-shared.scss', './orders-shared.scss'],
  styles: [
    `
      .optional {
        color: #94a3b8;
        font-weight: 500;
        letter-spacing: 0;
        text-transform: none;
      }
      .topic-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .topic-chip {
        padding: 8px 14px;
        border: 1px solid #e2e8f0;
        border-radius: 999px;
        background: #fff;
        color: #334155;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        cursor: pointer;
      }
      .topic-chip.active {
        border-color: #2563eb;
        background: #2563eb;
        color: #fff;
      }
      .pf-field.last {
        margin-bottom: 0;
      }
      .hint {
        margin: 10px 0 0;
        color: #64748b;
        font-size: var(--bc-fs-sm);
        line-height: 1.45;
      }
      .pf-card > .hint:first-child {
        margin-top: 0;
      }
      .search-field {
        margin-bottom: 0;
      }
      .result {
        display: flex;
        flex-direction: column;
        gap: 2px;
        width: 100%;
        padding: 10px 2px;
        border: 0;
        border-bottom: 1px solid #f1f5f9;
        background: none;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .result:last-child {
        border-bottom: 0;
      }
      .result strong,
      .picked-text strong {
        color: #1e293b;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
      }
      .result small,
      .picked-text small {
        color: #64748b;
        font-size: var(--bc-fs-xs);
      }
      .picked {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .picked-icon {
        display: grid;
        flex: none;
        width: 44px;
        height: 44px;
        place-items: center;
        border-radius: 12px;
        background: linear-gradient(145deg, #dbeafe, #bfdbfe);
        color: #1d4ed8;
        font-size: 22px;
      }
      .picked-text {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .picked-remove {
        display: grid;
        flex: none;
        width: 32px;
        height: 32px;
        place-items: center;
        border: 0;
        border-radius: 50%;
        background: #f1f5f9;
        color: #475569;
        font-size: 18px;
        cursor: pointer;
      }
      .photo-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
        margin-top: 12px;
      }
      .photo {
        position: relative;
        overflow: hidden;
        aspect-ratio: 1;
        border-radius: 12px;
        background: #f1f5f9;
      }
      .photo img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .photo-remove {
        position: absolute;
        top: 4px;
        right: 4px;
        display: grid;
        width: 28px;
        height: 28px;
        place-items: center;
        border: 0;
        border-radius: 50%;
        background: rgba(15, 23, 42, 0.65);
        color: #fff;
        font-size: 16px;
        cursor: pointer;
      }
      .photo-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-top: 12px;
      }
      .photo-button {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 46px;
        border: 1.5px dashed #93c5fd;
        border-radius: 12px;
        background: #eff6ff;
        color: #2563eb;
        font: inherit;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        cursor: pointer;
      }
      .photo-button:disabled {
        opacity: 0.6;
      }
      .photo-button ion-icon,
      .pf-button ion-icon {
        font-size: 18px;
      }
    `
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/enquiries" /></ion-buttons>
        <ion-title class="oe-title">Raise an enquiry</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="pf-page">
      <form class="pf-body" (ngSubmit)="submit()" novalidate>
        <p class="pf-label">What is it about?</p>
        <div class="topic-chips" role="radiogroup" aria-label="Enquiry type">
          @for (topic of topics; track topic) {
            <button
              type="button"
              role="radio"
              class="topic-chip"
              [class.active]="category() === topic"
              [attr.aria-checked]="category() === topic"
              (click)="category.set(topic)"
            >
              {{ topic }}
            </button>
          }
        </div>

        <p class="pf-label">Product <span class="optional">(optional)</span></p>
        <div class="pf-card padded">
          @if (product(); as item) {
            <div class="picked">
              <span class="picked-icon"><ion-icon name="cube-outline" aria-hidden="true" /></span>
              <span class="picked-text">
                <strong>{{ item.name }}</strong>
                <small>{{ productDetails(item) }}</small>
              </span>
              <button type="button" class="picked-remove" aria-label="Remove product" (click)="clearProduct()">
                <ion-icon name="close-outline" aria-hidden="true" />
              </button>
            </div>
          } @else {
            <label class="pf-field search-field">
              <input
                type="search"
                name="productQuery"
                autocomplete="off"
                placeholder="Search by product name or SKU"
                aria-label="Search products"
                [ngModel]="productQuery()"
                (ngModelChange)="searchProducts($event)"
                (keydown.enter)="$event.preventDefault()"
              />
            </label>
            @if (searching()) {
              <p class="hint">Searching…</p>
            } @else if (productQuery().trim() && !productResults().length) {
              <p class="hint">No products match "{{ productQuery().trim() }}".</p>
            }
            @for (item of productResults(); track item.id) {
              <button type="button" class="result" (click)="pickProduct(item)">
                <strong>{{ item.name }}</strong>
                <small>{{ productDetails(item) }}</small>
              </button>
            }
          }
        </div>

        <p class="pf-label">Your enquiry</p>
        <div class="pf-card padded">
          <label class="pf-field">
            <span>Subject</span>
            <input name="subject" maxlength="120" placeholder="e.g. Price for 200 cartons" [(ngModel)]="subject" (ngModelChange)="onSubjectInput($event)" />
          </label>
          <label class="pf-field last">
            <span>Message</span>
            <textarea
              name="message"
              rows="5"
              maxlength="2000"
              placeholder="Quantity, packing, delivery city, when you need it…"
              [(ngModel)]="message"
            ></textarea>
          </label>
        </div>

        <p class="pf-label">Photos <span class="optional">(optional, up to {{ maxPhotos }})</span></p>
        <div class="pf-card padded">
          <p class="hint">A photo of the product, its label or the packing you need helps us reply faster.</p>
          @if (photos().length) {
            <div class="photo-grid">
              @for (photo of photos(); track photo.id) {
                <div class="photo">
                  <img [src]="photo.url" [alt]="photo.file.name" />
                  <button type="button" class="photo-remove" aria-label="Remove photo" (click)="removePhoto(photo.id)">
                    <ion-icon name="close-outline" aria-hidden="true" />
                  </button>
                </div>
              }
            </div>
          }
          @if (photos().length < maxPhotos) {
            <div class="photo-actions">
              <button type="button" class="photo-button" [disabled]="processing()" (click)="camera.click()">
                <ion-icon name="camera-outline" aria-hidden="true" />Take photo
              </button>
              <button type="button" class="photo-button" [disabled]="processing()" (click)="gallery.click()">
                <ion-icon name="images-outline" aria-hidden="true" />From gallery
              </button>
            </div>
          }
          @if (processing()) {
            <p class="hint">Preparing photos…</p>
          }
          <!-- On the phone, "capture" opens the camera; without it, the gallery. -->
          <input #camera type="file" accept="image/*" capture="environment" hidden (change)="addPhotos($event)" />
          <input #gallery type="file" accept="image/*" multiple hidden (change)="addPhotos($event)" />
        </div>

        @if (error()) {
          <p class="pf-message error" role="alert">{{ error() }}</p>
        }
        <button type="submit" class="pf-button" [disabled]="busy() || processing()">
          @if (busy()) {
            <ion-spinner name="crescent" /> Sending…
          } @else {
            <ion-icon name="send-outline" aria-hidden="true" /> Send enquiry
          }
        </button>
      </form>
    </ion-content>
  `
})
export class EnquiryNewPage implements OnDestroy {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private nav = inject(NavController);
  private toast = inject(ToastController);
  private pendingPhotos = inject(PendingPhotos);

  readonly topics = ['Product', 'Price quote', 'Bulk order', 'Shipping', 'Other'];
  readonly maxPhotos = MAX_PHOTOS;

  category = signal('Product');
  product = signal<ProductOption | null>(null);
  productQuery = signal('');
  productResults = signal<ProductOption[]>([]);
  searching = signal(false);
  subject = '';
  message = '';
  photos = signal<Photo[]>([]);
  processing = signal(false);
  busy = signal(false);
  error = signal('');

  /** Once the buyer types a subject, choosing a product no longer fills it in. */
  private subjectEdited = false;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private searchId = 0;
  private photoId = 0;

  constructor() {
    // "Enquire about this product" on a product page opens this page with the product chosen.
    const productId = Number(this.route.snapshot.queryParamMap.get('productId'));
    if (productId) void this.preselect(productId);
    // The camera button in a search bar opens this page with the photo taken.
    const handed = this.pendingPhotos.take();
    if (handed.length) {
      this.subject = 'Product in my photo';
      this.message = 'Please send the price and availability of the product in this photo.';
      void this.addFiles(handed);
    }
  }

  ngOnDestroy() {
    clearTimeout(this.searchTimer);
    for (const photo of this.photos()) URL.revokeObjectURL(photo.url);
  }

  productDetails(item: ProductOption) {
    return [item.sku, item.pack_size].filter(Boolean).join(' · ');
  }

  searchProducts(value: string) {
    this.productQuery.set(value);
    clearTimeout(this.searchTimer);
    const query = value.trim();
    const searchId = ++this.searchId;
    if (!query) {
      this.productResults.set([]);
      this.searching.set(false);
      return;
    }
    this.searching.set(true);
    this.searchTimer = setTimeout(async () => {
      try {
        const res = await firstValueFrom(this.api.products({ q: query, pageSize: 6 }));
        if (searchId === this.searchId) this.productResults.set(res?.items || []);
      } catch {
        if (searchId === this.searchId) this.productResults.set([]);
      } finally {
        if (searchId === this.searchId) this.searching.set(false);
      }
    }, 300);
  }

  pickProduct(item: ProductOption) {
    this.product.set(item);
    this.productQuery.set('');
    this.productResults.set([]);
    if (!this.subjectEdited) this.subject = `Enquiry about ${item.name}`;
  }

  clearProduct() {
    this.product.set(null);
    if (!this.subjectEdited) this.subject = '';
  }

  onSubjectInput(value: string) {
    this.subjectEdited = value.trim() !== '';
  }

  async addPhotos(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    // Cleared, so the same photo can be chosen again after removing it.
    input.value = '';
    await this.addFiles(files);
  }

  private async addFiles(files: File[]) {
    if (!files.length) return;
    this.error.set('');
    this.processing.set(true);
    try {
      for (const file of files) {
        if (this.photos().length >= MAX_PHOTOS) {
          this.error.set(`You can add up to ${MAX_PHOTOS} photos.`);
          break;
        }
        const photo = await shrinkPhoto(file);
        if (!photo.type.startsWith('image/')) {
          this.error.set(`${file.name || 'That file'} is not a photo.`);
          continue;
        }
        if (photo.size > MAX_PHOTO_BYTES) {
          this.error.set(`${file.name || 'That photo'} is larger than 8 MB.`);
          continue;
        }
        this.photos.update((list) => [...list, { id: ++this.photoId, file: photo, url: URL.createObjectURL(photo) }]);
      }
    } finally {
      this.processing.set(false);
    }
  }

  removePhoto(id: number) {
    const photo = this.photos().find((item) => item.id === id);
    if (photo) URL.revokeObjectURL(photo.url);
    this.photos.update((list) => list.filter((item) => item.id !== id));
  }

  async submit() {
    const subject = this.subject.trim();
    const message = this.message.trim();
    if (!subject) return this.error.set('Add a subject for your enquiry.');
    if (!message) return this.error.set('Write your message: what do you need?');
    this.error.set('');
    this.busy.set(true);
    const form = new FormData();
    form.append('category', this.category());
    form.append('subject', subject);
    form.append('description', message);
    const product = this.product();
    if (product) form.append('productId', String(product.id));
    for (const photo of this.photos()) form.append('files', photo.file, photo.file.name);
    try {
      const res = await firstValueFrom(this.api.createEnquiry(form));
      const toast = await this.toast.create({
        message: `Enquiry ${res?.reference || ''} sent. We'll reply here.`,
        duration: 2500,
        position: 'bottom',
        color: 'success'
      });
      void toast.present();
      // Replaces this form, so Back from the enquiry goes to the list, not to the sent form.
      void this.nav.navigateForward(['/enquiries', res.id], { replaceUrl: true });
    } catch (error) {
      this.error.set(apiErrorMessage(error, 'Your enquiry could not be sent. Please try again.'));
    } finally {
      this.busy.set(false);
    }
  }

  private async preselect(productId: number) {
    try {
      const res = await firstValueFrom(this.api.product(productId));
      const item = res?.product;
      if (item && !this.product()) this.pickProduct({ id: item.id, name: item.name, sku: item.sku, pack_size: item.pack_size });
    } catch {
      // The buyer can still search for the product.
    }
  }
}
