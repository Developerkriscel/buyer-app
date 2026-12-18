import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';

/**
 * A white card holding one chart, with a heading and a switch between the chart and the same figures as a table.
 * Put the chart in an element marked `chart` and the table in one marked `table`; anything else goes below both.
 */
@Component({
  selector: 'app-chart-card',
  standalone: true,
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="cc-head">
      <div class="cc-titles">
        <h3>{{ heading() }}</h3>
        @if (sub()) {
          <p>{{ sub() }}</p>
        }
      </div>
      @if (table()) {
        <div class="cc-toggle" role="group" [attr.aria-label]="'Show ' + heading() + ' as'">
          <button type="button" [class.on]="view() === 'chart'" [attr.aria-pressed]="view() === 'chart'" (click)="view.set('chart')" aria-label="Chart">
            <ion-icon [name]="chartIcon()" aria-hidden="true" />
          </button>
          <button type="button" [class.on]="view() === 'table'" [attr.aria-pressed]="view() === 'table'" (click)="view.set('table')" aria-label="Table">
            <ion-icon name="list-outline" aria-hidden="true" />
          </button>
        </div>
      }
    </header>
    <div class="cc-body" [hidden]="view() !== 'chart'"><ng-content select="[chart]" /></div>
    <div class="cc-body cc-table" [hidden]="view() !== 'table'"><ng-content select="[table]" /></div>
    <ng-content />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
      padding: 16px;
      border-radius: var(--bc-radius, 16px);
      background: #fff;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      border: 1px solid #e8edf3;
    }
    [hidden] {
      display: none !important;
    }
    .cc-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .cc-titles {
      min-width: 0;
    }
    h3 {
      margin: 0;
      color: var(--bc-ink, #0f172a);
      font-size: var(--bc-fs-md, 15px);
      font-weight: 700;
    }
    p {
      margin: 3px 0 0;
      color: var(--bc-muted, #64748b);
      font-size: var(--bc-fs-xs, 12px);
    }
    .cc-toggle {
      display: inline-flex;
      flex-shrink: 0;
      padding: 2px;
      border-radius: 10px;
      background: #f1f5f9;
    }
    .cc-toggle button {
      display: grid;
      place-items: center;
      width: 34px;
      height: 28px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--bc-muted, #64748b);
      font-size: 16px;
      cursor: pointer;
    }
    .cc-toggle button.on {
      background: #fff;
      color: var(--bc-ink, #0f172a);
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.12);
    }
    .cc-toggle button:focus-visible {
      outline: 2px solid var(--bc-primary, #2563eb);
      outline-offset: 1px;
    }
    .cc-body {
      min-width: 0;
    }
    .cc-table {
      max-height: 320px;
      overflow: auto;
    }
  `
})
export class ChartCardComponent {
  heading = input.required<string>();
  sub = input<string>('');
  /** Offer the table view. */
  table = input(true);
  chartIcon = input('stats-chart-outline');
  view = signal<'chart' | 'table'>('chart');
}
