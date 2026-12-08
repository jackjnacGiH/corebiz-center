/**
 * line-push v4 — admin → LINE push, with restricted CORS, staff auth, and 6,000ms timeout
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildCorsHeaders, requireStaff } from "../_shared/staff-auth.mjs";

const LINE_PUSH_TIMEOUT_MS = 6_000;
const BLOCKED_NOTICE_MARKER = /(?:🚨\s*)?ประกาศแจ้งเตือนสำคัญ/iu;
const BLOCKED_NOTICE_FINGERPRINT = /(?:LINE\s*Official\s*Account|LINE\s*OA)[\s\S]{0,600}(?:งดการติดต่อ|ตอบกลับ|กดลิงก์)[\s\S]{0,600}(?:โทรศัพท์เท่านั้น|080161700)/iu;

function containsBlockedEmergencyNotice(text: string): boolean {
  return BLOCKED_NOTICE_MARKER.test(text) || BLOCKED_NOTICE_FINGERPRINT.test(text);
}

type LineMessage =
  | { type: "text"; text: string; quoteToken?: string }
  | { type: "image"; originalContentUrl: string; previewImageUrl: string };

function textToLineMessages(text: string): LineMessage[] {
  const IMG_RE = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g;
  const out: LineMessage[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  IMG_RE.lastIndex = 0;
  function pushTextChunk(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    for (let i = 0; i < trimmed.length; i += 4900) {
      out.push({ type: "text", text: trimmed.slice(i, i + 4900) });
    }
  }
  while ((m = IMG_RE.exec(text)) !== null) {
    if (m.index > lastIndex) pushTextChunk(text.slice(lastIndex, m.index));
    out.push({ type: "image", originalContentUrl: m[2], previewImageUrl: m[2] });
    lastIndex = IMG_RE.lastIndex;
  }
  if (lastIndex < text.length) pushTextChunk(text.slice(lastIndex));
  if (out.length === 0) out.push({ type: "text", text: "..." });
  return out.slice(0, 5); // LINE Push API: max 5 messages
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const auth = await requireStaff(admin, req, ["owner", "admin", "staff"], serviceKey);
  if (auth.error) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: auth.status,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }

  let body: { conversation_id?: string; text?: string; quote_token?: string } = {};
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "invalid_json" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }

  const conversationId = (body.conversation_id ?? "").trim();
  const text = (body.text ?? "").trim();
  const quoteToken = (body.quote_token ?? "").trim();
  if (!conversationId || !text) {
    return new Response(JSON.stringify({ ok: false, error: "missing_conversation_or_text" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }
  if (containsBlockedEmergencyNotice(text)) {
    console.warn("LINE push blocked by outbound safety filter", { conversationId });
    return new Response(JSON.stringify({ ok: false, error: "outbound_content_blocked" }), {
      status: 422,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }

  // Enforce the same room access as the caller's RLS unless called with service_role.
  const convQueryDb = auth.actor?.role === "service_role"
    ? admin
    : createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization")! } },
      auth: { persistSession: false },
    });
  const { data: conv, error: convErr } = await convQueryDb
    .from("chat_conversations")
    .select("channel, external_id")
    .eq("id", conversationId)
    .maybeSingle();
  if (convErr || !conv) {
    return new Response(JSON.stringify({ ok: false, error: "conversation_not_found" }), {
      status: 404,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }
  if (conv.channel !== "line") {
    return new Response(JSON.stringify({ ok: false, error: "not_a_line_conversation" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }
  const lineUserId = conv.external_id as string | null;
  if (!lineUserId) {
    return new Response(JSON.stringify({ ok: false, error: "missing_line_user_id" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }

  const { data: channel, error: chErr } = await admin
    .from("line_channels")
    .select("channel_access_token")
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  if (chErr || !channel) {
    return new Response(JSON.stringify({ ok: false, error: "no_active_line_channel" }), {
      status: 503,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }

  const messages = textToLineMessages(text);
  // Native LINE quoted reply: attach the quoteToken to the first text message.
  if (quoteToken) {
    const firstText = messages.find((mm) => mm.type === "text") as { type: "text"; text: string; quoteToken?: string } | undefined;
    if (firstText) firstText.quoteToken = quoteToken;
  }

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException("LINE push timed out", "TimeoutError")),
    LINE_PUSH_TIMEOUT_MS,
  );
  let pushRes: Response;
  try {
    pushRes = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${(channel as { channel_access_token: string }).channel_access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ to: lineUserId, messages }),
      signal: controller.signal,
    });
  } catch (err) {
    const timedOut = (err as Error)?.name === "TimeoutError" || (err as Error)?.name === "AbortError";
    return new Response(
      JSON.stringify({ ok: false, error: timedOut ? "line_push_timeout" : "line_push_network_error" }),
      { status: timedOut ? 504 : 502, headers: { "Content-Type": "application/json", ...cors } },
    );
  } finally {
    clearTimeout(timer);
  }

  const pushBody = await pushRes.json().catch(() => ({}));
  if (!pushRes.ok) {
    return new Response(JSON.stringify({ ok: false, error: "line_push_failed", details: pushBody, status: pushRes.status }), {
      status: 502,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }

  if (auth.actor?.id) {
    const { error: auditError } = await admin.from("audit_logs").insert({
      actor_id: auth.actor.id,
      action: "chat.line.push",
      target_type: "conversation",
      target_id: conversationId,
      detail: { sent: messages.length },
    });
    if (auditError) console.error("line_push_audit_failed", { conversationId, code: auditError.code });
  }
  return new Response(JSON.stringify({ ok: true, sent: messages.length }), {
    status: 200,
    headers: { "Content-Type": "application/json", ...cors },
  });
});
