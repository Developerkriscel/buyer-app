import { Component, inject, signal } from '@angular/core';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { AboutContentComponent } from '../../components/content/about-content.component';
import { GuestLoginCtaComponent } from '../../components/guest/guest-login-cta.component';
import { ApiService, type PublicHome } from '../../core/api.service';

/** About us for guests: the company's text, photos and highlights from the Admin Panel. */
@Component({
  selector: 'app-guest-about',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonSpinner, AboutContentComponent, GuestLoginCtaComponent],
  styleUrls: ['./guest.scss'],
  styles: [
    `
      .about-shell {
        max-width: 880px;
      }
    `
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/guest/home" /></ion-buttons>
        <ion-title>About Us</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="guest-page">
      <div class="guest-shell about-shell">
        @if (about(); as about) {
          @if (about.blocks.length) {
            <app-about-content [heading]="about.heading || 'About us'" [blocks]="about.blocks" />
          } @else {
            <p class="empty-note">Company information will appear here once it is added.</p>
          }
        } @else if (failed()) {
          <p class="load-error" role="alert">
            Company information could not be loaded.<button type="button" class="retry" (click)="load()">Try again</button>
          </p>
        } @else {
          <div class="loading"><ion-spinner name="crescent" /></div>
        }
        <app-guest-login-cta class="guest-cta" heading="Interested in our products?" text="Log in as a buyer to send enquiries, or register with the Buyer Code our team gives you." />
      </div>
    </ion-content>
  `
})
export class GuestAboutPage {
  private api = inject(ApiService);
  about = signal<PublicHome['about'] | null>(null);
  failed = signal(false);

  constructor() {
    void this.load();
  }

  async load() {
    this.failed.set(false);
    try {
      this.about.set((await firstValueFrom(this.api.publicHome())).about);
    } catch {
      this.failed.set(true);
    }
  }
}
