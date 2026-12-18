import { Component, inject, signal } from '@angular/core';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSpinner,
  IonTitle,
  IonToolbar,
  type ToastButton,
  ToastController
} from '@ionic/angular';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiService, BuyerDocuments } from '../../core/api.service';
import { formatDate, formatMoney } from '../../core/format';
import { apiErrorMessage } from '../../core/http-error';
import { blobErrorMessage, saveFile, shareFile } from '../../core/save-file';

/** Documents (Quick Access on Home): the buyer's invoices and payment receipts. Tapping one saves its PDF. */
@Component({
  selector: 'app-documents',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner, IonRefresher, IonRefresherContent],
  styleUrls: ['../orders/orders-shared.scss', './tracking-shared.scss'],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/tabs/home" /></ion-buttons>
        <ion-title class="oe-title">Documents</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="bc-page">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="oe-body">
        @if (!loaded()) {
          <div class="oe-status"><ion-spinner name="crescent" /></div>
        } @else if (failed()) {
          <div class="tk-retry">
            <p class="oe-note">Your documents could not be loaded.</p>
            <button type="button" class="oe-more" (click)="load()">Try again</button>
          </div>
        } @else if (docs(); as d) {
          <p class="tk-intro">Tap a document to download its PDF.</p>

          <h2 class="tk-section-title">Invoices <small>{{ d.invoices.length }}</small></h2>
          @for (invoice of d.invoices; track invoice.id) {
            <button
              type="button"
              class="tk-doc"
              [disabled]="busy() === 'invoice-' + invoice.id"
              [attr.aria-label]="'Download invoice ' + invoice.number"
              (click)="download('invoice', invoice.id, invoice.number)"
            >
              <span class="tk-icon"><ion-icon name="document-text-outline" aria-hidden="true" /></span>
              <span class="tk-doc-text">
                <strong>{{ invoice.number }}</strong>
                <span class="tk-sub">{{ formatDate(invoice.date) }} · ₹{{ formatMoney(invoice.amount) }} · {{ invoice.status }}</span>
              </span>
              <span class="tk-doc-action">
                @if (busy() === 'invoice-' + invoice.id) {
                  <ion-spinner name="crescent" />
                } @else {
                  <ion-icon name="download-outline" aria-hidden="true" />
                }
              </span>
            </button>
          } @empty {
            <p class="oe-note">No invoices yet.</p>
          }

          <h2 class="tk-section-title">Payment receipts <small>{{ d.receipts.length }}</small></h2>
          @for (receipt of d.receipts; track receipt.id) {
            <button
              type="button"
              class="tk-doc"
              [disabled]="busy() === 'receipt-' + receipt.id"
              [attr.aria-label]="'Download receipt ' + receipt.number"
              (click)="download('receipt', receipt.id, receipt.number)"
            >
              <span class="tk-icon"><ion-icon name="receipt-outline" aria-hidden="true" /></span>
              <span class="tk-doc-text">
                <strong>{{ receipt.number }}</strong>
                <span class="tk-sub">
                  {{ formatDate(receipt.date) }} · ₹{{ formatMoney(receipt.amount) }}{{ receipt.invoiceNumber ? ' · for ' + receipt.invoiceNumber : '' }}
                </span>
              </span>
              <span class="tk-doc-action">
                @if (busy() === 'receipt-' + receipt.id) {
                  <ion-spinner name="crescent" />
                } @else {
                  <ion-icon name="download-outline" aria-hidden="true" />
                }
              </span>
            </button>
          } @empty {
            <p class="oe-note">No payment receipts yet.</p>
          }
        }
      </div>
    </ion-content>
  `
})
export class DocumentsPage {
  private api = inject(ApiService);
  private toast = inject(ToastController);

  docs = signal<BuyerDocuments | null>(null);
  loaded = signal(false);
  failed = signal(false);
  /** The document being downloaded, as "invoice-12" or "receipt-3". */
  busy = signal<string | null>(null);

  formatDate = formatDate;
  formatMoney = formatMoney;

  constructor() {
    void this.load();
  }

  /** Quiet: keep showing the list while it reloads (pull to refresh). */
  async load(quiet = false) {
    if (!quiet) this.loaded.set(false);
    this.failed.set(false);
    try {
      const res = await firstValueFrom(this.api.documents());
      this.docs.set({ invoices: res?.invoices || [], receipts: res?.receipts || [] });
    } catch {
      this.failed.set(true);
    } finally {
      this.loaded.set(true);
    }
  }

  async refresh(event: Event) {
    await this.load(true);
    await (event.target as HTMLIonRefresherElement | null)?.complete();
  }

  /** Saves the PDF: a download in the browser, Documents/Buyer Connect on the phone. */
  async download(kind: 'invoice' | 'receipt', id: number, number: string) {
    if (this.busy()) return;
    this.busy.set(`${kind}-${id}`);
    const fileName = `${number.replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;
    const request: Observable<Blob> = kind === 'invoice' ? this.api.invoicePdf(id) : this.api.paymentReceipt(id);
    try {
      const blob = await firstValueFrom(request);
      const result = await saveFile(blob, fileName);
      if (result.kind === 'saved') {
        await this.showToast(`Saved ${fileName} to ${result.location}`, 'success', [
          { text: 'Share', handler: () => void shareFile(result.uri, fileName) }
        ]);
      } else if (result.kind === 'downloaded') {
        await this.showToast(`Downloading ${fileName}`, 'success');
      }
    } catch (error) {
      const fallback = kind === 'invoice' ? 'Could not download the invoice PDF.' : 'Could not download the receipt.';
      await this.showToast((await blobErrorMessage(error)) || apiErrorMessage(error, fallback), 'danger');
    } finally {
      this.busy.set(null);
    }
  }

  private async showToast(message: string, color: 'success' | 'danger', buttons?: ToastButton[]) {
    const toast = await this.toast.create({ message, color, buttons, duration: buttons ? 6000 : 3000, position: 'bottom' });
    await toast.present();
  }
}
