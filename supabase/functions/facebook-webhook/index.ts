/** Meta Page webhook: Messenger Inbox + public post comments. */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { runDurableChatDelivery } from "../_shared/chat-delivery.mjs";
import {
  cleanPublicCommentAnswer,
  hasPublicEvidence,
  messengerQuickReplies,
  pageEvents,
  pageReadEvents,
  shouldAnswerCommentPublicly,
} from "../_shared/facebook-channel.mjs";

import { OWNER_TEST, ownerTestAllowed, safeOwnerTestAnswer, normalizedMessengerProfile } from "../_shared/facebook-owner-test.mjs";

import { JNAC_PAGE_ID, jnacRoomMatches, conservativeHoursAnswer, facebookQuery } from "../_shared/facebook-release-safety.mjs";

import { requireStaff } from "../_shared/staff-auth.mjs";

const graphVersion = Deno.env.get("META_GRAPH_API_VERSION") || "v26.0";
const graphBase = `https://graph.facebook.com/${graphVersion}`;
const pageId = Deno.env.get("META_PAGE_ID")?.trim() || "";
const pageToken = Deno.env.get("META_PAGE_ACCESS_TOKEN")?.trim() || "";
const appSecret = Deno.env.get("META_APP_SECRET")?.trim() || "";
const verifyToken = Deno.env.get("META_VERIFY_TOKEN")?.trim() || "";
const publicChannelEnabled = Deno.env.get("FACEBOOK_PUBLIC_CHANNEL_ENABLED") === "true";

type PageEvent =
  | { kind: "message"; senderId: string; messageId: string; text: string; contentType?: "image" | "file" | "sticker"; attachmentUrl?: string }
  | { kind: "comment"; commentId: string; postId: string; text: string; authorId: string; ownerRetryActor?: string };
type ClaimedEvent =
  | { kind: "message"; event: Extract<PageEvent, { kind: "message" }>; conversationId: string; incomingId: string }
  | { kind: "comment"; event: Extract<PageEvent, { kind: "comment" }>; conversationId: string; incomingId: string };

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function validSignature(body: string, header: string): Promise<boolean> {
  if (!appSecret || !/^sha256=[0-9a-f]{64}$/i.test(header)) return false;
  const encoded = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoded.encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoded.encode(body)));
  const provided = header.slice(7).toLowerCase();
  let diff = 0;
  for (let i = 0; i < digest.length; i++) diff |= digest[i] ^ Number.parseInt(provided.slice(i * 2, i * 2 + 2), 16);
  return diff === 0;
}

async function graphPost(path: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(`${graphBase}/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${pageToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(`graph_${response.status}`);
  return data;
}

async function upsertConversation(admin: SupabaseClient, senderId: string, comment?: Extract<PageEvent, { kind: "comment" }>): Promise<string> {
  const { data: existing, error: findError } = await admin.from("chat_conversations")
    .select("id").eq("channel", "messenger").eq("external_id", senderId).maybeSingle();
  if (findError) throw new Error(`conversation_lookup_${findError.code}`);
  if (existing?.id) return existing.id as string;
  const { data, error } = await admin.from("chat_conversations").insert({
    channel: "messenger", external_id: senderId,
    display_name: comment ? `Facebook comment ${comment.commentId.slice(-6)}` : `Facebook ${senderId.slice(-6)}`,
    status: "open", metadata: { page_id: pageId, facebook_surface: comment ? "comment" : "messenger",
      ...(comment ? { comment_id: comment.commentId, post_id: comment.postId, author_id: comment.authorId } : {}) },
  }).select("id").single();
  if (error?.code === "23505") {
    const { data: raced } = await admin.from("chat_conversations")
      .select("id").eq("channel", "messenger").eq("external_id", senderId).maybeSingle();
    if (raced?.id) return raced.id as string;
  }
  if (error || !data?.id) throw new Error(`conversation_insert_${error?.code ?? "unknown"}`);
  return data.id as string;
}

async function botEnabled(admin: SupabaseClient, conversationId: string, event: PageEvent): Promise<boolean> {
  const [global, channel, conversation] = await Promise.all([
    admin.from("org_settings").select("bot_enabled").eq("id", true).maybeSingle(),
    admin.from("ai_personas").select("bot_enabled").eq("channel", "messenger").maybeSingle(),
    conversationId
      ? admin.from("chat_conversations").select("id,channel,external_id,metadata,bot_enabled,bot_auto_resume_at").eq("id", conversationId).maybeSingle()
      : Promise.resolve({ data: { bot_enabled: true, bot_auto_resume_at: null }, error: null }),
  ]);
  // A missing Messenger persona is not consent to enable a new channel.
  if (global.error || channel.error || conversation.error || !global.data || !channel.data || !conversation.data) return false;
  let conversationEnabled = conversation.data.bot_enabled !== false;
  const resumeAtMs = conversation.data.bot_auto_resume_at ? Date.parse(String(conversation.data.bot_auto_resume_at)) : NaN;
  if (!conversationEnabled && conversationId && Number.isFinite(resumeAtMs) && resumeAtMs <= Date.now()) {
    const { error: resumeErr } = await admin.from("chat_conversations").update({
      bot_enabled: true,
      bot_paused_at: null,
      bot_pause_reason: null,
      bot_auto_resume_at: null,
    }).eq("id", conversationId).eq("bot_enabled", false).lte("bot_auto_resume_at", new Date().toISOString());
    if (!resumeErr) conversationEnabled = true;
  }
  return global.data.bot_enabled !== false
    && channel.data.bot_enabled === true
    && conversationEnabled
    && jnacRoomMatches(pageId, conversation.data, event)
    && (publicChannelEnabled || ownerTestAllowed(pageId, conversation.data, event, OWNER_TEST.commentAuthor, true));
}

async function recentHistory(admin: SupabaseClient, conversationId: string, currentMessageId: string) {
  const { data, error } = await admin.from("chat_messages")
    .select("sender_type,content,external_msg_id")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(24);
  if (error) throw new Error(`history_${error.code}`);
  const rows = (data ?? []).reverse();
  const currentIndex = rows.findIndex((row) => row.external_msg_id === currentMessageId);
  return (currentIndex >= 0 ? rows.slice(0, currentIndex) : [])
    .filter((row) => ["customer", "bot", "agent"].includes(row.sender_type))
    .map((row) => {
      const raw = String(row.content);
      const productMenu = row.sender_type === "bot"
        && /^(?:ตัวเลือกสินค้า|Catalog options)[ \t]*\r?$/mu.test(raw);
      const content = raw.slice(0, productMenu ? 4_500 : 1_200);
      return {
        role: row.sender_type === "customer" ? "user" : "assistant",
        content: row.sender_type === "agent" && content ? `[เจ้าหน้าที่]\n${content}` : content,
      };
    })
    .slice(-16);
}

const MAX_MESSENGER_IMAGE_BYTES = 6 * 1024 * 1024;
const ALLOWED_MESSENGER_IMAGE_HOST_RE = /(?:^|\.)(?:fbcdn\.net|fbsbx\.com|facebook\.com)$/i;

async function downloadMessengerImage(attachmentUrl: string): Promise<{ mimeType: string; data: string } | null> {
  try {
    const parsed = new URL(attachmentUrl);
    if (parsed.protocol !== "https:" || !ALLOWED_MESSENGER_IMAGE_HOST_RE.test(parsed.hostname)) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch(parsed.toString(), { signal: controller.signal }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const mimeType = (res.headers.get("content-type") || "image/jpeg").split(";")[0].trim().toLowerCase();
    if (!/^image\/(?:jpeg|jpg|png|webp|gif)$/i.test(mimeType)) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_MESSENGER_IMAGE_BYTES) return null;
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < buf.length; i += chunk) {
      binary += String.fromCharCode(...buf.subarray(i, i + chunk));
    }
    return { mimeType: mimeType === "image/jpg" ? "image/jpeg" : mimeType, data: btoa(binary) };
  } catch (e) {
    console.warn("downloadMessengerImage error:", (e as Error).message);
    return null;
  }
}

async function askCoreBiz(
  url: string,
  serviceKey: string,
  query: string,
  history: Array<{ role: string; content: string }>,
  conversationId?: string,
  images: Array<{ mimeType: string; data: string }> = [],
) {
  const response = await fetch(`${url}/functions/v1/rag-chat`, {
    method: "POST",
    headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      query, history, images, channel: "messenger", stream: false,
      ...(conversationId ? { conversation_id: conversationId } : { read_only: true }),
    }),
  });
  const result = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok || result.error) throw new Error(`rag_chat_${response.status}`);
  return result;
}

async function quoteLink(admin: SupabaseClient, result: Record<string, unknown>): Promise<string | null> {
  if (result.verbatim === true) return null;
  const calls = Array.isArray(result.tool_calls) ? result.tool_calls as Array<Record<string, unknown>> : [];
  for (const call of calls) {
    if (call.name !== "request_quote") continue;
    const summary = String(call.result_summary ?? "");
    if (!/"quote_created":true/.test(summary)) continue;
    const code = /"quote_code":\s*"(QT-[^"]+)"/.exec(summary)?.[1];
    if (!code) continue;
    const { data } = await admin.from("quotes").select("public_token").eq("code", code).maybeSingle();
    if (data?.public_token) return `📄 ใบเสนอราคา ${code}\nhttps://www.jnac.online/center/q/${data.public_token}`;
  }
  return null;
}

function textParts(text: string): string[] {
  const clean = text.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, "$2").trim();
  const parts: string[] = [];
  for (let index = 0; index < clean.length; index += 1_900) parts.push(clean.slice(index, index + 1_900));
  return parts.slice(0, 5);
}

async function sendInbox(senderId: string, answer: string): Promise<string[]> {
  const receiptIds: string[] = [];
  const parts = textParts(answer);
  const quickReplies = messengerQuickReplies(answer);
  for (let index = 0; index < parts.length; index++) {
    const receipt = await graphPost(`${pageId}/messages`, {
      recipient: { id: senderId }, messaging_type: "RESPONSE",
      message: {
        text: parts[index],
        ...(index === parts.length - 1 && quickReplies.length ? { quick_replies: quickReplies } : {}),
      },
    });
    if (typeof receipt.message_id !== "string" || !receipt.message_id) throw new Error("graph_missing_message_id_no_retry");
    receiptIds.push(receipt.message_id);
  }
  return receiptIds;
}

async function claimInbox(admin: SupabaseClient, event: Extract<PageEvent, { kind: "message" }>): Promise<ClaimedEvent | null> {
  const conversationId = await upsertConversation(admin, event.senderId);
  let { data, error } = await admin.from("chat_messages").insert({
    conversation_id: conversationId, sender_type: "customer", content: event.text,
    content_type: event.contentType ?? "text", external_msg_id: event.messageId,
    metadata: { page_id: pageId, facebook_bot_status: "pending", delivery_ledger_version: "1", facebook_public_channel_enabled: publicChannelEnabled,
      ...(event.attachmentUrl ? { image_url: event.contentType === "image" ? event.attachmentUrl : undefined,
        file_url: event.contentType === "file" ? event.attachmentUrl : undefined } : {}) },
  }).select("id").single();
  if (error?.code === "23505") {
    const existing = await admin.from("chat_messages").select("id,metadata")
      .eq("conversation_id", conversationId).eq("external_msg_id", event.messageId).maybeSingle();
    if (["delivered", "skipped"].includes(existing.data?.metadata?.facebook_bot_status)) return null;
    data = existing.data; error = existing.error;
  }
  if (error) throw new Error(`message_insert_${error.code}`);
  if (!data?.id) throw new Error("message_insert_missing_id");
  return { kind: "message", event, conversationId, incomingId: data.id as string };
}

async function setInboxStatus(admin: SupabaseClient, incomingId: string, status: "delivered" | "skipped" | "failed", errorCode?: string, event?: Extract<PageEvent, { kind: "message" }>) {
  const { error } = await admin.from("chat_messages").update({
    metadata: { page_id: pageId, facebook_bot_status: status, delivery_ledger_version: "1", facebook_public_channel_enabled: publicChannelEnabled,
      ...(event?.attachmentUrl && event.contentType === "image" ? { image_url: event.attachmentUrl } : {}),
      ...(event?.attachmentUrl && event.contentType === "file" ? { file_url: event.attachmentUrl } : {}),
      ...(errorCode ? { error_code: errorCode.slice(0, 80) } : {}) },
  }).eq("id", incomingId);
  if (error) console.error("facebook inbox status update failed", { code: error.code });
}

async function handleInbox(admin: SupabaseClient, claim: Extract<ClaimedEvent, { kind: "message" }>, url: string, serviceKey: string, delivery: any): Promise<void> {
  const { event, conversationId, incomingId } = claim;
  if (event.contentType && event.contentType !== "image") { await setInboxStatus(admin, incomingId, "skipped", undefined, event); return; }
  if ((!publicChannelEnabled && OWNER_TEST.ownerAutoTestEnabled !== true) || !await botEnabled(admin, conversationId, event)) {
    await setInboxStatus(admin, incomingId, "skipped", undefined, event);
    return;
  }
  const history = await recentHistory(admin, conversationId, event.messageId);
  if (publicChannelEnabled) await delivery.update("processing", { metadata: { work_started: true } });
  let result: Record<string, any>;
  if (event.contentType === "image") {
    const img = event.attachmentUrl ? await downloadMessengerImage(event.attachmentUrl) : null;
    if (!img) { await setInboxStatus(admin, incomingId, "skipped", "image_download_failed", event); return; }
    const imageQuery = event.text.replace(/!\[image\]\(https?:\/\/[^\s)]+\)/giu, "").replace(/\[ลูกค้าส่งรูปภาพ\]/gu, "").trim();
    result = await askCoreBiz(url, serviceKey, imageQuery, history, publicChannelEnabled ? conversationId : undefined, [img]);
  } else {
    const hoursAnswer = conservativeHoursAnswer(event.text);
    result = hoursAnswer ? { answer: hoursAnswer } : await askCoreBiz(url, serviceKey, event.text, history, publicChannelEnabled ? conversationId : undefined);
  }
  if (!publicChannelEnabled && (!safeOwnerTestAnswer(event.text) || !safeOwnerTestAnswer(result.answer))) { await setInboxStatus(admin, incomingId, "skipped", "owner_test_commitment_guard", event); return; }
  if (result.paused) { await setInboxStatus(admin, incomingId, "skipped", undefined, event); return; }
  if (!String(result.answer ?? "").trim()) throw new Error("empty_bot_answer");
  const link = await quoteLink(admin, result);
  const answer = [String(result.answer).trim(), link].filter(Boolean).join("\n\n");
  // Re-check the kill switch before sending; staff may have taken over while RAG ran.
  if (!await botEnabled(admin, conversationId, event)) { await setInboxStatus(admin, incomingId, "skipped", undefined, event); return; }
  await delivery.send(answer, { page_id: pageId, rag_request_id: result.request_id ?? null, facebook_surface: "messenger", ...(event.contentType === "image" ? { from_image: true } : {}), critical_response: result.verbatim === true, verified_product: result.active_item ?? null },
    async (text: string) => {
      const ids = await sendInbox(event.senderId, text);
      await delivery.update("sending", { metadata: { page_id: pageId, facebook_surface: "messenger", rag_request_id: result.request_id ?? null, facebook_receipt_ids: ids } });
      return true;
    });
  await setInboxStatus(admin, incomingId, "delivered", undefined, event);
}

async function claimComment(admin: SupabaseClient, event: Extract<PageEvent, { kind: "comment" }>): Promise<ClaimedEvent | null> {
  // Save the public conversation before claiming the ledger. A failed inbox
  // write must leave this delivery retryable, rather than silently losing it.
  const conversationId = await upsertConversation(admin, `comment:${pageId}:${event.commentId}`, event);
  const externalId = `facebook-comment:${event.commentId}`;
  let { data: incoming, error: messageError } = await admin.from("chat_messages").insert({
    conversation_id: conversationId, sender_type: "customer", content: event.text,
    content_type: "text", external_msg_id: externalId,
    metadata: { page_id: pageId, facebook_surface: "comment", comment_id: event.commentId, author_id: event.authorId, delivery_ledger_version: "1", facebook_public_channel_enabled: publicChannelEnabled,
      post_id: event.postId, facebook_bot_status: "pending" },
  }).select("id").single();
  if (messageError?.code === "23505") {
    const existing = await admin.from("chat_messages").select("id")
      .eq("conversation_id", conversationId).eq("external_msg_id", externalId).maybeSingle();
    incoming = existing.data;
    messageError = existing.error;
  }
  if (messageError || !incoming?.id) throw new Error(`comment_message_insert_${messageError?.code ?? "missing_id"}`);
  let { error } = await admin.from("facebook_comment_events").insert({
    comment_id: event.commentId, page_id: pageId, post_id: event.postId || null,
  });
  if (error?.code === "23505") {
    const existing = await admin.from("facebook_comment_events").select("status").eq("comment_id", event.commentId).maybeSingle();
    if (["replied", "skipped"].includes(existing.data?.status)) return null;
    if (existing.error) throw existing.error;
    error = null;
  }
  if (error) throw new Error(`comment_claim_${error.code}`);
  return { kind: "comment", event, conversationId, incomingId: incoming.id as string };
}

async function handleComment(admin: SupabaseClient, claim: Extract<ClaimedEvent, { kind: "comment" }>, url: string, serviceKey: string, delivery: any): Promise<void> {
  const { event, conversationId, incomingId } = claim;
  const setStatus = async (status: "replied" | "skipped" | "failed", replyId?: string, errorCode?: string) => {
    const { error } = await admin.from("facebook_comment_events").update({
      status, reply_id: replyId ?? null, error_code: errorCode ?? null, updated_at: new Date().toISOString(),
    }).eq("comment_id", event.commentId);
    if (error) console.error("facebook comment status update failed", { code: error.code });
    await admin.from("chat_messages").update({ metadata: {
      page_id: pageId, facebook_surface: "comment", comment_id: event.commentId, author_id: event.authorId, owner_retry_actor: event.ownerRetryActor ?? null, post_id: event.postId, delivery_ledger_version: "1", facebook_public_channel_enabled: publicChannelEnabled,
      facebook_bot_status: status === "replied" ? "delivered" : status,
      ...(errorCode ? { error_code: errorCode.slice(0, 80) } : {}),
    } }).eq("id", incomingId);
  };
  const publish = async (answer: string, requestId?: unknown) => {
    // Human takeover and global/channel pause apply to public comments too.
    if (!await botEnabled(admin, conversationId, event)) { await setStatus("skipped"); return; }
    const metadata = { page_id: pageId, facebook_surface: "comment", comment_id: event.commentId, author_id: event.authorId,
      post_id: event.postId, rag_request_id: requestId ?? null };
    let replyId = "";
    await delivery.send(answer, metadata, async (text: string) => {
      const response = await graphPost(`${encodeURIComponent(event.commentId)}/comments`, { message: text });
      replyId = String(response.id ?? "");
      if (!replyId) throw new Error("graph_missing_receipt");
      await delivery.update("sending", { metadata: { ...metadata, facebook_receipt_ids: [replyId] } });
      return true;
    });
    await setStatus("replied", replyId);
  };
  try {
    if ((!publicChannelEnabled && OWNER_TEST.ownerAutoTestEnabled !== true) || !await botEnabled(admin, conversationId, event)) {
      await setStatus("skipped"); return;
    }
    if (!publicChannelEnabled && !safeOwnerTestAnswer(event.text)) { await setStatus("skipped", undefined, "owner_test_commitment_guard"); return; }
    if (!shouldAnswerCommentPublicly(event.text)) {
      await publish("ยินดีช่วยค่ะ รบกวนทัก Inbox เพจเพื่อเช็กข้อมูลเฉพาะรายการให้ตรงกับความต้องการนะคะ");
      return;
    }
    // Comments keep the read-only RAG path: never create quotes/customer tasks.
    const query = facebookQuery(event.text, OWNER_TEST.commentPrefix);
    const hoursAnswer = conservativeHoursAnswer(query);
    if (hoursAnswer) { await publish(hoursAnswer); return; }
    const result = await askCoreBiz(url, serviceKey, query, []);
    if (result.paused) { await setStatus("skipped"); return; }
    const answerText = typeof result.answer === "string" ? result.answer : "";
    const answer = hasPublicEvidence(result, answerText) ? cleanPublicCommentAnswer(answerText) : null;
    if (!answer || (!publicChannelEnabled && !safeOwnerTestAnswer(answer))) {
      // Neutral handoff only: never invent models or claim a staff task was made.
      if (/(?:ใบตัด|รุ่น|สินค้า|product|model)/iu.test(query)) {
        await publish("รบกวนทัก Inbox เพื่อให้เจ้าหน้าที่ตรวจสอบรุ่นสินค้าที่ต้องการเพิ่มเติมค่ะ", result.request_id);
      } else await setStatus("skipped", undefined, "unverified_public_answer");
      return;
    }
    await publish(answer, result.request_id);
  } catch (cause) {
    await setStatus("failed", undefined, (cause as Error).message.slice(0, 80));
    throw cause;
  }
}

async function enrichOwnerProfile(admin: SupabaseClient, conversationId: string, event: PageEvent): Promise<void> {
  if (event.kind !== "message" || event.senderId !== OWNER_TEST.messengerSender || conversationId !== OWNER_TEST.messengerRoom || pageId !== OWNER_TEST.pageId) return;
  const { data: room, error } = await admin.from("chat_conversations").select("id,channel,external_id,metadata,display_name,avatar_url").eq("id", conversationId).maybeSingle();
  if (error || !room || !ownerTestAllowed(pageId, room, event)) return;
  const checked = Number(room.metadata?.messenger_profile_checked_at || 0);
  if (room.metadata?.messenger_profile_version === 2 && Date.now() - checked < 24 * 60 * 60_000) return;
  // Cache attempts as well as success; deny/timeout never blocks message intake.
  const metadata = { ...room.metadata, messenger_profile_checked_at: Date.now(), messenger_profile_version: 2 };
  await admin.from("chat_conversations").update({ metadata }).eq("id", conversationId);
  try {
    const response = await fetch(`${graphBase}/${encodeURIComponent(event.senderId)}?fields=first_name,last_name,profile_pic`, {
      headers: { Authorization: `Bearer ${pageToken}` }, signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) { await admin.from("chat_conversations").update({ metadata: { ...metadata, messenger_profile_status: `http_${response.status}` } }).eq("id", conversationId); return; }
    const data = await response.json();
    const profile = normalizedMessengerProfile(data);
    let avatarHost: string | null = null;
    try { avatarHost = new URL(data.profile_pic).hostname; } catch { /* absent picture */ }
    const patch: Record<string, unknown> = {};
    // Preserve concurrent nickname edits using compare-and-set below.
    if (profile.name && (room.display_name === `Facebook ${event.senderId.slice(-6)}` || room.display_name === room.metadata?.messenger_profile_name)) patch.display_name = profile.name;
    if (profile.avatar) patch.avatar_url = profile.avatar;
    if (!Object.keys(patch).length) return;
    patch.metadata = { ...metadata, messenger_profile_status: profile.avatar ? "name_and_avatar" : "name_only", messenger_profile_avatar_host: avatarHost, messenger_profile_name: profile.name || room.metadata?.messenger_profile_name };
    await admin.from("chat_conversations").update(patch).eq("id", conversationId).eq("display_name", room.display_name);
  } catch { /* Never log response/profile/token, preserve fallback. */ }
}

async function enrichCommentProfile(admin: SupabaseClient, conversationId: string, event: PageEvent): Promise<void> {
  if (event.kind !== "comment" || pageId !== JNAC_PAGE_ID || event.authorId !== OWNER_TEST.commentAuthor) return;
  // Only this owner identity was independently verified on both surfaces.
  // Never treat arbitrary comment author IDs as Messenger PSIDs.
  const source = await admin.from("chat_conversations").select("display_name,avatar_url,metadata")
    .eq("id", OWNER_TEST.messengerRoom).eq("external_id", OWNER_TEST.messengerSender).maybeSingle();
  if (source.error || source.data?.metadata?.page_id !== pageId) return;
  const room = await admin.from("chat_conversations").select("id,channel,external_id,display_name,metadata")
    .eq("id", conversationId).maybeSingle();
  if (room.error || !room.data || !jnacRoomMatches(pageId, room.data, event)) return;
  const patch: Record<string, unknown> = {};
  if (source.data.avatar_url) patch.avatar_url = source.data.avatar_url;
  if (source.data.display_name && room.data.display_name === `Facebook comment ${event.commentId.slice(-6)}`) patch.display_name = source.data.display_name;
  if (!Object.keys(patch).length) return;
  patch.metadata = { ...room.data.metadata, facebook_profile_source: "verified_owner_messenger", facebook_profile_author_id: event.authorId };
  await admin.from("chat_conversations").update(patch).eq("id", conversationId).eq("display_name", room.data.display_name);
}

function scheduleProfile(task: Promise<void>): void {
  const safeTask = task.catch(() => {});
  const runtime = (globalThis as typeof globalThis & { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(safeTask);
  else void safeTask;
}

async function processEvents(admin: SupabaseClient, events: ClaimedEvent[], url: string, serviceKey: string): Promise<boolean> {
  let failed = false;
  for (const claim of events) {
    try {
      const eventKey = claim.kind === "message" ? `inbox.${claim.event.messageId}` : `comment.${claim.event.commentId}`;
      await runDurableChatDelivery(admin, { channel: "messenger", eventKey,
        process: async (delivery: any) => {
          delivery.conversationId = claim.conversationId;
          if (claim.kind === "message") {
            scheduleProfile(enrichOwnerProfile(admin, claim.conversationId, claim.event));
            await handleInbox(admin, claim, url, serviceKey, delivery);
          } else {
            scheduleProfile(enrichCommentProfile(admin, claim.conversationId, claim.event));
            await handleComment(admin, claim, url, serviceKey, delivery);
          }
        },
        replay: async (delivery: any, row: any) => {
          delivery.conversationId = row.conversation_id;
          if (!await botEnabled(admin, claim.conversationId, claim.event)) { await delivery.update("ignored"); return; }
          await delivery.send(row.reply_text, row.reply_metadata, async (text: string) => {
            let ids: string[];
            if (claim.kind === "message") ids = await sendInbox(claim.event.senderId, text);
            else {
              const receipt = await graphPost(`${encodeURIComponent(claim.event.commentId)}/comments`, { message: text });
              if (!receipt.id) throw new Error("graph_missing_receipt");
              ids = [String(receipt.id)];
            }
            await delivery.update("sending", { metadata: { ...row.reply_metadata, facebook_receipt_ids: ids } });
            return true;
          });
          if (claim.kind === "message") await setInboxStatus(admin, claim.incomingId, "delivered");
        },
      });
    } catch (cause) {
      failed = true;
      if (claim.kind === "message") {
        await setInboxStatus(admin, claim.incomingId, "failed", (cause as Error).message, claim.event);
      }
      console.error("facebook event failed", { kind: claim.kind, code: (cause as Error).message });
    }
  }
  return !failed;
}

const APPROVED_RETRY_MESSAGE_ID = "666e3c92-41ca-4407-886f-932dc0db1626";
async function retryApprovedOwnerComment(admin: SupabaseClient, messageId: unknown, actorId: string): Promise<Response> {
  if (messageId !== APPROVED_RETRY_MESSAGE_ID || pageId !== JNAC_PAGE_ID) return json({ error: "retry_not_approved" }, 403);
  const message = await admin.from("chat_messages").select("id,conversation_id,sender_type,content,external_msg_id,metadata").eq("id", messageId).maybeSingle();
  if (message.error) return json({ error: "database_unavailable" }, 503);
  const m = message.data;
  if (!m || m.sender_type !== "customer" || m.metadata?.author_id !== OWNER_TEST.commentAuthor || m.metadata?.page_id !== JNAC_PAGE_ID) return json({ error: "retry_identity_mismatch" }, 409);
  const room = await admin.from("chat_conversations").select("id,channel,external_id,metadata,bot_enabled").eq("id", m.conversation_id).maybeSingle();
  const event: Extract<PageEvent, {kind: "comment"}> = { kind: "comment", text: m.content, authorId: m.metadata.author_id, ownerRetryActor: actorId,
    commentId: "1712157964251672_1125959816613510", postId: "103826764792590_1712157964251672" };
  if (room.error || !jnacRoomMatches(pageId, room.data, event) || m.external_msg_id !== `facebook-comment:${event.commentId}`) return json({ error: "retry_target_mismatch" }, 409);
  if (!await botEnabled(admin, m.conversation_id, event)) return json({ error: "bot_paused" }, 409);
  const eventKey = `comment.${event.commentId}`;
  const ledger = await admin.from("chat_delivery_events").select("state,reply_text,reply_metadata,updated_at").eq("channel", "messenger").eq("event_key", eventKey).maybeSingle();
  if (ledger.error || !ledger.data) return json({ error: "retry_ledger_unavailable" }, 503);
  if (ledger.data.state === "delivered") return json({ ok: true, state: "delivered", already_processed: true, receipts: ledger.data.reply_metadata?.facebook_receipt_ids ?? [] });
  if (ledger.data.state !== "ignored" || ledger.data.reply_text) return json({ error: "delivery_requires_review", state: ledger.data.state }, 409);
  const outgoing = await admin.from("chat_messages").select("id").eq("conversation_id", m.conversation_id).in("sender_type", ["bot", "agent"]).limit(1);
  if (outgoing.error || outgoing.data?.length) return json({ error: "existing_outbound_requires_review" }, 409);
  // Compare-and-set only the explicitly approved, provably unsent ignored event.
  // Never reopen sending/unknown/delivered states or any other old message.
  const resumed = await admin.from("chat_delivery_events").update({ state: "failed", lease_until: null, claim_token: null, last_error: null })
    .eq("channel", "messenger").eq("event_key", eventKey).eq("state", "ignored").eq("updated_at", ledger.data.updated_at).select("event_key").maybeSingle();
  if (resumed.error || !resumed.data) return json({ error: "retry_claim_conflict" }, 409);
  const audited = await admin.from("chat_messages").update({ metadata: { ...m.metadata, facebook_bot_status: "pending", owner_retry_actor: actorId, owner_retry_at: new Date().toISOString() } }).eq("id", m.id);
  if (audited.error) return json({ error: "retry_audit_failed" }, 503);
  const reset = await admin.from("facebook_comment_events").update({ status: "pending", error_code: null }).eq("comment_id", event.commentId);
  if (reset.error) return json({ error: "retry_status_failed" }, 503);
  const completed = await processEvents(admin, [{ kind: "comment", event, conversationId: m.conversation_id, incomingId: m.id }], Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  if (!completed) return json({ error: "delivery_requires_review" }, 503);
  const result = await admin.from("chat_delivery_events").select("state,reply_metadata").eq("channel", "messenger").eq("event_key", eventKey).maybeSingle();
  return json({ ok: result.data?.state === "delivered", state: result.data?.state, receipts: result.data?.reply_metadata?.facebook_receipt_ids ?? [] });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "https://www.jnac.online", "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info,x-corebiz-owner-retry", "Access-Control-Allow-Methods": "POST,OPTIONS" } });
  if (req.method === "GET") {
    const params = new URL(req.url).searchParams;
    if (!verifyToken || params.get("hub.mode") !== "subscribe" || params.get("hub.verify_token") !== verifyToken) {
      return new Response("Forbidden", { status: 403 });
    }
    return new Response(params.get("hub.challenge") ?? "", { status: 200 });
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (pageId !== JNAC_PAGE_ID || !pageToken || !appSecret) return json({ ok: false, error: "facebook_not_configured" }, 503);
  const raw = await req.text();
  if (req.headers.get("x-corebiz-owner-retry") === "1") {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const access = await requireStaff(admin, req, ["owner"]);
    let response: Response;
    if (access.error) response = json({ error: access.error }, access.status);
    else {
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "invalid_json" }, 400); }
      response = await retryApprovedOwnerComment(admin, body?.message_id, access.actor.id);
    }
    response.headers.set("Access-Control-Allow-Origin", "https://www.jnac.online");
    return response;
  }
  if (!await validSignature(raw, req.headers.get("x-hub-signature-256") ?? "")) {
    return json({ ok: false, error: "invalid_signature" }, 401);
  }
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const events = pageEvents(payload, pageId) as PageEvent[];
  const readEvents = pageReadEvents(payload, pageId);
  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (readEvents.length > 0) {
    const readResults = await Promise.allSettled(
      readEvents.map((readEvent) =>
        admin.rpc("record_customer_read_watermark", {
          p_channel: "messenger",
          p_external_id: readEvent.senderId,
          p_read_at: readEvent.readAt,
        })
      ),
    );
    for (const res of readResults) {
      if (res.status === "rejected" || res.value?.error) {
        console.warn("facebook read watermark failed", res.status === "rejected" ? String(res.reason) : res.value.error?.message);
      }
    }
  }
  if (events.length === 0 && readEvents.length > 0) return json({ ok: true });
  const claims = await Promise.allSettled(events.map((event) =>
    event.kind === "message" ? claimInbox(admin, event) : claimComment(admin, event)));
  const claimed = claims.flatMap((claim) => claim.status === "fulfilled" && claim.value ? [claim.value] : []);
  const claimFailed = claims.some((claim) => claim.status === "rejected");
  if (claimFailed) console.error("facebook event claim failed", { count: claims.filter((claim) => claim.status === "rejected").length });
  const completed = await processEvents(admin, claimed, url, serviceKey);
  return claimFailed || !completed ? json({ ok: false, error: "event_processing_pending" }, 503) : json({ ok: true });
});
