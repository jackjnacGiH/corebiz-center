import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.110.2";
import { buildCorsHeaders, requireStaff, timingSafeEqualStr } from "../_shared/staff-auth.mjs";
import {
  buildBilingualTitles,
  computeSupplierPrice,
  pickSupplierSourcePrice,
} from "./pricing.ts";
import type {
  NormalizedSupplierProduct,
  SupplierCategoryMapRow,
  SupplierFetchPageResult,
  SupplierSourceConfig,
} from "./adapters/types.ts";
import { woocommerceStoreApiAdapter } from "./adapters/woocommerce-store-api.ts";
import { lnwshopHtmlAdapter } from "./adapters/lnwshop-html.ts";
import { magento2HtmlAdapter } from "./adapters/magento2-html.ts";
import {
  SUPPLIER_CODE_RE,
  SupplierImageMirror,
  sha1Hex,
  validateUploadImagePayload,
} from "./images.ts";
import { buildProductGroupPlans, buildSupplierGroupKey } from "./grouping.ts";
import { normalizeIngestBatchItem, type IngestBatchItemInput } from "./ingest.ts";

const OVERLAP_WINDOW_MS = 120_000;
const DB_PAGE_SIZE = 1000;

interface SyncRequestBody {
  action?: "list_mirrored_images" | "upload_image" | "ingest_batch";
  supplier_id?: string;
  supplier_code?: string;
  mode?: "delta" | "full";
  trigger?: "cron" | "manual" | "cli";
  resume_run_id?: string;
  run_id?: string;
  max_pages_per_call?: number;
  category_ids?: Array<number | string>;
  dry_run?: boolean;
  // upload_image fields
  filename?: string;
  content_type?: string;
  base64?: string;
  // ingest_batch fields
  is_final_batch?: boolean;
  total_pages?: number;
  fetched_count?: number;
  images_mirrored?: number;
  items?: IngestBatchItemInput[];
}

interface ExistingLinkRow {
  id: string;
  product_id: string;
  external_id: string;
  external_sku: string;
  external_category_ids: string[];
  content_hash: string | null;
  manual_price_override: boolean;
  sync_status: string;
}

interface ExistingProductRow {
  id: string;
  sku: string;
  status: string;
  price: number;
  cost: number | null;
  discount_value: number;
  discount_type: string;
  group_id: string | null;
  category_id: string | null;
  brand: string | null;
  name_th: string;
  images: string[] | null;
  spec: Record<string, unknown> | null;
}

interface ExistingInventoryRow {
  id: string;
  product_id: string;
  quantity: number;
}

interface CandidateItemWithMedia {
  item: NormalizedSupplierProduct;
  targetCategoryId: string;
  targetCategorySlug: string;
  mirroredUrls: string[];
  primaryHash: string | null;
}

function jsonResponse(
  body: unknown,
  status = 200,
  corsHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

async function sha256Hex(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function authorizeRequest(
  req: Request,
  admin: SupabaseClient,
  serviceKey: string,
): Promise<{
  ok: true;
  trigger: "cron" | "manual" | "cli";
  actorId: string | null;
  secretUsed: string | null;
} | { ok: false; status: number; error: string }> {
  const providedSecret = req.headers.get("x-sync-secret")?.trim() ?? "";
  if (providedSecret) {
    const candidates = [
      Deno.env.get("SUPPLIER_SYNC_SECRET")?.trim() ?? "",
      Deno.env.get("INVENTORY_SYNC_SECRET")?.trim() ?? "",
    ].filter(Boolean);

    if (candidates.some((c) => timingSafeEqualStr(providedSecret, c))) {
      return { ok: true, trigger: "cron", actorId: null, secretUsed: providedSecret };
    }

    const { data: vaultSecret } = await admin.rpc("get_supplier_sync_secret");
    if (
      typeof vaultSecret === "string" &&
      vaultSecret.trim() &&
      timingSafeEqualStr(providedSecret, vaultSecret.trim())
    ) {
      return { ok: true, trigger: "cron", actorId: null, secretUsed: providedSecret };
    }

    return { ok: false, status: 401, error: "unauthorized" };
  }

  const staffCheck = await requireStaff(admin, req, ["owner", "admin", "staff"], serviceKey);
  if ("error" in staffCheck) {
    return { ok: false, status: staffCheck.status ?? 401, error: staffCheck.error ?? "unauthorized" };
  }
  return {
    ok: true,
    trigger: "manual",
    actorId: staffCheck.actor?.id ?? null,
    secretUsed: null,
  };
}

async function fetchAllRows<T>(
  queryFactory: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += DB_PAGE_SIZE) {
    const { data, error } = await queryFactory(from, from + DB_PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < DB_PAGE_SIZE) break;
  }
  return rows;
}

function resolveAdapter(source: SupplierSourceConfig) {
  if (source.adapter_type === "woocommerce_store_api") return woocommerceStoreApiAdapter;
  if (source.adapter_type === "custom_feed" && source.config?.provider === "lnwshop_html") {
    return lnwshopHtmlAdapter;
  }
  if (source.adapter_type === "custom_feed" && source.config?.provider === "magento2_html") {
    return magento2HtmlAdapter;
  }
  throw new Error(`Unsupported supplier adapter_type: ${source.adapter_type}`);
}

function resolveActiveCategoryScope(
  bodyCategoryIds: Array<number | string> | undefined,
  source: SupplierSourceConfig,
): { activeCategoryIds: string[]; activeCategorySet: Set<string>; scopeKey: string } {
  const rawList = Array.isArray(bodyCategoryIds)
    ? bodyCategoryIds
    : Array.isArray(source.config?.active_category_ids)
    ? source.config.active_category_ids
    : [];
  const activeCategoryIds = rawList
    .map((v) => String(v ?? "").trim())
    .filter((v) => v.length > 0 && v !== "0");
  const activeCategorySet = new Set(activeCategoryIds);
  const scopeKey = activeCategoryIds.length > 0
    ? [...activeCategoryIds].sort().join(",")
    : `root:${source.config?.root_category_id ?? "all"}`;
  return { activeCategoryIds, activeCategorySet, scopeKey };
}

async function loadSupplierSource(
  admin: SupabaseClient,
  body: SyncRequestBody,
): Promise<SupplierSourceConfig | null> {
  let sourceQuery = admin.from("supplier_sources").select("*");
  if (body.supplier_id) {
    sourceQuery = sourceQuery.eq("id", body.supplier_id);
  } else {
    sourceQuery = sourceQuery.eq("code", (body.supplier_code ?? "sunrise").trim());
  }
  const { data, error } = await sourceQuery.maybeSingle();
  if (error || !data) return null;
  return data as SupplierSourceConfig;
}

async function loadCategoryMappings(admin: SupabaseClient, supplierId: string) {
  const { data: mapRows, error: mapErr } = await admin
    .from("supplier_category_maps")
    .select("id, supplier_id, external_category_id, external_category_slug, external_category_name, target_category_id, priority, is_active")
    .eq("supplier_id", supplierId)
    .eq("is_active", true)
    .order("priority", { ascending: true });
  if (mapErr) throw new Error(mapErr.message);

  const { data: categoryRows, error: catErr } = await admin
    .from("categories")
    .select("id, slug, name_th")
    .eq("is_active", true);
  if (catErr) throw new Error(catErr.message);

  const categorySlugById = new Map<string, string>();
  const categoryNameThById = new Map<string, string>();
  for (const c of (categoryRows ?? []) as Array<{ id: string; slug: string; name_th: string | null }>) {
    categorySlugById.set(c.id, c.slug);
    if (c.name_th) categoryNameThById.set(c.id, c.name_th.trim());
  }

  const categoryMapByExtId = new Map<string, { targetCategoryId: string; targetSlug: string; priority: number }>();
  for (const m of (mapRows ?? []) as SupplierCategoryMapRow[]) {
    const slug = categorySlugById.get(m.target_category_id);
    if (!slug) continue;
    categoryMapByExtId.set(String(m.external_category_id), {
      targetCategoryId: m.target_category_id,
      targetSlug: slug,
      priority: Number(m.priority ?? 50),
    });
  }

  return { categorySlugById, categoryNameThById, categoryMapByExtId };
}

function resolveBestCategory(
  externalCategoryIds: string[],
  activeCategorySet: Set<string>,
  categoryMapByExtId: Map<string, { targetCategoryId: string; targetSlug: string; priority: number }>,
): { targetCategoryId: string; targetSlug: string } | null {
  if (
    activeCategorySet.size > 0 &&
    !externalCategoryIds.some((cid) => activeCategorySet.has(cid))
  ) {
    return null;
  }
  let bestMap: { targetCategoryId: string; targetSlug: string; priority: number } | null = null;
  for (const extCatId of externalCategoryIds) {
    if (activeCategorySet.size > 0 && !activeCategorySet.has(extCatId)) continue;
    const mapped = categoryMapByExtId.get(extCatId);
    if (!mapped) continue;
    if (!bestMap || mapped.priority < bestMap.priority) {
      bestMap = mapped;
    }
  }
  return bestMap ? { targetCategoryId: bestMap.targetCategoryId, targetSlug: bestMap.targetSlug } : null;
}

/**
 * Shared diff-only upsert, deterministic grouping, virtual-warehouse stock sync,
 * and missing-SKU archival used by both pull mode and `ingest_batch` push mode.
 */
async function processSupplierItems(params: {
  admin: SupabaseClient;
  source: SupplierSourceConfig;
  categorySlugById: Map<string, string>;
  categoryNameThById: Map<string, string>;
  candidateItems: CandidateItemWithMedia[];
  activeCategorySet: Set<string>;
  seenExternalIds: Set<string>;
  archiveMissing: boolean;
  dryRun: boolean;
}): Promise<{
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  archivedCount: number;
}> {
  const {
    admin,
    source,
    categorySlugById,
    categoryNameThById,
    candidateItems,
    activeCategorySet,
    seenExternalIds,
    archiveMissing,
    dryRun,
  } = params;

  let createdCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  let archivedCount = 0;

  const existingLinks = await fetchAllRows<ExistingLinkRow>((from, to) =>
    admin
      .from("supplier_product_links")
      .select("id, product_id, external_id, external_sku, external_category_ids, content_hash, manual_price_override, sync_status")
      .eq("supplier_id", source.id)
      .order("id", { ascending: true })
      .range(from, to),
  );
  const linkByExternalId = new Map<string, ExistingLinkRow>();
  const linkedProductIds = new Set<string>();
  for (const l of existingLinks) {
    linkByExternalId.set(l.external_id, l);
    linkedProductIds.add(l.product_id);
  }

  const candidateSkus = candidateItems.map((c) => c.item.sku);
  const existingProductsBySku = new Map<string, ExistingProductRow>();
  const existingProductsById = new Map<string, ExistingProductRow>();
  const existingProductsForSupplier: ExistingProductRow[] = [];

  if (linkedProductIds.size > 0 || candidateSkus.length > 0) {
    const allProducts = await fetchAllRows<ExistingProductRow>((from, to) =>
      admin
        .from("products")
        .select("id, sku, status, price, cost, discount_value, discount_type, group_id, category_id, brand, name_th, images, spec")
        .order("id", { ascending: true })
        .range(from, to),
    );
    const skuSet = new Set(candidateSkus);
    for (const p of allProducts) {
      if (linkedProductIds.has(p.id) || skuSet.has(p.sku)) {
        existingProductsBySku.set(p.sku, p);
        existingProductsById.set(p.id, p);
      }
      if (linkedProductIds.has(p.id)) {
        existingProductsForSupplier.push(p);
      }
    }
  }

  const existingInventory = await fetchAllRows<ExistingInventoryRow>((from, to) =>
    admin
      .from("inventory")
      .select("id, product_id, quantity")
      .eq("warehouse_id", source.warehouse_id)
      .is("variant_id", null)
      .order("id", { ascending: true })
      .range(from, to),
  );
  const invByProductId = new Map<string, ExistingInventoryRow>();
  for (const inv of existingInventory) {
    invByProductId.set(inv.product_id, inv);
  }

  const groupProducts = source.config?.group_products !== false;
  const groupIdBySku = new Map<string, string>();

  if (groupProducts) {
    // Build deterministic product_groups plans combining existing supplier products + current batch
    const groupCandidates = new Map<string, {
      sku: string;
      nameTh: string;
      brand: string | null;
      categorySlug: string;
      primaryImageHash: string | null;
      coverImageUrl: string | null;
    }>();

    for (const ep of existingProductsForSupplier) {
      const catSlug = ep.category_id ? (categorySlugById.get(ep.category_id) ?? "uncategorized") : "uncategorized";
      const firstImg = Array.isArray(ep.images) && ep.images.length > 0 ? ep.images[0] : null;
      const primaryHashMatch = firstImg?.match(/\/([a-z0-9-]+)\.[a-z0-9]+$/i)?.[1]?.toLowerCase() ??
        (firstImg ? await sha1Hex(firstImg) : null);
      groupCandidates.set(ep.sku, {
        sku: ep.sku,
        nameTh: ep.name_th,
        brand: ep.brand,
        categorySlug: catSlug,
        primaryImageHash: primaryHashMatch,
        coverImageUrl: firstImg,
      });
    }

    for (const c of candidateItems) {
      const bilingual = buildBilingualTitles(
        c.item.nameTh,
        categoryNameThById.get(c.targetCategoryId),
        c.item.nameEn,
      );
      groupCandidates.set(c.item.sku, {
        sku: c.item.sku,
        nameTh: bilingual.nameTh,
        brand: c.item.brand,
        categorySlug: c.targetCategorySlug,
        primaryImageHash: c.primaryHash,
        coverImageUrl: c.mirroredUrls[0] ?? null,
      });
    }

    const groupPlans = buildProductGroupPlans(source.code, [...groupCandidates.values()]);

    if (groupPlans.length > 0) {
      const { data: existingGroups } = await admin
        .from("product_groups")
        .select("id, name, cover_image");
      const groupByName = new Map<string, { id: string; cover_image: string | null }>();
      for (const g of (existingGroups ?? []) as Array<{ id: string; name: string; cover_image: string | null }>) {
        groupByName.set(g.name, { id: g.id, cover_image: g.cover_image });
      }

      for (const plan of groupPlans) {
        let resolvedGroupId: string | null = null;
        for (const sku of plan.skus) {
          const ep = existingProductsBySku.get(sku);
          if (ep?.group_id) {
            resolvedGroupId = ep.group_id;
            break;
          }
        }
        if (!resolvedGroupId) {
          const byName = groupByName.get(plan.name);
          if (byName) resolvedGroupId = byName.id;
        }

        if (!resolvedGroupId && !dryRun) {
          const { data: insertedGroup, error: grpErr } = await admin
            .from("product_groups")
            .insert({
              name: plan.name,
              cover_image: plan.coverImage,
              is_active: true,
              sort_order: 50,
            })
            .select("id")
            .single();
          if (grpErr) {
            console.warn(`product_groups insert skipped for ${plan.name}:`, grpErr.message);
          } else if (insertedGroup?.id) {
            resolvedGroupId = insertedGroup.id as string;
            groupByName.set(plan.name, { id: resolvedGroupId, cover_image: plan.coverImage });
          }
        }

        if (resolvedGroupId) {
          for (const sku of plan.skus) {
            groupIdBySku.set(sku, resolvedGroupId);
          }
        }
      }
    }

    // Backfill group_id on earlier supplier SKUs if a newly arrived SKU formed a 2+ group
    if (!dryRun && groupIdBySku.size > 0) {
      const candidateSkuSet = new Set(candidateSkus);
      for (const ep of existingProductsForSupplier) {
        if (candidateSkuSet.has(ep.sku)) continue;
        const targetGroupId = groupIdBySku.get(ep.sku) ?? null;
        if (targetGroupId && ep.group_id !== targetGroupId) {
          await admin
            .from("products")
            .update({ group_id: targetGroupId })
            .eq("id", ep.id);
        }
      }
    }
  }

  const nowIso = new Date().toISOString();
  for (const { item, targetCategoryId, targetCategorySlug, mirroredUrls, primaryHash } of candidateItems) {
    const existingLink = linkByExternalId.get(item.externalId) ?? null;
    const existingProduct =
      (existingLink ? existingProductsById.get(existingLink.product_id) : undefined) ??
      existingProductsBySku.get(item.sku) ??
      null;
    const existingInv = existingProduct ? invByProductId.get(existingProduct.id) ?? null : null;

    const groupId = groupProducts
      ? (groupIdBySku.get(item.sku) ?? existingProduct?.group_id ?? null)
      : null;
    const groupKey = groupProducts
      ? buildSupplierGroupKey({
          supplierCode: source.code,
          categorySlug: targetCategorySlug,
          primaryImageHash: primaryHash,
          brand: item.brand,
        })
      : null;

    const sourcePrice = pickSupplierSourcePrice(
      item.listPrice,
      item.webSalePrice,
      source.price_basis,
    );
    const computed = computeSupplierPrice(sourcePrice, {
      ...source,
      net_price_rounding_step: source.config?.net_price_rounding_step,
      net_price_rounding_mode: source.config?.net_price_rounding_mode,
    });

    const effectivePriceToWrite =
      existingLink?.manual_price_override && existingProduct
        ? Number(existingProduct.price)
        : computed.price;
    const effectiveDiscountType =
      existingLink?.manual_price_override && existingProduct
        ? existingProduct.discount_type
        : computed.discount_type;
    const effectiveDiscountValue =
      existingLink?.manual_price_override && existingProduct
        ? Number(existingProduct.discount_value)
        : computed.discount_value;
    const effectiveCost =
      existingLink?.manual_price_override && existingProduct
        ? Number(existingProduct.cost ?? computed.cost)
        : computed.cost;

    const spec: Record<string, unknown> = {
      is_supplier_item: true,
      supplier_code: source.code,
      supplier_stock_mode: item.stockMode,
      manufacturer_sku: item.externalSku,
      attributes: item.attributes,
      ...(groupKey ? { supplier_group_key: groupKey } : {}),
    };

    const bilingual = buildBilingualTitles(
      item.nameTh,
      categoryNameThById.get(targetCategoryId),
      item.nameEn,
    );

    const contentHash = await sha256Hex({
      sku: item.sku,
      name_th: bilingual.nameTh,
      name_en: bilingual.nameEn,
      description_th: item.descriptionTh,
      description_en: item.descriptionEn,
      category_id: targetCategoryId,
      group_id: groupId,
      brand: item.brand,
      unit: item.unit,
      price: effectivePriceToWrite,
      cost: effectiveCost,
      discount_type: effectiveDiscountType,
      discount_value: effectiveDiscountValue,
      images: mirroredUrls,
      spec,
      tags: item.rawTags,
      stock_qty: item.stockQty,
    });

    const stockUnchanged = existingInv
      ? Number(existingInv.quantity) === item.stockQty
      : false;
    const productUnchanged =
      Boolean(existingLink) &&
      Boolean(existingProduct) &&
      existingProduct?.status === "active" &&
      existingLink?.content_hash === contentHash &&
      existingLink?.sync_status === "active" &&
      stockUnchanged;

    if (productUnchanged) {
      unchangedCount++;
      continue;
    }

    if (dryRun) {
      if (existingProduct) updatedCount++;
      else createdCount++;
      continue;
    }

    const productPayload: Record<string, unknown> = {
      sku: item.sku,
      name_th: bilingual.nameTh,
      name_en: bilingual.nameEn,
      description_th: item.descriptionTh,
      description_en: item.descriptionEn,
      category_id: targetCategoryId,
      group_id: groupId,
      brand: item.brand,
      unit: item.unit,
      price: effectivePriceToWrite,
      cost: effectiveCost,
      discount_type: effectiveDiscountType,
      discount_value: effectiveDiscountValue,
      price_updated_at: nowIso,
      images: mirroredUrls,
      spec,
      tags: item.rawTags,
      status: "active",
    };

    let productId: string;
    if (existingProduct) {
      const { error: updErr } = await admin
        .from("products")
        .update(productPayload)
        .eq("id", existingProduct.id);
      if (updErr) throw new Error(`product update ${item.sku}: ${updErr.message}`);
      productId = existingProduct.id;
      updatedCount++;
    } else {
      const { data: insProd, error: insErr } = await admin
        .from("products")
        .insert(productPayload)
        .select("id")
        .single();
      if (insErr || !insProd) {
        throw new Error(`product insert ${item.sku}: ${insErr?.message ?? "unknown"}`);
      }
      productId = insProd.id as string;
      createdCount++;
    }

    if (!existingInv) {
      const { error: invInsErr } = await admin.from("inventory").insert({
        product_id: productId,
        warehouse_id: source.warehouse_id,
        quantity: item.stockQty,
        reserved: 0,
        reorder_level: 0,
        last_synced_at: nowIso,
      });
      if (invInsErr) throw new Error(`inventory insert ${item.sku}: ${invInsErr.message}`);
    } else if (!stockUnchanged) {
      const { error: invUpdErr } = await admin
        .from("inventory")
        .update({ quantity: item.stockQty, last_synced_at: nowIso })
        .eq("id", existingInv.id);
      if (invUpdErr) throw new Error(`inventory update ${item.sku}: ${invUpdErr.message}`);
    }

    const { error: linkErr } = await admin
      .from("supplier_product_links")
      .upsert(
        {
          supplier_id: source.id,
          product_id: productId,
          external_id: item.externalId,
          external_sku: item.externalSku,
          external_category_ids: item.externalCategoryIds,
          source_url: item.sourceUrl,
          source_price: item.listPrice,
          source_sale_price: item.webSalePrice,
          source_cost: computed.cost,
          source_image_url: item.imageUrls[0] ?? null,
          content_hash: contentHash,
          manual_price_override: existingLink?.manual_price_override ?? false,
          sync_status: "active",
          last_seen_at: nowIso,
          last_synced_at: nowIso,
        },
        { onConflict: "supplier_id,external_id" },
      );
    if (linkErr) throw new Error(`supplier link upsert ${item.sku}: ${linkErr.message}`);
  }

  if (archiveMissing) {
    for (const link of existingLinks) {
      if (link.sync_status !== "active") continue;
      if (seenExternalIds.has(link.external_id)) continue;
      if (
        activeCategorySet.size > 0 &&
        !(link.external_category_ids ?? []).some((cid) => activeCategorySet.has(cid))
      ) {
        continue;
      }
      archivedCount++;
      if (dryRun) continue;

      await admin
        .from("supplier_product_links")
        .update({ sync_status: "missing", last_synced_at: nowIso })
        .eq("id", link.id);

      const inv = invByProductId.get(link.product_id);
      if (inv && Number(inv.quantity) > 0) {
        await admin
          .from("inventory")
          .update({ quantity: 0, last_synced_at: nowIso })
          .eq("id", inv.id);
      }
    }
  }

  return { createdCount, updatedCount, unchangedCount, archivedCount };
}

async function handleListMirroredImages(
  admin: SupabaseClient,
  body: SyncRequestBody,
  cors: Record<string, string>,
): Promise<Response> {
  const source = await loadSupplierSource(admin, body);
  if (!source) {
    return jsonResponse({ ok: false, error: "supplier_source_not_found" }, 404, cors);
  }
  if (!SUPPLIER_CODE_RE.test(source.code)) {
    return jsonResponse({ ok: false, error: "invalid_supplier_code" }, 400, cors);
  }

  const prefix = `suppliers/${source.code}`;
  const bucket = admin.storage.from("products");
  const existing: string[] = [];
  for (let offset = 0; ; offset += DB_PAGE_SIZE) {
    const { data, error } = await bucket.list(prefix, { limit: DB_PAGE_SIZE, offset });
    if (error) {
      return jsonResponse({ ok: false, error: error.message }, 500, cors);
    }
    if (!data || data.length === 0) break;
    for (const item of data) {
      if (item?.name) existing.push(item.name);
    }
    if (data.length < DB_PAGE_SIZE) break;
  }

  return jsonResponse(
    {
      ok: true,
      supplier_id: source.id,
      supplier_code: source.code,
      config: source.config,
      existing,
    },
    200,
    cors,
  );
}

async function handleUploadImage(
  admin: SupabaseClient,
  supabaseUrl: string,
  body: SyncRequestBody,
  cors: Record<string, string>,
): Promise<Response> {
  const source = await loadSupplierSource(admin, body);
  if (!source) {
    return jsonResponse({ ok: false, error: "supplier_source_not_found" }, 404, cors);
  }

  const validated = validateUploadImagePayload({
    supplier_code: source.code,
    filename: body.filename,
    content_type: body.content_type,
    base64: body.base64,
  });
  if (!validated.ok) {
    return jsonResponse({ ok: false, error: validated.error }, 400, cors);
  }

  const storagePath = `suppliers/${validated.supplierCode}/${validated.filename}`;
  const publicUrl = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/products/${storagePath}`;
  const { error } = await admin.storage.from("products").upload(storagePath, validated.bytes, {
    contentType: validated.contentType,
    cacheControl: "31536000",
    upsert: false,
  });

  if (error) {
    const msg = String(error.message ?? "").toLowerCase();
    const code = String((error as { statusCode?: string | number }).statusCode ?? "");
    if (code === "409" || msg.includes("already exists") || msg.includes("duplicate")) {
      return jsonResponse({ ok: true, public_url: publicUrl, uploaded: false }, 200, cors);
    }
    return jsonResponse({ ok: false, error: error.message || "storage_upload_failed" }, 500, cors);
  }

  return jsonResponse({ ok: true, public_url: publicUrl, uploaded: true }, 200, cors);
}

async function handleIngestBatch(params: {
  admin: SupabaseClient;
  supabaseUrl: string;
  source: SupplierSourceConfig;
  body: SyncRequestBody;
  mode: "delta" | "full";
  triggerSource: "cron" | "manual" | "cli";
  actorId: string | null;
  dryRun: boolean;
  cors: Record<string, string>;
}): Promise<Response> {
  const {
    admin,
    supabaseUrl,
    source,
    body,
    mode,
    triggerSource,
    actorId,
    dryRun,
    cors,
  } = params;

  if (!Array.isArray(body.items)) {
    return jsonResponse({ ok: false, error: "items_array_required" }, 400, cors);
  }

  const { categorySlugById, categoryNameThById, categoryMapByExtId } = await loadCategoryMappings(admin, source.id);
  const { activeCategorySet, scopeKey } = resolveActiveCategoryScope(body.category_ids, source);

  let runId = (body.run_id ?? body.resume_run_id)?.trim() || null;
  let fetchedCount = 0;
  let createdCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  let archivedCount = 0;
  let imagesMirrored = Math.max(0, Number(body.images_mirrored ?? 0) || 0);
  const seenExternalIds = new Set<string>();

  if (runId) {
    const { data: existingRun, error: runErr } = await admin
      .from("supplier_sync_runs")
      .select("*")
      .eq("id", runId)
      .eq("supplier_id", source.id)
      .maybeSingle();
    if (runErr || !existingRun) {
      return jsonResponse({ ok: false, error: "run_not_found" }, 404, cors);
    }
    if (!["partial", "running"].includes(String(existingRun.status))) {
      return jsonResponse({ ok: false, error: `run_not_resumable:${existingRun.status}` }, 409, cors);
    }
    fetchedCount = Number(existingRun.fetched_count ?? 0);
    createdCount = Number(existingRun.created_count ?? 0);
    updatedCount = Number(existingRun.updated_count ?? 0);
    unchangedCount = Number(existingRun.unchanged_count ?? 0);
    archivedCount = Number(existingRun.archived_count ?? 0);
    if (!body.images_mirrored) imagesMirrored = Number(existingRun.images_mirrored ?? 0);
    const prevSeen = (existingRun.details as Record<string, unknown> | null)?.seen_external_ids;
    if (Array.isArray(prevSeen)) {
      for (const extId of prevSeen) seenExternalIds.add(String(extId));
    }
  } else {
    const { data: insertedRun, error: insertRunErr } = await admin
      .from("supplier_sync_runs")
      .insert({
        supplier_id: source.id,
        trigger_source: triggerSource,
        mode,
        status: "running",
        next_page: 1,
        total_pages: body.total_pages ?? 1,
        details: { scope: scopeKey, dry_run: dryRun, ingest_mode: "push" },
        created_by: actorId,
      })
      .select("id")
      .single();
    if (insertRunErr || !insertedRun) {
      return jsonResponse({ ok: false, error: insertRunErr?.message ?? "run_create_failed" }, 500, cors);
    }
    runId = insertedRun.id as string;
  }

  try {
    const allowedStoragePrefix = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/products/`;
    const candidateItems: CandidateItemWithMedia[] = [];
    for (const rawItem of body.items) {
      const normalized = normalizeIngestBatchItem(rawItem, source.sku_prefix ?? "", allowedStoragePrefix);
      if (!normalized) continue;
      const bestMap = resolveBestCategory(
        normalized.item.externalCategoryIds,
        activeCategorySet,
        categoryMapByExtId,
      );
      if (!bestMap) continue;
      seenExternalIds.add(normalized.item.externalId);
      candidateItems.push({
        item: normalized.item,
        targetCategoryId: bestMap.targetCategoryId,
        targetCategorySlug: bestMap.targetSlug,
        mirroredUrls: normalized.mirroredImageUrls,
        primaryHash: normalized.primaryImageHash,
      });
    }

    const batchFetched = Number.isFinite(Number(body.fetched_count))
      ? Math.max(fetchedCount, Number(body.fetched_count))
      : fetchedCount + body.items.length;

    const isFinalBatch = body.is_final_batch === true;
    const stats = await processSupplierItems({
      admin,
      source,
      categorySlugById,
      categoryNameThById,
      candidateItems,
      activeCategorySet,
      seenExternalIds,
      archiveMissing: isFinalBatch,
      dryRun,
    });

    createdCount += stats.createdCount;
    updatedCount += stats.updatedCount;
    unchangedCount += stats.unchangedCount;
    archivedCount += stats.archivedCount;
    fetchedCount = batchFetched;

    const finalStatus = isFinalBatch ? "success" : "partial";
    const totalPages = body.total_pages ?? 1;
    const nextPage = isFinalBatch ? totalPages + 1 : 1;

    await admin
      .from("supplier_sync_runs")
      .update({
        status: finalStatus,
        next_page: nextPage,
        total_pages: totalPages,
        fetched_count: fetchedCount,
        created_count: createdCount,
        updated_count: updatedCount,
        unchanged_count: unchangedCount,
        archived_count: archivedCount,
        images_mirrored: imagesMirrored,
        finished_at: isFinalBatch ? new Date().toISOString() : null,
        details: isFinalBatch
          ? { scope: scopeKey, dry_run: dryRun, ingest_mode: "push", seen_count: seenExternalIds.size }
          : { scope: scopeKey, dry_run: dryRun, ingest_mode: "push", seen_external_ids: [...seenExternalIds] },
      })
      .eq("id", runId);

    if (isFinalBatch && !dryRun) {
      await admin
        .from("supplier_sources")
        .update({
          last_sync_at: new Date().toISOString(),
          config: { ...(source.config ?? {}), last_synced_scope: scopeKey },
        })
        .eq("id", source.id);
    }

    return jsonResponse(
      {
        ok: true,
        run_id: runId,
        supplier_id: source.id,
        supplier_code: source.code,
        mode,
        status: finalStatus,
        next_page: nextPage,
        total_pages: totalPages,
        fetched_count: fetchedCount,
        created_count: createdCount,
        updated_count: updatedCount,
        unchanged_count: unchangedCount,
        archived_count: archivedCount,
        images_mirrored: imagesMirrored,
        resume_run_id: isFinalBatch ? null : runId,
      },
      200,
      cors,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("sync-supplier-catalog ingest_batch failed:", message);
    if (runId) {
      await admin
        .from("supplier_sync_runs")
        .update({
          status: "error",
          error_message: message.slice(0, 1000),
          finished_at: new Date().toISOString(),
        })
        .eq("id", runId);
    }
    return jsonResponse(
      {
        ok: false,
        run_id: runId,
        supplier_id: source.id,
        supplier_code: source.code,
        mode,
        status: "error",
        error: message,
      },
      500,
      cors,
    );
  }
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req, "x-sync-secret");
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "method_not_allowed" }, 405, cors);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceKey) {
    return jsonResponse({ ok: false, error: "runtime_not_configured" }, 503, cors);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const auth = await authorizeRequest(req, admin, serviceKey);
  if (!auth.ok) {
    return jsonResponse({ ok: false, error: auth.error }, auth.status, cors);
  }

  let body: SyncRequestBody = {};
  try {
    const text = await req.text();
    if (text.trim()) body = JSON.parse(text) as SyncRequestBody;
  } catch {
    return jsonResponse({ ok: false, error: "invalid_json_body" }, 400, cors);
  }

  if (body.action === "list_mirrored_images") {
    return await handleListMirroredImages(admin, body, cors);
  }
  if (body.action === "upload_image") {
    return await handleUploadImage(admin, supabaseUrl, body, cors);
  }

  const mode: "delta" | "full" = body.mode === "full" ? "full" : "delta";
  const dryRun = body.dry_run === true;
  const triggerSource: "cron" | "manual" | "cli" =
    body.trigger === "cron" || body.trigger === "manual" || body.trigger === "cli"
      ? body.trigger
      : auth.trigger;

  const source = await loadSupplierSource(admin, body);
  if (!source) {
    return jsonResponse({ ok: false, error: "supplier_source_not_found" }, 404, cors);
  }

  if (!source.is_active) {
    return jsonResponse(
      {
        ok: true,
        run_id: null,
        supplier_id: source.id,
        supplier_code: source.code,
        mode,
        status: "skipped",
        skipped_reason: "supplier_inactive",
        next_page: 1,
        total_pages: null,
        fetched_count: 0,
        created_count: 0,
        updated_count: 0,
        unchanged_count: 0,
        archived_count: 0,
        images_mirrored: 0,
        resume_run_id: null,
      },
      200,
      cors,
    );
  }

  if (body.action === "ingest_batch") {
    return await handleIngestBatch({
      admin,
      supabaseUrl,
      source,
      body,
      mode,
      triggerSource,
      actorId: auth.actorId,
      dryRun,
      cors,
    });
  }

  // Default pull mode
  const { categorySlugById, categoryNameThById, categoryMapByExtId } = await loadCategoryMappings(admin, source.id);
  const { activeCategoryIds, activeCategorySet, scopeKey } = resolveActiveCategoryScope(body.category_ids, source);

  let runId = body.resume_run_id?.trim() || null;
  let startPage = 1;
  let fetchedCount = 0;
  let createdCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  let archivedCount = 0;
  let imagesMirrored = 0;
  const seenExternalIds = new Set<string>();

  if (runId) {
    const { data: existingRun, error: runErr } = await admin
      .from("supplier_sync_runs")
      .select("*")
      .eq("id", runId)
      .eq("supplier_id", source.id)
      .maybeSingle();
    if (runErr || !existingRun) {
      return jsonResponse({ ok: false, error: "resume_run_not_found" }, 404, cors);
    }
    if (!["partial", "running"].includes(String(existingRun.status))) {
      return jsonResponse({ ok: false, error: `run_not_resumable:${existingRun.status}` }, 409, cors);
    }
    startPage = Math.max(1, Number(existingRun.next_page ?? 1));
    fetchedCount = Number(existingRun.fetched_count ?? 0);
    createdCount = Number(existingRun.created_count ?? 0);
    updatedCount = Number(existingRun.updated_count ?? 0);
    unchangedCount = Number(existingRun.unchanged_count ?? 0);
    archivedCount = Number(existingRun.archived_count ?? 0);
    imagesMirrored = Number(existingRun.images_mirrored ?? 0);
    const prevSeen = (existingRun.details as Record<string, unknown> | null)?.seen_external_ids;
    if (Array.isArray(prevSeen)) {
      for (const extId of prevSeen) seenExternalIds.add(String(extId));
    }
    await admin
      .from("supplier_sync_runs")
      .update({ status: "running" })
      .eq("id", runId);
  } else {
    const overlapCutoff = new Date(Date.now() - OVERLAP_WINDOW_MS).toISOString();
    const { data: activeRuns } = await admin
      .from("supplier_sync_runs")
      .select("id")
      .eq("supplier_id", source.id)
      .eq("status", "running")
      .gt("started_at", overlapCutoff)
      .limit(1);
    if ((activeRuns ?? []).length > 0) {
      return jsonResponse(
        {
          ok: true,
          run_id: null,
          supplier_id: source.id,
          supplier_code: source.code,
          mode,
          status: "skipped",
          skipped_reason: "overlap_in_progress",
          next_page: 1,
          total_pages: null,
          fetched_count: 0,
          created_count: 0,
          updated_count: 0,
          unchanged_count: 0,
          archived_count: 0,
          images_mirrored: 0,
          resume_run_id: null,
        },
        200,
        cors,
      );
    }

    const { data: insertedRun, error: insertRunErr } = await admin
      .from("supplier_sync_runs")
      .insert({
        supplier_id: source.id,
        trigger_source: triggerSource,
        mode,
        status: "running",
        next_page: 1,
        details: { scope: scopeKey, dry_run: dryRun },
        created_by: auth.actorId,
      })
      .select("id")
      .single();
    if (insertRunErr || !insertedRun) {
      return jsonResponse({ ok: false, error: insertRunErr?.message ?? "run_create_failed" }, 500, cors);
    }
    runId = insertedRun.id as string;
  }

  try {
    const adapter = resolveAdapter(source);
    const perPage = clampInt(source.config?.per_page, 100, 10, 100);
    const maxPagesPerCall = clampInt(body.max_pages_per_call, 8, 1, 25);
    const concurrency = clampInt(source.config?.concurrency, 5, 1, 5);
    const includeGallery = source.config?.include_gallery !== false;

    const queryCategoryId =
      adapter.type === "lnwshop_html" || adapter.type === "magento2_html"
        ? null
        : activeCategoryIds.length === 1
        ? activeCategoryIds[0]
        : (source.config?.root_category_id ?? null);

    const canUseConditional =
      mode === "delta" &&
      startPage === 1 &&
      Boolean(source.last_modified_header) &&
      !body.category_ids &&
      source.config?.last_synced_scope === scopeKey;

    const pageResults: SupplierFetchPageResult[] = [];
    const firstResult = await adapter.fetchPage({
      source,
      page: startPage,
      perPage,
      categoryId: queryCategoryId,
      ifModifiedSince: canUseConditional ? source.last_modified_header : null,
      includeGallery,
    });

    if (firstResult.notModified) {
      await admin
        .from("supplier_sync_runs")
        .update({
          status: "skipped",
          finished_at: new Date().toISOString(),
          details: { scope: scopeKey, skipped_reason: "not_modified_304", dry_run: dryRun },
        })
        .eq("id", runId);

      return jsonResponse(
        {
          ok: true,
          run_id: runId,
          supplier_id: source.id,
          supplier_code: source.code,
          mode,
          status: "skipped",
          skipped_reason: "not_modified_304",
          next_page: 1,
          total_pages: null,
          fetched_count: 0,
          created_count: 0,
          updated_count: 0,
          unchanged_count: 0,
          archived_count: 0,
          images_mirrored: 0,
          resume_run_id: null,
        },
        200,
        cors,
      );
    }

    pageResults.push(firstResult);
    const totalPages = Math.max(startPage, firstResult.totalPages ?? startPage);
    const endPage = Math.min(totalPages, startPage + maxPagesPerCall - 1);
    const latestLastModified = firstResult.lastModified ?? source.last_modified_header ?? null;

    if (endPage > startPage) {
      const remainingPages: number[] = [];
      for (let p = startPage + 1; p <= endPage; p++) remainingPages.push(p);

      for (let i = 0; i < remainingPages.length; i += concurrency) {
        const batchPages = remainingPages.slice(i, i + concurrency);
        const batchRes = await Promise.all(
          batchPages.map((p) =>
            adapter.fetchPage({
              source,
              page: p,
              perPage,
              categoryId: queryCategoryId,
              includeGallery,
            }),
          ),
        );
        pageResults.push(...batchRes);
      }
    }

    const rawCandidates: Array<{
      item: NormalizedSupplierProduct;
      targetCategoryId: string;
      targetCategorySlug: string;
    }> = [];

    for (const pr of pageResults) {
      fetchedCount += pr.items.length + pr.skippedCount;
      for (const item of pr.items) {
        const bestMap = resolveBestCategory(
          item.externalCategoryIds,
          activeCategorySet,
          categoryMapByExtId,
        );
        if (!bestMap) continue;
        seenExternalIds.add(item.externalId);
        rawCandidates.push({
          item,
          targetCategoryId: bestMap.targetCategoryId,
          targetCategorySlug: bestMap.targetSlug,
        });
      }
    }

    const mirror = new SupplierImageMirror({
      supplierCode: source.code,
      supabaseUrl,
      bucket: admin.storage.from("products"),
      dryRun,
    });

    const candidateItems: CandidateItemWithMedia[] = [];
    for (let i = 0; i < rawCandidates.length; i += 10) {
      const slice = rawCandidates.slice(i, i + 10);
      const mirroredSlice = await Promise.all(
        slice.map(async (c) => {
          const res = await mirror.mirrorGallery(c.item.imageUrls);
          imagesMirrored += res.mirroredCount;
          return {
            item: c.item,
            targetCategoryId: c.targetCategoryId,
            targetCategorySlug: c.targetCategorySlug,
            mirroredUrls: res.urls,
            primaryHash: res.primaryHash,
          };
        }),
      );
      candidateItems.push(...mirroredSlice);
    }

    const nextPage = endPage + 1;
    const hasMore = nextPage <= totalPages;

    const stats = await processSupplierItems({
      admin,
      source,
      categorySlugById,
      categoryNameThById,
      candidateItems,
      activeCategorySet,
      seenExternalIds,
      archiveMissing: !hasMore,
      dryRun,
    });

    createdCount += stats.createdCount;
    updatedCount += stats.updatedCount;
    unchangedCount += stats.unchangedCount;
    archivedCount += stats.archivedCount;

    const finalStatus = hasMore ? "partial" : "success";
    await admin
      .from("supplier_sync_runs")
      .update({
        status: finalStatus,
        next_page: nextPage,
        total_pages: totalPages,
        fetched_count: fetchedCount,
        created_count: createdCount,
        updated_count: updatedCount,
        unchanged_count: unchangedCount,
        archived_count: archivedCount,
        images_mirrored: imagesMirrored,
        finished_at: hasMore ? null : new Date().toISOString(),
        details: hasMore
          ? { scope: scopeKey, dry_run: dryRun, seen_external_ids: [...seenExternalIds] }
          : { scope: scopeKey, dry_run: dryRun, seen_count: seenExternalIds.size },
      })
      .eq("id", runId);

    if (!hasMore && !dryRun) {
      await admin
        .from("supplier_sources")
        .update({
          last_sync_at: new Date().toISOString(),
          last_modified_header: latestLastModified,
          config: { ...(source.config ?? {}), last_synced_scope: scopeKey },
        })
        .eq("id", source.id);
    }

    if (hasMore && triggerSource === "cron" && !dryRun && auth.secretUsed) {
      const chainPromise = fetch(`${supabaseUrl.replace(/\/+$/, "")}/functions/v1/sync-supplier-catalog`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-sync-secret": auth.secretUsed,
        },
        body: JSON.stringify({
          supplier_id: source.id,
          mode,
          trigger: "cron",
          resume_run_id: runId,
          max_pages_per_call: maxPagesPerCall,
          ...(body.category_ids ? { category_ids: body.category_ids } : {}),
        }),
      }).catch((err) => console.error("cron chain error:", err));
      const edgeRt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
      edgeRt?.waitUntil?.(chainPromise);
    }

    return jsonResponse(
      {
        ok: true,
        run_id: runId,
        supplier_id: source.id,
        supplier_code: source.code,
        mode,
        status: finalStatus,
        next_page: nextPage,
        total_pages: totalPages,
        fetched_count: fetchedCount,
        created_count: createdCount,
        updated_count: updatedCount,
        unchanged_count: unchangedCount,
        archived_count: archivedCount,
        images_mirrored: imagesMirrored,
        resume_run_id: hasMore ? runId : null,
      },
      200,
      cors,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("sync-supplier-catalog failed:", message);
    if (runId) {
      await admin
        .from("supplier_sync_runs")
        .update({
          status: "error",
          error_message: message.slice(0, 1000),
          finished_at: new Date().toISOString(),
        })
        .eq("id", runId);
    }
    return jsonResponse(
      {
        ok: false,
        run_id: runId,
        supplier_id: source.id,
        supplier_code: source.code,
        mode,
        status: "error",
        error: message,
      },
      500,
      cors,
    );
  }
});
