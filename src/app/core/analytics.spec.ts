import { describe, expect, it } from 'vitest';
import {
  type AnalyticsData,
  bucketsFor,
  compactMoney,
  computeAnalytics,
  containerGroup,
  customRange,
  customRangeError,
  daysOverdue,
  granularityFor,
  invoiceState,
  niceTicks,
  orderGroup,
  presetRange,
  rangeLabel
} from './analytics';

/** A local time as the API stores it: UTC "YYYY-MM-DD HH:mm:ss". */
const api = (date: Date) => date.toISOString().slice(0, 19).replace('T', ' ');
const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

// Thursday 10 Dec 2026, 3 PM.
const NOW = local(2026, 12, 10, 15);

const item = (productId: number, name: string, category: string | null, qty: number, price: number) => ({
  productId,
  name,
  category,
  qty,
  amount: qty * price
});

const DATA: AnalyticsData = {
  orders: [
    { id: 1, orderNumber: 'O-1', status: 'Delivered', orderedAt: api(local(2026, 11, 9)), totalAmount: 1899, items: [item(1, 'Rice', 'Rice', 1, 1899)] },
    {
      id: 2,
      orderNumber: 'O-2',
      status: 'In Transit',
      orderedAt: api(local(2026, 12, 1)),
      totalAmount: 5697,
      items: [item(1, 'Rice', 'Rice', 2, 1899), item(4, 'Makhana', 'Makhanas', 1, 1899)]
    },
    { id: 3, orderNumber: 'O-3', status: 'Processing', orderedAt: api(local(2026, 12, 6)), totalAmount: 2199, items: [item(5, 'Jumbo', 'Makhanas', 1, 2199)] },
    { id: 4, orderNumber: 'O-4', status: 'Cancelled', orderedAt: api(local(2026, 12, 7)), totalAmount: 9999, items: [item(9, 'Oil', 'Oils', 5, 1999.8)] },
    { id: 5, orderNumber: 'O-5', status: 'Placed', orderedAt: api(local(2026, 12, 10, 9)), totalAmount: 500, items: [item(4, 'Makhana', 'Makhanas', 3, 166.67)] }
  ],
  invoices: [
    // Paid in full.
    { id: 11, invoiceNumber: 'INV-1', orderId: 1, invoiceDate: api(local(2026, 11, 10)), dueDate: api(local(2026, 11, 25)), totalAmount: 1899, paidAmount: 1899, status: 'Paid' },
    // Part paid, due later.
    { id: 12, invoiceNumber: 'INV-2', orderId: 2, invoiceDate: api(local(2026, 12, 2)), dueDate: api(local(2026, 12, 17)), totalAmount: 5697, paidAmount: 2000, status: 'Partially Paid' },
    // Unpaid and past its due date, though stored as Pending.
    { id: 13, invoiceNumber: 'INV-3', orderId: 3, invoiceDate: api(local(2026, 12, 6)), dueDate: api(local(2026, 12, 8)), totalAmount: 2199, paidAmount: 0, status: 'Pending' }
  ],
  payments: [
    { id: 21, invoiceId: 11, invoiceNumber: 'INV-1', amount: 1899, method: 'UPI', paidAt: api(local(2026, 11, 11)), receiptNumber: 'R-1' },
    { id: 22, invoiceId: 12, invoiceNumber: 'INV-2', amount: 2000, method: 'NEFT', paidAt: api(local(2026, 12, 4)), receiptNumber: 'R-2' }
  ]
};

describe('presetRange', () => {
  const days = (r: { start: Date; end: Date }) => [r.start.toDateString(), r.end.toDateString()];

  it('covers each preset period', () => {
    expect(days(presetRange('today', NOW))).toEqual([local(2026, 12, 10).toDateString(), local(2026, 12, 11).toDateString()]);
    // Weeks start on Monday: 7 Dec 2026.
    expect(days(presetRange('week', NOW))).toEqual([local(2026, 12, 7).toDateString(), local(2026, 12, 14).toDateString()]);
    expect(days(presetRange('month', NOW))).toEqual([local(2026, 12, 1).toDateString(), local(2027, 1, 1).toDateString()]);
    expect(days(presetRange('lastMonth', NOW))).toEqual([local(2026, 11, 1).toDateString(), local(2026, 12, 1).toDateString()]);
    expect(days(presetRange('last3Months', NOW))).toEqual([local(2026, 9, 10).toDateString(), local(2026, 12, 11).toDateString()]);
    expect(days(presetRange('year', NOW))).toEqual([local(2026, 1, 1).toDateString(), local(2027, 1, 1).toDateString()]);
  });

  it('starts periods at midnight', () => {
    expect(presetRange('last3Months', NOW).start.getHours()).toBe(0);
  });

  it('keeps last 3 months inside a short month', () => {
    expect(presetRange('last3Months', local(2026, 5, 31)).start.toDateString()).toBe(local(2026, 2, 28).toDateString());
  });
});

describe('custom ranges', () => {
  it('includes both days', () => {
    const range = customRange('2026-12-01', '2026-12-03')!;
    expect(range.start.toDateString()).toBe(local(2026, 12, 1).toDateString());
    expect(range.end.toDateString()).toBe(local(2026, 12, 4).toDateString());
  });

  it('rejects missing, impossible and reversed dates', () => {
    expect(customRangeError('', '2026-12-03')).toBe('Choose a start and an end date');
    expect(customRangeError('2026-02-30', '2026-03-03')).toBe('Choose a start and an end date');
    expect(customRangeError('2026-12-05', '2026-12-03')).toBe('The start date must be on or before the end date');
    expect(customRange('2026-12-05', '2026-12-03')).toBeNull();
    expect(customRangeError('2026-12-03', '2026-12-03')).toBe('');
  });
});

describe('labels and buckets', () => {
  it('describes the period up to today', () => {
    expect(rangeLabel(presetRange('month', NOW), NOW)).toBe('1 Dec – 10 Dec 2026');
    expect(rangeLabel(presetRange('today', NOW), NOW)).toBe('10 Dec 2026');
    expect(rangeLabel(customRange('2025-12-28', '2026-01-03')!, NOW)).toBe('28 Dec 2025 – 3 Jan 2026');
  });

  it('picks a granularity by length', () => {
    expect(granularityFor(presetRange('today', NOW), NOW)).toBe('hour');
    expect(granularityFor(presetRange('month', NOW), NOW)).toBe('day');
    expect(granularityFor(presetRange('last3Months', NOW), NOW)).toBe('week');
    expect(granularityFor(presetRange('year', NOW), NOW)).toBe('month');
  });

  it('stops buckets at now', () => {
    const days = bucketsFor(presetRange('month', NOW), NOW, 'day');
    expect(days).toHaveLength(10);
    expect(days[9].label).toBe('10 Dec 2026');
    const hours = bucketsFor(presetRange('today', NOW), NOW, 'hour');
    expect(hours).toHaveLength(16);
    expect(hours[15].tick).toBe('3 PM');
    expect(bucketsFor(presetRange('today', NOW), NOW, 'hour', '24h')[15].tick).toBe('15:00');
    expect(bucketsFor(presetRange('year', NOW), NOW, 'month')).toHaveLength(12);
  });

  it('shows a whole past period', () => {
    expect(bucketsFor(presetRange('lastMonth', NOW), NOW, 'day')).toHaveLength(30);
  });
});

describe('classification', () => {
  it('groups order statuses', () => {
    expect(orderGroup('Delivered')).toBe('completed');
    expect(orderGroup('In Transit')).toBe('transit');
    expect(orderGroup('Dispatched')).toBe('transit');
    expect(orderGroup('Placed')).toBe('pending');
    expect(orderGroup('Cancelled')).toBe('cancelled');
    expect(orderGroup('Confirmed')).toBe('processing');
    expect(orderGroup('Something new')).toBe('processing');
  });

  it('works out invoice states from amounts and due dates', () => {
    expect(invoiceState(DATA.invoices[0], NOW)).toBe('paid');
    expect(invoiceState(DATA.invoices[1], NOW)).toBe('unpaid');
    expect(invoiceState(DATA.invoices[2], NOW)).toBe('overdue');
    // A due date without a time is due all that day.
    const dueToday = { ...DATA.invoices[2], dueDate: '2026-12-10' };
    expect(invoiceState(dueToday, NOW)).toBe('unpaid');
    expect(invoiceState(dueToday, local(2026, 12, 11, 0))).toBe('overdue');
  });
});

describe('computeAnalytics', () => {
  const year = computeAnalytics(DATA, presetRange('year', NOW), NOW);

  it('totals the overview, leaving cancelled orders out of the purchase value', () => {
    expect(year.hasActivity).toBe(true);
    expect(year.overview.purchaseValue).toBe(1899 + 5697 + 2199 + 500);
    expect(year.overview.orderCount).toBe(5);
    expect(year.overview.completedCount).toBe(1);
    expect(year.overview.invoiceCount).toBe(3);
    expect(year.overview.paidInvoiceCount).toBe(1);
    expect(year.overview.paidAmount).toBe(3899);
    expect(year.overview.paymentCount).toBe(2);
    expect(year.overview.pendingAmount).toBe(3697);
    expect(year.overview.pendingCount).toBe(1);
    expect(year.overview.overdueAmount).toBe(2199);
    expect(year.overview.outstandingAmount).toBe(3697 + 2199);
  });

  it('counts orders by group', () => {
    expect(Object.fromEntries(year.orders.groups.map((g) => [g.key, g.count]))).toEqual({
      completed: 1,
      processing: 1,
      transit: 1,
      pending: 1,
      cancelled: 1
    });
  });

  it('splits invoice value into paid, pending and overdue', () => {
    expect(year.payments.split.map((s) => s.value)).toEqual([1899 + 2000, 3697, 2199]);
    const total = year.payments.split.reduce((t, s) => t + s.value, 0);
    expect(total).toBe(1899 + 5697 + 2199);
  });

  it('builds purchase series, the highest month and the average', () => {
    expect(year.purchase.monthly.map((p) => p.value).slice(10)).toEqual([1899, 5697 + 2199 + 500]);
    expect(year.purchase.highestMonth).toEqual({ label: 'Dec 2026', value: 8396 });
    expect(year.purchase.orderCount).toBe(4);
    expect(year.purchase.averageOrderValue).toBeCloseTo(10295 / 4);
    expect(year.payments.monthly.map((p) => p.value).slice(10)).toEqual([1899, 2000]);
  });

  it('compares the last month with the one before, from all orders', () => {
    const month = computeAnalytics(DATA, presetRange('month', NOW), NOW);
    expect(month.purchase.comparison.current).toEqual({ label: 'Dec 2026', value: 8396 });
    expect(month.purchase.comparison.previous).toEqual({ label: 'Nov 2026', value: 1899 });
    expect(month.purchase.comparison.currentIsPartial).toBe(true);
    expect(month.purchase.comparison.change).toBeCloseTo(((8396 - 1899) / 1899) * 100);
    const last = computeAnalytics(DATA, presetRange('lastMonth', NOW), NOW);
    expect(last.purchase.comparison.current.label).toBe('Nov 2026');
    expect(last.purchase.comparison.change).toBeNull();
  });

  it('ranks products by quantity and categories by orders', () => {
    expect(year.products.rows.map((p) => [p.name, p.qty])).toEqual([
      ['Makhana', 4],
      ['Rice', 3],
      ['Jumbo', 1]
    ]);
    expect(year.products.categories.map((c) => [c.name, c.orders])).toEqual([
      ['Makhanas', 3],
      ['Rice', 2]
    ]);
  });

  it('lists recent invoice activity newest first', () => {
    expect(year.invoices.activity.map((a) => a.key)).toEqual([
      'overdue-13',
      'issued-13',
      'payment-22',
      'issued-12',
      'payment-21',
      'issued-11'
    ]);
    expect(year.payments.history.map((p) => p.id)).toEqual([22, 21]);
  });

  it('puts an invoice that falls overdue as it is issued above its issue', () => {
    const issued = api(local(2026, 12, 6));
    const data = { ...DATA, invoices: [{ ...DATA.invoices[2], invoiceDate: issued, dueDate: issued }], payments: [] };
    const result = computeAnalytics(data, presetRange('year', NOW), NOW);
    expect(result.invoices.activity.map((a) => a.kind)).toEqual(['overdue', 'issued']);
  });

  it('applies the period to every figure', () => {
    const month = computeAnalytics(DATA, presetRange('month', NOW), NOW);
    expect(month.overview.orderCount).toBe(4);
    expect(month.overview.purchaseValue).toBe(5697 + 2199 + 500);
    expect(month.overview.invoiceCount).toBe(2);
    expect(month.overview.paidAmount).toBe(2000);
    expect(month.products.rows.find((p) => p.name === 'Rice')?.qty).toBe(2);
    const today = computeAnalytics(DATA, presetRange('today', NOW), NOW);
    expect(today.overview.orderCount).toBe(1);
    expect(today.overview.invoiceCount).toBe(0);
  });

  it('reports an empty period', () => {
    const empty = computeAnalytics(DATA, customRange('2025-01-01', '2025-01-31')!, NOW);
    expect(empty.hasActivity).toBe(false);
    expect(empty.overview.purchaseValue).toBe(0);
    expect(empty.purchase.highestMonth).toBeNull();
    expect(empty.purchase.averageOrderValue).toBe(0);
  });
});

describe('axis helpers', () => {
  it('makes round ticks that reach the maximum', () => {
    expect(niceTicks(5697)).toEqual([0, 2000, 4000, 6000]);
    expect(niceTicks(6100)).toEqual([0, 2000, 4000, 6000, 8000]);
    expect(niceTicks(0)).toEqual([0, 1]);
  });

  it('shortens amounts the Indian way', () => {
    expect(compactMoney(950)).toBe('₹950');
    expect(compactMoney(12500)).toBe('₹12.5k');
    expect(compactMoney(120000)).toBe('₹1.2L');
    expect(compactMoney(30000000)).toBe('₹3Cr');
  });
});

describe('outstanding, credit notes and containers', () => {
  const TRADE: AnalyticsData = {
    ...DATA,
    invoices: [
      ...DATA.invoices,
      // Older invoices, outside "this month": 132 and 52 days overdue.
      { id: 14, invoiceNumber: 'INV-4', orderId: null, invoiceDate: api(local(2026, 7, 1)), dueDate: api(local(2026, 8, 1)), totalAmount: 1000, paidAmount: 400, status: 'Overdue' },
      { id: 15, invoiceNumber: 'INV-5', orderId: null, invoiceDate: api(local(2026, 10, 1)), dueDate: api(local(2026, 10, 20)), totalAmount: 800, paidAmount: 0, status: 'Overdue' }
    ],
    creditNotes: [
      { id: 31, number: 'CN-1', invoiceId: 11, invoiceNumber: 'INV-1', issuedAt: api(local(2026, 12, 3)), amount: 300, adjustedAmount: 300, reason: 'Rate difference' },
      { id: 32, number: 'CN-2', invoiceId: 12, invoiceNumber: 'INV-2', issuedAt: api(local(2026, 12, 9)), amount: 200, adjustedAmount: 50, reason: 'Short delivery' },
      { id: 33, number: 'CN-3', invoiceId: null, invoiceNumber: null, issuedAt: api(local(2026, 10, 1)), amount: 100, adjustedAmount: 0, reason: 'Damage' }
    ],
    shipments: [
      { id: 41, orderId: 2, orderNumber: 'O-2', orderedAt: api(local(2026, 12, 1)), containerNumber: 'MSKU1', containerSize: '20 ft', vessel: 'MV A', blNumber: 'BL-1', portOfLoading: 'Nhava Sheva', portOfDischarge: 'Jebel Ali', shippedAt: api(local(2026, 12, 3)), eta: api(local(2026, 12, 20)), status: 'Sailed' },
      { id: 42, orderId: 3, orderNumber: 'O-3', orderedAt: api(local(2026, 12, 6)), containerNumber: 'MSKU2', containerSize: null, vessel: null, blNumber: null, portOfLoading: null, portOfDischarge: null, shippedAt: null, eta: null, status: 'Booked' },
      { id: 43, orderId: 1, orderNumber: 'O-1', orderedAt: api(local(2026, 11, 9)), containerNumber: 'MSKU3', containerSize: '40 ft', vessel: 'MV B', blNumber: null, portOfLoading: 'Mundra', portOfDischarge: 'Jebel Ali', shippedAt: api(local(2026, 11, 12)), eta: api(local(2026, 11, 28)), status: 'Delivered' }
    ]
  };
  const year = computeAnalytics(TRADE, presetRange('year', NOW), NOW);
  const month = computeAnalytics(TRADE, presetRange('month', NOW), NOW);

  it('counts days overdue from the day after the due date', () => {
    expect(daysOverdue(TRADE.invoices[2], NOW)).toBe(3);
    expect(daysOverdue(TRADE.invoices[1], NOW)).toBe(0);
    expect(daysOverdue({ ...TRADE.invoices[2], dueDate: '2026-12-09' }, NOW)).toBe(1);
    expect(daysOverdue({ ...TRADE.invoices[2], dueDate: '2026-12-10' }, NOW)).toBe(0);
  });

  it('ages everything outstanding today, whatever the period', () => {
    for (const result of [year, month]) {
      expect(result.outstanding.total).toBe(3697 + 2199 + 600 + 800);
      expect(result.outstanding.overdue).toBe(2199 + 600 + 800);
      expect(result.outstanding.notDue).toBe(3697);
      expect(result.outstanding.invoiceCount).toBe(4);
      expect(result.outstanding.overdueCount).toBe(3);
      expect(result.outstanding.ageing.map((a) => [a.key, a.amount, a.count])).toEqual([
        ['notDue', 3697, 1],
        ['d30', 2199, 1],
        ['d60', 800, 1],
        ['d90', 0, 0],
        ['over90', 600, 1]
      ]);
      expect(result.outstanding.rows.map((r) => [r.invoiceNumber, r.daysOverdue])).toEqual([
        ['INV-4', 132],
        ['INV-5', 52],
        ['INV-3', 3],
        ['INV-2', 0]
      ]);
      expect(result.outstanding.creditAvailable).toBe(150 + 100);
    }
  });

  it('totals the credit notes issued in the period', () => {
    expect([year.creditNotes.count, year.creditNotes.total, year.creditNotes.adjusted, year.creditNotes.available]).toEqual([3, 600, 350, 250]);
    expect(year.creditNotes.rows.map((n) => n.number)).toEqual(['CN-2', 'CN-1', 'CN-3']);
    expect([month.creditNotes.count, month.creditNotes.total, month.creditNotes.available]).toEqual([2, 500, 150]);
  });

  it('groups containers and works out what is paid on each', () => {
    expect(containerGroup('Sailed')).toBe('sailing');
    expect(containerGroup('Customs Clearance')).toBe('arrived');
    expect(containerGroup('Booked')).toBe('origin');
    expect(containerGroup(null)).toBe('origin');
    expect(year.containers.rows.map((c) => c.containerNumber)).toEqual(['MSKU2', 'MSKU1', 'MSKU3']);
    expect(Object.fromEntries(year.containers.groups.map((g) => [g.key, g.count]))).toEqual({ origin: 1, sailing: 1, arrived: 0, delivered: 1 });
    const [booked, sailing, delivered] = year.containers.rows;
    expect([booked.invoiced, booked.paid, booked.due, booked.overdue]).toEqual([2199, 0, 2199, 2199]);
    expect([sailing.invoiced, sailing.paid, sailing.due, sailing.overdue]).toEqual([5697, 2000, 3697, 0]);
    expect([delivered.invoiced, delivered.paid, delivered.due, delivered.firstInvoiceId]).toEqual([1899, 1899, 0, 11]);
    expect(month.containers.rows.map((c) => c.containerNumber)).toEqual(['MSKU2', 'MSKU1']);
  });

  it('leaves cancelled containers out, and counts a departed one as on the water', () => {
    expect(containerGroup('Departed')).toBe('sailing');
    const shipments = TRADE.shipments!;
    const extra = (id: number, status: string) => ({ ...shipments[0], id, containerNumber: `MSKU${id}`, status });
    const withMore = computeAnalytics({ ...TRADE, shipments: [...shipments, extra(44, 'Cancelled'), extra(45, 'Departed')] }, presetRange('year', NOW), NOW);
    expect(withMore.containers.rows.map((c) => c.containerNumber)).not.toContain('MSKU44');
    expect(withMore.containers.total).toBe(4);
    expect(Object.fromEntries(withMore.containers.groups.map((g) => [g.key, g.count]))).toEqual({ origin: 1, sailing: 2, arrived: 0, delivered: 1 });
  });

  it('counts a period with only a credit note or a container as active', () => {
    const quiet = { orders: [], invoices: [], payments: [], creditNotes: [TRADE.creditNotes![1]], shipments: [] };
    expect(computeAnalytics(quiet, presetRange('month', NOW), NOW).hasActivity).toBe(true);
    expect(computeAnalytics({ ...quiet, creditNotes: [] }, presetRange('month', NOW), NOW).hasActivity).toBe(false);
  });
});
