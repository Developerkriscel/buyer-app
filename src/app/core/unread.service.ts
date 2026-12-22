import { Injectable, inject, signal } from '@angular/core';
import { finalize } from 'rxjs';
import { ApiService } from './api.service';

/** The signed-in buyer's unread notification count, shown on the bell in the top bar. */
@Injectable({ providedIn: 'root' })
export class UnreadService {
  private api = inject(ApiService);
  private loading = false;
  count = signal(0);

  refresh() {
    if (this.loading) return;
    this.loading = true;
    this.api
      .unread()
      .pipe(finalize(() => (this.loading = false)))
      // A failed check keeps the last count rather than hiding the badge.
      .subscribe({ next: (res) => this.count.set(res.unread || 0), error: () => undefined });
  }
}
