import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';
import { ApiService } from '../../core/api.service';
import { formatDate, formatMoney, statusClasses } from '../../core/format';

interface Invoice {
  id: number;
  invoiceNumber: string;
  dueDate: string;
  totalAmount: number;
  pendingAmount: number;
  status: string;
}

@Component({
  selector: 'app-invoices',
  standalone: true,
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/home" /></ion-buttons>
        <ion-title>Invoices</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="bc-page">
      <div style="padding:16px">
        <div class="bc-card" style="margin-bottom:12px">
          <div class="muted">Outstanding balance</div>
          <div class="bc-amount">₹{{ formatMoney(outstanding()) }}</div>
        </div>

        @if (error()) {
          <p class="muted">{{ error() }}</p>
        }

        @for (inv of items(); track inv.id) {
          <a class="list-row" [routerLink]="['/invoices', inv.id]" style="text-decoration:none;color:inherit">
            <div>
              <strong>{{ inv.invoiceNumber }}</strong>
              <div class="muted">Due {{ formatDate(inv.dueDate) }}</div>
              <span [class]="'status-pill ' + statusClasses(inv.status)" style="margin-top:6px">{{ inv.status }}</span>
            </div>
            <div style="text-align:right">
              <div class="price">₹{{ formatMoney(inv.totalAmount) }}</div>
              @if (inv.pendingAmount > 0) {
                <div class="muted">₹{{ formatMoney(inv.pendingAmount) }} pending</div>
              } @else {
                <div class="muted">Fully paid</div>
              }
            </div>
          </a>
        } @empty {
          @if (!error()) {
            <p class="muted">No invoices yet.</p>
          }
        }
      </div>
    </ion-content>
  `
})
export class InvoicesPage {
  private api = inject(ApiService);
  items = signal<Invoice[]>([]);
  outstanding = signal(0);
  error = signal('');

  formatDate = formatDate;
  formatMoney = formatMoney;
  statusClasses = statusClasses;

  constructor() {
    void this.api
      .invoices({})
      .toPromise()
      .then((res) => {
        this.items.set(res?.items || []);
        this.outstanding.set(res?.outstanding || 0);
      })
      .catch(() => this.error.set('Invoices could not be loaded. Please try again later.'));
  }
}
