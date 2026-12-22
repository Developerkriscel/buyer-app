import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';

@Component({
  selector: 'app-legal',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/profile" /></ion-buttons>
        <ion-title>{{ title }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="bc-page">
      <div style="padding:16px">
        <div class="bc-card">
          <h2 style="margin-top:0">{{ title }}</h2>
          <p>Buyer Connect customer app. Use this space for help, privacy, and terms content from your organisation.</p>
        </div>
      </div>
    </ion-content>
  `
})
export class LegalPage {
  private route = inject(ActivatedRoute);
  path = this.route.snapshot.url[0]?.path || 'help';
  title = this.path === 'privacy' ? 'Privacy' : this.path === 'terms' ? 'Terms' : 'Help';
}
