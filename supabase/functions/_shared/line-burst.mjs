/**
 * Pure helpers for coalescing rapid consecutive LINE customer text bursts and
 * detecting standalone greetings for deterministic fast-path handling.
 */

const GREETING_CORE = String.raw`(?:สวัสดี(?:ค่ะ|ครับ|คับ|คะ|จ้า|จ้ะ|นะค่ะ|นะคะ|นะครับ)?|หวัดดี(?:ค่ะ|ครับ|คับ|คะ|จ้า)?|ทัก(?:ค่ะ|ครับ|คับ|ทาย)?|ดี(?:ค่ะ|ครับ|คับ|จ้า)|hello|hi+|hey+|sawasdee(?:\s*(?:ka|khrap|krub))?|good\s*(?:morning|afternoon|evening))`;
const GREETING_TAIL = String.raw`(?:(?:คุณ)?เอย|แอดมิน|admin|ทีมงาน|ครับ+|ค่ะ+|คะ+|คับ+|จ้า+|จ้ะ+|นะคะ+|นะครับ+|ค่า+|นะ|!|\.|,|🙏|😊|🙂|👋|\s)*`;
const PURE_GREETING_RE = new RegExp(`^${GREETING_TAIL}${GREETING_CORE}${GREETING_TAIL}$`, "iu");

/** True when text is only a greeting with no product, price, quote, or question intent. */
export function isPureGreetingText(value) {
  const clean = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!clean || clean.length > 60) return false;
  if (/[?？\d]/u.test(clean)) return false;
  return PURE_GREETING_RE.test(clean);
}

/** Coalesce earlier unanswered burst texts into the latest customer turn. */
export function coalesceBurstQuery(latestText, priorTexts = []) {
  const latest = String(latestText ?? "").replace(/\s+/g, " ").trim();
  const earlier = (Array.isArray(priorTexts) ? priorTexts : [])
    .map((item) => String(item ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!latest || earlier.length === 0) return latest;

  // Drop standalone greetings from earlier bubbles when the latest bubble
  // carries an actual question or product request.
  const keptEarlier = isPureGreetingText(latest)
    ? earlier
    : earlier.filter((item) => !isPureGreetingText(item));

  const combined = [...keptEarlier, latest].slice(-4).join("\n").trim();
  return combined.length > 1200 ? combined.slice(-1200).trim() : combined;
}
