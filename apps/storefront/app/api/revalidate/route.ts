import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";

export const dynamic = "force-dynamic";

// Low-risk token (only triggers cache regeneration — no data access/mutation).
// Override via the REVALIDATE_SECRET env var on the Vercel "shop" service.
const SECRET = process.env.REVALIDATE_SECRET;

const CATALOG_SOURCES = new Set(["inventory", "products", "categories", "product_groups"]);

async function readPayload(req: NextRequest): Promise<{ source?: string; scope?: string }> {
  try {
    let parsed: unknown;
    if (typeof req.text === "function") {
      const raw = (await req.text()).trim();
      if (!raw) return {};
      parsed = JSON.parse(raw);
    } else if (typeof req.json === "function") {
      parsed = await req.json();
    } else {
      return {};
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    return {
      source: typeof record.source === "string" ? record.source.trim().toLowerCase() : undefined,
      scope: typeof record.scope === "string" ? record.scope.trim().toLowerCase() : undefined,
    };
  } catch {
    return {};
  }
}

function resolveTags(scope?: string, source?: string): string[] {
  if (scope === "all") {
    return ["storefront-public-catalog", "storefront-org"];
  }
  if (scope === "org" || source === "org_settings") {
    return ["storefront-org"];
  }
  if (scope === "catalog" || (source !== undefined && CATALOG_SOURCES.has(source))) {
    return ["storefront-public-catalog"];
  }
  return ["storefront-public-catalog", "storefront-org"];
}

async function handle(req: NextRequest) {
  if (!SECRET) {
    return NextResponse.json({ ok: false, error: "server_misconfigured" }, { status: 503 });
  }
  const secret = req.nextUrl.searchParams.get("secret") ?? req.headers.get("x-revalidate-secret");
  if (secret !== SECRET) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const payload = await readPayload(req);
  const queryScope = req.nextUrl.searchParams.get("scope")?.trim().toLowerCase() || undefined;
  const scope = queryScope ?? payload.scope;
  const tags = resolveTags(scope, payload.source);
  // Mark only the affected cache tags stale using Next's built-in "max" SWR
  // profile so catalog/inventory updates do not invalidate RootLayout org cache.
  for (const tag of tags) {
    revalidateTag(tag, "max");
  }
  if (tags.includes("storefront-public-catalog") && typeof revalidatePath === "function") {
    revalidatePath("/g/[id]", "page");
    revalidatePath("/p/[sku]", "page");
  }
  return NextResponse.json({ ok: true, revalidated: true, tags });
}

export async function POST(req: NextRequest) {
  return handle(req);
}
