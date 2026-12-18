import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';
import { ApiService } from '../../core/api.service';

@Component({
  selector: 'app-content',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/home" /></ion-buttons>
        <ion-title>{{ title }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="bc-page">
      <div style="padding:16px">
        @for (item of items(); track item.id) {
          <div class="list-row">
            <div>
              <strong>{{ item.title || item.subject || ('Item #' + item.id) }}</strong>
              <div class="muted">{{ item.body || item.message || item.summary || '' }}</div>
            </div>
          </div>
        } @empty {
          <p class="muted">No {{ title.toLowerCase() }} yet.</p>
        }
      </div>
    </ion-content>
  `
})
export class ContentPage {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  kind = this.route.snapshot.url[0]?.path || 'announcements';
  title = this.kind === 'notifications' ? 'Notifications' : 'Announcements';
  items = signal<any[]>([]);
  constructor() {
    const req = this.kind === 'notifications' ? this.api.notifications() : this.api.announcements();
    void req
      .toPromise()
      .then((res) => this.items.set(res?.items || res?.data || res || []))
      .catch(() => this.items.set([]));
  }
}
