import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';

export interface DonutSlice {
  key: string;
  label: string;
  value: number;
  color: string;
  /** Shown beside the label, e.g. for a status. */
  icon?: string;
}

const R = 96;

/**
 * A part-to-whole chart: a doughnut (inner > 0) or a pie (inner = 0), with a legend giving each part's value and share.
 * Hover or tap a part, or move through the legend with the keyboard, to read it.
 */
@Component({
  selector: 'app-donut-chart',
  standalone: true,
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:pointerdown)': 'onDocumentPointer($event)' },
  template: `
    <div class="dc">
      <div class="dc-figure">
        <svg viewBox="-100 -100 200 200" role="img" [attr.aria-label]="summary()">
          @for (arc of arcs(); track arc.key) {
            <path
              [attr.d]="arc.d"
              [attr.fill]="arc.color"
              [class.dim]="active() !== null && active() !== arc.key"
              (pointerenter)="onEnter($event, arc.key)"
              (pointerdown)="active.set(arc.key)"
              (pointerleave)="onLeave($event)"
            />
          }
          @if (!arcs().length) {
            <circle class="empty" [attr.fill]="inner() > 0 ? 'none' : '#eef2f6'" [attr.stroke-width]="inner() > 0 ? 96 * (1 - inner()) : 0" [attr.r]="inner() > 0 ? 96 * (1 + inner()) / 2 : 96" />
          }
        </svg>
        @if (inner() > 0) {
          <div class="dc-center" aria-hidden="true">
            @if (activeRow(); as row) {
              <strong>{{ format()(row.value) }}</strong>
              <span>{{ row.label }} · {{ row.pct }}</span>
            } @else {
              <strong>{{ centerValue() }}</strong>
              <span>{{ centerLabel() }}</span>
            }
          </div>
        } @else if (activeRow(); as row) {
          <div class="dc-tip" [style.left.%]="row.tipX" [style.top.%]="row.tipY" aria-hidden="true">
            <span>{{ row.label }}</span>
            <strong>{{ format()(row.value) }} · {{ row.pct }}</strong>
          </div>
        }
      </div>

      <ul class="dc-legend">
        @for (row of rows(); track row.key) {
          <li>
            <button
              type="button"
              [class.on]="active() === row.key"
              [class.with-icon]="!!row.icon"
              [class.dim]="active() !== null && active() !== row.key"
              [attr.aria-label]="row.label + ': ' + format()(row.value) + ', ' + row.pct"
              (focus)="active.set(row.key)"
              (blur)="active.set(null)"
              (pointerenter)="onEnter($event, row.key)"
              (pointerleave)="onLeave($event)"
            >
              <i class="swatch" [style.background]="row.color"></i>
              @if (row.icon) {
                <ion-icon [name]="row.icon" aria-hidden="true" />
              }
              <span class="lg-label">{{ row.label }}</span>
              <span class="lg-value">{{ format()(row.value) }}</span>
              <span class="lg-pct">{{ row.pct }}</span>
            </button>
          </li>
        }
      </ul>
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .dc {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 18px 28px;
    }
    .dc-figure {
      position: relative;
      width: 176px;
      height: 176px;
      flex-shrink: 0;
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
      overflow: visible;
    }
    path {
      stroke: #fff;
      stroke-width: 2;
      stroke-linejoin: round;
      vector-effect: non-scaling-stroke;
      transition: opacity 0.15s ease;
      cursor: pointer;
    }
    path.dim {
      opacity: 0.35;
    }
    .empty {
      stroke: #eef2f6;
    }
    .dc-center {
      position: absolute;
      inset: 0;
      display: grid;
      place-content: center;
      gap: 2px;
      padding: 0 34px;
      text-align: center;
      pointer-events: none;
    }
    .dc-center strong {
      color: var(--bc-ink, #0f172a);
      font-size: var(--bc-fs-lg, 18px);
      font-weight: 800;
      line-height: 1.15;
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
    .dc-center span {
      color: var(--bc-muted, #64748b);
      font-size: var(--bc-fs-xs, 12px);
    }
    .dc-tip {
      position: absolute;
      z-index: 2;
      display: grid;
      gap: 2px;
      padding: 8px 10px;
      border-radius: 10px;
      background: #0f172a;
      color: #cbd5e1;
      font-size: var(--bc-fs-xs, 12px);
      white-space: nowrap;
      pointer-events: none;
      transform: translate(-50%, -50%);
      box-shadow: 0 8px 20px rgba(15, 23, 42, 0.18);
    }
    .dc-tip strong {
      color: #fff;
      font-size: var(--bc-fs-sm, 13px);
      font-variant-numeric: tabular-nums;
    }
    .dc-legend {
      flex: 1 1 220px;
      max-width: 360px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .dc-legend button {
      display: grid;
      grid-template-columns: auto 1fr auto 44px;
      align-items: center;
      gap: 8px;
      width: 100%;
      min-height: 36px;
      padding: 6px 8px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: var(--bc-ink, #0f172a);
      font: inherit;
      font-size: var(--bc-fs-sm, 13px);
      text-align: left;
      cursor: default;
      transition: opacity 0.15s ease;
    }
    .dc-legend button.with-icon {
      grid-template-columns: auto auto 1fr auto 44px;
    }
    .dc-legend button.on {
      background: #f1f5f9;
    }
    .dc-legend button.dim {
      opacity: 0.55;
    }
    .dc-legend button:focus-visible {
      outline: 2px solid var(--bc-primary, #2563eb);
      outline-offset: -2px;
    }
    .swatch {
      width: 10px;
      height: 10px;
      border-radius: 3px;
    }
    ion-icon {
      color: var(--bc-ink, #0f172a);
      font-size: 15px;
    }
    .lg-label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .lg-value {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .lg-pct {
      color: var(--bc-muted, #64748b);
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
  `
})
export class DonutChartComponent {
  slices = input.required<DonutSlice[]>();
  /** 0 draws a pie; 0.62 a doughnut. */
  inner = input(0.62);
  format = input<(value: number) => string>((value) => String(value));
  centerValue = input<string | number>('');
  centerLabel = input('');
  /** What the chart shows, for screen readers. */
  label = input.required<string>();

  active = signal<string | null>(null);
  private host = inject(ElementRef<HTMLElement>);

  private total = computed(() => this.slices().reduce((sum, s) => sum + Math.max(0, s.value), 0));

  rows = computed(() => {
    const total = this.total();
    let start = -Math.PI / 2;
    return this.slices().map((slice) => {
      const share = total > 0 ? Math.max(0, slice.value) / total : 0;
      const mid = start + (share * Math.PI * 2) / 2;
      start += share * Math.PI * 2;
      const pct = share === 0 ? '0%' : share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`;
      // Tooltip spot, as a percentage of the figure, part-way out along the slice.
      return { ...slice, share, pct, tipX: 50 + Math.cos(mid) * 30, tipY: 50 + Math.sin(mid) * 30 };
    });
  });

  activeRow = computed(() => this.rows().find((row) => row.key === this.active()) || null);

  arcs = computed(() => {
    const innerR = R * this.inner();
    let start = -Math.PI / 2;
    const arcs: { key: string; color: string; d: string }[] = [];
    for (const row of this.rows()) {
      if (row.share <= 0) continue;
      const end = start + row.share * Math.PI * 2;
      arcs.push({ key: row.key, color: row.color, d: row.share >= 0.9999 ? ring(innerR) : arc(start, end, innerR) });
      start = end;
    }
    return arcs;
  });

  summary = computed(
    () => `${this.label()}: ${this.rows().map((row) => `${row.label} ${this.format()(row.value)} (${row.pct})`).join(', ')}`
  );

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

const point = (angle: number, radius: number) => `${(Math.cos(angle) * radius).toFixed(3)},${(Math.sin(angle) * radius).toFixed(3)}`;

/** One slice from angle a to b; a wedge when innerR is 0. */
function arc(a: number, b: number, innerR: number) {
  const large = b - a > Math.PI ? 1 : 0;
  const outer = `M${point(a, R)}A${R},${R} 0 ${large} 1 ${point(b, R)}`;
  if (innerR <= 0) return `${outer}L0,0Z`;
  return `${outer}L${point(b, innerR)}A${innerR},${innerR} 0 ${large} 0 ${point(a, innerR)}Z`;
}

/** A whole circle (or ring), for a part that is 100%. */
function ring(innerR: number) {
  const outer = `M${R},0A${R},${R} 0 1 1 ${-R},0A${R},${R} 0 1 1 ${R},0Z`;
  if (innerR <= 0) return outer;
  return `${outer}M${innerR},0A${innerR},${innerR} 0 1 0 ${-innerR},0A${innerR},${innerR} 0 1 0 ${innerR},0Z`;
}
