import type { ContainerCategory, ContainerRow, ContainerStageKey, ContainerSort, ContainerStatusFilter } from '../../core/api.service';
import { parseApiDate } from '../../core/format';

/** The colour family of each group; the same in the summary cards, chips and details. */
export type ContainerTone = 'indigo' | 'blue' | 'green' | 'red' | 'amber' | 'teal';

export const CATEGORY_TONES: Record<ContainerCategory, ContainerTone> = {
  on_water: 'blue',
  in_transit: 'amber',
  delivered: 'green',
  cancelled: 'red'
};

/** Icon for each stage of the journey. Icons are registered in app.component.ts or on the page. */
export const STAGE_ICONS: Record<ContainerStageKey | 'cancelled', string> = {
  booked: 'calendar-outline',
  stuffed: 'cube-outline',
  departed: 'boat-outline',
  in_transit: 'boat-outline',
  arrived: 'location-outline',
  customs: 'shield-checkmark-outline',
  out_for_delivery: 'car-outline',
  delivered: 'checkmark-circle-outline',
  cancelled: 'close-circle-outline'
};

export const STATUS_OPTIONS: { value: ContainerStatusFilter; label: string }[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'on_water', label: 'On water' },
  { value: 'in_transit', label: 'In transit' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'upcoming', label: 'Arrivals to come (ETA)' },
  { value: 'delayed', label: 'Delayed' }
];

export const SORT_OPTIONS: { value: ContainerSort; label: string }[] = [
  { value: 'booking_desc', label: 'Booking date: newest' },
  { value: 'booking_asc', label: 'Booking date: oldest' },
  { value: 'eta_asc', label: 'ETA: soonest' },
  { value: 'eta_desc', label: 'ETA: latest' }
];

/** Whole days from today (local) to an API date: 0 today, 1 tomorrow, negative if past. */
export function daysUntil(value: string | null | undefined, today = new Date()): number | null {
  const date = parseApiDate(value);
  if (!date) return null;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((end - start) / 86400000);
}

/**
 * A product line of the cargo: "2,000 bags of 10 kg" from 2000 and "10 kg bag",
 * "800 packs of 10 x 300 g" from 800 and "10 x 300 g".
 */
export function packLine(qty: number, packSize: string | null) {
  const count = (qty || 0).toLocaleString('en-IN');
  const pack = String(packSize || '').trim();
  const match = /\b(bag|pack|carton|tin|box|case|jar|bottle|loaf)\b/i.exec(pack);
  const unit = match ? match[1].toLowerCase() : 'pack';
  const units = qty === 1 ? unit : unit === 'box' ? 'boxes' : unit === 'loaf' ? 'loaves' : `${unit}s`;
  const size = (match ? pack.replace(match[0], '') : pack).replace(/\s+/g, ' ').trim();
  return size ? `${count} ${units} of ${size}` : `${count} ${units}`;
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * A short note on the ETA: delayed (red), arrived late (amber) or on time (green), or how soon it is due
 * (blue, within a week). Null when there is nothing to add.
 */
export function etaNote(c: ContainerRow, today = new Date()): { text: string; tone: ContainerTone } | null {
  if (c.category === 'cancelled') return null;
  if (c.delayed) return { text: `Delayed ${days(c.delayDays)}`, tone: 'red' };
  if (c.arrivalDate) return c.lateDays ? { text: `Arrived ${days(c.lateDays)} late`, tone: 'amber' } : { text: 'Arrived on time', tone: 'green' };
  const left = daysUntil(c.eta, today);
  if (left === null || left > 7) return null;
  if (left <= 0) return { text: 'Due today', tone: 'blue' };
  return { text: left === 1 ? 'Due tomorrow' : `In ${days(left)}`, tone: 'blue' };
}
