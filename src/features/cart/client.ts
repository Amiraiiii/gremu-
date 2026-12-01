"use client";

/** Guest cart kept in the browser: only product ids and quantities, never prices. */
export type CartItem = { id: string; qty: number };

const KEY = "gremu-cart-v1";
export const CART_EVENT = "gremu:cart";

export function readCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r): r is CartItem => typeof r?.id === "string" && Number.isInteger(r?.qty))
      .map((r) => ({ id: r.id, qty: Math.min(Math.max(r.qty, 1), 99) }));
  } catch {
    return [];
  }
}

export function writeCart(items: CartItem[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* storage unavailable (private mode): cart lives for this page only */
  }
  window.dispatchEvent(new CustomEvent(CART_EVENT));
}

export function addToCart(id: string, qty = 1) {
  const cart = readCart();
  const row = cart.find((r) => r.id === id);
  if (row) row.qty = Math.min(row.qty + qty, 99);
  else cart.push({ id, qty });
  writeCart(cart);
}

export function setQty(id: string, qty: number) {
  writeCart(readCart().map((r) => (r.id === id ? { ...r, qty: Math.min(Math.max(qty, 1), 99) } : r)));
}

export function removeFromCart(id: string) {
  writeCart(readCart().filter((r) => r.id !== id));
}

export function cartCount(): number {
  return readCart().reduce((s, r) => s + r.qty, 0);
}

/**
 * "Repeat order" links: /cart?add=<productId>:<qty>&add=… put those items in the cart (a quantity
 * already there is raised to at least the requested one, so opening the link twice does not
 * double it), then the parameter is removed from the address. Prices are re-quoted as usual.
 */
export function applyCartLink(): boolean {
  const params = new URLSearchParams(window.location.search);
  const adds = params.getAll("add").slice(0, 50);
  if (!adds.length) return false;
  const cart = readCart();
  for (const a of adds) {
    const i = a.lastIndexOf(":");
    const id = (i > 0 ? a.slice(0, i) : a).trim();
    const n = i > 0 ? Number(a.slice(i + 1)) : 1;
    const qty = Number.isInteger(n) && n > 0 ? Math.min(n, 99) : 1;
    if (!id || id.length > 64) continue;
    const row = cart.find((r) => r.id === id);
    if (row) row.qty = Math.max(row.qty, qty);
    else cart.push({ id, qty });
  }
  params.delete("add");
  const qs = params.toString();
  window.history.replaceState(window.history.state, "", window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash);
  writeCart(cart);
  return true;
}
