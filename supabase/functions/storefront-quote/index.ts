/**
 * storefront-quote v3 — public (anon) endpoint that turns a storefront cart
 * into a Quote (draft) in Order Management, so the existing quote → approve →
 * sales-order flow handles it. Prices are recomputed server-side from the DB
 * (never trust the client). Customer contact is stored in the quote notes.
 *
 * v2: logged-in members send their own JWT — the quote is then attached to
 * their linked CRM customer (verified or pending link; pending stays hidden
 * from the portal but staff see it under the right company), and a VERIFIED
 * member's tier discount (tier_benefits.discount_percent) is applied
 * automatically. Anonymous shoppers behave exactly as before.
 *
 * v3: every successful storefront quotation receives the standard server-side
 * shipping line and recalculated totals before its code is returned.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MAX_ITEMS = 60;
const VAT_RATE = 0.07;

function effectivePrice(price: unknown, val: unknown, type: unknown): number {
  const base = Number(price ?? 0);
  const v = Number(val ?? 0);
  if (!v) return base;
  const off = type === "percent" ? (base * v) / 100 : v;
  return Math.max(0, base - off);
}
const r2 = (n: number) => Math.round(n * 100) / 100;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

function parseItemNotes(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const normalized = part
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .replace(/^รูปแบบรู\s*:\s*/u, "")
      .replace(/^\((.+)\)$/, "$1")
      .trim();
    if (normalized && !out.includes(normalized)) out.push(normalized);
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json({ ok: false, error: "รูปแบบคำขอไม่ถูกต้อง" }, 400); }

  const rawItems = Array.isArray(body.items) ? (body.items as Array<{ sku?: string; qty?: number; note?: string }>) : [];
  const contact = (body.contact ?? {}) as { name?: string; phone?: string; email?: string; company?: string; note?: string };

  const name = String(contact.name ?? "").trim();
  const phone = String(contact.phone ?? "").trim();
  if (!name || !phone) return json({ ok: false, error: "กรุณากรอกชื่อและเบอร์โทรติดต่อ" }, 400);
  if (rawItems.length === 0) return json({ ok: false, error: "ตะกร้าว่างเปล่า" }, 400);
  if (rawItems.length > MAX_ITEMS) return json({ ok: false, error: "รายการสินค้ามากเกินไป" }, 400);

  // Collapse duplicate SKUs, rejecting invalid quantities instead of inventing them.
  const wanted = new Map<string, { qty: number; notes: string[] }>();
  for (const it of rawItems) {
    const sku = String(it?.sku ?? "").trim();
    if (!sku) continue;
    const q = Number(it?.qty);
    if (!Number.isSafeInteger(q) || q < 1 || q > 1000000) return json({ ok: false, error: "จำนวนสินค้าไม่ถูกต้อง" }, 400);
    const prev = wanted.get(sku) ?? { qty: 0, notes: [] };
    const nextNotes = [...prev.notes];
    for (const label of parseItemNotes(it?.note)) {
      if (!nextNotes.includes(label)) nextNotes.push(label);
    }
    wanted.set(sku, { qty: prev.qty + q, notes: nextNotes });
  }
  const skus = [...wanted.keys()];
  if (skus.length === 0) return json({ ok: false, error: "ตะกร้าว่างเปล่า" }, 400);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  // ── Member resolution (optional) ──────────────────────────────────────────
  // The storefront sends the logged-in user's JWT instead of the anon key.
  // Verified link → attach customer + tier discount. Pending link → attach
  // customer only (back office records it under the right company; the portal
  // keeps it hidden until Owner/Admin approve).
  let customerId: string | null = null;
  let actorId: string | null = null;
  let tierLabel: string | null = null;
  let discountPct = 0;
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (token) {
    const { data: u } = await admin.auth.getUser(token).catch(() => ({ data: null }));
    const uid = u?.user?.id;
    if (uid) {
      actorId = uid;
      const { data: cc } = await admin
        .from("customer_contacts")
        .select("customer_id, verified")
        .eq("user_id", uid)
        .maybeSingle();
      let verified = false;
      if (cc) {
        customerId = cc.customer_id as string;
        verified = Boolean(cc.verified);
      } else {
        const { data: c } = await admin
          .from("customers").select("id").eq("user_id", uid).maybeSingle();
        if (c) { customerId = c.id as string; verified = true; }
      }
      if (customerId && verified) {
        const { data: cust } = await admin
          .from("customers").select("tier").eq("id", customerId).maybeSingle();
        if (cust?.tier) {
          const { data: ben } = await admin
            .from("tier_benefits")
            .select("label, discount_percent")
            .eq("tier", cust.tier)
            .maybeSingle();
          discountPct = Number(ben?.discount_percent ?? 0);
          tierLabel = (ben?.label as string | undefined) ?? null;
        }
      }
    }
  }

  const { data: products, error: pErr } = await admin
    .from("products")
    .select("id, sku, name_th, unit, price, discount_value, discount_type, min_order_qty")
    .in("sku", skus)
    .eq("status", "active");
  if (pErr) return json({ ok: false, error: pErr.message }, 500);

  if ((products ?? []).length !== skus.length) return json({ ok: false, error: "มีสินค้าที่ไม่พบหรือปิดการขาย กรุณาตรวจตะกร้าอีกครั้ง" }, 400);
  const rows: Array<Record<string, unknown>> = [];
  let subtotal = 0;
  for (const p of (products ?? []) as Array<Record<string, unknown>>) {
    const entry = wanted.get(String(p.sku));
    const qty = entry?.qty ?? 0;
    if (qty <= 0) continue;
    const minimum = Math.max(1, Number(p.min_order_qty) || 1);
    if (qty < minimum) return json({ ok: false, error: `${p.name_th} ต้องสั่งขั้นต่ำ ${minimum} ${p.unit ?? "ชิ้น"}`, sku: p.sku, minimum_quantity: minimum }, 422);
    const base = Number(p.price ?? 0);
    const prodOff = base - effectivePrice(p.price, p.discount_value, p.discount_type);
    const tierOff = discountPct > 0 ? (base * discountPct) / 100 : 0;
    const netUnit = Math.max(0, base - Math.max(prodOff, tierOff));
    const unitPrice = r2(netUnit);
    const lineTotal = r2(unitPrice * qty);
    subtotal += lineTotal;
    const noteText = (entry?.notes ?? []).join(", ").slice(0, 80).trim();
    const productName = noteText ? `${String(p.name_th ?? "")} (${noteText})` : p.name_th;
    rows.push({
      product_id: p.id, sku: p.sku, product_name: productName,
      quantity: qty, unit_price: unitPrice, unit: p.unit ?? null, discount: 0, total: lineTotal,
    });
  }
  if (rows.length === 0) return json({ ok: false, error: "ไม่พบสินค้าที่เลือกในระบบ" }, 400);

  subtotal = r2(subtotal);
  // Max-Discount rule: each line already receives max(product_discount, tier_discount),
  // so header-level discount stays 0 (never stacked on top of product discount).
  const discount = 0;

  const notes =
    "📥 คำขอใบเสนอราคาจากหน้าร้านออนไลน์ (www.jnac.online)\n" +
    `ชื่อผู้ติดต่อ: ${name}\n` +
    `โทร: ${phone}` +
    (contact.email ? `\nอีเมล: ${String(contact.email).trim()}` : "") +
    (contact.company ? `\nบริษัท/ร้าน: ${String(contact.company).trim()}` : "") +
    (customerId
      ? `\nสมาชิก: ✓ ผูกกับลูกค้าในระบบ${tierLabel ? ` (Tier ${tierLabel}${discountPct > 0 ? `, ส่วนลดสมาชิก ${discountPct}%` : ""})` : " (รอยืนยันตัวตน)"}`
      : "") +
    (contact.note ? `\nหมายเหตุ: ${String(contact.note).trim().slice(0, 500)}` : "");

  // Header, items, shipping and totals commit together. A failed insert or
  // shipping calculation leaves no orphan draft to duplicate on retry.
  const { data: quote, error: quoteError } = await admin.rpc("create_storefront_quote_atomic", {
    p_customer_id: customerId,
    p_items: rows,
    p_discount: discount,
    p_vat_rate: VAT_RATE,
    p_valid_days: 30,
    p_notes: notes,
    p_created_by: actorId,
  });
  if (quoteError || !quote?.code) return json({ ok: false, error: "บันทึกใบเสนอราคาไม่สำเร็จ กรุณาลองใหม่" }, 500);
  return json({ ok: true, code: quote.code });

});
