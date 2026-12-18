import { parseApiDate, type TimeFormat } from './format';

/*
 * Buyer analytics. GET /api/analytics returns the buyer's own orders, invoices, payments, credit notes and container
 * shipments; everything on the
 * Analytics screen is worked out here from those rows, for the period the buyer picks. Nothing is stored or made up.
 */

// ----- What the API returns -----

export interface AnalyticsOrderItem {
  productId: number | null;
  name: string;
  sku?: string | null;
  /** The product's subcategory, else its category; null when the product is no longer in the catalogue. */
  category: string | null;
  qty: number;
  /** qty × unit price. */
  amount: number;
}

export interface AnalyticsOrder {
  id: number;
  orderNumber: string;
  status: string;
  orderedAt: string;
  totalAmount: number;
  items: AnalyticsOrderItem[];
}

export interface AnalyticsInvoice {
  id: number;
  invoiceNumber: string;
  orderId: number | null;
  invoiceDate: string;
  dueDate: string;
  totalAmount: number;
  paidAmount: number;
  status: string;
}

export interface AnalyticsPayment {
  id: number;
  invoiceId: number | null;
  invoiceNumber: string | null;
  amount: number;
  method: string | null;
  paidAt: string;
  receiptNumber: string | null;
}

export interface AnalyticsCreditNote {
  id: number;
  number: string;
  invoiceId: number | null;
  invoiceNumber: string | null;
  issuedAt: string;
  amount: number;
  /** How much has been set off against invoices so far. */
  adjustedAmount: number;
  reason: string;
}

/** A container (sea-freight) shipment. Its invoices are those with the same orderId. */
export interface AnalyticsShipment {
  id: number;
  orderId: number;
  orderNumber: string;
  orderedAt: string;
  containerNumber: string;
  containerSize: string | null;
  vessel: string | null;
  blNumber: string | null;
  portOfLoading: string | null;
  portOfDischarge: string | null;
  /** When the vessel sailed; null while the container is still at origin. */
  shippedAt: string | null;
  eta: string | null;
  status: string | null;
}

export interface AnalyticsData {
  generatedAt?: string;
  orders: AnalyticsOrder[];
  invoices: AnalyticsInvoice[];
  payments: AnalyticsPayment[];
  creditNotes?: AnalyticsCreditNote[];
  shipments?: AnalyticsShipment[];
}

// ----- Periods -----

export type PresetKey = 'today' | 'week' | 'month' | 'lastMonth' | 'last3Months' | 'year' | 'custom';

export const PRESETS: { key: PresetKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'lastMonth', label: 'Last Month' },
  { key: 'last3Months', label: 'Last 3 Months' },
  { key: 'year', label: 'This Year' },
  { key: 'custom', label: 'Custom' }
];

/** A period from start (included) to end (not included). */
export interface PeriodRange {
  start: Date;
  end: Date;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** The same day n months away, or that month's last day when it is shorter (31 May - 3 months = 28 Feb). */
function addMonths(date: Date, months: number) {
  const first = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), lastDay));
}

/** Weeks start on Monday. */
function startOfWeek(date: Date) {
  return addDays(startOfDay(date), -((date.getDay() + 6) % 7));
}

/** The period a preset covers, in the device's time zone. */
export function presetRange(key: Exclude<PresetKey, 'custom'>, now: Date): PeriodRange {
  const today = startOfDay(now);
  switch (key) {
    case 'today':
      return { start: today, end: addDays(today, 1) };
    case 'week': {
      const start = startOfWeek(now);
      return { start, end: addDays(start, 7) };
    }
    case 'month':
      return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: new Date(now.getFullYear(), now.getMonth() + 1, 1) };
    case 'lastMonth':
      return { start: new Date(now.getFullYear(), now.getMonth() - 1, 1), end: new Date(now.getFullYear(), now.getMonth(), 1) };
    case 'last3Months':
      return { start: addMonths(today, -3), end: addDays(today, 1) };
    case 'year':
      return { start: new Date(now.getFullYear(), 0, 1), end: new Date(now.getFullYear() + 1, 0, 1) };
  }
}

/** Reads a "YYYY-MM-DD" value from a date input as that day in the device's time zone. */
export function parseDay(value: string | null | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return null;
  const date = new Date(+match[1], +match[2] - 1, +match[3]);
  return date.getMonth() === +match[2] - 1 ? date : null;
}

/** A day as "YYYY-MM-DD", for a date input. */
export function toDayValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Why a custom range cannot be used, or '' when it can. Both days are included. */
export function customRangeError(from: string, to: string) {
  const start = parseDay(from);
  const end = parseDay(to);
  if (!start || !end) return 'Choose a start and an end date';
  if (start > end) return 'The start date must be on or before the end date';
  return '';
}

/** A custom range from two "YYYY-MM-DD" days, both included; null when it is not a valid range. */
export function customRange(from: string, to: string): PeriodRange | null {
  if (customRangeError(from, to)) return null;
  return { start: parseDay(from)!, end: addDays(parseDay(to)!, 1) };
}

/** The last moment the period shows: its end, or now when the period is still going on. */
function shownEnd(range: PeriodRange, now: Date) {
  const last = new Date(range.end.getTime() - 1);
  return last > now && now >= range.start ? now : last;
}

const dayLabel = (date: Date) => `${date.getDate()} ${MONTHS[date.getMonth()]}`;
const fullDay = (date: Date) => `${dayLabel(date)} ${date.getFullYear()}`;

/** The period as text, e.g. "1 Dec – 10 Dec 2026" or "10 Dec 2026". Stops at today when the period is still going on. */
export function rangeLabel(range: PeriodRange, now: Date) {
  const first = range.start;
  const last = shownEnd(range, now);
  if (startOfDay(first).getTime() === startOfDay(last).getTime()) return fullDay(first);
  if (first.getFullYear() === last.getFullYear()) return `${dayLabel(first)} – ${fullDay(last)}`;
  return `${fullDay(first)} – ${fullDay(last)}`;
}

// ----- Buckets along a time axis -----

export type Granularity = 'hour' | 'day' | 'week' | 'month';

export interface Bucket {
  start: Date;
  end: Date;
  /** Short axis label, e.g. "10 Dec". */
  tick: string;
  /** Full label for a tooltip or table, e.g. "Week of 8 Sep 2026". */
  label: string;
}

/** How finely to split a period: by hour for one day, by day up to two months, by week up to six, else by month. */
export function granularityFor(range: PeriodRange, now: Date): Granularity {
  const days = (shownEnd(range, now).getTime() - range.start.getTime()) / 86_400_000;
  if (days < 1) return 'hour';
  if (days <= 62) return 'day';
  if (days <= 186) return 'week';
  return 'month';
}

function floorTo(date: Date, unit: Granularity) {
  if (unit === 'hour') return new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours());
  if (unit === 'day') return startOfDay(date);
  if (unit === 'week') return startOfWeek(date);
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function nextOf(date: Date, unit: Granularity) {
  if (unit === 'hour') return new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours() + 1);
  if (unit === 'day') return addDays(date, 1);
  if (unit === 'week') return addDays(date, 7);
  return new Date(date.getFullYear(), date.getMonth() + 1, 1);
}

function hourLabel(date: Date, timeFormat: TimeFormat) {
  const h = date.getHours();
  if (timeFormat === '24h') return `${String(h).padStart(2, '0')}:00`;
  return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The buckets of a period, up to the one holding now when the period is still going on. */
export function bucketsFor(range: PeriodRange, now: Date, unit: Granularity, timeFormat: TimeFormat = '12h'): Bucket[] {
  const last = shownEnd(range, now);
  const multiYear = range.start.getFullYear() !== last.getFullYear();
  const result: Bucket[] = [];
  for (let start = floorTo(range.start, unit); start <= last; start = nextOf(start, unit)) {
    const end = nextOf(start, unit);
    let tick: string;
    let label: string;
    if (unit === 'hour') {
      tick = hourLabel(start, timeFormat);
      label = `${fullDay(start)}, ${tick}`;
    } else if (unit === 'day') {
      tick = dayLabel(start);
      label = fullDay(start);
    } else if (unit === 'week') {
      tick = dayLabel(start);
      label = `Week of ${fullDay(start)}`;
    } else {
      tick = multiYear ? `${MONTHS[start.getMonth()]} ${String(start.getFullYear()).slice(2)}` : MONTHS[start.getMonth()];
      label = `${MONTHS[start.getMonth()]} ${start.getFullYear()}`;
    }
    result.push({ start, end, tick, label });
  }
  return result;
}

/** Totals per bucket: value(row) summed for the rows whose time falls in each bucket. */
function sumByBucket<T>(buckets: Bucket[], rows: T[], timeOf: (row: T) => Date | null, value: (row: T) => number) {
  const totals = buckets.map(() => 0);
  for (const row of rows) {
    const time = timeOf(row);
    if (!time) continue;
    const index = buckets.findIndex((b) => time >= b.start && time < b.end);
    if (index >= 0) totals[index] += value(row);
  }
  return totals;
}

// ----- Classifying orders and invoices -----

export type OrderGroup = 'completed' | 'processing' | 'transit' | 'pending' | 'cancelled';

export const ORDER_GROUPS: { key: OrderGroup; label: string }[] = [
  { key: 'completed', label: 'Completed' },
  { key: 'processing', label: 'Processing' },
  { key: 'transit', label: 'In transit' },
  { key: 'pending', label: 'Pending' },
  { key: 'cancelled', label: 'Cancelled' }
];

const ORDER_STATUS_GROUPS: Record<string, OrderGroup> = {
  delivered: 'completed',
  completed: 'completed',
  closed: 'completed',
  'in transit': 'transit',
  dispatched: 'transit',
  shipped: 'transit',
  'out for delivery': 'transit',
  placed: 'pending',
  pending: 'pending',
  submitted: 'pending',
  cancelled: 'cancelled',
  canceled: 'cancelled',
  rejected: 'cancelled',
  returned: 'cancelled'
};

/** The group an order status counts under. Statuses not listed (Processing, Confirmed, Packed, …) count as processing. */
export function orderGroup(status: string | null | undefined): OrderGroup {
  return ORDER_STATUS_GROUPS[String(status || '').trim().toLowerCase()] ?? 'processing';
}

export type InvoiceState = 'paid' | 'unpaid' | 'overdue';

/** The amount still to pay on an invoice. */
export function invoiceBalance(invoice: AnalyticsInvoice) {
  const balance = (invoice.totalAmount || 0) - (invoice.paidAmount || 0);
  return balance > 0.009 ? balance : 0;
}

/** When an invoice becomes overdue: after its due date (the whole day, for a due date without a time). */
function overdueFrom(invoice: AnalyticsInvoice) {
  const due = parseApiDate(invoice.dueDate);
  if (!due) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(invoice.dueDate) ? addDays(due, 1) : due;
}

/** Paid in full, overdue (past its due date with something left to pay), or unpaid. Worked out now, not read from the stored status. */
export function invoiceState(invoice: AnalyticsInvoice, now: Date): InvoiceState {
  if (invoiceBalance(invoice) === 0) return 'paid';
  const overdue = overdueFrom(invoice);
  return overdue && now >= overdue ? 'overdue' : 'unpaid';
}

export type ContainerGroup = 'origin' | 'sailing' | 'arrived' | 'delivered';

export const CONTAINER_GROUPS: { key: ContainerGroup; label: string }[] = [
  { key: 'origin', label: 'At origin' },
  { key: 'sailing', label: 'On the water' },
  { key: 'arrived', label: 'At destination port' },
  { key: 'delivered', label: 'Delivered' }
];

const CONTAINER_STATUS_GROUPS: Record<string, ContainerGroup> = {
  sailed: 'sailing',
  departed: 'sailing',
  'in transit': 'sailing',
  shipped: 'sailing',
  dispatched: 'sailing',
  'on board': 'sailing',
  arrived: 'arrived',
  'at port': 'arrived',
  discharged: 'arrived',
  'customs clearance': 'arrived',
  'out for delivery': 'arrived',
  delivered: 'delivered',
  completed: 'delivered',
  closed: 'delivered'
};

/** Where a container is. Statuses not listed (Booked, Stuffed, Loaded, …) count as still at origin. */
export function containerGroup(status: string | null | undefined): ContainerGroup {
  return CONTAINER_STATUS_GROUPS[String(status || '').trim().toLowerCase()] ?? 'origin';
}

export type AgeingKey = 'notDue' | 'd30' | 'd60' | 'd90' | 'over90';

const AGEING: { key: AgeingKey; label: string; upTo: number }[] = [
  { key: 'notDue', label: 'Not yet due', upTo: 0 },
  { key: 'd30', label: '1–30 days overdue', upTo: 30 },
  { key: 'd60', label: '31–60 days overdue', upTo: 60 },
  { key: 'd90', label: '61–90 days overdue', upTo: 90 },
  { key: 'over90', label: 'Over 90 days overdue', upTo: Infinity }
];

/** Whole days an invoice is past its due date (1 on the first overdue day), or 0 when it is not overdue. */
export function daysOverdue(invoice: AnalyticsInvoice, now: Date) {
  const from = overdueFrom(invoice);
  if (!from || now < from) return 0;
  return Math.floor((now.getTime() - from.getTime()) / 86_400_000) + 1;
}

// ----- The summary the screen shows -----

export interface SeriesPoint {
  tick: string;
  label: string;
  value: number;
}

export interface MonthValue {
  label: string;
  value: number;
}

export interface ProductRow {
  key: string;
  name: string;
  category: string | null;
  qty: number;
  amount: number;
  orders: number;
}

export interface CategoryRow {
  name: string;
  orders: number;
  qty: number;
  amount: number;
}

export interface PaymentRow {
  id: number;
  invoiceId: number | null;
  invoiceNumber: string | null;
  receiptNumber: string | null;
  method: string | null;
  amount: number;
  paidAt: string;
}

export interface ActivityRow {
  key: string;
  kind: 'issued' | 'payment' | 'overdue';
  at: Date;
  invoiceId: number | null;
  invoiceNumber: string;
  amount: number;
  /** e.g. "UPI" for a payment, or the due date for an issued invoice. */
  detail: string;
}

export interface OutstandingRow {
  invoiceId: number;
  invoiceNumber: string;
  dueDate: string;
  balance: number;
  /** 0 when not yet due. */
  daysOverdue: number;
}

export interface CreditNoteRow extends AnalyticsCreditNote {
  available: number;
}

export interface ContainerRow extends AnalyticsShipment {
  group: ContainerGroup;
  groupLabel: string;
  /** The invoices billing this shipment's order: their value, what is paid and what is still due. */
  invoiceCount: number;
  firstInvoiceId: number | null;
  invoiced: number;
  paid: number;
  due: number;
  overdue: number;
}

export interface AnalyticsSummary {
  granularity: Granularity;
  /** Anything happened in the period: an order, an invoice or a payment. */
  hasActivity: boolean;
  overview: {
    /** Value of the period's orders, cancelled ones left out. */
    purchaseValue: number;
    orderCount: number;
    completedCount: number;
    invoiceCount: number;
    paidInvoiceCount: number;
    /** Still to pay on the period's invoices that are not yet due. */
    pendingAmount: number;
    pendingCount: number;
    /** Payments received in the period. */
    paidAmount: number;
    paymentCount: number;
    /** Still to pay on the period's invoices, overdue or not. */
    outstandingAmount: number;
    overdueAmount: number;
  };
  purchase: {
    trend: SeriesPoint[];
    monthly: SeriesPoint[];
    /** Orders counted in the purchase value (not cancelled). */
    orderCount: number;
    averageOrderValue: number;
    highestMonth: MonthValue | null;
    /** The period's last month against the month before it, over all the buyer's orders. */
    comparison: { current: MonthValue; previous: MonthValue; currentIsPartial: boolean; change: number | null };
  };
  orders: { total: number; groups: { key: OrderGroup; label: string; count: number }[] };
  payments: {
    received: number;
    pending: number;
    overdue: number;
    /** The value of the period's invoices: paid, not yet due, and overdue. */
    split: { key: InvoiceState; label: string; value: number }[];
    monthly: SeriesPoint[];
    /** Newest first. */
    history: PaymentRow[];
  };
  invoices: { total: number; paid: number; unpaid: number; overdue: number; activity: ActivityRow[] };
  products: { rows: ProductRow[]; categories: CategoryRow[] };
  /** As of now, over all the buyer's invoices (not only the period's). */
  outstanding: {
    total: number;
    overdue: number;
    notDue: number;
    invoiceCount: number;
    overdueCount: number;
    ageing: { key: AgeingKey; label: string; amount: number; count: number }[];
    /** Most days overdue first, then the largest balance. */
    rows: OutstandingRow[];
    /** Credit notes not yet set off, over all the buyer's credit notes. */
    creditAvailable: number;
  };
  /** Credit notes issued in the period, newest first. */
  creditNotes: { count: number; total: number; adjusted: number; available: number; rows: CreditNoteRow[] };
  /** Container shipments that sailed (or, still at origin, were ordered) in the period, newest first. */
  containers: { total: number; groups: { key: ContainerGroup; label: string; count: number }[]; rows: ContainerRow[] };
}

const RECENT_ACTIVITY = 6;

export function computeAnalytics(
  data: AnalyticsData,
  range: PeriodRange,
  now: Date,
  timeFormat: TimeFormat = '12h'
): AnalyticsSummary {
  const inRange = (time: Date | null): time is Date => !!time && time >= range.start && time < range.end;
  const ordersAll = data.orders || [];
  const invoicesAll = data.invoices || [];
  const paymentsAll = data.payments || [];
  const creditNotesAll = data.creditNotes || [];
  const shipmentsAll = data.shipments || [];

  const orders = ordersAll.filter((o) => inRange(parseApiDate(o.orderedAt)));
  const purchases = orders.filter((o) => orderGroup(o.status) !== 'cancelled');
  const invoices = invoicesAll.filter((i) => inRange(parseApiDate(i.invoiceDate)));
  const payments = paymentsAll.filter((p) => inRange(parseApiDate(p.paidAt)));

  const sum = <T>(rows: T[], value: (row: T) => number) => rows.reduce((total, row) => total + (value(row) || 0), 0);
  const purchaseValue = sum(purchases, (o) => o.totalAmount);
  const paidAmount = sum(payments, (p) => p.amount);

  // Orders by group, in the fixed group order.
  const groupCounts = new Map<OrderGroup, number>(ORDER_GROUPS.map((g) => [g.key, 0]));
  for (const order of orders) groupCounts.set(orderGroup(order.status), (groupCounts.get(orderGroup(order.status)) || 0) + 1);

  // Invoices by state.
  const states = invoices.map((invoice) => ({ invoice, state: invoiceState(invoice, now), balance: invoiceBalance(invoice) }));
  const byState = (state: InvoiceState) => states.filter((s) => s.state === state);
  const pendingAmount = sum(byState('unpaid'), (s) => s.balance);
  const overdueAmount = sum(byState('overdue'), (s) => s.balance);
  const invoicePaid = sum(states, (s) => Math.min(s.invoice.paidAmount || 0, s.invoice.totalAmount || 0));

  // Time series.
  const granularity = granularityFor(range, now);
  const axis = bucketsFor(range, now, granularity, timeFormat);
  const months = bucketsFor(range, now, 'month', timeFormat);
  const orderTime = (o: AnalyticsOrder) => parseApiDate(o.orderedAt);
  const paymentTime = (p: AnalyticsPayment) => parseApiDate(p.paidAt);
  const toSeries = (buckets: Bucket[], totals: number[]): SeriesPoint[] =>
    buckets.map((b, i) => ({ tick: b.tick, label: b.label, value: totals[i] }));
  const trend = toSeries(axis, sumByBucket(axis, purchases, orderTime, (o) => o.totalAmount));
  const monthly = toSeries(months, sumByBucket(months, purchases, orderTime, (o) => o.totalAmount));
  const monthlyPayments = toSeries(months, sumByBucket(months, payments, paymentTime, (p) => p.amount));

  const highest = monthly.reduce<SeriesPoint | null>((best, point) => (point.value > (best?.value ?? 0) ? point : best), null);

  // The period's last month against the month before, over all orders (not only those in the period).
  const anchor = shownEnd(range, now);
  const currentMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const previousMonth = new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1);
  const nextMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1);
  const allPurchases = ordersAll.filter((o) => orderGroup(o.status) !== 'cancelled');
  const monthTotal = (from: Date, to: Date) =>
    sum(
      allPurchases.filter((o) => {
        const time = orderTime(o);
        return !!time && time >= from && time < to;
      }),
      (o) => o.totalAmount
    );
  const current = monthTotal(currentMonth, nextMonth);
  const previous = monthTotal(previousMonth, currentMonth);
  const monthName = (date: Date) => `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;

  // Products and categories in the period's orders (cancelled ones left out).
  const products = new Map<string, ProductRow>();
  const categories = new Map<string, CategoryRow & { orderIds: Set<number> }>();
  for (const order of purchases) {
    for (const item of order.items || []) {
      const key = item.productId != null ? `p${item.productId}` : `n${item.name}`;
      const product = products.get(key) || { key, name: item.name, category: item.category, qty: 0, amount: 0, orders: 0 };
      product.qty += item.qty || 0;
      product.amount += item.amount || 0;
      product.orders += 1;
      products.set(key, product);
      const categoryName = item.category || 'Other';
      const category = categories.get(categoryName) || { name: categoryName, orders: 0, qty: 0, amount: 0, orderIds: new Set<number>() };
      category.orderIds.add(order.id);
      category.orders = category.orderIds.size;
      category.qty += item.qty || 0;
      category.amount += item.amount || 0;
      categories.set(categoryName, category);
    }
  }
  const productRows = [...products.values()].sort((a, b) => b.qty - a.qty || b.amount - a.amount || a.name.localeCompare(b.name));
  const categoryRows = [...categories.values()]
    .map(({ orderIds: _ids, ...row }) => row)
    .sort((a, b) => b.orders - a.orders || b.qty - a.qty || a.name.localeCompare(b.name));

  // Recent invoice activity: invoices issued, payments received and invoices that fell overdue in the period.
  const activity: ActivityRow[] = [];
  for (const { invoice, state } of states) {
    activity.push({
      key: `issued-${invoice.id}`,
      kind: 'issued',
      at: parseApiDate(invoice.invoiceDate)!,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      amount: invoice.totalAmount,
      detail: invoice.dueDate
    });
    const overdueAt = overdueFrom(invoice);
    if (state === 'overdue' && overdueAt && inRange(overdueAt)) {
      activity.push({
        key: `overdue-${invoice.id}`,
        kind: 'overdue',
        at: overdueAt,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        amount: invoiceBalance(invoice),
        detail: invoice.dueDate
      });
    }
  }
  for (const payment of payments) {
    activity.push({
      key: `payment-${payment.id}`,
      kind: 'payment',
      at: paymentTime(payment)!,
      invoiceId: payment.invoiceId,
      invoiceNumber: payment.invoiceNumber || '',
      amount: payment.amount,
      detail: payment.method || ''
    });
  }
  // Newest first; at the same moment, an invoice falling overdue comes after (above) its issue.
  const order = { overdue: 0, payment: 1, issued: 2 };
  activity.sort((a, b) => b.at.getTime() - a.at.getTime() || order[a.kind] - order[b.kind]);

  // Outstanding now, over every invoice, by how long past the due date.
  const outstandingRows: OutstandingRow[] = invoicesAll
    .filter((invoice) => invoiceBalance(invoice) > 0)
    .map((invoice) => ({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      dueDate: invoice.dueDate,
      balance: invoiceBalance(invoice),
      daysOverdue: daysOverdue(invoice, now)
    }))
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.balance - a.balance);
  const ageing = AGEING.map((band, index) => {
    const from = index === 0 ? 0 : AGEING[index - 1].upTo + 1;
    const rows = outstandingRows.filter((row) => (index === 0 ? row.daysOverdue === 0 : row.daysOverdue >= from && row.daysOverdue <= band.upTo));
    return { key: band.key, label: band.label, amount: sum(rows, (r) => r.balance), count: rows.length };
  });
  const noteAvailable = (note: AnalyticsCreditNote) => Math.max(0, (note.amount || 0) - (note.adjustedAmount || 0));

  // Credit notes issued in the period.
  const creditNotes: CreditNoteRow[] = creditNotesAll
    .filter((note) => inRange(parseApiDate(note.issuedAt)))
    .map((note) => ({ ...note, available: noteAvailable(note) }))
    .sort((a, b) => (parseApiDate(b.issuedAt)?.getTime() || 0) - (parseApiDate(a.issuedAt)?.getTime() || 0));

  // Container shipments in the period, each with the payment state of the invoices for its order.
  const shipmentTime = (s: AnalyticsShipment) => parseApiDate(s.shippedAt || s.orderedAt);
  // A cancelled container never shipped, so it is in none of the groups.
  const containers: ContainerRow[] = shipmentsAll
    .filter((s) => inRange(shipmentTime(s)) && !/cancel/i.test(s.status || ''))
    .map((s) => {
      const billed = invoicesAll.filter((invoice) => invoice.orderId === s.orderId);
      const group = containerGroup(s.status);
      return {
        ...s,
        group,
        groupLabel: CONTAINER_GROUPS.find((g) => g.key === group)!.label,
        invoiceCount: billed.length,
        firstInvoiceId: billed[0]?.id ?? null,
        invoiced: sum(billed, (i) => i.totalAmount),
        paid: sum(billed, (i) => Math.min(i.paidAmount || 0, i.totalAmount || 0)),
        due: sum(billed, invoiceBalance),
        overdue: sum(
          billed.filter((i) => invoiceState(i, now) === 'overdue'),
          invoiceBalance
        )
      };
    })
    .sort((a, b) => (shipmentTime(b)?.getTime() || 0) - (shipmentTime(a)?.getTime() || 0));
  const containerCounts = new Map<ContainerGroup, number>(CONTAINER_GROUPS.map((g) => [g.key, 0]));
  for (const row of containers) containerCounts.set(row.group, (containerCounts.get(row.group) || 0) + 1);

  return {
    granularity,
    hasActivity: orders.length > 0 || invoices.length > 0 || payments.length > 0 || creditNotes.length > 0 || containers.length > 0,
    overview: {
      purchaseValue,
      orderCount: orders.length,
      completedCount: groupCounts.get('completed') || 0,
      invoiceCount: invoices.length,
      paidInvoiceCount: byState('paid').length,
      pendingAmount,
      pendingCount: byState('unpaid').length,
      paidAmount,
      paymentCount: payments.length,
      outstandingAmount: pendingAmount + overdueAmount,
      overdueAmount
    },
    purchase: {
      trend,
      monthly,
      orderCount: purchases.length,
      averageOrderValue: purchases.length ? purchaseValue / purchases.length : 0,
      highestMonth: highest ? { label: highest.label, value: highest.value } : null,
      comparison: {
        current: { label: monthName(currentMonth), value: current },
        previous: { label: monthName(previousMonth), value: previous },
        currentIsPartial: now < nextMonth && now >= currentMonth,
        change: previous > 0 ? ((current - previous) / previous) * 100 : null
      }
    },
    orders: {
      total: orders.length,
      groups: ORDER_GROUPS.map((g) => ({ ...g, count: groupCounts.get(g.key) || 0 }))
    },
    payments: {
      received: paidAmount,
      pending: pendingAmount,
      overdue: overdueAmount,
      split: [
        { key: 'paid', label: 'Paid', value: invoicePaid },
        { key: 'unpaid', label: 'Pending', value: pendingAmount },
        { key: 'overdue', label: 'Overdue', value: overdueAmount }
      ],
      monthly: monthlyPayments,
      history: payments
        .map((p) => ({ ...p }))
        .sort((a, b) => (paymentTime(b)?.getTime() || 0) - (paymentTime(a)?.getTime() || 0))
    },
    invoices: {
      total: invoices.length,
      paid: byState('paid').length,
      unpaid: byState('unpaid').length,
      overdue: byState('overdue').length,
      activity: activity.slice(0, RECENT_ACTIVITY)
    },
    products: { rows: productRows, categories: categoryRows },
    outstanding: {
      total: sum(outstandingRows, (r) => r.balance),
      overdue: sum(outstandingRows.filter((r) => r.daysOverdue > 0), (r) => r.balance),
      notDue: sum(outstandingRows.filter((r) => r.daysOverdue === 0), (r) => r.balance),
      invoiceCount: outstandingRows.length,
      overdueCount: outstandingRows.filter((r) => r.daysOverdue > 0).length,
      ageing,
      rows: outstandingRows,
      creditAvailable: sum(creditNotesAll, noteAvailable)
    },
    creditNotes: {
      count: creditNotes.length,
      total: sum(creditNotes, (n) => n.amount),
      adjusted: sum(creditNotes, (n) => Math.min(n.adjustedAmount || 0, n.amount || 0)),
      available: sum(creditNotes, (n) => n.available),
      rows: creditNotes
    },
    containers: {
      total: containers.length,
      groups: CONTAINER_GROUPS.map((g) => ({ ...g, count: containerCounts.get(g.key) || 0 })),
      rows: containers
    }
  };
}

// ----- Axis helpers for the charts -----

/** Evenly spaced round tick values from 0 to at least max, e.g. 0, 2,000, 4,000, 6,000. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) || 10) * power;
  const ticks: number[] = [];
  for (let value = 0; value < max + step * 0.5 && ticks.length <= count + 1; value += step) ticks.push(value);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

/** A short rupee amount for an axis, e.g. 950 -> "₹950", 12,500 -> "₹12.5k", 1,20,000 -> "₹1.2L", 3,00,00,000 -> "₹3Cr". */
export function compactMoney(value: number) {
  const abs = Math.abs(value);
  const trim = (n: number) => String(Number(n.toFixed(1)));
  if (abs >= 1e7) return `₹${trim(value / 1e7)}Cr`;
  if (abs >= 1e5) return `₹${trim(value / 1e5)}L`;
  if (abs >= 1e3) return `₹${trim(value / 1e3)}k`;
  return `₹${Math.round(value)}`;
}
