import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { GuestLoginCtaComponent } from '../../components/guest/guest-login-cta.component';
import { ApiService } from '../../core/api.service';

/** Answers that match how guest access works; keep them in step with it. */
const FAQS: Array<{ question: string; answer: string }> = [
  {
    question: 'What can I do as a guest?',
    answer: 'Browse the categories and products, open product details, see our featured products and read about the company.'
  },
  {
    question: 'How do I get prices or place an order?',
    answer:
      'Our team quotes prices. Log in as a buyer, open Support and tap Raise an enquiry. We reply with the price, delivery and taxes, and confirm your order.'
  },
  {
    question: 'How do I become a buyer?',
    answer: 'Call or email us using the details above. Our team gives you a Buyer Code; register with it to create your account.'
  },
  {
    question: 'I already have an account.',
    answer: 'Tap Login as Buyer and sign in with your Buyer ID or email. Your orders, invoices, shipments and enquiries are there.'
  }
];

/** Support for guests: how to reach the company and how to become a buyer. Enquiries and complaints need a buyer account. */
@Component({
  selector: 'app-guest-support',
  standalone: true,
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner, GuestLoginCtaComponent],
  styleUrls: ['./guest.scss'],
  styles: [
    `
      .support-shell {
        max-width: 880px;
      }
      .card {
        padding: 18px;
        border: 1px solid #e2e8f0;
        border-radius: 18px;
        background: #fff;
        box-shadow: 0 4px 14px rgba(15, 23, 42, 0.05);
      }
      .card h2 {
        margin: 0;
        color: #0f172a;
        font-size: var(--bc-fs-lg);
        font-weight: 700;
      }
      .card > p {
        margin: 4px 0 14px;
        color: #64748b;
        font-size: var(--bc-fs-sm);
        line-height: 1.45;
      }
      .contact-list {
        display: grid;
        gap: 10px;
      }
      .contact {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 60px;
        padding: 10px 12px;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        color: inherit;
        text-decoration: none;
      }
      .contact-icon {
        display: grid;
        width: 40px;
        height: 40px;
        flex: none;
        place-items: center;
        border-radius: 12px;
        background: #eff6ff;
        color: #2563eb;
        font-size: 20px;
      }
      .dept-finance .contact-icon { background: #ecfdf5; color: #059669; }
      .dept-shipment .contact-icon { background: #ecfeff; color: #0891b2; }
      .contact-text .dept-person { color: #334155 !important; font-weight: 600; }
      .contact-text {
        display: flex;
        min-width: 0;
        flex: 1;
        flex-direction: column;
      }
      .contact-text strong {
        font-size: var(--bc-fs-md);
        font-weight: 700;
      }
      .contact-text span {
        overflow: hidden;
        color: #64748b;
        font-size: var(--bc-fs-sm);
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .chevron {
        flex: none;
        color: #94a3b8;
      }
      .buyer-only {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        margin: 14px 0 0;
        padding: 12px 14px;
        border-radius: 14px;
        background: #fffbeb;
        color: #92400e;
        font-size: var(--bc-fs-sm);
        line-height: 1.45;
      }
      .buyer-only ion-icon {
        flex: none;
        margin-top: 1px;
        font-size: 18px;
      }
      .buyer-only a {
        color: inherit;
        font-weight: 700;
      }
      .faq {
        overflow: hidden;
        border: 1px solid #e2e8f0;
        border-radius: 18px;
        background: #fff;
      }
      details + details {
        border-top: 1px solid #f1f5f9;
      }
      summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        min-height: 52px;
        padding: 12px 16px;
        color: #0f172a;
        font-size: var(--bc-fs-md);
        font-weight: 600;
        cursor: pointer;
        list-style: none;
      }
      summary::-webkit-details-marker {
        display: none;
      }
      summary ion-icon {
        flex: none;
        color: #94a3b8;
        transition: transform 0.15s ease;
      }
      details[open] summary ion-icon {
        transform: rotate(180deg);
      }
      details p {
        margin: 0;
        padding: 0 16px 16px;
        color: #475569;
        font-size: var(--bc-fs-sm);
        line-height: 1.55;
      }
      @media (min-width: 720px) {
        .contact-list {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    `
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/guest/home" /></ion-buttons>
        <ion-title>Support &amp; Help</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="guest-page">
      <div class="guest-shell support-shell">
        <section class="card" aria-labelledby="guest-contact-title">
          <h2 id="guest-contact-title">Talk to us</h2>
          <p>Questions about our products or becoming a buyer? Our team is happy to help.</p>
          @if (phone() || departments().length || email()) {
            <div class="contact-list">
              @if (phone(); as number) {
                <a class="contact" [href]="'tel:' + dialable(number)">
                  <span class="contact-icon"><ion-icon name="call" aria-hidden="true" /></span>
                  <span class="contact-text"><strong>Call us</strong><span>{{ number }}</span></span>
                  <ion-icon class="chevron" name="chevron-forward-outline" aria-hidden="true" />
                </a>
              }
              @for (dept of departments(); track dept.key) {
                <a class="contact" [class]="'dept-' + dept.key" [href]="'mailto:' + dept.email">
                  <span class="contact-icon"><ion-icon [name]="deptIcon(dept.key)" aria-hidden="true" /></span>
                  <span class="contact-text">
                    <strong>{{ dept.name }}</strong>
                    @if (dept.contactName) { <span class="dept-person">{{ dept.contactName }}</span> }
                    <span>{{ dept.email }}</span>
                  </span>
                  <ion-icon class="chevron" name="chevron-forward-outline" aria-hidden="true" />
                </a>
              }
            </div>
          } @else if (!loaded()) {
            <div class="loading"><ion-spinner name="crescent" /></div>
          } @else {
            <p class="empty-note">Our contact details could not be loaded. Please try again later.</p>
          }
          <p class="buyer-only">
            <ion-icon name="lock-closed-outline" aria-hidden="true" />
            <span>Enquiries, complaints and order tracking are for buyers. <a routerLink="/login">Log in as a buyer</a> to use them.</span>
          </p>
        </section>

        <div class="section-head guest-section"><h2>Frequently asked questions</h2></div>
        <div class="faq">
          @for (faq of faqs; track faq.question) {
            <details>
              <summary>
                <span>{{ faq.question }}</span>
                <ion-icon name="chevron-down-outline" aria-hidden="true" />
              </summary>
              <p>{{ faq.answer }}</p>
            </details>
          }
        </div>

        <app-guest-login-cta class="guest-cta" />
      </div>
    </ion-content>
  `
})
export class GuestSupportPage {
  private api = inject(ApiService);
  readonly faqs = FAQS;
  phone = signal('');
  email = signal('');
  departments = signal<{ key: string; name: string; contactName: string; email: string }[]>([
    { key: 'sales', name: 'Sales', contactName: 'Rahul Sharma', email: 'sales@koiindia.com' },
    { key: 'finance', name: 'Finance', contactName: 'Neha Verma', email: 'finance@koiindia.com' },
    { key: 'shipment', name: 'Shipment', contactName: 'Amit Patel', email: 'shipment@koiindia.com' }
  ]);
  loaded = signal(false);

  constructor() {
    void this.load();
  }

  private async load() {
    try {
      const settings = await firstValueFrom(this.api.publicSettings());
      this.phone.set(String(settings?.supportPhone || '').trim());
      this.email.set(String(settings?.supportEmail || '').trim());
      if (Array.isArray(settings?.supportDepartments) && settings.supportDepartments.length) {
        this.departments.set(
          settings.supportDepartments
            .map((d: any) => ({
              key: String(d.key || ''),
              name: String(d.name || ''),
              contactName: String(d.contactName || '').trim(),
              email: String(d.email || '').trim()
            }))
            .filter((d: any) => d.name && d.email)
        );
      } else if (this.email()) {
        this.departments.set([
          { key: 'sales', name: 'Sales', contactName: 'Rahul Sharma', email: this.email() },
          { key: 'finance', name: 'Finance', contactName: 'Neha Verma', email: 'finance@koiindia.com' },
          { key: 'shipment', name: 'Shipment', contactName: 'Amit Patel', email: 'shipment@koiindia.com' }
        ]);
      }
    } catch {
      // The note below the heading says the details could not be loaded.
    } finally {
      this.loaded.set(true);
    }
  }

  deptIcon(key: string) {
    if (key === 'sales') return 'storefront-outline';
    if (key === 'finance') return 'card-outline';
    if (key === 'shipment') return 'boat-outline';
    return 'mail';
  }

  dialable(number: string) {
    return number.replace(/[^\d+]/g, '');
  }
}
