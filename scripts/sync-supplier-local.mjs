/**
 * Local CLI runner for multi-supplier catalog sync (shares the exact Edge Function modules).
 *
 * Runs from a Thailand host so partner sites that block cloud datacenter IPs
 * (e.g. Cloudflare HTTP 403 on Supabase Edge Functions) can be pulled locally and
 * pushed cleanly into `sync-supplier-catalog` via Push/Ingest Mode.
 *
 * Usage:
 *   node scripts/sync-supplier-local.mjs [--supplier=sunrise] [--category=115] [--mode=delta|full] [--daily-once] [--dry-run] [--apply]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  computeSupplierPrice,
  pickSupplierSourcePrice,
} from "../supabase/functions/sync-supplier-catalog/pricing.ts";
import { woocommerceStoreApiAdapter } from "../supabase/functions/sync-supplier-catalog/adapters/woocommerce-store-api.ts";
import { crawlLnwshopCategories } from "../supabase/functions/sync-supplier-catalog/adapters/lnwshop-html.ts";
import { crawlMagento2Categories } from "../supabase/functions/sync-supplier-catalog/adapters/magento2-html.ts";
import { buildProductGroupPlans } from "../supabase/functions/sync-supplier-catalog/grouping.ts";
import {
  extractImageExtension,
  normalizeExternalImageUrl,
  sha1Hex,
} from "../supabase/functions/sync-supplier-catalog/images.ts";

function loadLocalEnv() {
  for (const filename of [".env.local", ".env"]) {
    const filePath = resolve(process.cwd(), filename);
    if (!existsSync(filePath)) continue;
    const text = readFileSync(filePath, "utf8");
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

function parseArgs(argv) {
  const args = {
    supplier: "sunrise",
    categoryIds: null,
    mode: "delta",
    dryRun: true,
    dailyOnce: false,
    stateFile: null,
    cleanedManifest: null,
    dumpRaw: null,
    batchSize: 100,
    concurrency: 5,
  };
  for (const raw of argv) {
    if (raw === "--apply") args.dryRun = false;
    else if (raw === "--dry-run") args.dryRun = true;
    else if (raw === "--daily-once") args.dailyOnce = true;
    else if (raw.startsWith("--state-file=")) args.stateFile = raw.slice("--state-file=".length).trim();
    else if (raw.startsWith("--cleaned-manifest=")) args.cleanedManifest = raw.slice("--cleaned-manifest=".length).trim();
    else if (raw.startsWith("--dump-raw=")) args.dumpRaw = raw.slice("--dump-raw=".length).trim();
    else if (raw.startsWith("--supplier=")) args.supplier = raw.slice("--supplier=".length).trim();
    else if (raw.startsWith("--mode=")) args.mode = raw.slice("--mode=".length) === "full" ? "full" : "delta";
    else if (raw.startsWith("--batch-size=")) {
      args.batchSize = Math.max(10, Math.min(200, Number(raw.slice("--batch-size=".length)) || 100));
    } else if (raw.startsWith("--concurrency=")) {
      args.concurrency = Math.max(1, Math.min(8, Number(raw.slice("--concurrency=".length)) || 5));
    } else if (raw.startsWith("--category=")) {
      const rawVal = raw.slice("--category=".length).trim();
      if (rawVal === "all") {
        args.categoryIds = [];
      } else {
        args.categoryIds = rawVal
          .split(",")
          .map((x) => {
            const t = x.trim();
            if (!t) return null;
            return /^\d+$/.test(t) ? Number(t) : t;
          })
          .filter((v) => v !== null && v !== 0);
      }
    }
  }
  return args;
}

const SUNRISE_DEFAULTS = {
  id: "local-sunrise",
  code: "sunrise",
  name: "Sunrise Abrasive Tools",
  adapter_type: "woocommerce_store_api",
  base_url: "https://sunrise.co.th",
  sku_prefix: "SR-",
  warehouse_id: "SUP-SUNRISE",
  price_basis: "list_price",
  markup_percent: 80,
  discount_percent: 15,
  price_rounding_step: 10,
  price_rounding_mode: "ceil",
  cost_discount_percent: 0,
  schedule_cron: "0 17 * * 0",
  is_active: true,
  config: { root_category_id: 29, active_category_ids: [115], include_gallery: true, concurrency: 5, per_page: 100, group_products: true },
};

const CTC_DEFAULTS = {
  id: "local-ctcthai",
  code: "ctcthai",
  name: "CTC Thai (Power & Air Tools)",
  adapter_type: "custom_feed",
  base_url: "https://www.ctcthai.com",
  sku_prefix: "CTC-",
  warehouse_id: "SUP-CTCTHAI",
  price_basis: "web_sale_price",
  markup_percent: 50,
  discount_percent: 35,
  price_rounding_step: 50,
  price_rounding_mode: "ceil",
  cost_discount_percent: 0,
  schedule_cron: "",
  is_active: true,
  config: {
    provider: "lnwshop_html",
    include_gallery: true,
    concurrency: 4,
    sync_stock: false,
    stock_mode: "inquire_only",
    group_products: false,
    net_price_rounding_step: 50,
    net_price_rounding_mode: "ceil",
    active_category_ids: [111, 9, 8, 10, 11, 12, 14, 15, 16, 17, 18, 20, 21, 2],
  },
};

const BKKGRINDING_DEFAULTS = {
  id: "local-bkkgrinding",
  code: "bkkgrinding",
  name: "BKK Grinding (Abrasives & Diamond Tools)",
  adapter_type: "custom_feed",
  base_url: "https://xn--12cmd3dk3a4acg0f1eo5a7if.com",
  sku_prefix: "BKK-",
  warehouse_id: "SUP-BKKGRINDING",
  price_basis: "list_price",
  markup_percent: 50,
  discount_percent: 20,
  price_rounding_step: 10,
  price_rounding_mode: "ceil",
  cost_discount_percent: 0,
  schedule_cron: "",
  is_active: true,
  config: {
    provider: "magento2_html",
    include_gallery: true,
    concurrency: 5,
    sync_stock: false,
    stock_mode: "inquire_only",
    group_products: true,
    net_price_rounding_step: 10,
    net_price_rounding_mode: "ceil",
    active_category_ids: [
      "grinding-stone",
      "cup-wheel",
      "inside-grinding-wheel",
      "stick-gringding",
      "resin-bond-diamond-wheel",
      "diamond-dresser",
      "diamond-file",
      "polishing-brush",
      "diamond-stone",
      "carbide-grinding",
      "diamond-needle",
      "technician-file",
      "diamond-polishing-cream-diamond-powder",
      "polished-rubber-ball",
    ],
  },
};

function getSupplierDefaults(code) {
  if (code === "ctcthai") return CTC_DEFAULTS;
  if (code === "bkkgrinding") return BKKGRINDING_DEFAULTS;
  return SUNRISE_DEFAULTS;
}

const CATEGORY_SLUG_BY_EXT_ID = {
  // Sunrise
  "114": "grinding-wheel-dressers",
  "115": "grinding-wheels",
  "116": "diamond-files",
  "117": "polishing-stones",
  "118": "abrasive-points",
  "119": "abrasive-sheets",
  "120": "carbide-burrs",
  "121": "abrasive-compounds",
  "449": "ceramic-fiber-polishing-brush",
  "123": "air-tools",
  "124": "ultrasonic-lapping-machines",
  // CTC Thai
  "111": "power-tools",
  "9": "air-sanders",
  "8": "air-quick-change-sanders",
  "10": "air-die-grinders",
  "11": "air-polishers",
  "12": "air-caulking-guns",
  "14": "air-belt-sanders",
  "15": "air-eraser-tools",
  "16": "air-drills",
  "17": "air-hairline-sanders",
  "18": "air-screwdrivers",
  "20": "air-grinders",
  "21": "other-air-tools",
  "2": "other-air-tools",
  // BKK Grinding
  "grinding-stone": "grinding-wheels",
  "cup-wheel": "cup-wheels",
  "inside-grinding-wheel": "internal-grinding-wheels",
  "stick-gringding": "stick-grinding-stones",
  "resin-bond-diamond-wheel": "resin-bond-diamond-wheels",
  "diamond-dresser": "grinding-wheel-dressers",
  "diamond-file": "diamond-files",
  "polishing-brush": "polishing-brushes",
  "diamond-stone": "diamond-stones",
  "carbide-grinding": "grinding-wheels",
  "diamond-needle": "diamond-needles",
  "technician-file": "technician-files",
  "diamond-polishing-cream-diamond-powder": "abrasive-compounds",
  "polished-rubber-ball": "rubber-polishing-points",
};

function getBangkokDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function resolveStateFile(opts) {
  return resolve(
    process.cwd(),
    opts.stateFile || `output/supplier-sync-logs/${opts.supplier}-state.json`,
  );
}

function readSyncState(statePath) {
  try {
    if (!existsSync(statePath)) return {};
    const parsed = JSON.parse(readFileSync(statePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSyncState(statePath, nextState) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, `${JSON.stringify(nextState, null, 2)}\n`, "utf8");
}

async function fetchAllSupplierPages(source, categoryIds, concurrency = 5, ifModifiedSince = null) {
  if (source.config?.provider === "lnwshop_html") {
    const res = await crawlLnwshopCategories({
      source,
      categoryIds,
      includeGallery: source.config?.include_gallery !== false,
      concurrency: Math.min(concurrency, source.config?.concurrency ?? 4),
    });
    return {
      notModified: false,
      lastModified: null,
      totalPages: res.totalPages,
      filtered: res.items,
      skipped: res.skippedCount,
      fetchedTotal: res.items.length + res.skippedCount,
      categoryCounts: res.categoryCounts,
      uniqueUrlCount: res.items.length,
    };
  }

  if (source.config?.provider === "magento2_html") {
    const res = await crawlMagento2Categories({
      source,
      categorySlugs: categoryIds.map(String),
      includeGallery: source.config?.include_gallery !== false,
      concurrency: Math.min(concurrency, source.config?.concurrency ?? 5),
    });
    return {
      notModified: false,
      lastModified: null,
      totalPages: res.totalPages,
      filtered: res.items,
      skipped: res.skippedCount,
      fetchedTotal: res.items.length + res.skippedCount,
      categoryCounts: res.categoryCounts,
      uniqueUrlCount: res.uniqueUrlCount,
    };
  }

  const queryCategoryId = categoryIds.length === 1 ? categoryIds[0] : source.config.root_category_id;
  const first = await woocommerceStoreApiAdapter.fetchPage({
    source,
    page: 1,
    perPage: 100,
    categoryId: queryCategoryId,
    ifModifiedSince,
    includeGallery: true,
  });

  if (first.notModified) {
    return {
      notModified: true,
      lastModified: first.lastModified ?? ifModifiedSince,
      totalPages: 0,
      filtered: [],
      skipped: 0,
      fetchedTotal: 0,
      categoryCounts: {},
    };
  }

  const totalPages = first.totalPages ?? 1;
  const allItems = [...first.items];
  let skipped = first.skippedCount;

  const remaining = [];
  for (let p = 2; p <= totalPages; p++) remaining.push(p);

  for (let i = 0; i < remaining.length; i += concurrency) {
    const slice = remaining.slice(i, i + concurrency);
    const pages = await Promise.all(
      slice.map((p) =>
        woocommerceStoreApiAdapter.fetchPage({
          source,
          page: p,
          perPage: 100,
          categoryId: queryCategoryId,
          includeGallery: true,
        }),
      ),
    );
    for (const res of pages) {
      allItems.push(...res.items);
      skipped += res.skippedCount;
    }
  }

  const activeSet = new Set(categoryIds.map(String));
  const filtered = activeSet.size > 0
    ? allItems.filter((item) => item.externalCategoryIds.some((cid) => activeSet.has(cid)))
    : allItems;

  return {
    notModified: false,
    lastModified: first.lastModified ?? null,
    totalPages,
    filtered,
    skipped,
    fetchedTotal: allItems.length + skipped,
    categoryCounts: {},
  };
}

function buildEdgeCaller() {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const syncSecret = (process.env.SUPPLIER_SYNC_SECRET || process.env.INVENTORY_SYNC_SECRET || "").trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();
  if (!supabaseUrl || (!serviceKey && !syncSecret)) {
    throw new Error(
      "Missing credentials: set SUPABASE_URL and SUPPLIER_SYNC_SECRET (or SUPABASE_SERVICE_ROLE_KEY) in env/.env.local.",
    );
  }
  const endpoint = `${supabaseUrl}/functions/v1/sync-supplier-catalog`;
  const callEdge = async (payload) => {
    const headers = { "Content-Type": "application/json" };
    if (syncSecret) {
      headers["x-sync-secret"] = syncSecret;
      if (anonKey) {
        headers.apikey = anonKey;
        headers.Authorization = `Bearer ${anonKey}`;
      }
    } else {
      headers.apikey = serviceKey;
      headers.Authorization = `Bearer ${serviceKey}`;
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Edge HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    if (!res.ok || !json.ok) {
      throw new Error(`Edge HTTP ${res.status}: ${json.error || text.slice(0, 300)}`);
    }
    return json;
  };
  return { supabaseUrl, callEdge };
}

async function runPushApply(opts) {
  const source = getSupplierDefaults(opts.supplier);
  const todayICT = getBangkokDateString();
  const statePath = resolveStateFile(opts);
  const prevState = readSyncState(statePath);

  if (opts.dailyOnce && opts.mode !== "full" && prevState.lastSuccessDateICT === todayICT) {
    console.log(`[sync-local] Already synced today (${todayICT} ICT); skipping.`);
    return;
  }

  const { supabaseUrl, callEdge } = buildEdgeCaller();

  // 1. Check already-mirrored images & remote source config
  const listRes = await callEdge({
    action: "list_mirrored_images",
    supplier_code: opts.supplier,
  });
  const existingFilenames = new Set(Array.isArray(listRes.existing) ? listRes.existing : []);
  const remoteActiveIds = Array.isArray(listRes.config?.active_category_ids)
    ? listRes.config.active_category_ids.map((v) => String(v ?? "").trim()).filter(Boolean)
    : source.config.active_category_ids;
  const categoryIds = opts.categoryIds !== null ? opts.categoryIds : remoteActiveIds;
  const scopeKey = categoryIds.length > 0 ? [...categoryIds].map(String).sort().join(",") : "ALL";
  const canCheck304 =
    source.adapter_type === "woocommerce_store_api" &&
    opts.mode === "delta" &&
    prevState.scope === scopeKey &&
    Boolean(prevState.lastModifiedHeader);

  console.log(
    `[sync-local] Push/Ingest mode | supplier=${opts.supplier} | categories=${scopeKey} | existing_images=${existingFilenames.size}`,
  );

  // 2. Pull catalog pages locally from partner API (with 304 fast-path when unchanged)
  const { notModified, lastModified, totalPages, filtered, skipped, fetchedTotal, categoryCounts, uniqueUrlCount } = await fetchAllSupplierPages(
    source,
    categoryIds,
    opts.concurrency,
    canCheck304 ? prevState.lastModifiedHeader : null,
  );
  if (notModified) {
    writeSyncState(statePath, {
      ...prevState,
      lastSuccessDateICT: todayICT,
      lastModifiedHeader: lastModified ?? prevState.lastModifiedHeader ?? null,
      scope: scopeKey,
      lastCheckedAt: new Date().toISOString(),
    });
    console.log("[sync-local] Source returned 304 Not Modified; skipping batch push.");
    return;
  }
  if (opts.dumpRaw) {
    writeDumpRaw(opts.dumpRaw, {
      supplier: opts.supplier,
      totalPages,
      uniqueUrlCount,
      sellableItems: filtered.length,
      skippedNonSellable: skipped,
      categoryCounts,
      items: filtered,
    });
  }
  console.log(`[sync-local] Fetched ${filtered.length} sellable items (${totalPages} pages). Mirroring missing images...`);

  // 3. Deduplicate & mirror missing images locally -> upload_image (supports --cleaned-manifest)
  const cleanedManifest = opts.cleanedManifest ? loadCleanedManifest(opts.cleanedManifest) : null;
  const uniqueRawUrls = new Set();
  for (const item of filtered) {
    for (const rawUrl of item.imageUrls) uniqueRawUrls.add(rawUrl);
  }

  const imageMetaByRaw = new Map();
  const missingToUpload = [];
  for (const rawUrl of uniqueRawUrls) {
    try {
      const normalized = normalizeExternalImageUrl(rawUrl);
      const cleanEntry = cleanedManifest
        ? (cleanedManifest[rawUrl] ?? cleanedManifest[normalized] ?? null)
        : null;
      if (cleanedManifest && cleanEntry) {
        const filename = String(cleanEntry.seoFilename ?? "").trim();
        const webpPath = String(cleanEntry.webpPath ?? "").trim();
        if (!filename || !webpPath) continue;
        const hash = await sha1Hex(filename);
        const ext = filename.split(".").pop()?.toLowerCase() || "webp";
        const publicUrl = `${supabaseUrl}/storage/v1/object/public/products/suppliers/${opts.supplier}/${filename}`;
        imageMetaByRaw.set(rawUrl, { normalized, hash, ext, filename, publicUrl, localFilePath: webpPath });
        if (!existingFilenames.has(filename)) {
          missingToUpload.push({ rawUrl, normalized, hash, ext, filename, publicUrl, localFilePath: webpPath });
        }
        continue;
      }
      if (cleanedManifest && !cleanEntry) {
        console.warn(`[sync-local] No cleaned-manifest entry for ${rawUrl}; skipping uncleaned image.`);
        continue;
      }

      const hash = await sha1Hex(normalized);
      const ext = extractImageExtension(normalized);
      const filename = `${hash}.${ext}`;
      const publicUrl = `${supabaseUrl}/storage/v1/object/public/products/suppliers/${opts.supplier}/${filename}`;
      imageMetaByRaw.set(rawUrl, { normalized, hash, ext, filename, publicUrl });
      if (!existingFilenames.has(filename)) {
        missingToUpload.push({ rawUrl, normalized, hash, ext, filename, publicUrl });
      }
    } catch (err) {
      console.warn(`[sync-local] Skipping invalid image URL ${rawUrl}:`, err instanceof Error ? err.message : String(err));
    }
  }

  let imagesMirrored = 0;
  for (let i = 0; i < missingToUpload.length; i += opts.concurrency) {
    const slice = missingToUpload.slice(i, i + opts.concurrency);
    await Promise.all(
      slice.map(async (entry) => {
        try {
          let bytes;
          let contentType;
          if (entry.localFilePath) {
            bytes = readFileSync(entry.localFilePath);
            contentType = entry.ext === "png" ? "image/png" : entry.ext === "jpg" || entry.ext === "jpeg" ? "image/jpeg" : "image/webp";
          } else {
            let imgRes = await fetch(entry.normalized, {
              method: "GET",
              redirect: "follow",
              referrerPolicy: "no-referrer",
              headers: { "User-Agent": "CoreBiz-Catalog-Sync/1.0" },
              signal: AbortSignal.timeout(15_000),
            });
            if (imgRes.status === 403) {
              imgRes = await fetch(entry.normalized, {
                method: "GET",
                redirect: "follow",
                headers: {
                  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                  Referer: `${source.base_url.replace(/\/+$/, "")}/`,
                },
                signal: AbortSignal.timeout(15_000),
              });
            }
            if (!imgRes.ok) throw new Error(`HTTP ${imgRes.status}`);
            bytes = Buffer.from(await imgRes.arrayBuffer());
            if (bytes.length > 5 * 1024 * 1024) throw new Error(`image_too_large_${bytes.length}`);
            const responseContentType = imgRes.headers.get("content-type")?.split(";")[0]?.trim() || "";
            const resolvedExt = extractImageExtension(entry.normalized, responseContentType);
            entry.ext = resolvedExt;
            entry.filename = `${entry.hash}.${resolvedExt}`;
            entry.publicUrl = `${supabaseUrl}/storage/v1/object/public/products/suppliers/${opts.supplier}/${entry.filename}`;
            imageMetaByRaw.set(entry.rawUrl, entry);
            contentType = responseContentType.startsWith("image/")
              ? responseContentType
              : (resolvedExt === "png" ? "image/png" : resolvedExt === "webp" ? "image/webp" : "image/jpeg");
          }
          const uploadRes = await callEdge({
            action: "upload_image",
            supplier_code: opts.supplier,
            filename: entry.filename,
            content_type: contentType,
            base64: bytes.toString("base64"),
          });
          if (uploadRes.uploaded) imagesMirrored++;
          if (uploadRes.public_url) entry.publicUrl = uploadRes.public_url;
          imageMetaByRaw.set(entry.rawUrl, entry);
          existingFilenames.add(entry.filename);
        } catch (err) {
          console.warn(
            `[sync-local] Failed mirroring ${entry.rawUrl}:`,
            err instanceof Error ? err.message : String(err),
          );
          imageMetaByRaw.delete(entry.rawUrl);
        }
      }),
    );
  }
  console.log(`[sync-local] Images mirrored this run: ${imagesMirrored} (reused ${uniqueRawUrls.size - missingToUpload.length})`);

  // 4. Push normalized batches via ingest_batch
  const enrichedItems = filtered.map((item) => {
    const mirroredImageUrls = [];
    let primaryImageHash = null;
    for (const rawUrl of item.imageUrls) {
      const meta = imageMetaByRaw.get(rawUrl);
      if (!meta) continue;
      if (!primaryImageHash) primaryImageHash = meta.hash;
      if (!mirroredImageUrls.includes(meta.publicUrl)) mirroredImageUrls.push(meta.publicUrl);
    }
    return { ...item, mirroredImageUrls, primaryImageHash };
  });

  const batches = [];
  for (let i = 0; i < enrichedItems.length; i += opts.batchSize) {
    batches.push(enrichedItems.slice(i, i + opts.batchSize));
  }
  if (batches.length === 0) batches.push([]);

  let runId = null;
  let finalResponse = null;
  for (let idx = 0; idx < batches.length; idx++) {
    const isFinalBatch = idx === batches.length - 1;
    const res = await callEdge({
      action: "ingest_batch",
      supplier_code: opts.supplier,
      mode: opts.mode,
      trigger: "cli",
      ...(runId ? { run_id: runId } : {}),
      is_final_batch: isFinalBatch,
      total_pages: totalPages,
      fetched_count: fetchedTotal,
      images_mirrored: imagesMirrored,
      category_ids: categoryIds,
      items: batches[idx],
    });
    runId = res.run_id;
    finalResponse = res;
    console.log(
      `[sync-local] Batch ${idx + 1}/${batches.length}: created=${res.created_count}, updated=${res.updated_count}, unchanged=${res.unchanged_count}, archived=${res.archived_count}`,
    );
  }

  writeSyncState(statePath, {
    lastSuccessDateICT: todayICT,
    lastModifiedHeader: lastModified ?? prevState.lastModifiedHeader ?? null,
    scope: scopeKey,
    lastSyncedAt: new Date().toISOString(),
    lastRunId: finalResponse?.run_id ?? null,
  });
  console.log("Push/Ingest sync complete:", JSON.stringify(finalResponse, null, 2));
}

function loadCleanedManifest(manifestPath) {
  const abs = resolve(process.cwd(), manifestPath);
  const raw = JSON.parse(readFileSync(abs, "utf8"));
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw.entries && typeof raw.entries === "object" ? raw.entries : raw;
  }
  throw new Error(`Invalid cleaned-manifest format at ${abs}`);
}

function writeDumpRaw(dumpPath, payload) {
  const abs = resolve(process.cwd(), dumpPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, `${JSON.stringify({ crawledAt: new Date().toISOString(), ...payload }, null, 2)}\n`, "utf8");
  console.log(`[sync-local] Wrote raw catalog dump to ${abs}`);
}

async function runDryLocal(opts) {
  const source = getSupplierDefaults(opts.supplier);
  const categoryIds = opts.categoryIds !== null ? opts.categoryIds : source.config.active_category_ids;
  const { totalPages, filtered, skipped, categoryCounts, uniqueUrlCount } = await fetchAllSupplierPages(
    source,
    categoryIds,
    opts.concurrency,
  );

  const uniqueImageUrls = new Set();
  let totalGalleryRefs = 0;
  const groupInputs = [];
  const activeSet = new Set(categoryIds.map(String));
  const targetSlugCounts = {};

  for (const item of filtered) {
    totalGalleryRefs += item.imageUrls.length;
    for (const img of item.imageUrls) uniqueImageUrls.add(img);
    const primary = item.imageUrls[0] ? await sha1Hex(normalizeExternalImageUrl(item.imageUrls[0])) : null;
    const childMatch = item.externalCategoryIds.find(
      (cid) => cid !== "2" && cid !== "grinding-stone" && cid !== "carbide-grinding" && (activeSet.size === 0 || activeSet.has(cid)),
    );
    const catExt = childMatch ?? item.externalCategoryIds.find((cid) => activeSet.size === 0 || activeSet.has(cid));
    const targetSlug = (catExt && CATEGORY_SLUG_BY_EXT_ID[catExt]) || "uncategorized";
    targetSlugCounts[targetSlug] = (targetSlugCounts[targetSlug] ?? 0) + 1;
    groupInputs.push({
      sku: item.sku,
      nameTh: item.nameTh,
      brand: item.brand,
      categorySlug: targetSlug,
      primaryImageHash: primary,
      coverImageUrl: item.imageUrls[0] ?? null,
    });
  }
  const groups = source.config?.group_products === false
    ? []
    : buildProductGroupPlans(source.code, groupInputs);

  if (opts.dumpRaw) {
    writeDumpRaw(opts.dumpRaw, {
      supplier: opts.supplier,
      totalPages,
      uniqueUrlCount,
      sellableItems: filtered.length,
      skippedNonSellable: skipped,
      categoryCounts,
      targetSlugCounts,
      uniqueImageUrls: [...uniqueImageUrls],
      items: filtered,
    });
  }

  const sample = filtered.slice(0, 5).map((item) => {
    const srcPrice = pickSupplierSourcePrice(item.listPrice, item.webSalePrice, source.price_basis);
    const priced = computeSupplierPrice(srcPrice, {
      ...source,
      net_price_rounding_step: source.config?.net_price_rounding_step,
      net_price_rounding_mode: source.config?.net_price_rounding_mode,
    });
    return {
      sku: item.sku,
      externalSku: item.externalSku,
      nameTh: item.nameTh,
      nameEn: item.nameEn,
      brand: item.brand,
      externalCategoryIds: item.externalCategoryIds,
      listPrice: item.listPrice,
      webSalePrice: item.webSalePrice,
      sourcePriceUsed: srcPrice,
      computed: priced,
      galleryCount: item.imageUrls.length,
      stockQty: item.stockQty,
      stockMode: item.stockMode,
    };
  });

  console.log(JSON.stringify({
    mode: "dry-run",
    supplier: opts.supplier,
    categoryIds,
    totalPages,
    sellableItems: filtered.length,
    skippedNonSellable: skipped,
    categoryCounts,
    targetSlugCounts,
    uniqueImageUrls: uniqueImageUrls.size,
    totalGalleryRefs,
    productGroupsPlanned: groups.length,
    sample,
  }, null, 2));
}

loadLocalEnv();
const opts = parseArgs(process.argv.slice(2));
if (!opts.dryRun) {
  await runPushApply(opts);
} else {
  await runDryLocal(opts);
}
