#!/usr/bin/env node
/**
 * Import / update Shipments & Containers from the updated Excel sheet into SQLite + Neon PostgreSQL.
 *
 * Usage:
 *   node scripts/import-shipments.mjs <path-to-file.xlsx> [--dry-run] [--include-example]
 *
 * Notes:
 * - Reads headers dynamically from Row 2 (tolerates minor spacing/case/typo changes).
 * - Matches column A ("invoice number" / "order_number") against invoices.invoice_number OR orders.order_number.
 * - Upserts shipments by (order_id, container_number), or by order_id when container_number is blank.
 * - Syncs immediately to Neon PostgreSQL when DATABASE_URL is configured (unless --dry-run).
 * - Example row "KOI2627-2101" is skipped unless --include-example is passed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Load .env.local then .env (runtime env takes precedence).
if (typeof process.loadEnvFile === 'function') {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(ROOT, name);
    if (fs.existsSync(file)) process.loadEnvFile(file);
  }
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const includeExample = args.includes('--include-example');
const fileArg = args.find((a) => !a.startsWith('--'));

if (!fileArg) {
  console.error('Usage: node scripts/import-shipments.mjs <path-to-shipments.xlsx> [--dry-run] [--include-example]');
  process.exit(1);
}

const xlsxPath = path.resolve(fileArg);
if (!fs.existsSync(xlsxPath)) {
  console.error(`File not found: ${xlsxPath}`);
  process.exit(1);
}

function normHeader(v) {
  return String(v || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[*]/g, '')
    .trim();
}

function cellText(cell) {
  if (!cell || cell.value == null) return '';
  const v = cell.value;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (v.hyperlink && v.text) return String(v.text).trim();
    if (v.hyperlink) return String(v.hyperlink).trim();
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text || '').join('').trim();
    if (v.result != null) return v.result instanceof Date ? v.result.toISOString().slice(0, 10) : String(v.result).trim();
  }
  return String(v).trim();
}

function cellUrl(cell) {
  if (!cell || cell.value == null) return '';
  const v = cell.value;
  if (typeof v === 'object' && v.hyperlink) {
    const h = String(v.hyperlink).trim();
    return /^https?:\/\//i.test(h) ? h : '';
  }
  const t = cellText(cell);
  return /^https?:\/\//i.test(t) ? t : '';
}

function parseDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(s);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function parseWeight(raw) {
  const cleaned = String(raw || '').replace(/,/g, '').replace(/kg/gi, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// Map normalized header strings -> canonical keys.
function matchHeader(h) {
  if (!h) return null;
  if (h.includes('invoice number') || h.includes('order_number') || h === 'order number') return 'ref';
  if (h.includes('container_number') || h === 'container number') return 'container_number';
  if (h.includes('container_size') || h === 'container size') return 'container_size';
  if (h.includes('container_type') || h === 'container type') return 'container_type';
  if (h.includes('booking_number') || h.includes('booking number')) return 'booking_number';
  if (h.includes('bl_number') || h === 'bl number') return 'bl_number';
  if (h.includes('shipping_line') || h === 'shipping line') return 'shipping_line';
  if (h === 'vessel' || h.includes('vessel/')) return 'vessel';
  if (h.includes('voyage_number') || h.includes('voyage number')) return 'voyage_number';
  if (h.includes('document courier') || h.includes('tracking_number') || h.includes('tracking number')) return 'tracking_number';
  if (h.includes('courier/last') || h === 'courier') return 'courier';
  if (h.includes('port_of_loading') || h === 'port of loading') return 'port_of_loading';
  if (h.includes('port_of_discharge') || h === 'port of discharge') return 'port_of_discharge';
  if (h.includes('transshipment loading') || h.includes('transt shipment loading')) return 'transshipment_loading_date';
  if (h.includes('transshipment port') || h.includes('transt shipment port')) return 'transshipment_port';
  if (h === 'sob' || h.includes('shipped on board')) return 'shipped_at';
  if (h === 'eta') return 'expected_delivery';
  if (h.includes('current_status') || h === 'current status') return 'current_status';
  if (h.includes('current_location') || h === 'current location') return 'current_location';
  if (h.includes('supplier_name') || h === 'supplier name') return 'supplier_name';
  if (h.includes('gross_weight') || h.includes('gross weight')) return 'gross_weight_kg';
  if (h === 'packages') return 'packages';
  if (h.includes('isf number') || h.includes('isf filing')) return 'isf_number';
  if (h.includes('thru courier') || h.includes('through courier')) return 'docs_sent_courier';
  if (h.includes('thru by mail') || h.includes('by mail') || h.includes('through mail')) return 'docs_sent_mail';
  if (h.includes('bl surrender') || h.includes('bl surren')) return 'bl_surrender';
  if (h.includes('seaway bl')) return 'seaway_bl';
  if (h === 'obl') return 'obl';
  return null;
}

async function main() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsxPath);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('Workbook has no sheets.');

  const headerRow = ws.getRow(2);
  const colMap = new Map(); // colIndex -> array of matched field names (allows multiple cols for transshipment_port)
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const h = normHeader(cellText(cell));
    const key = matchHeader(h);
    if (key) {
      const existing = colMap.get(colNumber) || [];
      existing.push(key);
      colMap.set(colNumber, existing);
    }
  });

  if (![...colMap.values()].flat().includes('ref')) {
    throw new Error('Could not find "invoice number" / "order_number" header in Row 2.');
  }

  console.log(`Sheet: "${ws.name}" | Mapped ${colMap.size} columns | Mode: ${dryRun ? 'DRY RUN (no DB changes)' : 'LIVE APPLY'}`);

  const rows = [];
  for (let r = 3; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const data = {};
    let trackingUrl = '';

    for (const [col, keys] of colMap.entries()) {
      const cell = row.getCell(col);
      const val = cellText(cell);
      const url = cellUrl(cell);
      if (url && keys.includes('current_location')) trackingUrl = url;
      if (!val && !url) continue;
      for (const key of keys) {
        // Skip template hint Row 3 values.
        if (r === 3 && /matches orders|e\.g\.|select from dropdown|yyyy-mm-dd|default:|weight in kg|carton\/pallet/i.test(val)) {
          continue;
        }
        // Prefer later non-empty transshipment_port column (col M) over earlier duplicate (col J).
        if (!data[key] || key === 'transshipment_port') {
          data[key] = val || url;
        }
      }
    }

    if (trackingUrl) data.tracking_url = trackingUrl;
    if (!data.ref && !data.container_number && !data.current_location) continue;
    if (r === 3 && !data.ref) continue;
    if (!includeExample && data.ref === 'KOI2627-2101') {
      console.log(`  [SKIP] Row ${r}: sample row KOI2627-2101 (pass --include-example to import it)`);
      continue;
    }
    if (!data.ref) {
      console.log(`  [SKIP] Row ${r}: missing invoice/order number`);
      continue;
    }
    rows.push({ rowNumber: r, ...data });
  }

  console.log(`Parsed ${rows.length} shipment row(s) ready to process.`);
  if (dryRun) {
    for (const item of rows) console.log('  [DRY-RUN]', JSON.stringify(item));
    return;
  }

  const { getDb, dbPath, dataDir, uploadDir } = require(path.join(ROOT, 'server/db.js'));
  const { createNeonStore } = require(path.join(ROOT, 'server/neon-store.js'));
  const store = createNeonStore({ dbPath, dataDir, uploadDir });
  if (store.enabled) {
    console.log('[NEON] Restoring latest production state before import...');
    await store.restore();
  }

  const db = getDb();
  if (store.enabled) store.attach(db);
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

  const findOrderByRef = (ref) => {
    const clean = String(ref || '').trim();
    const byOrder = db.prepare('SELECT id, order_number FROM orders WHERE UPPER(order_number) = UPPER(?)').get(clean);
    if (byOrder) return byOrder;
    const byInv = db
      .prepare(
        `SELECT o.id, o.order_number FROM invoices i JOIN orders o ON o.id = i.order_id WHERE UPPER(i.invoice_number) = UPPER(?) LIMIT 1`
      )
      .get(clean);
    return byInv || null;
  };

  for (const item of rows) {
    const order = findOrderByRef(item.ref);
    if (!order) {
      console.warn(`  [NOT FOUND] Row ${item.rowNumber}: no order/invoice matching "${item.ref}"`);
      skipped++;
      continue;
    }

    const existing = item.container_number
      ? db
          .prepare('SELECT * FROM shipments WHERE order_id = ? AND UPPER(COALESCE(container_number, \'\')) = UPPER(?)')
          .get(order.id, item.container_number) ||
        db.prepare('SELECT * FROM shipments WHERE order_id = ? LIMIT 1').get(order.id)
      : db.prepare('SELECT * FROM shipments WHERE order_id = ? LIMIT 1').get(order.id);

    const payload = {
      container_number: item.container_number ?? existing?.container_number ?? null,
      container_size: item.container_size ?? existing?.container_size ?? null,
      container_type: item.container_type ?? existing?.container_type ?? null,
      booking_number: item.booking_number ?? existing?.booking_number ?? null,
      bl_number: item.bl_number ?? existing?.bl_number ?? null,
      shipping_line: item.shipping_line ?? existing?.shipping_line ?? null,
      vessel: item.vessel ?? existing?.vessel ?? null,
      voyage_number: item.voyage_number ?? existing?.voyage_number ?? null,
      tracking_number: item.tracking_number ?? existing?.tracking_number ?? null,
      courier: item.courier ?? existing?.courier ?? null,
      port_of_loading: item.port_of_loading ?? existing?.port_of_loading ?? null,
      port_of_discharge: item.port_of_discharge ?? existing?.port_of_discharge ?? null,
      transshipment_port: item.transshipment_port ?? existing?.transshipment_port ?? null,
      transshipment_loading_date: parseDate(item.transshipment_loading_date) ?? existing?.transshipment_loading_date ?? null,
      shipped_at: parseDate(item.shipped_at) ?? existing?.shipped_at ?? null,
      expected_delivery: parseDate(item.expected_delivery) ?? existing?.expected_delivery ?? null,
      current_status: item.current_status ?? existing?.current_status ?? 'Booked',
      current_location: item.current_location ?? existing?.current_location ?? null,
      tracking_url: item.tracking_url ?? existing?.tracking_url ?? null,
      supplier_name: item.supplier_name ?? existing?.supplier_name ?? null,
      gross_weight_kg: parseWeight(item.gross_weight_kg) ?? existing?.gross_weight_kg ?? null,
      packages: item.packages ?? existing?.packages ?? null,
      isf_number: item.isf_number ?? existing?.isf_number ?? null,
      docs_sent_courier: item.docs_sent_courier ?? existing?.docs_sent_courier ?? null,
      docs_sent_mail: item.docs_sent_mail ?? existing?.docs_sent_mail ?? null,
      bl_surrender: item.bl_surrender ?? existing?.bl_surrender ?? null,
      seaway_bl: item.seaway_bl ?? existing?.seaway_bl ?? null,
      obl: item.obl ?? existing?.obl ?? null,
      updated_at: now
    };

    const cols = Object.keys(payload);
    if (existing) {
      db.prepare(`UPDATE shipments SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(
        ...Object.values(payload),
        existing.id
      );
      updated++;
      console.log(`  [UPDATED] Row ${item.rowNumber} -> order ${order.order_number} (shipment #${existing.id})`);
    } else {
      db.prepare(`INSERT INTO shipments(order_id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})`).run(
        order.id,
        ...Object.values(payload)
      );
      inserted++;
      console.log(`  [INSERTED] Row ${item.rowNumber} -> order ${order.order_number}`);
    }
  }

  if (store.enabled && (inserted > 0 || updated > 0)) {
    console.log('[NEON] Syncing updated snapshot to Neon PostgreSQL...');
    await store.syncNow();
    await store.close();
  }

  console.log(`Done! Inserted: ${inserted} | Updated: ${updated} | Skipped: ${skipped}`);
}

main().catch((err) => {
  console.error('[IMPORT ERROR]', err.message || err);
  process.exit(1);
});
