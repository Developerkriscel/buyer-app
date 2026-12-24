import type { ContentResource } from '../../core/api.service';
import { categoryIcon, categoryTone } from '../../core/category-icons';

/** A form's values while it is edited, by field key (the API's names). */
export type Draft = Record<string, any>;

export type FieldType = 'line' | 'text' | 'image' | 'date' | 'select' | 'number' | 'toggle' | 'icon' | 'link';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  max?: number;
  min?: number;
  hint?: string;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  /** Shown only when this is true for the form (an About block's fields depend on its type). */
  when?: (draft: Draft) => boolean;
  /** Half the width on wide screens, beside the next half field. */
  half?: boolean;
}

export interface SectionDef {
  key: ContentResource;
  /** The path under /admin. */
  path: string;
  /** The staff permission it needs (server/auth.js ROLE_PERMS). */
  perm: string;
  title: string;
  singular: string;
  intro: string;
  icon: string;
  addLabel: string;
  fields: FieldDef[];
  defaults: () => Draft;
  /** The picture or icon at the start of a row. */
  thumb: (item: Draft) => { image?: string | null; icon?: string; tone?: string };
  name: (item: Draft) => string;
  detail: (item: Draft) => string;
  /** The preview beside the form. */
  preview: 'category' | 'brand' | 'about' | 'promotion' | 'product' | 'offer';
  /** Status from dates as well as the switch. */
  runs?: boolean;
  searchable?: boolean;
  /** Where buyers see it, for the dashboard and the page's intro. */
  where: string;
}

/** Pages of the app an admin can point a button or card at. */
export const APP_PAGES = [
  { value: '/tabs/catalog', label: 'Product' },
  { value: '/offers', label: 'Offers' },
  { value: '/sales', label: 'Sales' },
  { value: '/enquiries', label: 'Enquiries' },
  { value: '/enquire', label: 'Send an enquiry' },
  { value: '/containers', label: 'Containers' },
  { value: '/orders', label: 'Orders' },
  { value: '/invoices', label: 'Invoices' },
  { value: '/help', label: 'Help & support' }
];

const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const inDays = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const dayLabel = (value?: string | null) => {
  if (!value) return '';
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
const period = (item: Draft) => `${dayLabel(item['startDate'])} – ${dayLabel(item['endDate'])}`;
const linkHint = (fallback: string) =>
  `A page of the app such as /tabs/catalog, or a web address starting with https://. Left empty, it opens ${fallback}.`;

const PROMOTION_KINDS = [
  { value: 'seasonal', label: 'Seasonal sale' },
  { value: 'flash', label: 'Flash sale' },
  { value: 'clearance', label: 'Clearance' },
  { value: 'festival', label: 'Festive sale' },
  { value: 'upcoming', label: 'Coming soon' }
];

export const SECTIONS: SectionDef[] = [
  {
    key: 'categories',
    perm: 'catalog',
    path: 'catalog',
    title: 'Categories',
    singular: 'category',
    intro: 'The main categories of the catalog. Buyers see the ones switched on, in this order, on Home and in the catalog.',
    icon: 'grid-outline',
    addLabel: 'Add category',
    where: 'Home › Categories, and the catalog',
    searchable: true,
    preview: 'category',
    defaults: () => ({ name: '', description: '', imageUrl: '', active: true }),
    thumb: (item) => ({ image: item['imageUrl'], icon: categoryIcon(item['name']), tone: categoryTone(item['name']) }),
    name: (item) => item['name'],
    detail: (item) => {
      const count = Number(item['productCount'] ?? 0);
      return `${count} product${count === 1 ? '' : 's'}`;
    },
    fields: [
      { key: 'name', label: 'Name', type: 'line', required: true, max: 60, placeholder: 'e.g. Frozen' },
      { key: 'description', label: 'Description', type: 'text', max: 300, hint: 'Shown above its products.' },
      { key: 'imageUrl', label: 'Image', type: 'image', hint: 'Shown in its round tile on Home and above its products. JPEG, PNG or WebP, up to 5 MB.' },
      { key: 'active', label: 'Show to buyers', type: 'toggle', hint: 'Switched off, it and its products are hidden from buyers.' }
    ]
  },
  {
    key: 'brands',
    perm: 'catalog',
    path: 'brands',
    title: 'Brands',
    singular: 'brand',
    intro:
      'The round brand tiles below Categories, and the brand tabs in the catalog. A brand shows in each category its products are in. Tapping one opens the catalog on that brand.',
    icon: 'pricetags-outline',
    addLabel: 'Add brand',
    where: 'Home › Our Brands, and the catalog',
    searchable: true,
    preview: 'brand',
    defaults: () => ({ name: '', matchText: '', description: '', logoUrl: '', icon: 'pricetag-outline', active: true }),
    thumb: (item) => ({ image: item['logoUrl'], icon: item['icon'], tone: categoryTone(item['name']) }),
    name: (item) => item['name'],
    // Its categories, as in the app: "Bakery · Commodities · 13 products".
    detail: (item) => {
      const count = Number(item['productCount'] ?? 0);
      const categories: string[] = item['departments'] || [];
      return `${categories.length ? categories.join(' · ') : 'No category yet'} · ${count} product${count === 1 ? '' : 's'}`;
    },
    fields: [
      { key: 'name', label: 'Brand name', type: 'line', required: true, max: 40, placeholder: 'e.g. LOF' },
      {
        key: 'matchText',
        label: 'Its products are those whose names contain',
        type: 'line',
        max: 60,
        hint: 'For example "Legacy of Flavors". Left empty, the brand name is used. The brand shows in the categories of these products.'
      },
      { key: 'description', label: 'Description', type: 'text', max: 300, hint: 'Shown in the catalog above the brand’s products.' },
      { key: 'logoUrl', label: 'Logo', type: 'image', hint: 'Shown in the round tile. A square picture works best. JPEG, PNG or WebP, up to 5 MB.' },
      { key: 'icon', label: 'Icon when there is no logo', type: 'icon' },
      { key: 'active', label: 'Show to buyers', type: 'toggle' }
    ]
  },
  {
    key: 'about',
    perm: 'content',
    path: 'about',
    title: 'About Us',
    singular: 'content block',
    intro: 'The About us card on Home: text, photos and highlights, shown in this order. A photo at the top sits beside the text on wide screens.',
    icon: 'information-circle-outline',
    addLabel: 'Add block',
    where: 'Home › About us',
    preview: 'about',
    defaults: () => ({ kind: 'text', title: '', body: '', imageUrl: '', icon: 'checkmark-circle-outline', active: true }),
    thumb: (item) =>
      item['kind'] === 'image'
        ? { image: item['imageUrl'], icon: 'image-outline' }
        : item['kind'] === 'fact'
          ? { icon: item['icon'] || 'checkmark-circle-outline', tone: 'tone-blue' }
          : { icon: 'document-text-outline', tone: 'tone-indigo' },
    name: (item) =>
      item['kind'] === 'image'
        ? item['title'] || 'Photo'
        : item['kind'] === 'fact'
          ? `${item['title']}${item['body'] ? ' · ' + item['body'] : ''}`
          : item['title'] || (item['body'] || '').slice(0, 60),
    detail: (item) => ({ text: 'Text', image: 'Photo', fact: 'Highlight' })[item['kind'] as 'text'] || '',
    fields: [
      {
        key: 'kind',
        label: 'Type',
        type: 'select',
        options: [
          { value: 'text', label: 'Text – a heading and paragraphs' },
          { value: 'image', label: 'Photo' },
          { value: 'fact', label: 'Highlight – an icon with a short line' }
        ]
      },
      { key: 'title', label: 'Heading', type: 'line', max: 80, when: (d) => d['kind'] === 'text', placeholder: 'e.g. Your Export Partner Since 2005' },
      { key: 'body', label: 'Text', type: 'text', required: true, max: 1200, when: (d) => d['kind'] === 'text', hint: 'Leave an empty line between paragraphs.' },
      { key: 'imageUrl', label: 'Photo (optional)', type: 'image', when: (d) => d['kind'] === 'image', hint: 'Optional. JPEG, PNG or WebP, up to 5 MB.' },
      { key: 'title', label: 'Description of the photo', type: 'line', max: 120, when: (d) => d['kind'] === 'image', hint: 'Read out by screen readers.' },
      { key: 'title', label: 'Highlight', type: 'line', required: true, max: 24, when: (d) => d['kind'] === 'fact', placeholder: 'e.g. Since 2005' },
      { key: 'body', label: 'Small text', type: 'line', max: 40, when: (d) => d['kind'] === 'fact', placeholder: 'e.g. Serving buyers' },
      { key: 'icon', label: 'Icon', type: 'icon', when: (d) => d['kind'] === 'fact' },
      { key: 'active', label: 'Show to buyers', type: 'toggle' }
    ]
  },
  {
    key: 'promotions',
    perm: 'sales',
    path: 'promotions',
    title: 'Promotions',
    singular: 'promotion',
    intro: 'The cards of the Promotions carousel on Home. Buyers see a promotion while it is switched on and between its start and end dates.',
    icon: 'megaphone-outline',
    addLabel: 'Add promotion',
    where: 'Home › Promotions',
    runs: true,
    preview: 'promotion',
    defaults: () => ({ title: '', description: '', kind: 'seasonal', imageUrl: '', buttonText: '', linkUrl: '', startDate: today(), endDate: inDays(14), active: true }),
    thumb: (item) => ({ image: item['imageUrl'], icon: 'megaphone-outline', tone: 'tone-blue' }),
    name: (item) => item['title'],
    detail: (item) => period(item),
    fields: [
      { key: 'title', label: 'Title', type: 'line', required: true, max: 80, placeholder: 'e.g. End of Season Sale' },
      { key: 'description', label: 'Description', type: 'text', max: 160, placeholder: 'e.g. Up to 40% off selected staples' },
      { key: 'kind', label: 'Label above the title', type: 'select', options: PROMOTION_KINDS },
      { key: 'imageUrl', label: 'Image', type: 'image', hint: 'Fills the right side of the card. JPEG, PNG or WebP, up to 5 MB. Without one, the card shows its usual artwork.' },
      { key: 'buttonText', label: 'Button text', type: 'line', max: 24, placeholder: 'VIEW SALE', half: true },
      { key: 'linkUrl', label: 'Button link', type: 'link', hint: linkHint("the sale's own page"), half: true },
      { key: 'startDate', label: 'Start date', type: 'date', required: true, half: true },
      { key: 'endDate', label: 'End date', type: 'date', required: true, half: true },
      { key: 'active', label: 'Switched on', type: 'toggle', hint: 'Switched off, it is hidden whatever its dates.' }
    ]
  },
  {
    key: 'featured',
    perm: 'catalog',
    path: 'featured',
    title: 'Featured Products',
    singular: 'featured product',
    intro: 'The products under "Featured products" on Home, in this order. Editing one changes the product itself, so the catalog shows the same.',
    icon: 'star-outline',
    addLabel: 'Add product',
    where: 'Home › Featured products',
    searchable: true,
    preview: 'product',
    defaults: () => ({}),
    thumb: (item) => ({ image: item['imageUrl'], icon: 'cube-outline', tone: 'tone-amber' }),
    name: (item) => item['name'],
    detail: (item) =>
      [item['sku'], item['categoryName'], item['showPrice'] && item['price'] ? `₹${Number(item['price']).toLocaleString('en-IN')} shown` : '']
        .filter(Boolean)
        .join(' · '),
    fields: [
      { key: 'name', label: 'Product name', type: 'line', required: true, max: 120 },
      { key: 'description', label: 'Description', type: 'text', max: 1500 },
      { key: 'imageUrl', label: 'Product image', type: 'image', hint: 'JPEG, PNG or WebP, up to 5 MB.' },
      { key: 'packSize', label: 'Pack size', type: 'line', max: 60, placeholder: 'e.g. 10 kg bag', half: true },
      { key: 'price', label: 'Price (₹)', type: 'number', min: 0, half: true },
      { key: 'mrp', label: 'MRP (₹)', type: 'number', min: 0, half: true },
      { key: 'showPrice', label: 'Show the price on Home', type: 'toggle', hint: 'Buyers see prices nowhere else in the app, so this is off unless you switch it on.' },
      { key: 'active', label: 'Show in Featured products', type: 'toggle' }
    ]
  },
  {
    key: 'offers',
    perm: 'offers',
    path: 'offers',
    title: 'Exclusive Offers',
    singular: 'offer',
    intro: 'The offer cards below Featured products on Home, and the Offers page. Each card opens its link. Buyers see an offer while it is switched on and valid.',
    icon: 'gift-outline',
    addLabel: 'Add offer',
    where: 'Home › Exclusive Offers, and the Offers page',
    runs: true,
    preview: 'offer',
    defaults: () => ({
      title: '',
      description: '',
      discountType: 'percent',
      discountValue: 10,
      couponCode: '',
      imageUrl: '',
      buttonText: '',
      linkUrl: '',
      startDate: today(),
      endDate: inDays(30),
      active: true
    }),
    thumb: (item) => ({ image: item['imageUrl'], icon: 'gift-outline', tone: 'tone-amber' }),
    name: (item) => item['title'],
    detail: (item) => [period(item), item['audience'], item['couponCode'] ? `Code ${item['couponCode']}` : ''].filter(Boolean).join(' · '),
    fields: [
      { key: 'title', label: 'Title', type: 'line', required: true, max: 80, placeholder: 'e.g. Welcome makhana deal' },
      { key: 'description', label: 'Description', type: 'text', required: true, max: 300 },
      {
        key: 'discountType',
        label: 'Discount',
        type: 'select',
        half: true,
        options: [
          { value: 'percent', label: 'Percent off' },
          { value: 'flat', label: 'Rupees off' },
          { value: 'deal', label: 'Special deal (no amount)' }
        ]
      },
      { key: 'discountValue', label: 'Amount', type: 'number', min: 1, half: true, when: (d) => d['discountType'] !== 'deal', required: true },
      { key: 'couponCode', label: 'Coupon code', type: 'line', max: 20, placeholder: 'e.g. WELCOME10', hint: 'Letters, numbers and dashes.' },
      { key: 'imageUrl', label: 'Banner', type: 'image', hint: 'Shown at the top of the card, 16:9 works best. JPEG, PNG or WebP, up to 5 MB.' },
      { key: 'buttonText', label: 'Button text', type: 'line', max: 24, placeholder: 'View offer', half: true },
      { key: 'linkUrl', label: 'Link', type: 'link', hint: linkHint('the Offers page'), half: true },
      { key: 'startDate', label: 'Valid from', type: 'date', required: true, half: true },
      { key: 'endDate', label: 'Valid until', type: 'date', required: true, half: true },
      { key: 'active', label: 'Switched on', type: 'toggle' }
    ]
  }
];

export const sectionFor = (key: string) => SECTIONS.find((s) => s.key === key) || null;

/** Whether a signed-in staff member with these permissions may manage the section. */
export const canManage = (section: SectionDef, permissions: readonly string[] | undefined) =>
  !!permissions && (permissions.includes('*') || permissions.includes(section.perm));

/** The run of a promotion or offer as a badge: live, scheduled, expired or off. */
export function statusOf(section: SectionDef, item: Draft): { label: string; tone: 'green' | 'blue' | 'amber' | 'grey' } {
  if (!item['active']) return { label: 'Off', tone: 'grey' };
  if (!section.runs) return { label: 'On', tone: 'green' };
  const day = today();
  if (item['startDate'] && item['startDate'] > day) return { label: 'Scheduled', tone: 'blue' };
  if (item['endDate'] && item['endDate'] < day) return { label: 'Expired', tone: 'amber' };
  return { label: 'Live', tone: 'green' };
}

/** The same checks as the server, so mistakes show before saving. */
export function checkDraft(section: SectionDef, draft: Draft): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of section.fields) {
    if (field.when && !field.when(draft)) continue;
    const value = draft[field.key];
    const text = typeof value === 'string' ? value.trim() : value;
    const empty = text === undefined || text === null || text === '';
    if (field.required && empty) {
      errors[field.key] = field.type === 'image' ? `Upload a ${field.label.toLowerCase()}.` : `${field.label} is required.`;
      continue;
    }
    if (empty) continue;
    if ((field.type === 'line' || field.type === 'text') && field.max && String(text).length > field.max) {
      errors[field.key] = `${field.label} must be ${field.max} characters or fewer.`;
    }
    if (field.type === 'number') {
      const n = Number(text);
      if (!Number.isFinite(n)) errors[field.key] = `${field.label} must be a number.`;
      else if (field.min != null && n < field.min) errors[field.key] = `${field.label} must be ${field.min} or more.`;
    }
    if (field.type === 'link') {
      const link = String(text);
      const page = /^#?\/(?!\/)[^\s<>"'`\\]*$/.test(link);
      const web = /^https?:\/\/[^\s]+\.[^\s]+$/i.test(link);
      if (!page && !web) errors[field.key] = 'Use a page of the app such as /tabs/catalog, or a web address starting with https://';
    }
  }
  if (draft['startDate'] && draft['endDate'] && draft['endDate'] < draft['startDate']) {
    errors['endDate'] = 'The end date must be on or after the start date.';
  }
  if (section.key === 'offers') {
    if (draft['discountType'] === 'percent' && Number(draft['discountValue']) > 100) errors['discountValue'] = 'A percent discount is 100 or less.';
    if (draft['couponCode'] && !/^[A-Za-z0-9-]+$/.test(String(draft['couponCode']).trim())) errors['couponCode'] = 'Use letters, numbers and dashes only.';
  }
  if (section.key === 'featured') {
    const price = draft['price'] === '' || draft['price'] == null ? null : Number(draft['price']);
    const mrp = draft['mrp'] === '' || draft['mrp'] == null ? null : Number(draft['mrp']);
    if (price != null && mrp != null && mrp < price) errors['mrp'] = 'MRP must not be below the price.';
    if (draft['showPrice'] && !price) errors['price'] = 'Add a price to show it on Home.';
  }
  return errors;
}
