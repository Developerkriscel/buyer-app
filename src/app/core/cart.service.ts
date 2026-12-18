// The cart has been removed: buyers send an enquiry about a product instead. What is left here is shared by
// Send enquiry (pages/cart/cart.page.ts) and the quantity stepper.

/** A product in an enquiry, with what the app needs to show it without asking the server again. */
export interface CartLine {
  productId: number;
  name: string;
  /** Catalog price when loaded. Not shown: the server prices the enquiry when it is sent. */
  price: number;
  mrp?: number | null;
  packSize?: string | null;
  imageUrl?: string | null;
  /** Subcategory or department name, for the line's icon and colour. */
  category?: string | null;
  qty: number;
}

/** The most packs of one product an enquiry can ask for; the server has the same limit. */
export const MAX_LINE_QTY = 999;

export function clampQty(qty: number) {
  return Math.min(MAX_LINE_QTY, Math.max(1, Math.floor(qty) || 1));
}
