#!/usr/bin/env node
/**
 * Creates a dedicated "Apple Review" demo buyer account with sample orders, invoice,
 * payment receipt, and an active container shipment so Apple App Store reviewers can
 * sign in directly using the Password tab (no WhatsApp OTP needed).
 *
 * Usage (run on the VPS after pulling):
 *   node scripts/create-apple-review-buyer.mjs
 *
 * Safe & idempotent:
 * - Restores the latest snapshot from Neon PostgreSQL if DATABASE_URL is set.
 * - Generates a fresh strong random password (never hardcoded or saved in git).
 * - Prints the Buyer ID, Email, Buyer Code, and Password ONCE to stdout.
 * - Syncs immediately back to Neon PostgreSQL when DATABASE_URL is configured.
 * - Pass --reset-password to rotate the demo buyer's password if it already exists.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

if (typeof process.loadEnvFile === 'function') {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(ROOT, name);
    if (fs.existsSync(file)) process.loadEnvFile(file);
  }
}

const bcrypt = require('bcryptjs');
const resetPassword = process.argv.includes('--reset-password');
const skipNeon = process.argv.includes('--skip-neon');

const REVIEW_BUYER = {
  buyerCode: 'BC-REV01',
  appUserId: 'APPL-REVIEW',
  name: 'App Reviewer',
  company: 'Apple Review Demo',
  email: 'applereview@koiindia.com',
  mobile: '+91 92114 41626',
  address: '229, Dada Deepu Chowk, Bharthal, Sector 26, Dwarka',
  city: 'New Delhi',
  state: 'Delhi',
  country: 'India',
  postalCode: '110077'
};

function isoDateOffset(days) {
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

function isoDateTimeOffset(days) {
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function generateStrongPassword() {
  // Meets strong complexity rules: upper, lower, digit, symbol, 14 chars.
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const pick = (n) => Array.from({ length: n }, () => chars[crypto.randomInt(0, chars.length)]).join('');
  return `KK-${pick(6)}-${crypto.randomInt(10, 99)}!`;
}

async function main() {
  const { getDb, dbPath, dataDir, uploadDir } = require(path.join(ROOT, 'server/db.js'));
  const { createNeonStore } = require(path.join(ROOT, 'server/neon-store.js'));

  const store = createNeonStore({ dbPath, dataDir, uploadDir });
  const useNeon = store.enabled && !skipNeon;
  if (useNeon) {
    console.log('[NEON] Restoring latest production state...');
    await store.restore();
  }

  const db = getDb();
  if (useNeon) store.attach(db);

  // 1. Upsert Buyer
  let buyer = db.prepare('SELECT * FROM buyers WHERE UPPER(buyer_code) = UPPER(?) OR LOWER(email) = LOWER(?)').get(
    REVIEW_BUYER.buyerCode,
    REVIEW_BUYER.email
  );
  if (!buyer) {
    const info = db
      .prepare(
        `INSERT INTO buyers(buyer_code,name,company,mobile,email,address,city,state,country,postal_code,status,code_status,group_name,registration_status)
         VALUES (?,?,?,?,?,?,?,?,?,?,'active','active','standard','completed')`
      )
      .run(
        REVIEW_BUYER.buyerCode,
        REVIEW_BUYER.name,
        REVIEW_BUYER.company,
        REVIEW_BUYER.mobile,
        REVIEW_BUYER.email,
        REVIEW_BUYER.address,
        REVIEW_BUYER.city,
        REVIEW_BUYER.state,
        REVIEW_BUYER.country,
        REVIEW_BUYER.postalCode
      );
    buyer = db.prepare('SELECT * FROM buyers WHERE id = ?').get(info.lastInsertRowid);
    console.log(`[CREATED] Buyer ${buyer.buyer_code} (#${buyer.id})`);
  } else {
    db.prepare(`UPDATE buyers SET status='active', registration_status='completed' WHERE id=?`).run(buyer.id);
    console.log(`[EXISTS] Buyer ${buyer.buyer_code} (#${buyer.id})`);
  }

  // 2. Upsert App User Account (Password login ready — no OTP required)
  let plainPassword = null;
  let user = db.prepare('SELECT * FROM users WHERE buyer_id = ? OR LOWER(email) = LOWER(?)').get(buyer.id, REVIEW_BUYER.email);
  if (!user) {
    plainPassword = generateStrongPassword();
    const hash = bcrypt.hashSync(plainPassword, 10);
    const info = db
      .prepare(`INSERT INTO users(app_user_id,email,password_hash,role,buyer_id,status) VALUES (?,?,?,'buyer',?,'active')`)
      .run(REVIEW_BUYER.appUserId, REVIEW_BUYER.email, hash, buyer.id);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    console.log(`[CREATED] User ${user.app_user_id} (#${user.id})`);
  } else if (resetPassword) {
    plainPassword = generateStrongPassword();
    const hash = bcrypt.hashSync(plainPassword, 10);
    db.prepare(`UPDATE users SET password_hash=?, status='active' WHERE id=?`).run(hash, user.id);
    console.log(`[UPDATED] Password reset for ${user.app_user_id} (#${user.id})`);
  } else {
    console.log(`[EXISTS] User ${user.app_user_id} (#${user.id}) — pass --reset-password to generate a new password.`);
  }

  // 3. Pick 2 real catalog products if available for realistic order items
  const products = db.prepare('SELECT id, name, sku, price FROM products ORDER BY id LIMIT 2').all();
  const item1 = products[0] || { id: null, name: 'Premium Basmati Rice 10 kg', sku: 'KOI-RICE-01', price: 1450 };
  const item2 = products[1] || { id: null, name: 'Jumbo Makhana 2 kg', sku: 'KOI-MKH-01', price: 980 };
  const p1 = Number(item1.price) > 0 ? Number(item1.price) : 1450;
  const p2 = Number(item2.price) > 0 ? Number(item2.price) : 980;
  const order1Total = 100 * p1 + 50 * p2;
  const order2Total = 40 * p2;

  // 4. Sample Order 1 (In Transit with active Container)
  let order1 = db.prepare('SELECT * FROM orders WHERE order_number = ?').get('KOI-REV-1001');
  if (!order1) {
    const info = db
      .prepare(`INSERT INTO orders(order_number,buyer_id,status,ordered_at,expected_delivery,total_amount,po_number) VALUES (?,?,?,?,?,?,?)`)
      .run('KOI-REV-1001', buyer.id, 'In Transit', isoDateOffset(-18), isoDateOffset(12), order1Total, 'PO-REV-2026-01');
    order1 = db.prepare('SELECT * FROM orders WHERE id = ?').get(info.lastInsertRowid);
    const insItem = db.prepare('INSERT INTO order_items(order_id,product_id,name,sku,qty,unit_price) VALUES (?,?,?,?,?,?)');
    insItem.run(order1.id, item1.id, item1.name, item1.sku, 100, p1);
    insItem.run(order1.id, item2.id, item2.name, item2.sku, 50, p2);
    console.log(`[CREATED] Order KOI-REV-1001 (#${order1.id})`);
  } else {
    console.log(`[EXISTS] Order KOI-REV-1001 (#${order1.id})`);
  }

  // 5. Sample Order 2 (Delivered)
  let order2 = db.prepare('SELECT * FROM orders WHERE order_number = ?').get('KOI-REV-1002');
  if (!order2) {
    const info = db
      .prepare(`INSERT INTO orders(order_number,buyer_id,status,ordered_at,expected_delivery,total_amount,po_number) VALUES (?,?,?,?,?,?,?)`)
      .run('KOI-REV-1002', buyer.id, 'Delivered', isoDateOffset(-45), isoDateOffset(-15), order2Total, 'PO-REV-2026-00');
    order2 = db.prepare('SELECT * FROM orders WHERE id = ?').get(info.lastInsertRowid);
    db.prepare('INSERT INTO order_items(order_id,product_id,name,sku,qty,unit_price) VALUES (?,?,?,?,?,?)').run(
      order2.id,
      item2.id,
      item2.name,
      item2.sku,
      40,
      p2
    );
    console.log(`[CREATED] Order KOI-REV-1002 (#${order2.id})`);
  } else {
    console.log(`[EXISTS] Order KOI-REV-1002 (#${order2.id})`);
  }

  // 6. Active Container Shipment + 4 Tracking Events on Order 1
  const existingShip = db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(order1.id);
  if (!existingShip) {
    db.prepare(
      `INSERT INTO shipments(
        order_id, container_number, container_size, container_type, booking_number, bl_number,
        shipping_line, vessel, voyage_number, tracking_number, courier, port_of_loading,
        port_of_discharge, transshipment_port, shipped_at, expected_delivery, current_status,
        current_location, tracking_url, supplier_name, gross_weight_kg, packages,
        isf_number, docs_sent_courier, docs_sent_mail, bl_surrender, seaway_bl, obl, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      order1.id,
      'MSCU9876543',
      '40 ft',
      '40 ft High Cube',
      'MEDU26001234',
      'MEDU99004567',
      'MSC',
      'MSC Aurora',
      '250W',
      'AWB-REV-778899',
      'DHL Express',
      'Nhava Sheva, Mumbai',
      'Jebel Ali, Dubai',
      'Direct',
      isoDateOffset(-10),
      isoDateOffset(12),
      'In Transit',
      'Arabian Sea',
      'https://www.msc.com/en/track-a-shipment',
      'Krishna Overseas Inc.',
      18500,
      '1,200 cartons on 24 pallets',
      'ISF-2026-REV-01',
      'Sent via DHL (AWB-REV-778899)',
      'Sent via email',
      'Pending',
      'Issued',
      'Available',
      isoDateTimeOffset(0)
    );
    const insEvent = db.prepare(
      'INSERT INTO tracking_events(order_id,status,note,occurred_at,stage,location) VALUES (?,?,?,?,?,?)'
    );
    insEvent.run(order1.id, 'Booking Confirmed', 'Booking confirmed with MSC.', isoDateTimeOffset(-17), 'booked', 'New Delhi');
    insEvent.run(order1.id, 'Container Stuffed', '1,200 cartons loaded and sealed.', isoDateTimeOffset(-13), 'stuffed', 'Nhava Sheva, Mumbai');
    insEvent.run(order1.id, 'Departed from Origin Port', 'Vessel MSC Aurora sailed on schedule.', isoDateTimeOffset(-10), 'departed', 'Nhava Sheva, Mumbai');
    insEvent.run(order1.id, 'In Transit', 'En route to Jebel Ali, Dubai.', isoDateTimeOffset(-3), 'in_transit', 'Arabian Sea');
    console.log('[CREATED] Container MSCU9876543 + 4 tracking events');
  } else {
    console.log(`[EXISTS] Shipment #${existingShip.id} on KOI-REV-1001`);
  }

  // 7. Sample Invoice + Partial Payment Receipt
  let inv = db.prepare('SELECT * FROM invoices WHERE invoice_number = ?').get('INV-REV-1001');
  if (!inv) {
    const paid = Math.round(order1Total * 0.4);
    const info = db
      .prepare(
        `INSERT INTO invoices(invoice_number,buyer_id,order_id,invoice_date,due_date,total_amount,paid_amount,status,notes)
         VALUES (?,?,?,?,?,?,?,'Partial',?)`
      )
      .run(
        'INV-REV-1001',
        buyer.id,
        order1.id,
        isoDateOffset(-10),
        isoDateOffset(20),
        order1Total,
        paid,
        'Sample invoice for Apple App Review.'
      );
    inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(info.lastInsertRowid);
    const insInvItem = db.prepare('INSERT INTO invoice_items(invoice_id,description,qty,unit_price) VALUES (?,?,?,?)');
    insInvItem.run(inv.id, item1.name, 100, p1);
    insInvItem.run(inv.id, item2.name, 50, p2);
    db.prepare(
      'INSERT INTO payments(invoice_id,buyer_id,amount,method,paid_at,reference,receipt_number) VALUES (?,?,?,?,?,?,?)'
    ).run(inv.id, buyer.id, paid, 'Wire Transfer', isoDateOffset(-8), 'TT-REV-2026-01', 'RCPT-REV-1001');
    console.log(`[CREATED] Invoice INV-REV-1001 (#${inv.id}) + Payment RCPT-REV-1001`);
  } else {
    console.log(`[EXISTS] Invoice INV-REV-1001 (#${inv.id})`);
  }

  // 8. Welcome notification
  const hasNotif = db.prepare('SELECT id FROM notifications WHERE buyer_id = ? LIMIT 1').get(buyer.id);
  if (!hasNotif) {
    db.prepare(
      'INSERT INTO notifications(buyer_id,user_id,title,body,type,entity_type,entity_id) VALUES (?,?,?,?,?,?,?)'
    ).run(
      buyer.id,
      user.id,
      'Container MSCU9876543 is In Transit',
      'KOI-REV-1001 departed Nhava Sheva, Mumbai on vessel MSC Aurora.',
      'order',
      'order',
      order1.id
    );
    console.log('[CREATED] Sample notification');
  }

  if (useNeon) {
    console.log('[NEON] Syncing updated snapshot to Neon PostgreSQL...');
    await store.syncNow();
    await store.close();
  }

  console.log('\n========================================');
  console.log('APPLE REVIEW DEMO BUYER READY');
  console.log('========================================');
  console.log(`Buyer Code : ${REVIEW_BUYER.buyerCode}`);
  console.log(`User ID    : ${REVIEW_BUYER.appUserId}`);
  console.log(`Email      : ${REVIEW_BUYER.email}`);
  if (plainPassword) {
    console.log(`Password   : ${plainPassword}`);
    console.log('\nSAVE THIS PASSWORD NOW — put it ONLY in App Store Connect > App Review Information.');
  } else {
    console.log('Password   : (unchanged — pass --reset-password to generate a new one)');
  }
  console.log('========================================\n');
}

main().catch((err) => {
  console.error('[ERROR]', err.message || err);
  process.exit(1);
});
