function normalizeForNgrams(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u2060\ufeff]/gu, "")
    .replace(/https?:\/\/\S+/giu, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
}

function charNgrams(text, n = 3) {
  const compact = normalizeForNgrams(text).replace(/\s+/g, "");
  const grams = new Set();
  if (!compact) return grams;
  if (compact.length <= n) {
    grams.add(compact);
    return grams;
  }
  for (let i = 0; i <= compact.length - n; i++) {
    grams.add(compact.slice(i, i + n));
  }
  return grams;
}

/** Compute Thai/multilingual character 3-gram Jaccard similarity in [0, 1]. */
export function computeTextSimilarity(a, b) {
  const normA = normalizeForNgrams(a);
  const normB = normalizeForNgrams(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  const setA = charNgrams(normA, 3);
  const setB = charNgrams(normB, 3);
  let intersection = 0;
  for (const g of setA) {
    if (setB.has(g)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

const THAI_LEADING_GREETING_RE = /^(?:สวัสดี(?:ค่ะ|ครับ|คะ|จ้า)?(?:\s*คุณ[^\s,!🙏😊🙂]{1,25})?(?:\s*(?:จาก\s*J\s*NAC(?:\s*Thailand)?|เอย(?:นะคะ|ค่ะ)?))?[\s!🙏😊🙂,]*\n*)+/iu;
const EN_LEADING_GREETING_RE = /^(?:(?:hello|hi|hey|good\s+(?:morning|afternoon|evening))(?:\s+(?:there|from\s+J\s*NAC))?[\s!🙏😊🙂,]*\n*)+/iu;

/** Strip redundant leading greeting openings if customer was greeted recently (<12h). */
export function stripDuplicateGreeting(answer, { greetingSentRecently = false, lang = "th" } = {}) {
  const raw = String(answer ?? "");
  if (!greetingSentRecently || !raw.trim()) return raw;
  const stripped = raw
    .replace(lang === "en" ? EN_LEADING_GREETING_RE : THAI_LEADING_GREETING_RE, "")
    .replace(/^(?:ยินดีให้บริการ(?:ค่ะ|ครับ)?|สอบถามได้เลย(?:นะคะ|ค่ะ)?)[\s!🙏😊🙂,]*\n*/iu, "")
    .trim();
  // Never erase the entire message if the turn itself was only a greeting.
  return stripped.length >= 6 ? stripped : raw;
}

const PURE_GREETING_OR_ACK_CORES = new Set([
  "สวัสดี",
  "ขอบคุณ",
  "ขอบคุณมาก",
  "ขอบพระคุณ",
  "รับทราบ",
  "โอเค",
  "เข้าใจแล้ว",
  "ยินดี",
  "ได้",
  "มี",
  "ใช่",
  "ไม่",
  "ครับ",
  "ค่ะ",
  "คะ",
  "ok",
  "okay",
  "hi",
  "hello",
  "hey",
  "thanks",
  "thank you",
]);

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeEchoCandidate(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u2060\ufeff]/gu, "")
    .trim()
    .replace(/^[\s"'“”‘’]+/u, "")
    .replace(/[\s"'“”‘’?!.,:;—–\-…\p{Extended_Pictographic}\uFE0F\u200D]+$/gu, "")
    .trim();
}

/**
 * Strip verbatim or near-verbatim echoes of the customer's question or message
 * from the start of a bot reply, while preserving legitimate direct answers.
 */
export function stripLeadingCustomerEcho(answer, query) {
  const raw = String(answer ?? "");
  const rawTrimmed = raw.trim();
  const rawQuery = String(query ?? "").trim();
  if (!rawTrimmed || !rawQuery) return raw;
  if (/^(?:✨|🏷️|\d{1,2}\.\s)/u.test(rawTrimmed)) return raw;

  const fullNormalized = normalizeEchoCandidate(rawQuery);
  const candidateSet = new Set();
  candidateSet.add(rawQuery);

  const lines = rawQuery.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    candidateSet.add(line);
  }

  // Leading clause before sentence/clause separators or Thai polite particle boundaries
  const particleClauseMatch = rawQuery.match(
    /^(.+?(?:นะครับ|นะคะ|ครับผม|ครับ|ค่ะ|คะ|คับ|จ้า|น้า))(?=\s|$)/iu,
  );
  if (particleClauseMatch?.[1]) {
    candidateSet.add(particleClauseMatch[1].trim());
  }
  const punctClauseMatch = rawQuery.match(/^([^\n?!,;]+)[?!,;]/u);
  if (punctClauseMatch?.[1]) {
    candidateSet.add(punctClauseMatch[1].trim());
  }

  const candidates = [...candidateSet].sort((a, b) => b.length - a.length);

  for (const candidate of candidates) {
    const normalized = normalizeEchoCandidate(candidate);
    if (!normalized) continue;
    const isSubClause = normalized.length < fullNormalized.length;
    const core = normalized
      .replace(/(?:\s*(?:นะครับ|นะคะ|ครับผม|ครับ|ค่ะ|คะ|คับ|จ้า|น้า))+$/iu, "")
      .replace(/\s+/gu, " ")
      .trim();

    if (core.length < (isSubClause ? 6 : 4)) continue;
    // Skip short ASCII SKU/model/size tokens (e.g. "SA331", "P120"), while still checking multi-word English queries
    const asciiWords = core.split(/\s+/).filter(Boolean);
    if (/^[A-Z0-9#"'x×/*.\-\s]+$/i.test(core) && (/\d/.test(core) || asciiWords.length < 3)) continue;
    if (PURE_GREETING_OR_ACK_CORES.has(core.toLowerCase())) continue;

    const escapedTokens = core.split(/\s+/).filter(Boolean).map(escapeRegExp);
    if (escapedTokens.length === 0) continue;
    const corePattern = escapedTokens.join("[\\s,.;:!?\"'“”‘’\\-–—]*");
    const re = new RegExp(
      `^([\\s"'“”‘’]*)(${corePattern})([\\s"'“”‘’]*(?:นะครับ|นะคะ|ครับผม|ครับ|ค่ะ|คะ|คับ|จ้า|น้า))?([\\s"'“”‘’?!.,:;—–\\-…\\p{Extended_Pictographic}\\uFE0F\\u200D]*)`,
      "iu",
    );

    const match = raw.match(re);
    if (!match) continue;

    const leadQuotes = match[1] || "";
    const matchedParticle = match[3] || "";
    const trailingSep = match[4] || "";
    const remainder = raw.slice(match[0].length).trim();

    if (remainder.length < 8) continue;
    if (trailingSep.length === 0 && matchedParticle.length === 0) continue;

    const hasExplicitBoundary =
      Boolean(matchedParticle.trim())
      || /[?!.,:;—–\-\n]|[\p{Extended_Pictographic}]/u.test(trailingSep)
      || /["'“”‘’]/.test(leadQuotes)
      || /^(?:ขอ|อยาก|สอบถาม|ถาม|where\b|what\b|how\b|can you\b|do you\b|is there\b)|(?:ไหม|มั้ย|หรือเปล่า|รึเปล่า|เท่าไหร่|กี่|ยังไง|อย่างไร|เสร็จยัง|ได้ยัง)$/iu.test(core);

    if (!hasExplicitBoundary) continue;
    return remainder;
  }

  return raw;
}

/**
 * Replace a bot reply that merely parrots the customer's entire message verbatim
 * (e.g. customer: "ไม่ใช่ค่ะ", bot: "ไม่ใช่ค่ะ") with a polite clarifying prompt,
 * while preserving pure greetings and thank-you acknowledgments.
 */
export function replacePureCustomerEcho(answer, query, lang = "th") {
  const norm = (value) => normalizeEchoCandidate(value)
    .replace(/(?:\s*(?:นะครับ|นะคะ|ครับผม|ครับ|ค่ะ|คะ|คับ|จ้า|น้า))+$/iu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
  const normAnswer = norm(answer);
  const normQuery = norm(query);
  if (!normAnswer || !normQuery || normAnswer !== normQuery) return answer;
  if (PURE_GREETING_OR_ACK_CORES.has(normQuery)) return answer;
  return lang === "en"
    ? "Sorry about that — could you share a bit more detail so I can help you accurately? 😊"
    : "ขออภัยค่ะ รบกวนแจ้งรายละเอียดเพิ่มเติมให้เอยหน่อยนะคะ เอยจะได้ดูแลต่อให้ถูกต้องค่ะ 😊";
}

/** Check if an answer contains a greeting opening. */
export function hasLeadingGreeting(answer) {
  const raw = String(answer ?? "").trim();
  return THAI_LEADING_GREETING_RE.test(raw) || EN_LEADING_GREETING_RE.test(raw);
}

/**
 * Detect excessive repetition against recent bot replies on the same intent,
 * or warm escalation when unresolved_streak >= 2.
 * @param {{ draft?: string, recentBotReplies?: string[], sameIntent?: boolean, unresolvedStreak?: number, threshold?: number, lang?: string }} [opts]
 */
export function detectRepetition({
  draft,
  recentBotReplies = [],
  sameIntent = true,
  unresolvedStreak = 0,
  threshold = 0.72,
  lang = "th",
} = {}) {
  const candidate = String(draft ?? "").trim();
  const replies = (Array.isArray(recentBotReplies) ? recentBotReplies : [])
    .map((r) => String(r ?? "").trim())
    .filter(Boolean)
    .slice(-3);

  let maxSimilarity = 0;
  let matchedReply = null;
  for (const prev of replies) {
    const sim = computeTextSimilarity(candidate, prev);
    if (sim > maxSimilarity) {
      maxSimilarity = sim;
      matchedReply = prev;
    }
  }

  const isDuplicate = maxSimilarity > threshold;
  const shouldEscalate = unresolvedStreak >= 2 && (sameIntent || isDuplicate);
  const shouldRegenerate = Boolean(sameIntent && isDuplicate && !shouldEscalate);

  const escalateMessage = lang === "en"
    ? "Sorry about that — I've passed this to Khun Cherry to follow up with you directly 😊"
    : "ขออภัยค่ะ เอยส่งเรื่องให้คุณเชอร์รี่ช่วยดูแลต่อแล้วนะคะ 🙏😊";

  const repairInstruction = matchedReply
    ? `DO NOT REPEAT your previous phrasing ("${matchedReply.slice(0, 120)}"). Rephrase naturally, acknowledge what is already known, and give a concrete next step or ask only one missing question.`
    : "DO NOT REPEAT earlier phrasing. Give a fresh, concise, helpful reply.";

  return {
    isDuplicate,
    maxSimilarity: Number(maxSimilarity.toFixed(4)),
    matchedReply,
    shouldRegenerate,
    shouldEscalate,
    escalateMessage,
    repairInstruction,
  };
}
