import { supabase } from "./supabase";
import { effectivePrice, formatTHB } from "./format";
import type { OrgInfo } from "./seo";
import type { CatalogImageVariant } from "./catalogImages";
import { resolveCatalogImageUrl, resolveCatalogImageUrls } from "./catalogImageRepairs";

export interface SProduct {
  id: string;
  sku: string;
  name_th: string;
  name_en: string | null;
  description_th: string | null;
  description_en: string | null;
  brand: string | null;
  unit: string | null;
  price: number;
  discount_value: number | null;
  discount_type: string | null;
  weight_kg: number | null;
  images: string[] | null;
  card_image?: CatalogImageVariant;
  spec: Record<string, unknown> | null;
  tags: string[] | null;
  feature_tags: string[] | null;
  is_featured: boolean;
  min_order_qty: number | null;
  category_slug: string | null;
  category_name_th: string | null;
  category_name_en: string | null;
  group_id: string | null;
  group_name: string | null;
  in_stock: boolean;
  stock_qty: number;
  updated_at: string | null;
}

export interface SCategory {
  id?: string;
  parent_id?: string | null;
  slug: string;
  name_th: string;
  name_en: string | null;
  description?: string | null;
  icon?: string | null;
  sort_order?: number | null;
}

export interface SGroup {
  id: string;
  name: string;
  cover_image: string | null;
  description: string | null;
}

const SELECT = "*";
const LISTING_SELECT =
  "id,sku,name_th,name_en,brand,unit,price,discount_value,discount_type,images,spec,is_featured,min_order_qty,category_slug,group_id,group_name,in_stock,stock_qty,updated_at";

export function normalizeSku(sku: string): string {
  return sku
    .normalize("NFKC")
    .replace(/^[\s\u200B-\u200D\u2060\uFEFF]+|[\s\u200B-\u200D\u2060\uFEFF]+$/g, "");
}

const PAGE_SIZE = 1000;

// A factory is required: each range starts from a fresh PostgREST builder.
async function readAll<T>(query: () => { range: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> }): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await query().range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`catalog_unavailable: ${error.message}`);
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

const isBuildPhase = () =>
  typeof process !== "undefined" && process.env?.NEXT_PHASE === "phase-production-build";

let buildProductsPromise: Promise<SProduct[]> | undefined;
let buildCategoriesPromise: Promise<SCategory[]> | undefined;
let buildGroupsPromise: Promise<SGroup[]> | undefined;

export async function getAllProducts(): Promise<SProduct[]> {
  const rows = await getPrerenderProducts();
  return [...rows].sort((a, b) => (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0));
}

// Build-only bulk read: group pages must retain the database's name/id order.
// The normal catalog keeps its existing featured-first ordering above.
export async function getPrerenderProducts(): Promise<SProduct[]> {
  const read = () => readAll<SProduct>(() => supabase.from("storefront_products").select(SELECT)
    .order("name_th").order("id")).then(rows => rows.map(sanitizePublicProduct));
  if (!isBuildPhase()) return read();
  return (buildProductsPromise ??= read());
}

export async function getProductBySku(sku: string): Promise<SProduct | null> {
  const normalizedSku = normalizeSku(sku);
  if (!normalizedSku) return null;
  const { data, error } = await supabase.from("storefront_products").select(SELECT).eq("sku", normalizedSku).maybeSingle();
  if (error) throw new Error(`catalog_unavailable: ${error.message}`);
  if (data) return sanitizePublicProduct(data as SProduct);
  const rawTrimmed = sku.trim();
  if (rawTrimmed && rawTrimmed !== normalizedSku) {
    const { data: trimmedData, error: trimmedError } = await supabase.from("storefront_products").select(SELECT).eq("sku", rawTrimmed).maybeSingle();
    if (trimmedError) throw new Error(`catalog_unavailable: ${trimmedError.message}`);
    if (trimmedData) return sanitizePublicProduct(trimmedData as SProduct);
  }
  if (sku !== normalizedSku && sku !== rawTrimmed) {
    const { data: rawData, error: rawError } = await supabase.from("storefront_products").select(SELECT).eq("sku", sku).maybeSingle();
    if (rawError) throw new Error(`catalog_unavailable: ${rawError.message}`);
    if (rawData) return sanitizePublicProduct(rawData as SProduct);
  }
  return null;
}

export async function getCategories(): Promise<SCategory[]> {
  const read = () => readAll<SCategory>(() => supabase.from("categories")
    .select("id,parent_id,slug,name_th,name_en,description,icon,sort_order")
    .eq("is_active", true).order("sort_order").order("id"));
  if (!isBuildPhase()) return read();
  return (buildCategoriesPromise ??= read());
}

/** Slim 1,000-row listing page for catalog/category caches (keeps each cache shard << 2 MB). */
export async function getSlimListingPage(from: number, to: number): Promise<SProduct[]> {
  const { data, error } = await supabase
    .from("storefront_products")
    .select(LISTING_SELECT)
    .order("name_th")
    .order("id")
    .range(from, to);
  if (error) throw new Error(`catalog_unavailable: ${error.message}`);
  return ((data ?? []) as SProduct[]).map(slimPublicListingProduct);
}

export async function getProductsByCategory(slug: string): Promise<SProduct[]> {
  return (await readAll<SProduct>(() => supabase.from("storefront_products").select(SELECT)
    .eq("category_slug", slug).order("name_th").order("id"))).map(sanitizePublicProduct);
}

/** Server search parses known kind/model/size/grit/backing facts and proven
 * spelling aliases. Explicit variants/SKUs must match; remaining words narrow
 * the public catalog. RPC parameters and stable pages preserve safe retrieval. */
export async function searchProducts(q: string): Promise<SProduct[]> {
  const term = (q || "").trim();
  if (!term) return [];
  if (term.length > 256) throw new Error("คำค้นยาวเกิน 256 ตัวอักษร");
  const rows: SProduct[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase.rpc("search_storefront_products", { p_query: term, p_offset: offset, p_limit: PAGE_SIZE });
    if (error) throw new Error(`catalog_unavailable: ${error.message}`);
    const page = (data ?? []) as SProduct[];
    rows.push(...page.map(sanitizePublicProduct));
    if (page.length < PAGE_SIZE) return rows;
  }
}

export async function getGroups(): Promise<SGroup[]> {
  const read = () => readAll<SGroup>(() => supabase.from("product_groups").select("id,name,cover_image,description").order("name").order("id"));
  if (!isBuildPhase()) return read();
  return (buildGroupsPromise ??= read());
}

export async function getGroupById(id: string): Promise<SGroup | null> {
  const { data, error } = await supabase.from("product_groups").select("id,name,cover_image,description").eq("id", id).maybeSingle();
  if (error) throw new Error(`catalog_unavailable: ${error.message}`);
  return (data as SGroup | null) ?? null;
}

export async function getProductsByGroup(groupId: string): Promise<SProduct[]> {
  return (await readAll<SProduct>(() => supabase.from("storefront_products").select(SELECT).eq("group_id", groupId).order("name_th").order("id"))).map(sanitizePublicProduct);
}

// ── Content helpers (AEO: answer-first, lists, tables, FAQ) ──────────────────

export function imagesOf(p: SProduct): string[] {
  return Array.isArray(p.images)
    ? (p.images.filter((x) => typeof x === "string") as string[])
    : [];
}

/** Detect the product type from name + category (factual, avoids calling tools abrasives). */
function detectType(name: string, category?: string | null): string {
  const combined = `${name} ${category ?? ""}`;
  if (/เครื่องยิงซิลิโคน|ปืนยิงซิลิโคน|ปืนยิงกาว|caulking/i.test(combined)) return "เครื่องยิงซิลิโคนและอุปกรณ์ติดตั้ง";
  if (/ปืนลม|เครื่องมือลม|air\s*tool|air\s*gun|บล็อกลม|ไขควงลม/i.test(combined)) return "เครื่องมือลมและอุปกรณ์โรงงาน";
  if (/พลาสติกวิศวกรรม|engineering\s*plastic|\b(pom|ptfe|nylon|bakelite|uhmw)\b/i.test(combined)) return "พลาสติกวิศวกรรม";
  if (/สก๊อตไบร์ท|ใยสังเคราะห์|non-?woven|แฮร์ไลน์/i.test(combined)) return "วัสดุใยขัดสังเคราะห์ (สก๊อตไบร์ท)";
  if (/กระดาษทราย/i.test(combined)) return "กระดาษทราย";
  if (/จานทราย|flap/i.test(combined)) return "จานทรายซ้อน";
  if (/ล้อขัด|ล้อทราย/i.test(combined)) return "ล้อขัด/ล้อทราย";
  if (/ใบตัด|cut/i.test(combined)) return "ใบตัด";
  if (/ใบเจียร|หินเจียร|grinding/i.test(combined)) return "ใบเจียร";
  if (/เครื่องมือ|tool/i.test(category ?? "")) return "เครื่องมือช่างและโรงงาน";
  return category?.trim() || "วัสดุงานขัด/เจียร";
}

const SPECISH = /ขนาด|size|qty|box|cnt|rpm|speed|code|grain|backing|grit|^สี|color|ชนิด|type|รุ่น|จำนวน/i;

/** Clean the stored description into bullet lines (strip leading dashes/bullets;
 *  drop a line that just repeats the product name). This is the customer's real
 *  data — we only reformat it, never invent. */
export function descriptionBullets(p: SProduct): string[] {
  const out: string[] = [];
  for (let line of (p.description_th || "").split(/\r?\n/)) {
    line = line.replace(/^\s*[-•*–·]+\s*/u, "").trim();
    if (!line) continue;
    if (line === (p.name_th || "").trim()) continue;
    out.push(line);
  }
  return out;
}

/** "รายละเอียดสินค้า" bullets — the real description lines, or a factual
 *  fallback from the material tags when there's no description. */
export function detailBullets(p: SProduct): string[] {
  const b = descriptionBullets(p);
  if (b.length) return b;
  const out: string[] = [];
  const mats = (p.feature_tags ?? []).filter(Boolean);
  if (mats.length) out.push(`เหมาะสำหรับงาน ${mats.join(", ")}`);
  if (p.brand) out.push(`แบรนด์: ${p.brand}`);
  if (p.unit) out.push(`หน่วยจำหน่าย: ${p.unit}`);
  if (p.min_order_qty && p.min_order_qty > 1) out.push(`สั่งขั้นต่ำ: ${p.min_order_qty} ${p.unit || "ชิ้น"}`);
  return out;
}

/** Concise, marketing-flavoured "what is it / what problem it solves" —
 *  derived from the product's own usage line + type + materials (factual). */
export function productSummary(p: SProduct, orgName: string): string {
  const bullets = descriptionBullets(p);
  const usage = bullets.find((b) => /เหมาะ|ใช้สำหรับ|สำหรับงาน|ขัด|ลบรอย|สร้างลาย|เก็บผิว/.test(b) && !SPECISH.test(b));
  const trimmedBrand = p.brand?.trim() ?? "";
  const hasBrandInName =
    Boolean(trimmedBrand) &&
    (p.name_th || "").toLowerCase().includes(`(${trimmedBrand.toLowerCase()})`);
  const brand = trimmedBrand && !hasBrandInName ? ` (${trimmedBrand})` : "";
  const lead = `${p.name_th}${brand} จาก ${orgName}`;
  if (usage) {
    const u = usage.replace(/^เหมาะสำหรับ\s*/u, "").trim();
    const text = `${lead} — ข้อมูลสินค้าระบุการใช้งานสำหรับ ${u} ควรตรวจสอบขนาด เบอร์ ระบบยึด และข้อกำหนดบนฉลากหรือเอกสารผู้ผลิตก่อนใช้งาน`;
    return text.length > 300 ? text.slice(0, 300) + "…" : text;
  }
  const mats = (p.feature_tags ?? []).slice(0, 4).join(", ");
  return `${lead} เป็น${detectType(p.name_th, p.category_name_th || p.group_name)}${mats ? ` โดยรายการสินค้าระบุแท็กวัสดุ ${mats}` : ""} ควรยืนยันสเปกและความเข้ากันได้กับเครื่องมือก่อนสั่งซื้อ`;
}

function stockStatusText(p: SProduct): string {
  const isSupplier = p.spec?.is_supplier_item === true;
  if (p.in_stock) return isSupplier ? "มีสินค้าพร้อมจัดส่ง" : "มีสินค้าพร้อมส่ง";
  return isSupplier ? "สินค้าสั่งจอง / สอบถามสต็อก" : "เป็นสินค้าสั่งผลิต";
}

/** Answer-first summary (≈40–60 words) — what the AI snippet should lift. */
export function answerSummary(p: SProduct, orgName: string): string {
  const desc = (p.description_th || "").trim();
  if (desc.length >= 40) return desc.length > 360 ? desc.slice(0, 360) + "…" : desc;
  const cat = p.category_name_th || p.group_name || "อุปกรณ์งานขัด/เจียร";
  const brand = p.brand ? `แบรนด์ ${p.brand} ` : "";
  const unit = p.unit || "ชิ้น";
  const stock = stockStatusText(p);
  const moq = p.min_order_qty && p.min_order_qty > 1 ? ` สั่งขั้นต่ำ ${p.min_order_qty} ${unit}` : "";
  return `${p.name_th} ${brand}เป็น${cat}คุณภาพจาก ${orgName} เหมาะสำหรับงานขัด เจียร ตัด ลอกสนิม และเก็บผิวชิ้นงานในอุตสาหกรรม ราคา ${formatTHB(effectivePrice(p))} ต่อ ${unit} (ยังไม่รวม VAT 7%) ${stock}${moq}.`;
}

/** Auto-built SEO meta keywords for a product — from its own name/brand/
 *  category/group/type/tags + a few generic buying terms. No manual entry;
 *  new products get this automatically. (Google ignores meta keywords, but we
 *  emit it to match the classic 3-field SEO setup.) */
export function seoKeywords(p: SProduct): string {
  const raw = [
    p.name_th,
    p.name_en,
    p.brand,
    p.group_name,
    p.category_name_th,
    detectType(p.name_th),
    ...(p.feature_tags ?? []),
    ...(p.tags ?? []),
    p.sku,
    "JNAC",
    "ราคา",
    "ขายส่ง",
    "พร้อมส่ง",
  ]
    .filter(Boolean)
    .map((s) => String(s).trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of raw) {
    const key = k.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(k);
    if (out.length >= 15) break;
  }
  return out.join(", ");
}

/** Auto-built SEO keywords for a LISTING page (catalog / category / group) —
 *  aggregates the brands, product types, categories and group names of the
 *  products on that page, plus optional extra terms. */
export function keywordsFromProducts(products: SProduct[], extra: string[] = []): string {
  const brands = new Set<string>();
  const types = new Set<string>();
  const groups = new Set<string>();
  const cats = new Set<string>();
  for (const p of products) {
    if (p.brand) brands.add(p.brand);
    types.add(detectType(p.name_th, p.category_name_th || p.group_name));
    if (p.group_name) groups.add(p.group_name);
    if (p.category_name_th) cats.add(p.category_name_th);
  }
  const raw = [
    ...extra,
    ...cats,
    ...types,
    ...brands,
    ...Array.from(groups).slice(0, 5),
    "JNAC",
    "ราคา",
    "ขายส่ง",
    "พร้อมส่ง",
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of raw.map((s) => String(s).trim()).filter(Boolean)) {
    const key = k.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(k);
    if (out.length >= 18) break;
  }
  return out.join(", ");
}

const PRIVATE_SPEC_KEY = /^(?:image[_-]?studio|internal(?:[_-]|$)|metadata|supplier[_-]|source[_-]|cost|margin|buy(?:ing)?[_-]?price|purchase[_-]?price|manufacturer[_-]?sku|import[_-]?hash|synced[_-]?at|ต้นทุน|ราคาทุน|กำไร)/i;
const HIDDEN_DISPLAY_SPEC_KEY = new Set([
  "is_supplier_item",
  "supplier_stock_mode",
  "supplier_code",
  "supplier_group_key",
  "manufacturer_sku",
  "source_url",
  "source_key",
  "supplier_id",
  "supplier_name",
  "import_hash",
  "synced_at",
]);
const VALID_HOLE_PATTERNS = new Set(["none", "5", "6", "8", "multi"]);

/** Internal editing metadata and nested objects are not customer specs; surface public spec.attributes. */
export function publicSpecEntries(spec: SProduct["spec"]): [string, string][] {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return [];
  const entries: [string, string][] = [];
  const seen = new Set<string>();
  const push = (key: string, value: unknown) => {
    const trimmedKey = key.trim();
    if (
      !trimmedKey ||
      seen.has(trimmedKey.toLowerCase()) ||
      PRIVATE_SPEC_KEY.test(trimmedKey) ||
      HIDDEN_DISPLAY_SPEC_KEY.has(trimmedKey.toLowerCase()) ||
      !["string", "number", "boolean"].includes(typeof value)
    ) {
      return;
    }
    const text = String(value).replace(/\s+/g, " ").trim();
    if (!text) return;
    seen.add(trimmedKey.toLowerCase());
    entries.push([trimmedKey, text]);
  };
  const attrs = spec.attributes;
  if (attrs && typeof attrs === "object" && !Array.isArray(attrs)) {
    for (const [k, v] of Object.entries(attrs as Record<string, unknown>)) {
      push(k, v);
    }
  }
  for (const [key, value] of Object.entries(spec)) {
    if (key === "attributes") continue;
    push(key, value);
  }
  return entries;
}

function sanitizeStorefrontOptions(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.enabled !== "boolean") return undefined;
  const out: Record<string, unknown> = { enabled: rec.enabled };
  if (typeof rec.label === "string" && rec.label.trim()) {
    out.label = rec.label.trim();
  }
  if (Array.isArray(rec.hole_patterns)) {
    const patterns = Array.from(
      new Set(rec.hole_patterns.filter((p): p is string => typeof p === "string" && VALID_HOLE_PATTERNS.has(p))),
    );
    if (patterns.length > 0) out.hole_patterns = patterns;
  }
  if (Array.isArray(rec.custom_choices)) {
    const choices = Array.from(
      new Set(
        rec.custom_choices
          .filter((c): c is string => typeof c === "string")
          .map((c) => c.trim())
          .filter(Boolean),
      ),
    );
    if (choices.length > 0) out.custom_choices = choices;
  }
  return out;
}

function sanitizePublicProduct(product: SProduct): SProduct {
  const allowed = new Set(publicSpecEntries(product.spec).map(([key]) => key));
  const cleanSpec: Record<string, unknown> | null = product.spec
    ? Object.fromEntries(Object.entries(product.spec).filter(([key]) => allowed.has(key)))
    : null;
  if (product.spec && typeof product.spec === "object" && !Array.isArray(product.spec)) {
    if (cleanSpec && product.spec.attributes && typeof product.spec.attributes === "object" && !Array.isArray(product.spec.attributes)) {
      const cleanAttrs = Object.fromEntries(
        Object.entries(product.spec.attributes as Record<string, unknown>).filter(([key, value]) => {
          const trimmedKey = key.trim();
          return (
            Boolean(trimmedKey) &&
            !PRIVATE_SPEC_KEY.test(trimmedKey) &&
            !HIDDEN_DISPLAY_SPEC_KEY.has(trimmedKey.toLowerCase()) &&
            ["string", "number", "boolean"].includes(typeof value)
          );
        }),
      );
      if (Object.keys(cleanAttrs).length > 0) cleanSpec.attributes = cleanAttrs;
    }
    if (typeof product.spec.is_supplier_item === "boolean" && cleanSpec) {
      cleanSpec.is_supplier_item = product.spec.is_supplier_item;
    }
    if (typeof product.spec.supplier_stock_mode === "string" && product.spec.supplier_stock_mode.trim() && cleanSpec) {
      cleanSpec.supplier_stock_mode = product.spec.supplier_stock_mode.trim();
    }
  }
  const sfOpts = sanitizeStorefrontOptions(product.spec?.storefront_options);
  return {
    ...product,
    images: resolveCatalogImageUrls(product.images),
    spec: sfOpts ? { ...(cleanSpec ?? {}), storefront_options: sfOpts } : cleanSpec,
  };
}

function slimPublicListingProduct(product: SProduct): SProduct {
  const firstImg = Array.isArray(product.images)
    ? product.images.find((x): x is string => typeof x === "string" && x.trim().length > 0)
    : undefined;
  const isSupplier = product.spec?.is_supplier_item === true;
  const stockMode =
    typeof product.spec?.supplier_stock_mode === "string" && product.spec.supplier_stock_mode.trim()
      ? product.spec.supplier_stock_mode.trim()
      : undefined;
  const slimSpec =
    isSupplier || stockMode
      ? {
          ...(isSupplier ? { is_supplier_item: true } : {}),
          ...(stockMode ? { supplier_stock_mode: stockMode } : {}),
        }
      : null;

  return {
    id: product.id,
    sku: product.sku,
    name_th: product.name_th,
    name_en: product.name_en ?? null,
    description_th: null,
    description_en: null,
    brand: product.brand ?? null,
    unit: product.unit ?? null,
    price: product.price,
    discount_value: product.discount_value ?? null,
    discount_type: product.discount_type ?? null,
    weight_kg: null,
    images: firstImg ? [resolveCatalogImageUrl(firstImg)] : null,
    spec: slimSpec,
    tags: null,
    feature_tags: null,
    is_featured: Boolean(product.is_featured),
    min_order_qty: product.min_order_qty ?? null,
    category_slug: product.category_slug ?? null,
    category_name_th: null,
    category_name_en: null,
    group_id: product.group_id ?? null,
    group_name: product.group_name ?? null,
    in_stock: Boolean(product.in_stock),
    stock_qty: Number(product.stock_qty ?? 0),
    updated_at: product.updated_at ?? null,
  };
}

export function featuresOf(p: SProduct): string[] {
  const out: string[] = [];
  if (p.brand) out.push(`แบรนด์: ${p.brand}`);
  if (p.category_name_th) out.push(`หมวดหมู่: ${p.category_name_th}`);
  for (const t of p.feature_tags ?? []) if (t && String(t).trim()) out.push(String(t));
  for (const t of p.tags ?? []) if (t && String(t).trim()) out.push(String(t));
  for (const [key, value] of publicSpecEntries(p.spec)) {
    const k = key.trim().toLowerCase();
    if (p.brand && (k === "brand" || k === "แบรนด์")) continue;
    out.push(`${key}: ${value}`);
  }
  if (p.unit) out.push(`หน่วยจำหน่าย: ${p.unit}`);
  if (p.min_order_qty && p.min_order_qty > 1)
    out.push(`สั่งขั้นต่ำ: ${p.min_order_qty} ${p.unit || "ชิ้น"}`);
  return Array.from(new Set(out)).slice(0, 8);
}

export function specRows(p: SProduct): [string, string][] {
  const rows: [string, string][] = [["รหัสสินค้า (SKU)", p.sku]];
  for (const [key, value] of publicSpecEntries(p.spec)) {
    const k = key.trim().toLowerCase();
    if (p.brand && (k === "brand" || k === "แบรนด์")) continue;
    rows.push([key, value]);
  }
  if (p.brand) rows.push(["แบรนด์", p.brand]);
  if (p.category_name_th) rows.push(["หมวดหมู่", p.category_name_th]);
  if (p.unit) rows.push(["หน่วยจำหน่าย", p.unit]);
  if (p.weight_kg) rows.push(["น้ำหนักต่อหน่วย", `${p.weight_kg} กก.`]);
  if (p.min_order_qty && p.min_order_qty > 1)
    rows.push(["จำนวนสั่งขั้นต่ำ", `${p.min_order_qty} ${p.unit || "ชิ้น"}`]);
  // de-dupe by key, keep first
  const seen = new Set<string>();
  return rows.filter(([k]) => (seen.has(k) ? false : (seen.add(k), true)));
}

export function faqOf(p: SProduct, org: OrgInfo): { q: string; a: string }[] {
  const unit = p.unit || "ชิ้น";
  const name = p.name_th;
  const faqs: { q: string; a: string }[] = [];
  faqs.push({
    q: `${name} ราคาเท่าไหร่?`,
    a: `ราคา ${formatTHB(effectivePrice(p))} ต่อ ${unit} (ยังไม่รวมภาษีมูลค่าเพิ่ม 7%)${
      p.min_order_qty && p.min_order_qty > 1 ? ` สั่งซื้อขั้นต่ำ ${p.min_order_qty} ${unit}` : ""
    } สอบถามราคาขายส่งหรือขอใบเสนอราคาได้กับทีมงาน ${org.business_name}.`,
  });
  faqs.push({
    q: `${name} มีพร้อมส่งหรือต้องสั่งผลิต?`,
    a: p.in_stock
      ? `สถานะที่แสดงในระบบของ ${name} คือ${p.spec?.is_supplier_item === true ? "พร้อมจัดส่ง" : "พร้อมขาย"} โปรดส่งคำขอใบเสนอราคาเพื่อให้ทีมงานยืนยันจำนวนและกำหนดส่งอีกครั้ง.`
      : `สถานะที่แสดงในระบบของ ${name} คือ${p.spec?.is_supplier_item === true ? "สั่งจอง / สอบถามสต็อก" : "สั่งผลิต/สั่งจอง"} ทีมงานจะตรวจสอบจำนวนและกำหนดส่งแล้วแจ้งกลับ.`,
  });
  // วิธีใช้งาน
  const usage = descriptionBullets(p).find(
    (b) => /เหมาะ|ใช้สำหรับ|สำหรับงาน|ขัด|ลบรอย|สร้างลาย|เก็บผิว/.test(b) && !SPECISH.test(b),
  );
  faqs.push({
    q: `${name} ใช้งานอย่างไร?`,
    a: `ตรวจสอบฉลากหรือเอกสารผู้ผลิตของ ${name} ให้ตรงกับชนิดเครื่องมือ ขนาด ระบบยึด วัสดุชิ้นงาน และความเร็วรอบที่อนุญาต${
      usage ? ` ข้อมูลรายการสินค้าระบุว่า ${usage.replace(/^เหมาะสำหรับ\s*/u, "เหมาะสำหรับ")}` : ""
    } ใช้ guard และ PPE ตามคู่มือเครื่องมือและข้อกำหนดความปลอดภัยของหน้างาน.`,
  });

  // ใช้กับวัสดุอะไร
  const mats = (p.feature_tags ?? []).filter(Boolean);
  const cat = p.category_name_th || p.group_name;
  if (mats.length || cat) {
    faqs.push({
      q: `${name} ใช้กับวัสดุหรืองานอะไรได้บ้าง?`,
      a: `${mats.length ? `รายการสินค้าระบุแท็กวัสดุ ${mats.join(", ")}` : `สินค้าอยู่ในกลุ่ม ${cat}`}. ควรตรวจสอบเอกสารของรุ่นจริงก่อนใช้ เพราะชื่อหมวดหรือแท็กไม่ยืนยันความเหมาะสมกับทุกกระบวนการ.`,
    });
  }

  // ซื้อที่ไหน / ใกล้บ้าน / ส่งทั่วประเทศ
  faqs.push({
    q: `ซื้อ ${name} ได้ที่ไหน? มีร้านใกล้บ้านไหม?`,
    a: `หยิบสินค้าใส่ตะกร้าแล้วส่งคำขอใบเสนอราคาผ่านเว็บไซต์ได้ ทีมงาน ${org.business_name} จะยืนยันราคา จำนวน และเงื่อนไขการจัดส่ง${org.phone ? ` หรือสอบถามได้ที่ โทร ${org.phone}` : ""}.`,
  });

  // ราคาขายส่ง
  faqs.push({
    q: `${name} มีราคาขายส่งไหม?`,
    a: `ระบุจำนวนที่ต้องการในคำขอใบเสนอราคา ทีมงานจะตรวจสอบราคาและเงื่อนไขตามจำนวนแล้วแจ้งกลับ.`,
  });

  return faqs;
}

/** Auto-composed long-form article (≥500 words) for the bottom of each product
 *  page — SEO + AEO. Built from the product's real data + category know-how;
 *  headings are answer-first so AI search overviews can lift them. */
export function productArticle(
  p: SProduct,
  org: OrgInfo,
): { h: string; body: string[] }[] {
  const name = p.name_th;
  const brand = p.brand ? `${p.brand} ` : "";
  const type = detectType(name, p.category_name_th || p.group_name);
  const unit = p.unit || "ชิ้น";
  const mats = (p.feature_tags ?? []).filter(Boolean);
  const matText = mats.length ? mats.join(", ") : "งานขัด เจียร ตัด และเก็บผิวชิ้นงาน";
  const usage = descriptionBullets(p).find(
    (b) => /เหมาะ|ใช้สำหรับ|สำหรับงาน|ขัด|ลอกสนิม|สร้างลาย|เก็บผิว/.test(b) && !SPECISH.test(b),
  );
  const price = formatTHB(effectivePrice(p));
  const cat = p.category_name_th || p.group_name || "วัสดุงานขัด/เจียร";
  const stockLine = p.in_stock
    ? `สถานะที่แสดงในระบบคือ${p.spec?.is_supplier_item === true ? "พร้อมจัดส่ง" : "พร้อมขาย"} โดยทีมงานจะยืนยันจำนวนและกำหนดส่งอีกครั้ง`
    : `สถานะที่แสดงในระบบคือ${p.spec?.is_supplier_item === true ? "สั่งจอง / สอบถามสต็อก" : "สั่งผลิต/สั่งจอง"} โดยทีมงานจะตรวจสอบจำนวนและกำหนดส่งแล้วแจ้งกลับ`;

  let howto: string;
  if (/กระดาษทราย|จานทราย/.test(type)) {
    howto = `เบอร์ (#) ใช้บอกระดับความหยาบของเม็ดขัด โดยทั่วไปเลขน้อยหยาบกว่าและเลขมากละเอียดกว่า ก่อนใช้ ${name} ให้ยืนยันเบอร์ ขนาด ระบบยึด วัสดุชิ้นงาน และข้อกำหนดของรุ่นจากฉลากหรือเอกสารผู้ผลิต แล้วทดลองในพื้นที่เล็กก่อนใช้กับงานจริง`;
  } else if (/ใบตัด/.test(type)) {
    howto = `ก่อนใช้ ${name} ให้ตรวจชนิดงาน วัสดุ ขนาดรูยึด เส้นผ่านศูนย์กลาง และ Max RPM บนฉลากให้ตรงกับเครื่องมือ ห้ามใช้เกินค่าที่ผู้ผลิตกำหนด และต้องใช้ guard กับ PPE ตามคู่มือเครื่องมือและข้อกำหนดของหน้างาน`;
  } else if (/ใบเจียร|หินเจียร/.test(type)) {
    howto = `ก่อนใช้ ${name} ให้ตรวจชนิดงาน วัสดุ ขนาด ระบบยึด และ Max RPM บนฉลากให้ตรงกับเครื่องเจียร ปฏิบัติตามมุมใช้งานและแรงกดที่ผู้ผลิตระบุ พร้อมใช้ guard และ PPE ตามข้อกำหนดความปลอดภัย`;
  } else if (/ใยขัด|สก๊อตไบร์ท/.test(type)) {
    howto = `ก่อนใช้ ${name} ให้ยืนยันเกรดความหยาบ รูปแบบสินค้า วัสดุชิ้นงาน ระบบยึด และความเร็วรอบจากฉลากหรือเอกสารผู้ผลิต ควรทดลองกับพื้นที่เล็กและตรวจผิวงานเป็นระยะ`;
  } else {
    howto = `ก่อนใช้ ${name} ให้ตรวจชนิดวัสดุ ขั้นตอนงาน ขนาด ระบบยึด และข้อจำกัดของเครื่องมือจากฉลากหรือเอกสารผู้ผลิต ไม่ควรเลือกจากชื่อสินค้าหรือหมวดหมู่เพียงอย่างเดียว`;
  }

  return [
    {
      h: `${name} คืออะไร และเหมาะกับงานแบบไหน`,
      body: [
        `${name} ${brand}เป็น${type}ในรายการสินค้าของ ${org.business_name}${usage ? ` โดยรายละเอียดสินค้าระบุว่า ${usage}` : ""}${mats.length ? ` และมีแท็กวัสดุ ${matText}` : ""} ข้อมูลดังกล่าวใช้ช่วยคัดตัวเลือกเบื้องต้นและควรตรวจสอบกับฉลากหรือเอกสารของรุ่นจริงก่อนใช้งาน`,
        `ราคาที่แสดงของ ${name} คือ ${price} ต่อ ${unit} (ยังไม่รวมภาษีมูลค่าเพิ่ม 7%) ${stockLine} สินค้าอยู่ในกลุ่ม ${cat}`,
      ],
    },
    {
      h: `เลือกและใช้งาน ${name} อย่างไรให้ได้ผลดีที่สุด`,
      body: [howto],
    },
    {
      h: `${name} ใช้กับวัสดุหรืองานอะไรได้บ้าง`,
      body: [
        `${mats.length ? `ข้อมูลรายการสินค้าระบุแท็กวัสดุ ${matText}` : `รายการนี้อยู่ในกลุ่ม ${cat}`} แต่แท็กและชื่อหมวดไม่ใช่การยืนยันว่าใช้ได้กับทุกชิ้นงาน ควรเทียบรุ่น ขนาด เบอร์ backing ระบบยึด และ Max RPM กับเอกสารผู้ผลิต หากข้อมูลไม่ครบสามารถส่งรายละเอียดเครื่องมือและวัสดุชิ้นงานให้ทีมงานช่วยตรวจตัวเลือก`,
      ],
    },
    {
      h: `ข้อควรระวังและความปลอดภัยในการใช้ ${name}`,
      body: [
        `ตรวจสภาพ ${name} และเครื่องมือก่อนใช้ทุกครั้ง ใช้ guard และ PPE ที่เหมาะกับความเสี่ยงของงาน ติดตั้งตามคู่มือ และห้ามใช้เกิน Max RPM หรือข้อจำกัดอื่นที่ระบุบนสินค้าและเครื่องมือ หากฉลากหรือข้อมูลสำคัญไม่ชัดเจนให้หยุดใช้และยืนยันกับผู้ผลิตหรือทีมงานก่อน`,
      ],
    },
    {
      h: `ทำไมต้องเลือก ${brand ? p.brand + " " : ""}จาก ${org.business_name}`,
      body: [
        `${org.business_name} แสดงชื่อสินค้า SKU ราคา หน่วยขาย สถานะ และข้อมูลสเปกที่มีอยู่ในระบบเพื่อช่วยตรวจสอบก่อนขอใบเสนอราคา สำหรับข้อมูลที่ยังไม่ครบ ทีมงานจะช่วยยืนยันรุ่น จำนวน และเงื่อนไขการจัดส่งก่อนสั่งซื้อ`,
      ],
    },
    {
      h: `สั่งซื้อ ${name} และขอใบเสนอราคาอย่างไร`,
      body: [
        `กด "หยิบใส่ตะกร้า" แล้วส่งคำขอใบเสนอราคาผ่านเว็บไซต์ พร้อมระบุจำนวนและรายละเอียดงานที่จำเป็น ทีมงาน ${org.business_name} จะติดต่อกลับเพื่อยืนยันราคา จำนวน และเงื่อนไขการจัดส่ง${org.phone ? ` หรือสอบถามได้ที่ โทร ${org.phone}` : ""}`,
      ],
    },
  ];
}

/** Pick the most common values of a key across products (for collection copy). */
function topValues(values: (string | null | undefined)[], limit = 4): string[] {
  const counts = new Map<string, number>();
  for (const v of values) {
    const s = (v || "").trim();
    if (!s) continue;
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map((e) => e[0]);
}

/**
 * Auto SEO/AEO article for a COLLECTION page (category or product group).
 * Composed from the real products inside the collection — types, brands,
 * materials, price range, stock — so it is factual and unique per page, and
 * regenerates automatically as the catalog changes. ~400+ words.
 */
export function collectionArticle(
  name: string,
  kind: "category" | "group",
  products: SProduct[],
  org: OrgInfo,
): { h: string; body: string[] }[] {
  const count = products.length;
  const kindWord = kind === "category" ? "หมวดหมู่" : "กลุ่มสินค้า";
  const types = topValues(products.map((p) => detectType(p.name_th, p.category_name_th || p.group_name)), 4);
  const brands = topValues(products.map((p) => p.brand), 5);
  const mats = topValues(products.flatMap((p) => p.feature_tags ?? []), 6);
  const inStock = products.filter((p) => p.in_stock).length;
  const prices = products.map((p) => effectivePrice(p)).filter((n) => n > 0);
  const lo = prices.length ? formatTHB(Math.min(...prices)) : "";
  const hi = prices.length ? formatTHB(Math.max(...prices)) : "";
  const typeText = types.length ? types.join(" · ") : "วัสดุงานขัด เจียร ตัด";
  const brandText = brands.length ? brands.join(", ") : "รายการที่ยังไม่ระบุแบรนด์";
  const matText = mats.length ? mats.join(", ") : "รายการที่ยังไม่ระบุแท็กวัสดุ";

  // type-aware selection guidance for the collection
  let howto: string;
  if (types.some((t) => /กระดาษทราย|จานทราย/.test(t))) {
    howto = `เปรียบเทียบเบอร์ความหยาบ (#) ขนาด รูปแบบ backing ระบบยึด และวัสดุชิ้นงานก่อนเลือก โดยทั่วไปเลขเบอร์น้อยหยาบกว่าและเลขมากละเอียดกว่า แต่ต้องยืนยันช่วงเบอร์และการใช้งานจากข้อมูลของรุ่นจริง`;
  } else if (types.some((t) => /ใบตัด/.test(t))) {
    howto = `ตรวจชนิดวัสดุ ขนาดเส้นผ่านศูนย์กลาง ความหนา รูยึด และ Max RPM ของใบตัดให้ตรงกับเครื่องมือและงานจริง โดยยึดฉลากหรือเอกสารผู้ผลิตเป็นหลัก`;
  } else if (types.some((t) => /ใบเจียร|หินเจียร/.test(t))) {
    howto = `ตรวจชนิดวัสดุ ขนาด รูยึด รูปแบบใบ และ Max RPM ของใบเจียรหรือหินเจียรให้ตรงกับเครื่องมือ พร้อมยืนยันมุมและวิธีใช้จากฉลากหรือเอกสารผู้ผลิต`;
  } else if (types.some((t) => /ใยขัด|สก๊อตไบร์ท/.test(t))) {
    howto = `เปรียบเทียบเกรดความหยาบ รูปแบบสินค้า ขนาด ระบบยึด วัสดุชิ้นงาน และความเร็วรอบจากข้อมูลของรุ่นจริง ไม่ควรเลือกจากสีหรือชื่อกลุ่มเพียงอย่างเดียว`;
  } else {
    howto = `การเลือกสินค้าใน${kindWord} ${name} ควรเทียบชนิดวัสดุ ขั้นตอนงาน ขนาด ระบบยึด และข้อจำกัดของเครื่องมือกับฉลากหรือเอกสารผู้ผลิตของรุ่นจริง`;
  }

  return [
    {
      h: `${name} — รวมสินค้าอะไรบ้าง`,
      body: [
        `${name} เป็น${kindWord}งานขัด เจียร ตัด ของ ${org.business_name} ที่รวบรวมไว้ ${count} รายการ ครอบคลุม ${typeText} จากแบรนด์ ${brandText} เหมาะสำหรับช่างมืออาชีพ โรงงานอุตสาหกรรม และงานซ่อมบำรุง ${
          inStock > 0 ? `ระบบแสดงสถานะพร้อมขาย ${inStock} รายการ ` : ""
        }${lo && hi ? `ราคาที่แสดงอยู่ในช่วง ${lo}–${hi} (ยังไม่รวมภาษีมูลค่าเพิ่ม 7%) ` : ""}สถานะ ราคา และกำหนดส่งต้องยืนยันในใบเสนอราคาอีกครั้ง`,
      ],
    },
    {
      h: `วิธีเลือก ${name} ให้เหมาะกับงาน`,
      body: [howto],
    },
    {
      h: `${name} ใช้กับงานและวัสดุอะไรได้บ้าง`,
      body: [
        `แท็กวัสดุที่พบในรายการของ ${name} ได้แก่ ${matText} ข้อมูลนี้ใช้สำหรับคัดกรองเบื้องต้นเท่านั้น เพราะสินค้าแต่ละรุ่นอาจรองรับวัสดุ เครื่องมือ และเงื่อนไขต่างกัน ควรตรวจรายละเอียดของรุ่นจริงหรือส่งข้อมูลชิ้นงานให้ทีมงานช่วยตรวจตัวเลือก`,
      ],
    },
    {
      h: `ทำไมต้องเลือก ${name} กับ ${org.business_name}`,
      body: [
        `${org.business_name} แสดงรายการสินค้า SKU ราคา หน่วยขาย สถานะ และข้อมูลสเปกที่มีอยู่ในระบบ เพื่อให้เปรียบเทียบก่อนส่งคำขอใบเสนอราคา หากข้อมูลรุ่นใดยังไม่ครบ ทีมงานจะช่วยตรวจรายละเอียด จำนวน และเงื่อนไขการจัดส่งก่อนยืนยันคำสั่งซื้อ`,
      ],
    },
    {
      h: `สั่งซื้อและขอใบเสนอราคา ${name}`,
      body: [
        `เลือกสินค้าที่ต้องการใน ${name} กด "หยิบใส่ตะกร้า" แล้วส่งคำขอใบเสนอราคาผ่านเว็บไซต์ได้ทันที ทีมงาน ${org.business_name} จะติดต่อกลับเพื่อยืนยันราคา จำนวน และการจัดส่ง รองรับทั้งลูกค้าปลีกและลูกค้าโครงการ/โรงงานที่ต้องการสั่งซื้อจำนวนมาก${org.phone ? ` สอบถามเพิ่มเติม โทร ${org.phone}` : ""}`,
      ],
    },
  ];
}
