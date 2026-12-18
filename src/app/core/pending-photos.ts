import { Injectable } from '@angular/core';

/**
 * Photos taken with a search bar's camera button, waiting for the Raise an enquiry form to pick them up.
 * Files can't travel in a URL, so they wait here; the form takes them once.
 */
@Injectable({ providedIn: 'root' })
export class PendingPhotos {
  private files: File[] = [];

  hand(files: File[]) {
    this.files = files;
  }

  /** The waiting photos, which are then forgotten. */
  take() {
    const files = this.files;
    this.files = [];
    return files;
  }
}
