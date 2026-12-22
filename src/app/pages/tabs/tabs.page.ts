import { Component } from '@angular/core';
import { IonTabs } from '@ionic/angular';

/**
 * Home, Orders, Offers, Catalog and Profile. Each keeps its page alive while another is shown. The bar
 * to switch between them is the app's bottom bar (components/bottom-nav.component.ts), on every buyer page.
 */
@Component({
  selector: 'app-tabs',
  standalone: true,
  imports: [IonTabs],
  template: `<ion-tabs></ion-tabs>`
})
export class TabsPage {}
