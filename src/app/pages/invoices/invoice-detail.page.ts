import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ToastController,
  type ToastButton
} from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { formatDate, formatMoney, statusClasses } from '../../core/format';
import { apiErrorMessage } from '../../core/http-error';
import { blobErrorMessage, saveFile, shareFile } from '../../core/save-file';

interface InvoiceDetail {
  invoice: {
    id: number;
    invoiceNumber: string;
    invoiceDate: string;
    dueDate: string;
    totalAmount: number;
    paidAmount: number;
    pendingAmount: number;
    status: string;
  };
  items: Array<{ id: number; description: string; qty: number; unit_price: number }>;
  payments: Array<{ id: number; amount: number; method: string; paid_at: string; reference: string; receipt_number: string }>;
  order: { id: number; order_number: string } | null;
}

@Component({
  selector: 'app-invoice-detail',
  standalone: true,
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner],
  styles: [
    `
      .detail-row {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 8px 0;
        border-top: 1px solid #e2e8f0;
        font-size: var(--bc-fs-md);
      }
      .detail-row span:first-child {
        color: var(--bc-muted);
      }
      .detail-row a {
        color: inherit;
      }
      .pdf-button {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        width: 100%;
        min-height: 48px;
        margin-top: 14px;
        padding: 0 16px;
        border: 0;
        border-radius: 12px;
        background: var(--bc-primary);
        color: #fff;
        font: inherit;
        font-size: var(--bc-fs-md);
        font-weight: 600;
        cursor: pointer;
      }
      .pdf-button:disabled {
        opacity: 0.6;
      }
      .pdf-button ion-icon {
        font-size: 20px;
      }
      .pdf-button ion-spinner {
        --color: currentColor;
        width: 20px;
        height: 20px;
      }
    `
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/invoices" /></ion-buttons>
        <ion-title>{{ detail()?.invoice?.invoiceNumber || 'Invoice' }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="bc-page">
      <div style="padding:16px">
        @if (detail(); as d) {
          <div class="bc-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px">
              <h2 style="margin:0">{{ d.invoice.invoiceNumber }}</h2>
              <span [class]="'status-pill ' + statusClasses(d.invoice.status)">{{ d.invoice.status }}</span>
            </div>
            <p class="bc-amount" style="margin:10px 0 12px">₹{{ formatMoney(d.invoice.totalAmount) }}</p>
            <div class="detail-row"><span>Invoice date</span><span>{{ formatDate(d.invoice.invoiceDate) }}</span></div>
            <div class="detail-row"><span>Due date</span><span>{{ formatDate(d.invoice.dueDate) }}</span></div>
            <div class="detail-row">
              <span>Order reference</span>
              @if (d.order) {
                <a [routerLink]="['/orders', d.order.id]">{{ d.order.order_number }}</a>
              } @else {
                <span>—</span>
              }
            </div>
            <div class="detail-row"><span>Total amount</span><strong>₹{{ formatMoney(d.invoice.totalAmount) }}</strong></div>
            <div class="detail-row"><span>Paid amount</span><span>₹{{ formatMoney(d.invoice.paidAmount) }}</span></div>
            <div class="detail-row"><span>Pending amount</span><strong>₹{{ formatMoney(d.invoice.pendingAmount) }}</strong></div>
          </div>

          <button type="button" class="pdf-button" [disabled]="downloading()" (click)="downloadPdf(d.invoice)">
            @if (downloading()) {
              <ion-spinner name="crescent" /> Preparing PDF…
            } @else {
              <ion-icon name="download-outline" /> Download PDF
            }
          </button>

          <h3 class="section-title" style="margin-top:20px">Items</h3>
          @for (line of d.items; track line.id) {
            <div class="list-row">
              <div>
                <strong>{{ line.description }}</strong>
                <div class="muted">{{ line.qty }} × ₹{{ formatMoney(line.unit_price) }}</div>
              </div>
              <div class="price">₹{{ formatMoney(line.qty * line.unit_price) }}</div>
            </div>
          } @empty {
            <p class="muted">No line items on this invoice.</p>
          }

          <h3 class="section-title" style="margin-top:20px">Payment history</h3>
          @for (payment of d.payments; track payment.id) {
            <div class="list-row">
              <div>
                <strong>{{ payment.receipt_number }}</strong>
                <div class="muted">{{ payment.method }} · {{ payment.reference }} · {{ formatDate(payment.paid_at) }}</div>
              </div>
              <div class="price">₹{{ formatMoney(payment.amount) }}</div>
            </div>
          } @empty {
            <p class="muted">No payments received yet.</p>
          }
        } @else if (error()) {
          <p class="muted">{{ error() }}</p>
        } @else {
          <p class="muted">Loading invoice…</p>
        }
      </div>
    </ion-content>
  `
})
export class InvoiceDetailPage {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastController);
  id = Number(this.route.snapshot.paramMap.get('id'));
  detail = signal<InvoiceDetail | null>(null);
  error = signal('');
  downloading = signal(false);

  formatDate = formatDate;
  formatMoney = formatMoney;
  statusClasses = statusClasses;

  constructor() {
    void this.api
      .invoice(this.id)
      .toPromise()
      .then((res) => this.detail.set(res || null))
      .catch(() => this.error.set('This invoice could not be loaded.'));
  }

  async downloadPdf(invoice: InvoiceDetail['invoice']) {
    if (this.downloading()) return;
    this.downloading.set(true);
    const fileName = `${invoice.invoiceNumber.replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;
    try {
      const blob = await firstValueFrom(this.api.invoicePdf(invoice.id));
      const result = await saveFile(blob, fileName);
      if (result.kind === 'saved') {
        await this.showToast(`Saved ${fileName} to ${result.location}`, 'success', [
          { text: 'Share', handler: () => void shareFile(result.uri, fileName) }
        ]);
      } else if (result.kind === 'downloaded') {
        await this.showToast(`Downloading ${fileName}`, 'success');
      }
    } catch (error) {
      const message = (await blobErrorMessage(error)) || apiErrorMessage(error, 'Could not download the invoice PDF.');
      await this.showToast(message, 'danger');
    } finally {
      this.downloading.set(false);
    }
  }

  private async showToast(message: string, color: 'success' | 'danger', buttons?: ToastButton[]) {
    const toast = await this.toast.create({ message, color, buttons, duration: buttons ? 6000 : 3000, position: 'bottom' });
    await toast.present();
  }
}
