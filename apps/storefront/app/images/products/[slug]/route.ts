import { NextResponse } from "next/server";
import manifest from "../../../../lib/catalog-image-manifest.json";
import { supabase } from "../../../../lib/supabase";
import {
  extractImageExtension,
  isAllowedSupabaseImageUrl,
  parseSeoImageRouteSlug,
  shortHashForImageUrl,
} from "../../../../lib/seoImageSlug";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FALLBACK_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;
const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

// Build-time snapshot index from catalog-image-manifest.json (strictly allowlisted).
let manifestIndex: Map<string, string> | null = null;
function getManifestIndex(): Map<string, string> {
  if (manifestIndex) return manifestIndex;
  const map = new Map<string, string>();
  for (const url of Object.keys(manifest as Record<string, unknown>)) {
    if (isAllowedSupabaseImageUrl(url)) {
      const hash = shortHashForImageUrl(url);
      if (!map.has(hash)) {
        map.set(hash, url);
      }
    }
  }
  manifestIndex = map;
  return map;
}

let dbIndex: Map<string, string> = new Map();
let dbIndexLoadedAt = 0;
let dbIndexPromise: Promise<Map<string, string>> | null = null;

async function getDbImageIndex(): Promise<Map<string, string>> {
  const now = Date.now();
  if (dbIndexLoadedAt > 0 && now - dbIndexLoadedAt < FALLBACK_TTL_MS) {
    return dbIndex;
  }
  if (dbIndexPromise) return dbIndexPromise;

  dbIndexPromise = (async () => {
    const next = new Map<string, string>();
    const PAGE_SIZE = 1000;
    try {
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data: products, error } = await supabase
          .from("storefront_products")
          .select("images")
          .order("id")
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        const page = (products ?? []) as { images?: unknown }[];
        for (const row of page) {
          if (!Array.isArray(row.images)) continue;
          for (const item of row.images) {
            if (typeof item === "string" && isAllowedSupabaseImageUrl(item)) {
              const hash = shortHashForImageUrl(item);
              if (!next.has(hash)) next.set(hash, item);
            }
          }
        }
        if (page.length < PAGE_SIZE) break;
      }

      for (let from = 0; ; from += PAGE_SIZE) {
        const { data: groups, error } = await supabase
          .from("product_groups")
          .select("cover_image")
          .eq("is_active", true)
          .order("id")
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        const page = (groups ?? []) as { cover_image?: unknown }[];
        for (const row of page) {
          if (typeof row.cover_image === "string" && isAllowedSupabaseImageUrl(row.cover_image)) {
            const hash = shortHashForImageUrl(row.cover_image);
            if (!next.has(hash)) next.set(hash, row.cover_image);
          }
        }
        if (page.length < PAGE_SIZE) break;
      }
    } catch {
      // Keep previous index on transient DB errors; return 404 for unknown hashes.
      return dbIndex;
    }

    dbIndex = next;
    dbIndexLoadedAt = Date.now();
    return dbIndex;
  })().finally(() => {
    dbIndexPromise = null;
  });

  return dbIndexPromise;
}

async function resolveOriginalImageUrl(hash: string): Promise<string | null> {
  const fromManifest = getManifestIndex().get(hash);
  if (fromManifest && isAllowedSupabaseImageUrl(fromManifest)) {
    return fromManifest;
  }
  const fromDb = (await getDbImageIndex()).get(hash);
  if (fromDb && isAllowedSupabaseImageUrl(fromDb)) {
    return fromDb;
  }
  return null;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const parsed = parseSeoImageRouteSlug(slug);
  if (!parsed) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const targetUrl = await resolveOriginalImageUrl(parsed.hash);
  if (!targetUrl || !isAllowedSupabaseImageUrl(targetUrl)) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const actualExt = extractImageExtension(targetUrl);
  if (actualExt !== parsed.ext) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const upstream = await fetch(targetUrl, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
    });

    if (!upstream.ok || (upstream.status >= 300 && upstream.status < 400)) {
      return new NextResponse("Not Found", { status: 404 });
    }

    const rawType = upstream.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
    const contentType = rawType.startsWith("image/")
      ? rawType
      : MIME_BY_EXT[parsed.ext] ?? "application/octet-stream";

    const body = await upstream.arrayBuffer();
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse("Bad Gateway", { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}
