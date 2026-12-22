import { signal } from '@angular/core';

export type DateFormat = 'd MMM yyyy' | 'dd/MM/yyyy' | 'MM/dd/yyyy' | 'yyyy-MM-dd';
export type TimeFormat = '12h' | '24h';

export interface DisplayPrefs {
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
}

export const DEFAULT_DISPLAY_PREFS: DisplayPrefs = { dateFormat: 'd MMM yyyy', timeFormat: '12h' };

/**
 * The signed-in user's date and time format (set in Preferences). formatDate and friends read it,
 * so a template that calls them shows the new format as soon as it changes.
 */
export const displayPrefs = signal<DisplayPrefs>(DEFAULT_DISPLAY_PREFS);

/** Formats a rupee amount for display, e.g. 6197 -> "6,197". */
export function formatMoney(value?: number | null) {
  return Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Reads an API date. Timestamps are stored in UTC as "YYYY-MM-DD HH:mm:ss" without a zone, so they are read as UTC;
 * a plain "YYYY-MM-DD" is a calendar date and is kept as that day.
 */
export function parseApiDate(value?: string | null): Date | null {
  if (!value) return null;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = day ? new Date(+day[1], +day[2] - 1, +day[3]) : new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A date in the given format, e.g. "17 Dec 2026" or "17/12/2026". */
export function formatDateAs(date: Date, format: DateFormat) {
  const d = date.getDate();
  const m = date.getMonth() + 1;
  const y = date.getFullYear();
  if (format === 'dd/MM/yyyy') return `${pad(d)}/${pad(m)}/${y}`;
  if (format === 'MM/dd/yyyy') return `${pad(m)}/${pad(d)}/${y}`;
  if (format === 'yyyy-MM-dd') return `${y}-${pad(m)}-${pad(d)}`;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** A time of day in the given format, e.g. "3:05 PM" or "15:05". */
export function formatTimeAs(date: Date, format: TimeFormat) {
  const h = date.getHours();
  if (format === '24h') return `${pad(h)}:${pad(date.getMinutes())}`;
  return `${h % 12 || 12}:${pad(date.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Formats an API date in the user's date format, e.g. "17 Dec 2026". */
export function formatDate(value?: string | null) {
  const date = parseApiDate(value);
  if (!date) return value || '—';
  return formatDateAs(date, displayPrefs().dateFormat);
}

/** Formats an API timestamp as date and time in the user's formats, e.g. "17 Dec 2026, 3:05 PM". */
export function formatDateTime(value?: string | null) {
  const date = parseApiDate(value);
  if (!date) return value || '—';
  const prefs = displayPrefs();
  return `${formatDateAs(date, prefs.dateFormat)}, ${formatTimeAs(date, prefs.timeFormat)}`;
}

/** How long ago an API timestamp was, e.g. "just now", "12 min ago", "3 h ago"; older ones as a date. */
export function timeAgo(value?: string | null) {
  const date = parseApiDate(value);
  if (!date) return value || '—';
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return formatDate(value);
}

/** Classes for the global .status-pill colours, e.g. "Partially Paid" -> "status-Partially status-Paid". */
export function statusClasses(status?: string | null) {
  return (status || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `status-${word}`)
    .join(' ');
}
