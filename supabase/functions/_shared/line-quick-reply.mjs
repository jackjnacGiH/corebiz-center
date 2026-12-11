import { extractCleanProductName } from "./fact-ledger.mjs";

const NUMBERED_OPTION_RE = /^\s*(\d{1,2})\.\s+(.+)$/u;
const INSTRUCTION_LINE_RE = /^(?:ขั้นตอน|วิธี|หมายเหตุ|คำแนะนำ|note\s*:|step\s*\d+)/iu;

function truncateLabel(prefix, labelBody) {
  const maxLen = 20 - prefix.length;
  if (labelBody.length <= maxLen) return `${prefix}${labelBody}`;
  return `${prefix}${labelBody.slice(0, Math.max(1, maxLen - 1))}…`;
}

function buildButtonLabel(num, optionText, disambiguate = false) {
  const prefix = `${num}. `;
  if (optionText === "แสดงเพิ่มเติม") return truncateLabel(prefix, "แสดงเพิ่มเติม");
  if (optionText === "Show more") return truncateLabel(prefix, "Show more");
  if (optionText === "ไม่มีสินค้าที่ต้องการในตัวเลือก") return truncateLabel(prefix, "ไม่มีในตัวเลือก");
  if (optionText === "None of these products match") return truncateLabel(prefix, "None of these");
  if (optionText === "ต้องการใบเสนอราคา") return truncateLabel(prefix, "ต้องการใบเสนอราคา");
  if (optionText === "ไม่ต้องการ") return truncateLabel(prefix, "ไม่ต้องการ");
  if (optionText === "Request a quotation") return truncateLabel(prefix, "Request quote");
  if (optionText === "No quotation") return truncateLabel(prefix, "No quote");

  const model = /\b(?:[A-Z]{2,6}\d+[A-Z0-9-]*|MIRKA\s+GOLD|Eco)\b/iu.exec(optionText)?.[0] ?? "";
  const size = /\b\d+(?:\.\d+)?(?:\s*[x×*]\s*\d+(?:\.\d+)?)?\s*(?:"|นิ้ว|มม|mm)\.?/iu.exec(optionText)?.[0]?.replace(/\s+/g, "") ?? "";
  const grit = /#\s*\d{1,5}[A-Z]?\b/iu.exec(optionText)?.[0]?.replace(/\s+/g, "") ?? "";
  const backing = /หลัง(?:อ่อน|แข็ง|กาว)|สักหลาด/u.exec(optionText)?.[0] ?? "";
  if (disambiguate && model) {
    const sizedBody = [model, size, grit].filter(Boolean).join(" ");
    if (sizedBody && sizedBody !== [model, grit].filter(Boolean).join(" ")) {
      return truncateLabel(prefix, sizedBody);
    }
    const backingBody = [model, backing, size, grit].filter(Boolean).join(" ");
    if (backingBody) return truncateLabel(prefix, backingBody);
  }
  const labelBody = [model, grit].filter(Boolean).join(" ") || backing || optionText;
  return truncateLabel(prefix, labelBody);
}

/**
 * Extract LINE Quick Reply items.
 * Prefers structured `quick_replies` from rag-chat when provided.
 * Fallback parser strictly accepts clean `1.`, `2.`, `3.` lines <= 120 chars (no bullet emojis, no instruction steps)
 * and uses the clean exact product name for `action.text`.
 * @param {string} text
 * @param {Array<{ label?: string, text: string }> | null} [structuredQuickReplies=null]
 */
export function extractQuickReplies(text, structuredQuickReplies = null) {
  if (Array.isArray(structuredQuickReplies) && structuredQuickReplies.length > 0) {
    const items = [];
    const seen = new Set();
    for (const qr of structuredQuickReplies.slice(0, 13)) {
      if (!qr || typeof qr !== "object") continue;
      const cleanText = extractCleanProductName(String(qr.text ?? ""));
      if (!cleanText || seen.has(cleanText)) continue;
      seen.add(cleanText);
      const rawLabel = String(qr.label ?? "").trim() || cleanText;
      const label = rawLabel.length <= 20 ? rawLabel : rawLabel.slice(0, 19) + "…";
      items.push({
        type: "action",
        action: { type: "message", label, text: cleanText },
      });
    }
    if (items.length > 0) return { items };
  }

  if (!text) return undefined;
  const lines = String(text).split(/\r?\n/);
  const parsed = [];
  let nextIndex = 1;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const numMatch = NUMBERED_OPTION_RE.exec(trimmed);
    if (!numMatch) continue;

    const parsedNum = Number.parseInt(numMatch[1], 10);
    if (parsedNum <= 0 || parsedNum > 13) continue;

    const rawOption = numMatch[2].trim();
    if (rawOption.length < 2 || rawOption.length > 120) continue;
    if (INSTRUCTION_LINE_RE.test(rawOption)) continue;

    const optionText = extractCleanProductName(rawOption) || rawOption;
    if (optionText.length < 2 || optionText.length > 120) continue;

    const showMoreOption = parsedNum === 6 && parsed.length === 5
      && /^(?:แสดงเพิ่มเติม|Show more)$/u.test(optionText);
    const hasPrecedingShowMore = parsed.length === 6 && /^(?:แสดงเพิ่มเติม|Show more)$/u.test(parsed[5]?.optionText ?? "");
    const isNoMatchOption = /^(?:ไม่มีสินค้าที่ต้องการในตัวเลือก|None of these products match)$/u.test(optionText);
    const staffOption = isNoMatchOption && (hasPrecedingShowMore
      ? parsedNum === 7
      : (parsedNum === parsed.length + 1 && parsed.length >= 1 && parsed.length <= 5));
    const num = (showMoreOption || staffOption) ? parsedNum : nextIndex;

    if (!parsed.some((item) => item.optionText === optionText)) {
      parsed.push({ num, optionText, isControl: showMoreOption || staffOption });
      nextIndex++;
    }
    if (staffOption) break;
  }

  const labelCounts = new Map();
  for (const entry of parsed) {
    if (entry.isControl) continue;
    const base = buildButtonLabel("", entry.optionText, false);
    labelCounts.set(base, (labelCounts.get(base) ?? 0) + 1);
  }
  const items = parsed.map(({ num, optionText, isControl }) => {
    const base = !isControl ? buildButtonLabel("", optionText, false) : "";
    const label = buildButtonLabel(num, optionText, !isControl && (labelCounts.get(base) ?? 0) > 1);
    return {
      type: "action",
      action: { type: "message", label, text: optionText },
    };
  });

  if (items.length >= 2 || (items.length === 1 && /^\s*1\.\s+/m.test(text))) {
    return { items: items.slice(0, 13) };
  }
  return undefined;
}

/**
 * Convert markdown text + image tags into up to 5 LINE messages.
 * Caps image messages to at most 4 so the final text bubble holding Quick Replies
 * is NEVER dropped by LINE's 5-message limit.
 * @param {string} text
 * @param {Array<{ label?: string, text: string }> | null} [structuredQuickReplies=null]
 */
export function textToLineMessages(text, structuredQuickReplies = null) {
  const IMG_RE = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g;
  const out = [];
  let lastIndex = 0;
  let m;
  let imageCount = 0;
  IMG_RE.lastIndex = 0;

  function pushTextChunk(raw) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    for (let i = 0; i < trimmed.length; i += 4900) {
      out.push({ type: "text", text: trimmed.slice(i, i + 4900) });
    }
  }

  while ((m = IMG_RE.exec(text)) !== null) {
    if (m.index > lastIndex) pushTextChunk(text.slice(lastIndex, m.index));
    if (imageCount < 4) {
      out.push({ type: "image", originalContentUrl: m[2], previewImageUrl: m[2] });
      imageCount++;
    }
    lastIndex = IMG_RE.lastIndex;
  }
  if (lastIndex < text.length) pushTextChunk(text.slice(lastIndex));

  const quickReplies = extractQuickReplies(text, structuredQuickReplies);
  const textMessages = out.filter((msg) => msg.type === "text");
  const imageMessages = out.filter((msg) => msg.type === "image").slice(0, 4);

  if (textMessages.length === 0) {
    textMessages.push({ type: "text", text: quickReplies ? "เลือกตัวเลือกด้านล่างได้เลยนะคะ" : "..." });
  }

  // Reserve slots so the last text message (with quickReply) always survives the 5-message cap.
  const maxTextSlots = Math.max(1, 5 - Math.min(imageMessages.length, 4));
  const keptText = textMessages.slice(0, maxTextSlots);
  const keptImages = imageMessages.slice(0, 5 - keptText.length);
  const finalMessages = [...keptImages, ...keptText];

  if (quickReplies) {
    for (let i = finalMessages.length - 1; i >= 0; i--) {
      if (finalMessages[i].type === "text") {
        finalMessages[i].quickReply = quickReplies;
        break;
      }
    }
  }

  return finalMessages.slice(0, 5);
}

/** Extract quote code from structured rag-chat response with tool_calls fallback. */
export function resolveQuoteCode(ragResponseData) {
  if (!ragResponseData || typeof ragResponseData !== "object") return null;
  if (typeof ragResponseData.quote_code === "string" && /^QT-[A-Z0-9-]+$/i.test(ragResponseData.quote_code.trim())) {
    return ragResponseData.quote_code.trim();
  }
  const calls = Array.isArray(ragResponseData.tool_calls) ? ragResponseData.tool_calls : [];
  for (const c of calls) {
    const summary = String(c?.result_summary ?? "");
    if (!/"quote_created":true/.test(summary)) continue;
    const m = /"quote_code":\s*"(QT-[^"]+)"/.exec(summary);
    if (m) return m[1];
  }
  return null;
}
