/**
 * Staff-only administration for the guarded bot learning loop.
 *
 * Browser clients never read the learning tables directly. This function
 * verifies the caller, checks the same staff role used by RLS, and executes
 * every setting/review change with the service role. Approved guidance still
 * passes a second runtime guard inside rag-chat before it can affect a reply.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  normalizeConversationState,
  redactConversationMemoryText,
} from "../_shared/conversation-memory.mjs";
import {
  buildCorsHeaders,
  knowledgeInputError,
  requireStaff,
} from "../_shared/staff-auth.mjs";
import { embedDocumentsBatch } from "../_shared/embeddings.mjs";

const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
};
const safeBoolean = (value: unknown, fallback: boolean) => typeof value === "boolean" ? value : fallback;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_CANDIDATE_KINDS = new Set(["knowledge_gap", "follow_up_needed", "repeat_question", "product_alias"]);

/**
 * Permit safe procedural coaching (e.g., how to ask follow-ups or handle VAT/lead-time)
 * while blocking concrete numeric prices, stock quantities, bank digits, phones,
 * 13-digit Tax IDs, and cost/margin leaks.
 */
export function isSafeGuidance(value: string): boolean {
  const text = String(value ?? "").trim();
  if (!text) return false;
  const costOrMarginLeak = /\b(?:cost|margin|buying\s*price|buy\s*price|wholesale)\b|ราคาทุน|ต้นทุน|กำไร|ราคาซื้อเข้า|ราคาเข้า/iu;
  const concretePrice = /(?:฿|\bTHB\b)\s*\d|\d[\d,]*(?:\.\d{1,2})?\s*(?:บาท|บ\.|THB|฿)/iu;
  const shippingFeeClause = /(?:ค่าส่ง|ค่าจัดส่ง|ส่งฟรี|ฟรี\s*!?\s*ค่าส่ง|shipping\s*(?:fee|cost)|free\s*shipping|ยอดสั่งซื้อตั้งแต่)/iu;
  const productPriceContext = /(?:ราคาสินค้า|ราคา\s*\d|ชิ้นละ|แผ่นละ|ม้วนละ|กล่องละ|แพ็คละ|อันละ|ต่อชิ้น|ส่วนลด|ลดเหลือ|(?<!ฝ่าย|ยอด|ทีม|พนักงาน)ขาย|\bunit\s*price\b)/iu;
  const hasUnsafePriceLine = text.split(/\r?\n/).some((line) =>
    concretePrice.test(line) && (!shippingFeeClause.test(line) || productPriceContext.test(line))
  );
  const concreteStock = /(?:สต็อก|คงเหลือ|stock|inventory)\s*(?:มี|เหลือ|อยู่ที่|=|:)?\s*\d+/iu;
  const bankDigits = /(?:เลข(?:ที่)?บัญชี|บัญชีธนาคาร|prompt\s*pay|พร้อมเพย์).{0,25}\d{6,}|\b\d{3}-?\d-?\d{5}-?\d\b/iu;
  const thaiPhone = /(?:^|[^\d])(?:(?:\+|00)?66|0)(?:[\s./()-]*\d){8,9}(?:[^\d]|$)/u;
  const taxId = /(?:^|[^\d])(?:\d[\s./()_-]*){12}\d(?:[^\d]|$)/u;
  const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}\b/iu;
  return !hasUnsafePriceLine && ![costOrMarginLeak, concreteStock, bankDigits, thaiPhone, taxId, email]
    .some((re) => re.test(text));
}

function normalizeTerms(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((term) => String(term).trim()).filter(Boolean))].slice(0, 8);
}

function isSafeStaffMemoryNote(value: string): boolean {
  if (!value) return true;
  const restrictedLabel = /(?:\b(?:cost|margin|price|stock|inventory|purchase\s*order|password|secret|token|bank\s*account|payment|address|e-?mail|phone)\b|ราคาทุน|กำไร|ราคา|สต็อก|คงเหลือ|ใบสั่งซื้อ|รหัสผ่าน|โทเคน|บัญชีธนาคาร|ชำระเงิน|ที่อยู่|อีเมล|เบอร์โทร|เลขผู้เสียภาษี)/iu;
  const emailValue = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}\b/iu;
  const thaiPhoneValue = /(?:^|[^\d])(?:(?:\+|00)?66|0)(?:[\s./()-]*\d){8,9}(?:[^\d]|$)/u;
  const taxIdValue = /(?:^|[^\d])(?:\d[\s./()_-]*){12}\d(?:[^\d]|$)/u;
  const moneyValue = /(?:฿\s*\d|\d[\d,.]*\s*(?:บาท|THB))/iu;
  return ![restrictedLabel, emailValue, thaiPhoneValue, taxIdValue, moneyValue]
    .some((pattern) => pattern.test(value));
}

function safeMemoryText(value: unknown, max: number): string {
  return redactConversationMemoryText(value, max * 2)
    .replace(/\[(?:image|email|phone|link|sensitive-number|restricted-detail)\]/giu, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function safeMemoryList(value: unknown, maxItems = 8): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => safeMemoryText(item, 160)).filter(Boolean))].slice(0, maxItems);
}

function memoryView(row: Record<string, unknown> | null) {
  if (!row) return null;
  const rawState = row.structured_state && typeof row.structured_state === "object"
    ? row.structured_state as Record<string, unknown>
    : {};
  const state = normalizeConversationState(rawState);
  return {
    summary: safeMemoryText(row.summary, 1200),
    topics: safeMemoryList(row.topics),
    active_intent: state.active_intent ?? "",
    products: state.products,
    application: state.application ?? "",
    machine: state.machine ?? "",
    material: state.material ?? "",
    confirmed_facts: state.confirmed_facts,
    pending_questions: state.pending_questions.slice(0, 5),
    preferences: state.preferences,
    last_action: state.last_action ?? "",
    staff_note: safeMemoryText(row.staff_note, 1000),
    staff_locked: row.staff_locked === true,
    updated_at: row.updated_at ? String(row.updated_at) : null,
    expires_at: row.expires_at ? String(row.expires_at) : null,
  };
}

function fingerprintFor(kind: string, text: string): string {
  const norm = `${kind}:${text.toLowerCase().replace(/[\s\-_/.,!?;:()[\]{}"'`~]/g, "")}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < norm.length; i++) {
    hash ^= norm.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function slugify(s: string): string {
  return s.toLowerCase()
    .replace(/[^\w\u0E00-\u0E7F\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
}

function chunkMarkdown(md: string): string[] {
  const trimmed = md.trim();
  if (!trimmed) return [];
  const sections = trimmed.split(/(?=^##\s)/m).map((s) => s.trim()).filter(Boolean);
  const sects = sections.length > 0 ? sections : [trimmed];
  const out: string[] = [];
  for (const sec of sects) {
    if (Math.ceil(sec.length / 3) <= 500) {
      out.push(sec);
      continue;
    }
    const paragraphs = sec.split(/\n\n+/);
    let buf = "";
    for (const p of paragraphs) {
      if (Math.ceil((buf.length + p.length) / 3) > 500 && buf) {
        out.push(buf.trim());
        buf = p;
      } else {
        buf = buf ? `${buf}\n\n${p}` : p;
      }
    }
    if (buf.trim()) out.push(buf.trim());
  }
  return out;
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
  } catch { /* fallback */ }
  return Deno.env.get(name) ?? null;
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  const json = (body: Record<string, unknown>, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", ...cors },
    });
  const ok = (extra: Record<string, unknown> = {}) => json({ ok: true, ...extra });
  const fail = (error: string, status = 200) => json({ ok: false, error }, status);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return fail("method_not_allowed", 405);

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    serviceKey,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const auth = await requireStaff(admin, req, ["owner", "admin", "staff"], serviceKey);
  if (auth.error || !auth.actor) return fail(auth.error ?? "forbidden", auth.status ?? 403);
  const callerId = auth.actor.id as string | null;

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail("invalid_request", 400); }
  const action = String(body.action ?? "");

  if (action === "get_settings") {
    const { data, error } = await admin.from("bot_learning_settings").select("*").eq("id", true).single();
    return error ? fail(error.message, 500) : ok({ settings: data });
  }

  if (action === "update_settings") {
    const patch = (body.settings && typeof body.settings === "object") ? body.settings as Record<string, unknown> : {};
    const { data: current, error: readError } = await admin.from("bot_learning_settings").select("*").eq("id", true).single();
    if (readError || !current) return fail(readError?.message ?? "settings_not_found", 500);
    const { data, error } = await admin.from("bot_learning_settings").update({
      enabled: safeBoolean(patch.enabled, Boolean(current.enabled)),
      context_memory_enabled: safeBoolean(patch.context_memory_enabled, Boolean(current.context_memory_enabled)),
      structured_memory_enabled: safeBoolean(
        patch.structured_memory_enabled,
        Boolean(current.structured_memory_enabled),
      ),
      candidate_capture_enabled: safeBoolean(patch.candidate_capture_enabled, Boolean(current.candidate_capture_enabled)),
      memory_ttl_days: clampInt(patch.memory_ttl_days, 7, 365, Number(current.memory_ttl_days)),
      max_context_chars: clampInt(patch.max_context_chars, 160, 1200, Number(current.max_context_chars)),
      updated_at: new Date().toISOString(),
      updated_by: callerId,
    }).eq("id", true).select("*").single();
    return error ? fail(error.message, 500) : ok({ settings: data });
  }

  if (action === "get_conversation_memory") {
    const conversationId = String(body.conversation_id ?? "").trim();
    if (!UUID_RE.test(conversationId)) return fail("invalid_conversation", 400);
    const now = new Date().toISOString();
    const { data, error } = await admin
      .from("bot_conversation_memory")
      .select("summary, topics, structured_state, staff_note, staff_locked, updated_at, expires_at")
      .eq("conversation_id", conversationId)
      .gt("expires_at", now)
      .maybeSingle();
    return error ? fail("memory_read_failed", 500) : ok({ memory: memoryView(data as Record<string, unknown> | null) });
  }

  if (action === "update_conversation_memory") {
    const conversationId = String(body.conversation_id ?? "").trim();
    if (!UUID_RE.test(conversationId)) return fail("invalid_conversation", 400);
    const staffNote = safeMemoryText(body.staff_note, 1000);
    if (!isSafeStaffMemoryNote(staffNote)) return fail("unsafe_memory_note", 400);
    const staffLocked = body.staff_locked === true;

    const { data: conversation, error: conversationError } = await admin
      .from("chat_conversations")
      .select("id, channel")
      .eq("id", conversationId)
      .maybeSingle();
    if (conversationError) return fail("conversation_read_failed", 500);
    if (!conversation) return fail("conversation_not_found", 404);

    const { data: current, error: currentError } = await admin
      .from("bot_conversation_memory")
      .select("conversation_id, locked_fields, expires_at")
      .eq("conversation_id", conversationId)
      .maybeSingle();
    if (currentError) return fail("memory_read_failed", 500);
    if (current?.expires_at && Date.parse(String(current.expires_at)) <= Date.now()) {
      return fail("memory_expired", 410);
    }

    const lockedFields = Array.isArray(current?.locked_fields)
      ? current.locked_fields.map((field) => String(field)).filter(Boolean).slice(0, 32)
      : [];
    const { data: written, error: writeError } = await admin.rpc(
      "set_bot_conversation_memory_staff_control",
      {
        p_conversation_id: conversationId,
        p_locked_fields: lockedFields,
        p_staff_note: staffNote || null,
        p_staff_locked: staffLocked,
      },
    );
    if (writeError) return fail("memory_write_failed", 500);
    if (written !== true) return fail("conversation_not_found", 404);

    const { data: saved, error: savedError } = await admin
      .from("bot_conversation_memory")
      .select("summary, topics, structured_state, staff_note, staff_locked, updated_at, expires_at")
      .eq("conversation_id", conversationId)
      .gt("expires_at", new Date().toISOString())
      .single();
    return savedError
      ? fail("memory_read_failed", 500)
      : ok({ memory: memoryView(saved as Record<string, unknown>) });
  }

  if (action === "list_candidates") {
    const requestedStatus = String(body.status ?? "pending");
    const status = ["pending", "approved", "dismissed", "all"].includes(requestedStatus) ? requestedStatus : "pending";
    const limit = clampInt(body.limit, 1, 100, 40);
    let query = admin.from("bot_learning_candidates").select("*").order("last_seen_at", { ascending: false }).limit(limit);
    if (status !== "all") query = query.eq("status", status);
    const { data, error } = await query;
    return error ? fail(error.message, 500) : ok({ candidates: data ?? [] });
  }

  if (action === "create_candidate") {
    const conversationId = typeof body.conversation_id === "string" && UUID_RE.test(body.conversation_id.trim())
      ? body.conversation_id.trim()
      : null;
    const candidateKind = String(body.candidate_kind ?? "knowledge_gap").trim();
    if (!VALID_CANDIDATE_KINDS.has(candidateKind)) return fail("invalid_candidate_kind", 400);
    const sampleText = safeMemoryText(body.sample_text, 500);
    if (sampleText.length < 3) return fail("invalid_sample_text", 400);
    const triggerTerms = normalizeTerms(body.trigger_terms);
    const rawGuidance = typeof body.approved_guidance === "string" ? body.approved_guidance.trim().slice(0, 1200) : "";
    const reviewNote = typeof body.review_note === "string" ? safeMemoryText(body.review_note, 1000) || null : null;
    if (rawGuidance && !isSafeGuidance(rawGuidance)) return fail("unsafe_guidance", 400);
    const approveImmediately = Boolean(rawGuidance && triggerTerms.length > 0);
    const fingerprint = fingerprintFor(candidateKind, sampleText);
    const now = new Date().toISOString();

    const { data: existing } = await admin.from("bot_learning_candidates")
      .select("id, occurrence_count")
      .eq("candidate_kind", candidateKind)
      .eq("fingerprint", fingerprint)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await admin.from("bot_learning_candidates").update({
        occurrence_count: Math.min(999999, Number(existing.occurrence_count ?? 1) + 1),
        last_seen_at: now,
        updated_at: now,
        ...(approveImmediately ? {
          status: "approved",
          trigger_terms: triggerTerms,
          approved_guidance: rawGuidance,
          review_note: reviewNote,
          reviewed_by: callerId,
          reviewed_at: now,
        } : {}),
      }).eq("id", existing.id);
      return error ? fail(error.message, 500) : ok({ id: existing.id, deduplicated: true });
    }

    const { data: inserted, error } = await admin.from("bot_learning_candidates").insert({
      conversation_id: conversationId,
      candidate_kind: candidateKind,
      fingerprint,
      sample_text: sampleText,
      trigger_terms: triggerTerms.length > 0 ? triggerTerms : [sampleText.slice(0, 160)],
      risk_level: "low",
      status: approveImmediately ? "approved" : "pending",
      ...(approveImmediately ? {
        approved_guidance: rawGuidance,
        review_note: reviewNote,
        reviewed_by: callerId,
        reviewed_at: now,
      } : { review_note: reviewNote }),
    }).select("id").single();
    return error ? fail(error.message, 500) : ok({ id: inserted.id });
  }

  if (action === "record_staff_override") {
    const conversationId = String(body.conversation_id ?? "").trim();
    if (!UUID_RE.test(conversationId)) return fail("invalid_conversation", 400);
    const staffReplyText = safeMemoryText(body.staff_reply_text, 500);
    if (!staffReplyText) return fail("invalid_staff_reply", 400);
    const botMessageText = safeMemoryText(body.bot_message_text, 300);
    const sampleText = botMessageText
      ? `Override: ${botMessageText.slice(0, 220)} -> ${staffReplyText.slice(0, 240)}`.slice(0, 500)
      : staffReplyText;
    const candidateKind = "follow_up_needed";
    const fingerprint = fingerprintFor(candidateKind, sampleText);
    const now = new Date().toISOString();
    const reviewNote = safeMemoryText(
      `Staff override recorded${body.bot_message_id ? ` (bot_msg:${String(body.bot_message_id).slice(0, 40)})` : ""}`,
      1000,
    );

    const { data: existing } = await admin.from("bot_learning_candidates")
      .select("id, occurrence_count")
      .eq("candidate_kind", candidateKind)
      .eq("fingerprint", fingerprint)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await admin.from("bot_learning_candidates").update({
        occurrence_count: Math.min(999999, Number(existing.occurrence_count ?? 1) + 1),
        last_seen_at: now,
        updated_at: now,
        review_note: reviewNote,
      }).eq("id", existing.id);
      return error ? fail(error.message, 500) : ok({ id: existing.id, deduplicated: true });
    }

    const { data: inserted, error } = await admin.from("bot_learning_candidates").insert({
      conversation_id: conversationId,
      candidate_kind: candidateKind,
      fingerprint,
      sample_text: sampleText,
      trigger_terms: [sampleText.slice(0, 160)],
      risk_level: "medium",
      status: "pending",
      review_note: reviewNote,
    }).select("id").single();
    return error ? fail(error.message, 500) : ok({ id: inserted.id });
  }

  if (action === "approve_candidate" || action === "update_approved_candidate") {
    const id = String(body.id ?? "");
    const review = (body.review && typeof body.review === "object") ? body.review as Record<string, unknown> : {};
    const triggerTerms = normalizeTerms(review.trigger_terms);
    const guidance = String(review.approved_guidance ?? "").trim().slice(0, 1200);
    const reviewNote = String(review.review_note ?? "").trim().slice(0, 1000) || null;
    if (!UUID_RE.test(id) || triggerTerms.length === 0 || !guidance) return fail("invalid_review", 400);
    if (!isSafeGuidance(guidance)) return fail("unsafe_guidance", 400);
    const now = new Date().toISOString();
    const { data, error } = await admin.from("bot_learning_candidates").update({
      status: "approved",
      trigger_terms: triggerTerms,
      approved_guidance: guidance,
      review_note: reviewNote,
      reviewed_by: callerId,
      reviewed_at: now,
      updated_at: now,
    }).eq("id", id).select("id").maybeSingle();
    return error || !data ? fail(error?.message ?? "candidate_not_found", error ? 500 : 404) : ok();
  }

  if (action === "dismiss_candidate" || action === "revoke_candidate") {
    const id = String(body.id ?? "");
    if (!UUID_RE.test(id)) return fail("invalid_candidate", 400);
    const reviewNote = String(body.review_note ?? "").trim().slice(0, 1000) || null;
    const now = new Date().toISOString();
    const { data, error } = await admin.from("bot_learning_candidates").update({
      status: "dismissed",
      trigger_terms: [],
      approved_guidance: null,
      review_note: reviewNote,
      reviewed_by: callerId,
      reviewed_at: now,
      updated_at: now,
    }).eq("id", id).select("id").maybeSingle();
    return error || !data ? fail(error?.message ?? "candidate_not_found", error ? 500 : 404) : ok();
  }

  if (action === "promote_to_synonym") {
    const id = String(body.id ?? "");
    const canonical = String(body.canonical ?? "").trim().slice(0, 120);
    const aliases = Array.isArray(body.aliases)
      ? [...new Set(body.aliases.map((a) => String(a).trim()).filter(Boolean))].slice(0, 20)
      : [];
    if (!canonical || aliases.length === 0) return fail("invalid_synonym_input", 400);

    const { data: existing } = await admin.from("keyword_synonyms")
      .select("id, aliases")
      .ilike("canonical", canonical)
      .maybeSingle();

    if (existing?.id) {
      const merged = [...new Set([...(Array.isArray(existing.aliases) ? existing.aliases : []), ...aliases])].slice(0, 30);
      const { error: upErr } = await admin.from("keyword_synonyms").update({
        aliases: merged,
        is_active: true,
      }).eq("id", existing.id);
      if (upErr) return fail(upErr.message, 500);
    } else {
      const { error: insErr } = await admin.from("keyword_synonyms").insert({
        canonical,
        aliases,
        is_active: true,
      });
      if (insErr) return fail(insErr.message, 500);
    }

    if (UUID_RE.test(id)) {
      const now = new Date().toISOString();
      await admin.from("bot_learning_candidates").update({
        status: "dismissed",
        review_note: `Promoted to keyword_synonyms: ${canonical}`,
        reviewed_by: callerId,
        reviewed_at: now,
        updated_at: now,
      }).eq("id", id);
    }
    return ok({ canonical, aliases });
  }

  if (action === "promote_to_kb") {
    const id = String(body.id ?? "");
    const kbInput = {
      title: body.title,
      content: body.content,
      category: body.category,
      tags: body.tags,
      language: body.language,
      visibility: body.visibility,
    };
    const kbErr = knowledgeInputError(kbInput);
    if (kbErr) return fail(kbErr, 400);

    const title = String(body.title).trim();
    const content = String(body.content).trim();
    const category = typeof body.category === "string" && body.category.trim() ? body.category.trim() : "faq";
    const language = (body.language as "th" | "en" | "mixed") ?? "th";
    const visibility = (body.visibility as "public" | "internal") ?? "public";
    const tags = Array.isArray(body.tags) ? body.tags.map(String) : [];

    const nowDate = new Date();
    const yyyy = nowDate.getUTCFullYear();
    const mm = String(nowDate.getUTCMonth() + 1).padStart(2, "0");
    const slug = slugify(title) || `learned-${Date.now()}`;
    const source_path = `${category}/${yyyy}-${mm}/${slug}.md`;

    const chunks = chunkMarkdown(content);
    if (chunks.length === 0) return fail("content_produced_no_chunks", 400);

    const [geminiKey, openaiKey] = await Promise.all([
      readSecret(admin, "GEMINI_API_KEY"),
      readSecret(admin, "OPENAI_API_KEY"),
    ]);
    const embedRes = await embedDocumentsBatch({
      geminiKey,
      openaiKey,
      texts: chunks,
      taskType: "RETRIEVAL_DOCUMENT",
    });

    const embeddingVersion = embedRes.provider === "gemini" ? "gemini-1536-v1" : "openai-1536-v1";
    const now = nowDate.toISOString();
    const rows = await Promise.all(chunks.map(async (c, i) => ({
      source_path,
      source_type: "manual",
      category,
      title,
      content: c,
      metadata: { added_via: "bot_learning_promote", candidate_id: UUID_RE.test(id) ? id : null },
      embedding: "[" + embedRes.vectors[i].join(",") + "]",
      embedding_model: embedRes.model,
      embedding_dimensions: 1536,
      embedding_version: embeddingVersion,
      embedded_at: now,
      language,
      chunk_index: i,
      content_hash: await sha256(c),
      token_count: Math.ceil(c.length / 3),
      tags,
      visibility,
    })));

    const { error: atomicErr } = await admin.rpc("replace_knowledge_chunks_atomic", {
      p_source_path: source_path,
      p_chunks: rows,
    });
    if (atomicErr && (atomicErr.code === "42883" || atomicErr.code === "PGRST202")) {
      const { error: legacyErr } = await admin.rpc("replace_knowledge_atomic", {
        p_source_path: source_path,
        p_rows: rows,
        p_actor_id: callerId,
      });
      if (legacyErr) return fail(legacyErr.message, 500);
    } else if (atomicErr) {
      return fail(atomicErr.message, 500);
    }

    if (UUID_RE.test(id)) {
      await admin.from("bot_learning_candidates").update({
        status: "dismissed",
        review_note: `Promoted to KB: ${source_path}`,
        reviewed_by: callerId,
        reviewed_at: now,
        updated_at: now,
      }).eq("id", id);
    }
    return ok({ source_path, chunks_count: chunks.length });
  }

  if (action === "reembed_all_knowledge") {
    if (auth.actor?.role && !["owner", "admin", "service_role"].includes(String(auth.actor.role))) {
      return fail("forbidden", 403);
    }
    const { data: rows, error: readErr } = await admin
      .from("knowledge_chunks")
      .select("id, content")
      .order("source_path", { ascending: true })
      .order("chunk_index", { ascending: true });
    if (readErr) return fail(readErr.message, 500);
    const list = (rows ?? []) as Array<{ id: string; content: string }>;
    if (list.length === 0) return ok({ updated_count: 0, provider: null, model: null, elapsed_ms: 0 });

    const [geminiKey, openaiKey] = await Promise.all([
      readSecret(admin, "GEMINI_API_KEY"),
      readSecret(admin, "OPENAI_API_KEY"),
    ]);
    const embedRes = await embedDocumentsBatch({
      geminiKey,
      openaiKey,
      texts: list.map((r) => String(r.content ?? "")),
      taskType: "RETRIEVAL_DOCUMENT",
    });
    const embeddingVersion = embedRes.provider === "gemini" ? "gemini-1536-v1" : "openai-1536-v1";
    const now = new Date().toISOString();

    for (let i = 0; i < list.length; i++) {
      const vecStr = "[" + embedRes.vectors[i].join(",") + "]";
      const { error: upErr } = await admin
        .from("knowledge_chunks")
        .update({
          embedding: vecStr,
          embedding_model: embedRes.model,
          embedding_dimensions: 1536,
          embedding_version: embeddingVersion,
          embedded_at: now,
          updated_at: now,
        })
        .eq("id", list[i].id);
      if (upErr) return fail(upErr.message, 500);
    }

    return ok({
      updated_count: list.length,
      provider: embedRes.provider,
      model: embedRes.model,
      elapsed_ms: embedRes.elapsedMs,
    });
  }

  return fail("unknown_action", 400);
});
