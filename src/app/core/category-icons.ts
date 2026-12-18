// Icon for each catalog category, matched by keyword so later subcategories (e.g. "Basmati Rice") still match.
// Every icon here must also be registered in app.component.ts.
const CATEGORY_ICONS: Array<[keyword: string, icon: string]> = [
  // Before "frozen", so "Curries (Frozen)" gets a curry icon, not the Frozen department's.
  ['curr', 'restaurant-outline'],
  // Departments (the top-level categories).
  ['frozen', 'snow-outline'],
  ['commodit', 'leaf-outline'],
  ['spiritual', 'sparkles-outline'],
  ['non food', 'bag-handle-outline'],
  ['non-food', 'bag-handle-outline'],
  ['private label', 'pricetag-outline'],
  // Subcategories.
  ['rice', 'restaurant-outline'],
  ['chana', 'nutrition-outline'],
  ['pulse', 'nutrition-outline'],
  ['makhana', 'basket-outline'],
  ['jaggery', 'cube-outline'],
  ['cracker', 'grid-outline'],
  ['bakery', 'pizza-outline'],
  ['beverage', 'cafe-outline'],
  ['candy', 'ice-cream-outline'],
  ['freshener', 'leaf-outline'],
  ['spice', 'flame-outline'],
  ['sweet', 'gift-outline'],
  ['bhel', 'fast-food-outline'],
  ['oil', 'water-outline'],
  ['herb', 'flower-outline'],
  ['samosa', 'triangle-outline'],
  ['paratha', 'disc-outline'],
  ['kebab', 'flame-outline'],
  ['snack', 'fast-food-outline'],
  ['vegetable', 'nutrition-outline'],
  ['bread', 'pizza-outline'],
  ['rusk', 'layers-outline'],
  ['toast', 'layers-outline'],
  ['cookie', 'ellipse-outline'],
  ['biscuit', 'ellipse-outline'],
  ['cake', 'gift-outline'],
  ['muffin', 'gift-outline'],
  ['juice', 'pint-outline'],
  ['drink', 'pint-outline'],
  ['coffee', 'cafe-outline'],
  ['tea', 'cafe-outline'],
  ['syrup', 'flask-outline'],
  ['sharbat', 'flask-outline'],
  ['incense', 'sparkles-outline'],
  ['dhoop', 'sparkles-outline'],
  ['pooja', 'flower-outline'],
  ['diya', 'flame-outline'],
  ['candle', 'flame-outline'],
  ['packag', 'cube-outline'],
  ['disposable', 'restaurant-outline'],
  ['clean', 'water-outline'],
  // Last, so a more specific keyword wins.
  ['other', 'cube-outline']
];

export function categoryIcon(name?: string | null) {
  const value = (name || '').toLowerCase();
  return CATEGORY_ICONS.find(([keyword]) => value.includes(keyword))?.[1] || 'basket-outline';
}

/**
 * Colour of a product's icon tile, the same on the home screen, catalog and Send enquiry. Chosen from the
 * category name, so products of one subcategory match. Each tone is a `tone-*` class.
 */
export function categoryTone(name?: string | null) {
  const tones = ['blue', 'amber', 'indigo', 'emerald', 'cyan'];
  const index = (name || '').split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % tones.length;
  return `tone-${tones[index]}`;
}
