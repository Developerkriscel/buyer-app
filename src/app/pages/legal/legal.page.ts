import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonSpinner, IonTitle, IonToolbar } from '@ionic/angular';
import { ApiService, LegalDocument } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { apiErrorMessage } from '../../core/http-error';

/**
 * The Privacy Policy (/privacy) and Terms of Use (/terms), for anyone: buyers, staff, guests and visitors who have
 * not signed in. The text comes from the API (server/legal.js), which also serves it as public web pages.
 */
@Component({
  selector: 'app-legal',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonSpinner],
  styleUrls: ['../profile/profile-shared.scss'],
  styles: `
    h1 {
      margin: 0 0 4px;
      font-size: 22px;
      line-height: 1.3;
      color: var(--bc-ink);
    }

    h2 {
      margin: 22px 0 6px;
      font-size: 16px;
      color: var(--bc-ink);
    }

    p,
    li {
      color: var(--bc-ink);
      font-size: var(--bc-fs-sm);
      line-height: 1.55;
    }

    p {
      margin: 0 0 10px;
    }

    ul {
      margin: 0 0 10px;
      padding-left: 20px;
    }

    li {
      margin: 5px 0;
    }

    .updated {
      color: var(--bc-muted);
    }

    .loading {
      display: flex;
      justify-content: center;
      padding: 32px 0;
    }
  `,
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="backHref" /></ion-buttons>
        <ion-title>{{ title }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="pf-page">
      <div class="pf-body">
        @if (doc(); as doc) {
          <article class="pf-card padded">
            <h1>{{ doc.title }}</h1>
            <p class="updated">Last updated {{ doc.updated }}</p>
            <p>{{ doc.intro }}</p>
            @for (section of doc.sections; track section.heading) {
              <h2>{{ section.heading }}</h2>
              @for (entry of section.body; track $index) {
                @if (isList(entry)) {
                  <ul>
                    @for (item of entry; track $index) { <li>{{ item }}</li> }
                  </ul>
                } @else {
                  <p>{{ entry }}</p>
                }
              }
            }
          </article>
        } @else if (error()) {
          <p class="pf-message error" role="alert">{{ error() }}</p>
          <button type="button" class="pf-button outline" (click)="load()">Try again</button>
        } @else {
          <div class="loading"><ion-spinner name="crescent" /></div>
        }
      </div>
    </ion-content>
  `
})
export class LegalPage {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);

  kind: 'privacy' | 'terms' = this.route.snapshot.url[0]?.path === 'terms' ? 'terms' : 'privacy';
  title = this.kind === 'terms' ? 'Terms of Use' : 'Privacy Policy';
  /** Where Back goes when the screen was opened directly. */
  backHref = this.auth.token()
    ? this.auth.user()?.role === 'buyer'
      ? '/tabs/profile'
      : '/admin/dashboard'
    : this.auth.isGuest()
      ? '/guest/profile'
      : '/welcome';
  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  doc = signal<LegalDocument | null>(null);
  error = signal('');

  constructor() {
    this.load();
  }

  isList(entry: string | string[]): entry is string[] {
    return Array.isArray(entry);
  }

  load() {
    this.error.set('');
    this.api.legal(this.kind).subscribe({
      next: (doc) => this.doc.set(doc),
      error: (e) => this.error.set(apiErrorMessage(e, `Could not load the ${this.title}`))
    });
  }
}
