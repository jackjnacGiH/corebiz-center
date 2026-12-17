"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export interface CartItem {
  sku: string;
  name: string;
  price: number; // effective unit price
  listPrice?: number; // original list price before product discount (for Max-Discount tier comparison)
  unit: string | null;
  image: string | null;
  moq: number;
  qty: number;
  note?: string;
}

function mergeCartNote(existing?: string, incoming?: string): string | undefined {
  const parts = [
    ...(existing ? existing.split(/\s*,\s*/).map((s) => s.trim()) : []),
    ...(incoming ? incoming.split(/\s*,\s*/).map((s) => s.trim()) : []),
  ].filter(Boolean);
  if (!parts.length) return undefined;
  return Array.from(new Set(parts)).join(", ");
}

export interface CartActions {
  add: (item: Omit<CartItem, "qty">, qty?: number) => void;
  setQty: (sku: string, qty: number) => void;
  remove: (sku: string) => void;
  clear: () => void;
  setOpen: (b: boolean) => void;
}

export interface CartState {
  items: CartItem[];
  count: number;
  subtotal: number;
  open: boolean;
  hasOpened: boolean;
}

type CartCtx = CartState & CartActions;

const StateCtx = createContext<CartState | null>(null);
const ActionsCtx = createContext<CartActions | null>(null);
const KEY = "corebiz_shop_cart_v1";

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [open, setOpenState] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const raw = localStorage.getItem(KEY);
        if (raw) setItems((JSON.parse(raw) as CartItem[]).map(item => ({ ...item, qty: Math.max(item.moq || 1, Math.floor(item.qty) || 1) })));
      } catch {
        /* ignore */
      }
      setReady(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
    } catch {
      /* ignore */
    }
  }, [items, ready]);

  const setOpen = useCallback((b: boolean) => {
    if (b) setHasOpened(true);
    setOpenState(b);
  }, []);

  const add = useCallback((item: Omit<CartItem, "qty">, qty = 1) => {
    setItems((prev) => {
      const i = prev.findIndex((x) => x.sku === item.sku);
      const step = Math.max(1, Math.floor(qty) || 1);
      if (i >= 0) {
        const copy = [...prev];
        const mergedNote = mergeCartNote(copy[i].note, item.note);
        copy[i] = {
          ...copy[i],
          price: item.price,
          ...(item.listPrice !== undefined ? { listPrice: item.listPrice } : {}),
          qty: copy[i].qty + step,
          ...(mergedNote ? { note: mergedNote } : {}),
        };
        return copy;
      }
      const cleanNote = mergeCartNote(undefined, item.note);
      return [...prev, { ...item, qty: Math.max(step, item.moq || 1), ...(cleanNote ? { note: cleanNote } : {}) }];
    });
    setHasOpened(true);
    setOpenState(true);
  }, []);

  const setQty = useCallback((sku: string, qty: number) => {
    setItems((prev) =>
      prev.map((x) => (x.sku === sku ? { ...x, qty: Math.max(x.moq || 1, Math.floor(qty) || 1) } : x)),
    );
  }, []);

  const remove = useCallback((sku: string) => {
    setItems((prev) => prev.filter((x) => x.sku !== sku));
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const count = items.reduce((s, i) => s + i.qty, 0);
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);

  const stateValue = useMemo(
    () => ({ items, count, subtotal, open, hasOpened }),
    [items, count, subtotal, open, hasOpened],
  );
  const actionsValue = useMemo(
    () => ({ add, setQty, remove, clear, setOpen }),
    [add, setQty, remove, clear, setOpen],
  );

  return (
    <ActionsCtx.Provider value={actionsValue}>
      <StateCtx.Provider value={stateValue}>{children}</StateCtx.Provider>
    </ActionsCtx.Provider>
  );
}

/** Stable cart mutators for product action buttons that should not re-render on cart changes. */
export function useCartActions(): CartActions {
  const c = useContext(ActionsCtx);
  if (!c) throw new Error("useCartActions must be used within CartProvider");
  return c;
}

export function useCart(): CartCtx {
  const state = useContext(StateCtx);
  const actions = useContext(ActionsCtx);
  if (!state || !actions) throw new Error("useCart must be used within CartProvider");
  return useMemo(() => ({ ...state, ...actions }), [state, actions]);
}
