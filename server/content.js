'use strict';
// Admin Panel content: catalog categories, brands, About us, promotions, featured products and exclusive offers.
// Staff manage them here (/api/admin/content/...), and the buyer's Home and catalog read what is switched on
// (/api/content/home, /api/catalog/brands). Everything lives in the database; pictures go to uploads/content.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { assignProductBrands } = require('./db');

/** Icons an admin can give a brand without a logo, or an About us fact. Each one is registered in the app. */
const ICONS = [
  'pricetag-outline', 'storefront-outline', 'ribbon-outline', 'calendar-outline', 'location-outline', 'boat-outline',
  'shield-checkmark-outline', 'checkmark-circle-outline', 'time-outline', 'sparkles-outline', 'gift-outline',
  'flash-outline', 'megaphone-outline', 'stats-chart-outline', 'heart-outline', 'cube-outline', 'bag-handle-outline',
  'basket-outline', 'leaf-outline', 'flower-outline', 'nutrition-outline', 'restaurant-outline', 'pizza-outline',
  'fast-food-outline', 'ice-cream-outline', 'cafe-outline', 'pint-outline', 'water-outline', 'flame-outline',
  'car-outline', 'navigate-outline'
];

const PROMOTION_KINDS = ['seasonal', 'flash', 'clearance', 'festival', 'upcoming'];
const DISCOUNT_TYPES = ['percent', 'flat', 'deal'];
const BLOCK_KINDS = ['text', 'image', 'fact'];
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const pad = (n) => String(n).padStart(2, '0');
/** Today on this server's calendar, YYYY-MM-DD: promotions and offers run from their start day to their end day. */
function localDay(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
const stamp = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const dayOf = (value) => (value ? String(value).slice(0, 10) : null);

/** Live, scheduled, expired or inactive, from the switch and the dates. */
function runStatus(row, today = localDay()) {
  if (!row.active) return 'inactive';
  if (dayOf(row.starts_at) && dayOf(row.starts_at) > today) return 'scheduled';
  if (dayOf(row.ends_at) && dayOf(row.ends_at) < today) return 'expired';
  return 'live';
}

// Categories that buyers see: switched on, and under a department that is switched on too.
const VISIBLE_CATEGORIES = `SELECT c.id FROM categories c LEFT JOIN categories parent ON parent.id = c.parent_id
  WHERE c.active = 1 AND (c.parent_id IS NULL OR parent.active = 1)`;
/**
 * SQL condition: the product (alias p) is in a main category that is switched on. Only main categories
 * are managed (the app and the Admin Panel have no subcategories), so a subcategory's own switch doesn't hide products.
 */
const VISIBLE_PRODUCT = `p.category_id IN (${VISIBLE_CATEGORIES})`;
/** SQL column: the name of the product's (alias p) brand, while that brand is switched on; otherwise null. */
const PRODUCT_BRAND_NAME = '(SELECT b.name FROM brands b WHERE b.id = p.brand_id AND b.active = 1) AS brand_name';

/** Collects field errors while it reads a form; each reader returns the clean value. */
class Form {
  constructor(input) {
    this.input = input || {};
    this.errors = {};
  }

  fail(key, message) {
    if (!this.errors[key]) this.errors[key] = message;
  }

  /** One line of text: spaces collapsed. */
  line(key, label, { required = false, max = 80 } = {}) {
    const value = String(this.input[key] ?? '').replace(/\s+/g, ' ').trim();
    if (required && !value) this.fail(key, `${label} is required.`);
    else if (value.length > max) this.fail(key, `${label} must be ${max} characters or fewer.`);
    return value || null;
  }

  /** Several lines of text: line breaks kept, at most one empty line in a row. */
  text(key, label, { required = false, max = 1000 } = {}) {
    const value = String(this.input[key] ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (required && !value) this.fail(key, `${label} is required.`);
    else if (value.length > max) this.fail(key, `${label} must be ${max} characters or fewer.`);
    return value || null;
  }

  flag(key, fallback = true) {
    const value = this.input[key];
    if (value === undefined || value === null) return fallback ? 1 : 0;
    return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0;
  }

  choice(key, label, options, fallback) {
    const value = this.input[key] == null || this.input[key] === '' ? fallback : String(this.input[key]);
    if (!options.includes(value)) this.fail(key, `Choose a ${label.toLowerCase()}.`);
    return value;
  }

  number(key, label, { required = false, min = 0, max = 1e9 } = {}) {
    const raw = this.input[key];
    if (raw === undefined || raw === null || raw === '') {
      if (required) this.fail(key, `${label} is required.`);
      return null;
    }
    const value = Number(raw);
    if (!Number.isFinite(value)) this.fail(key, `${label} must be a number.`);
    else if (value < min) this.fail(key, `${label} must be ${min} or more.`);
    else if (value > max) this.fail(key, `${label} must be ${max} or less.`);
    return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
  }

  /** A picture: one that ships with the app (assets/...), one uploaded here (/uploads/...), or a web address. */
  image(key, label, { required = false } = {}) {
    const value = String(this.input[key] ?? '').trim();
    if (!value) {
      if (required) this.fail(key, `${label} is required.`);
      return null;
    }
    const local = /^(assets\/|\/uploads\/)[\w\-./]+$/.test(value) && !value.includes('..');
    let web = false;
    try {
      web = ['https:', 'http:'].includes(new URL(value).protocol);
    } catch {
      web = false;
    }
    if (!local && !web) this.fail(key, `Upload a picture for the ${label.toLowerCase()}.`);
    if (value.length > 500) this.fail(key, `${label} address is too long.`);
    return value;
  }

  /** Where a button or card goes: a page of the app (/tabs/catalog) or a web address (https://...). */
  link(key, label) {
    const value = String(this.input[key] ?? '').trim();
    if (!value) return null;
    if (value.length > 300) {
      this.fail(key, `${label} must be 300 characters or fewer.`);
      return value;
    }
    const page = value.replace(/^#(?=\/)/, '');
    if (/^\/(?!\/)/.test(page)) {
      if (/[\s<>"'`\\]/.test(page)) this.fail(key, `${label} can't contain spaces or quotes.`);
      return page;
    }
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
    } catch {
      // fall through to the message
    }
    this.fail(key, `${label}: use a page of the app such as /tabs/catalog, or a web address starting with https://`);
    return value;
  }

  /** A day, YYYY-MM-DD. */
  day(key, label, { required = true } = {}) {
    const value = String(this.input[key] ?? '').trim().slice(0, 10);
    if (!value) {
      if (required) this.fail(key, `${label} is required.`);
      return null;
    }
    const date = new Date(`${value}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      this.fail(key, `${label} is not a valid date.`);
    }
    return value;
  }

  /** The two days of a run: the end on or after the start. */
  period(startKey, endKey) {
    const start = this.day(startKey, 'Start date');
    const end = this.day(endKey, 'End date');
    if (start && end && !this.errors[startKey] && !this.errors[endKey] && end < start) {
      this.fail(endKey, 'The end date must be on or after the start date.');
    }
    return { starts_at: start ? `${start} 00:00:00` : null, ends_at: end ? `${end} 23:59:59` : null };
  }

  get ok() {
    return Object.keys(this.errors).length === 0;
  }
}

class HttpError extends Error {
  constructor(status, message, errors) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

function registerContentRoutes({ app, db, authRequired, hasPerm, multer, imageKind, uploadDir, offersFor, logActivity, getSetting, setSetting }) {
  const CONTENT_DIR = path.join(uploadDir, 'content');
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: IMAGE_MAX_BYTES, files: 1 } });
  const nextOrder = (table, where = '1 = 1', params = []) =>
    (db.prepare(`SELECT MAX(sort_order) AS m FROM ${table} WHERE ${where}`).get(...params).m || 0) + 1;

  /** Removes an uploaded picture that nothing uses any more. Pictures that ship with the app are never touched. */
  function releaseUpload(url) {
    if (!url || !String(url).startsWith('/uploads/content/')) return;
    const used = [
      'SELECT 1 FROM categories WHERE image_url = ?',
      'SELECT 1 FROM brands WHERE logo_url = ?',
      'SELECT 1 FROM content_blocks WHERE image_url = ?',
      'SELECT 1 FROM campaigns WHERE image_url = ?',
      'SELECT 1 FROM offers WHERE image_url = ?',
      'SELECT 1 FROM products WHERE image_url = ?'
    ].some((sql) => db.prepare(sql).get(url));
    if (used) return;
    const name = path.basename(url);
    try {
      fs.unlinkSync(path.join(CONTENT_DIR, name));
    } catch {
      // Already gone.
    }
  }

  // ---------------------------------------------------------------- the six kinds of content

  // A brand's products are those whose brand_id is the brand (assignProductBrands, from the names).
  const brandProducts = db.prepare(`SELECT COUNT(*) AS c FROM products p WHERE p.brand_id = ? AND ${VISIBLE_PRODUCT}`);
  const brandDepartments = db.prepare(
    `SELECT d.name FROM products p JOIN categories d ON d.id = p.category_id WHERE p.brand_id = ? AND ${VISIBLE_PRODUCT}
     GROUP BY d.id ORDER BY d.sort_order IS NULL, d.sort_order, d.name`
  );
  const like = (text) => `%${String(text).replace(/[%_]/g, '')}%`;

  const resources = {
    // The main categories only, as in the app: the left rail of the catalog and Home › Categories.
    // Older subcategory rows stay in the database as product labels (icons), but are not managed here.
    categories: {
      perm: 'catalog',
      noun: 'category',
      table: 'categories',
      groupOf: () => null,
      list: () =>
        db
          .prepare(
            `SELECT c.*,
               (SELECT COUNT(*) FROM products x WHERE x.category_id = c.id
                  OR x.subcategory_id IN (SELECT s.id FROM categories s WHERE s.parent_id = c.id)) AS product_count
             FROM categories c WHERE c.parent_id IS NULL
             ORDER BY c.sort_order IS NULL, c.sort_order, c.name`
          )
          .all(),
      get: (id) => db.prepare('SELECT * FROM categories WHERE id = ? AND parent_id IS NULL').get(id),
      toApi: (r) => ({
        id: r.id,
        name: r.name,
        description: r.description || '',
        imageUrl: r.image_url || '',
        active: !!r.active,
        sortOrder: r.sort_order,
        productCount: r.product_count ?? null
      }),
      read(form, existing) {
        const values = {
          name: form.line('name', 'Name', { required: true, max: 60 }),
          description: form.text('description', 'Description', { max: 300 }),
          image_url: form.image('imageUrl', 'Image'),
          active: form.flag('active')
        };
        if (values.name) {
          const twin = db
            .prepare('SELECT id FROM categories WHERE lower(name) = lower(?) AND parent_id IS NULL AND id IS NOT ?')
            .get(values.name, existing?.id ?? null);
          if (twin) form.fail('name', 'A category with this name already exists.');
        }
        return values;
      },
      insert(v) {
        const order = nextOrder('categories', 'parent_id IS NULL', []);
        return db
          .prepare('INSERT INTO categories(name,parent_id,description,image_url,active,sort_order) VALUES (?,NULL,?,?,?,?)')
          .run(v.name, v.description, v.image_url, v.active, order).lastInsertRowid;
      },
      update(id, v) {
        db.prepare('UPDATE categories SET name=?, description=?, image_url=?, active=? WHERE id=?').run(v.name, v.description, v.image_url, v.active, id);
      },
      blockDelete(row) {
        const products = db
          .prepare(
            `SELECT COUNT(*) AS c FROM products WHERE category_id = ?
               OR subcategory_id IN (SELECT id FROM categories WHERE id = ? OR parent_id = ?)`
          )
          .get(row.id, row.id, row.id).c;
        if (products) return `${products} product${products === 1 ? ' is' : 's are'} in ${row.name}. Move them to another category first, or switch the category off instead.`;
        return null;
      },
      // Its old subcategory rows go with it (they hold no products, as blockDelete checked).
      remove(row) {
        row.childImages = db.prepare('SELECT image_url FROM categories WHERE parent_id = ?').all(row.id).map((c) => c.image_url);
        db.prepare('DELETE FROM categories WHERE parent_id = ?').run(row.id);
        db.prepare('DELETE FROM categories WHERE id = ?').run(row.id);
      },
      images: (row) => [row.image_url, ...(row.childImages || [])]
    },

    brands: {
      perm: 'catalog',
      noun: 'brand',
      table: 'brands',
      groupOf: () => null,
      list: () => db.prepare('SELECT * FROM brands ORDER BY sort_order IS NULL, sort_order, name').all(),
      get: (id) => db.prepare('SELECT * FROM brands WHERE id = ?').get(id),
      toApi: (r) => ({
        id: r.id,
        name: r.name,
        matchText: r.match_text,
        description: r.description || '',
        logoUrl: r.logo_url || '',
        icon: r.icon || 'pricetag-outline',
        active: !!r.active,
        sortOrder: r.sort_order,
        productCount: brandProducts.get(r.id).c,
        // The categories it shows in, as in the app: those of its products.
        departments: brandDepartments.all(r.id).map((d) => d.name)
      }),
      // The category tabs above the list: the main categories buyers see, in their order.
      extra: () => ({
        categories: db
          .prepare('SELECT name FROM categories WHERE parent_id IS NULL AND active = 1 ORDER BY sort_order IS NULL, sort_order, name')
          .all()
          .map((c) => c.name)
      }),
      read(form, existing) {
        const values = {
          name: form.line('name', 'Brand name', { required: true, max: 40 }),
          match_text: form.line('matchText', 'Product names contain', { max: 60 }),
          description: form.text('description', 'Description', { max: 300 }),
          logo_url: form.image('logoUrl', 'Logo'),
          icon: form.choice('icon', 'Icon', ICONS, 'pricetag-outline'),
          active: form.flag('active')
        };
        values.match_text = values.match_text || values.name;
        if (values.name && db.prepare('SELECT 1 FROM brands WHERE lower(name) = lower(?) AND id IS NOT ?').get(values.name, existing?.id ?? null)) {
          form.fail('name', 'A brand with this name already exists.');
        }
        return values;
      },
      // Each change to the brands can move products between brands: give every product its brand again.
      insert(v) {
        const id = db
          .prepare('INSERT INTO brands(name,match_text,description,logo_url,icon,active,sort_order) VALUES (?,?,?,?,?,?,?)')
          .run(v.name, v.match_text, v.description, v.logo_url, v.icon, v.active, nextOrder('brands')).lastInsertRowid;
        assignProductBrands(db);
        return id;
      },
      update(id, v) {
        db.prepare('UPDATE brands SET name=?, match_text=?, description=?, logo_url=?, icon=?, active=?, updated_at=? WHERE id=?').run(
          v.name, v.match_text, v.description, v.logo_url, v.icon, v.active, stamp(), id
        );
        assignProductBrands(db);
      },
      remove(row) {
        db.prepare('DELETE FROM brands WHERE id = ?').run(row.id);
        assignProductBrands(db);
      },
      images: (row) => [row.logo_url]
    },

    about: {
      perm: 'content',
      noun: 'content block',
      table: 'content_blocks',
      groupOf: () => null,
      list: () => db.prepare("SELECT * FROM content_blocks WHERE section = 'about' ORDER BY sort_order IS NULL, sort_order, id").all(),
      get: (id) => db.prepare("SELECT * FROM content_blocks WHERE id = ? AND section = 'about'").get(id),
      toApi: (r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title || '',
        body: r.body || '',
        imageUrl: r.image_url || '',
        icon: r.icon || '',
        active: !!r.active,
        sortOrder: r.sort_order
      }),
      read(form) {
        const kind = form.choice('kind', 'Block type', BLOCK_KINDS, 'text');
        const values = { kind, title: null, body: null, image_url: null, icon: null, active: form.flag('active') };
        if (kind === 'text') {
          values.title = form.line('title', 'Heading', { max: 80 });
          values.body = form.text('body', 'Text', { required: true, max: 1200 });
        } else if (kind === 'image') {
          values.image_url = form.image('imageUrl', 'Photo', { required: false });
          values.title = form.line('title', 'Description of the photo', { max: 120 });
        } else if (kind === 'fact') {
          values.title = form.line('title', 'Highlight', { required: true, max: 24 });
          values.body = form.line('body', 'Small text', { max: 40 });
          values.icon = form.choice('icon', 'Icon', ICONS, 'checkmark-circle-outline');
        }
        return values;
      },
      insert: (v) =>
        db
          .prepare("INSERT INTO content_blocks(section,kind,title,body,image_url,icon,active,sort_order) VALUES ('about',?,?,?,?,?,?,?)")
          .run(v.kind, v.title, v.body, v.image_url, v.icon, v.active, nextOrder('content_blocks', "section = 'about'")).lastInsertRowid,
      update: (id, v) =>
        db
          .prepare('UPDATE content_blocks SET kind=?, title=?, body=?, image_url=?, icon=?, active=?, updated_at=? WHERE id=?')
          .run(v.kind, v.title, v.body, v.image_url, v.icon, v.active, stamp(), id),
      remove: (row) => db.prepare('DELETE FROM content_blocks WHERE id = ?').run(row.id),
      images: (row) => [row.image_url]
    },

    promotions: {
      perm: 'sales',
      noun: 'promotion',
      table: 'campaigns',
      groupOf: () => null,
      list: () => db.prepare('SELECT * FROM campaigns ORDER BY sort_order IS NULL, sort_order, id').all(),
      get: (id) => db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id),
      toApi: (r) => ({
        id: r.id,
        title: r.title,
        description: r.subtitle || '',
        kind: r.kind,
        imageUrl: r.image_url || '',
        buttonText: r.button_text || '',
        linkUrl: r.link_url || '',
        startDate: dayOf(r.starts_at),
        endDate: dayOf(r.ends_at),
        active: !!r.active,
        status: runStatus(r),
        sortOrder: r.sort_order
      }),
      read(form) {
        return {
          title: form.line('title', 'Title', { required: true, max: 80 }),
          subtitle: form.text('description', 'Description', { max: 160 }),
          kind: form.choice('kind', 'Type', PROMOTION_KINDS, 'seasonal'),
          image_url: form.image('imageUrl', 'Image'),
          button_text: form.line('buttonText', 'Button text', { max: 24 }),
          link_url: form.link('linkUrl', 'Link'),
          ...form.period('startDate', 'endDate'),
          active: form.flag('active')
        };
      },
      insert: (v) =>
        db
          .prepare(
            `INSERT INTO campaigns(title,subtitle,banner,kind,starts_at,ends_at,active,featured,image_url,button_text,link_url,sort_order)
             VALUES (?,?,?,?,?,?,?,0,?,?,?,?)`
          )
          .run(v.title, v.subtitle || '', 'admin', v.kind, v.starts_at, v.ends_at, v.active, v.image_url, v.button_text, v.link_url, nextOrder('campaigns')).lastInsertRowid,
      update: (id, v) =>
        db
          .prepare('UPDATE campaigns SET title=?, subtitle=?, kind=?, starts_at=?, ends_at=?, active=?, image_url=?, button_text=?, link_url=? WHERE id=?')
          .run(v.title, v.subtitle || '', v.kind, v.starts_at, v.ends_at, v.active, v.image_url, v.button_text, v.link_url, id),
      remove(row) {
        db.prepare('DELETE FROM campaign_products WHERE campaign_id = ?').run(row.id);
        db.prepare('DELETE FROM campaigns WHERE id = ?').run(row.id);
      },
      images: (row) => [row.image_url]
    },

    featured: {
      perm: 'catalog',
      noun: 'featured product',
      table: 'featured_products',
      key: 'product_id',
      groupOf: () => null,
      list: () =>
        db
          .prepare(
            `SELECT f.product_id AS id, f.active, f.show_price, f.sort_order, p.name, p.sku, p.description, p.price, p.mrp,
               p.pack_size, p.image_url, p.availability, d.name AS category_name
             FROM featured_products f JOIN products p ON p.id = f.product_id LEFT JOIN categories d ON d.id = p.category_id
             ORDER BY f.sort_order IS NULL, f.sort_order, p.name`
          )
          .all(),
      get: (id) =>
        db
          .prepare(
            `SELECT f.product_id AS id, f.active, f.show_price, f.sort_order, p.name, p.sku, p.description, p.price, p.mrp,
               p.pack_size, p.image_url, p.availability, d.name AS category_name
             FROM featured_products f JOIN products p ON p.id = f.product_id LEFT JOIN categories d ON d.id = p.category_id
             WHERE f.product_id = ?`
          )
          .get(id),
      toApi: (r) => ({
        id: r.id,
        productId: r.id,
        name: r.name,
        sku: r.sku,
        description: r.description || '',
        price: r.price ?? null,
        mrp: r.mrp ?? null,
        packSize: r.pack_size || '',
        imageUrl: r.image_url || '',
        categoryName: r.category_name || null,
        availability: r.availability || '',
        showPrice: !!r.show_price,
        active: !!r.active,
        sortOrder: r.sort_order
      }),
      read(form, existing) {
        if (!existing) {
          // Adding: only which product. Its details are edited afterwards, like any featured product.
          const productId = Number(form.input.productId);
          const product = Number.isInteger(productId) ? db.prepare('SELECT id FROM products WHERE id = ?').get(productId) : null;
          if (!product) form.fail('productId', 'Choose a product from the catalog.');
          else if (db.prepare('SELECT 1 FROM featured_products WHERE product_id = ?').get(productId)) {
            form.fail('productId', 'This product is already featured.');
          }
          return { product_id: productId, active: form.flag('active'), show_price: form.flag('showPrice', false) };
        }
        const values = {
          name: form.line('name', 'Product name', { required: true, max: 120 }),
          description: form.text('description', 'Description', { max: 1500 }),
          price: form.number('price', 'Price', { max: 10000000 }),
          mrp: form.number('mrp', 'MRP', { max: 10000000 }),
          pack_size: form.line('packSize', 'Pack size', { max: 60 }),
          image_url: form.image('imageUrl', 'Product image'),
          active: form.flag('active'),
          show_price: form.flag('showPrice', false)
        };
        if (values.price != null && values.mrp != null && values.mrp < values.price) form.fail('mrp', 'MRP must not be below the price.');
        if (values.show_price && !values.price) form.fail('price', 'Add a price to show it on Home.');
        return values;
      },
      insert(v) {
        db.prepare('INSERT INTO featured_products(product_id,active,show_price,sort_order) VALUES (?,?,?,?)').run(
          v.product_id, v.active, v.show_price, nextOrder('featured_products')
        );
        db.prepare('UPDATE products SET featured = ? WHERE id = ?').run(v.active, v.product_id);
        return v.product_id;
      },
      update(id, v) {
        // The product itself changes, so the catalog and its page show the same name, picture and details.
        db.prepare('UPDATE products SET name=?, description=?, price=?, mrp=?, pack_size=?, image_url=?, featured=? WHERE id=?').run(
          v.name, v.description || '', v.price, v.mrp, v.pack_size, v.image_url, v.active, id
        );
        db.prepare('UPDATE featured_products SET active=?, show_price=? WHERE product_id=?').run(v.active, v.show_price, id);
      },
      remove(row) {
        db.prepare('DELETE FROM featured_products WHERE product_id = ?').run(row.id);
        db.prepare('UPDATE products SET featured = 0 WHERE id = ?').run(row.id);
      },
      // A replaced product picture goes once nothing uses it; the product keeps its picture when it stops being featured.
      images: (row) => [row.image_url]
    },

    offers: {
      perm: 'offers',
      noun: 'offer',
      table: 'offers',
      groupOf: () => null,
      list: () => db.prepare('SELECT * FROM offers ORDER BY sort_order IS NULL, sort_order, id').all(),
      get: (id) => db.prepare('SELECT * FROM offers WHERE id = ?').get(id),
      toApi: (r) => ({
        id: r.id,
        title: r.title,
        description: r.description || '',
        discountType: r.discount_type,
        discountValue: r.discount_value,
        couponCode: r.coupon_code || '',
        imageUrl: r.image_url || '',
        buttonText: r.button_text || '',
        linkUrl: r.link_url || '',
        startDate: dayOf(r.starts_at),
        endDate: dayOf(r.ends_at),
        active: !!r.active,
        status: runStatus(r),
        audience: r.audience === 'group' ? `Group: ${r.group_name || '—'}` : r.audience === 'buyer' ? 'Selected buyers' : 'All buyers',
        sortOrder: r.sort_order
      }),
      read(form) {
        const values = {
          title: form.line('title', 'Title', { required: true, max: 80 }),
          description: form.text('description', 'Description', { required: true, max: 300 }),
          discount_type: form.choice('discountType', 'Discount type', DISCOUNT_TYPES, 'percent'),
          discount_value: 0,
          coupon_code: form.line('couponCode', 'Coupon code', { max: 20 }),
          image_url: form.image('imageUrl', 'Banner'),
          button_text: form.line('buttonText', 'Button text', { max: 24 }),
          link_url: form.link('linkUrl', 'Link'),
          ...form.period('startDate', 'endDate'),
          active: form.flag('active')
        };
        if (values.discount_type === 'percent') values.discount_value = form.number('discountValue', 'Discount', { required: true, min: 1, max: 100 }) ?? 0;
        else if (values.discount_type === 'flat') values.discount_value = form.number('discountValue', 'Discount', { required: true, min: 1 }) ?? 0;
        if (values.coupon_code) {
          values.coupon_code = values.coupon_code.toUpperCase();
          if (!/^[A-Z0-9-]+$/.test(values.coupon_code)) form.fail('couponCode', 'Use letters, numbers and dashes only.');
        }
        return values;
      },
      insert: (v) =>
        db
          .prepare(
            `INSERT INTO offers(title,description,discount_type,discount_value,coupon_code,terms,starts_at,ends_at,active,audience,image_url,button_text,link_url,sort_order)
             VALUES (?,?,?,?,?,'',?,?,?,'all',?,?,?,?)`
          )
          .run(v.title, v.description, v.discount_type, v.discount_value, v.coupon_code, v.starts_at, v.ends_at, v.active, v.image_url, v.button_text, v.link_url, nextOrder('offers')).lastInsertRowid,
      update: (id, v) =>
        db
          .prepare(
            'UPDATE offers SET title=?, description=?, discount_type=?, discount_value=?, coupon_code=?, starts_at=?, ends_at=?, active=?, image_url=?, button_text=?, link_url=? WHERE id=?'
          )
          .run(v.title, v.description, v.discount_type, v.discount_value, v.coupon_code, v.starts_at, v.ends_at, v.active, v.image_url, v.button_text, v.link_url, id),
      remove(row) {
        db.prepare('DELETE FROM offer_buyers WHERE offer_id = ?').run(row.id);
        db.prepare('DELETE FROM offers WHERE id = ?').run(row.id);
      },
      images: (row) => [row.image_url]
    }
  };

  // ---------------------------------------------------------------- what buyers see

  function publicBrands() {
    return db
      .prepare('SELECT * FROM brands WHERE active = 1 ORDER BY sort_order IS NULL, sort_order, name')
      .all()
      .map((r) => ({
        id: r.id,
        name: r.name,
        matchText: r.match_text,
        description: r.description || '',
        logoUrl: r.logo_url || null,
        icon: r.icon || 'pricetag-outline',
        departments: brandDepartments.all(r.id).map((d) => d.name),
        productCount: brandProducts.get(r.id).c
      }));
  }

  const promotionApi = (r) => ({
    id: r.id,
    title: r.title,
    description: r.subtitle || '',
    kind: r.kind,
    imageUrl: r.image_url || null,
    buttonText: r.button_text || null,
    linkUrl: r.link_url || null,
    startsAt: r.starts_at,
    endsAt: r.ends_at
  });

  const offerApi = (r) => ({
    id: r.id,
    title: r.title,
    description: r.description || '',
    discountType: r.discount_type,
    discountValue: r.discount_value,
    couponCode: r.coupon_code || null,
    imageUrl: r.image_url || null,
    buttonText: r.button_text || null,
    linkUrl: r.link_url || null,
    startsAt: r.starts_at,
    endsAt: r.ends_at
  });

  const aboutContent = () => ({
    heading: getSetting(db, 'aboutHeading', ''),
    blocks: resources.about.list().filter((b) => b.active).map(resources.about.toApi)
  });

  function homeContent(user) {
    const today = localDay();
    const live = (r) => runStatus(r, today) === 'live';
    return {
      about: aboutContent(),
      brands: publicBrands(),
      promotions: resources.promotions.list().filter(live).map(promotionApi),
      featured: db
        .prepare(
          `SELECT p.id, p.name, p.sku, p.description, p.price, p.mrp, p.pack_size, p.image_url, p.availability, p.category_id,
             p.subcategory_id, f.show_price
           FROM featured_products f JOIN products p ON p.id = f.product_id
           WHERE f.active = 1 AND ${VISIBLE_PRODUCT}
           ORDER BY f.sort_order IS NULL, f.sort_order, p.name`
        )
        .all()
        .map((p) => ({ ...p, show_price: !!p.show_price })),
      offers: offersFor(user).map(offerApi)
    };
  }

  app.get('/api/catalog/brands', (_req, res) => res.json({ items: publicBrands() }));
  app.get('/api/content/home', authRequired(db), (req, res) => res.json(homeContent(req.user)));

  // Guest access: read-only, without signing in. Never prices, offers or anything about a buyer.
  const PUBLIC_PRODUCT = `p.id, p.name, p.sku, p.description, p.pack_size, p.image_url, p.availability, p.category_id,
    p.subcategory_id, d.name AS category_name, s.name AS subcategory_name, p.brand_id, ${PRODUCT_BRAND_NAME}`;
  const PUBLIC_CATEGORIES = 'LEFT JOIN categories d ON d.id = p.category_id LEFT JOIN categories s ON s.id = p.subcategory_id';

  app.get('/api/public/home', (_req, res) => {
    const today = localDay();
    res.json({
      about: aboutContent(),
      // The Promotions carousel, as on the buyer's Home: the ones switched on and within their dates.
      promotions: resources.promotions.list().filter((r) => runStatus(r, today) === 'live').map(promotionApi),
      featured: db
        .prepare(
          `SELECT ${PUBLIC_PRODUCT} FROM featured_products f JOIN products p ON p.id = f.product_id ${PUBLIC_CATEGORIES}
           WHERE f.active = 1 AND ${VISIBLE_PRODUCT}
           ORDER BY f.sort_order IS NULL, f.sort_order, p.name`
        )
        .all()
    });
  });

  app.get('/api/public/products/:id', (req, res) => {
    const id = Number(req.params.id);
    const product = Number.isInteger(id)
      ? db.prepare(`SELECT ${PUBLIC_PRODUCT} FROM products p ${PUBLIC_CATEGORIES} WHERE p.id = ? AND ${VISIBLE_PRODUCT}`).get(id)
      : null;
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const specs = db.prepare('SELECT id, spec_key, spec_value FROM product_specs WHERE product_id = ? ORDER BY id').all(id);
    res.json({ product, specs });
  });

  // ---------------------------------------------------------------- Admin Panel

  const staffOnly = (req, res, perms) => {
    const allowed = req.user && req.user.role !== 'buyer' && perms.some((perm) => hasPerm(req.user.role, perm));
    if (!allowed) res.status(403).json({ error: 'You do not have permission for this section' });
    return allowed;
  };
  const resourceFor = (req, res) => {
    const resource = resources[req.params.resource];
    if (!resource) {
      res.status(404).json({ error: 'Unknown section' });
      return null;
    }
    return staffOnly(req, res, [resource.perm]) ? resource : null;
  };
  const send = (res, fn) => {
    try {
      fn();
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, errors: err.errors });
      throw err;
    }
  };
  const transaction = (fn) => {
    db.exec('BEGIN');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };
  const validate = (resource, body, existing) => {
    // Editing: what the form leaves out keeps its current value.
    const input = existing ? { ...resource.toApi(existing), ...(body || {}) } : body || {};
    const form = new Form(input);
    const values = resource.read(form, existing);
    if (!form.ok) throw new HttpError(400, 'Please correct the highlighted fields.', form.errors);
    return values;
  };

  app.get('/api/admin/content/summary', authRequired(db), (req, res) => {
    if (!staffOnly(req, res, ['dashboard'])) return;
    const today = localDay();
    const count = (sql) => db.prepare(sql).get().c;
    const runs = (table) => {
      const rows = db.prepare(`SELECT active, starts_at, ends_at FROM ${table}`).all();
      const by = { live: 0, scheduled: 0, expired: 0, inactive: 0 };
      for (const r of rows) by[runStatus(r, today)] += 1;
      return { total: rows.length, ...by };
    };
    res.json({
      categories: {
        // Main categories only, as Admin Panel › Categories lists them.
        total: count('SELECT COUNT(*) AS c FROM categories WHERE parent_id IS NULL'),
        departments: count('SELECT COUNT(*) AS c FROM categories WHERE parent_id IS NULL'),
        active: count('SELECT COUNT(*) AS c FROM categories WHERE parent_id IS NULL AND active = 1')
      },
      brands: { total: count('SELECT COUNT(*) AS c FROM brands'), active: count('SELECT COUNT(*) AS c FROM brands WHERE active = 1') },
      about: {
        total: count("SELECT COUNT(*) AS c FROM content_blocks WHERE section = 'about'"),
        active: count("SELECT COUNT(*) AS c FROM content_blocks WHERE section = 'about' AND active = 1"),
        heading: getSetting(db, 'aboutHeading', '')
      },
      promotions: runs('campaigns'),
      featured: {
        total: count('SELECT COUNT(*) AS c FROM featured_products'),
        active: count('SELECT COUNT(*) AS c FROM featured_products WHERE active = 1')
      },
      offers: runs('offers'),
      allowed: Object.fromEntries(Object.entries(resources).map(([key, r]) => [key, hasPerm(req.user.role, r.perm)]))
    });
  });

  // A picture for any section: JPEG, PNG or WebP up to 5 MB, checked by its bytes. It is kept once a section uses it.
  app.post('/api/admin/content/upload', authRequired(db), (req, res) => {
    if (!staffOnly(req, res, ['catalog', 'sales', 'offers', 'content'])) return;
    upload.single('image')(req, res, (err) => {
      if (err) {
        const tooBig = err.code === 'LIMIT_FILE_SIZE';
        return res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'The picture must be 5 MB or smaller.' : 'Could not read the picture.' });
      }
      if (!req.file) return res.status(400).json({ error: 'Choose a picture.' });
      const kind = imageKind(req.file.buffer);
      if (!kind) return res.status(400).json({ error: 'The picture must be a JPEG, PNG or WebP image.' });
      const name = `c-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${kind}`;
      fs.writeFileSync(path.join(CONTENT_DIR, name), req.file.buffer);
      res.json({ url: `/uploads/content/${name}` });
    });
  });

  // Products to feature: matching the search, not featured yet.
  app.get('/api/admin/content/featured/products', authRequired(db), (req, res) => {
    if (!staffOnly(req, res, ['catalog'])) return;
    const q = like(String(req.query.q || '').trim().slice(0, 60));
    const items = db
      .prepare(
        `SELECT p.id, p.name, p.sku, p.image_url, p.price, d.name AS category_name FROM products p
         LEFT JOIN categories d ON d.id = p.category_id
         WHERE (p.name LIKE ? OR p.sku LIKE ?) AND p.id NOT IN (SELECT product_id FROM featured_products)
         ORDER BY p.name LIMIT 20`
      )
      .all(q, q)
      .map((p) => ({ id: p.id, name: p.name, sku: p.sku, imageUrl: p.image_url || '', price: p.price, categoryName: p.category_name }));
    res.json({ items });
  });

  app.put('/api/admin/content/about/settings', authRequired(db), (req, res) => {
    if (!staffOnly(req, res, ['content'])) return;
    const form = new Form(req.body);
    const heading = form.line('heading', 'Section heading', { required: true, max: 80 });
    if (!form.ok) return res.status(400).json({ error: 'Please correct the highlighted fields.', errors: form.errors });
    setSetting(db, 'aboutHeading', heading);
    logActivity(req.user.email, 'content_about_heading', heading);
    res.json({ heading });
  });

  app.get('/api/admin/content/:resource', authRequired(db), (req, res) => {
    const resource = resourceFor(req, res);
    if (!resource) return;
    const items = resource.list().map(resource.toApi);
    res.json(
      req.params.resource === 'about'
        ? { items, heading: getSetting(db, 'aboutHeading', ''), icons: ICONS }
        : { items, icons: ICONS, ...(resource.extra?.() ?? {}) }
    );
  });

  app.post('/api/admin/content/:resource', authRequired(db), (req, res) => {
    const resource = resourceFor(req, res);
    if (!resource) return;
    send(res, () => {
      const values = validate(resource, req.body, null);
      const id = transaction(() => Number(resource.insert(values)));
      logActivity(req.user.email, `content_${req.params.resource}_added`, `${resource.noun} #${id}`);
      res.status(201).json({ item: resource.toApi(resource.list().find((r) => r.id === id) || resource.get(id)) });
    });
  });

  app.patch('/api/admin/content/:resource/:id', authRequired(db), (req, res) => {
    const resource = resourceFor(req, res);
    if (!resource) return;
    const existing = resource.get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: `This ${resource.noun} no longer exists.` });
    send(res, () => {
      const values = validate(resource, req.body, existing);
      transaction(() => resource.update(existing.id, values, existing));
      const updated = resource.get(existing.id);
      for (const old of resource.images(existing)) if (!resource.images(updated).includes(old)) releaseUpload(old);
      logActivity(req.user.email, `content_${req.params.resource}_updated`, `${resource.noun} #${existing.id}`);
      res.json({ item: resource.toApi(resource.list().find((r) => r.id === existing.id) || updated) });
    });
  });

  app.delete('/api/admin/content/:resource/:id', authRequired(db), (req, res) => {
    const resource = resourceFor(req, res);
    if (!resource) return;
    const existing = resource.get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: `This ${resource.noun} no longer exists.` });
    const blocked = resource.blockDelete?.(existing);
    if (blocked) return res.status(409).json({ error: blocked });
    transaction(() => resource.remove(existing));
    for (const old of resource.images(existing)) releaseUpload(old);
    logActivity(req.user.email, `content_${req.params.resource}_deleted`, `${resource.noun} #${existing.id}`);
    res.json({ ok: true });
  });

  // The new order of a list.
  app.put('/api/admin/content/:resource/order', authRequired(db), (req, res) => {
    const resource = resourceFor(req, res);
    if (!resource) return;
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
    if (!ids.length || ids.some((id) => !Number.isInteger(id)) || new Set(ids).size !== ids.length) {
      return res.status(400).json({ error: 'Send the items in their new order.' });
    }
    const rows = ids.map((id) => resource.get(id));
    if (rows.some((r) => !r)) return res.status(404).json({ error: 'Some of these items no longer exist. Reload the page.' });
    const group = resource.groupOf(rows[0]);
    if (rows.some((r) => resource.groupOf(r) !== group)) return res.status(400).json({ error: 'Items can only be reordered within the same list.' });
    const key = resource.key || 'id';
    transaction(() => {
      const set = db.prepare(`UPDATE ${resource.table} SET sort_order = ? WHERE ${key} = ?`);
      ids.forEach((id, i) => set.run(i + 1, id));
    });
    res.json({ items: resource.list().map(resource.toApi) });
  });

  return { localDay, runStatus, VISIBLE_PRODUCT, VISIBLE_CATEGORIES };
}

module.exports = { registerContentRoutes, localDay, runStatus, VISIBLE_PRODUCT, VISIBLE_CATEGORIES, PRODUCT_BRAND_NAME, ICONS };
