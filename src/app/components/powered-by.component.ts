import { Component } from '@angular/core';

/** The "Powered by" line at the bottom of the sign-in, sign-up and profile screens. */
@Component({
  selector: 'app-powered-by',
  standalone: true,
  template: `<p>Powered by Kriscel Tech Pvt. Ltd.</p>`,
  styles: `
    :host {
      display: block;
      text-align: center;
    }

    p {
      margin: 0;
      color: #94a3b8;
      font-size: var(--bc-fs-xs);
    }
  `
})
export class PoweredByComponent {}
