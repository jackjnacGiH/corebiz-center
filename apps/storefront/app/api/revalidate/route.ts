import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";

export const dynamic = "force-dynamic";

// Low-risk token (only triggers cache regeneration — no data access/mutation).
// Override via the REVALIDATE_SECRET env var on the Vercel "shop" service.
const SECRET = process.env.REVALIDATE_SECRET;

function handle(req: NextRequest) {
  if (!SECRET) {
    return NextResponse.json({ ok: false, error: "server_misconfigured" }, { status: 503 });
  }
  const secret = req.nextUrl.searchParams.get("secret") ?? req.headers.get("x-revalidate-secret");
  if (secret !== SECRET) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  // Mark public catalog and org caches stale using Next's built-in "max" SWR
  // profile so visitors receive cached data while Vercel refreshes in background.
  revalidateTag("storefront-public-catalog", "max");
  revalidateTag("storefront-org", "max");
  return NextResponse.json({ ok: true, revalidated: true });
}

export async function POST(req: NextRequest) {
  return handle(req);
}
