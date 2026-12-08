/**
 * Edge Function: rag-search v11
 * Uses _shared/embeddings.mjs (allowNull: true) + match_knowledge_hybrid RPC
 * so search degrades cleanly to FTS/Trigram when embeddings fail, and respects language='mixed'.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildCorsHeaders, requireStaff } from "../_shared/staff-auth.mjs";
import { embedQueryWithFallback } from "../_shared/embeddings.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

interface ReqBody {
  query: string;
  match_count?: number;
  match_threshold?: number;
  language?: string | null;
  debug?: boolean;
}

async function readSecret(admin: SupabaseClient, name: string): Promise<string | null> {
  try {
    const { data, error } = await admin.rpc("get_api_secret_internal", { p_name: name });
    if (!error && data) return String(data);
  } catch { /* fallback to env */ }
  return Deno.env.get(name) ?? null;
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });

  try {
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const auth = await requireStaff(admin, req, ["owner", "admin", "staff"], SUPABASE_SERVICE_ROLE_KEY);
    if (auth.error) {
      return new Response(JSON.stringify({ error: auth.error }), {
        status: auth.status,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const body = await req.json() as ReqBody;
    if (typeof body.query !== "string" || !body.query.trim() || body.query.length > 12000) {
      return new Response(JSON.stringify({ error: "query is required" }), {
        status: 400,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const [geminiKey, openaiKey] = await Promise.all([
      readSecret(admin, "GEMINI_API_KEY"),
      readSecret(admin, "OPENAI_API_KEY"),
    ]);

    const embedRes = await embedQueryWithFallback({
      geminiKey,
      openaiKey,
      text: body.query,
      allowNull: true,
    });
    const embStr = embedRes.vector ? "[" + embedRes.vector.join(",") + "]" : null;
    const matchCount = Math.max(1, Math.min(30, Number(body.match_count) || 5));
    const matchThreshold = body.match_threshold ?? 0.3;
    const filterLanguage = body.language ?? null;

    const t1 = Date.now();
    let matches: unknown[] | null = null;
    const { data: hybridData, error: hybridErr } = await admin.rpc("match_knowledge_hybrid", {
      query_text: body.query.trim(),
      query_embedding: embStr,
      match_threshold: matchThreshold,
      match_count: matchCount,
      filter_language: filterLanguage,
      filter_visibility: "public",
    });

    if (hybridErr) {
      if ((hybridErr.code === "42883" || hybridErr.code === "PGRST202") && embStr) {
        const { data: legacyData, error: legacyErr } = await admin.rpc("match_knowledge", {
          query_embedding: embStr,
          match_threshold: matchThreshold,
          match_count: matchCount,
          filter_language: filterLanguage,
          filter_visibility: "public",
        });
        if (legacyErr) throw legacyErr;
        matches = legacyData as unknown[];
      } else {
        throw hybridErr;
      }
    } else {
      matches = hybridData as unknown[];
    }
    const search_ms = Date.now() - t1;

    return new Response(
      JSON.stringify({
        matches: matches ?? [],
        embed_ms: embedRes.elapsedMs,
        search_ms,
        provider: embedRes.provider,
        model: embedRes.model,
        embed_error_code: embedRes.errorCode,
        debug: body.debug ? {
          dim: embedRes.vector?.length ?? 0,
          first5: embedRes.vector ? embedRes.vector.slice(0, 5).map((n) => Number(n.toFixed(6))) : [],
        } : undefined,
      }),
      { headers: { ...cors, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("rag-search error:", err);
    return new Response(
      JSON.stringify({ error: (err as Error).message ?? "internal error" }),
      { status: 500, headers: { ...cors, "Content-Type": "application/json" } },
    );
  }
});
