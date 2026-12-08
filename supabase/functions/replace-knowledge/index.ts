/**
 * replace-knowledge v4
 *
 * Computes ALL embeddings BEFORE calling replace_knowledge_chunks_atomic
 * so existing KB chunks are never deleted on upstream embedding failure.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  buildCorsHeaders,
  embeddingInputError,
  knowledgeInputError,
  requireStaff,
} from "../_shared/staff-auth.mjs";
import { embedDocumentsBatch } from "../_shared/embeddings.mjs";

interface ReqBody {
  source_path: string;
  title: string;
  content: string;
  category?: string;
  tags?: string[];
  language?: "th" | "en" | "mixed";
  visibility?: "public" | "internal";
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  const jsonError = (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json", ...cors },
    });

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    if (req.method !== "POST") return jsonError("method_not_allowed", 405);
    const auth = await requireStaff(admin, req, ["owner", "admin"], serviceKey);
    if (auth.error) return jsonError(auth.error, auth.status);

    const body: ReqBody = await req.json();
    const bodyError = knowledgeInputError(body, true);
    if (bodyError) return jsonError(bodyError, 400);

    const source_path = (body.source_path ?? "").trim();
    const title = (body.title ?? "").trim();
    const content = (body.content ?? "").trim();
    const category = (body.category ?? "manual").trim() || "manual";
    const tags = body.tags ?? [];
    const language = body.language ?? "th";
    const visibility = body.visibility ?? "public";

    if (!source_path) return jsonError("source_path required", 400);
    if (!title) return jsonError("title required", 400);
    if (!content) return jsonError("content required", 400);

    const [geminiKey, openaiKey] = await Promise.all([
      readSecret(admin, "GEMINI_API_KEY"),
      readSecret(admin, "OPENAI_API_KEY"),
    ]);
    if (!geminiKey && !openaiKey) {
      return jsonError("GEMINI_API_KEY / OPENAI_API_KEY ยังไม่ได้ตั้ง — Settings → Integrations", 500);
    }

    // Preserve original source_type (constrained to ingestion mechanism).
    let source_type = "manual";
    {
      const { data: existing, error: existingError } = await admin
        .from("knowledge_chunks")
        .select("source_type")
        .eq("source_path", source_path)
        .limit(1)
        .maybeSingle();
      if (existingError) throw existingError;
      if (existing?.source_type) source_type = existing.source_type as string;
    }

    const sections = chunkByH2(content);
    if (sections.length === 0) {
      return jsonError("ไม่มีเนื้อหาหลังแยก chunks", 400);
    }

    const inputError = embeddingInputError(sections.map((s) => s.body));
    if (inputError || content.length > 200000 || source_path.length > 512) {
      return jsonError(inputError ?? "content_too_large", 400);
    }

    if (auth.actor?.id) {
      const { data: withinBudget, error: budgetError } = await admin.rpc("consume_embedding_budget_internal", {
        p_actor_id: auth.actor.id,
        p_characters: sections.reduce((n, s) => n + s.body.length, 0),
      });
      if (budgetError && budgetError.code !== "42883" && budgetError.code !== "PGRST202") {
        return jsonError("embedding_budget_unavailable", 503);
      }
      if (withinBudget === false) return jsonError("embedding_rate_limited", 429);
    }

    // Compute ALL embeddings FIRST before touching DB rows.
    const embedResult = await embedDocumentsBatch({
      geminiKey,
      openaiKey,
      texts: sections.map((s) => s.body),
      taskType: "RETRIEVAL_DOCUMENT",
    });
    const embeddings = embedResult.vectors;
    if (embeddings.length !== sections.length || embeddings.some((e) => e.length !== 1536 || e.some((n) => !Number.isFinite(n)))) {
      throw new Error("invalid_embeddings");
    }

    const embeddingVersion = embedResult.provider === "gemini" ? "gemini-1536-v1" : "openai-1536-v1";
    const now = new Date().toISOString();
    const rows = sections.map((s, i) => ({
      source_path,
      source_type,
      category,
      title,
      content: s.body,
      chunk_index: i,
      language,
      visibility,
      tags,
      token_count: estimateTokens(s.body),
      content_hash: simpleHash(source_path + "#" + i + ":" + s.body),
      metadata: {
        section_heading: s.heading ?? null,
        updated_via: "replace-knowledge",
      },
      embedding: "[" + embeddings[i].join(",") + "]",
      embedding_model: embedResult.model,
      embedding_dimensions: 1536,
      embedding_version: embeddingVersion,
      embedded_at: now,
      created_at: now,
      updated_at: now,
    }));

    const { error: atomicErr } = await admin.rpc("replace_knowledge_chunks_atomic", {
      p_source_path: source_path,
      p_chunks: rows,
    });
    if (atomicErr && (atomicErr.code === "42883" || atomicErr.code === "PGRST202")) {
      const { error: legacyErr } = await admin.rpc("replace_knowledge_atomic", {
        p_source_path: source_path,
        p_rows: rows,
        p_actor_id: auth.actor.id,
      });
      if (legacyErr) throw legacyErr;
    } else if (atomicErr) {
      throw atomicErr;
    }

    return new Response(
      JSON.stringify({
        source_path,
        source_type,
        category,
        chunks_count: sections.length,
        embedding_provider: embedResult.provider,
        embedding_model: embedResult.model,
        total_tokens: rows.reduce((acc, r) => acc + (r.token_count ?? 0), 0),
      }),
      { headers: { "Content-Type": "application/json", ...cors } },
    );
  } catch (e) {
    console.error("replace-knowledge error:", e);
    return jsonError((e as Error).message ?? String(e), 500);
  }
});

async function readSecret(admin: SupabaseClient, name: string): Promise<string | null> {
  try {
    const { data, error } = await admin.rpc("get_api_secret_internal", { p_name: name });
    if (!error && data) return String(data);
    if (error) console.warn(`readSecret(${name}) failed:`, error.message);
  } catch (e) {
    console.warn(`readSecret(${name}) error:`, (e as Error).message);
  }
  return Deno.env.get(name) ?? null;
}

function chunkByH2(content: string): Array<{ heading: string | null; body: string }> {
  const lines = content.split(/\r?\n/);
  const out: Array<{ heading: string | null; body: string }> = [];
  let curHeading: string | null = null;
  let curBuf: string[] = [];

  const flush = () => {
    const body = curBuf.join("\n").trim();
    if (body) out.push({ heading: curHeading, body: (curHeading ? `## ${curHeading}\n\n` : "") + body });
    curBuf = [];
  };

  for (const line of lines) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) {
      flush();
      curHeading = m[1].trim();
    } else {
      curBuf.push(line);
    }
  }
  flush();

  if (out.length === 0 && content.trim()) {
    out.push({ heading: null, body: content.trim() });
  }
  return out;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 3));
}

function simpleHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
