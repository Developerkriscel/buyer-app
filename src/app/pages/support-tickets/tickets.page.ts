import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';
import { ApiService } from '../../core/api.service';

@Component({
  selector: 'app-tickets',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/home" /></ion-buttons>
        <ion-title>{{ kind === 'complaints' ? 'Complaints' : 'Enquiries' }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="bc-page">
      <div style="padding:16px">
        @for (t of items(); track t.id) {
          <div class="list-row">
            <div>
              <strong>{{ t.subject || t.title || t.category || (kind + ' #' + t.id) }}</strong>
              <div class="muted">{{ t.ticket_id ? t.ticket_id + ' · ' : '' }}{{ t.status || 'Submitted' }}</div>
            </div>
          </div>
        } @empty {
          <p class="muted">Nothing here yet.</p>
        }
      </div>
    </ion-content>
  `
})
export class TicketsPage {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  kind = this.route.snapshot.url[0]?.path === 'complaints' ? 'complaints' : 'enquiries';
  items = signal<any[]>([]);
  constructor() {
    const req = this.kind === 'complaints' ? this.api.complaints() : this.api.enquiries();
    void req
      .toPromise()
      .then((res) => this.items.set(res?.items || res?.data || res || []))
      .catch(() => this.items.set([]));
  }
}
