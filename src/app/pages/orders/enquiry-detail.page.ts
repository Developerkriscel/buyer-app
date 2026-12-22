import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { formatDate, formatDateTime } from '../../core/format';
import { mediaUrl } from '../../core/media-url';
import { statusBadge } from '../../core/status-badge';

interface Enquiry {
  id: number;
  reference: string;
  category: string;
  subject: string;
  status: string;
  created_at: string;
  product_id?: number | null;
}

interface EnquiryMessage {
  id: number;
  author_role: string;
  author_name?: string | null;
  body: string;
  created_at: string;
}

/** A product asked about in an enquiry. Its price is not shown: our reply quotes it. */
interface EnquiryItem {
  id: number;
  product_id?: number | null;
  name: string;
  qty: number;
}

interface Attachment {
  id: number;
  name: string;
  url: string;
  mime?: string | null;
}

@Component({
  selector: 'app-enquiry-detail',
  standalone: true,
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner],
  styleUrls: ['./orders-shared.scss'],
  styles: [
    `
      .eq-subject {
        margin: 12px 0 2px;
        color: #0f172a;
        font-size: var(--bc-fs-md);
        font-weight: 600;
        line-height: 1.35;
      }
      .eq-category {
        margin: 0;
        color: #64748b;
        font-size: var(--bc-fs-sm);
      }
      .eq-product {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-top: 10px;
        color: #2563eb;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        text-decoration: none;
      }
      .eq-label {
        margin: 20px 4px 10px;
        color: #64748b;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.12em;
        text-transform: uppercase;
      }
      .eq-message {
        max-width: 86%;
        margin-bottom: 10px;
        padding: 10px 12px;
        border: 1px solid #e2e8f0;
        border-radius: 14px 14px 14px 4px;
        background: #fff;
      }
      .eq-message.mine {
        margin-left: auto;
        border-color: #bfdbfe;
        border-radius: 14px 14px 4px 14px;
        background: #eff6ff;
      }
      .eq-author {
        display: block;
        margin-bottom: 4px;
        color: #64748b;
        font-size: var(--bc-fs-xs);
      }
      .eq-author strong {
        color: #334155;
        font-weight: 600;
      }
      .eq-message p {
        margin: 0;
        color: #1e293b;
        font-size: var(--bc-fs-sm);
        line-height: 1.45;
        white-space: pre-line;
      }
      .eq-item {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 0;
      }
      .eq-item + .eq-item {
        border-top: 1px solid #f1f5f9;
      }
      .eq-item-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .eq-item-name {
        color: #1e293b;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        line-height: 1.35;
        text-decoration: none;
      }
      a.eq-item-name {
        color: #1d4ed8;
      }
      .eq-item-meta {
        color: #64748b;
        font-size: var(--bc-fs-xs);
      }
      .eq-item-qty {
        flex: none;
        color: #0f172a;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
        white-space: nowrap;
      }
      .eq-price-note {
        display: flex;
        align-items: flex-start;
        gap: 6px;
        margin: 4px 0 0;
        padding-top: 10px;
        border-top: 1px dashed #e2e8f0;
        color: #64748b;
        font-size: var(--bc-fs-xs);
        line-height: 1.45;
      }
      .eq-price-note ion-icon {
        flex: none;
        margin-top: 1px;
        color: #2563eb;
        font-size: 15px;
      }
      .eq-photos {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
        margin-bottom: 8px;
      }
      .eq-photos a {
        display: block;
        overflow: hidden;
        aspect-ratio: 1;
        border-radius: 12px;
        background: #e2e8f0;
      }
      .eq-photos img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .eq-file {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 8px;
        padding: 10px 12px;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        background: #fff;
        color: #2563eb;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        text-decoration: none;
      }
      .eq-file span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/enquiries" /></ion-buttons>
        <ion-title class="oe-title">Enquiry</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="bc-page">
      <div class="oe-body">
        @if (enquiry(); as item) {
          <section class="oe-card">
            <div class="oe-top">
              <div class="oe-heading">
                <strong>Enquiry <span class="oe-ref">#{{ item.reference }}</span></strong>
                <span class="oe-date">{{ formatDate(item.created_at) }}</span>
              </div>
              <span [class]="'oe-chip chip-' + badge(item.status).tone">
                <ion-icon [name]="badge(item.status).icon" aria-hidden="true" />{{ item.status }}
              </span>
            </div>
            <h2 class="eq-subject">{{ item.subject }}</h2>
            <p class="eq-category">{{ item.category }} enquiry</p>
            @if (item.product_id && !items().length) {
              <a class="eq-product" [routerLink]="['/product', item.product_id]">
                View product <ion-icon name="chevron-forward-outline" aria-hidden="true" />
              </a>
            }
          </section>

          @if (items().length) {
            <p class="eq-label">Products</p>
            <section class="oe-card">
              @for (line of items(); track line.id) {
                <div class="eq-item">
                  <div class="eq-item-info">
                    @if (line.product_id) {
                      <a class="eq-item-name" [routerLink]="['/product', line.product_id]">{{ line.name }}</a>
                    } @else {
                      <span class="eq-item-name">{{ line.name }}</span>
                    }
                  </div>
                  <span class="eq-item-qty">Qty {{ line.qty }}</span>
                </div>
              }
              <p class="eq-price-note">
                <ion-icon name="information-circle-outline" aria-hidden="true" />
                <span>Prices, delivery and taxes come in our reply.</span>
              </p>
            </section>
          }

          @if (photos().length) {
            <p class="eq-label">Photos</p>
            <div class="eq-photos">
              @for (file of photos(); track file.id) {
                <a [href]="mediaUrl(file.url)" target="_blank" rel="noopener" [attr.aria-label]="'Open photo ' + file.name">
                  <img [src]="mediaUrl(file.url)" [alt]="file.name" loading="lazy" />
                </a>
              }
            </div>
          }
          @if (documents().length) {
            <p class="eq-label">Attachments</p>
            @for (file of documents(); track file.id) {
              <a class="eq-file" [href]="mediaUrl(file.url)" target="_blank" rel="noopener">
                <ion-icon name="attach-outline" aria-hidden="true" /><span>{{ file.name }}</span>
              </a>
            }
          }

          <p class="eq-label">Conversation</p>
          @for (message of messages(); track message.id) {
            <div class="eq-message" [class.mine]="message.author_role === 'buyer'">
              <span class="eq-author">
                <strong>{{ message.author_role === 'buyer' ? 'You' : message.author_name || 'Krishna Overseas' }}</strong>
                · {{ formatDateTime(message.created_at) }}
              </span>
              <p>{{ message.body }}</p>
            </div>
          } @empty {
            <p class="oe-note">No messages yet.</p>
          }

        } @else if (failed()) {
          <p class="oe-note">This enquiry could not be loaded. Go back and try again.</p>
        } @else {
          <div class="oe-status"><ion-spinner name="crescent" /></div>
        }
      </div>
    </ion-content>
  `
})
export class EnquiryDetailPage {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);

  enquiry = signal<Enquiry | null>(null);
  messages = signal<EnquiryMessage[]>([]);
  attachments = signal<Attachment[]>([]);
  items = signal<EnquiryItem[]>([]);
  /** Photos show as thumbnails; other files as links. */
  photos = computed(() => this.attachments().filter((file) => (file.mime || '').startsWith('image/')).sort((a, b) => a.id - b.id));
  documents = computed(() => this.attachments().filter((file) => !(file.mime || '').startsWith('image/')));
  failed = signal(false);

  formatDate = formatDate;
  formatDateTime = formatDateTime;
  mediaUrl = mediaUrl;
  badge = statusBadge;

  constructor() {
    void this.load(Number(this.route.snapshot.paramMap.get('id')));
  }

  private async load(id: number) {
    try {
      const res = await firstValueFrom(this.api.enquiry(id));
      this.enquiry.set(res?.enquiry || null);
      this.messages.set(res?.messages || []);
      this.attachments.set(res?.attachments || []);
      this.items.set(res?.items || []);
      this.failed.set(!res?.enquiry);
    } catch {
      this.failed.set(true);
    }
  }
}
