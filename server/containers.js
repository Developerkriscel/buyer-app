/**
 * Container tracking: where a container is on its journey, worked out from its shipment row and the
 * tracking events of its order. A tracking event with a `stage` records one step of the journey,
 * with its date and location; the shipment's current_status is the fallback for containers that
 * have no such events (e.g. one an admin set by status alone).
 */

/** The journey, in order. `status` is what shipments.current_status says once the stage is reached. */
const STAGES = [
  { key: 'booked', label: 'Booking Confirmed', short: 'Booked', status: 'Booked' },
  { key: 'stuffed', label: 'Container Stuffed', short: 'Stuffed', status: 'Stuffed' },
  { key: 'departed', label: 'Departed from Origin Port', short: 'Departed', status: 'Sailed' },
  { key: 'in_transit', label: 'In Transit', short: 'At sea', status: 'In Transit' },
  { key: 'arrived', label: 'Arrived at Destination Port', short: 'At destination port', status: 'Arrived' },
  { key: 'customs', label: 'Customs Clearance', short: 'Customs clearance', status: 'Customs Clearance' },
  { key: 'out_for_delivery', label: 'Out for Delivery', short: 'Out for delivery', status: 'Out for Delivery' },
  { key: 'delivered', label: 'Delivered', short: 'Delivered', status: 'Delivered' }
];
const STAGE_INDEX = new Map(STAGES.map((stage, index) => [stage.key, index]));
const CANCELLED = { key: 'cancelled', label: 'Cancelled', short: 'Cancelled', status: 'Cancelled' };

/** The four groups the summary cards count; every container is in exactly one. */
const CATEGORIES = ['on_water', 'in_transit', 'delivered', 'cancelled'];

// A free-text status (shipments.current_status) as a stage. The first match wins.
const STATUS_STAGES = [
  [/cancel/, 'cancelled'],
  [/out for deliver/, 'out_for_delivery'],
  [/deliver|complete|closed/, 'delivered'],
  [/customs/, 'customs'],
  [/arriv|at port|discharg/, 'arrived'],
  [/transit|on board|at sea/, 'in_transit'],
  [/sail|depart|ship|dispatch/, 'departed'],
  [/stuff|load|gate/, 'stuffed'],
  [/book|confirm|process|pending/, 'booked']
];

function stageFromStatus(status) {
  const value = String(status || '').toLowerCase();
  const match = STATUS_STAGES.find(([pattern]) => pattern.test(value));
  return match ? match[1] : null;
}

const day = (value) => (value ? String(value).slice(0, 10) : null);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
const later = (a, b) => (!a ? b || null : !b ? a : a > b ? a : b);

/**
 * Everything the list and the details page show about one container.
 * row: a shipments row joined with its order (order_number, ordered_at, order_status, po_number) and
 * its first invoice (invoice_id, invoice_number, invoice_count). events: the order's tracking events.
 * today: 'YYYY-MM-DD'.
 */
function describeContainer(row, events, today) {
  const sorted = [...events].sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)) || a.id - b.id);
  const byStage = new Map();
  for (const event of sorted) if (event.stage) byStage.set(event.stage, event);

  const statusStage = stageFromStatus(row.current_status);
  const cancelled = statusStage === 'cancelled' || byStage.has('cancelled') || /cancel/i.test(row.order_status || '');
  let reached = -1;
  for (const key of byStage.keys()) if (STAGE_INDEX.has(key)) reached = Math.max(reached, STAGE_INDEX.get(key));
  if (statusStage && STAGE_INDEX.has(statusStage)) reached = Math.max(reached, STAGE_INDEX.get(statusStage));
  reached = Math.max(reached, 0); // a container on record has at least been booked

  const at = (key) => byStage.get(key)?.occurred_at || null;
  const dates = {
    booking: at('booked') || row.ordered_at || null,
    loading: at('stuffed'),
    departure: at('departed') || row.shipped_at || null,
    eta: row.expected_delivery || null,
    arrival: at('arrived'),
    delivery: at('delivered')
  };
  const fallbackLocation = {
    departed: row.port_of_loading,
    arrived: row.port_of_discharge,
    customs: row.port_of_discharge
  };

  const timeline = STAGES.map((stage, index) => {
    const event = byStage.get(stage.key);
    let state;
    if (cancelled) state = index <= reached ? 'done' : 'skipped';
    else if (index < reached || (index === reached && stage.key === 'delivered')) state = 'done';
    else state = index === reached ? 'current' : 'upcoming';
    const reachedStage = state === 'done' || state === 'current';
    return {
      key: stage.key,
      label: stage.label,
      state,
      at: event?.occurred_at || (reachedStage ? { booked: dates.booking, departed: dates.departure }[stage.key] || null : null),
      location: event?.location || (reachedStage ? fallbackLocation[stage.key] || null : null),
      note: event?.note || null
    };
  });

  const stage = cancelled ? CANCELLED : STAGES[reached];
  const category = cancelled
    ? 'cancelled'
    : stage.key === 'delivered'
      ? 'delivered'
      : stage.key === 'departed' || stage.key === 'in_transit'
        ? 'on_water'
        : 'in_transit';
  const arrived = reached >= STAGE_INDEX.get('arrived');
  const etaDay = day(dates.eta);
  const active = category !== 'cancelled' && category !== 'delivered';
  const delayed = active && !arrived && !!etaDay && etaDay < today;
  const arrivalDay = day(dates.arrival);

  const located = [...sorted].reverse().find((event) => event.location);
  const currentLocation =
    row.current_location ||
    located?.location ||
    (arrived ? row.port_of_discharge : reached >= STAGE_INDEX.get('departed') ? 'At sea' : row.port_of_loading) ||
    null;

  return {
    id: row.id,
    orderId: row.order_id,
    orderNumber: row.order_number,
    containerNumber: row.container_number,
    containerSize: row.container_size || null,
    containerType: row.container_type || null,
    invoiceId: row.invoice_id || null,
    invoiceNumber: row.invoice_number || null,
    invoiceCount: Number(row.invoice_count) || 0,
    bookingDate: dates.booking,
    loadingDate: dates.loading,
    departureDate: dates.departure,
    eta: dates.eta,
    arrivalDate: dates.arrival,
    deliveryDate: dates.delivery,
    originPort: row.port_of_loading || null,
    destinationPort: row.port_of_discharge || null,
    currentLocation,
    stage: stage.key,
    stageLabel: stage.short,
    category,
    // Not yet at the destination port, and not cancelled: an arrival still to come.
    upcoming: active && !arrived,
    delayed,
    delayDays: delayed ? daysBetween(etaDay, today) : 0,
    lateDays: arrivalDay && etaDay && arrivalDay > etaDay ? daysBetween(etaDay, arrivalDay) : 0,
    cancelledAt: cancelled ? at('cancelled') : null,
    cancelNote: cancelled ? byStage.get('cancelled')?.note || null : null,
    lastUpdated: later(sorted.at(-1)?.occurred_at, row.updated_at),
    timeline
  };
}

/** Counts for the summary cards, from every container of the buyer. */
function summarize(containers) {
  const count = (test) => containers.filter(test).length;
  const upcoming = containers.filter((c) => c.upcoming && c.eta).sort((a, b) => String(a.eta).localeCompare(String(b.eta)));
  return {
    total: containers.length,
    onWater: count((c) => c.category === 'on_water'),
    inTransit: count((c) => c.category === 'in_transit'),
    delivered: count((c) => c.category === 'delivered'),
    cancelled: count((c) => c.category === 'cancelled'),
    upcoming: count((c) => c.upcoming),
    delayed: count((c) => c.delayed),
    nextEta: upcoming.find((c) => !c.delayed)?.eta || null
  };
}

/** Which containers a status filter keeps: a summary card's group, upcoming arrivals, or delayed ones. */
const STATUS_FILTERS = {
  all: () => true,
  on_water: (c) => c.category === 'on_water',
  in_transit: (c) => c.category === 'in_transit',
  delivered: (c) => c.category === 'delivered',
  cancelled: (c) => c.category === 'cancelled',
  upcoming: (c) => c.upcoming,
  delayed: (c) => c.delayed
};

const DATE_FIELDS = { booking: 'bookingDate', departure: 'departureDate', eta: 'eta' };

// Missing dates sort last either way.
const byDate = (field, direction) => (a, b) => {
  const x = a[field];
  const y = b[field];
  if (!x || !y) return !x && !y ? b.id - a.id : x ? -1 : 1;
  return direction * String(x).localeCompare(String(y)) || b.id - a.id;
};
const SORTS = {
  booking_desc: byDate('bookingDate', -1),
  booking_asc: byDate('bookingDate', 1),
  eta_asc: byDate('eta', 1),
  eta_desc: byDate('eta', -1)
};

/** What one unit of a product comes in, from its pack size: "10 kg bag" is bags, "5 L tin" tins; anything else packs. */
function packUnit(packSize) {
  const match = /\b(bag|pack|carton|tin|box|case|jar|bottle|loaf)\b/i.exec(String(packSize || ''));
  if (!match) return 'packs';
  const unit = match[1].toLowerCase();
  return unit === 'box' ? 'boxes' : unit === 'loaf' ? 'loaves' : `${unit}s`;
}

module.exports = {
  STAGES,
  CANCELLED,
  CATEGORIES,
  STATUS_FILTERS,
  DATE_FIELDS,
  SORTS,
  stageFromStatus,
  describeContainer,
  summarize,
  packUnit
};
