/**
 * Edge Function: add-knowledge v3
 *
 * Uses shared Gemini/OpenAI embeddings directly and atomic chunk replacement.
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

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CHUNK_MAX_TOKENS = 500;
const CHUNK_OVERLAP_TOKENS = 50;

interface ReqBody {
  title: string;
  content: string;
  source_path?: string;
  category?: string;
  tags?: string[];
  language?: "th" | "en" | "mixed";
  visibility?: "public" | "internal";
}

function slugify(s: string): string {
  return s.toLowerCase()
    .replace(/[^\w\u0E00-\u0E7F\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
}

function approxTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

function tailTokens(text: string, tokens: number): string {
  const cc = tokens * 3;
  return text.length > cc ? text.slice(text.length - cc) : "";
}

function chunkMarkdown(md: string): string[] {
  const trimmed = md.trim();
  if (!trimmed) return [];

  const sections = trimmed.split(/(?=^##\s)/m).map((s) => s.trim()).filter(Boolean);
  const sects = sections.length > 0 ? sections : [trimmed];

  const result: string[] = [];
  for (const sec of sects) {
    if (approxTokens(sec) <= CHUNK_MAX_TOKENS) {
      result.push(sec);
      continue;
    }
    const paragraphs = sec.split(/\n\n+/);
    let buf = "";
    let bufTokens = 0;
    for (const para of paragraphs) {
      const pT = approxTokens(para);
      if (bufTokens + pT > CHUNK_MAX_TOKENS && buf) {
        result.push(buf.trim());
        const overlap = tailTokens(buf, CHUNK_OVERLAP_TOKENS);
        buf = overlap ? overlap + "\n\n" + para : para;
        bufTokens = approxTokens(buf);
      } else {
        buf = buf ? buf + "\n\n" + para : para;
        bufTokens += pT;
      }
    }
    if (buf.trim()) result.push(buf.trim());
  }
  return result;
}

async function sha256(s: string): Promise<string> {
  const data = new TextEncoder().encode(s);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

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

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });

  try {
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const auth = await requireStaff(admin, req, ["owner", "admin"], SUPABASE_SERVICE_ROLE_KEY);
    if (auth.error) {
      return new Response(JSON.stringify({ error: auth.error }), {
        status: auth.status,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const body = await req.json() as ReqBody;
    const bodyError = knowledgeInputError(body);
    if (bodyError) {
      return new Response(JSON.stringify({ error: bodyError }), {
        status: 400,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
    const category = body.category?.trim() || "manual";
    const slug = slugify(body.title) || `note-${Date.now()}`;
    const source_path = body.source_path?.trim() || `${category}/${yyyy}-${mm}/${slug}.md`;

    const chunks = chunkMarkdown(body.content);
    if (chunks.length === 0) {
      return new Response(JSON.stringify({ error: "content produced no chunks" }), {
        status: 400,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const inputError = embeddingInputError(chunks);
    if (inputError || body.content.length > 200000 || source_path.length > 512) {
      return new Response(JSON.stringify({ error: inputError ?? "content_too_large" }), {
        status: 400,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    if (auth.actor?.id) {
      const { data: withinBudget, error: budgetError } = await admin.rpc("consume_embedding_budget_internal", {
        p_actor_id: auth.actor.id,
        p_characters: chunks.reduce((n, c) => n + c.length, 0),
      });
      if (budgetError && budgetError.code !== "42883" && budgetError.code !== "PGRST202") {
        return new Response(JSON.stringify({ error: "embedding_budget_unavailable" }), {
          status: 503,
          headers: { ...cors, "Content-Type": "application/json" },
        });
      }
      if (withinBudget === false) {
        return new Response(JSON.stringify({ error: "embedding_rate_limited" }), {
          status: 429,
          headers: { ...cors, "Content-Type": "application/json" },
        });
      }
    }

    const [geminiKey, openaiKey] = await Promise.all([
      readSecret(admin, "GEMINI_API_KEY"),
      readSecret(admin, "OPENAI_API_KEY"),
    ]);
    const embedResult = await embedDocumentsBatch({
      geminiKey,
      openaiKey,
      texts: chunks,
      taskType: "RETRIEVAL_DOCUMENT",
    });
    const embeddings = embedResult.vectors;
    if (embeddings.length !== chunks.length || embeddings.some((e) => e.length !== 1536 || e.some((n) => !Number.isFinite(n)))) {
      throw new Error("invalid_embeddings");
    }

    const embeddingVersion = embedResult.provider === "gemini" ? "gemini-1536-v1" : "openai-1536-v1";
    const embeddedAt = new Date().toISOString();
    const rows = await Promise.all(chunks.map(async (c, i) => ({
      source_path,
      source_type: "manual",
      category,
      title: body.title,
      content: c,
      metadata: { added_via: "web_admin" },
      embedding: "[" + embeddings[i].join(",") + "]",
      embedding_model: embedResult.model,
      embedding_dimensions: 1536,
      embedding_version: embeddingVersion,
      embedded_at: embeddedAt,
      language: body.language ?? "th",
      chunk_index: i,
      content_hash: await sha256(c),
      token_count: Math.ceil(c.length / 3),
      tags: body.tags ?? [],
      visibility: body.visibility ?? "public",
    })));

    let inserted: unknown = null;
    const { data: chunksData, error: chunksErr } = await admin.rpc("replace_knowledge_chunks_atomic", {
      p_source_path: source_path,
      p_chunks: rows,
    });
    if (chunksErr && (chunksErr.code === "42883" || chunksErr.code === "PGRST202")) {
      const { data: legacyData, error: legacyErr } = await admin.rpc("replace_knowledge_atomic", {
        p_source_path: source_path,
        p_rows: rows,
        p_actor_id: auth.actor.id,
      });
      if (legacyErr) throw legacyErr;
      inserted = legacyData;
    } else if (chunksErr) {
      throw chunksErr;
    } else {
      inserted = chunksData;
    }

    return new Response(
      JSON.stringify({
        source_path,
        category,
        chunks_count: chunks.length,
        embedding_provider: embedResult.provider,
        embedding_model: embedResult.model,
        ids: Array.isArray(inserted) ? (inserted as Array<{ id: string }>).map((r) => r.id) : [],
      }),
      { headers: { ...cors, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("add-knowledge error:", err);
    return new Response(
      JSON.stringify({ error: (err as Error).message ?? "internal error" }),
      { status: 500, headers: { ...cors, "Content-Type": "application/json" } },
    );
  }
});
