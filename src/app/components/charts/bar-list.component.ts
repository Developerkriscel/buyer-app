import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, signal } from '@angular/core';

export interface BarListRow {
  key: string;
  label: string;
  /** A second, smaller line under the label, e.g. the product's category. */
  note?: string | null;
  value: number;
  /** The value as shown at the end of the row, e.g. "12 units". */
  display: string;
  /** More about the row, shown on hover, tap or focus, e.g. "₹5,697 · 2 orders". */
  detail?: string;
  /** This row's bar colour, in place of the list's. */
  color?: string;
}

/**
 * Ranked horizontal bars, longest first. Each bar starts at the same baseline, so lengths compare directly;
 * the label sits above the bar and the value at its end.
 */
@Component({
  selector: 'app-bar-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:pointerdown)': 'onDocumentPointer($event)' },
  template: `
    <ol class="bl" [attr.aria-label]="label()">
      @for (row of shown(); track row.key; let i = $index) {
        <li
          tabindex="0"
          [class.on]="active() === row.key"
          [class.dim]="active() !== null && active() !== row.key"
          [attr.aria-label]="(ranked() ? i + 1 + '. ' : '') + row.label + ': ' + row.display + (row.detail ? ', ' + row.detail : '')"
          (focus)="active.set(row.key)"
          (blur)="active.set(null)"
          (pointerenter)="onEnter($event, row.key)"
          (pointerleave)="onLeave($event)"
          (pointerdown)="active.set(row.key)"
        >
          <div class="bl-head" [class.unranked]="!ranked()">
            @if (ranked()) {
              <span class="bl-rank" aria-hidden="true">{{ i + 1 }}</span>
            }
            <span class="bl-name">
              {{ row.label }}
              @if (row.note) {
                <small>{{ row.note }}</small>
              }
            </span>
            <span class="bl-value">{{ row.display }}</span>
          </div>
          <div class="bl-track" aria-hidden="true">
            <div class="bl-bar" [class.zero]="row.value <= 0" [style.width.%]="row.pct" [style.background]="row.color || color()"></div>
            @if (active() === row.key && row.detail) {
              <span class="bl-tip" [class.flip]="row.pct >= 50" [style.left.%]="row.pct">{{ row.detail }}</span>
            }
          </div>
        </li>
      }
    </ol>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .bl {
      display: grid;
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      gap: 6px;
      padding: 8px;
      border-radius: 10px;
      outline: none;
      cursor: default;
      transition: opacity 0.15s ease;
    }
    li.on {
      background: #f8fafc;
    }
    li.dim {
      opacity: 0.6;
    }
    li:focus-visible {
      box-shadow: inset 0 0 0 2px var(--bc-primary, #2563eb);
    }
    .bl-head {
      display: grid;
      grid-template-columns: auto 1fr auto;
      align-items: baseline;
      gap: 8px;
    }
    .bl-rank {
      color: var(--bc-muted, #64748b);
      font-size: var(--bc-fs-xs, 12px);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .bl-name {
      min-width: 0;
      color: var(--bc-ink, #0f172a);
      font-size: var(--bc-fs-sm, 13px);
      font-weight: 600;
      line-height: 1.3;
    }
    .bl-name small {
      display: block;
      margin-top: 1px;
      color: var(--bc-muted, #64748b);
      font-size: var(--bc-fs-xs, 12px);
      font-weight: 500;
    }
    .bl-value {
      color: var(--bc-ink, #0f172a);
      font-size: var(--bc-fs-sm, 13px);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .bl-track {
      position: relative;
      height: 14px;
    }
    .bl-bar {
      height: 100%;
      min-width: 3px;
      border-radius: 0 4px 4px 0;
    }
    .bl-bar.zero {
      min-width: 0;
    }
    .bl-head.unranked {
      grid-template-columns: 1fr auto;
    }
    .bl-tip {
      position: absolute;
      top: calc(100% + 6px);
      z-index: 2;
      padding: 6px 9px;
      border-radius: 8px;
      background: #0f172a;
      color: #fff;
      font-size: var(--bc-fs-xs, 12px);
      font-weight: 600;
      white-space: nowrap;
      pointer-events: none;
      transform: translateX(-12px);
      box-shadow: 0 8px 20px rgba(15, 23, 42, 0.18);
    }
    .bl-tip.flip {
      transform: translateX(calc(-100% + 12px));
    }
  `
})
export class BarListComponent {
  rows = input.required<BarListRow[]>();
  /** Show at most this many rows. */
  limit = input(5);
  color = input('#2563eb');
  /** Number the rows 1, 2, 3…; off for rows in a fixed order, such as age bands. */
  ranked = input(true);
  /** What the list ranks, for screen readers. */
  label = input.required<string>();

  active = signal<string | null>(null);
  private host = inject(ElementRef<HTMLElement>);

  shown = computed(() => {
    const rows = this.rows().slice(0, this.limit());
    const max = Math.max(0, ...rows.map((r) => r.value));
    return rows.map((row) => ({ ...row, pct: max > 0 ? (row.value / max) * 100 : 0 }));
  });

  onEnter(event: PointerEvent, key: string) {
    if (event.pointerType === 'mouse') this.active.set(key);
  }

  onLeave(event: PointerEvent) {
    if (event.pointerType === 'mouse') this.active.set(null);
  }

  onDocumentPointer(event: PointerEvent) {
    if (this.active() !== null && !this.host.nativeElement.contains(event.target as Node)) this.active.set(null);
  }
}
