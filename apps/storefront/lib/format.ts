const THB_FORMATTER = new Intl.NumberFormat("th-TH", {
  style: "currency",
  currency: "THB",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function normalizeSku(sku: string): string {
  return sku
    .normalize("NFKC")
    .replace(/^[\s\u200B-\u200D\u2060\uFEFF]+|[\s\u200B-\u200D\u2060\uFEFF]+$/g, "");
}

export function formatTHB(v: number): string {
  return THB_FORMATTER.format(Number(v) || 0);
}

export function effectivePrice(p: {
  price: number;
  discount_value?: number | null;
  discount_type?: string | null;
}): number {
  const base = Number(p.price || 0);
  const val = Number(p.discount_value || 0);
  if (!val) return base;
  const off = p.discount_type === "percent" ? (base * val) / 100 : val;
  return Math.max(0, base - off);
}

/** Max-Discount rule: take the greater of product discount or member tier discount (never stack). */
export function effectiveTierPrice(
  p: {
    price: number;
    discount_value?: number | null;
    discount_type?: string | null;
  },
  tierDiscountPercent: number,
): number {
  const base = Number(p.price || 0);
  if (base <= 0) return 0;
  const salePrice = effectivePrice(p);
  const productDiscountAmt = Math.max(0, base - salePrice);
  const tierPct = Math.max(0, Number(tierDiscountPercent) || 0);
  const tierDiscountAmt = (base * tierPct) / 100;
  return Math.max(0, base - Math.max(productDiscountAmt, tierDiscountAmt));
}
