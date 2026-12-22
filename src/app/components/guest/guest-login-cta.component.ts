import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';

let nextId = 0;

/** "Login as Buyer" on the guest pages: what a buyer account adds, with sign-in and registration. */
@Component({
  selector: 'app-guest-login-cta',
  standalone: true,
  imports: [RouterLink, IonIcon],
  styles: [
    `
      :host {
        display: block;
      }
      .cta {
        display: grid;
        grid-template-columns: auto 1fr;
        align-items: center;
        gap: 12px 14px;
        padding: 18px;
        border: 1px solid #bfdbfe;
        border-radius: 20px;
        background: linear-gradient(135deg, #eff6ff 0%, #ffffff 100%);
      }
      .icon {
        display: grid;
        width: 46px;
        height: 46px;
        place-items: center;
        border-radius: 14px;
        background: #2563eb;
        color: #fff;
        font-size: 22px;
      }
      h2 {
        margin: 0;
        color: #0f172a;
        font-size: var(--bc-fs-lg);
        font-weight: 700;
        line-height: 1.25;
      }
      p {
        margin: 4px 0 0;
        color: #475569;
        font-size: var(--bc-fs-sm);
        line-height: 1.45;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        grid-column: 1 / -1;
        gap: 10px;
      }
      .actions a {
        display: inline-flex;
        flex: 1 1 160px;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 46px;
        padding: 0 16px;
        border-radius: 999px;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
        text-decoration: none;
        white-space: nowrap;
      }
      .actions ion-icon {
        font-size: 18px;
      }
      .primary {
        background: #2563eb;
        box-shadow: 0 8px 18px rgba(37, 99, 235, 0.25);
        color: #fff;
      }
      .secondary {
        border: 1.5px solid #2563eb;
        background: #fff;
        color: #1d4ed8;
      }
      a:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: 2px;
      }
      @media (any-hover: hover) {
        .primary:hover {
          background: #1d4ed8;
        }
        .secondary:hover {
          background: #eff6ff;
        }
      }
      @media (min-width: 720px) {
        .cta {
          grid-template-columns: auto 1fr auto;
          padding: 22px 24px;
        }
        .actions {
          grid-column: auto;
          flex-wrap: nowrap;
        }
        .actions a {
          flex: none;
        }
      }
    `
  ],
  template: `
    <section class="cta" [attr.aria-labelledby]="id">
      <span class="icon" aria-hidden="true"><ion-icon name="lock-closed-outline" /></span>
      <div>
        <h2 [id]="id">{{ heading() }}</h2>
        <p>{{ text() }}</p>
      </div>
      <div class="actions">
        <a class="primary" routerLink="/login"><ion-icon name="log-in-outline" aria-hidden="true" />Login as Buyer</a>
        <a class="secondary" routerLink="/welcome">Register with Buyer Code</a>
      </div>
    </section>
  `
})
export class GuestLoginCtaComponent {
  heading = input('Already a buyer?');
  text = input('Log in to send enquiries, track your orders and shipments, and see your invoices.');
  readonly id = `guest-cta-${++nextId}`;
}
