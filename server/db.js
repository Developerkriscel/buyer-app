const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const dataDir = path.join(__dirname, 'data');
const uploadDir = path.join(__dirname, '..', 'uploads');
const dbPath = path.join(dataDir, 'app.sqlite');

function ensureDirs() {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadDir, { recursive: true });
  fs.mkdirSync(path.join(uploadDir, 'invoices'), { recursive: true });
  fs.mkdirSync(path.join(uploadDir, 'products'), { recursive: true });
  fs.mkdirSync(path.join(uploadDir, 'attachments'), { recursive: true });
  fs.mkdirSync(path.join(uploadDir, 'banners'), { recursive: true });
  fs.mkdirSync(path.join(uploadDir, 'avatars'), { recursive: true });
  // Pictures uploaded in the Admin Panel (categories, brands, About us, promotions, offers, products).
  fs.mkdirSync(path.join(uploadDir, 'content'), { recursive: true });
  // Signed app update packages uploaded by release managers.
  fs.mkdirSync(path.join(uploadDir, 'releases'), { recursive: true });
}

function openDb() {
  ensureDirs();
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  return db;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS buyers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      company TEXT NOT NULL,
      mobile TEXT NOT NULL,
      email TEXT NOT NULL,
      address TEXT NOT NULL,
      city TEXT,
      state TEXT,
      country TEXT,
      postal_code TEXT,
      gst TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      code_status TEXT NOT NULL DEFAULT 'active',
      code_expires_at TEXT,
      group_name TEXT DEFAULT 'standard',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      app_user_id TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      buyer_id INTEGER,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (buyer_id) REFERENCES buyers(id)
    );

    CREATE TABLE IF NOT EXISTS otps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      code TEXT NOT NULL,
      purpose TEXT NOT NULL,
      buyer_id INTEGER,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      consumed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS whatsapp_otps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      consumed_at TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_whatsapp_otps_phone_created ON whatsapp_otps(phone, created_at DESC);

    CREATE TABLE IF NOT EXISTS registration_challenges (
      token_hash TEXT PRIMARY KEY,
      buyer_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      contact_verified INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      consumed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (buyer_id) REFERENCES buyers(id)
    );

    CREATE TABLE IF NOT EXISTS contact_changes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL,
      buyer_id INTEGER NOT NULL,
      channel TEXT NOT NULL CHECK (channel IN ('email', 'mobile')),
      new_value TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      consumed INTEGER NOT NULL DEFAULT 0,
      verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      verified_at TEXT,
      FOREIGN KEY (buyer_id) REFERENCES buyers(id)
    );

    CREATE TABLE IF NOT EXISTS pending_biometrics (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL,
      buyer_id INTEGER NOT NULL,
      secret_hash TEXT NOT NULL,
      public_key TEXT,
      device TEXT,
      platform TEXT,
      consumed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (buyer_id) REFERENCES buyers(id)
    );

    CREATE TABLE IF NOT EXISTS registration_rate_limits (
      fingerprint TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL,
      window_started_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      consumed INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS support_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER,
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      contact TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT UNIQUE NOT NULL,
      buyer_id INTEGER NOT NULL,
      order_id INTEGER,
      invoice_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      total_amount REAL NOT NULL,
      paid_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (buyer_id) REFERENCES buyers(id)
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      description TEXT NOT NULL,
      qty REAL NOT NULL,
      unit_price REAL NOT NULL,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      buyer_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      method TEXT NOT NULL,
      paid_at TEXT NOT NULL,
      reference TEXT,
      receipt_number TEXT UNIQUE,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT UNIQUE NOT NULL,
      buyer_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      ordered_at TEXT NOT NULL,
      expected_delivery TEXT,
      total_amount REAL NOT NULL,
      FOREIGN KEY (buyer_id) REFERENCES buyers(id)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER,
      name TEXT NOT NULL,
      sku TEXT,
      qty INTEGER NOT NULL,
      unit_price REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shipments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      tracking_number TEXT,
      courier TEXT,
      expected_delivery TEXT,
      current_status TEXT
    );

    CREATE TABLE IF NOT EXISTS tracking_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      occurred_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS enquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference TEXT UNIQUE NOT NULL,
      buyer_id INTEGER NOT NULL,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      product_id INTEGER,
      status TEXT NOT NULL DEFAULT 'Submitted',
      assigned_to INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (buyer_id) REFERENCES buyers(id)
    );

    CREATE TABLE IF NOT EXISTS enquiry_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      enquiry_id INTEGER NOT NULL,
      author_role TEXT NOT NULL,
      author_name TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Products and quantities in an enquiry, priced from the catalog when sent.
    CREATE TABLE IF NOT EXISTS enquiry_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      enquiry_id INTEGER NOT NULL,
      product_id INTEGER,
      name TEXT NOT NULL,
      sku TEXT,
      qty INTEGER NOT NULL,
      unit_price REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id TEXT UNIQUE NOT NULL,
      buyer_id INTEGER NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Submitted',
      resolution TEXT,
      assigned_to INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (buyer_id) REFERENCES buyers(id)
    );

    CREATE TABLE IF NOT EXISTS complaint_updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      author_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_type TEXT NOT NULL,
      owner_id INTEGER NOT NULL,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      type TEXT NOT NULL,
      image_url TEXT,
      published INTEGER NOT NULL DEFAULT 1,
      published_at TEXT NOT NULL DEFAULT (datetime('now')),
      target TEXT NOT NULL DEFAULT 'all'
    );

    CREATE TABLE IF NOT EXISTS announcement_buyers (
      announcement_id INTEGER NOT NULL,
      buyer_id INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER,
      user_id INTEGER,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      type TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER,
      read_flag INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      parent_id INTEGER,
      image_url TEXT,
      description TEXT,
      sort_order INTEGER
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      category_id INTEGER NOT NULL,
      subcategory_id INTEGER,
      price REAL,
      mrp REAL,
      availability TEXT NOT NULL DEFAULT 'In Stock',
      featured INTEGER NOT NULL DEFAULT 0,
      image_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS product_specs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      spec_key TEXT NOT NULL,
      spec_value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recently_viewed (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      viewed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subtitle TEXT,
      banner TEXT,
      kind TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      featured INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS campaign_products (
      campaign_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      discount_type TEXT NOT NULL,
      discount_value REAL NOT NULL,
      coupon_code TEXT,
      terms TEXT,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      audience TEXT NOT NULL DEFAULT 'all',
      group_name TEXT
    );

    CREATE TABLE IF NOT EXISTS offer_buyers (
      offer_id INTEGER NOT NULL,
      buyer_id INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT,
      action TEXT NOT NULL,
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Columns added after the first release; CREATE TABLE IF NOT EXISTS does not add them to existing databases.
  addColumnIfMissing(db, 'categories', 'description', 'TEXT');
  addColumnIfMissing(db, 'categories', 'sort_order', 'INTEGER');
  addColumnIfMissing(db, 'buyers', 'city', 'TEXT');
  addColumnIfMissing(db, 'buyers', 'state', 'TEXT');
  addColumnIfMissing(db, 'buyers', 'country', 'TEXT');
  addColumnIfMissing(db, 'buyers', 'postal_code', 'TEXT');
  // How a product is packed and sold, e.g. "100 pcs (≈ 25 g)" or "10 kg bag".
  addColumnIfMissing(db, 'products', 'pack_size', 'TEXT');
  allowUnpricedProducts(db);
  // The product's one brand (Admin Panel > Brands), worked out from its name: see assignProductBrands.
  addColumnIfMissing(db, 'products', 'brand_id', 'INTEGER');
  // Orders a buyer places in the app: their note to the team, and the address the order goes to.
  addColumnIfMissing(db, 'orders', 'notes', 'TEXT');
  addColumnIfMissing(db, 'orders', 'delivery_address', 'TEXT');
  addColumnIfMissing(db, 'users', 'last_login_at', 'TEXT');
  addColumnIfMissing(db, 'users', 'password_changed_at', 'TEXT');
  // Optional 4-digit PIN for quick sign-in; it is switched off after too many wrong tries.
  addColumnIfMissing(db, 'users', 'pin_hash', 'TEXT');
  addColumnIfMissing(db, 'users', 'pin_failed_attempts', 'INTEGER NOT NULL DEFAULT 0');
  // JSON: date and time format, and which kinds of in-app notification the user gets.
  addColumnIfMissing(db, 'users', 'preferences', 'TEXT');
  // The profile photo's file name in uploads/avatars, or NULL for initials.
  addColumnIfMissing(db, 'users', 'avatar_path', 'TEXT');
  // Sea-freight shipments: the container and its voyage. expected_delivery is the ETA; shipped_at is when the vessel sailed.
  addColumnIfMissing(db, 'shipments', 'container_number', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'container_size', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'vessel', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'bl_number', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'port_of_loading', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'port_of_discharge', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'shipped_at', 'TEXT');
  // Container tracking: the booking and voyage, where the container is now, and what it carries.
  addColumnIfMissing(db, 'shipments', 'container_type', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'booking_number', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'shipping_line', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'voyage_number', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'current_location', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'supplier_name', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'gross_weight_kg', 'REAL');
  addColumnIfMissing(db, 'shipments', 'packages', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'updated_at', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'transshipment_port', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'transshipment_loading_date', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'tracking_url', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'isf_number', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'docs_sent_courier', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'docs_sent_mail', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'bl_surrender', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'seaway_bl', 'TEXT');
  addColumnIfMissing(db, 'shipments', 'obl', 'TEXT');
  // The buyer's purchase order number for an order.
  addColumnIfMissing(db, 'orders', 'po_number', 'TEXT');
  // A tracking event can record a step of a container's journey (see server/containers.js) and where it happened.
  addColumnIfMissing(db, 'tracking_events', 'stage', 'TEXT');
  addColumnIfMissing(db, 'tracking_events', 'location', 'TEXT');

  // Admin Panel content (server/content.js): what the buyer's Home shows, managed without code changes.
  // A category can be switched off; promotions (campaigns) and exclusive offers get a picture, a button and an order.
  addColumnIfMissing(db, 'categories', 'active', 'INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(db, 'campaigns', 'image_url', 'TEXT');
  addColumnIfMissing(db, 'campaigns', 'button_text', 'TEXT');
  addColumnIfMissing(db, 'campaigns', 'link_url', 'TEXT');
  addColumnIfMissing(db, 'campaigns', 'sort_order', 'INTEGER');
  addColumnIfMissing(db, 'offers', 'image_url', 'TEXT');
  addColumnIfMissing(db, 'offers', 'button_text', 'TEXT');
  addColumnIfMissing(db, 'offers', 'link_url', 'TEXT');
  addColumnIfMissing(db, 'offers', 'sort_order', 'INTEGER');
  db.exec(`
    CREATE TABLE IF NOT EXISTS brands (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      match_text TEXT NOT NULL,
      description TEXT,
      logo_url TEXT,
      icon TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS content_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT,
      body TEXT,
      image_url TEXT,
      icon TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS featured_products (
      product_id INTEGER PRIMARY KEY,
      active INTEGER NOT NULL DEFAULT 1,
      show_price INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Credit notes issued to a buyer, usually against an invoice. adjusted_amount is how much has been set off so far.
  db.exec(`
    CREATE TABLE IF NOT EXISTS credit_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      credit_note_number TEXT UNIQUE NOT NULL,
      buyer_id INTEGER NOT NULL,
      invoice_id INTEGER,
      issued_at TEXT NOT NULL,
      amount REAL NOT NULL,
      adjusted_amount REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (buyer_id) REFERENCES buyers(id),
      FOREIGN KEY (invoice_id) REFERENCES invoices(id)
    );
    CREATE INDEX IF NOT EXISTS credit_notes_buyer ON credit_notes(buyer_id);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS guest_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guest_id TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      mobile TEXT UNIQUE NOT NULL,
      company TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      registered_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS app_releases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'production',
      version TEXT NOT NULL,
      version_code INTEGER NOT NULL,
      title TEXT,
      release_notes TEXT NOT NULL DEFAULT '',
      mandatory INTEGER NOT NULL DEFAULT 0,
      min_supported_version TEXT,
      package_type TEXT NOT NULL,
      package_file TEXT,
      package_name TEXT,
      package_size INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT,
      signature TEXT,
      signing_key_id TEXT,
      external_url TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      published_at TEXT,
      created_by TEXT,
      published_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(platform, channel, version)
    );
    CREATE INDEX IF NOT EXISTS app_releases_lookup ON app_releases(platform, channel, status);

    CREATE TABLE IF NOT EXISTS update_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      release_id INTEGER,
      platform TEXT NOT NULL,
      from_version TEXT,
      to_version TEXT,
      event TEXT NOT NULL,
      device_info TEXT,
      user_id INTEGER,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (release_id) REFERENCES app_releases(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS update_events_release ON update_events(release_id);
  `);

  // One row per sign-in (device). A token names its session, so a session can be ended from another device.
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      device TEXT,
      platform TEXT,
      ip TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      revoked_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);

  // One row per phone with fingerprint sign-in on. The phone keeps the secret locked behind its
  // fingerprint sensor; only the secret's SHA-256 hash is stored here.
  db.exec(`
    CREATE TABLE IF NOT EXISTS fingerprint_devices (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      secret_hash TEXT NOT NULL,
      device TEXT,
      platform TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT,
      revoked_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);
  // The fingerprint sign-in of the phone a session runs on, so signing that phone out turns it off too.
  addColumnIfMissing(db, 'user_sessions', 'fingerprint_id', 'TEXT');

  // Registration now needs the buyer to confirm their details and then verify an emailed code.
  // Registrations started under the old rules (which needed no code) must start again.
  const challengeColumns = db.prepare('PRAGMA table_info(registration_challenges)').all();
  if (!challengeColumns.some((column) => column.name === 'details_confirmed')) {
    db.exec('DELETE FROM registration_challenges');
    db.exec('ALTER TABLE registration_challenges ADD COLUMN details_confirmed INTEGER NOT NULL DEFAULT 0');
  }
  addColumnIfMissing(db, 'registration_challenges', 'email_verified_value', 'TEXT');
  addColumnIfMissing(db, 'registration_challenges', 'mobile_verified_value', 'TEXT');
  addColumnIfMissing(db, 'users', 'pin_length', 'INTEGER');
  addColumnIfMissing(db, 'fingerprint_devices', 'public_key', 'TEXT');
  // 'completed' once the buyer has an app account (see syncRegistrationStatus).
  addColumnIfMissing(db, 'buyers', 'registration_status', `TEXT NOT NULL DEFAULT 'pending'`);
  // One-time codes are stored as 64-character hashes; clear any saved in plain text by older versions.
  db.exec(`UPDATE otps SET code = '', consumed = 1 WHERE length(code) BETWEEN 1 AND 63`);

  migrateCatalogLayout(db);

  // Replace earlier placeholder support contacts if still untouched (never overwrites custom admin edits).
  const replaceSettingIf = db.prepare(`UPDATE settings SET value = ? WHERE key = ? AND value = ?`);
  replaceSettingIf.run('anilaccounts@koiindia.com', 'supportFinanceEmail', 'finance@koiindia.com');
  replaceSettingIf.run('Anil', 'supportFinanceName', 'Neha Verma');
  replaceSettingIf.run('deepak.deesor@koiindia.com', 'supportShipmentEmail', 'shipment@koiindia.com');
  replaceSettingIf.run('Deepak Deesor', 'supportShipmentName', 'Amit Patel');

  // Give existing catalog categories their banner images; a banner already set (by an admin) is kept.
  const setBanner = db.prepare(`UPDATE categories SET image_url = ? WHERE name = ? AND (image_url IS NULL OR image_url = '')`);
  for (const [name, imageUrl] of Object.entries(CATEGORY_BANNERS)) setBanner.run(imageUrl, name);
}

// Catalog items may await a quoted price; keep price nullable without disturbing order history.
function allowUnpricedProducts(db) {
  const priceColumn = db.prepare('PRAGMA table_info(products)').all().find((column) => column.name === 'price');
  if (!priceColumn?.notnull) return;
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE products_unpriced (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sku TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        category_id INTEGER NOT NULL,
        subcategory_id INTEGER,
        price REAL,
        mrp REAL,
        availability TEXT NOT NULL DEFAULT 'In Stock',
        featured INTEGER NOT NULL DEFAULT 0,
        image_url TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        pack_size TEXT
      );
      INSERT INTO products_unpriced(id,sku,name,description,category_id,subcategory_id,price,mrp,availability,featured,image_url,created_at,pack_size)
      SELECT id,sku,name,description,category_id,subcategory_id,price,mrp,availability,featured,image_url,created_at,pack_size FROM products;
      DROP TABLE products;
      ALTER TABLE products_unpriced RENAME TO products;
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Version of the catalog's category tree (CATEGORY_SEED). A database made before it is moved to it once.
const CATALOG_LAYOUT = 'departments-v1';

// Moves a flat list of categories to the departments in CATEGORY_SEED: the departments become the
// top-level categories, the old categories become their subcategories, and each product keeps its
// old category as its subcategory under the new department. An old top-level category that is not
// in CATEGORY_SEED is kept under Commodities if it has products or subcategories, otherwise removed.
function migrateCatalogLayout(db) {
  if (getSetting(db, 'catalogLayout', '') === CATALOG_LAYOUT) return;
  const hasCategories = db.prepare('SELECT COUNT(*) AS c FROM categories').get().c > 0;
  // A new database gets the layout from seed().
  if (hasCategories) {
    db.exec('BEGIN');
    try {
      applyCatalogLayout(db);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  setSetting(db, 'catalogLayout', CATALOG_LAYOUT);
}

function applyCatalogLayout(db) {
  const findTop = db.prepare('SELECT * FROM categories WHERE parent_id IS NULL AND lower(name) = lower(?) ORDER BY id LIMIT 1');
  const findAny = db.prepare('SELECT * FROM categories WHERE lower(name) = lower(?) ORDER BY parent_id IS NOT NULL, id LIMIT 1');
  const insert = db.prepare('INSERT INTO categories(name,parent_id,description,sort_order,image_url) VALUES (?,?,?,?,?)');
  const place = db.prepare('UPDATE categories SET name = ?, parent_id = ?, sort_order = ?, description = COALESCE(description, ?) WHERE id = ?');

  // The department was called "Beverage" before.
  if (!findTop.get('Beverages')) {
    const old = findTop.get('Beverage');
    if (old) db.prepare('UPDATE categories SET name = ? WHERE id = ?').run('Beverages', old.id);
  }

  const kept = new Set();
  let commoditiesId = null;
  CATEGORY_SEED.forEach(([name, description, children], index) => {
    const existing = findTop.get(name);
    const departmentId = existing
      ? Number(existing.id)
      : Number(insert.run(name, null, description, index + 1, CATEGORY_BANNERS[name] || null).lastInsertRowid);
    place.run(name, null, index + 1, description, departmentId);
    kept.add(departmentId);
    if (name === 'Commodities') commoditiesId = departmentId;
    children.forEach(([childName, childDescription], childIndex) => {
      const child = findAny.get(childName);
      const childId = child
        ? Number(child.id)
        : Number(insert.run(childName, departmentId, childDescription, childIndex + 1, CATEGORY_BANNERS[childName] || null).lastInsertRowid);
      place.run(child ? child.name : childName, departmentId, childIndex + 1, childDescription, childId);
      kept.add(childId);
    });
  });

  const used = db.prepare(
    `SELECT (SELECT COUNT(*) FROM products WHERE category_id = ? OR subcategory_id = ?)
          + (SELECT COUNT(*) FROM categories WHERE parent_id = ?) AS c`
  );
  let nextOrder = (db.prepare('SELECT MAX(sort_order) AS m FROM categories WHERE parent_id = ?').get(commoditiesId).m || 0) + 1;
  for (const old of db.prepare('SELECT * FROM categories WHERE parent_id IS NULL ORDER BY sort_order, id').all()) {
    const id = Number(old.id);
    if (kept.has(id)) continue;
    if (used.get(id, id, id).c > 0) db.prepare('UPDATE categories SET parent_id = ?, sort_order = ? WHERE id = ?').run(commoditiesId, nextOrder++, id);
    else db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  }

  // A product filed under what is now a subcategory keeps it as its subcategory, under its department.
  db.exec(`
    UPDATE products
       SET subcategory_id = category_id,
           category_id = (SELECT parent_id FROM categories WHERE id = products.category_id)
     WHERE subcategory_id IS NULL
       AND category_id IN (SELECT id FROM categories WHERE parent_id IS NOT NULL);
    UPDATE products
       SET category_id = (SELECT parent_id FROM categories WHERE id = products.subcategory_id)
     WHERE subcategory_id IN (SELECT id FROM categories WHERE parent_id IS NOT NULL);
  `);
}

/**
 * Gives each product its one brand: the brand whose "product names contain" text is in the product's name
 * (any case). When several match, the longest text wins, so "Pulses & Herbal Products" beats "Herbal Products";
 * a tie goes to the brand added first. No match: no brand (the product still shows under "All Brands").
 * Switched-off brands keep their products; the catalog just does not show those brands.
 * Run for every product at start-up and after any brand changes, and for one product after it is saved.
 */
function assignProductBrands(db, productId = null) {
  const brands = db
    .prepare('SELECT id, match_text FROM brands')
    .all()
    .map((brand) => ({ id: Number(brand.id), text: String(brand.match_text || '').replace(/[%_]/g, '').trim().toLowerCase() }))
    .filter((brand) => brand.text)
    .sort((a, b) => b.text.length - a.text.length || a.id - b.id);
  const products =
    productId === null
      ? db.prepare('SELECT id, name, brand_id FROM products').all()
      : db.prepare('SELECT id, name, brand_id FROM products WHERE id = ?').all(productId);
  const changes = [];
  for (const product of products) {
    const name = String(product.name || '').toLowerCase();
    const brandId = brands.find((brand) => name.includes(brand.text))?.id ?? null;
    if ((product.brand_id == null ? null : Number(product.brand_id)) !== brandId) changes.push([brandId, product.id]);
  }
  if (!changes.length) return;
  const set = db.prepare('UPDATE products SET brand_id = ? WHERE id = ?');
  // A savepoint works inside or outside a transaction already open.
  db.exec('SAVEPOINT assign_brands');
  try {
    for (const [brandId, id] of changes) set.run(brandId, id);
    db.exec('RELEASE assign_brands');
  } catch (error) {
    db.exec('ROLLBACK TO assign_brands');
    db.exec('RELEASE assign_brands');
    throw error;
  }
}

function addColumnIfMissing(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

// Category banner images shown above a category's products in the app. These ship with the app
// (public/assets/catalog); an admin can also point a category at an uploaded image (/uploads/...).
const CATEGORY_BANNERS = {
  Makhanas: 'assets/catalog/makhanas-banner.jpg',
  Jaggery: 'assets/catalog/jaggery-banner.jpg'
};

// Catalog departments in display order: [name, description, subcategories as [name, description]].
const CATEGORY_SEED = [
  [
    'Frozen',
    null,
    [
      ['Samosas', null],
      ['Parathas', null],
      ['Kebabs', null],
      ['Snacks', null],
      ['Vegetables', null],
      ['Curries (Frozen)', null],
      ['Others', null]
    ]
  ],
  [
    'Bakery',
    null,
    [
      ['Breads', null],
      ['Rusks & Toasts', null],
      ['Cookies & Biscuits', null],
      ['Cakes & Muffins', null],
      ['Baked Cracker', null]
    ]
  ],
  [
    'Commodities',
    'assets/categories/commodities.png',
    [
      ['Rice', 'Experience The Rich Aroma And Exquisite Taste Of Authentic Basmati Rice.'],
      ['Chana', null],
      ['Makhanas', null],
      ['Jaggery', null],
      ['Pulses', null],
      ['Spices', null],
      ['Oils', null],
      ['Herbs', null]
    ]
  ],
  ['Beverages', null, [['Juices & Drinks', null], ['Tea', null], ['Coffee', null], ['Syrups & Sharbat', null]]],
  ['Spiritual', 'assets/categories/spiritual.png', [['Incense & Dhoop', null], ['Pooja Essentials', null], ['Diyas & Candles', null]]],
  ['Non Food', null, [['Packaging', null], ['Disposables', null], ['Cleaning', null]]],
  ['Private Label', null, [['Rice & Staples', null], ['Pulses & Flours', null], ['Makhana & Snacks', null], ['Spice Blends', null]]]
];

// Sample Private Label products: [sku, name, description, subcategory, price, mrp, pack size, image].
// Added once by addPrivateLabelSamples, so an admin's later changes stay.
const PRIVATE_LABEL_PRODUCTS = [
  ['PL-1001', 'Private Label Basmati Rice 5 kg', 'Aged basmati rice packed under your own brand. MOQ 500 bags. Sample product for demo data.', 'Rice & Staples', 649, 799, '5 kg bag', 'assets/products/koi/basmati-rice-1.webp'],
  ['PL-1002', 'Private Label Sella Basmati Rice 25 kg', 'Golden sella basmati for food service, in your brand. MOQ 200 bags. Sample product for demo data.', 'Rice & Staples', 2399, 2899, '25 kg bag', 'assets/products/koi/basmati-rice-1.webp'],
  ['PL-1003', 'Private Label Kabuli Chana 1 kg', 'Cleaned, large-size kabuli chana in your own pouch. MOQ 1,000 pouches. Sample product for demo data.', 'Rice & Staples', 159, 199, '1 kg pouch', 'assets/products/koi/chana-1.webp'],
  ['PL-1004', 'Private Label Toor Dal 1 kg', 'Unpolished toor dal packed under your brand. MOQ 1,000 pouches. Sample product for demo data.', 'Pulses & Flours', 149, 185, '1 kg pouch', 'assets/products/koi/pulses-2.webp'],
  ['PL-1005', 'Private Label Moong Dal 1 kg', 'Split moong dal in your own pouch. MOQ 1,000 pouches. Sample product for demo data.', 'Pulses & Flours', 139, 175, '1 kg pouch', 'assets/products/koi/pulses-3.webp'],
  ['PL-1006', 'Private Label Besan 500 g', 'Fine gram flour packed under your brand. MOQ 2,000 pouches. Sample product for demo data.', 'Pulses & Flours', 59, 75, '500 g pouch', 'assets/products/koi/flour-1.webp'],
  ['PL-1007', 'Private Label Phool Makhana 250 g', 'Hand-picked fox nuts in your own pouch. MOQ 1,000 pouches. Sample product for demo data.', 'Makhana & Snacks', 249, 299, '250 g pouch', 'assets/products/koi/makhana-1.webp'],
  ['PL-1008', 'Private Label Peri-Peri Makhana 80 g', 'Roasted peri-peri makhana under your brand. MOQ 2,000 pouches. Sample product for demo data.', 'Makhana & Snacks', 79, 99, '80 g pouch', 'assets/products/koi/makhana-2.webp'],
  ['PL-1009', 'Private Label Corn Bhel 150 g', 'Ready-to-eat corn bhel in your own pouch. MOQ 2,000 pouches. Sample product for demo data.', 'Makhana & Snacks', 49, 60, '150 g pouch', 'assets/products/koi/bhel-1.webp'],
  ['PL-1010', 'Private Label Turmeric Powder 200 g', 'High-curcumin turmeric powder under your brand. MOQ 2,000 pouches. Sample product for demo data.', 'Spice Blends', 55, 70, '200 g pouch', 'assets/products/koi/turmeric.webp'],
  ['PL-1011', 'Private Label Dry Mint Leaves 50 g', 'Dried mint leaves in your own jar. MOQ 1,000 jars. Sample product for demo data.', 'Spice Blends', 89, 110, '50 g jar', 'assets/products/koi/dry-mint-leaves.webp'],
  ['PL-1012', 'Private Label Mouth Freshener Mix 100 g', 'Seven-ingredient mukhwas under your brand. MOQ 1,000 jars. Sample product for demo data.', 'Spice Blends', 95, 120, '100 g jar', 'assets/products/koi/mouth-seven-heaven.webp']
];

// Sample products: [sku, name, description, category, price, mrp, featured, availability, pack size].
// These are also in the demo orders, so their names stay as they are.
const PRODUCT_SEED = [
  ['SKU-1001', 'Premium Basmati Rice 10 kg', 'Aged long-grain basmati rice. 10 kg bag. Sample product for demo data.', 'Rice', 1899, 2499, 1, 'In Stock', '10 kg bag'],
  ['SKU-1002', 'Kabuli Chana 10 kg', 'Cleaned, large-size kabuli chana. 10 kg bag. Sample product for demo data.', 'Chana', 1299, 1799, 1, 'In Stock', '10 kg bag'],
  ['SKU-1003', 'Classic Basmati Rice 25 kg', 'Everyday basmati rice for bulk kitchens. 25 kg bag. Sample product for demo data.', 'Rice', 3499, 4299, 1, 'In Stock', '25 kg bag'],
  ['SKU-1004', 'Phool Makhana 1 kg', 'Hand-picked fox nuts, ready to roast. 1 kg pack. Sample product for demo data.', 'Makhanas', 899, 1199, 0, 'In Stock', '1 kg pack'],
  ['SKU-1005', 'Jumbo Makhana 2 kg', 'Extra-large grade makhana. 2 kg pack. Sample product for demo data.', 'Makhanas', 2199, 2999, 1, 'Limited', '2 kg pack'],
  ['SKU-1006', 'Jaggery Blocks 10 kg', 'Sugarcane jaggery blocks. 10 kg carton. Sample product for demo data.', 'Jaggery', 999, 1499, 1, 'In Stock', '10 kg carton'],
  ['SKU-1007', 'Black Chana 15 kg', 'Sorted desi black chana. 15 kg bag. Sample product for demo data.', 'Chana', 1599, 2299, 0, 'In Stock', '15 kg bag'],
  ['SKU-1008', 'Jaggery Powder 5 kg', 'Fine sugarcane jaggery powder. 5 kg pack. Sample product for demo data.', 'Jaggery', 799, 999, 0, 'In Stock', '5 kg pack']
];

// Example products for every department and subcategory, in the same shape as PRODUCT_SEED. They are
// added to existing installs too (see syncCatalogSamples), not only to a new database.
const CATALOG_SAMPLE_PRODUCTS = [
  // Frozen
  ['SKU-2016', 'Punjabi Samosa', 'Classic potato and pea samosa, par-fried. Fry from frozen.', 'Samosas', 650, 780, 0, 'In Stock', '100 pcs (≈ 25 g)'],
  ['SKU-2017', 'Paneer Samosa', 'Samosa filled with spiced paneer. Fry from frozen.', 'Samosas', 720, 860, 0, 'In Stock', '100 pcs (≈ 25 g)'],
  ['SKU-2018', 'Cocktail Samosa', 'Bite-size samosas for parties and catering.', 'Samosas', 690, 820, 0, 'In Stock', '200 pcs (≈ 15 g)'],
  ['SKU-2019', 'Lachha Paratha', 'Flaky layered wheat paratha. Cook on a hot tawa from frozen.', 'Parathas', 380, 450, 0, 'In Stock', '20 pcs (≈ 120 g)'],
  ['SKU-2020', 'Aloo Paratha', 'Whole wheat paratha stuffed with spiced potato.', 'Parathas', 240, 290, 0, 'In Stock', '10 pcs (≈ 100 g)'],
  ['SKU-2021', 'Malabar Paratha', 'Soft, layered Kerala-style paratha.', 'Parathas', 360, 430, 0, 'In Stock', '20 pcs (≈ 100 g)'],
  ['SKU-2022', 'Veg Kebab', 'Mixed vegetable kebab, ready to shallow fry.', 'Kebabs', 540, 650, 0, 'In Stock', '50 pcs (≈ 40 g)'],
  ['SKU-2023', 'Hara Bhara Kebab', 'Spinach, pea and potato kebab.', 'Kebabs', 560, 670, 0, 'In Stock', '50 pcs (≈ 40 g)'],
  ['SKU-2024', 'Aloo Tikki', 'Spiced potato patties for chaat and burgers.', 'Snacks', 480, 580, 0, 'In Stock', '60 pcs (≈ 50 g)'],
  ['SKU-2025', 'Veg Spring Roll', 'Crisp rolls filled with stir-fried vegetables.', 'Snacks', 520, 620, 0, 'In Stock', '50 pcs (≈ 30 g)'],
  ['SKU-2014', 'French Fries', 'Crispy cut potato fries for frying or baking.', 'Snacks', 420, 520, 0, 'In Stock', '2.5 kg pack'],
  ['SKU-2001', 'Mixed Vegetables', 'A convenient frozen vegetable mix.', 'Vegetables', 220, 280, 0, 'In Stock', '1 kg pack'],
  ['SKU-2012', 'Green Peas', 'Sweet green peas, cleaned and quick frozen.', 'Vegetables', 180, 230, 0, 'In Stock', '1 kg pack'],
  ['SKU-2013', 'Sweet Corn', 'Tender sweet corn kernels, ready to cook.', 'Vegetables', 195, 250, 0, 'In Stock', '1 kg pack'],
  ['SKU-2026', 'Dal Makhani', 'Slow-cooked black lentils in butter and cream. Heat and serve.', 'Curries (Frozen)', 950, 1150, 0, 'In Stock', '10 x 300 g'],
  ['SKU-2027', 'Paneer Butter Masala', 'Paneer in a rich tomato and butter gravy. Heat and serve.', 'Curries (Frozen)', 1150, 1390, 0, 'In Stock', '10 x 300 g'],
  ['SKU-2028', 'Chana Masala', 'Chickpeas in a spiced onion and tomato gravy. Heat and serve.', 'Curries (Frozen)', 890, 1080, 0, 'In Stock', '10 x 300 g'],
  ['SKU-2015', 'Paneer Cubes', 'Soft paneer cubes stored frozen for convenient use.', 'Others', 360, 440, 0, 'In Stock', '1 kg pack'],
  ['SKU-2029', 'Grated Coconut', 'Freshly grated coconut, frozen to keep its flavour.', 'Others', 210, 260, 0, 'In Stock', '1 kg pack'],
  ['SKU-2030', 'Malai Kulfi', 'Traditional kulfi on a stick.', 'Others', 576, 720, 0, 'Limited', '24 pcs (≈ 60 ml)'],
  // Bakery
  ['SKU-2002', 'Whole Wheat Bread', 'Freshly baked whole wheat loaf.', 'Breads', 55, 65, 0, 'In Stock', '400 g loaf'],
  ['SKU-2031', 'Multigrain Bread', 'Soft bread with oats, millet and seeds.', 'Breads', 780, 900, 0, 'In Stock', '12 x 400 g'],
  ['SKU-2032', 'Pav Buns', 'Soft dinner rolls for pav bhaji and vada pav.', 'Breads', 420, 504, 0, 'In Stock', '12 x 6 pcs'],
  ['SKU-2033', 'Elaichi Rusk', 'Twice-baked cardamom rusk.', 'Rusks & Toasts', 1440, 1680, 0, 'In Stock', '24 x 300 g'],
  ['SKU-2034', 'Milk Toast', 'Crisp, lightly sweet milk toast.', 'Rusks & Toasts', 1080, 1320, 0, 'In Stock', '24 x 200 g'],
  ['SKU-2035', 'Atta Biscuits', 'Whole wheat biscuits for tea time.', 'Cookies & Biscuits', 1600, 1900, 0, 'In Stock', '10 x 1 kg'],
  ['SKU-2036', 'Nankhatai', 'Melt-in-the-mouth ghee shortbread.', 'Cookies & Biscuits', 1680, 2040, 0, 'In Stock', '12 x 400 g'],
  ['SKU-2037', 'Jeera Cookies', 'Savoury cumin cookies.', 'Cookies & Biscuits', 1440, 1740, 0, 'In Stock', '12 x 400 g'],
  ['SKU-2038', 'Fruit Cake', 'Rich cake with candied fruit and nuts.', 'Cakes & Muffins', 1680, 2040, 0, 'In Stock', '12 x 350 g'],
  ['SKU-2039', 'Chocolate Muffins', 'Soft chocolate muffins, individually wrapped.', 'Cakes & Muffins', 1800, 2160, 0, 'Limited', '12 x 6 pcs'],
  ['SKU-2003', 'Multigrain Baked Crackers', 'Crisp multigrain crackers for snacks and catering.', 'Baked Cracker', 140, 175, 0, 'In Stock', '500 g pack'],
  ['SKU-2040', 'Khari Puff', 'Flaky, buttery puff pastry sticks.', 'Baked Cracker', 1200, 1440, 0, 'In Stock', '24 x 200 g'],
  ['SKU-2041', 'Methi Khakhra', 'Thin, roasted fenugreek crackers.', 'Baked Cracker', 1320, 1560, 0, 'In Stock', '24 x 200 g'],
  // Commodities
  ['SKU-2004', 'Assorted Grocery Essentials', 'A selection of pantry staples for everyday kitchens.', 'Commodities', 499, 599, 0, 'In Stock', 'Assorted pack'],
  ['SKU-2042', 'Sona Masoori Rice', 'Light, aromatic medium-grain rice.', 'Rice', 1650, 1990, 0, 'In Stock', '25 kg bag'],
  ['SKU-2043', 'Roasted Chana', 'Crunchy roasted chana, lightly salted.', 'Chana', 1450, 1750, 0, 'In Stock', '10 x 1 kg'],
  ['SKU-2044', 'Roasted Makhana Salted', 'Ready-to-eat roasted makhana.', 'Makhanas', 1680, 2160, 0, 'In Stock', '24 x 100 g'],
  ['SKU-2045', 'Jaggery Cubes', 'Bite-size sugarcane jaggery cubes.', 'Jaggery', 1600, 1900, 0, 'In Stock', '20 x 1 kg'],
  ['SKU-2011', 'Toor Dal', 'Polished split pigeon peas for everyday cooking.', 'Pulses', 690, 820, 0, 'In Stock', '5 kg bag'],
  ['SKU-2046', 'Moong Dal', 'Split yellow moong, cleaned and sorted.', 'Pulses', 640, 760, 0, 'In Stock', '5 kg bag'],
  ['SKU-2047', 'Masoor Dal', 'Split red lentils that cook quickly.', 'Pulses', 520, 620, 0, 'In Stock', '5 kg bag'],
  ['SKU-2005', 'Turmeric Powder', 'Bright, aromatic turmeric powder.', 'Spices', 240, 300, 0, 'In Stock', '1 kg pack'],
  ['SKU-2048', 'Red Chilli Powder', 'Deep red chilli powder with medium heat.', 'Spices', 320, 390, 0, 'In Stock', '1 kg pack'],
  ['SKU-2049', 'Garam Masala', 'A warm blend of whole spices, freshly ground.', 'Spices', 260, 320, 0, 'In Stock', '500 g pack'],
  ['SKU-2006', 'Cold Pressed Mustard Oil', 'Bold mustard oil for cooking.', 'Oils', 850, 990, 0, 'In Stock', '5 L tin'],
  ['SKU-2050', 'Groundnut Oil', 'Filtered groundnut oil for frying.', 'Oils', 2650, 2990, 0, 'In Stock', '15 L tin'],
  ['SKU-2051', 'Sesame Oil', 'Cold pressed sesame (til) oil.', 'Oils', 290, 350, 0, 'In Stock', '1 L bottle'],
  ['SKU-2007', 'Dried Mint Leaves', 'Aromatic dried mint leaves for food service.', 'Herbs', 125, 160, 0, 'In Stock', '250 g pack'],
  ['SKU-2052', 'Kasuri Methi', 'Dried fenugreek leaves.', 'Herbs', 140, 180, 0, 'In Stock', '250 g pack'],
  ['SKU-2053', 'Dried Curry Leaves', 'Sun-dried curry leaves.', 'Herbs', 90, 120, 0, 'In Stock', '100 g pack'],
  // Beverages
  ['SKU-2008', 'Mango Fruit Drink', 'Mango flavored fruit drink.', 'Juices & Drinks', 480, 600, 0, 'In Stock', '24 x 200 ml'],
  ['SKU-2054', 'Jaljeera Drink', 'Tangy cumin and mint drink.', 'Juices & Drinks', 432, 528, 0, 'In Stock', '24 x 200 ml'],
  ['SKU-2055', 'Litchi Fruit Drink', 'Litchi flavored fruit drink.', 'Juices & Drinks', 480, 600, 0, 'In Stock', '24 x 200 ml'],
  ['SKU-2056', 'Assam CTC Tea', 'Strong, malty CTC tea.', 'Tea', 420, 520, 0, 'In Stock', '1 kg pack'],
  ['SKU-2057', 'Masala Chai Premix', 'Instant tea premix with spices.', 'Tea', 380, 460, 0, 'In Stock', '1 kg pack'],
  ['SKU-2058', 'South Indian Filter Coffee', 'Coffee and chicory blend for filter coffee.', 'Coffee', 340, 420, 0, 'In Stock', '500 g pack'],
  ['SKU-2059', 'Instant Coffee', 'Pure instant coffee powder.', 'Coffee', 360, 440, 0, 'In Stock', '200 g jar'],
  ['SKU-2060', 'Rose Sharbat', 'Rose syrup for sharbat and falooda.', 'Syrups & Sharbat', 160, 199, 0, 'In Stock', '750 ml bottle'],
  ['SKU-2061', 'Kokum Syrup', 'Cooling kokum syrup concentrate.', 'Syrups & Sharbat', 180, 220, 0, 'In Stock', '750 ml bottle'],
  // Spiritual
  ['SKU-2009', 'Incense Sticks Assorted', 'Assorted fragrant incense sticks.', 'Incense & Dhoop', 180, 240, 0, 'In Stock', '12 packs'],
  ['SKU-2062', 'Sandalwood Dhoop Cones', 'Slow-burning sandalwood dhoop cones.', 'Incense & Dhoop', 300, 380, 0, 'In Stock', '12 x 20 cones'],
  ['SKU-2063', 'Pure Camphor Tablets', 'Camphor tablets for aarti.', 'Pooja Essentials', 220, 280, 0, 'In Stock', '200 g pack'],
  ['SKU-2064', 'Kumkum & Haldi Set', 'Kumkum and haldi in twin boxes.', 'Pooja Essentials', 480, 600, 0, 'In Stock', '24 sets'],
  ['SKU-2065', 'Cotton Wicks', 'Round cotton wicks for diyas.', 'Pooja Essentials', 120, 150, 0, 'In Stock', '500 pcs'],
  ['SKU-2066', 'Clay Diyas', 'Handmade terracotta diyas.', 'Diyas & Candles', 250, 320, 0, 'In Stock', '50 pcs'],
  ['SKU-2067', 'Ghee Diya Candles', 'Ready-to-light ghee diyas in cups.', 'Diyas & Candles', 288, 360, 0, 'In Stock', '24 pcs'],
  // Non Food
  ['SKU-2010', 'Paper Carry Bags', 'Sturdy paper carry bags for retail orders.', 'Packaging', 350, 420, 0, 'In Stock', '100 pcs'],
  ['SKU-2068', 'Food Containers 500 ml', 'Leak-proof containers with lids for takeaway.', 'Packaging', 650, 780, 0, 'In Stock', '100 pcs'],
  ['SKU-2069', 'Areca Leaf Plates 10 in', 'Compostable areca leaf plates.', 'Disposables', 550, 680, 0, 'In Stock', '100 pcs'],
  ['SKU-2070', 'Wooden Spoons', 'Disposable birchwood spoons.', 'Disposables', 400, 500, 0, 'In Stock', '500 pcs'],
  ['SKU-2071', 'Dishwash Liquid', 'Lemon dishwash liquid for commercial kitchens.', 'Cleaning', 450, 560, 0, 'In Stock', '5 L can'],
  ['SKU-2072', 'Floor Cleaner', 'Disinfectant floor cleaner.', 'Cleaning', 380, 470, 0, 'In Stock', '5 L can']
];

// Additional items supplied for the buyer catalog. The source list did not include prices or pack
// sizes, so these start at zero with no pack size until an administrator fills in the commercial details.
const CATALOG_LISTING_GROUPS = [
  ['Makhanas', 'Crispeez Fresh Bake', [
    'Makhana', 'Plain Makhana', 'Peri-Peri Makhana', 'Tandoori Masala Makhana', 'Punjabi Tadka Makhana', 'Korean Makhana'
  ]],
  ['Bakery', 'Crispeez Fresh Bake', [
    'Cup Bhel', 'Cookies', 'Rusk', 'Classic Bhel', 'Schezwan Bhel', 'Mango Bhel', 'Atta Cookies',
    'Kaju Pista Cookies', 'Jeera Cookies', 'Oats Cookies', 'Milk Rusk', 'Suji Rusk'
  ]],
  ['Chana', 'Legacy of Flavors', ['Roasted Chana', 'Masala Chana']],
  ['Baked Cracker', 'Legacy of Flavors', ['Corn Bhel', 'Millet Bhel', 'Quinoa Chips', 'Ragi Chips', 'Millet Chips']],
  ['Commodities', 'Legacy of Flavors', [
    'Dot Candy', 'Masala Dots Candy', 'Pulpy Candy', 'Amla Candy', 'Coconut Candy', 'Pops & Shots Candy'
  ]],
  ['Herbs', 'Mouth Freshener', [
    'Mumbai Mix', 'Shahi Mix', 'Royal Mix', 'Sweet Fennel', 'Tulsi Mix', 'Seven Heaven Mix', 'Elaichi Mix',
    'Kesar Mix', 'Calcutta Paan', 'Banarasi Paan', 'Roasted Flaxseed'
  ]],
  ['Spiritual', 'Spiritual', [
    'Ganpati Pujan Kit', 'Hanuman Pujan Kit', 'Diwali Pujan Kit', 'Shiv Pujan Kit', 'Navgraha Pujan Kit',
    'Krishna Incense Sticks', 'Loban Incense Sticks', 'Oud Incense Sticks', 'Mogra Incense Sticks'
  ]],
  ['Pulses', 'Ethnic & Sugar', ['Soya Chaap', 'Soya Tikka', 'Soya Chunks', 'Moong Vadi', 'Punjabi Vadi']],
  ['Bakery', 'Ethnic & Sugar', ['Plain Boondi', 'Masala Boondi']],
  ['Commodities', 'Ethnic & Sugar', ['S30 Sugar', 'M30 Sugar', 'M31 Sugar', 'Liquid Sugar', 'Icing Sugar', 'Brown Sugar']],
  ['Pulses', 'Pulses & Herbal Products', ['Moong Dal', 'Arhar Dal', 'Urad Dal', 'Chana', 'Masoor', 'Rajma', 'Lobia']],
  ['Herbs', 'Herbal Products', [
    'Herbal Powders', 'Ashwagandha Powder', 'Aloe Vera Powder', 'Amla Powder', 'Neem Powder', 'Moringa Leaf Powder',
    'Turmeric Powder', 'Herbal Juices', 'Jamun Juice', 'Karela Juice', 'Amla Juice', 'Aloe Vera Juice', 'Neem Juice'
  ]],
  ['Commodities', 'Flour', ['Maize Flour', 'Besan Gram Flour', 'Multigrain Flour', 'Bajra Flour', 'Jowar Flour', 'Ragi Flour']],
  ['Rice', 'Rice', ['Basmati Rice', 'Non-Basmati Rice', 'Idli Rice', 'Sella Rice', 'Biryani Rice']],
  ['Jaggery', 'Jaggery', ['Punjabi Jaggery', 'Kolhapuri Jaggery', 'South Indian Jaggery', 'Peanut Gajjak', 'Peanut Chikki', 'Til Ladoo']],
  ['Spices', 'Chutneys, Sauces & Pastes', [
    'Date Tamarind Chutney', 'Mango Lime Chutney', 'Garlic Chutney', 'Hot and Sweet Sauce', 'Schezwan Sauce',
    'Soya Sauce', 'Ginger Garlic Paste', 'Green Chilli Paste', 'Biryani Paste', 'Korma Paste'
  ]],
  ['Oils', 'Oils', ['Mustard Oil', 'Coconut Oil', 'Groundnut Oil', 'Sunflower Oil', 'Almond Oil']],
  ['Juices & Drinks', 'Goli Soda', [
    'Mango', 'Orange', 'Lemon', 'Mix Berries', 'Cherry Cola', 'Kaala Khatta', 'Mint Lemon', 'Masala Jeera', 'Aam Panna', 'Watermelon'
  ]],
  ['Rice', 'Poha & Mamra', ['Poha Medium', 'Poha Thin', 'Poha Thick', 'Mamra Kolhapuri', 'Mamra Basmati', 'Mamra Surti']],
  ['Non Food', 'Other Products', ['Stainless Steel Utensils', 'Sports Items', 'Temples', 'Diyas']]
];

const KOI_PRODUCT_IMAGES = {
  'Makhana': 'assets/products/koi/makhana-1.webp',
  'Plain Makhana': 'assets/products/koi/makhana-1.webp',
  'Peri-Peri Makhana': 'assets/products/koi/makhana-2.webp',
  'Tandoori Masala Makhana': 'assets/products/koi/makhana-3.webp',
  'Punjabi Tadka Makhana': 'assets/products/koi/makhana-4.webp',
  'Korean Makhana': 'assets/products/koi/makhana-5.webp',
  'Cup Bhel': 'assets/products/koi/bhel-1.webp',
  'Classic Bhel': 'assets/products/koi/bhel-3.webp',
  'Schezwan Bhel': 'assets/products/koi/bhel-2.webp',
  'Mango Bhel': 'assets/products/koi/bhel-4.webp',
  'Corn Bhel': 'assets/products/koi/bhel-5.webp',
  'Millet Bhel': 'assets/products/koi/bhel-6.webp',
  'Roasted Chana': 'assets/products/koi/chana-1.webp',
  'Masala Chana': 'assets/products/koi/chana-2.webp',
  'Seven Heaven Mix': 'assets/products/koi/mouth-seven-heaven.webp',
  'Roasted Flaxseed': 'assets/products/koi/mouth-flax-seeds.webp',
  'Calcutta Paan': 'assets/products/koi/mouth-calcutta-paan.webp',
  'Banarasi Paan': 'assets/products/koi/mouth-banarasi-paan.webp',
  'Moong Dal': 'assets/products/koi/pulses-8.webp',
  'Urad Dal': 'assets/products/koi/pulses-19.webp',
  'Chana': 'assets/products/koi/pulses-2.webp',
  'Masoor': 'assets/products/koi/pulses-6.webp',
  'Rajma': 'assets/products/koi/pulses-11.webp',
  'Lobia': 'assets/products/koi/pulses-20.webp',
  'Turmeric Powder': 'assets/products/koi/turmeric.webp',
  'Besan Gram Flour': 'assets/products/koi/flour-4.webp',
  'Bajra Flour': 'assets/products/koi/flour-1.webp',
  'Jowar Flour': 'assets/products/koi/flour-5.webp',
  'Basmati Rice': 'assets/products/koi/basmati-rice-1.webp',
  'Soya Chaap': 'assets/products/koi/soya-2.webp',
  'Soya Tikka': 'assets/products/koi/soya-1.webp',
  'Stainless Steel Utensils': 'assets/products/koi/utensils.webp',
  'Masoor Dal': 'assets/products/koi/pulses-6.webp',
  'Dried Mint Leaves': 'assets/products/koi/dry-mint-leaves.webp',
  'Mango Fruit Drink': 'assets/products/koi/beverage-1.webp',
  'Toor Dal': 'assets/products/koi/pulses-3.webp',
  'Premium Basmati Rice 10 kg': 'assets/products/koi/basmati-rice-1.webp',
  'Classic Basmati Rice 25 kg': 'assets/products/koi/basmati-rice-1.webp',
  'Kabuli Chana 10 kg': 'assets/products/koi/pulses-2.webp',
  'Phool Makhana 1 kg': 'assets/products/koi/makhana-1.webp',
  'Jumbo Makhana 2 kg': 'assets/products/koi/makhana-1.webp'
};

const DUMMY_PRODUCT_IMAGE = 'assets/products/dummy-product.svg';

let nextCatalogSku = 3001;
CATALOG_SAMPLE_PRODUCTS.push(...CATALOG_LISTING_GROUPS.flatMap(([category, brand, names]) =>
  names.map((name) => {
    const sku = `SKU-${nextCatalogSku++}`;
    return [sku, `${brand} ${name}`, `${name}, listed under ${brand}.`, category, null, null, 0, 'In Stock', null, KOI_PRODUCT_IMAGES[name] || DUMMY_PRODUCT_IMAGE];
  })
));

// Version of the sample catalog (CATEGORY_SEED subcategories and CATALOG_SAMPLE_PRODUCTS).
const CATALOG_SAMPLES = 'buyer-listings-v7';

// Adds what the sample catalog has and the database lacks: missing subcategories, sample products and
// pack sizes. Sample products already in the database are filed under their sample subcategory, with
// the sample name and pack size. It runs once per CATALOG_SAMPLES version, so something an admin
// removes or changes afterwards stays that way.
function syncCatalogSamples(db) {
  if (getSetting(db, 'catalogSamples', '') === CATALOG_SAMPLES) return;
  db.exec('BEGIN');
  try {
    const findTop = db.prepare('SELECT id FROM categories WHERE parent_id IS NULL AND lower(name) = lower(?) ORDER BY id LIMIT 1');
    const findChild = db.prepare('SELECT id FROM categories WHERE parent_id = ? AND lower(name) = lower(?) ORDER BY id LIMIT 1');
    const insertCategory = db.prepare('INSERT INTO categories(name,parent_id,description,sort_order,image_url) VALUES (?,?,?,?,?)');
    const setOrder = db.prepare('UPDATE categories SET sort_order = ? WHERE id = ?');
    // Category name (department or subcategory) -> where a product filed under it belongs.
    const placement = new Map();
    CATEGORY_SEED.forEach(([name, description, children], index) => {
      const top = findTop.get(name);
      const departmentId = top
        ? Number(top.id)
        : Number(insertCategory.run(name, null, description, index + 1, CATEGORY_BANNERS[name] || null).lastInsertRowid);
      placement.set(name, { categoryId: departmentId, subcategoryId: null });
      children.forEach(([childName, childDescription], childIndex) => {
        const child = findChild.get(departmentId, childName);
        const childId = child
          ? Number(child.id)
          : Number(insertCategory.run(childName, departmentId, childDescription, childIndex + 1, CATEGORY_BANNERS[childName] || null).lastInsertRowid);
        setOrder.run(childIndex + 1, childId);
        placement.set(childName, { categoryId: departmentId, subcategoryId: childId });
      });
    });

    const findProduct = db.prepare('SELECT id FROM products WHERE sku = ?');
    const insertProduct = db.prepare(`
      INSERT INTO products(sku,name,description,category_id,subcategory_id,price,mrp,featured,availability,image_url,pack_size)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)
    `);
    const refileProduct = db.prepare(
      'UPDATE products SET name = ?, description = ?, category_id = ?, subcategory_id = ?, pack_size = ?, price = ?, mrp = ?, image_url = ? WHERE id = ?'
    );
    for (const [sku, name, description, category, price, mrp, featured, availability, packSize, imageUrl] of CATALOG_SAMPLE_PRODUCTS) {
      const place = placement.get(category);
      if (!place) continue;
      const productImage = imageUrl || KOI_PRODUCT_IMAGES[name] || DUMMY_PRODUCT_IMAGE;
      const existing = findProduct.get(sku);
      if (existing) refileProduct.run(name, description, place.categoryId, place.subcategoryId, packSize, price, mrp, productImage, existing.id);
      else insertProduct.run(sku, name, description, place.categoryId, place.subcategoryId, price, mrp, featured, availability, productImage, packSize);
    }
    const setSeedImage = db.prepare('UPDATE products SET image_url = ? WHERE sku = ?');
    for (const [sku, name] of PRODUCT_SEED) {
      if (KOI_PRODUCT_IMAGES[name]) setSeedImage.run(KOI_PRODUCT_IMAGES[name], sku);
    }
    db.prepare(`UPDATE products SET image_url = ? WHERE image_url IS NULL OR image_url = '' OR image_url LIKE '/assets/products/%'`).run(DUMMY_PRODUCT_IMAGE);
    const setPackSize = db.prepare(`UPDATE products SET pack_size = ? WHERE sku = ? AND (pack_size IS NULL OR pack_size = '')`);
    for (const item of PRODUCT_SEED) setPackSize.run(item[8], item[0]);

    setSetting(db, 'catalogSamples', CATALOG_SAMPLES);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// [sku, key, value]
const PRODUCT_SPEC_SEED = [
  ['SKU-1001', 'Pack size', '10 kg'],
  ['SKU-1001', 'Grain', 'Extra long'],
  ['SKU-1002', 'Pack size', '10 kg'],
  ['SKU-1003', 'Pack size', '25 kg'],
  ['SKU-1005', 'Pack size', '2 kg']
];

function getSetting(db, key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(db, key, value) {
  db.prepare(
    `INSERT INTO settings(key, value) VALUES(?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, String(value));
}

function nextSeq(db, prefix, table, column) {
  const row = db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get();
  return `${prefix}-${String((row.c || 0) + 1).padStart(5, '0')}`;
}

/** The departments and subcategories of CATEGORY_SEED, for a new database. Returns their ids by name. */
function seedCategories(db) {
  const insertCat = db.prepare('INSERT INTO categories(name,parent_id,description,sort_order,image_url) VALUES (?,?,?,?,?)');
  const categoryIds = new Map();
  const departmentOf = new Map();
  CATEGORY_SEED.forEach(([name, description, children], index) => {
    const departmentId = Number(insertCat.run(name, null, description, index + 1, CATEGORY_BANNERS[name] || null).lastInsertRowid);
    categoryIds.set(name, departmentId);
    children.forEach(([childName, childDescription], childIndex) => {
      const childId = insertCat.run(childName, departmentId, childDescription, childIndex + 1, CATEGORY_BANNERS[childName] || null).lastInsertRowid;
      categoryIds.set(childName, Number(childId));
      departmentOf.set(childName, departmentId);
    });
  });
  return { categoryIds, departmentOf };
}

/** The products of PRODUCT_SEED and their specs, filed under seedCategories' categories. Returns their ids by SKU. */
function seedProducts(db, { categoryIds, departmentOf }) {
  const insertProduct = db.prepare(`
    INSERT INTO products(sku,name,description,category_id,subcategory_id,price,mrp,featured,availability,image_url)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `);
  const productIds = new Map();
  PRODUCT_SEED.forEach(([sku, name, description, category, price, mrp, featured, availability], i) => {
    // A product filed under a subcategory also belongs to that subcategory's department.
    const departmentId = departmentOf.get(category);
    const categoryId = departmentId ?? categoryIds.get(category);
    const subcategoryId = departmentId ? categoryIds.get(category) : null;
    const info = insertProduct.run(sku, name, description, categoryId, subcategoryId, price, mrp, featured, availability, `/assets/products/${i + 1}.svg`);
    productIds.set(sku, Number(info.lastInsertRowid));
  });
  const insertSpec = db.prepare('INSERT INTO product_specs(product_id,spec_key,spec_value) VALUES (?,?,?)');
  for (const [sku, key, value] of PRODUCT_SPEC_SEED) insertSpec.run(productIds.get(sku), key, value);
  return productIds;
}

/** Why a password is too weak, or '' when it will do. Buyers' passwords and the first Super Admin's follow it. */
function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
    return 'Password must be 12 to 72 bytes long';
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include uppercase and lowercase letters, a number, and a symbol';
  }
  return '';
}

/** A live server: NODE_ENV=production in .env. The offline app's API has no NODE_ENV, so it keeps its demo data. */
function isProduction() {
  return process.env.NODE_ENV === 'production';
}

/** SAMPLE_PRODUCTS=true: a live server gets the sample catalog products too (see seedProduction). */
function wantsSampleProducts() {
  return /^(1|true|yes)$/i.test(String(process.env.SAMPLE_PRODUCTS || '').trim());
}

/**
 * A live server's start. A new database gets the settings, the catalog's departments, and its first Super Admin
 * from SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD; seedContentDefaults then adds the brands and About us.
 * Unlike seed(), no demo buyers, staff, orders, invoices, containers, promotions or offers, and no products unless
 * SAMPLE_PRODUCTS=true. The Super Admin adds staff, buyers and the catalog in the Admin Panel.
 */
function seedProduction(db) {
  const samples = wantsSampleProducts();
  if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
    const email = String(process.env.SUPER_ADMIN_EMAIL || '').trim();
    const password = String(process.env.SUPER_ADMIN_PASSWORD || '');
    const problem = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'SUPER_ADMIN_EMAIL is not an email address' : passwordProblem(password);
    db.exec('BEGIN');
    try {
      const settings = {
        otpValidityMinutes: '5',
        otpResendCooldownSeconds: '60',
        otpMaxAttempts: '5',
        allowDevOtpEcho: 'false',
        appName: 'KKonnect',
        supportEmail: String(process.env.SUPPORT_EMAIL || '').trim(),
        supportPhone: String(process.env.SUPPORT_PHONE || '').trim(),
        notifyEmailEnabled: 'true',
        complaintReopenDays: '14'
      };
      for (const [key, value] of Object.entries(settings)) {
        if (getSetting(db, key, null) == null) setSetting(db, key, value);
      }
      if (!db.prepare('SELECT 1 FROM categories LIMIT 1').get()) {
        const categories = seedCategories(db);
        if (samples) seedProducts(db, categories);
      }
      if (!problem) {
        db.prepare(`INSERT INTO users(app_user_id,email,password_hash,role,buyer_id,status) VALUES (?,?,?,'super_admin',NULL,'active')`).run(
          nextSeq(db, 'ADM', 'users', 'app_user_id'),
          email,
          bcrypt.hashSync(password, 10)
        );
        db.prepare('INSERT INTO activities(actor,action,detail) VALUES (?,?,?)').run('system', 'setup', `First Super Admin ${email} created`);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    if (problem) {
      console.warn(
        `[SETUP REQUIRED] No Super Admin created yet (${problem.replace(/^Password/, 'SUPER_ADMIN_PASSWORD')}). ` +
          `Set valid SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD in Render Environment settings and redeploy to create the first Super Admin. ` +
          `Continuing startup without any default admin account.`
      );
    } else {
      console.log(`Live server set up: first Super Admin ${email}. You can now remove SUPER_ADMIN_PASSWORD from .env.`);
    }
  }
  addPrivateLabelDepartment(db);
  if (samples) {
    syncCatalogSamples(db);
    addPrivateLabelSamples(db);
  }
}

function seed(db) {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM users').get();
  if (existing.c > 0) return;

  const hash = (pwd) => bcrypt.hashSync(pwd, 10);
  const now = new Date();
  const iso = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
  const addDays = (n) => {
    const d = new Date(now);
    d.setDate(d.getDate() + n);
    return iso(d);
  };

  setSetting(db, 'otpValidityMinutes', '5');
  setSetting(db, 'otpResendCooldownSeconds', '60');
  setSetting(db, 'otpMaxAttempts', '5');
  setSetting(db, 'allowDevOtpEcho', 'true');
  setSetting(db, 'appName', 'KKonnect');
  setSetting(db, 'supportEmail', 'sales@koiindia.com');
  setSetting(db, 'supportSalesEmail', 'sales@koiindia.com');
  setSetting(db, 'supportSalesName', 'Rahul Sharma');
  setSetting(db, 'supportFinanceEmail', 'anilaccounts@koiindia.com');
  setSetting(db, 'supportFinanceName', 'Anil');
  setSetting(db, 'supportShipmentEmail', 'deepak.deesor@koiindia.com');
  setSetting(db, 'supportShipmentName', 'Deepak Deesor');
  setSetting(db, 'supportPhone', '+91 92114 41626');
  setSetting(db, 'notifyEmailEnabled', 'true');
  setSetting(db, 'complaintReopenDays', '14');

  const insertBuyer = db.prepare(`
    INSERT INTO buyers(buyer_code,name,company,mobile,email,address,city,state,country,postal_code,gst,status,code_status,code_expires_at,group_name)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);

  insertBuyer.run(
    'BC-1001',
    'Priya Sharma',
    'Acme Retail Pvt Ltd',
    '9876543210',
    'priya.sharma@acme-retail.example',
    '12 MG Road, Bengaluru, Karnataka 560001',
    'Bengaluru',
    'Karnataka',
    'India',
    '560001',
    '29AABCU9603R1ZX',
    'active',
    'active',
    addDays(365),
    'premium'
  );
  insertBuyer.run(
    'BC-2001',
    'Rahul Mehta',
    'Northwind Traders',
    '9988776655',
    'rahul.mehta@northwind.example',
    '88 Park Street, Mumbai, Maharashtra 400001',
    'Mumbai',
    'Maharashtra',
    'India',
    '400001',
    '27AAACN1234F1Z5',
    'active',
    'active',
    addDays(180),
    'standard'
  );
  insertBuyer.run(
    'BC-2002',
    'Inactive Buyer',
    'Sunset Stores',
    '9000000001',
    'inactive@sunset.example',
    '1 Idle Lane, Pune',
    'Pune',
    'Maharashtra',
    'India',
    null,
    null,
    'inactive',
    'inactive',
    addDays(30),
    'standard'
  );
  insertBuyer.run(
    'BC-2003',
    'Expired Code Buyer',
    'Oldtown Wholesale',
    '9000000002',
    'expired@oldtown.example',
    '9 Heritage Rd, Jaipur',
    'Jaipur',
    'Rajasthan',
    'India',
    null,
    null,
    'active',
    'expired',
    addDays(-10),
    'standard'
  );

  const insertUser = db.prepare(`
    INSERT INTO users(app_user_id,email,password_hash,role,buyer_id,status) VALUES (?,?,?,?,?,?)
  `);
  insertUser.run('ADM-00001', 'superadmin@buyerconnect.local', hash('SuperAdmin@123'), 'super_admin', null, 'active');
  insertUser.run('ADM-00002', 'admin@buyerconnect.local', hash('Admin@123'), 'admin', null, 'active');
  insertUser.run('ADM-00003', 'accounts@buyerconnect.local', hash('Accounts@123'), 'accounts', null, 'active');
  insertUser.run('ADM-00004', 'sales@buyerconnect.local', hash('Sales@123'), 'sales', null, 'active');
  insertUser.run('ADM-00005', 'support@buyerconnect.local', hash('Support@123'), 'support', null, 'active');
  insertUser.run('APP-00001', 'priya.sharma@acme-retail.example', hash('Buyer@123'), 'buyer', 1, 'active');

  const productIds = seedProducts(db, seedCategories(db));
  const productName = (sku) => PRODUCT_SEED.find((item) => item[0] === sku)[1];

  const insertOrder = db.prepare(`
    INSERT INTO orders(order_number,buyer_id,status,ordered_at,expected_delivery,total_amount)
    VALUES (?,?,?,?,?,?)
  `);
  insertOrder.run('ORD-10021', 1, 'In Transit', addDays(-6), addDays(2), 5697);
  insertOrder.run('ORD-10018', 1, 'Delivered', addDays(-28), addDays(-20), 1899);
  insertOrder.run('ORD-10030', 1, 'Processing', addDays(-1), addDays(5), 2199);

  const insertItem = db.prepare('INSERT INTO order_items(order_id,product_id,name,sku,qty,unit_price) VALUES (?,?,?,?,?,?)');
  insertItem.run(1, productIds.get('SKU-1001'), productName('SKU-1001'), 'SKU-1001', 2, 1899);
  insertItem.run(1, productIds.get('SKU-1004'), productName('SKU-1004'), 'SKU-1004', 2, 899);
  insertItem.run(2, productIds.get('SKU-1001'), productName('SKU-1001'), 'SKU-1001', 1, 1899);
  insertItem.run(3, productIds.get('SKU-1005'), productName('SKU-1005'), 'SKU-1005', 1, 2199);

  db.prepare('INSERT INTO shipments(order_id,tracking_number,courier,expected_delivery,current_status) VALUES (?,?,?,?,?)')
    .run(1, 'BDX482910IN', 'BlueDart', addDays(2), 'In Transit');
  db.prepare('INSERT INTO shipments(order_id,tracking_number,courier,expected_delivery,current_status) VALUES (?,?,?,?,?)')
    .run(2, 'BDX441002IN', 'Delhivery', addDays(-20), 'Delivered');

  const insertTrack = db.prepare('INSERT INTO tracking_events(order_id,status,note,occurred_at) VALUES (?,?,?,?)');
  insertTrack.run(1, 'Processing', 'Order received', addDays(-6));
  insertTrack.run(1, 'Confirmed', 'Payment recorded', addDays(-6));
  insertTrack.run(1, 'Dispatched', 'Packed at Bengaluru hub', addDays(-4));
  insertTrack.run(1, 'In Transit', 'Arrived at destination city', addDays(-1));
  insertTrack.run(2, 'Processing', 'Order received', addDays(-28));
  insertTrack.run(2, 'Confirmed', 'Confirmed with warehouse', addDays(-27));
  insertTrack.run(2, 'Dispatched', 'Handed to courier', addDays(-25));
  insertTrack.run(2, 'Delivered', 'Signed by Priya Sharma', addDays(-20));
  insertTrack.run(3, 'Processing', 'Awaiting stock allocation', addDays(-1));

  const insertInv = db.prepare(`
    INSERT INTO invoices(invoice_number,buyer_id,order_id,invoice_date,due_date,total_amount,paid_amount,status,notes)
    VALUES (?,?,?,?,?,?,?,?,?)
  `);
  insertInv.run('INV-24091', 1, 1, addDays(-5), addDays(10), 5697, 2000, 'Partially Paid', 'Festival stock');
  insertInv.run('INV-24070', 1, 2, addDays(-27), addDays(-12), 1899, 1899, 'Paid', null);
  insertInv.run('INV-24102', 1, 3, addDays(-1), addDays(-1), 2199, 0, 'Overdue', 'Net 0 due to terms');
  insertInv.run('INV-24110', 1, null, addDays(-2), addDays(12), 3499, 0, 'Pending', 'Open account');

  const insertInvItem = db.prepare('INSERT INTO invoice_items(invoice_id,description,qty,unit_price) VALUES (?,?,?,?)');
  insertInvItem.run(1, productName('SKU-1001'), 2, 1899);
  insertInvItem.run(1, productName('SKU-1004'), 2, 899);
  insertInvItem.run(2, productName('SKU-1001'), 1, 1899);
  insertInvItem.run(3, productName('SKU-1005'), 1, 2199);
  insertInvItem.run(4, productName('SKU-1003'), 1, 3499);

  const insertPay = db.prepare(`
    INSERT INTO payments(invoice_id,buyer_id,amount,method,paid_at,reference,receipt_number)
    VALUES (?,?,?,?,?,?,?)
  `);
  insertPay.run(1, 1, 2000, 'NEFT', addDays(-3), 'NEFT9X21', 'RCPT-10021');
  insertPay.run(2, 1, 1899, 'UPI', addDays(-26), 'UPI8821', 'RCPT-10011');

  db.prepare(`
    INSERT INTO enquiries(reference,buyer_id,category,subject,description,product_id,status)
    VALUES (?,?,?,?,?,?,?)
  `).run('ENQ-10008', 1, 'Product', 'Bulk basmati availability', 'Need 40 bags of the 10 kg pack for a retail push.', productIds.get('SKU-1001'), 'Responded');
  db.prepare('INSERT INTO enquiry_messages(enquiry_id,author_role,author_name,body) VALUES (?,?,?,?)')
    .run(1, 'buyer', 'Priya Sharma', 'Need 40 bags of the 10 kg pack for a retail push.');
  db.prepare('INSERT INTO enquiry_messages(enquiry_id,author_role,author_name,body) VALUES (?,?,?,?)')
    .run(1, 'sales', 'Sales Team', 'We can fulfill 40 bags in 8 working days. Sharing a quote shortly.');

  db.prepare(`
    INSERT INTO complaints(ticket_id,buyer_id,category,description,status,resolution)
    VALUES (?,?,?,?,?,?)
  `).run('CMP-10004', 1, 'Delivery Issue', 'Last carton arrived with a crushed corner.', 'In Progress', null);
  db.prepare('INSERT INTO complaint_updates(complaint_id,status,note,author_name) VALUES (?,?,?,?)')
    .run(1, 'Submitted', 'Complaint registered', 'Priya Sharma');
  db.prepare('INSERT INTO complaint_updates(complaint_id,status,note,author_name) VALUES (?,?,?,?)')
    .run(1, 'In Progress', 'Warehouse is reviewing CCTV for packing.', 'Support Team');

  const insertAnn = db.prepare(`
    INSERT INTO announcements(title,description,type,image_url,published,target)
    VALUES (?,?,?,?,?,?)
  `);
  insertAnn.run('Warehouse holiday — 25 Dec', 'Orders placed after 22 Dec will dispatch from 26 Dec.', 'Holiday', null, 1, 'all');
  insertAnn.run('New makhana range is live', 'Phool and jumbo makhanas are now in the catalog.', 'Product Launch', null, 1, 'all');
  insertAnn.run('Updated credit policy', 'Net-15 invoices now auto-flag overdue after due date.', 'Policy', null, 1, 'buyer');
  db.prepare('INSERT INTO announcement_buyers(announcement_id,buyer_id) VALUES (3,1)').run();

  const insertNote = db.prepare(`
    INSERT INTO notifications(buyer_id,user_id,title,body,type,entity_type,entity_id,read_flag)
    VALUES (?,?,?,?,?,?,?,?)
  `);
  insertNote.run(1, 6, 'Invoice generated', 'INV-24110 is ready to view.', 'invoice', 'invoice', 4, 0);
  insertNote.run(1, 6, 'Order in transit', 'ORD-10021 has reached your city.', 'order', 'order', 1, 0);
  insertNote.run(1, 6, 'Enquiry response', 'Sales replied to ENQ-10008.', 'enquiry', 'enquiry', 1, 1);

  db.prepare(`
    INSERT INTO campaigns(title,subtitle,banner,kind,starts_at,ends_at,active,featured)
    VALUES (?,?,?,?,?,?,?,?)
  `).run('End of Season Sale', 'Up to 40% off selected staples', 'eos', 'seasonal', addDays(-2), addDays(12), 1, 1);
  db.prepare(`
    INSERT INTO campaigns(title,subtitle,banner,kind,starts_at,ends_at,active,featured)
    VALUES (?,?,?,?,?,?,?,?)
  `).run('Republic Day Preview', 'Early access for premium buyers', 'preview', 'upcoming', addDays(20), addDays(35), 1, 0);
  const cp = db.prepare('INSERT INTO campaign_products(campaign_id,product_id) VALUES (?,?)');
  for (const sku of ['SKU-1001', 'SKU-1002', 'SKU-1007', 'SKU-1006']) cp.run(1, productIds.get(sku));

  db.prepare(`
    INSERT INTO offers(title,description,discount_type,discount_value,coupon_code,terms,starts_at,ends_at,active,audience,group_name)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)
  `).run(
    'Premium extra 10%',
    'Additional 10% for premium buyer group on rice.',
    'percent',
    10,
    'PREMIUM10',
    'Valid on rice. Cannot combine with other coupons.',
    addDays(-5),
    addDays(20),
    1,
    'group',
    'premium'
  );
  db.prepare(`
    INSERT INTO offers(title,description,discount_type,discount_value,coupon_code,terms,starts_at,ends_at,active,audience)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `).run(
    'Welcome makhana deal',
    'Flat ₹300 off jumbo makhana.',
    'flat',
    300,
    'MAKHANA300',
    'One use per buyer.',
    addDays(-1),
    addDays(14),
    1,
    'buyer'
  );
  db.prepare('INSERT INTO offer_buyers(offer_id,buyer_id) VALUES (2,1)').run();

  db.prepare('INSERT INTO recently_viewed(buyer_id,product_id) VALUES (1,1),(1,5),(1,3)').run();
  db.prepare('INSERT INTO activities(actor,action,detail) VALUES (?,?,?)').run('system', 'seed', 'Demo catalog and buyer records created');
}

/**
 * Extra Buyer Codes for trying registration: BC-2004 to BC-2013 (QA) and BC-2014 to BC-2033 (20 extra test buyers),
 * all active and unused, valid for a year. Added to any database that lacks them (existing rows are left alone),
 * so a new install, the PC API, Render and the offline app all have them.
 */
const EXTRA_TEST_BUYERS = [
  ['BC-2014', 'Aarav Patel', 'Sunrise Foods Pvt Ltd', '9100002014', 'aarav.patel@sunrisefoods.example', '12 Ring Road', 'Ahmedabad', 'Gujarat', 'India', '380009', '24AABCS1429B1Z1'],
  ['BC-2015', 'Meera Nair', 'Malabar Spice House', '9100002015', 'meera.nair@malabarspice.example', '45 MG Road', 'Kochi', 'Kerala', 'India', '682016', '32AABCM1529B1Z2'],
  ['BC-2016', 'Rohan Verma', 'Capital Mart Wholesale', '9100002016', 'rohan.verma@capitalmart.example', '88 Connaught Place', 'New Delhi', 'Delhi', 'India', '110001', '07AABCC1629B1Z3'],
  ['BC-2017', 'Ananya Iyer', 'Deccan Fresh Imports', '9100002017', 'ananya.iyer@deccanfresh.example', '23 Anna Salai', 'Chennai', 'Tamil Nadu', 'India', '600002', '33AABCD1729B1Z4'],
  ['BC-2018', 'Vikram Joshi', 'Sahyadri Agro Exports', '9100002018', 'vikram.joshi@sahyadriagro.example', '19 FC Road', 'Pune', 'Maharashtra', 'India', '411004', '27AABCS1829B1Z5'],
  ['BC-2019', 'Sneha Kulkarni', 'Coastal Pantry LLC', '9100002019', 'sneha.kulkarni@coastalpantry.example', '104 Bandra West', 'Mumbai', 'Maharashtra', 'India', '400050', '27AABCC1929B1Z6'],
  ['BC-2020', 'Kabir Malhotra', 'Royal Heritage Grocers', '9100002020', 'kabir.malhotra@royalheritage.example', '7 Mall Road', 'Amritsar', 'Punjab', 'India', '143001', '03AABCR2029B1Z7'],
  ['BC-2021', 'Diya Kapoor', 'Golden Grain Distributors', '9100002021', 'diya.kapoor@goldengrain.example', '31 Sector 18', 'Noida', 'Uttar Pradesh', 'India', '201301', '09AABCG2129B1Z8'],
  ['BC-2022', 'Arjun Reddy', 'Hyderabad Retail Hub', '9100002022', 'arjun.reddy@hydretail.example', '62 Jubilee Hills', 'Hyderabad', 'Telangana', 'India', '500033', '36AABCH2229B1Z9'],
  ['BC-2023', 'Neha Agarwal', 'Pink City Trading Co', '9100002023', 'neha.agarwal@pinkcitytrade.example', '14 MI Road', 'Jaipur', 'Rajasthan', 'India', '302001', '08AABCP2329B1Z0'],
  ['BC-2024', 'Siddharth Rao', 'Garden City Provisions', '9100002024', 'siddharth.rao@gardencity.example', '90 Indiranagar', 'Bengaluru', 'Karnataka', 'India', '560038', '29AABCG2429B1Z1'],
  ['BC-2025', 'Pooja Desai', 'Gujarat Gourmet Mart', '9100002025', 'pooja.desai@gujaratgourmet.example', '51 Athwa Gate', 'Surat', 'Gujarat', 'India', '395001', '24AABCG2529B1Z2'],
  ['BC-2026', 'Karan Singh', 'Frontier Spice Traders', '9100002026', 'karan.singh@frontierspice.example', '28 Civil Lines', 'Ludhiana', 'Punjab', 'India', '141001', '03AABCF2629B1Z3'],
  ['BC-2027', 'Ritu Chatterjee', 'Bengal Basket Exports', '9100002027', 'ritu.chatterjee@bengalbasket.example', '17 Park Street', 'Kolkata', 'West Bengal', 'India', '700016', '19AABCB2729B1Z4'],
  ['BC-2028', 'Nikhil Bansal', 'Central India Supplies', '9100002028', 'nikhil.bansal@centralindia.example', '5 Vijay Nagar', 'Indore', 'Madhya Pradesh', 'India', '452010', '23AABCC2829B1Z5'],
  ['BC-2029', 'Ishita Sengupta', 'Eastern Harvest Ltd', '9100002029', 'ishita.sengupta@easternharvest.example', '74 Salt Lake', 'Kolkata', 'West Bengal', 'India', '700091', '19AABCE2929B1Z6'],
  ['BC-2030', 'Devansh Trivedi', 'Narmada Foods Group', '9100002030', 'devansh.trivedi@narmadafoods.example', '39 Alkapuri', 'Vadodara', 'Gujarat', 'India', '390007', '24AABCN3029B1Z7'],
  ['BC-2031', 'Tanya Bhatia', 'Metro Bulk Buyers', '9100002031', 'tanya.bhatia@metrobulk.example', '11 Cyber City', 'Gurugram', 'Haryana', 'India', '122002', '06AABCM3129B1Z8'],
  ['BC-2032', 'Manish Gupta', 'Varanasi Ethnic Mart', '9100002032', 'manish.gupta@varanasimart.example', '22 Godowlia', 'Varanasi', 'Uttar Pradesh', 'India', '221001', '09AABCV3229B1Z9'],
  ['BC-2033', 'Kavya Menon', 'Al Noor Gulf Imports', '9100002033', 'kavya.menon@alnoorimports.example', '108 Al Karama', 'Dubai', 'Dubai', 'UAE', '00000', null]
];

function seedRegistrationTestBuyers(db) {
  const insertQa = db.prepare(`
    INSERT OR IGNORE INTO buyers(buyer_code,name,company,mobile,email,address,city,state,country,postal_code,gst,status,code_status,code_expires_at,group_name)
    VALUES (?,?,'Buyer Connect QA',?,?,'1 Test Lane, Delhi, Delhi 110001','Delhi','Delhi','India','110001',NULL,'active','active',datetime('now','+365 days'),'standard')
  `);
  for (let number = 2004; number <= 2013; number++) {
    insertQa.run(
      `BC-${number}`,
      number === 2004 ? 'Registration Test Buyer' : `Registration Test Buyer ${number}`,
      `9000000${String(number - 2000).padStart(3, '0')}`,
      `buyer.registration.${number}@example.com`
    );
  }

  const insertExtra = db.prepare(`
    INSERT OR IGNORE INTO buyers(buyer_code,name,company,mobile,email,address,city,state,country,postal_code,gst,status,code_status,code_expires_at,group_name)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,'active','active',datetime('now','+365 days'),'standard')
  `);
  for (const row of EXTRA_TEST_BUYERS) {
    insertExtra.run(...row);
  }
}

function seedActiveBuyerDemoData(db) {
  const activeBuyers = db
    .prepare("SELECT * FROM buyers WHERE status = 'active' AND code_status = 'active' ORDER BY id")
    .all();
  const products = db.prepare('SELECT id,sku,name,price FROM products ORDER BY id LIMIT 3').all();
  const now = new Date();
  const date = (days) => {
    const value = new Date(now);
    value.setDate(value.getDate() + days);
    return value.toISOString().slice(0, 19).replace('T', ' ');
  };

  for (const buyer of activeBuyers) {
    const seedKey = `demoBuyerDataV1:${buyer.id}`;
    if (getSetting(db, seedKey, '') === 'done') continue;

    db.exec('BEGIN IMMEDIATE');
    try {
      const code = buyer.buyer_code.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      const orderIds = [];
      if (db.prepare('SELECT COUNT(*) AS c FROM orders WHERE buyer_id = ?').get(buyer.id).c === 0 && products.length) {
        const rows = [
          { status: 'In Transit', ordered: -5, delivery: 2, total: products[0].price + products[1].price },
          { status: 'Delivered', ordered: -20, delivery: -12, total: products[0].price },
          { status: 'Processing', ordered: -1, delivery: 5, total: products[2].price }
        ];
        const insertOrder = db.prepare(
          'INSERT INTO orders(order_number,buyer_id,status,ordered_at,expected_delivery,total_amount) VALUES (?,?,?,?,?,?)'
        );
        for (const [index, row] of rows.entries()) {
          const result = insertOrder.run(
            `DEMO-ORD-${code}-${String(index + 1).padStart(2, '0')}`,
            buyer.id,
            row.status,
            date(row.ordered),
            date(row.delivery),
            row.total
          );
          orderIds.push(Number(result.lastInsertRowid));
        }

        const insertOrderItem = db.prepare(
          'INSERT INTO order_items(order_id,product_id,name,sku,qty,unit_price) VALUES (?,?,?,?,?,?)'
        );
        insertOrderItem.run(orderIds[0], products[0].id, products[0].name, products[0].sku, 1, products[0].price);
        insertOrderItem.run(orderIds[0], products[1].id, products[1].name, products[1].sku, 1, products[1].price);
        insertOrderItem.run(orderIds[1], products[0].id, products[0].name, products[0].sku, 1, products[0].price);
        insertOrderItem.run(orderIds[2], products[2].id, products[2].name, products[2].sku, 1, products[2].price);

        const insertShipment = db.prepare(
          'INSERT INTO shipments(order_id,tracking_number,courier,expected_delivery,current_status) VALUES (?,?,?,?,?)'
        );
        insertShipment.run(orderIds[0], `DEMO-${code}-01`, 'BlueDart', date(2), 'In Transit');
        insertShipment.run(orderIds[1], `DEMO-${code}-02`, 'Delhivery', date(-12), 'Delivered');

        const insertTracking = db.prepare(
          'INSERT INTO tracking_events(order_id,status,note,occurred_at) VALUES (?,?,?,?)'
        );
        insertTracking.run(orderIds[0], 'Processing', 'Order received', date(-5));
        insertTracking.run(orderIds[0], 'Dispatched', 'Package handed to the courier', date(-3));
        insertTracking.run(orderIds[0], 'In Transit', 'Package is on the way', date(-1));
        insertTracking.run(orderIds[1], 'Delivered', 'Package delivered successfully', date(-12));
        insertTracking.run(orderIds[2], 'Processing', 'Preparing your order', date(-1));
      }

      if (db.prepare('SELECT COUNT(*) AS c FROM invoices WHERE buyer_id = ?').get(buyer.id).c === 0) {
        const linkedOrders = orderIds.length
          ? orderIds
          : db.prepare('SELECT id FROM orders WHERE buyer_id = ? ORDER BY id LIMIT 3').all(buyer.id).map((row) => row.id);
        // `order` is the index of the demo order each invoice bills; `lines` are its product indexes.
        const invoiceRows = [
          { order: 1, lines: [0], total: products[0]?.price || 1899, paid: products[0]?.price || 1899, status: 'Paid', date: -18, due: -4 },
          { order: 0, lines: [0, 1], total: (products[0]?.price || 1899) + (products[1]?.price || 899), paid: 500, status: 'Partially Paid', date: -4, due: 10 },
          { order: 2, lines: [2], total: products[2]?.price || 3499, paid: 0, status: 'Overdue', date: -15, due: -1 }
        ];
        const insertInvoice = db.prepare(
          'INSERT INTO invoices(invoice_number,buyer_id,order_id,invoice_date,due_date,total_amount,paid_amount,status,notes) VALUES (?,?,?,?,?,?,?,?,?)'
        );
        const insertInvoiceItem = db.prepare(
          'INSERT INTO invoice_items(invoice_id,description,qty,unit_price) VALUES (?,?,?,?)'
        );
        const invoiceIds = [];
        for (const [index, row] of invoiceRows.entries()) {
          const result = insertInvoice.run(
            `DEMO-INV-${code}-${String(index + 1).padStart(2, '0')}`,
            buyer.id,
            linkedOrders[row.order] || null,
            date(row.date),
            date(row.due),
            row.total,
            row.paid,
            row.status,
            'Sample invoice for demo data'
          );
          invoiceIds.push(Number(result.lastInsertRowid));
          const lineProducts = row.lines.map((line) => products[line]);
          if (lineProducts.every(Boolean)) {
            for (const product of lineProducts) insertInvoiceItem.run(invoiceIds[index], product.name, 1, product.price);
          } else {
            insertInvoiceItem.run(invoiceIds[index], 'Sample product', 1, row.total);
          }
        }

        if (db.prepare('SELECT COUNT(*) AS c FROM payments WHERE buyer_id = ?').get(buyer.id).c === 0) {
          const insertPayment = db.prepare(
            'INSERT INTO payments(invoice_id,buyer_id,amount,method,paid_at,reference,receipt_number) VALUES (?,?,?,?,?,?,?)'
          );
          insertPayment.run(invoiceIds[0], buyer.id, invoiceRows[0].paid, 'UPI', date(-16), `DEMO-UPI-${code}-01`, `DEMO-RCPT-${code}-01`);
          insertPayment.run(invoiceIds[1], buyer.id, invoiceRows[1].paid, 'NEFT', date(-2), `DEMO-NEFT-${code}-02`, `DEMO-RCPT-${code}-02`);
        }
      } else if (db.prepare('SELECT COUNT(*) AS c FROM payments WHERE buyer_id = ?').get(buyer.id).c === 0) {
        const invoice = db.prepare('SELECT * FROM invoices WHERE buyer_id = ? ORDER BY id LIMIT 1').get(buyer.id);
        if (invoice && invoice.paid_amount > 0) {
          db.prepare(
            'INSERT INTO payments(invoice_id,buyer_id,amount,method,paid_at,reference,receipt_number) VALUES (?,?,?,?,?,?,?)'
          ).run(invoice.id, buyer.id, invoice.paid_amount, 'UPI', date(-2), `DEMO-UPI-${code}-01`, `DEMO-RCPT-${code}-01`);
        }
      }

      if (db.prepare('SELECT COUNT(*) AS c FROM enquiries WHERE buyer_id = ?').get(buyer.id).c === 0) {
        const insertEnquiry = db.prepare(
          'INSERT INTO enquiries(reference,buyer_id,category,subject,description,product_id,status) VALUES (?,?,?,?,?,?,?)'
        );
        const first = Number(insertEnquiry.run(
          `DEMO-ENQ-${code}-01`,
          buyer.id,
          'Product',
          'Bulk order availability',
          'Please share availability and pricing for a larger order.',
          products[0]?.id || null,
          'Responded'
        ).lastInsertRowid);
        const second = Number(insertEnquiry.run(
          `DEMO-ENQ-${code}-02`,
          buyer.id,
          'Shipping',
          'Delivery estimate',
          'Please confirm the expected delivery date for my order.',
          null,
          'Submitted'
        ).lastInsertRowid);
        const insertMessage = db.prepare(
          'INSERT INTO enquiry_messages(enquiry_id,author_role,author_name,body) VALUES (?,?,?,?)'
        );
        insertMessage.run(first, 'buyer', buyer.name, 'Please share availability and pricing for a larger order.');
        insertMessage.run(first, 'sales', 'Sales Team', 'We can help with bulk pricing. A quote is being prepared.');
        insertMessage.run(second, 'buyer', buyer.name, 'Please confirm the expected delivery date for my order.');
      }

      if (db.prepare('SELECT COUNT(*) AS c FROM complaints WHERE buyer_id = ?').get(buyer.id).c === 0) {
        const insertComplaint = db.prepare(
          'INSERT INTO complaints(ticket_id,buyer_id,category,description,status,resolution) VALUES (?,?,?,?,?,?)'
        );
        const first = Number(insertComplaint.run(
          `DEMO-CMP-${code}-01`,
          buyer.id,
          'Delivery Issue',
          'One item from the order is missing from the package.',
          'In Progress',
          null
        ).lastInsertRowid);
        const second = Number(insertComplaint.run(
          `DEMO-CMP-${code}-02`,
          buyer.id,
          'Product Quality',
          'Please review the quality of an item received in my order.',
          'Resolved',
          'Replacement arranged for the affected item.'
        ).lastInsertRowid);
        const insertUpdate = db.prepare(
          'INSERT INTO complaint_updates(complaint_id,status,note,author_name) VALUES (?,?,?,?)'
        );
        insertUpdate.run(first, 'Submitted', 'Complaint registered', buyer.name);
        insertUpdate.run(first, 'In Progress', 'Support is reviewing the order details.', 'Support Team');
        insertUpdate.run(second, 'Resolved', 'Replacement arranged for the affected item.', 'Support Team');
      }

      const user = db.prepare("SELECT id FROM users WHERE buyer_id = ? AND role = 'buyer' AND status = 'active' LIMIT 1")
        .get(buyer.id);
      if (db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE buyer_id = ?').get(buyer.id).c < 3) {
        const insertNotification = db.prepare(
          'INSERT INTO notifications(buyer_id,user_id,title,body,type,entity_type,entity_id,read_flag) VALUES (?,?,?,?,?,?,?,?)'
        );
        insertNotification.run(buyer.id, user?.id || null, 'Order in transit', 'Your demo order is on its way.', 'order', 'order', orderIds[0] || null, 0);
        insertNotification.run(buyer.id, user?.id || null, 'Invoice available', 'A sample invoice is ready to review.', 'invoice', 'invoice', null, 1);
      }

      if (db.prepare('SELECT COUNT(*) AS c FROM recently_viewed WHERE buyer_id = ?').get(buyer.id).c === 0) {
        const insertRecentlyViewed = db.prepare(
          'INSERT INTO recently_viewed(buyer_id,product_id) VALUES (?,?)'
        );
        for (const product of products) insertRecentlyViewed.run(buyer.id, product.id);
      }

      setSetting(db, seedKey, 'done');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  if (db.prepare("SELECT COUNT(*) AS c FROM offers WHERE active = 1 AND audience = 'all'").get().c === 0) {
    db.prepare(
      'INSERT INTO offers(title,description,discount_type,discount_value,coupon_code,terms,starts_at,ends_at,active,audience) VALUES (?,?,?,?,?,?,?,?,?,?)'
    ).run(
      'Demo welcome offer',
      'Save 10% on your next eligible order.',
      'percent',
      10,
      'DEMO10',
      'Sample offer for demonstration. Cannot be combined with other offers.',
      date(-1),
      date(30),
      1,
      'all'
    );
  }
}

/** Marks buyers that have an app account as registered, and lets the database refuse a second account for a buyer. */
/**
 * Demo credit notes and a container shipment for each active buyer, once per buyer like seedActiveBuyerDemoData:
 * a sea-freight order with its container, invoice and 50% advance payment, and two credit notes on the buyer's
 * invoices. A buyer who already has a container shipment or a credit note gets none of that kind.
 */
function seedTradeDemoData(db) {
  const buyers = db.prepare("SELECT * FROM buyers WHERE status = 'active' AND code_status = 'active' ORDER BY id").all();
  const products = db.prepare('SELECT id,sku,name,price FROM products ORDER BY id LIMIT 2').all();
  const now = new Date();
  const date = (days) => {
    const value = new Date(now);
    value.setDate(value.getDate() + days);
    return value.toISOString().slice(0, 19).replace('T', ' ');
  };

  for (const buyer of buyers) {
    const seedKey = `demoBuyerDataV2:${buyer.id}`;
    if (getSetting(db, seedKey, '') === 'done') continue;

    db.exec('BEGIN IMMEDIATE');
    try {
      const code = buyer.buyer_code.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      const hasContainer = db
        .prepare(
          `SELECT COUNT(*) AS c FROM shipments s JOIN orders o ON o.id = s.order_id
           WHERE o.buyer_id = ? AND COALESCE(s.container_number, '') <> ''`
        )
        .get(buyer.id).c;
      if (!hasContainer && products.length === 2) {
        const lines = [
          { product: products[0], qty: 60 },
          { product: products[1], qty: 40 }
        ];
        const total = lines.reduce((sum, line) => sum + line.qty * line.product.price, 0);
        const orderId = Number(
          db
            .prepare('INSERT INTO orders(order_number,buyer_id,status,ordered_at,expected_delivery,total_amount) VALUES (?,?,?,?,?,?)')
            .run(`DEMO-ORD-${code}-C1`, buyer.id, 'In Transit', date(-24), date(9), total).lastInsertRowid
        );
        const insertItem = db.prepare('INSERT INTO order_items(order_id,product_id,name,sku,qty,unit_price) VALUES (?,?,?,?,?,?)');
        for (const { product, qty } of lines) insertItem.run(orderId, product.id, product.name, product.sku, qty, product.price);

        const container = `DEMU${String(buyer.id).padStart(7, '0')}`;
        db.prepare(
          `INSERT INTO shipments(order_id,tracking_number,courier,expected_delivery,current_status,container_number,container_size,
             vessel,bl_number,port_of_loading,port_of_discharge,shipped_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
        ).run(
          orderId,
          container,
          'Sea freight',
          date(9),
          'Sailed',
          container,
          '20 ft',
          'MV Demo Star',
          `DEMO-BL-${code}-01`,
          'Nhava Sheva, Mumbai',
          'Jebel Ali, Dubai',
          date(-6)
        );
        const insertTracking = db.prepare('INSERT INTO tracking_events(order_id,status,note,occurred_at) VALUES (?,?,?,?)');
        insertTracking.run(orderId, 'Processing', 'Order confirmed', date(-24));
        insertTracking.run(orderId, 'Dispatched', `Container ${container} loaded at Nhava Sheva`, date(-8));
        insertTracking.run(orderId, 'In Transit', 'Vessel MV Demo Star sailed for Jebel Ali', date(-6));

        const advance = Math.round(total / 2);
        const invoiceId = Number(
          db
            .prepare(
              'INSERT INTO invoices(invoice_number,buyer_id,order_id,invoice_date,due_date,total_amount,paid_amount,status,notes) VALUES (?,?,?,?,?,?,?,?,?)'
            )
            .run(`DEMO-INV-${code}-C1`, buyer.id, orderId, date(-20), date(10), total, advance, 'Partially Paid', 'Sample invoice for demo data')
            .lastInsertRowid
        );
        const insertInvoiceItem = db.prepare('INSERT INTO invoice_items(invoice_id,description,qty,unit_price) VALUES (?,?,?,?)');
        for (const { product, qty } of lines) insertInvoiceItem.run(invoiceId, product.name, qty, product.price);
        db.prepare(
          'INSERT INTO payments(invoice_id,buyer_id,amount,method,paid_at,reference,receipt_number) VALUES (?,?,?,?,?,?,?)'
        ).run(invoiceId, buyer.id, advance, 'RTGS', date(-19), `DEMO-RTGS-${code}-C1`, `DEMO-RCPT-${code}-C1`);
      }

      const hasCreditNote = db.prepare('SELECT COUNT(*) AS c FROM credit_notes WHERE buyer_id = ?').get(buyer.id).c;
      const invoices = db.prepare('SELECT id, total_amount FROM invoices WHERE buyer_id = ? ORDER BY id LIMIT 2').all(buyer.id);
      if (!hasCreditNote && invoices.length) {
        const insertNote = db.prepare(
          'INSERT INTO credit_notes(credit_note_number,buyer_id,invoice_id,issued_at,amount,adjusted_amount,reason) VALUES (?,?,?,?,?,?,?)'
        );
        const first = invoices[0];
        const second = invoices[1] || invoices[0];
        const rateDifference = Math.max(50, Math.round(first.total_amount * 0.05));
        insertNote.run(`DEMO-CN-${code}-01`, buyer.id, first.id, date(-12), rateDifference, rateDifference, 'Rate difference');
        insertNote.run(`DEMO-CN-${code}-02`, buyer.id, second.id, date(-3), Math.max(50, Math.round(second.total_amount * 0.03)), 0, 'Short delivery');
      }

      setSetting(db, seedKey, 'done');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

// Shipping lines in the demo containers: the owner code of their container numbers and the prefix of their booking numbers.
const DEMO_LINES = {
  maersk: { name: 'Maersk', owner: 'MSKU', prefix: 'MAEU' },
  msc: { name: 'MSC', owner: 'MSCU', prefix: 'MEDU' },
  hapag: { name: 'Hapag-Lloyd', owner: 'HLXU', prefix: 'HLCU' },
  cma: { name: 'CMA CGM', owner: 'CMAU', prefix: 'CMDU' },
  one: { name: 'Ocean Network Express (ONE)', owner: 'ONEU', prefix: 'ONEY' }
};

// Eleven containers at every point of the journey. Days are from the day the demo data is made;
// events are [stage, day, hour (UTC), location, note]; invoice.paid is the share already paid.
const DEMO_CONTAINERS = [
  {
    n: 2, line: 'maersk', vessel: 'Maersk Kinloss', voyage: '251W', size: '40 ft', type: '40 ft High Cube',
    from: 'Nhava Sheva, Mumbai', to: 'Felixstowe, UK', ordered: -9, eta: 38, location: 'Bhiwandi warehouse, Maharashtra',
    cargo: [['SKU-1003', 1000]], weight: 25400, packages: '1,000 PP bags of 25 kg on 20 pallets',
    events: [['booked', -4, 5, 'Nhava Sheva, Mumbai', 'Booking confirmed with Maersk for one 40 ft High Cube']]
  },
  {
    n: 3, line: 'hapag', vessel: 'Hapag Express Doha', voyage: '148W', size: '20 ft', type: '20 ft Dry',
    from: 'Mundra, Gujarat', to: 'Hamad Port, Doha', ordered: -16, eta: 16, location: 'Mundra CFS, Gujarat',
    cargo: [['SKU-1002', 900], ['SKU-1007', 400]], weight: 15350, packages: '1,300 bags on 26 pallets',
    invoice: { date: -2, due: 45, paid: 0 },
    events: [
      ['booked', -11, 7, 'Mundra, Gujarat', 'Booking confirmed with Hapag-Lloyd'],
      ['stuffed', -2, 9, 'Mundra CFS, Gujarat', 'Container stuffed, sealed and gated in at the terminal']
    ]
  },
  {
    n: 4, line: 'msc', vessel: 'MSC Aurora', voyage: '249W', size: '40 ft', type: '40 ft Reefer',
    from: 'Nhava Sheva, Mumbai', to: 'Port Klang, Malaysia', ordered: -22, eta: 19, location: 'Arabian Sea, off Mumbai',
    cargo: [['SKU-2016', 600], ['SKU-2021', 800]], weight: 11800, packages: '1,400 cartons on 28 pallets, kept at −18 °C',
    invoice: { date: -1, due: 40, paid: 0.3 },
    events: [
      ['booked', -18, 6, 'Nhava Sheva, Mumbai', 'Booking confirmed with MSC for one 40 ft Reefer'],
      ['stuffed', -4, 8, 'Taloja cold store, Navi Mumbai', 'Container stuffed at −18 °C and sealed'],
      ['departed', -1, 4, 'Nhava Sheva, Mumbai', 'Loaded on MSC Aurora, voyage 249W, and sailed']
    ]
  },
  {
    n: 5, line: 'cma', vessel: 'CMA CGM Thalassa', voyage: '412E', size: '20 ft', type: '20 ft Dry',
    from: 'Chennai, Tamil Nadu', to: 'Singapore', ordered: -40, eta: 4, location: 'Strait of Malacca',
    cargo: [['SKU-1004', 2000], ['SKU-1005', 600]], weight: 3450, packages: '2,600 packs in 130 cartons',
    invoice: { date: -14, due: 30, paid: 0.5 },
    events: [
      ['booked', -34, 6, 'Chennai, Tamil Nadu', 'Booking confirmed with CMA CGM'],
      ['stuffed', -20, 9, 'Chennai CFS, Tamil Nadu', 'Container stuffed and sealed'],
      ['departed', -14, 11, 'Chennai, Tamil Nadu', 'Sailed on CMA CGM Thalassa, voyage 412E'],
      ['in_transit', -3, 5, 'Strait of Malacca', 'On schedule through the Strait of Malacca']
    ]
  },
  {
    n: 6, line: 'one', vessel: 'ONE Harmony', voyage: '037W', size: '40 ft', type: '40 ft Dry',
    from: 'Nhava Sheva, Mumbai', to: 'Rotterdam, Netherlands', ordered: -55, eta: -3, location: 'Suez Canal, Egypt',
    cargo: [['SKU-1006', 1200], ['SKU-2005', 2000]], weight: 14600, packages: '1,200 cartons and 2,000 packs on 30 pallets',
    invoice: { date: -30, due: 15, paid: 0.5 },
    events: [
      ['booked', -50, 6, 'Nhava Sheva, Mumbai', 'Booking confirmed with ONE'],
      ['stuffed', -33, 8, 'Bhiwandi warehouse, Maharashtra', 'Container stuffed and sealed'],
      ['departed', -30, 10, 'Nhava Sheva, Mumbai', 'Sailed on ONE Harmony, voyage 037W'],
      ['in_transit', -6, 7, 'Suez Canal, Egypt', 'Held at the Suez Canal anchorage by congestion; the line expects a delay']
    ]
  },
  {
    n: 7, line: 'maersk', vessel: 'Maersk Seletar', voyage: '248W', size: '20 ft', type: '20 ft Dry',
    from: 'Mundra, Gujarat', to: 'Jebel Ali, Dubai', ordered: -35, eta: -1, location: 'Jebel Ali, Dubai',
    cargo: [['SKU-2011', 1500], ['SKU-2006', 800]], weight: 11650, packages: '1,500 bags and 800 tins on 23 pallets',
    invoice: { date: -12, due: 20, paid: 0.7 },
    events: [
      ['booked', -30, 6, 'Mundra, Gujarat', 'Booking confirmed with Maersk'],
      ['stuffed', -16, 9, 'Mundra CFS, Gujarat', 'Container stuffed and sealed'],
      ['departed', -12, 12, 'Mundra, Gujarat', 'Sailed on Maersk Seletar, voyage 248W'],
      ['in_transit', -7, 6, 'Arabian Sea', 'Sailing across the Arabian Sea'],
      ['arrived', -2, 3, 'Jebel Ali, Dubai', 'Discharged at Jebel Ali, a day ahead of the ETA']
    ]
  },
  {
    n: 8, line: 'msc', vessel: 'MSC Lorena', voyage: '251W', size: '40 ft', type: '40 ft High Cube',
    from: 'Nhava Sheva, Mumbai', to: 'Hamad Port, Doha', ordered: -38, eta: -4, location: 'Hamad Port, Doha',
    cargo: [['SKU-1001', 2000]], weight: 20600, packages: '2,000 PP bags of 10 kg on 40 pallets',
    invoice: { date: -15, due: 15, paid: 0.7 },
    events: [
      ['booked', -33, 6, 'Nhava Sheva, Mumbai', 'Booking confirmed with MSC'],
      ['stuffed', -19, 8, 'Bhiwandi warehouse, Maharashtra', 'Container stuffed and sealed'],
      ['departed', -15, 10, 'Nhava Sheva, Mumbai', 'Sailed on MSC Lorena, voyage 251W'],
      ['in_transit', -9, 6, 'Arabian Sea', 'Sailing across the Arabian Sea'],
      ['arrived', -4, 4, 'Hamad Port, Doha', 'Discharged at Hamad Port'],
      ['customs', -2, 7, 'Hamad Port, Doha', 'Documents lodged with Qatar Customs; awaiting clearance']
    ]
  },
  {
    n: 9, line: 'hapag', vessel: 'Hapag Express Dubai', voyage: '052W', size: '40 ft', type: '40 ft Reefer',
    from: 'Nhava Sheva, Mumbai', to: 'Jebel Ali, Dubai', ordered: -30, eta: -3, location: 'Al Quoz, Dubai',
    cargo: [['SKU-2027', 800], ['SKU-2026', 800], ['SKU-2025', 600]], weight: 7900, packages: '2,200 cartons on 24 pallets, kept at −18 °C',
    invoice: { date: -11, due: 20, paid: 0.8 },
    events: [
      ['booked', -26, 6, 'Nhava Sheva, Mumbai', 'Booking confirmed with Hapag-Lloyd for one 40 ft Reefer'],
      ['stuffed', -14, 8, 'Taloja cold store, Navi Mumbai', 'Container stuffed at −18 °C and sealed'],
      ['departed', -11, 9, 'Nhava Sheva, Mumbai', 'Sailed on Hapag Express Dubai, voyage 052W'],
      ['in_transit', -6, 6, 'Gulf of Oman', 'Sailing through the Gulf of Oman'],
      ['arrived', -3, 4, 'Jebel Ali, Dubai', 'Discharged at Jebel Ali and plugged in at the reefer yard'],
      ['customs', -2, 8, 'Jebel Ali, Dubai', 'Cleared by Dubai Customs'],
      ['out_for_delivery', -1, 5, 'Al Quoz, Dubai', "On a reefer truck to the buyer's warehouse"]
    ]
  },
  {
    n: 10, line: 'cma', vessel: 'CMA CGM Thalassa', voyage: '409E', size: '20 ft', type: '20 ft Dry',
    from: 'Chennai, Tamil Nadu', to: 'Port Klang, Malaysia', ordered: -50, eta: -12, location: 'Shah Alam, Selangor',
    cargo: [['SKU-1002', 1000], ['SKU-1004', 1000]], weight: 11300, packages: '1,000 bags and 1,000 packs on 22 pallets',
    invoice: { date: -28, due: 2, paid: 1, paidOn: -10 },
    events: [
      ['booked', -46, 6, 'Chennai, Tamil Nadu', 'Booking confirmed with CMA CGM'],
      ['stuffed', -32, 9, 'Chennai CFS, Tamil Nadu', 'Container stuffed and sealed'],
      ['departed', -28, 11, 'Chennai, Tamil Nadu', 'Sailed on CMA CGM Thalassa, voyage 409E'],
      ['in_transit', -20, 6, 'Bay of Bengal', 'Sailing across the Bay of Bengal'],
      ['arrived', -12, 4, 'Port Klang, Malaysia', 'Discharged at Port Klang on the ETA'],
      ['customs', -9, 7, 'Port Klang, Malaysia', 'Cleared by Royal Malaysian Customs'],
      ['out_for_delivery', -6, 5, 'Port Klang, Malaysia', "On a truck to the buyer's warehouse"],
      ['delivered', -5, 9, 'Shah Alam, Selangor', "Delivered and signed for at the buyer's warehouse"]
    ]
  },
  {
    n: 11, line: 'one', vessel: 'ONE Harmony', voyage: '031W', size: '40 ft', type: '40 ft Dry',
    from: 'Nhava Sheva, Mumbai', to: 'Felixstowe, UK', ordered: -90, eta: -46, location: 'Leicester, UK',
    cargo: [['SKU-1003', 900]], weight: 22900, packages: '900 PP bags of 25 kg on 18 pallets',
    invoice: { date: -66, due: -36, paid: 1, paidOn: -40 },
    events: [
      ['booked', -84, 6, 'Nhava Sheva, Mumbai', 'Booking confirmed with ONE'],
      ['stuffed', -70, 8, 'Bhiwandi warehouse, Maharashtra', 'Container stuffed and sealed'],
      ['departed', -66, 10, 'Nhava Sheva, Mumbai', 'Sailed on ONE Harmony, voyage 031W'],
      ['in_transit', -55, 6, 'Red Sea', 'Sailing up the Red Sea'],
      ['arrived', -42, 5, 'Felixstowe, UK', 'Discharged at Felixstowe, four days after the ETA'],
      ['customs', -40, 9, 'Felixstowe, UK', 'Cleared by HMRC'],
      ['out_for_delivery', -38, 6, 'Felixstowe, UK', "On a truck to the buyer's warehouse"],
      ['delivered', -37, 11, 'Leicester, UK', "Delivered to the buyer's warehouse"]
    ]
  },
  {
    n: 12, line: 'maersk', vessel: 'Maersk Kolkata', voyage: '247W', size: '20 ft', type: '20 ft Dry',
    from: 'Mundra, Gujarat', to: 'Jebel Ali, Dubai', ordered: -26, eta: 5, location: null,
    cargo: [['SKU-1008', 1000]], weight: 5150, packages: '1,000 packs of 5 kg in 200 cartons',
    events: [
      ['booked', -21, 6, 'Mundra, Gujarat', 'Booking confirmed with Maersk'],
      ['cancelled', -17, 9, 'Mundra, Gujarat', "Booking cancelled at the buyer's request, before stuffing"]
    ]
  }
];

/** ISO 6346 check digit of a container number's first ten characters (owner code and serial). */
function containerCheckDigit(code) {
  const letters = {};
  let value = 10;
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    if (value % 11 === 0) value++;
    letters[letter] = value++;
  }
  const sum = [...code].reduce((total, ch, i) => total + (/\d/.test(ch) ? Number(ch) : letters[ch]) * 2 ** i, 0);
  return (sum % 11) % 10;
}

/**
 * Demo containers for each active buyer, once per buyer like seedTradeDemoData: DEMO_CONTAINERS, each with its
 * order, cargo, invoice and payment, and its journey as tracking events with the stage and where it happened.
 * The buyer's first demo container (seedTradeDemoData) gets the same details. A container number already on
 * record is never added again.
 */
function seedContainerDemoData(db) {
  const { STAGES, CANCELLED } = require('./containers');
  const stageOf = new Map([...STAGES, CANCELLED].map((stage) => [stage.key, stage]));
  const buyers = db.prepare("SELECT * FROM buyers WHERE status = 'active' AND code_status = 'active' ORDER BY id").all();
  const bySku = new Map(db.prepare('SELECT id, sku, name, price, pack_size FROM products').all().map((p) => [p.sku, p]));
  const firstProduct = db.prepare('SELECT id, sku, name, price, pack_size FROM products ORDER BY id LIMIT 1').get();
  if (!firstProduct) return;
  const now = new Date();
  const at = (days, hour = 6) => {
    const value = new Date(now);
    value.setUTCDate(value.getUTCDate() + days);
    value.setUTCHours(hour, 0, 0, 0);
    return value.toISOString().slice(0, 19).replace('T', ' ');
  };
  const exists = db.prepare('SELECT 1 FROM shipments WHERE container_number = ?');
  const orderExists = db.prepare('SELECT 1 FROM orders WHERE order_number = ?');
  const insertOrder = db.prepare(
    'INSERT INTO orders(order_number,buyer_id,status,ordered_at,expected_delivery,total_amount,po_number) VALUES (?,?,?,?,?,?,?)'
  );
  const insertItem = db.prepare('INSERT INTO order_items(order_id,product_id,name,sku,qty,unit_price) VALUES (?,?,?,?,?,?)');
  const insertShipment = db.prepare(
    `INSERT INTO shipments(order_id,tracking_number,courier,expected_delivery,current_status,container_number,container_size,vessel,
       bl_number,port_of_loading,port_of_discharge,shipped_at,container_type,booking_number,shipping_line,voyage_number,
       current_location,supplier_name,gross_weight_kg,packages,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  );
  const insertEvent = db.prepare('INSERT INTO tracking_events(order_id,status,note,occurred_at,stage,location) VALUES (?,?,?,?,?,?)');
  const insertInvoice = db.prepare(
    'INSERT INTO invoices(invoice_number,buyer_id,order_id,invoice_date,due_date,total_amount,paid_amount,status,notes) VALUES (?,?,?,?,?,?,?,?,?)'
  );
  const insertInvoiceItem = db.prepare('INSERT INTO invoice_items(invoice_id,description,qty,unit_price) VALUES (?,?,?,?)');
  const insertPayment = db.prepare(
    'INSERT INTO payments(invoice_id,buyer_id,amount,method,paid_at,reference,receipt_number) VALUES (?,?,?,?,?,?,?)'
  );

  for (const buyer of buyers) {
    const seedKey = `demoContainersV1:${buyer.id}`;
    if (getSetting(db, seedKey, '') === 'done') continue;

    db.exec('BEGIN IMMEDIATE');
    try {
      const code = buyer.buyer_code.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      const serial = (n) => String(buyer.id * 100 + n).padStart(6, '0');

      // The first demo container: the same kind of details, where they are still missing.
      const first = db
        .prepare(
          `SELECT s.*, o.id AS oid, o.ordered_at FROM shipments s JOIN orders o ON o.id = s.order_id
           WHERE o.order_number = ? AND COALESCE(s.container_number, '') <> ''`
        )
        .get(`DEMO-ORD-${code}-C1`);
      if (first && !first.shipping_line) {
        const items = db.prepare('SELECT qty FROM order_items WHERE order_id = ?').all(first.oid);
        const qty = items.reduce((sum, item) => sum + item.qty, 0);
        db.prepare(
          `UPDATE shipments SET container_type = ?, booking_number = ?, shipping_line = ?, voyage_number = ?, current_location = ?,
             supplier_name = ?, gross_weight_kg = ?, packages = ?, updated_at = ? WHERE id = ?`
        ).run(
          `${first.container_size || '20 ft'} Dry`,
          `ONEY${serial(1)}01`,
          DEMO_LINES.one.name,
          '026W',
          'Arabian Sea',
          'Krishna Overseas Inc.',
          Math.round(qty * 10.3),
          `${qty.toLocaleString('en-IN')} bags of 10 kg on ${Math.max(1, Math.ceil(qty / 50))} pallets`,
          first.shipped_at || null,
          first.id
        );
        db.prepare('UPDATE orders SET po_number = ? WHERE id = ? AND po_number IS NULL').run(`PO-${code}-2601`, first.oid);
        const where = first.port_of_loading || null;
        db.prepare(
          `UPDATE tracking_events SET stage = 'stuffed', location = ? WHERE order_id = ? AND stage IS NULL AND note LIKE 'Container % loaded at %'`
        ).run(where, first.oid);
        db.prepare(
          `UPDATE tracking_events SET stage = 'departed', location = ? WHERE order_id = ? AND stage IS NULL AND note LIKE 'Vessel % sailed %'`
        ).run(where, first.oid);
      }

      for (const spec of DEMO_CONTAINERS) {
        const line = DEMO_LINES[spec.line];
        const ten = `${line.owner}${serial(spec.n)}`;
        const container = `${ten}${containerCheckDigit(ten)}`;
        const suffix = `C${spec.n}`;
        if (exists.get(container) || orderExists.get(`DEMO-ORD-${code}-${suffix}`)) continue;

        const lines = spec.cargo.map(([sku, qty]) => ({ product: bySku.get(sku) || firstProduct, qty }));
        const total = lines.reduce((sum, item) => sum + item.qty * (item.product.price || 0), 0);
        const last = spec.events.at(-1);
        const stage = stageOf.get(last[0]);
        const orderStatus =
          stage.key === 'cancelled' ? 'Cancelled' : stage.key === 'delivered' ? 'Delivered' : ['booked', 'stuffed'].includes(stage.key) ? 'Processing' : 'In Transit';
        const orderId = Number(
          insertOrder.run(`DEMO-ORD-${code}-${suffix}`, buyer.id, orderStatus, at(spec.ordered, 5), at(spec.eta, 8), total, `PO-${code}-26${String(spec.n).padStart(2, '0')}`)
            .lastInsertRowid
        );
        for (const item of lines) insertItem.run(orderId, item.product.id, item.product.name, item.product.sku, item.qty, item.product.price || 0);

        const departed = spec.events.find(([key]) => key === 'departed');
        insertShipment.run(
          orderId,
          container,
          line.name,
          at(spec.eta, 8),
          stage.status,
          container,
          spec.size,
          spec.vessel,
          departed ? `${line.prefix}${String(700000000 + buyer.id * 100 + spec.n)}` : null,
          spec.from,
          spec.to,
          departed ? at(departed[1], departed[2]) : null,
          spec.type,
          `${line.prefix}${String(250000000 + buyer.id * 100 + spec.n)}`,
          line.name,
          spec.voyage,
          spec.location,
          'Krishna Overseas Inc.',
          spec.weight,
          spec.packages,
          at(last[1], last[2])
        );
        for (const [key, day, hour, location, note] of spec.events) {
          insertEvent.run(orderId, stageOf.get(key).label, note, at(day, hour), key, location);
        }

        if (spec.invoice) {
          const paid = Math.round(total * spec.invoice.paid);
          const status = paid >= total ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Pending';
          const invoiceId = Number(
            insertInvoice
              .run(`DEMO-INV-${code}-${suffix}`, buyer.id, orderId, at(spec.invoice.date, 6), at(spec.invoice.due, 6), total, paid, status, 'Sample invoice for demo data')
              .lastInsertRowid
          );
          for (const item of lines) insertInvoiceItem.run(invoiceId, item.product.name, item.qty, item.product.price || 0);
          if (paid > 0) {
            insertPayment.run(
              invoiceId,
              buyer.id,
              paid,
              'RTGS',
              at(spec.invoice.paidOn ?? spec.invoice.date + 1, 7),
              `DEMO-RTGS-${code}-${suffix}`,
              `DEMO-RCPT-${code}-${suffix}`
            );
          }
        }
      }

      setSetting(db, seedKey, 'done');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

/**
 * Adds the Private Label department to a database made before it was in CATEGORY_SEED, after the other
 * departments. Once only: if an admin removes or renames it later, it stays that way.
 */
function addPrivateLabelDepartment(db) {
  if (getSetting(db, 'privateLabelDepartment', '') === 'done') return;
  const exists = db.prepare("SELECT 1 FROM categories WHERE parent_id IS NULL AND lower(name) = 'private label'").get();
  if (!exists) {
    const last = db.prepare('SELECT MAX(sort_order) AS m FROM categories WHERE parent_id IS NULL').get().m || 0;
    db.prepare('INSERT INTO categories(name,parent_id,description,sort_order,image_url) VALUES (?,NULL,NULL,?,NULL)').run('Private Label', last + 1);
  }
  setSetting(db, 'privateLabelDepartment', 'done');
}

/**
 * Adds the Private Label subcategories and sample products (PRIVATE_LABEL_PRODUCTS) that are missing, once.
 * Skipped if the department is gone, e.g. an admin removed it.
 */
function addPrivateLabelSamples(db) {
  if (getSetting(db, 'privateLabelSamples', '') === 'v1') return;
  const department = db.prepare("SELECT id FROM categories WHERE parent_id IS NULL AND lower(name) = 'private label' ORDER BY id LIMIT 1").get();
  db.exec('BEGIN');
  try {
    if (department) {
      const departmentId = Number(department.id);
      const children = CATEGORY_SEED.find(([name]) => name === 'Private Label')[2];
      const findChild = db.prepare('SELECT id FROM categories WHERE parent_id = ? AND lower(name) = lower(?) ORDER BY id LIMIT 1');
      const insertChild = db.prepare('INSERT INTO categories(name,parent_id,description,sort_order,image_url) VALUES (?,?,?,?,NULL)');
      const childIds = new Map();
      children.forEach(([name, description], index) => {
        const found = findChild.get(departmentId, name);
        childIds.set(name, found ? Number(found.id) : Number(insertChild.run(name, departmentId, description, index + 1).lastInsertRowid));
      });
      const exists = db.prepare('SELECT 1 FROM products WHERE sku = ?');
      const insertProduct = db.prepare(`
        INSERT INTO products(sku,name,description,category_id,subcategory_id,price,mrp,featured,availability,image_url,pack_size)
        VALUES (?,?,?,?,?,?,?,0,'In Stock',?,?)
      `);
      for (const [sku, name, description, subcategory, price, mrp, packSize, imageUrl] of PRIVATE_LABEL_PRODUCTS) {
        if (!exists.get(sku)) insertProduct.run(sku, name, description, departmentId, childIds.get(subcategory) ?? null, price, mrp, imageUrl, packSize);
      }
    }
    setSetting(db, 'privateLabelSamples', 'v1');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function syncRegistrationStatus(db) {
  db.exec(`
    UPDATE buyers SET registration_status = 'completed'
    WHERE registration_status <> 'completed' AND id IN (SELECT buyer_id FROM users WHERE buyer_id IS NOT NULL)
  `);
  const shared = db.prepare('SELECT buyer_id FROM users WHERE buyer_id IS NOT NULL GROUP BY buyer_id HAVING COUNT(*) > 1').all();
  if (shared.length) {
    console.warn(`Buyers with more than one app account: ${shared.map((row) => row.buyer_id).join(', ')}`);
    return;
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_one_account_per_buyer ON users(buyer_id) WHERE buyer_id IS NOT NULL');
}

// The brands, About us and featured products the Home showed before the Admin Panel managed them, stored once
// so the admin can change them. Promotions and offers keep their order by age until the admin reorders them.
const DEFAULT_BRANDS = [
  ['LOF', 'Legacy of Flavors', 'assets/products/koi/chana-1.webp', 'nutrition-outline'],
  ['CrispeeZ', 'Crispeez Fresh Bake', 'assets/products/koi/makhana-1.webp', 'basket-outline'],
  ['Virasat', 'Goli Soda', 'assets/products/koi/beverage-1.webp', 'pint-outline'],
  ['Indieats', 'Mouth Freshener', 'assets/products/koi/mouth-seven-heaven.webp', 'leaf-outline'],
  ['Spiritual', 'Spiritual', null, 'sparkles-outline'],
  ['Ethnic & Sugar', 'Ethnic & Sugar', 'assets/products/koi/soya-2.webp', 'nutrition-outline'],
  ['Herbal Products', 'Herbal Products', 'assets/products/koi/turmeric.webp', 'flower-outline'],
  ['Pulses & Herbal', 'Pulses & Herbal Products', 'assets/products/koi/pulses-8.webp', 'nutrition-outline'],
  ['Flour', 'Flour', 'assets/products/koi/flour-4.webp', 'leaf-outline'],
  ['Rice', 'Rice', 'assets/products/koi/basmati-rice-1.webp', 'restaurant-outline'],
  ['Jaggery', 'Jaggery', null, 'cube-outline'],
  ['Chutneys & Sauces', 'Chutneys, Sauces & Pastes', null, 'flame-outline'],
  ['Oils', 'Oils', null, 'water-outline'],
  ['Poha & Mamra', 'Poha & Mamra', null, 'restaurant-outline'],
  ['Other Products', 'Other Products', 'assets/products/koi/utensils.webp', 'bag-handle-outline']
];

const DEFAULT_ABOUT = [
  [
    'text',
    'Your Export Partner Since 2005',
    'We are a Government-recognised 2 Star Export House. Ask about any product in our product, or send us a photo of what you need, and our team replies with the price, delivery and availability.',
    null,
    null
  ],
  ['fact', 'Since 2005', 'Serving buyers', null, 'calendar-outline'],
  ['fact', '2 Star', 'AEO T2\nCertified', null, 'ribbon-outline'],
  ['fact', 'Location', 'Delhi · Mumbai · Dubai', null, 'location-outline']
];

function seedContentDefaults(db) {
  if (getSetting(db, 'contentDefaults', '') === 'v1') return;
  db.exec('BEGIN');
  try {
    if (!db.prepare('SELECT 1 FROM brands LIMIT 1').get()) {
      const insert = db.prepare('INSERT INTO brands(name,match_text,logo_url,icon,sort_order) VALUES (?,?,?,?,?)');
      DEFAULT_BRANDS.forEach(([name, match, logo, icon], i) => insert.run(name, match, logo, icon, i + 1));
    }
    if (!db.prepare("SELECT 1 FROM content_blocks WHERE section = 'about' LIMIT 1").get()) {
      const insert = db.prepare("INSERT INTO content_blocks(section,kind,title,body,image_url,icon,sort_order) VALUES ('about',?,?,?,?,?,?)");
      DEFAULT_ABOUT.forEach(([kind, title, body, image, icon], i) => insert.run(kind, title, body, image, icon, i + 1));
    }
    if (getSetting(db, 'aboutHeading', null) == null) setSetting(db, 'aboutHeading', 'Krishna Overseas Inc.');
    if (!db.prepare('SELECT 1 FROM featured_products LIMIT 1').get()) {
      const featured = db.prepare('SELECT id FROM products WHERE featured = 1 ORDER BY id').all();
      const insert = db.prepare('INSERT INTO featured_products(product_id,sort_order) VALUES (?,?)');
      featured.forEach((p, i) => insert.run(p.id, i + 1));
    }
    db.exec('UPDATE campaigns SET sort_order = id WHERE sort_order IS NULL');
    db.exec('UPDATE offers SET sort_order = id WHERE sort_order IS NULL');
    setSetting(db, 'contentDefaults', 'v1');
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function seedDefaultReleases(db) {
  if (db.prepare('SELECT 1 FROM app_releases LIMIT 1').get()) return;
  const crypto = require('crypto');
  const baselineVersion = '1.0.0';
  const baselineCode = 4;
  const now = new Date().toISOString();
  const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const insert = db.prepare(
    `INSERT OR IGNORE INTO app_releases(
      platform, channel, version, version_code, title, release_notes, mandatory,
      package_type, package_size, sha256, status, published_at, created_by, published_by
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  );
  insert.run(
    'web',
    'production',
    baselineVersion,
    baselineCode,
    `KKonnect ${baselineVersion}`,
    '• Current web/PWA baseline release\n• Automatic in-app update checking enabled\n• Service worker caching with preserved user data and sessions',
    0,
    'pwa',
    0,
    hash(`web|production|${baselineVersion}|${baselineCode}|pwa`),
    'published',
    now,
    'system',
    'system'
  );
  insert.run(
    'android',
    'production',
    baselineVersion,
    baselineCode,
    `KKonnect ${baselineVersion}`,
    '• Current Android baseline release (versionCode 3)\n• Secure signed in-app APK updater enabled\n• Existing accounts, settings, and offline data preserved on upgrade',
    0,
    'apk',
    0,
    hash(`android|production|${baselineVersion}|${baselineCode}|apk`),
    'published',
    now,
    'system',
    'system'
  );
}

function getDb() {
  const db = openDb();
  migrate(db);
  if (isProduction()) {
    seedProduction(db);
    if (/^(1|true|yes)$/i.test(String(process.env.SEED_TEST_BUYERS || '').trim())) {
      seedRegistrationTestBuyers(db);
    }
  } else {
    // Testing: demo buyers, staff and records (see the README for the sign-ins).
    seed(db);
    seedRegistrationTestBuyers(db);
    syncCatalogSamples(db);
    addPrivateLabelDepartment(db);
    addPrivateLabelSamples(db);
    seedActiveBuyerDemoData(db);
    seedTradeDemoData(db);
    seedContainerDemoData(db);
  }
  seedContentDefaults(db);
  seedDefaultReleases(db);
  assignProductBrands(db);
  syncRegistrationStatus(db);
  return db;
}

module.exports = {
  getDb,
  assignProductBrands,
  passwordProblem,
  isProduction,
  getSetting,
  setSetting,
  nextSeq,
  dataDir,
  uploadDir,
  dbPath,
  CATEGORY_SEED,
  CATEGORY_BANNERS,
  PRODUCT_SEED,
  PRODUCT_SPEC_SEED
};
