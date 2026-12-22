import { Component, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';

const STEPS = ['Buyer Code', 'Buyer Details', 'Email Verification', 'Create Password', 'Completed'];

/** Where the buyer is in first-time registration: five numbered steps, ticked off as they are done. */
@Component({
  selector: 'app-register-steps',
  standalone: true,
  imports: [IonIcon],
  template: `
    <ol class="steps" aria-label="Registration progress">
      @for (label of steps; track label; let i = $index) {
        <li [class.done]="isDone(i + 1)" [class.current]="i + 1 === current()" [attr.aria-current]="i + 1 === current() ? 'step' : null">
          <span class="dot">
            @if (isDone(i + 1)) { <ion-icon name="checkmark-outline" aria-hidden="true" /> } @else { {{ i + 1 }} }
          </span>
          <span class="label">{{ label }}</span>
        </li>
      }
    </ol>
  `,
  styles: `
    .steps {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      margin: 0 0 24px;
      padding: 0;
      list-style: none;
    }

    li {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      min-width: 0;
      color: var(--bc-muted);
      font-size: 11px;
      font-weight: 500;
      line-height: 1.25;
      text-align: center;
    }

    /* The line from the step before. */
    li + li::before {
      position: absolute;
      top: 13px;
      right: calc(50% + 18px);
      left: calc(-50% + 18px);
      height: 2px;
      border-radius: 2px;
      background: #e2e8f0;
      content: '';
    }

    li.done::before,
    li.current::before {
      background: var(--bc-primary);
    }

    .dot {
      display: grid;
      width: 28px;
      height: 28px;
      place-items: center;
      border: 2px solid #e2e8f0;
      border-radius: 50%;
      background: #fff;
      font-size: var(--bc-fs-xs);
      font-weight: 700;
    }

    .dot ion-icon {
      font-size: 16px;
    }

    li.current .dot {
      border-color: var(--bc-primary);
      color: var(--bc-primary);
      box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.14);
    }

    li.done .dot {
      border-color: var(--bc-primary);
      background: var(--bc-primary);
      color: #fff;
    }

    li.current .label {
      color: var(--bc-ink);
      font-weight: 700;
    }

    @media (min-width: 600px) {
      li {
        font-size: var(--bc-fs-xs);
      }
    }
  `
})
export class RegisterStepsComponent {
  /** 1 (Buyer Code) to 5 (Completed). */
  current = input.required<number>();
  steps = STEPS;

  /** The last step is done as soon as it is reached. */
  isDone(step: number) {
    return step < this.current() || (step === STEPS.length && this.current() === STEPS.length);
  }
}
