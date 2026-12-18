import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, input, signal } from '@angular/core';
import { compactMoney, niceTicks, type SeriesPoint } from '../../core/analytics';

const TOP = 22;
const BOTTOM = 26;
const RIGHT = 12;

/**
 * One series over time, as a line with a soft area under it or as columns. Hover, tap or use the arrow keys
 * to read each value; the largest value is labelled.
 */
@Component({
  selector: 'app-time-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:pointerdown)': 'onDocumentPointer($event)' },
  template: `
    <div
      class="tc"
      tabindex="0"
      role="group"
      aria-roledescription="chart"
      [attr.aria-label]="label() + '. Use the left and right arrow keys to read each value.'"
      (keydown)="onKey($event)"
      (focus)="onFocus()"
      (blur)="active.set(null)"
    >
      <svg
        [attr.width]="width()"
        [attr.height]="height()"
        [attr.viewBox]="'0 0 ' + width() + ' ' + height()"
        aria-hidden="true"
        (pointerdown)="onPointer($event)"
        (pointermove)="onPointer($event)"
        (pointerleave)="onLeave($event)"
      >
        @for (tick of yTicks(); track tick.value) {
          <line class="grid" [class.base]="tick.value === 0" [attr.x1]="left()" [attr.x2]="width() - right" [attr.y1]="tick.y" [attr.y2]="tick.y" />
          <text class="ytick" [attr.x]="left() - 8" [attr.y]="tick.y" dy="0.32em" text-anchor="end">{{ tick.text }}</text>
        }
        @for (tick of xTicks(); track tick.index) {
          <text class="xtick" [attr.x]="tick.x" [attr.y]="height() - 7" [attr.text-anchor]="tick.anchor">{{ tick.text }}</text>
        }

        @if (kind() === 'line') {
          <path class="area" [attr.d]="areaPath()" [attr.fill]="color()" />
          <path class="line" [attr.d]="linePath()" [attr.stroke]="color()" />
          @if (activePoint(); as p) {
            <line class="crosshair" [attr.x1]="p.x" [attr.x2]="p.x" [attr.y1]="top" [attr.y2]="baseY()" />
          }
          @for (p of markers(); track p.index) {
            <circle class="marker" [attr.cx]="p.x" [attr.cy]="p.y" r="5" [attr.fill]="color()" />
          }
        } @else {
          @if (activePoint(); as p) {
            <rect class="band" [attr.x]="p.x - band() / 2" [attr.y]="top" [attr.width]="band()" [attr.height]="baseY() - top" rx="4" />
          }
          @for (bar of bars(); track bar.index) {
            <path [attr.d]="bar.d" [attr.fill]="color()" [attr.opacity]="active() === null || active() === bar.index ? 1 : 0.4" />
          }
        }

        @if (peak(); as p) {
          @if (active() === null) {
            <text class="peak" [attr.x]="p.x" [attr.y]="p.y - 10" [attr.text-anchor]="p.anchor">{{ p.text }}</text>
          }
        }
      </svg>

      @if (tip(); as t) {
        <div class="tip" [class]="'tip ' + t.align" [style.left.px]="t.x" [style.top.px]="t.y" aria-hidden="true">
          <span class="tip-label">{{ t.label }}</span>
          <span class="tip-value"><i [style.background]="color()"></i>{{ t.value }}</span>
        </div>
      }
      <span class="sr-only" aria-live="polite">{{ tip() ? tip()!.label + ': ' + tip()!.value : '' }}</span>
    </div>
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      min-width: 0;
    }
    .tc {
      position: relative;
      border-radius: 8px;
      outline: none;
      touch-action: pan-y;
      user-select: none;
      -webkit-user-select: none;
    }
    .tc:focus-visible {
      box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--bc-primary, #2563eb);
    }
    svg {
      display: block;
      overflow: visible;
    }
    .grid {
      stroke: #eef2f6;
      stroke-width: 1;
      shape-rendering: crispEdges;
    }
    .grid.base {
      stroke: #cbd5e1;
    }
    .ytick,
    .xtick {
      fill: var(--bc-muted, #64748b);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }
    .peak {
      fill: var(--bc-ink, #0f172a);
      font-size: 11px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .area {
      fill-opacity: 0.1;
      stroke: none;
    }
    .line {
      fill: none;
      stroke-width: 2;
      stroke-linejoin: round;
      stroke-linecap: round;
    }
    .marker {
      stroke: #fff;
      stroke-width: 2;
    }
    .crosshair {
      stroke: #94a3b8;
      stroke-width: 1;
      shape-rendering: crispEdges;
    }
    .band {
      fill: #f1f5f9;
    }
    .tip {
      position: absolute;
      z-index: 2;
      display: grid;
      gap: 2px;
      min-width: 96px;
      padding: 8px 10px;
      border-radius: 10px;
      background: #0f172a;
      color: #fff;
      font-size: var(--bc-fs-xs, 12px);
      white-space: nowrap;
      pointer-events: none;
      box-shadow: 0 8px 20px rgba(15, 23, 42, 0.18);
      transform: translate(-50%, calc(-100% - 12px));
    }
    .tip.start {
      transform: translate(-12px, calc(-100% - 12px));
    }
    .tip.end {
      transform: translate(calc(-100% + 12px), calc(-100% - 12px));
    }
    .tip-label {
      color: #cbd5e1;
    }
    .tip-value {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: var(--bc-fs-sm, 13px);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .tip-value i {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      box-shadow: 0 0 0 1.5px #fff;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `
})
export class TimeChartComponent {
  points = input.required<SeriesPoint[]>();
  kind = input<'line' | 'column'>('line');
  /** What the chart shows, for screen readers, e.g. "Purchase value over time". */
  label = input.required<string>();
  /** Formats a value for the tooltip, e.g. "₹5,697". */
  format = input<(value: number) => string>((value) => String(value));
  color = input('#2563eb');
  height = input(210);

  readonly top = TOP;
  readonly right = RIGHT;
  /** The index of the point being read, or null. */
  active = signal<number | null>(null);
  width = signal(320);

  private host = inject(ElementRef<HTMLElement>);

  constructor() {
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.floor(entry.contentRect.width);
      if (width > 0 && width !== this.width()) this.width.set(width);
    });
    observer.observe(this.host.nativeElement);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }

  private ticks = computed(() => niceTicks(Math.max(0, ...this.points().map((p) => p.value))));
  private maxTick = computed(() => this.ticks()[this.ticks().length - 1] || 1);

  /** Room for the longest axis label. */
  left = computed(() => Math.max(30, Math.max(...this.ticks().map((t) => compactMoney(t).length)) * 6.6 + 12));
  baseY = computed(() => this.height() - BOTTOM);
  band = computed(() => (this.width() - this.left() - RIGHT) / Math.max(1, this.points().length));

  private x = (index: number) => this.left() + (index + 0.5) * this.band();
  private y = (value: number) => TOP + (this.baseY() - TOP) * (1 - value / this.maxTick());

  yTicks = computed(() => this.ticks().map((value) => ({ value, y: Math.round(this.y(value)) + 0.5, text: compactMoney(value) })));

  /** Enough axis labels to fit without crowding: about one every 56px. */
  xTicks = computed(() => {
    const points = this.points();
    const room = Math.max(1, Math.floor((this.width() - this.left() - RIGHT) / 56));
    const step = Math.max(1, Math.ceil(points.length / room));
    return points
      .map((p, index) => ({ index, text: p.tick, x: this.x(index) }))
      .filter((t) => t.index % step === 0)
      .map((t) => ({ ...t, anchor: this.anchorAt(t.x, 22) }));
  });

  private coords = computed(() => this.points().map((p, index) => ({ index, x: this.x(index), y: this.y(p.value), value: p.value })));

  linePath = computed(() => this.coords().map((c, i) => `${i ? 'L' : 'M'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(''));
  areaPath = computed(() => {
    const coords = this.coords();
    if (!coords.length) return '';
    const base = this.baseY();
    return `${this.linePath()}L${coords[coords.length - 1].x.toFixed(1)},${base}L${coords[0].x.toFixed(1)},${base}Z`;
  });

  /** Columns no thicker than 24px, square at the baseline and rounded at the value end. */
  bars = computed(() => {
    const width = Math.max(2, Math.min(24, this.band() * 0.62));
    const base = this.baseY();
    return this.coords()
      .filter((c) => c.value > 0)
      .map((c) => {
        const x0 = c.x - width / 2;
        const x1 = c.x + width / 2;
        const top = Math.min(c.y, base - 1);
        const r = Math.min(4, width / 2, base - top);
        return {
          index: c.index,
          d: `M${x0},${base}V${top + r}A${r},${r} 0 0 1 ${x0 + r},${top}H${x1 - r}A${r},${r} 0 0 1 ${x1},${top + r}V${base}Z`
        };
      });
  });

  /** The largest value, labelled on the chart. */
  peak = computed(() => {
    const coords = this.coords();
    const best = coords.reduce<(typeof coords)[number] | null>((top, c) => (c.value > (top?.value ?? 0) ? c : top), null);
    if (!best) return null;
    const y = this.kind() === 'column' ? Math.min(best.y, this.baseY() - 1) : best.y;
    return { index: best.index, x: best.x, y, text: compactMoney(best.value), anchor: this.anchorAt(best.x, 20) };
  });

  activePoint = computed(() => {
    const index = this.active();
    return index === null ? null : this.coords()[index] || null;
  });

  /** Line markers: the point being read, the peak, and a lone point (a line needs two). */
  markers = computed(() => {
    const coords = this.coords();
    const shown = new Set<number>();
    const active = this.active();
    if (active !== null) shown.add(active);
    else if (this.peak()) shown.add(this.peak()!.index);
    if (coords.length === 1) shown.add(0);
    return coords.filter((c) => shown.has(c.index));
  });

  tip = computed(() => {
    const point = this.activePoint();
    if (!point) return null;
    const source = this.points()[point.index];
    const y = this.kind() === 'column' ? Math.min(point.y, this.baseY()) : point.y;
    return {
      x: point.x,
      y: Math.max(TOP + 4, y),
      label: source.label,
      value: this.format()(source.value),
      align: this.anchorAt(point.x, 70) === 'middle' ? '' : this.anchorAt(point.x, 70)
    };
  });

  /** Keeps text that is centred on x inside the chart. */
  private anchorAt(x: number, half: number) {
    if (x - half < 0) return 'start';
    if (x + half > this.width()) return 'end';
    return 'middle';
  }

  onPointer(event: PointerEvent) {
    const svg = event.currentTarget as SVGElement;
    const x = event.clientX - svg.getBoundingClientRect().left;
    const index = Math.floor((x - this.left()) / this.band());
    this.active.set(Math.max(0, Math.min(this.points().length - 1, index)));
  }

  /** A mouse leaving clears the tooltip; on touch it stays until the next tap elsewhere. */
  onLeave(event: PointerEvent) {
    if (event.pointerType === 'mouse') this.active.set(null);
  }

  onDocumentPointer(event: PointerEvent) {
    if (this.active() !== null && !this.host.nativeElement.contains(event.target as Node)) this.active.set(null);
  }

  onFocus() {
    if (this.active() === null) this.active.set(this.points().length - 1);
  }

  onKey(event: KeyboardEvent) {
    const last = this.points().length - 1;
    const current = this.active() ?? last;
    const next =
      event.key === 'ArrowLeft' ? current - 1 : event.key === 'ArrowRight' ? current + 1 : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
    if (event.key === 'Escape') this.active.set(null);
    if (next === null) return;
    event.preventDefault();
    this.active.set(Math.max(0, Math.min(last, next)));
  }
}
