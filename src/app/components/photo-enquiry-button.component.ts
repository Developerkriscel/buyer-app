import { Component, inject } from '@angular/core';
import { IonIcon, NavController } from '@ionic/angular';
import { PendingPhotos } from '../core/pending-photos';

/**
 * The camera button at the right of a product search bar. It opens the camera; the photo goes to a new
 * enquiry (Raise an enquiry) with a message filled in, and our team finds the product from the photo.
 */
@Component({
  selector: 'app-photo-enquiry-button',
  standalone: true,
  imports: [IonIcon],
  styles: [
    `
      :host {
        display: inline-flex;
        flex: none;
      }
      button {
        display: grid;
        width: 40px;
        height: 40px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: 10px;
        background: transparent;
        color: #2563eb;
        font-size: 23px;
        cursor: pointer;
      }
      button:active {
        background: #eff6ff;
      }
      button:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: -2px;
      }
    `
  ],
  template: `
    <button type="button" aria-label="Take a photo to enquire about a product" (click)="camera.click()">
      <ion-icon name="camera-outline" aria-hidden="true" />
    </button>
    <!-- On the phone, "capture" opens the camera straight away. -->
    <input #camera type="file" accept="image/*" capture="environment" hidden (change)="picked($event)" />
  `
})
export class PhotoEnquiryButtonComponent {
  private nav = inject(NavController);
  private pending = inject(PendingPhotos);

  picked(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    // Cleared, so the same photo can be taken again.
    input.value = '';
    if (!files.length) return;
    this.pending.hand(files);
    void this.nav.navigateForward('/enquiries/new');
  }
}
