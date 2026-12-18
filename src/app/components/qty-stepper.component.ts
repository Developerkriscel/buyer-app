import { Component, input, output } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { MAX_LINE_QTY } from '../core/cart.service';

/**
 * − qty + control. The number can also be typed, for bulk quantities. With allowZero, minus at 1
 * shows a bin and emits 0, which takes the product out.
 */
@Component({
  selector: 'app-qty-stepper',
  standalone: true,
  host: { '[class.fill]': "size() === 'xs'" },
  imports: [IonIcon],
  styles: [
    `
      :host {
        display: inline-flex;
        flex: none;
      }
      .stepper {
        display: inline-flex;
        align-items: stretch;
        height: 40px;
        overflow: hidden;
        border: 1px solid #2563eb;
        border-radius: 10px;
        background: #fff;
      }
      button {
        display: grid;
        width: 40px;
        padding: 0;
        place-items: center;
        border: 0;
        background: #eff6ff;
        color: #2563eb;
        cursor: pointer;
      }
      button:disabled {
        color: #94a3b8;
        cursor: default;
      }
      button ion-icon {
        font-size: 18px;
      }
      input {
        width: 44px;
        padding: 0;
        border: 0;
        border-inline: 1px solid #bfdbfe;
        border-radius: 0;
        background: #fff;
        color: #0f172a;
        font: inherit;
        font-size: var(--bc-fs-md);
        font-weight: 700;
        text-align: center;
        -moz-appearance: textfield;
        appearance: textfield;
      }
      input::-webkit-inner-spin-button,
      input::-webkit-outer-spin-button {
        margin: 0;
        -webkit-appearance: none;
      }
      input:focus {
        outline: 2px solid #93c5fd;
        outline-offset: -2px;
      }
      .small {
        height: 30px;
        border-radius: 8px;
      }
      .small button {
        width: 28px;
      }
      .small button ion-icon {
        font-size: 15px;
      }
      .small input {
        width: 30px;
        font-size: var(--bc-fs-sm);
      }
      /* Fills its container, e.g. across the bottom of a product picture. */
      :host(.fill),
      .xs {
        width: 100%;
      }
      .xs {
        height: 28px;
        border-radius: 8px;
        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.18);
      }
      .xs button {
        width: 24px;
        flex: none;
      }
      .xs button ion-icon {
        font-size: 14px;
      }
      .xs input {
        flex: 1;
        width: auto;
        min-width: 0;
        font-size: var(--bc-fs-xs);
      }
    `
  ],
  template: `
    <div class="stepper" [class.small]="size() === 'sm'" [class.xs]="size() === 'xs'">
      <button
        type="button"
        [disabled]="!allowZero() && qty() <= 1"
        [attr.aria-label]="removes() ? 'Remove ' + label() : 'Fewer ' + label()"
        (click)="emit(qty() - 1)"
      >
        <ion-icon [name]="removes() ? 'trash-outline' : 'remove-outline'" aria-hidden="true" />
      </button>
      <input
        type="number"
        inputmode="numeric"
        min="1"
        [max]="max()"
        [value]="qty()"
        [attr.aria-label]="'Quantity of ' + label()"
        (change)="typed($event)"
        (keydown.enter)="blur($event)"
      />
      <button type="button" [disabled]="qty() >= max()" [attr.aria-label]="'More ' + label()" (click)="emit(qty() + 1)">
        <ion-icon name="add-outline" aria-hidden="true" />
      </button>
    </div>
  `
})
export class QtyStepperComponent {
  qty = input.required<number>();
  max = input(MAX_LINE_QTY);
  /** Minus at 1 emits 0, to take the product out. */
  allowZero = input(false);
  /** xs fills the width it is given. */
  size = input<'xs' | 'sm' | 'md'>('md');
  /** Product name, for screen readers. */
  label = input('this product');
  qtyChange = output<number>();

  removes() {
    return this.allowZero() && this.qty() <= 1;
  }

  emit(value: number) {
    const min = this.allowZero() ? 0 : 1;
    const next = Math.min(this.max(), Math.max(min, Math.floor(value)));
    if (next !== this.qty()) this.qtyChange.emit(next);
    return next;
  }

  typed(event: Event) {
    const field = event.target as HTMLInputElement;
    const value = Number(field.value);
    // An empty or invalid entry goes back to the current quantity; 0 only takes the product out when allowed.
    const next = field.value.trim() === '' || !Number.isFinite(value) ? this.qty() : this.emit(value);
    // The bound value does not change when the quantity stays the same, so put it back by hand.
    field.value = String(next);
  }

  blur(event: Event) {
    (event.target as HTMLInputElement).blur();
  }
}
