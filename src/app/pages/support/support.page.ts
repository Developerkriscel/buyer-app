import { Component, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { ApiService, type EscalationContact } from '../../core/api.service';
import { apiErrorMessage } from '../../core/http-error';

interface HelpLink {
  link: string;
  icon: string;
  title: string;
  text: string;
  tone: string;
}

/** Shortcuts to the pages buyers most often need help with. */
const HELP_LINKS: HelpLink[] = [
  { link: '/enquiries/new', icon: 'chatbubbles-outline', title: 'Raise an enquiry', text: 'Ask about a product, price or delivery', tone: 'blue' },
  { link: '/enquiries', icon: 'chatbubble-ellipses-outline', title: 'My enquiries', text: 'Read our replies', tone: 'indigo' },
  { link: '/tabs/orders', icon: 'cube-outline', title: 'Track an order', text: 'Status and delivery updates', tone: 'amber' },
  { link: '/invoices', icon: 'receipt-outline', title: 'Invoices', text: 'Bills for your orders', tone: 'emerald' },
  { link: '/complaints', icon: 'alert-circle-outline', title: 'Complaints', text: 'Issues and their progress', tone: 'red' },
  { link: '/account', icon: 'person-outline', title: 'Account details', text: 'Address and phone number', tone: 'cyan' }
];

/** The choices the API accepts (SALES_ESCALATION_REASONS in server/index.js). */
const ESCALATION_REASONS = [
  'No reply or follow-up',
  'Wrong price or information',
  'Order or delivery delay',
  'Behaviour',
  'Something else'
];

/** Answers that match how the app works; keep them in step with it. */
const FAQS: Array<{ question: string; answer: string }> = [
  {
    question: 'How do I order products?',
    answer:
      'Tap Raise an enquiry on this page. Choose the product, tell us the quantity and tap Send enquiry. ' +
      'Our team replies with the final price, delivery and taxes, and confirms your order.'
  },
  {
    question: "Where can I see my order's status?",
    answer:
      'Tap Orders at the bottom. Each order shows its status; tap one to see its products, shipment and updates. ' +
      'Search by order number or product, or filter by status.'
  },
  {
    question: 'How will I know when you reply to an enquiry?',
    answer:
      'You get a notification on the bell at the top of the screen. Our reply is in the enquiry itself, under My enquiries.'
  },
  {
    question: 'How do I change my delivery address or phone number?',
    answer:
      'Open Account details and edit your address or mobile number. For other changes, such as your company name ' +
      'or GST number, send us a correction request from the same page.'
  },
  {
    question: 'Something is wrong with a delivery. What should I do?',
    answer:
      'Raise an enquiry about the order and add photos if it helps, or call us. Complaints logged for you, and ' +
      'their progress, are under Complaints.'
  },
  {
    question: 'I forgot my password.',
    answer:
      'On the sign-in screen, tap Forgot password? to set a new one. When you are signed in, you can change it under ' +
      'Password and security in your profile.'
  }
];

@Component({
  selector: 'app-support',
  standalone: true,
  imports: [RouterLink, NgTemplateOutlet, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSpinner],
  styles: [
    `
      .sp-body {
        padding: 16px 16px 28px;
      }

      .sp-heading {
        margin: 22px 2px 10px;
        color: #0f172a;
        font-size: var(--bc-fs-md);
        font-weight: 700;
      }

      /* "Talk to us": the support phone and email. */
      .sp-contact {
        padding: 16px;
        border: 1px solid #e2e8f0;
        border-radius: 16px;
        background: #fff;
        box-shadow: 0 4px 14px rgba(15, 23, 42, 0.05);
      }

      .sp-contact h2 {
        margin: 0;
        color: #0f172a;
        font-size: var(--bc-fs-lg);
        font-weight: 700;
      }

      .sp-contact > p {
        margin: 4px 0 14px;
        color: #64748b;
        font-size: var(--bc-fs-sm);
        line-height: 1.4;
      }

      /* minmax(0, 1fr): a long email address shortens with "…" rather than widening the card. */
      .sp-contact-list {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 10px;
      }

      .sp-contact-button {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px;
        border: 1px solid #bfdbfe;
        border-radius: 14px;
        background: #eff6ff;
        color: inherit;
        text-decoration: none;
        transition: background-color 0.15s, border-color 0.15s;
      }

      .sp-contact-button:active {
        background: #dbeafe;
      }

      @media (hover: hover) {
        .sp-contact-button:hover {
          border-color: #93c5fd;
          background: #dbeafe;
        }
      }

      .sp-contact-icon {
        display: grid;
        flex: none;
        width: 42px;
        height: 42px;
        place-items: center;
        border-radius: 12px;
        background: #2563eb;
        color: #fff;
        font-size: 20px;
      }

      .sp-dept-sales .sp-contact-icon { background: #2563eb; }
      .sp-dept-finance { border-color: #a7f3d0; background: #ecfdf5; }
      .sp-dept-finance .sp-contact-icon { background: #059669; }
      .sp-dept-finance .sp-contact-text span { color: #047857; }
      .sp-dept-shipment { border-color: #a5f3fc; background: #ecfeff; }
      .sp-dept-shipment .sp-contact-icon { background: #0891b2; }
      .sp-dept-shipment .sp-contact-text span { color: #0e7490; }
      .sp-contact-text .sp-dept-person { color: #334155 !important; font-weight: 600; }

      .sp-contact-text {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }

      .sp-contact-text strong {
        color: #0f172a;
        font-size: var(--bc-fs-md);
        font-weight: 700;
      }

      .sp-contact-text span {
        overflow: hidden;
        color: #1d4ed8;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .sp-chevron {
        flex: none;
        color: #94a3b8;
        font-size: 18px;
      }

      .sp-note {
        margin: 0;
        color: #64748b;
        font-size: var(--bc-fs-sm);
      }

      .sp-status {
        display: flex;
        justify-content: center;
        padding: 8px 0;
      }

      /* Shortcuts, two to a row. */
      .sp-links {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }

      .sp-link {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 12px;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        background: #fff;
        color: inherit;
        text-decoration: none;
        transition: border-color 0.15s, background-color 0.15s;
      }

      .sp-link:active {
        background: #eff6ff;
      }

      @media (hover: hover) {
        .sp-link:hover {
          border-color: #93c5fd;
          background: #eff6ff;
        }
      }

      .sp-link-icon {
        display: grid;
        width: 36px;
        height: 36px;
        margin-bottom: 4px;
        place-items: center;
        border-radius: 10px;
        font-size: 19px;
      }

      .tone-blue {
        background: #dbeafe;
        color: #1d4ed8;
      }

      .tone-indigo {
        background: #e0e7ff;
        color: #4338ca;
      }

      .tone-amber {
        background: #fef3c7;
        color: #b45309;
      }

      .tone-emerald {
        background: #d1fae5;
        color: #047857;
      }

      .tone-red {
        background: #fee2e2;
        color: #b91c1c;
      }

      .tone-cyan {
        background: #cffafe;
        color: #0e7490;
      }

      .sp-link strong {
        color: #0f172a;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
        line-height: 1.3;
      }

      .sp-link span:last-child {
        color: #64748b;
        font-size: var(--bc-fs-xs);
        line-height: 1.35;
      }

                  /* "Escalate": a problem with the sales person, saved as a complaint, then emailed. */
      .sp-escalate {
        margin-top: 14px;
        border-color: #fed7aa;
        background: #fffbf5;
      }

      .sp-escalate-title {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .sp-escalate-title .sp-contact-icon {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: #ea580c;
        font-size: 18px;
      }

      .sp-escalate .sp-contact-button {
        border-color: #fdba74;
        background: #fff7ed;
      }

      .sp-escalate .sp-contact-button:active {
        background: #ffedd5;
      }

      @media (hover: hover) {
        .sp-escalate .sp-contact-button:hover {
          border-color: #fb923c;
          background: #ffedd5;
        }
      }

      .sp-escalate .sp-contact-button .sp-contact-icon {
        background: #ea580c;
      }

      .sp-escalate .sp-contact-text span {
        color: #c2410c;
      }

      .sp-form {
        display: grid;
        gap: 14px;
      }

      .sp-label {
        display: block;
        margin: 0 0 6px 2px;
        color: #0f172a;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
      }

      .sp-reasons {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin: 0;
        padding: 0;
        border: 0;
      }

      .sp-reason {
        padding: 8px 12px;
        border: 1px solid #e2e8f0;
        border-radius: 999px;
        background: #fff;
        color: #334155;
        font: inherit;
        font-size: var(--bc-fs-sm);
        cursor: pointer;
      }

      .sp-reason[aria-pressed='true'] {
        border-color: #ea580c;
        background: #ea580c;
        color: #fff;
      }

      .sp-input {
        box-sizing: border-box;
        width: 100%;
        padding: 11px 12px;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        background: #fff;
        color: #0f172a;
        font: inherit;
        font-size: var(--bc-fs-md);
      }

      .sp-input:focus {
        border-color: #fb923c;
        outline: 2px solid #fed7aa;
      }

      textarea.sp-input {
        min-height: 96px;
        resize: vertical;
      }

      .sp-count {
        margin: 4px 2px 0;
        color: #94a3b8;
        font-size: var(--bc-fs-xs);
        text-align: right;
      }

      .sp-actions {
        display: grid;
        gap: 8px;
      }

      .sp-button {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        min-height: 46px;
        padding: 0 16px;
        border: 0;
        border-radius: 999px;
        background: #ea580c;
        color: #fff;
        font: inherit;
        font-size: var(--bc-fs-md);
        font-weight: 700;
        text-decoration: none;
        cursor: pointer;
      }

      .sp-button:disabled {
        opacity: 0.6;
      }

      .sp-button.plain {
        background: transparent;
        color: #475569;
        font-weight: 600;
      }

      .sp-message {
        margin: 0;
        padding: 10px 12px;
        border-radius: 12px;
        font-size: var(--bc-fs-sm);
        line-height: 1.45;
      }

      .sp-message.error {
        background: #fee2e2;
        color: #b91c1c;
      }

      .sp-message.success {
        background: #d1fae5;
        color: #047857;
      }

      .sp-message a {
        color: inherit;
        font-weight: 700;
      }

      /* Questions that open to show their answer. */
      .sp-faq {
        overflow: hidden;
        border: 1px solid #e2e8f0;
        border-radius: 16px;
        background: #fff;
      }

      .sp-faq details + details {
        border-top: 1px solid #eef2f7;
      }

      .sp-faq summary {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 14px;
        color: #0f172a;
        font-size: var(--bc-fs-md);
        font-weight: 600;
        line-height: 1.35;
        list-style: none;
        cursor: pointer;
      }

      .sp-faq summary::-webkit-details-marker {
        display: none;
      }

      .sp-faq summary span {
        flex: 1;
      }

      .sp-faq summary ion-icon {
        flex: none;
        color: #64748b;
        font-size: 18px;
        transition: transform 0.2s ease;
      }

      .sp-faq details[open] summary {
        color: #1d4ed8;
      }

      .sp-faq details[open] summary ion-icon {
        color: #2563eb;
        transform: rotate(180deg);
      }

      .sp-faq p {
        margin: -4px 14px 14px;
        color: #475569;
        font-size: var(--bc-fs-sm);
        line-height: 1.55;
      }

      .sp-legal {
        display: flex;
        justify-content: center;
        gap: 18px;
        margin-top: 22px;
      }

      .sp-legal a {
        color: #64748b;
        font-size: var(--bc-fs-sm);
        font-weight: 600;
        text-decoration: none;
      }
    `
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button text="" defaultHref="/tabs/home" /></ion-buttons>
        <ion-title>Support &amp; Help</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="bc-page">
      <div class="sp-body">
        <section class="sp-contact" aria-labelledby="sp-contact-title">
          <h2 id="sp-contact-title">Talk to us</h2>
          <p>Questions about products, prices, orders or deliveries? Our team is happy to help.</p>
          @if (phone() || departments().length || email()) {
            <div class="sp-contact-list">
              @if (phone(); as number) {
                <a class="sp-contact-button" [href]="'tel:' + dialable(number)">
                  <span class="sp-contact-icon"><ion-icon name="call" aria-hidden="true" /></span>
                  <span class="sp-contact-text"><strong>Call us</strong><span>{{ number }}</span></span>
                  <ion-icon class="sp-chevron" name="chevron-forward-outline" aria-hidden="true" />
                </a>
              }
              @for (dept of departments(); track dept.key) {
                <a class="sp-contact-button" [class]="'sp-dept-' + dept.key" [href]="'mailto:' + dept.email">
                  <span class="sp-contact-icon"><ion-icon [name]="deptIcon(dept.key)" aria-hidden="true" /></span>
                  <span class="sp-contact-text">
                    <strong>{{ dept.name }}</strong>
                    @if (dept.contactName) { <span class="sp-dept-person">{{ dept.contactName }}</span> }
                    <span>{{ dept.email }}</span>
                  </span>
                  <ion-icon class="sp-chevron" name="chevron-forward-outline" aria-hidden="true" />
                </a>
              }
            </div>
          } @else if (!loaded()) {
            <div class="sp-status"><ion-spinner name="crescent" /></div>
          } @else {
            <p class="sp-note">Our contact details could not be loaded. Raise an enquiry below and we will get back to you.</p>
          }
        </section>

        <section class="sp-contact sp-escalate" aria-labelledby="sp-escalate-title">
          <h2 id="sp-escalate-title" class="sp-escalate-title">
            <span class="sp-contact-icon"><ion-icon name="megaphone-outline" aria-hidden="true" /></span>
            Escalate to MD
          </h2>
          <p>
            Our conscience deserves attention. Escalate your concerns directly to the MD.
          </p>

          @switch (escalation()) {
            @case ('closed') {
              <button type="button" class="sp-button" (click)="openEscalation()">Escalate an issue</button>
            }
            @case ('sent') {
              <div class="sp-form">
                <p class="sp-message success" role="status">
                  Escalation {{ ticketId() }} {{ contact().byEmail ? 'emailed' : 'saved for' }} {{ contact().name }}.
                  @if (!contact().byEmail && contactEmail()) {
                    Send it by email below, or track it under
                  } @else {
                    Track it under
                  }
                  <a routerLink="/complaints">Complaints</a>.
                </p>
                @if (contactEmail()) { <ng-container *ngTemplateOutlet="emailButton" /> }
                <button type="button" class="sp-button plain" (click)="openEscalation()">Escalate another issue</button>
              </div>
            }
            @default {
              <form class="sp-form" (submit)="$event.preventDefault(); escalate()">
                <fieldset class="sp-reasons" aria-label="What is the problem?">
                  <legend class="sp-label">What is the problem?</legend>
                  @for (option of reasons; track option) {
                    <button type="button" class="sp-reason" [attr.aria-pressed]="reason() === option" (click)="reason.set(option); error.set('')">
                      {{ option }}
                    </button>
                  }
                </fieldset>
                <div>
                  <label class="sp-label" for="sp-sales-person">Sales person's name (optional)</label>
                  <input
                    id="sp-sales-person"
                    class="sp-input"
                    name="salesPerson"
                    maxlength="80"
                    autocomplete="off"
                    [value]="salesPerson()"
                    (input)="salesPerson.set($any($event.target).value)"
                  />
                </div>
                <div>
                  <label class="sp-label" for="sp-details">What happened?</label>
                  <textarea
                    id="sp-details"
                    class="sp-input"
                    name="details"
                    maxlength="1000"
                    placeholder="Tell {{ contact().name }} what went wrong, with order or invoice numbers if you have them."
                    [value]="details()"
                    (input)="details.set($any($event.target).value); error.set('')"
                  ></textarea>
                  <p class="sp-count">{{ details().length }}/1000</p>
                </div>
                @if (error()) {
                  <p class="sp-message error" role="alert">{{ error() }}</p>
                  @if (contactEmail()) { <ng-container *ngTemplateOutlet="emailButton" /> }
                }
                <div class="sp-actions">
                  <button type="submit" class="sp-button" [disabled]="busy()">
                    @if (busy()) {
                      <ion-spinner name="crescent" />
                    } @else {
                      <ion-icon name="mail" aria-hidden="true" />
                      {{ 'Escalate to ' + contact().name }}
                    }
                  </button>
                  <button type="button" class="sp-button plain" [disabled]="busy()" (click)="escalation.set('closed')">Cancel</button>
                </div>
              </form>
            }
          }
        </section>

        <ng-template #emailButton>
          <a class="sp-contact-button" [href]="escalationMailto(ticketId())">
            <span class="sp-contact-icon"><ion-icon name="mail" aria-hidden="true" /></span>
            <span class="sp-contact-text"><strong>Email {{ contact().name }}</strong><span>{{ contactEmail() }}</span></span>
            <ion-icon class="sp-chevron" name="chevron-forward-outline" aria-hidden="true" />
          </a>
        </ng-template>

        <h2 class="sp-heading">Frequently asked questions</h2>
        <div class="sp-faq">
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

        <div class="sp-legal">
          <a routerLink="/privacy">Privacy</a>
          <a routerLink="/terms">Terms</a>
        </div>
      </div>
    </ion-content>
  `
})
export class SupportPage {
  private api = inject(ApiService);

  readonly links = HELP_LINKS;
  readonly faqs = FAQS;
  /** The support phone and department emails the admin set up. */
  phone = signal('');
  email = signal('');
  departments = signal<{ key: string; name: string; contactName: string; email: string }[]>([
    { key: 'sales', name: 'Sales', contactName: 'Rahul Sharma', email: 'sales@koiindia.com' },
    { key: 'finance', name: 'Finance', contactName: 'Neha Verma', email: 'finance@koiindia.com' },
    { key: 'shipment', name: 'Shipment', contactName: 'Amit Patel', email: 'shipment@koiindia.com' }
  ]);
  loaded = signal(false);

  readonly reasons = ESCALATION_REASONS;
  /** Who escalations go to, from the API's settings. */
  contact = signal<EscalationContact>({ name: 'MD', phone: '', email: '' });
  escalation = signal<'closed' | 'form' | 'sent'>('closed');
  reason = signal('');
  salesPerson = signal('');
  details = signal('');
  busy = signal(false);
  error = signal('');
  ticketId = signal('');

  constructor() {
    void this.loadContacts();
  }

  private async loadContacts() {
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
      if (settings?.escalation) this.useContact(settings.escalation);
    } catch {
      // The page still offers enquiries and answers.
    } finally {
      this.loaded.set(true);
    }
  }

  openEscalation() {
    this.reason.set('');
    this.salesPerson.set('');
    this.details.set('');
    this.error.set('');
    this.ticketId.set('');
    this.escalation.set('form');
  }

  /** Saves the escalation, and emails the MD directly via SMTP or opens the buyer's email app pre-filled. */
  async escalate() {
    if (!this.reason()) return this.error.set('Choose what the problem is.');
    if (this.details().trim().length < 10) return this.error.set('Tell us what happened, in at least 10 characters.');
    this.error.set('');
    this.busy.set(true);
    try {
      const res = await firstValueFrom(
        this.api.escalateSalesPerson({ reason: this.reason(), salesPerson: this.salesPerson(), details: this.details() })
      );
      this.useContact(res.contact);
      this.ticketId.set(res.ticketId);
      this.escalation.set('sent');
      if (!this.contact().byEmail && this.contactEmail()) {
        window.location.href = this.escalationMailto(res.ticketId);
      }
    } catch (error) {
      const contact = error instanceof HttpErrorResponse ? error.error?.contact : null;
      if (contact) this.useContact(contact);
      this.error.set(apiErrorMessage(error, 'Could not send your escalation. Please try again.'));
    } finally {
      this.busy.set(false);
    }
  }

  contactEmail() {
    return this.contact().email || this.email();
  }

  escalationMailto(ticket?: string) {
    const address = this.contactEmail();
    if (!address) return '#';
    const subjectParts = ['Escalation'];
    if (ticket) subjectParts.push(ticket);
    if (this.reason()) subjectParts.push(`- ${this.reason()}`);
    const lines = [
      `${this.contact().name},`,
      '',
      ticket ? `Ticket: ${ticket}` : '',
      this.reason() ? `Problem: ${this.reason()}` : '',
      this.salesPerson().trim() ? `Sales person: ${this.salesPerson().trim()}` : '',
      this.details().trim() ? `\nWhat happened:\n${this.details().trim()}` : ''
    ].filter((line, idx) => line !== '' || idx === 1);
    return `mailto:${encodeURIComponent(address)}?subject=${encodeURIComponent(subjectParts.join(' '))}&body=${encodeURIComponent(lines.join('\n'))}`;
  }

  private useContact(contact: Partial<EscalationContact>) {
    this.contact.set({
      name: String(contact.name || '').trim() || 'MD',
      phone: String(contact.phone || '').trim(),
      email: String(contact.email || '').trim(),
      byEmail: contact.byEmail === true
    });
  }

  deptIcon(key: string) {
    if (key === 'sales') return 'storefront-outline';
    if (key === 'finance') return 'card-outline';
    if (key === 'shipment') return 'boat-outline';
    return 'mail';
  }

  /** "+91 1800 202 4500" as the dialler wants it: digits and a leading +. */
  dialable(number: string) {
    return number.replace(/[^\d+]/g, '');
  }
}
