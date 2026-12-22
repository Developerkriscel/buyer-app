import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';

/** Anything a tab can stand for: a category, a brand. */
export interface TabItem {
  id: number;
  name: string;
}

/** The first brand tab on Home: "All Frozen Products" under Frozen, "All Products" with no category. */
export function allProductsLabel(category: string | null | undefined) {
  const name = (category || '').trim();
  if (!name) return 'All Products';
  return /\bproducts$/i.test(name) ? `All ${name}` : `All ${name} Products`;
}

/**
 * One row of tabs that scrolls sideways: an "All" tab first, then one tab per item. The catalog uses it for the
 * brands of the chosen category; Home for the brands of the chosen tile. The active tab is kept in view.
 * Host class "inline": inside a page section, without a frame of its own.
 */
@Component({
  selector: 'app-filter-tabs',
  standalone: true,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .filter-tabs {
        display: flex;
        gap: 8px;
        overflow-x: auto;
        padding: 10px 12px;
        border-bottom: 1px solid #eef2f7;
        background: #fff;
        scrollbar-width: none;
        scroll-snap-type: x proximity;
        /* Tabs snap to where the padding ends, so the first tab stays clear of the edge. */
        scroll-padding-inline: 12px;
      }
      .filter-tabs::-webkit-scrollbar {
        display: none;
      }
      .filter-tab {
        flex: none;
        min-height: 36px;
        padding: 7px 14px;
        border: 1px solid #e2e8f0;
        border-radius: 999px;
        background: #f8fafc;
        color: #475569;
        font: inherit;
        font-size: var(--bc-fs-xs);
        font-weight: 600;
        white-space: nowrap;
        cursor: pointer;
        scroll-snap-align: start;
      }
      .filter-tab.active {
        border-color: #2563eb;
        background: #eff6ff;
        color: #1d4ed8;
        box-shadow: inset 0 0 0 1px rgba(37, 99, 235, 0.12);
      }
      .filter-tab:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: 2px;
      }
      :host(.inline) .filter-tabs {
        margin: 0 0 12px;
        padding: 2px 2px 4px;
        border-bottom: 0;
        background: transparent;
        scroll-padding-inline: 2px;
      }
      @media (any-hover: hover) {
        .filter-tab:not(.active):hover {
          border-color: #cbd5e1;
          background: #f1f5f9;
        }
      }
    `
  ],
  template: `
    <nav #bar class="filter-tabs" [attr.aria-label]="label()">
      <button type="button" class="filter-tab" [class.active]="selectedId() === null" [attr.aria-pressed]="selectedId() === null" (click)="picked.emit(null)">
        {{ allLabel() }}
      </button>
      @for (item of items(); track item.id) {
        <button
          type="button"
          class="filter-tab"
          [class.active]="selectedId() === item.id"
          [attr.aria-pressed]="selectedId() === item.id"
          (click)="picked.emit(item)"
        >
          {{ item.name }}
        </button>
      }
    </nav>
  `
})
export class FilterTabsComponent<T extends TabItem> {
  /** The tabs after "All", in the order given. */
  items = input.required<readonly T[]>();
  /** The chosen item's id; null for the "All" tab. */
  selectedId = input<number | null>(null);
  allLabel = input('All');
  /** What the row filters, for screen readers: "Categories", "Bakery brands". */
  label = input.required<string>();
  picked = output<T | null>();

  private bar = viewChild.required<ElementRef<HTMLElement>>('bar');

  constructor() {
    // A new choice or a new list of tabs: bring the active tab into view.
    effect(() => {
      this.selectedId();
      this.items();
      setTimeout(() => this.revealActive(), 60);
    });
  }

  /** Sideways only, so the page itself does not move. */
  private revealActive() {
    const bar = this.bar().nativeElement;
    const tab = bar.querySelector<HTMLElement>('.filter-tab.active');
    if (!tab) return;
    const barBox = bar.getBoundingClientRect();
    const tabBox = tab.getBoundingClientRect();
    if (tabBox.left >= barBox.left && tabBox.right <= barBox.right) return;
    const left = bar.scrollLeft + tabBox.left - barBox.left - (bar.clientWidth - tabBox.width) / 2;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    bar.scrollTo({ left: Math.max(0, left), behavior: reduce ? 'auto' : 'smooth' });
  }
}
