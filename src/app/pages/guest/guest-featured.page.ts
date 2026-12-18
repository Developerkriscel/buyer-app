import { Component, inject, signal } from '@angular/core';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { GuestLoginCtaComponent } from '../../components/guest/guest-login-cta.component';
import { ProductCardComponent } from '../../components/product-card.component';
import { ApiService, type PublicProduct } from '../../core/api.service';

/** Every featured product (Admin Panel > Featured Products), for guests. */
@Component({
  selector: 'app-guest-featured',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonSpinner, ProductCardComponent, GuestLoginCtaComponent],
  styleUrls: ['./guest.scss'],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/guest/home" /></ion-buttons>
        <ion-title>Featured Products</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="guest-page">
      <div class="guest-shell">
        <div class="section-head">
          <div>
            <h2>Featured Products</h2>
            <p>Picked by our team. Open one to see its details.</p>
          </div>
        </div>
        @if (products(); as list) {
          @if (list.length) {
            <div class="product-grid">
              @for (product of list; track product.id) {
                <app-product-card [product]="product" [link]="['/guest/product', product.id]" />
              }
            </div>
          } @else {
            <p class="empty-note">No featured products yet.</p>
          }
        } @else if (failed()) {
          <p class="load-error" role="alert">
            Featured products could not be loaded.<button type="button" class="retry" (click)="load()">Try again</button>
          </p>
        } @else {
          <div class="loading"><ion-spinner name="crescent" /></div>
        }
        <app-guest-login-cta class="guest-cta" heading="Want a quote?" text="Log in as a buyer to send an enquiry about any product. Our team replies with prices and delivery." />
      </div>
    </ion-content>
  `
})
export class GuestFeaturedPage {
  private api = inject(ApiService);
  products = signal<PublicProduct[] | null>(null);
  failed = signal(false);

  constructor() {
    void this.load();
  }

  async load() {
    this.failed.set(false);
    try {
      this.products.set((await firstValueFrom(this.api.publicHome())).featured);
    } catch {
      this.failed.set(true);
    }
  }
}
