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
    ? "I'm sorry we haven't pinpointed the exact answer yet. Let me pass this straight to Khun Cherry and our team to double-check and follow up with you promptly 😊"
    : "ขออภัยนะคะที่ยังตอบไม่ตรงจุด เดี๋ยวเอยส่งเรื่องต่อให้คุณเชอร์รี่ช่วยตรวจสอบและติดต่อดูแลคุณลูกค้าโดยตรงให้นะคะ 🙏😊";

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
