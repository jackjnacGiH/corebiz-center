/**
 * rag-chat v61 — preserve product topic, language and SKU through short replies
 * v60 guide flap-disc backing, model and grit from the live catalog.
 * v59 search the catalog first for a named product type.
 * v58 guide catalog choices through SKU, quantity and quote consent.
 * v57 resolve product follow-ups and grit lists on empty completions.
 * v56 recover empty model completions with catalog clarification.
 * v55 scored product suggestions with explicit customer confirmation.
 * v54 authoritative customer-aware price lookup remains mandatory after selection.
 *
 * Selling prices now come only from the centralized quote-price resolver.
 * Product search still resolves the exact SKU and missing variant facets, but
 * it no longer exposes a catalogue number that could bypass customer/Tier
 * pricing. get_exact_price requires an exact SKU and quantity and keeps price
 * provenance private from the customer-facing model response.
 *
 * v50: product suggestions are filtered before reaching the LLM. A recognised
 * product family must match exactly; unknown families need a normalized-name
 * score of at least 70%. This prevents cross-type substitutions such as a
 * sanding belt being offered as a mounted flap wheel. v51 additionally locks
 * the meaningful product-type phrase (for example จานทราย vs ล้อทราย) before
 * evaluating the existing 70% fallback score. v52 recognises exact catalog
 * model codes (including spaced forms such as FA 331) and asks only for the
 * size, grit, hole pattern or backing that is still missing before escalating.
 *
 * v35 — forced retrieval for payment/bank-account queries
 *
 * v33: rule-5 addendum — for quote/order status questions the bot also tells
 * the customer they can self-check at https://www.jnac.online/account.
 *
 * v32: the bot's request_quote tool takes structured items [{sku, qty}] and
 * creates an actual draft quote (same server-side pricing as the storefront
 * cart, QT- number from the sequence) + an agent-queue task referencing it.
 * The customer gets their quote number immediately — same standard as the
 * cart. Falls back to a queue-task-only when SKUs can't be resolved.
 *
 * v29/v30: SAFETY rule 5 — the bot must never say "ไม่สามารถ / ทำไม่ได้ / ไม่ทราบ".
 * Anything it can't answer or verify itself (quote status, delivery, matters
 * staff must confirm) → reply "เดี๋ยวขอตรวจสอบแล้วจะรีบแจ้งกลับ" + call
 * capture_lead so the team actually follows up. v30: QT-/SO-/DN- numbers are
 * document numbers, not product SKUs — never find_products them.
 * v31: de-duplicate post-tool text — the model tended to repeat its
 * acknowledgment sentence after the tool result, so answers read twice.
 * Post-tool iterations are buffered and dropped when near-identical to what
 * was already streamed.
 * (v28: vision + store web-widget image in chat-attachments for Omni-Chat.)
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { uploadPrivateChatAttachment } from "../_shared/chat-attachment-storage.mjs";
import { activeItemContext, activeItemPrompt, catalogueQuantity, isHumanRequest, isPackQuestion, linguisticText, resolvedActiveQuery } from "../_shared/active-item-context.mjs";
import { currentConversationTurn, withConversationTurn } from "../_shared/conversation-turn-lease.mjs";
import {
  hasCriticalClaim,
  IMAGE_KIND_INSTRUCTION,
  IMAGE_KIND_TOOL,
  inspectImageTurn,
  sanitizeImageProductQuery,
  isCreditTermInquiry,
  isPoliteFollowupClosing,
  isPureAckText,
  isPureThankYouText,
  extractStandalonePhoneAndName,
  isStandaloneCustomerInfo,
  isStandaloneCustomerName,
  isStandalonePhoneOnly,
  isStandaloneUrgencyFollowup,
  isUnswitchedThaiKeyboardText,
  resolveCriticalReply,
  createCriticalReview,
  redactCriticalMetadata,
} from "../_shared/critical-company-info.mjs";
import {
  buildProductSelection,
  extractExplicitProductSkus,
  extractModelCodes,
  hasExactModelCodeMatch,
  matchesExplicitProductVariant,
  normalizeProductSearchQuery,
  normalizeProductTypos,
  prioritizeProductToolCalls,
  productMatchFacets,
  productIdentitySearchText,
  productSearchDisposition,
  shouldSuppressToolForProductSearch,
} from "../_shared/product-selection.mjs";
import {
  buildScoredProductSelection,
  productModelSearchRoot,
  scoreProductCandidate,
} from "../_shared/product-match-score.mjs";
import {
  declinedProductOptions,
  formatProductOptions,
  isProductOptionsReply,
  mergeFacetOnlyProductQuery,
  pendingProductQuestion,
  PRODUCT_OPTIONS_MENU_RE,
} from "../_shared/product-turn-context.mjs";
import { recoverEmptyProductAnswer } from "../_shared/empty-product-recovery.mjs";
import { catalogChoice, routeLatestTurn } from "../_shared/latest-turn-context.mjs";
import {
  confirmedGuidedQuoteRequest,
  declinedGuidedQuoteRequest,
  guidedExactProductAnswer,
  guidedProductDecision,
  guidedRequestedQuantity,
  normalizeGuidedProductTerm,
  normalizeQuoteProductReference,
  pagedCatalogCandidateQuestion,
  pendingQuoteQuantityRequest,
  quoteCreationBlockReason,
  sameProductReference,
  softRollChoiceHistory,
  withQuoteQuickReplies,
  withVerifiedZeroStockLabel,
} from "../_shared/guided-product-selection.mjs";
import {
  readOnlyToolDecision,
  resolveReadOnlyRequest,
} from "../_shared/rag-read-only.mjs";
import {
  appendSpecialDiscountToReply,
  customerSafePriceResult,
  extractQuoteSpecialDiscount,
  extractSpecialDiscountInfo,
  formatSpecialDiscountNote,
  normalizeExactPriceRequest,
  normalizeQuoteItems,
} from "../_shared/customer-pricing.mjs";
import {
  enforceVatExclusivePolicy,
  guardNumericSellingPriceAnswer,
  inferRequestedProductItemCount,
  isPureVatInclusionQuestion,
  isSamePriceConfirmationFollowup,
  isSuccessfulExactPriceResult,
  isTrustedQuoteResult,
} from "../_shared/price-answer-guard.mjs";
import {
  buildConversationContinuityPrompt,
  buildTrustedCustomerPrompt,
  conversationStateSummary,
  deterministicConversationState,
  hasUsefulConversationState,
  normalizeConversationState,
  normalizeTrustedCustomerContext,
  redactConversationMemoryText,
  resolveTrustedConversationId,
  sanitizeMemoryToolOutcome,
} from "../_shared/conversation-memory.mjs";
import { buildCorsHeaders, timingSafeEqualStr, verifyServiceRoleToken } from "../_shared/staff-auth.mjs";
import { embedQueryWithFallback } from "../_shared/embeddings.mjs";
import { buildCacheFriendlyPrompt, selectGeminiRoute, streamGeminiWithRoute } from "../_shared/gemini-router.mjs";
import { isPureGreetingText } from "../_shared/line-burst.mjs";
import { detectRepetition, hasLeadingGreeting, replacePureCustomerEcho, stripDuplicateGreeting, stripLeadingCustomerEcho } from "../_shared/anti-repetition.mjs";
import {
  buildQuickRepliesFromOptions,
  computeAvailableStock,
  createFactLedger,
  enforceNumberedProductList,
  isFactoryCheckProduct,
  recordContextFacts,
  recordExactPrice,
  recordProductRows,
  recordQuoteResult,
  zeroStockStatusLabel,
} from "../_shared/fact-ledger.mjs";
import { verifyAnswerAgainstLedger } from "../_shared/fact-verifier.mjs";

const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"];
const TOKEN_OPTIMIZATION_ENABLED = Deno.env.get("CHAT_TOKEN_OPTIMIZATION_ENABLED") !== "false";
const QUOTE_QUANTITY_CONTINUATION_ENABLED = Deno.env.get("CHAT_QUOTE_QUANTITY_CONTINUATION_ENABLED") !== "false";
const PARALLEL_RETRIEVAL_ENABLED = Deno.env.get("CHAT_PARALLEL_RETRIEVAL_ENABLED") !== "false";
const MAX_TOOL_ITERATIONS = TOKEN_OPTIMIZATION_ENABLED ? 3 : 5;
const DEFAULT_MATCH_COUNT = 5;
const DEFAULT_MATCH_THRESHOLD = 0.3;
const MAX_CONTEXT_CHUNKS = TOKEN_OPTIMIZATION_ENABLED ? 6 : 30;
const MAX_KNOWLEDGE_CONTEXT_CHARS = 6_000;
const MAX_QUERY_CHARS = 4_000;
const MAX_HISTORY_ITEMS = TOKEN_OPTIMIZATION_ENABLED ? 16 : 20;
const MAX_HISTORY_ITEM_CHARS = TOKEN_OPTIMIZATION_ENABLED ? 1_200 : 4_000;
const MAX_HISTORY_TOTAL_CHARS = TOKEN_OPTIMIZATION_ENABLED ? 8_000 : 80_000;
const MAX_IMAGE_BASE64_CHARS = 8_000_000;
const MAX_WEB_IMAGE_BASE64_CHARS = 5_600_000; // ~4MB decoded
const PERSONA_CACHE_TTL_MS = 60_000;
const KEYWORD_CACHE_TTL_MS = 60_000;
const BOT_FLAG_CACHE_TTL_MS = 30_000;
const LEARNING_SETTINGS_CACHE_TTL_MS = 30_000;
const MAX_LEARNING_GUIDANCE = 3;
const ALLOWED_CHANNELS = new Set(["default", "line", "web", "messenger"]);

let cachedGeminiKey: string | null = null;
let cachedOpenAIKey: string | null = null;
const personaCache = new Map<string, { prompt: string; expires: number }>();

interface KeywordRow { canonical: string; aliases: string[]; }
interface RewritePair { alias: string; canonical: string; }
let keywordCache: { pairs: RewritePair[]; expires: number } | null = null;

let globalBotCache: { enabled: boolean; expires: number } | null = null;
const channelBotCache = new Map<string, { enabled: boolean; expires: number }>();
let learningSettingsCache: { value: LearningSettings; expires: number } | null = null;

type Lang = "th" | "en";
type ProductSelectionResult = {
  selection_required: boolean;
  missing_fields: string[];
  available_values?: Record<string, string[]>;
  confirmation_required?: boolean;
  candidate_options?: string[];
  candidate_intro_th?: string;
  candidate_intro_en?: string;
  clarification_question_th: string;
  clarification_question_en: string;
};
type ImagePart = { mimeType: string; data: string };
type LearningSettings = {
  enabled: boolean;
  context_memory_enabled: boolean;
  structured_memory_enabled: boolean;
  candidate_capture_enabled: boolean;
  memory_ttl_days: number;
  max_context_chars: number;
};
type ConversationState = {
  active_intent: string | null;
  products: Array<{ sku: string | null; name: string | null; size: string | null; grit: string | null; unit: string | null; quantity: number | null }>;
  application: string | null;
  machine: string | null;
  material: string | null;
  confirmed_facts: string[];
  pending_questions: string[];
  preferences: string[];
  last_action: string | null;
  greeting_sent_at: string | null;
  unresolved_streak: number;
  last_bot_act: string | null;
};
type ConversationMemory = {
  summary: string;
  topics: string[];
  structured_state: ConversationState;
  locked: boolean;
  staff_note: string | null;
};
type TrustedCustomerContext = {
  company_name: string | null;
  contact_name: string | null;
  history: Array<{
    document_type: "order" | "quote";
    sku: string | null;
    product_name: string | null;
    quantity: number | null;
    unit: string | null;
    status: string | null;
    document_date: string | null;
  }>;
};
type MemoryToolOutcome = {
  action: string;
  outcome: "success" | "needs_input" | "attempted";
  products: ConversationState["products"];
  missing_slots: string[];
};
type LearningGuidance = { trigger_terms: string[]; approved_guidance: string };
type RoutingVariant = "auto" | "db_region" | "direct";
type RequestTelemetry = {
  requestId: string;
  startedAt: number;
  edgeRegion: string | null;
  routingVariant: RoutingVariant;
  contentKind: "text" | "image";
  turnToken?: string | null;
  botFlagsVerified?: boolean;
};

/** Keep non-critical analytics and learning writes off the customer response
 * path. EdgeRuntime.waitUntil lets the isolate finish them after responding. */
function runInBackground(label: string, task: Promise<unknown>): void {
  const guarded = task.catch((error) => {
    console.warn(`${label} background task failed:`, (error as Error).message);
  });
  const runtime = (globalThis as typeof globalThis & {
    EdgeRuntime?: { waitUntil: (promise: Promise<unknown>) => void };
  }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(guarded);
  else void guarded;
}
function detectLanguage(s: string): Lang {
  return /[฀-๿]/.test(s) ? "th" : "en";
}

function isImageOnlyHistoryEntry(content: string): boolean {
  return /^!\[image\]\(https?:\/\/[^\s)]+\)$/i.test(content.trim());
}

/**
 * A LINE image has no customer text to detect. In that case, preserve the
 * language of the most recent meaningful customer message instead of treating
 * an empty string as English. An entirely textless LINE conversation defaults
 * to Thai, while an explicit English message continues to receive English.
 */
function resolveResponseLanguage(
  query: string,
  history: Array<{ role: string; content: string }>,
  channel: string,
): Lang {
  if (query.trim() && detectLanguage(query) === "th") return "th";
  if (isUnswitchedThaiKeyboardText(query)) {
    const priorThaiOrEn = [...history].reverse().find(
      (message) => message.role === "user" && !isImageOnlyHistoryEntry(message.content) && !isUnswitchedThaiKeyboardText(message.content)
        && (detectLanguage(message.content) === "th" || /[A-Za-z]{2,}/.test(linguisticText(message.content))),
    )?.content;
    if (priorThaiOrEn) return detectLanguage(priorThaiOrEn);
    return channel === "line" || channel === "messenger" ? "th" : "en";
  }
  // Size/grit/model-only follow-ups do not establish an English language.
  const withoutModel = linguisticText;
  const nonModelText = withoutModel(query);
  if (/[A-Za-z]{2,}/.test(nonModelText)) return "en";
  const priorCustomerText = [...history].reverse().find(
    (message) => message.role === "user" && !isImageOnlyHistoryEntry(message.content)
      && (detectLanguage(message.content) === "th" || /[A-Za-z]{2,}/.test(withoutModel(message.content))),
  )?.content;
  if (priorCustomerText) return detectLanguage(priorCustomerText);
  return channel === "line" || channel === "messenger" ? "th" : "en";
}


function normalizeImages(raw: unknown, isInternalCall = false): ImagePart[] {
  if (!Array.isArray(raw)) return [];
  const maxImages = isInternalCall ? 4 : 2;
  const maxChars = isInternalCall ? MAX_IMAGE_BASE64_CHARS : MAX_WEB_IMAGE_BASE64_CHARS;
  const out: ImagePart[] = [];
  for (const it of raw.slice(0, maxImages)) {
    if (!it) continue;
    if (typeof it === "string") {
      const m = it.match(/^data:([^;]+);base64,(.+)$/);
      if (m && m[2].length <= maxChars && /^image\/(jpeg|png|webp|gif)$/i.test(m[1])) {
        out.push({ mimeType: m[1], data: m[2] });
      }
      continue;
    }
    const o = it as Record<string, unknown>;
    let data = typeof o.data === "string" ? o.data : "";
    let mimeType = typeof o.mimeType === "string" ? o.mimeType
      : (typeof o.mime_type === "string" ? o.mime_type : "image/jpeg");
    const m = data.match(/^data:([^;]+);base64,(.+)$/);
    if (m) { mimeType = m[1]; data = m[2]; }
    if (data && data.length <= maxChars && /^image\/(jpeg|png|webp|gif)$/i.test(mimeType)) {
      out.push({ mimeType, data });
    }
  }
  return out;
}

const MSG = {
  th: {
    costRefusal: "ขออภัยค่ะ ข้อมูลราคาทุน / ต้นทุน / margin เป็นข้อมูลภายในของบริษัท ไม่สามารถเปิดเผยได้ค่ะ\n\nหากต้องการทราบราคาขาย, รายละเอียดสินค้า, สต็อกคงเหลือ สามารถถามได้เลยนะคะ 😊",
    noAnswer: "ขออภัยค่ะ ยังไม่สามารถตอบคำถามนี้ได้ รบกวนลองพิมพ์ใหม่อีกครั้งหรือติดต่อทีมงานนะคะ",
    geminiKeyMissing: "GEMINI_API_KEY ยังไม่ได้ตั้ง",
    openaiKeyMissing: "OPENAI_API_KEY ยังไม่ได้ตั้ง",
    queryRequired: "กรุณาพิมพ์คำถาม หรือส่งรูป",
    invalidJson: "รูปแบบคำขอไม่ถูกต้อง",
    aiBusy: "ขณะนี้ระบบ AI มีผู้ใช้งานเยอะ ลองถามใหม่อีกสักครู่นะคะ",
    maxIterations: "ขออภัย ระบบประมวลผลยาวเกินไป",
  },
  en: {
    costRefusal: "Sorry, but cost / margin information is internal company data and cannot be disclosed.\n\nIf you'd like to know the selling price, product details, or available stock, please ask — happy to help! 😊",
    noAnswer: "Sorry, I couldn't generate an answer for that. Please try rephrasing or contact our team.",
    geminiKeyMissing: "GEMINI_API_KEY is not configured",
    openaiKeyMissing: "OPENAI_API_KEY is not configured",
    queryRequired: "Please enter a question or send an image",
    invalidJson: "Invalid request format",
    aiBusy: "The AI service is busy right now.",
    maxIterations: "Sorry, the request took too long.",
  },
} as const;

const TH = String.fromCharCode;
const KW_RAKHATUN = TH(0x0E23, 0x0E32, 0x0E04, 0x0E32, 0x0E17, 0x0E38, 0x0E19);
const KW_TONTUN   = TH(0x0E15, 0x0E49, 0x0E19, 0x0E17, 0x0E38, 0x0E19);
const KW_RAKHASUE = TH(0x0E23, 0x0E32, 0x0E04, 0x0E32, 0x0E0B, 0x0E37, 0x0E49, 0x0E2D);
const KW_RAKHAKHAO = TH(0x0E23, 0x0E32, 0x0E04, 0x0E32, 0x0E40, 0x0E02, 0x0E49, 0x0E32);
const THAI_COST_KEYWORDS = [KW_RAKHATUN, KW_TONTUN, KW_RAKHASUE, KW_RAKHAKHAO];
const ASCII_COST_PATTERNS = [/\bcost\b/i, /\bmargin\b/i, /\bbuying\s+price\b/i, /\bbuy\s+price\b/i];
const CALLBACK_REQUEST_RE = /ติดต่อกลับ|โทรกลับ|(?:ให้|ขอให้|รบกวนให้)(?:พนักงาน|ทีมงาน|เจ้าหน้าที่|คุณเชอร์รี่).*(?:ติดต่อ|โทร)|(?:contact|call).*(?:back|me)/i;
function isCostQuery(s: string): boolean {
  if (!s) return false;
  for (const kw of THAI_COST_KEYWORDS) if (s.indexOf(kw) !== -1) return true;
  for (const re of ASCII_COST_PATTERNS) if (re.test(s)) return true;
  return false;
}
function isCallbackRequest(s: string): boolean { return CALLBACK_REQUEST_RE.test(s); }

const STOPWORDS = new Set([
  "ขอ", "ขอดู", "ขอดูรูป", "ดู", "ดูหน่อย", "หน่อย", "นะคะ", "นะครับ", "น่ะ",
  "ครับ", "ค่ะ", "ค่า", "จ้า", "จ้ะ", "ฮะ", "นะ",
  "ไหม", "มั้ย", "บ้าง", "บ้า", "หรือเปล่า", "หรือไม่", "ไหน",
  "รูป", "รูปภาพ", "ภาพ", "ราคา", "สต็อก", "รายละเอียด",
  "เท่าไหร่", "เท่าไร", "เท่าไหร", "มี", "ของ", "ใน", "ระบบ",
  "อันไหน", "ตัว", "ชิ้น", "ส่ง",
  "show", "me", "please", "can", "see", "picture", "image", "photo",
  "price", "stock", "how", "much", "what", "is", "are",
  "a", "the", "this", "that", "those", "these", "of", "for", "to", "at", "in", "on",
  "available", "do", "you", "have", "want", "give", "send", "any",
  "and", "or", "with",
]);
function stripStopWords(tokens: string[]): string[] {
  const filtered = tokens.filter((t) => !STOPWORDS.has(t.toLowerCase()));
  return filtered.length > 0 ? filtered : tokens;
}

const PRODUCT_HINT_RE = [/\b\d{7,}\b/, /MIRKA|mirka/, /\bCS\d+/i, /\bXA\d+/i, /#\d+/, /สต็อก/, /รูปสินค้า/, /หัวเจียร|คาร์ไบด์|ดอกเจียร|แกน\s*\d|carbide\s*burr/i];
// Match common Thai spelling variants/typos (โลเคชั่น, โลเคชั้น,
// โลเคชัน) by their stable prefix. Location answers are high-value factual
// replies, so they must not depend on vector similarity alone.
const LOCATION_RE = /โลเคช|แผนที่|ที่อยู่|ที่ตั้ง|โรงงาน|\blocation\b|\baddress\b/i;
const SHIPPING_KB_RE = /ค่าส่ง|ค่าจัดส่ง|ส่งฟรี|ฟรีค่าส่ง|ขนส่ง|\bflash\b|shipping\s*(?:fee|cost|rate)|delivery\s*(?:fee|cost)/i;
const LEAD_TIME_KB_RE = /รอผลิต|สั่งผลิต|ผลิต.{0,12}กี่วัน|ส่ง(?:ของ|สินค้า)?.{0,10}กี่วัน|กี่วัน(?:ถึง|ได้|ส่ง)|ระยะเวลา(?:ผลิต|จัดส่ง|ส่ง)|lead\s*time|production\s*time|delivery\s*time/i;
const PRICE_VALIDITY_KB_RE = /ยืนราคา|ใช้ได้(?:จน)?ถึง|อายุ(?:ใบเสนอ)?ราคา|quotation\s*validity|price\s*validity/i;
const CONTACT_KB_RE = /เบอร์(?:โทร(?:ศัพท์)?|ติดต่อ)|โทร(?:ศัพท์)?ติดต่อ|ช่องทาง(?:ในการ)?ติดต่อ|ชื่อผู้ติดต่อ|ผู้ติดต่อ|ติดต่อ(?:ใคร|ยังไง|อย่างไร|ได้(?:ที่ไหน|ช่องทางไหน))|\bcontact\s*(?:person|name|number|phone|info|details)\b|\bphone\s*number\b/i;
const FAQ_HINT_RE = [
  /คืนสินค้า/, /ใบกำกับ/, /ภาษี/, /\bvat\b|แวต/i, /ตัวแทน/, /สมัคร/, /นโยบาย/, /ส่งของ/, /บัตรเครดิต/, /จัดส่ง/,
  /ค่าส่ง/, /ค่าจัดส่ง/, /ส่งฟรี/, /ขนส่ง/, /\bflash\b/i,
  /รอผลิต/, /สั่งผลิต/, /ผลิต.{0,12}กี่วัน/, /กี่วัน(?:ถึง|ได้|ส่ง)/, /ระยะเวลา(?:ผลิต|จัดส่ง|ส่ง)/,
  /ยืนราคา/, /ใช้ได้(?:จน)?ถึง/, /อายุใบเสนอราคา/,
  /รับประกัน/, /\bcnc\b/i, /งานกลึง/, /งานกัด/, /แคตตาล็อก/, /\bcatalog\b/i,
  /กี่โมง/, /เวลาทำการ/, /วันเสาร์/, /วันอาทิตย์/, /เก็บเงินปลายทาง/, /\bcod\b/i,
  /ที่อยู่/, /ที่ตั้ง/, /โรงงาน/, /แผนที่/, /โลเคช/, /location/i, /เบอร์โทร/, /เบอร์ติดต่อ/, /เบอร์บัญชี/, /ผู้ติดต่อ/, /ชื่อผู้ติดต่อ/, /ช่องทาง(?:ในการ)?ติดต่อ/, /email/i, /ติดต่อ/, /เปิดทำ/, /วันหยุด/,
  /\breturn\b/i, /\binvoice\b/i, /\btax\b/i, /\bagent\b/i, /\bpolicy\b/i, /\bshipping\b/i, /\bcredit\s*card\b/i, /\baddress\b/i, /\bphone\b/i, /\bopening\s*hour/i, /\blead\s*time\b/i, /\bwarranty\b/i,
  // Payment / bank account — must always trigger RAG to retrieve KB docs
  /เลขบัญชี/, /บัญชีธนาคาร/, /โอนเงิน/, /ชำระเงิน/, /ช่องทางชำระ/, /QR.*code/i, /qr/i, /พร้อมเพย์/, /promptpay/i, /ธนาคาร/, /สแกน.*จ่าย/,
];
function shouldSkipRAG(query: string): boolean {
  query = normalizeProductTypos(query);
  const hasFaq = FAQ_HINT_RE.some((p) => p.test(query));
  if (hasFaq) return false;
  // Catalog model codes are broader than the older CS/XA shortcuts. Treat
  // any model recognised by the product parser (for example SA331 or FA 331)
  // as a product query so a generic FAQ match cannot replace product search.
  const hasProduct = extractModelCodes(query).length > 0 || PRODUCT_HINT_RE.some((p) => p.test(query));
  return hasProduct;
}

const TOOL_DEFINITIONS = [
  {
    functionDeclarations: [
      { name: "find_products", description: "Search products. Multi-word AND on (sku, name_th, name_en, brand). Stop-words are stripped server-side. Each result includes min_order_qty. Query is auto-rewritten using keyword_synonyms before search (alias to canonical). If selection_required=true, ask clarification_question_th/en and wait for the missing variant details; do not call capture_lead. If result contains clarification_candidates the customer used an unrecognised name — ask which product they mean.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
      { name: "get_product_detail", description: "Full product detail by SKU, including min_order_qty.", parameters: { type: "object", properties: { sku: { type: "string" } }, required: ["sku"] } },
      { name: "get_exact_price", description: "Return the CURRENT authoritative selling price for one exact SKU and quantity. Once exactly one SKU is confirmed, if customer quantity is missing, call at the catalog minimum quantity and label that quantity as the price basis before asking for quantity. When the customer supplies quantity, call again at that exact quantity before summarizing the total. Never use a price from product search or reveal internal price source/customer verification details. If product selection is still pending, ask the missing size/grit/hole/backing first.", parameters: { type: "object", properties: { sku: { type: "string", description: "exact product SKU returned by product search" }, qty: { type: "integer", description: "customer's exact positive whole-number quantity, or catalog minimum for an initial indicative unit price", minimum: 1, maximum: 1000000 } }, required: ["sku", "qty"] } },
      { name: "list_product_groups", description: "All product groups.", parameters: { type: "object", properties: {} } },
      { name: "get_group_members", description: "SKUs in a product group.", parameters: { type: "object", properties: { group_name: { type: "string" } }, required: ["group_name"] } },
      { name: "list_categories", description: "All product categories.", parameters: { type: "object", properties: {} } },
      { name: "capture_lead", description: "Save a SALES LEAD or FOLLOW-UP REQUEST for the JNAC team. Call when a customer asks to be contacted, OR asks anything the bot cannot answer/verify itself after using the relevant tools (e.g. document status QT-/SO-/DN-, delivery status) — put the customer's question in note. Do NOT call while find_products reports selection_required; ask the customer for those missing variant details first. It does NOT message the customer — it only notifies the internal team. Never promise special prices yourself.", parameters: { type: "object", properties: { name: { type: "string", description: "customer name if given" }, phone: { type: "string", description: "phone or contact if given" }, interest: { type: "string", description: "product/SKU/category or topic the customer asks about" }, note: { type: "string", description: "short Thai summary of the request/question" } }, required: ["interest"] } },
      { name: "link_quote_customer", description: "Link the current chat to CRM before creating a quotation. Call only when a quotation is pending and the customer supplies billing details in text or a clearly readable company document/image. Extract exactly what is visible; NEVER guess. Tax ID must contain exactly 13 digits and is the ONLY customer matching key. Require company_name and billing_address too. If any required field is missing or unclear, ask the customer instead of calling.", parameters: { type: "object", properties: { tax_id: { type: "string", description: "exact 13-digit Thai tax ID" }, company_name: { type: "string", description: "legal customer/company name" }, billing_address: { type: "string", description: "complete billing address as one string" }, branch: { type: "string", description: "head office or branch label/code if visible" }, phone: { type: "string", description: "phone if supplied" } }, required: ["tax_id", "company_name", "billing_address"] } },
      { name: "request_quote", description: "Create one REAL draft quotation only when the CURRENT customer message directly asks for a quotation, confirms the immediately preceding quotation offer, or supplies the quantity to the immediately preceding exact-product question after their own explicit quote request. Never call for an order/payment question, a thank-you, or a follow-up about a quotation already sent. The chat MUST already be linked to a CRM customer with a valid 13-digit tax ID; otherwise the tool asks for company name, billing address, tax ID and branch. Pass EXACT SKUs from find_products/get_product_detail results. An image may lead to a quote only when it is the requested billing document and link_quote_customer succeeded in the same flow. Only tell the customer a quote_code when quote_created=true. Prices are computed server-side — never invent prices.", parameters: { type: "object", properties: { items: { type: "array", maxItems: "100", items: { type: "object", properties: { sku: { type: "string", description: "exact product SKU" }, qty: { type: "integer", description: "quantity", minimum: 1, maximum: 1000000 } }, required: ["sku", "qty"] }, description: "exact SKUs + quantities" }, name: { type: "string" }, phone: { type: "string" }, note: { type: "string", description: "short Thai note" } }, required: ["items"] } },
    ],
  },
];

const QUOTE_TOOL_RE = /ใบเสนอราคา|เสนอราคา|quotation|\bquote\b/i;
const PRICE_TOOL_RE = /รา(?:ค)?า|เท่าไหร่|เท่าไร|ส่วนลด|\bprice\b|\bdiscount\b/i;
const PRODUCT_TOOL_RE = /สินค้า|รหัสสินค้า|รุ่น|ขนาด|เบอร์(?!โทร|ติด|บัญชี)|กริต|กระดาษทราย|จานทราย|ล้อทราย|แผ่นขัด|สายพาน|ใบขัด|ใบตัด|ใบเจียร|หัวเจียร|ดอกเจียร|คาร์ไบด์|carbide\s*burr|ใยขัด|ม้วนใย|สก๊อตไบรท์|สก็อตไบรท์|เครื่องมือ|อุปกรณ์|สต็อก|\bsku\b|\bgrit\b|\bproduct\b|\bstock\b|\babrasive\b|\bpneumatic\b|flap\s*disc|sanding\s*(?:belt|disc|roll)|nonwoven|scotch\s*brite/i;
const GROUP_TOOL_RE = /กลุ่มสินค้า|กลุ่มงาน|หมวดสินค้า|หมวดหมู่|ประเภทสินค้า|\bcategor(?:y|ies)\b|\bproduct\s*groups?\b/i;
const SIMPLE_ACK_RE = /^(?:(?:สวัสดี|หวัดดี|ขอบคุณ|ขอบใจ|โอเค|รับทราบ|ได้)(?:มาก)?(?:ครับ|ค่ะ|คะ|จ้า)?|ครับ|ค่ะ|hello|hi|thanks?|thank\s+you|ok|okay)[\s!🙏😊🙂.]*$/iu;

function isPureFaqQuery(query: string): boolean {
  return Boolean(query)
    && FAQ_HINT_RE.some((p) => p.test(query))
    && !PRODUCT_TOOL_RE.test(query)
    && !QUOTE_TOOL_RE.test(query)
    && extractModelCodes(query).length === 0
    && !PRODUCT_HINT_RE.some((p) => p.test(query));
}

function selectToolDefinitions(
  query: string,
  history: Array<{ role: string; content: string }>,
  hasImages: boolean,
): unknown[] {
  if (hasImages) return [{ functionDeclarations: [IMAGE_KIND_TOOL, ...TOOL_DEFINITIONS[0].functionDeclarations] }];
  if (!TOKEN_OPTIMIZATION_ENABLED) return TOOL_DEFINITIONS;
  const normalizedQuery = normalizeProductTypos(query);
  const recentContext = [...history.slice(-4).map((item) => normalizeProductTypos(item.content)), normalizedQuery].join("\n");
  const recentActionContext = history.slice(-2).some((item) => {
    const text = normalizeProductTypos(item.content);
    return QUOTE_TOOL_RE.test(text)
      || PRICE_TOOL_RE.test(text)
      || PRODUCT_TOOL_RE.test(text);
  });
  if (SIMPLE_ACK_RE.test(query.trim()) && !recentActionContext) return [];
  if (isPureFaqQuery(query)) {
    const leadOnly = TOOL_DEFINITIONS[0].functionDeclarations.filter((tool) => tool.name === "capture_lead");
    return leadOnly.length > 0 ? [{ functionDeclarations: leadOnly }] : [];
  }

  const names = new Set<string>();
  if (isCallbackRequest(query)) names.add("capture_lead");
  const quoteIntent = QUOTE_TOOL_RE.test(recentContext);
  const productIntent = quoteIntent
    || PRICE_TOOL_RE.test(recentContext)
    || PRODUCT_TOOL_RE.test(recentContext)
    || shouldSkipRAG(query);
  if (productIntent) {
    names.add("find_products");
    names.add("get_product_detail");
    names.add("get_exact_price");
    names.add("capture_lead");
  }
  if (GROUP_TOOL_RE.test(recentContext)) {
    names.add("list_product_groups");
    names.add("get_group_members");
    names.add("list_categories");
  }
  if (quoteIntent) {
    names.add("link_quote_customer");
    names.add("request_quote");
  }
  if (names.size === 0) names.add("capture_lead");

  const declarations = TOOL_DEFINITIONS[0].functionDeclarations.filter((tool) => names.has(tool.name));
  return declarations.length > 0 ? [{ functionDeclarations: declarations }] : [];
}

const PRODUCT_COLUMNS_CUSTOMER = "sku, name_th, name_en, brand, unit, status, weight_kg, feature_tags, tags, barcode, images, min_order_qty";
const PRODUCT_MATCH_COLUMNS = "sku, name_th, name_en, brand, status, feature_tags, tags, barcode, group:product_groups(name)";
const MAX_PRODUCT_MATCH_SCAN = 1_000;
// Set false for immediate rollback to exact catalog matching.
const PRODUCT_SCORE_SUGGESTIONS_ENABLED = Deno.env.get("PRODUCT_SCORE_SUGGESTIONS_ENABLED") !== "false";
// Roll back exploratory catalog choices without changing exact or scored matching.
const PRODUCT_CATALOG_DISCOVERY_ENABLED = Deno.env.get("PRODUCT_CATALOG_DISCOVERY_ENABLED") !== "false";
// Disable for an immediate return to the model-led product conversation.
const PRODUCT_GUIDED_SELECTION_ENABLED = Deno.env.get("PRODUCT_GUIDED_SELECTION_ENABLED") !== "false";
// Set false to restore the previous full-history routing during rollback.
const CHAT_LATEST_TURN_ROUTING_ENABLED = Deno.env.get("CHAT_LATEST_TURN_ROUTING_ENABLED") !== "false";
const MAX_PRODUCTS_IN_TOOL_RESULT = TOKEN_OPTIMIZATION_ENABLED ? 8 : 25;
const MAX_PRODUCTS_DURING_SELECTION = TOKEN_OPTIMIZATION_ENABLED ? 8 : 12;

function escapeLike(s: string): string { return s.replace(/[%_]/g, (m) => "\\" + m); }
function escapeRegex(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

async function uploadImageToStorage(admin: SupabaseClient, conversationId: string, mimeType: string, base64: string): Promise<string | null> {
  try {
    const ext = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : mimeType.includes("gif") ? "gif" : "jpg";
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const path = `${conversationId}/${Date.now()}-web.${ext}`;
    return (await uploadPrivateChatAttachment(admin, { path, body: bytes, contentType: mimeType })).url;
  } catch (e) {
    console.warn("uploadImageToStorage error:", (e as Error).message);
    return null;
  }
}

async function isGlobalBotEnabled(admin: SupabaseClient): Promise<boolean> {
  const now = Date.now();
  if (globalBotCache && globalBotCache.expires > now) return globalBotCache.enabled;
  try {
    const { data, error } = await admin.from("org_settings").select("bot_enabled").eq("id", true).maybeSingle();
    if (error) throw error;
    const enabled = !(data && (data as Record<string, unknown>).bot_enabled === false);
    globalBotCache = { enabled, expires: now + BOT_FLAG_CACHE_TTL_MS };
    return enabled;
  } catch (_e) {
    // Fail closed without caching transient errors so a short DB blip never causes a 30s outage.
    return false;
  }
}

async function isChannelBotEnabled(admin: SupabaseClient, channel: string): Promise<boolean> {
  const now = Date.now();
  const cached = channelBotCache.get(channel);
  if (cached && cached.expires > now) return cached.enabled;
  try {
    const { data, error } = await admin.from("ai_personas").select("bot_enabled").eq("channel", channel).maybeSingle();
    if (error) throw error;
    const enabled = !(data && (data as Record<string, unknown>).bot_enabled === false);
    channelBotCache.set(channel, { enabled, expires: now + BOT_FLAG_CACHE_TTL_MS });
    return enabled;
  } catch (_e) {
    return false;
  }
}

async function isConversationBotEnabled(admin: SupabaseClient, convId: string): Promise<boolean> {
  const now = Date.now();
  try {
    const { data, error } = await admin.from("chat_conversations")
      .select("bot_enabled, bot_auto_resume_at")
      .eq("id", convId)
      .maybeSingle();
    if (error) throw error;
    const row = data as { bot_enabled?: boolean | null; bot_auto_resume_at?: string | null } | null;
    if (row && row.bot_enabled === false) {
      if (row.bot_auto_resume_at && Number.isFinite(Date.parse(row.bot_auto_resume_at)) && Date.parse(row.bot_auto_resume_at) <= now) {
        const { error: resumeErr } = await admin.from("chat_conversations").update({
          bot_enabled: true,
          bot_paused_at: null,
          bot_pause_reason: null,
          bot_auto_resume_at: null,
        }).eq("id", convId).eq("bot_enabled", false).lte("bot_auto_resume_at", new Date().toISOString());
        return !resumeErr;
      }
      return false;
    }
    return true;
  } catch (_e) {
    return false;
  }
}

async function getKeywordRewritePairs(admin: SupabaseClient): Promise<RewritePair[]> {
  const now = Date.now();
  if (keywordCache && keywordCache.expires > now) return keywordCache.pairs;
  const { data } = await admin
    .from("keyword_synonyms")
    .select("canonical, aliases")
    .eq("is_active", true);
  const rows = ((data ?? []) as KeywordRow[]).filter(
    (r) => typeof r.canonical === "string" && Array.isArray(r.aliases),
  );
  const pairs: RewritePair[] = [];
  for (const r of rows) {
    for (const a of r.aliases) {
      if (typeof a === "string" && a.trim()) {
        pairs.push({ alias: a.trim(), canonical: r.canonical.trim() });
      }
    }
  }
  pairs.sort((a, b) => b.alias.length - a.alias.length);
  keywordCache = { pairs, expires: now + KEYWORD_CACHE_TTL_MS };
  return pairs;
}

async function rewriteWithKeywords(
  admin: SupabaseClient,
  query: string,
): Promise<{ rewritten: string; applied: RewritePair[] }> {
  const pairs = await getKeywordRewritePairs(admin);
  if (pairs.length === 0) return { rewritten: query, applied: [] };
  let result = query;
  const applied: RewritePair[] = [];
  for (const p of pairs) {
    const re = new RegExp(escapeRegex(p.alias), "gi");
    if (re.test(result)) {
      result = result.replace(re, p.canonical);
      applied.push(p);
    }
  }
  return { rewritten: result, applied };
}

/**
 * Product family is a non-negotiable guard for substitutions.  The broad
 * database category (for example "ขัด ตัด เจียร") is intentionally not used:
 * it contains belts, mounted wheels, discs and many other non-interchangeable
 * products.  Unknown families fail closed and need a >=70% normalized name
 * match instead of letting an LLM guess a substitute.
 */
type ProductFamilyRule = { key: string; labelTh: string; pattern: RegExp };
const PRODUCT_FAMILY_RULES: ProductFamilyRule[] = [
  { key: "sanding_belt", labelTh: "ผ้าทรายสายพาน", pattern: /ผ้าทราย\s*สายพาน|sanding\s*belt|abrasive\s*belt/i },
  { key: "mounted_flap_wheel", labelTh: "ล้อทรายมีแกน", pattern: /ล้อทราย\s*มีแกน|mounted\s*flap\s*wheel/i },
  { key: "flap_disc", labelTh: "จานทรายซ้อน", pattern: /จานทราย\s*ซ้อน|flap\s*disc/i },
  { key: "sanding_disc_velcro", labelTh: "กระดาษทรายกลมสักหลาด", pattern: /กระดาษทราย(?:กลม)?\s*สักหลาด|velcro\s*(?:sanding\s*)?disc/i },
  { key: "sanding_disc_adhesive", labelTh: "กระดาษทรายกลมหลังกาว", pattern: /กระดาษทราย(?:กลม)?\s*หลังกาว|adhesive\s*(?:sanding\s*)?disc/i },
  { key: "sanding_roll", labelTh: "ผ้าทรายม้วน", pattern: /ผ้าทราย\s*ม้วน|abrasive\s*roll|sanding\s*roll/i },
  { key: "nonwoven_roll", labelTh: "ม้วนใยขัดสังเคราะห์", pattern: /ม้วน\s*ใย(?:ขัด)?\s*สังเคราะห์|nonwoven\s*roll|scotch\s*brite\s*roll/i },
  // Catalog and customers use both ลูกขัด... and ล้อขัด... for this same product family.
  { key: "nonwoven_wheel", labelTh: "ล้อขัดใยสังเคราะห์", pattern: /(?:ล้อ|ลูก)\s*ขัด\s*ใย\s*สังเคราะห์|scotch\s*brite\s*wheel|nonwoven\s*wheel/i },
  { key: "hairline_wheel", labelTh: "ล้อขัดแฮร์ไลน์", pattern: /ล้อขัด.*แฮร์ไลน์|hairline\s*wheel/i },
  { key: "pva_disc", labelTh: "ใบขัดกระจก PVA", pattern: /ใบขัดกระจก|pva\s*(?:spongy\s*)?disc/i },
  { key: "rubber_expander", labelTh: "ลูกยาง", pattern: /ลูกยาง|rubber\s*expander/i },
];

function productFamilyFor(text: string): string | null {
  return PRODUCT_FAMILY_RULES.find((rule) => rule.pattern.test(text))?.key ?? null;
}

function productFamilyLabel(family: string | null): string | null {
  return PRODUCT_FAMILY_RULES.find((rule) => rule.key === family)?.labelTh ?? null;
}

/**
 * Product-type anchors are the meaningful leading phrase that identifies what
 * the customer is asking for. Thai product names are not reliably delimited by
 * whitespace, so this is intentionally semantic (for example "จานทราย" and
 * "ล้อทราย") instead of splitting the first two whitespace tokens.
 *
 * A specific family, when present, is still stricter. These anchors close the
 * gap for short customer queries such as "จานทราย 4 นิ้ว" where the more
 * specific family word ("ซ้อน") was not included.
 */
type ProductTypeRule = { key: string; labelTh: string; pattern: RegExp };
const PRODUCT_TYPE_RULES: ProductTypeRule[] = [
  { key: "sanding_belt", labelTh: "ผ้าทรายสายพาน", pattern: /ผ้าทราย\s*สายพาน|sanding\s*belt|abrasive\s*belt/i },
  { key: "sanding_roll", labelTh: "ผ้าทรายม้วน", pattern: /ผ้าทราย\s*ม้วน|abrasive\s*roll|sanding\s*roll/i },
  { key: "nonwoven_roll", labelTh: "ม้วนใยขัดสังเคราะห์", pattern: /ม้วน\s*ใย(?:ขัด)?\s*สังเคราะห์|nonwoven\s*roll|scotch\s*brite\s*roll/i },
  { key: "mounted_flap_wheel", labelTh: "ล้อทราย", pattern: /ล้อทราย(?:\s*มีแกน)?|mounted\s*flap\s*wheel/i },
  { key: "flap_disc", labelTh: "จานทราย", pattern: /จานทราย(?:\s*ซ้อน)?|flap\s*disc/i },
  { key: "sanding_disc", labelTh: "กระดาษทรายกลม", pattern: /กระดาษทราย(?:\s*กลม|\s*หลังกาว|\s*สักหลาด)|(?:velcro|adhesive)\s*(?:sanding\s*)?disc/i },
  // Keep the same semantic anchor as PRODUCT_FAMILY_RULES; this is a hard gate.
  { key: "nonwoven_wheel", labelTh: "ล้อขัดใยสังเคราะห์", pattern: /(?:ล้อ|ลูก)\s*ขัด\s*ใย\s*สังเคราะห์|scotch\s*brite\s*wheel|nonwoven\s*wheel/i },
  { key: "hairline_wheel", labelTh: "ล้อขัดแฮร์ไลน์", pattern: /ล้อขัด.*แฮร์ไลน์|hairline\s*wheel/i },
  { key: "pva_disc", labelTh: "ใบขัดกระจก PVA", pattern: /ใบขัดกระจก|pva\s*(?:spongy\s*)?disc/i },
  { key: "rubber_expander", labelTh: "ลูกยาง", pattern: /ลูกยาง|rubber\s*expander/i },
];

function productTypeFor(text: string): string | null {
  return PRODUCT_TYPE_RULES.find((rule) => rule.pattern.test(text))?.key ?? null;
}

function productTypeLabel(productType: string | null): string | null {
  return PRODUCT_TYPE_RULES.find((rule) => rule.key === productType)?.labelTh ?? null;
}

function normalizedProductName(text: string): string {
  return text.toLowerCase()
    .replace(/\b(?:paco|mirka|jnac)\b/gi, " ")
    .replace(/\b(?:รุ่น|model|size|เบอร์|grit)\b/gi, " ")
    .replace(/#\s*\d+[a-z]*/gi, " ")
    .replace(/\b\d+(?:\.\d+)?\s*(?:mm|มม\.?|inch|นิ้ว)?(?:\s*[x×*]\s*\d+(?:\.\d+)?\s*(?:mm|มม\.?|inch|นิ้ว)?){0,2}\b/gi, " ")
    .replace(/\b[a-z]{1,4}\d+[a-z0-9-]*\b/gi, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ").trim();
}

function normalizedNameScore(a: string, b: string): number {
  const left = normalizedProductName(a);
  const right = normalizedProductName(b);
  if (!left || !right) return 0;
  if (left === right || left.includes(right) || right.includes(left)) return 1;
  const grams = (value: string) => {
    const compact = value.replace(/\s+/g, "");
    const out = new Set<string>();
    for (let i = 0; i < compact.length - 1; i++) out.add(compact.slice(i, i + 2));
    return out;
  };
  const aGrams = grams(left), bGrams = grams(right);
  if (aGrams.size === 0 || bGrams.size === 0) return 0;
  let common = 0;
  for (const gram of aGrams) if (bGrams.has(gram)) common++;
  return (2 * common) / (aGrams.size + bGrams.size);
}

type SafeProductMatch = {
  safe: boolean;
  requestedFamily: string | null;
  candidateFamily: string | null;
  requestedProductType: string | null;
  candidateProductType: string | null;
  nameScore: number;
  basis: "exact_sku" | "exact_model" | "same_family" | "same_product_type" | "name_score" | "rejected";
};

function evaluateProductMatch(query: string, product: Record<string, unknown>): SafeProductMatch {
  const candidateText = [
    product.sku,
    product.name_th,
    product.name_en,
    product.brand,
    product.barcode,
    ...(Array.isArray(product.tags) ? product.tags : []),
    ...(Array.isArray(product.feature_tags) ? product.feature_tags : []),
    (product.group as { name?: string } | null)?.name,
  ]
    .filter(Boolean).join(" ");
  const requestedFamily = productFamilyFor(query);
  // The Thai catalog title is the customer-facing classification. Some older
  // English titles (notably PS36 adhesive rows) still say "Velcro".
  const catalogTitle = String(product.name_th || product.name_en || candidateText);
  const candidateFamily = productFamilyFor(catalogTitle);
  const requestedProductType = productTypeFor(query);
  const candidateProductType = productTypeFor(catalogTitle);
  const sku = String(product.sku ?? "").trim();
  const exactSku = Boolean(sku) && query.toLowerCase().includes(sku.toLowerCase());
  const requestedModelCodes = extractModelCodes(query);
  const nameScore = normalizedNameScore(query, candidateText);
  if (exactSku) return {
    safe: true, requestedFamily, candidateFamily, requestedProductType, candidateProductType,
    nameScore: 1, basis: "exact_sku",
  };
  const exactModel = requestedModelCodes.length > 0 && hasExactModelCodeMatch(query, candidateText);
  // An explicit model is the first identity gate after an exact SKU. Reject a
  // neighbouring code (SA3310/SA332) immediately, then still require any
  // explicit family and product-type terms to agree with the catalog row.
  if (requestedModelCodes.length > 0 && !exactModel) {
    return { safe: false, requestedFamily, candidateFamily, requestedProductType, candidateProductType, nameScore, basis: "rejected" };
  }
  if (requestedFamily && requestedFamily !== candidateFamily) {
    return { safe: false, requestedFamily, candidateFamily, requestedProductType, candidateProductType, nameScore, basis: "rejected" };
  }
  if (requestedProductType && requestedProductType !== candidateProductType) {
    return { safe: false, requestedFamily, candidateFamily, requestedProductType, candidateProductType, nameScore, basis: "rejected" };
  }
  if (exactModel) return {
    safe: true, requestedFamily, candidateFamily, requestedProductType, candidateProductType,
    nameScore: 1, basis: "exact_model",
  };
  if (requestedFamily) return {
    safe: true, requestedFamily, candidateFamily, requestedProductType, candidateProductType,
    nameScore: Math.max(nameScore, 1), basis: "same_family",
  };
  if (requestedProductType) return {
    safe: true, requestedFamily, candidateFamily, requestedProductType, candidateProductType,
    nameScore: Math.max(nameScore, 1), basis: "same_product_type",
  };
  return nameScore >= 0.7
    ? { safe: true, requestedFamily, candidateFamily, requestedProductType, candidateProductType, nameScore, basis: "name_score" }
    : { safe: false, requestedFamily, candidateFamily, requestedProductType, candidateProductType, nameScore, basis: "rejected" };
}

function formatSafeProductForLLM(product: Record<string, unknown>, match: SafeProductMatch) {
  return {
    ...formatProductForLLM(product),
    product_family: match.candidateFamily,
    product_type: match.candidateProductType,
    safe_name_score: Number(match.nameScore.toFixed(3)),
    safe_match_basis: match.basis,
    safe_alternative: true,
  };
}

async function findProducts(admin: SupabaseClient, query: string) {
  const original = (query ?? "").trim();
  if (!original) return { products: [], note: "empty query" };

  // A complete catalogue SKU is an identity, not another AND-search token.
  // Resolve it before keyword rewriting, variant filters or similarity scores.
  const exactSkus = extractExplicitProductSkus(original);
  const bareIdentifier = /^[A-Z0-9][A-Z0-9._/-]{3,63}$/iu.test(original) && /\d/u.test(original) ? original : null;
  const requestedSku = exactSkus.length === 1 ? exactSkus[0] : exactSkus.length === 0 ? bareIdentifier : null;
  if (requestedSku) {
    const { data, error } = await admin.from("products")
      .select(`${PRODUCT_COLUMNS_CUSTOMER}, spec, inventory(quantity, reserved)`)
      .eq("sku", requestedSku).eq("status", "active").limit(2);
    if (error) return { products: [], error: error.message, requested_sku: requestedSku };
    if ((data ?? []).length > 1) return { products: [], error: "ambiguous exact SKU", requested_sku: requestedSku };
    if (exactSkus.length === 1 || (data ?? []).length > 0) return {
      products: (data ?? []).map((product) => formatProductForLLM(product as Record<string, unknown>)),
      selection_required: false, requested_sku: requestedSku, match_policy: "exact_sku_v1",
    };
  }

  const { rewritten, applied } = await rewriteWithKeywords(admin, original);
  const q = normalizeProductSearchQuery(normalizeGuidedProductTerm(rewritten));
  const requestedFamily = productFamilyFor(q);
  const requestedProductType = productFamilyLabel(requestedFamily) ?? productTypeLabel(productTypeFor(q));

  const identityQuery = productIdentitySearchText(q);
  const rawTokens = identityQuery.split(/\s+/).filter(Boolean).slice(0, 12);
  if (rawTokens.length === 0) return { products: [], note: "empty query" };
  const tokens = stripStopWords(rawTokens).slice(0, 8);

  // Scan lightweight product identity fields before fetching customer-facing
  // details. Variant clarification must consider the complete matching family,
  // not an arbitrary first 25 rows, otherwise a size or grit can disappear.
  let qb = admin.from("products")
    .select(PRODUCT_MATCH_COLUMNS, { count: "exact" })
    .eq("status", "active");
  for (const tok of tokens) {
    const pat = `%${escapeLike(tok)}%`;
    qb = qb.or(`sku.ilike.${pat},name_th.ilike.${pat},name_en.ilike.${pat},brand.ilike.${pat}`);
  }
  qb = qb.order("name_th", { ascending: true }).limit(MAX_PRODUCT_MATCH_SCAN);
  const { data, error, count: rawMatchCount } = await qb;
  if (error) return { error: error.message };

  let directMatches = ((data ?? []) as Record<string, unknown>[])
    .map((p) => ({ p, match: evaluateProductMatch(q, p) }))
    .filter(({ p, match }) => match.safe && matchesExplicitProductVariant(q, p));
  let hybridRescued = false;
  if (directMatches.length === 0) {
    try {
      const { data: hybridRows, error: hybridErr } = await admin.rpc("search_products_hybrid", {
        p_query: q,
        p_limit: 24,
      }) as { data: Array<{ product_id?: string; sku: string; available_stock?: number }> | null; error: { code?: string; message?: string } | null };
      if (!hybridErr && Array.isArray(hybridRows) && hybridRows.length > 0) {
        const hybridSkus = hybridRows.map((row) => String(row.sku ?? "")).filter(Boolean);
        if (hybridSkus.length > 0) {
          const { data: hydratedRows } = await admin.from("products")
            .select(PRODUCT_MATCH_COLUMNS)
            .eq("status", "active")
            .in("sku", hybridSkus);
          const safeHybrid = ((hydratedRows ?? []) as Record<string, unknown>[])
            .map((p) => ({ p, match: evaluateProductMatch(q, p) }))
            .filter(({ p, match }) => match.safe && matchesExplicitProductVariant(q, p));
          if (safeHybrid.length > 0) {
            directMatches = safeHybrid;
            hybridRescued = true;
          }
        }
      }
    } catch { /* hybrid RPC optional pre-migration */ }
  }
  const standaloneCodes = [...new Set(identityQuery.match(/\b\d{4,6}\b/gu) ?? [])];
  if (standaloneCodes.length > 0) {
    // A partial SKU hit is not evidence that a bare code names this product.
    directMatches = directMatches.filter(({ p }) => standaloneCodes.every((code) =>
      String(p.sku ?? "").trim() === code
      || [p.name_th, p.name_en].some((name) => new RegExp(`\\b${code}\\b`, "u")
        .test(String(name ?? "")))));
  }
  const requestedColor = /สี\s*(แดง|เขียว|น้ำเงิน|ดำ|ขาว|เหลือง|เทา|ชมพู|ส้ม)/iu.exec(q)?.[1] ?? "";
  let colorVerified = false;
  if (requestedColor && directMatches.length > 0 && directMatches.length <= 13) {
    const skus = directMatches.map(({ p }) => String(p.sku ?? "")).filter(Boolean);
    const { data: colorDetails, error: colorError } = await admin.from("products")
      .select("sku, name_th, name_en, description_th, description_en, tags, feature_tags")
      .eq("status", "active").in("sku", skus);
    if (colorError) return { error: colorError.message };
    const detailsBySku = new Map(((colorDetails ?? []) as Record<string, unknown>[])
      .map((row) => [String(row.sku ?? ""), row]));
    const colorPattern = new RegExp(`สี\\s*[:：]?\\s*${requestedColor}`, "iu");
    const colorMatches = directMatches.filter(({ p }) => {
      const detail = detailsBySku.get(String(p.sku ?? ""));
      return [detail?.name_th, detail?.name_en, detail?.description_th, detail?.description_en,
        ...(Array.isArray(detail?.tags) ? detail.tags : []),
        ...(Array.isArray(detail?.feature_tags) ? detail.feature_tags : [])]
        .some((value) => colorPattern.test(String(value ?? "")));
    });
    if (colorMatches.length > 0) {
      directMatches = colorMatches;
      colorVerified = true;
    }
  }

  if (directMatches.length > 0) {
    directMatches = directMatches.map((entry) => {
      const { p, match } = entry;
      const rank = scoreProductCandidate(q, p, match).score;
      return { ...entry, rank };
    }).sort((a, b) => b.rank - a.rank
      || String(a.p.name_th || a.p.name_en || "").localeCompare(String(b.p.name_th || b.p.name_en || ""), "th", { numeric: true }));
    let selection: ProductSelectionResult | null = buildProductSelection(q, directMatches.map(({ p }) => p));
    const catalogNames = [...new Set(directMatches.map(({ p }) => String(p.name_th || p.name_en || "").trim()).filter(Boolean))];
    const requestedGrit = productMatchFacets(q).grit.length > 0;
    const modelOptions = [...new Set(catalogNames.map((name) =>
      requestedGrit ? name : name.replace(/\s*#\s*\d{1,5}[A-Z]?\s*$/iu, "")))];
    const flapBackings = productTypeFor(q) === "flap_disc"
      ? ["หลังอ่อน", "หลังแข็ง"].filter((backing) => directMatches.some(({ p }) =>
        productMatchFacets(String(p.name_th || p.name_en || "")).backing.includes(backing)))
      : [];
    const catalogSizes = [...new Set(directMatches.flatMap(({ p }) =>
      productMatchFacets(String(p.name_th || p.name_en || "")).size))];
    const oneSize = catalogSizes.length === 1 ? catalogSizes[0].replace("นิ้ว", " นิ้ว") : "";
    if (flapBackings.length > 1 && !productMatchFacets(q).backing.some((value) => flapBackings.includes(value))
      && (rawMatchCount ?? directMatches.length) <= MAX_PRODUCT_MATCH_SCAN) {
      const options = flapBackings.map((backing) => `จานทราย${backing}${oneSize ? ` ${oneSize}` : ""}`);
      selection = {
        selection_required: true,
        missing_fields: ["backing"],
        available_values: { backing: flapBackings },
        clarification_question_th: `มีจานทราย${oneSize ? `ขนาด ${oneSize}` : ""}ในระบบค่ะ เลือกแบบที่ต้องการได้เลย\n${options.map((name, i) => `${i + 1}. ${name}`).join("\n")}`,
        clarification_question_en: `I found flap discs${oneSize ? ` in ${oneSize}` : ""}. Which backing would you like?\n${options.map((name, i) => `${i + 1}. ${name}`).join("\n")}`,
      };
    } else if (requestedColor && !colorVerified && directMatches.length <= 13) {
      const options = catalogNames.sort((a, b) => a.localeCompare(b, "th", { numeric: true }));
      selection = {
        selection_required: true,
        missing_fields: ["color_confirmation"],
        clarification_question_th: `พบรายการที่สเปกใกล้เคียงค่ะ แต่ข้อมูลสินค้าในระบบไม่ได้ระบุสี${requestedColor} กรุณายืนยันว่ารายการนี้ตรงกับที่ต้องการไหมคะ\n${options.map((name, i) => `${i + 1}. ${name}`).join("\n")}`,
        clarification_question_en: `I found this specification, but the catalog does not confirm the requested color. Please confirm the item:\n${options.map((name, i) => `${i + 1}. ${name}`).join("\n")}`,
      };
    } else if (extractModelCodes(q).length === 0 && modelOptions.length > 1 && modelOptions.length <= 30
      && (rawMatchCount ?? directMatches.length) <= MAX_PRODUCT_MATCH_SCAN) {
      const options = modelOptions;
      selection = {
        selection_required: true,
        missing_fields: ["model"],
        available_values: { model: options },
        clarification_question_th: `มีสินค้าในระบบให้เลือกค่ะ เลือกรุ่นที่สนใจได้เลย\n${options.map((name, i) => `${i + 1}. ${name}`).join("\n")}`,
        clarification_question_en: `I found these catalog models. Which one would you like?\n${options.map((name, i) => `${i + 1}. ${name}`).join("\n")}`,
      };
    } else if (modelOptions.length === 1 && selection?.missing_fields?.includes("grit")
      && catalogNames.length <= 99 && (rawMatchCount ?? directMatches.length) <= MAX_PRODUCT_MATCH_SCAN) {
      const stockByName = new Map<string, number>();
      const factoryCheckByName = new Map<string, boolean>();
      try {
        const matchSkus = directMatches.map(({ p }) => String(p.sku ?? "")).filter(Boolean);
        if (matchSkus.length > 0) {
          const { data: invRows } = await admin.from("products")
            .select("sku, spec, inventory(quantity, reserved)")
            .eq("status", "active")
            .in("sku", matchSkus);
          const stockBySku = new Map<string, number>();
          const factoryCheckBySku = new Map<string, boolean>();
          for (const row of (invRows ?? []) as Array<Record<string, unknown>>) {
            const skuKey = String(row.sku ?? "");
            if (isFactoryCheckProduct(row)) factoryCheckBySku.set(skuKey, true);
            if (Array.isArray(row.inventory)) {
              const avail = computeAvailableStock(row);
              if (avail != null) stockBySku.set(skuKey, avail);
            }
          }
          for (const { p } of directMatches) {
            const name = String(p.name_th || p.name_en || "").trim();
            const skuKey = String(p.sku ?? "");
            const avail = stockBySku.get(skuKey);
            if (name && avail != null) stockByName.set(name, Math.max(stockByName.get(name) ?? 0, avail));
            if (name && (factoryCheckBySku.get(skuKey) || isFactoryCheckProduct(p))) {
              factoryCheckByName.set(name, true);
            }
          }
        }
      } catch { /* fallback cleanly when inventory join is mocked/unavailable */ }
      const hasKnownStock = stockByName.size > 0;
      const options = [...catalogNames].sort((a, b) => {
        if (hasKnownStock) {
          const aIn = (stockByName.get(a) ?? 0) > 0 ? 0 : 1;
          const bIn = (stockByName.get(b) ?? 0) > 0 ? 0 : 1;
          if (aIn !== bIn) return aIn - bIn;
        }
        const aGrit = Number(/#\s*(\d+)/u.exec(a)?.[1] ?? 0);
        const bGrit = Number(/#\s*(\d+)/u.exec(b)?.[1] ?? 0);
        return aGrit - bGrit || a.localeCompare(b, "th", { numeric: true });
      });
      const displayOptions = options.map((name) =>
        hasKnownStock && (stockByName.get(name) ?? 0) === 0
          ? `${name} · ${factoryCheckByName.get(name) ? "สินค้าเช็คโรงงาน" : "สินค้าสั่งผลิต"}`
          : name
      );
      const noMatchNum = displayOptions.length > 5 ? 7 : displayOptions.length + 1;
      const numberedOptions = displayOptions.map((name, i) => `${i + 1}. ${name}`).join("\n");
      const questionTh = `พบ ${modelOptions[0]} ค่ะ เลือกเบอร์ที่ต้องการได้เลย (หากต้องการเบอร์อื่น กดข้อ ${noMatchNum} แล้วพิมพ์ระบุขนาดหรือเบอร์ที่ต้องการได้เลยค่ะ)\n${numberedOptions}`;
      const questionEn = `I found ${modelOptions[0]}. Choose a grit (or select the last option and type your exact size/grit):\n${numberedOptions}`;
      if (questionTh.length <= 5_000 && questionEn.length <= 5_000) {
        selection = {
          ...selection,
          missing_fields: ["grit"],
          clarification_question_th: questionTh,
          clarification_question_en: questionEn,
        };
      }
    }
    if (selection?.selection_required && !/^\s*1\.\s+/mu.test(selection.clarification_question_th ?? "")
      && catalogNames.length > 0) {
      const examples = catalogNames.slice(0, 25);
      const noMatchNum = examples.length > 5 ? 7 : examples.length + 1;
      selection = {
        ...selection,
        clarification_question_th: `ตัวอย่างสินค้าที่มีในระบบค่ะ เลือกรายการที่ตรงได้เลย หรือกดข้อ ${noMatchNum} แล้วพิมพ์ระบุ${selection.clarification_question_th.replace(/^สินค้านี้มีหลายตัวเลือกค่ะ\s*/u, "").replace(/คะ\s*$/u, "")}เพิ่มเติมนะคะ\n${examples.map((name, i) => `${i + 1}. ${name}`).join("\n")}`,
        clarification_question_en: `Here are catalog examples. Choose one, or tell me the missing variant details:\n${examples.map((name, i) => `${i + 1}. ${name}`).join("\n")}`,
      };
    }
    if (!selection && directMatches.length > 1) {
      const names = directMatches.map(({ p }) => String(p.name_th || p.name_en || "").trim());
      const counts = new Map<string, number>();
      for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
      const options = directMatches.slice(0, 20).map(({ p }, index) =>
        (counts.get(names[index]) ?? 0) > 1
          ? `${names[index]} (SKU ${p.sku})` : names[index]);
      const partial = directMatches.length > 20 || (rawMatchCount ?? 0) > MAX_PRODUCT_MATCH_SCAN;
      const choice = {
        candidate_intro_th: `พบสินค้าในระบบหลายรายการที่ตรงกับคำค้นค่ะ กรุณาเลือกรายการที่ต้องการ${partial ? " รายการนี้เป็นส่วนหนึ่งของผลค้นหา หากยังไม่ตรงแจ้งสเปกเพิ่มได้ค่ะ" : ""}`,
        candidate_intro_en: "I found several catalog items. Please select the intended product.",
        candidate_options: options,
      };
      selection = {
        ...choice, selection_required: true, confirmation_required: true,
        missing_fields: ["product_confirmation"],
        clarification_question_th: pagedCatalogCandidateQuestion(choice, "th"),
        clarification_question_en: pagedCatalogCandidateQuestion(choice, "en"),
      };
    }
    const selectedMatches = directMatches.slice(
      0,
      selection ? MAX_PRODUCTS_DURING_SELECTION : MAX_PRODUCTS_IN_TOOL_RESULT,
    );
    const selectedSkus = selectedMatches.map(({ p }) => String(p.sku ?? "")).filter(Boolean);
    const { data: detailedRows, error: detailsError } = await admin.from("products")
      .select(`${PRODUCT_COLUMNS_CUSTOMER}, spec, category:categories(name_th, name_en), group:product_groups(name), inventory(quantity, reserved, reorder_level)`)
      .eq("status", "active")
      .in("sku", selectedSkus);
    if (detailsError) return { error: detailsError.message };
    const detailsBySku = new Map(
      ((detailedRows ?? []) as Record<string, unknown>[]).map((product) => [String(product.sku ?? ""), product]),
    );
    return {
      query: q, original_query: original !== q ? original : undefined,
      synonym_rewrites: applied.length > 0 ? applied : undefined,
      hybrid_rescued: hybridRescued || undefined,
      tokens,
      stripped: rawTokens.length !== tokens.length ? rawTokens.filter((t) => !tokens.includes(t)) : [],
      requested_product_family: requestedFamily,
      requested_product_type: requestedProductType,
      count: directMatches.length,
      match_scan_complete: (rawMatchCount ?? directMatches.length) <= MAX_PRODUCT_MATCH_SCAN,
      ...(selection ?? {}),
      products: selectedMatches.map(({ p, match }) => ({
        ...formatSafeProductForLLM(detailsBySku.get(String(p.sku ?? "")) ?? p, match),
        ...(colorVerified ? { verified_color: requestedColor } : {}),
      })),
    };
  }

  // A standalone numeric code may be a customer-supplied model (for example
  // 7447) that the catalog title does not confirm. Retrieve by the remaining
  // exact product facets, but require the customer to confirm the difference.
  // Color needs its separate detail verification above, so do not relax it here.
  const requestedFacets = productMatchFacets(q);
  if (standaloneCodes.length === 1 && requestedProductType && !requestedColor
    && requestedFacets.size.length > 0 && requestedFacets.grit.length > 0) {
    const code = standaloneCodes[0];
    const relaxedQuery = q.replace(new RegExp(`\\b${code}\\b`, "u"), " ").replace(/\s+/gu, " ").trim();
    const relaxedTokens = stripStopWords(productIdentitySearchText(relaxedQuery).split(/\s+/u)
      .filter(Boolean).slice(0, 12)).slice(0, 8);
    if (relaxedTokens.length > 0) {
      let retry = admin.from("products")
        .select(PRODUCT_MATCH_COLUMNS, { count: "exact" }).eq("status", "active");
      for (const token of relaxedTokens) {
        const pat = `%${escapeLike(token)}%`;
        retry = retry.or(`sku.ilike.${pat},name_th.ilike.${pat},name_en.ilike.${pat},brand.ilike.${pat}`);
      }
      const { data: rows, error: retryError, count: retryCount } = await retry
        .order("name_th", { ascending: true }).limit(MAX_PRODUCT_MATCH_SCAN);
      const candidates = ((rows ?? []) as Record<string, unknown>[])
        .filter((product) => evaluateProductMatch(relaxedQuery, product).safe
          && matchesExplicitProductVariant(relaxedQuery, product));
      if (!retryError && candidates.length > 0 && candidates.length <= 10
        && (retryCount ?? candidates.length) <= MAX_PRODUCT_MATCH_SCAN) {
        const options = candidates.map((product, index) =>
          `${index + 1}. ${String(product.name_th || product.name_en || "").trim()}`).join("\n");
        return {
          query: q, original_query: original !== q ? original : undefined,
          tokens, requested_product_family: requestedFamily, requested_product_type: requestedProductType,
          count: 0, products: [], selection_required: true, confirmation_required: true,
          match_policy: "exact_facets_unverified_code_v1", unverified_code: code,
          missing_fields: ["product_code_confirmation"],
          clarification_question_th: `พบสินค้าที่ชนิด ขนาด และเบอร์ตรงกับที่แจ้งค่ะ แต่ข้อมูลสินค้าในระบบยังไม่ยืนยันรหัส ${code} กรุณาเลือกยืนยันรายการก่อนทำใบเสนอราคา\n${options}`,
          clarification_question_en: `I found the requested product type, size and grit, but the catalog does not confirm code ${code}. Please confirm the item before a quotation:\n${options}`,
          clarification_candidates: candidates.map((product) => ({
            sku: product.sku, name_th: product.name_th, name_en: product.name_en,
            confirmation_required: true, safe_alternative: true,
          })),
        };
      }
    }
  }

  const modelRoot = productModelSearchRoot(q);
  if (PRODUCT_SCORE_SUGGESTIONS_ENABLED && modelRoot) {
    // A shared model root is retrieval evidence. Any offered suffix variant
    // still requires confirmation and must agree with the requested facets.
    const modelPattern = modelRoot.replace(/^([A-Z]+)(\d+)$/, "$1%$2");
    const { data: rows, error: candidateError } = await admin.from("products")
      .select(PRODUCT_MATCH_COLUMNS).eq("status", "active")
      .or(`name_th.ilike.%${modelPattern}%,name_en.ilike.%${modelPattern}%`)
      .order("sku", { ascending: true }).limit(MAX_PRODUCT_MATCH_SCAN);
    const candidates = (candidateError ? [] : rows ?? []) as Record<string, unknown>[];
    const compatible = candidates.filter((product) => matchesExplicitProductVariant(q, product)
      && (!requestedColor || String(product.name_th || product.name_en || "").includes(`สี${requestedColor}`)));
    const scored = buildScoredProductSelection(q, compatible.map((product) => {
      const candidateText = [product.name_th, product.name_en, (product.group as { name?: string } | null)?.name].filter(Boolean).join(" ");
      return { product, match: scoreProductCandidate(q, product, {
        requestedFamily, candidateFamily: productFamilyFor(String(product.name_th || product.name_en || candidateText)),
        requestedProductType: productTypeFor(q), candidateProductType: productTypeFor(String(product.name_th || product.name_en || candidateText)),
      }) };
    }));
    if (scored) return { ...scored, original_query: original, synonym_rewrites: applied };
  }

  // Search meaningful words in any order, then offer catalog choices for the
  // customer to confirm. A candidate is never an identified/priced product.
  if (PRODUCT_CATALOG_DISCOVERY_ENABLED) {
    const words = [...new Intl.Segmenter("th", { granularity: "word" }).segment(identityQuery)]
      .filter((part) => part.isWordLike).map((part) => part.segment.trim())
      .filter((part) => [...part].length >= 3 && !STOPWORDS.has(part.toLowerCase()));
    const thaiWords = words.filter((word) => /[ก-๙]/u.test(word));
    const terms = [...new Set((thaiWords.length ? thaiWords : words).slice(0, 6))];
    if (terms.length > 0 && (requestedFamily || productTypeFor(q)
      || normalizedProductName(q).replace(/\s+/gu, "").length >= 5)) {
      let scan = admin.from("products")
        .select(PRODUCT_MATCH_COLUMNS, { count: "exact" }).eq("status", "active");
      for (const term of terms) {
        const pat = `%${escapeLike(term)}%`;
        scan = scan.or(`name_th.ilike.${pat},name_en.ilike.${pat}`);
      }
      const { data: wordRows, error: wordError, count: wordCount } = await scan
        .order("name_th", { ascending: true }).limit(MAX_PRODUCT_MATCH_SCAN);
      const pool = new Map<string, Record<string, unknown>>();
      if (!wordError) for (const product of (wordRows ?? []) as Record<string, unknown>[]) {
        pool.set(String(product.sku ?? ""), product);
      }
      let scanComplete = !wordError && (wordCount ?? 0) <= MAX_PRODUCT_MATCH_SCAN;
      // One conversational word can be absent from every catalog title. Try
      // the known product form first, then any meaningful word if needed.
      if (pool.size < 10) {
        const anchor = productFamilyLabel(requestedFamily) ?? productTypeLabel(productTypeFor(q));
        if (anchor) {
          const pat = `%${escapeLike(anchor)}%`;
          const { data: anchorRows, count: anchorCount, error: anchorError } = await admin.from("products")
            .select(PRODUCT_MATCH_COLUMNS, { count: "exact" }).eq("status", "active")
            .or(`name_th.ilike.${pat},name_en.ilike.${pat}`)
            .order("name_th", { ascending: true }).limit(MAX_PRODUCT_MATCH_SCAN);
          scanComplete = scanComplete && !anchorError && (anchorCount ?? 0) <= MAX_PRODUCT_MATCH_SCAN;
          if (!anchorError) for (const product of (anchorRows ?? []) as Record<string, unknown>[]) {
            pool.set(String(product.sku ?? ""), product);
          }
        }
      }
      if (pool.size === 0 && terms.length > 1) {
        const alternatives = terms.flatMap((term) => {
          const pat = `%${escapeLike(term)}%`;
          return [`name_th.ilike.${pat}`, `name_en.ilike.${pat}`];
        }).join(",");
        const { data: broadRows, count: broadCount, error: broadError } = await admin.from("products")
          .select(PRODUCT_MATCH_COLUMNS, { count: "exact" }).eq("status", "active")
          .or(alternatives).order("name_th", { ascending: true }).limit(MAX_PRODUCT_MATCH_SCAN);
        scanComplete = scanComplete && !broadError && (broadCount ?? 0) <= MAX_PRODUCT_MATCH_SCAN;
        if (!broadError) for (const product of (broadRows ?? []) as Record<string, unknown>[]) {
          pool.set(String(product.sku ?? ""), product);
        }
      }
      // A misspelling can defeat the word scan; the existing trigram index
      // supplies another bounded, read-only candidate source.
      if (pool.size === 0) {
        let fuzzySkus: string[] = [];
        try {
          const { data: hybrid } = await admin.rpc("search_products_hybrid", {
            p_query: identityQuery, p_limit: 40,
          }) as { data: Array<{ sku: string }> | null };
          fuzzySkus = (hybrid ?? []).map((row) => row.sku).filter(Boolean);
        } catch { /* fallback to search_products_fuzzy */ }
        if (fuzzySkus.length === 0) {
          const { data: fuzzy } = await admin.rpc("search_products_fuzzy", {
            p_query: identityQuery, p_limit: 80, p_threshold: 0.12,
          });
          fuzzySkus = (fuzzy ?? []).map((row: { sku: string }) => row.sku).filter(Boolean);
        }
        scanComplete = false;
        if (fuzzySkus.length > 0) {
          const { data: fuzzyRows } = await admin.from("products").select(PRODUCT_MATCH_COLUMNS)
            .eq("status", "active").in("sku", fuzzySkus);
          for (const product of (fuzzyRows ?? []) as Record<string, unknown>[]) {
            pool.set(String(product.sku ?? ""), product);
          }
          if (pool.size > 0) hybridRescued = true;
        }
      }
      const requestedType = productTypeFor(q);
      const canRelaxCode = standaloneCodes.length === 0 || Boolean(requestedType
        && requestedFacets.size.length && requestedFacets.grit.length);
      const ranked = canRelaxCode ? [...pool.values()].map((product) => {
        const name = String(product.name_th || product.name_en || "");
        const candidateFamily = productFamilyFor(name);
        const candidateType = productTypeFor(name);
        const match = scoreProductCandidate(q, product, {
          requestedFamily, candidateFamily, requestedProductType: requestedType,
          candidateProductType: candidateType,
        });
        return { product, name, match, nameScore: normalizedNameScore(q, name),
          candidateFamily, candidateType };
      }).filter(({ product, match, nameScore, candidateFamily, candidateType }) =>
        matchesExplicitProductVariant(q, product)
        && (!requestedFamily || candidateFamily === requestedFamily)
        && (!requestedType || candidateType === requestedType)
        && (requestedFamily || requestedType || nameScore >= 0.65)
        && match.conflicts.every((conflict) => conflict === "brand" || conflict === "model")
        && (!match.conflicts.some((conflict) => conflict === "brand" || conflict === "model")
          || Boolean((requestedType || nameScore >= 0.65)
            && requestedFacets.size.length && requestedFacets.grit.length))
        && (!requestedColor || String(product.name_th || product.name_en || "")
          .includes(`สี${requestedColor}`)))
        .sort((a, b) => (b.match.score + b.nameScore * 20)
          - (a.match.score + a.nameScore * 20)
          || a.name.localeCompare(b.name, "th", { numeric: true })) : [];
      if (ranked.length > 0) {
        const groupByModel = requestedFacets.grit.length === 0;
        const fullNameCounts = new Map<string, number>();
        for (const { name } of ranked) fullNameCounts.set(name, (fullNameCounts.get(name) ?? 0) + 1);
        const seen = new Set<string>();
        const choices = ranked.filter(({ product, name }) => {
          const key = (fullNameCounts.get(name) ?? 0) > 1 ? String(product.sku ?? "")
            : groupByModel ? name.replace(/\s*#\s*\d{1,5}[A-Z]?\s*$/iu, "")
            : String(product.sku ?? "");
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, 20);
        const baseNames = choices.map(({ name }) => groupByModel
          ? name.replace(/\s*#\s*\d{1,5}[A-Z]?\s*$/iu, "").trim() : name.trim());
        const names = choices.map(({ product }, index) => baseNames.filter((name) => name === baseNames[index]).length > 1
          ? `${baseNames[index]} (SKU ${product.sku})` : baseNames[index]);
        const requestedModels = extractModelCodes(q);
        const differsModel = choices.some(({ match }) => match.conflicts.includes("model")
          || match.model_relation === "suffix_unconfirmed");
        const differsBrand = choices.some(({ match }) => match.conflicts.includes("brand"));
        const offeredModels = [...new Set(choices.flatMap(({ name }) => extractModelCodes(name)))];
        const offeredBrands = [...new Set(choices.map(({ product }) => String(product.brand ?? "").trim())
          .filter(Boolean))];
        const differencesTh = [
          differsModel && requestedModels.length
            ? `รุ่นที่แจ้ง ${requestedModels.join(", ")} ต่างจากรุ่นในระบบ${offeredModels.length ? ` (${offeredModels.slice(0, 4).join(", ")})` : ""}` : "",
          differsBrand ? `แบรนด์ในตัวเลือกต่างจากที่แจ้ง${offeredBrands.length ? ` (ในระบบ: ${offeredBrands.slice(0, 4).join(", ")})` : ""}` : "",
          standaloneCodes.length ? `รหัส ${standaloneCodes.join(", ")} ยังไม่ยืนยันจากชื่อสินค้า` : "",
        ].filter(Boolean).join("; ");
        const incomplete = !scanComplete || seen.size > 20;
        const introTh = `พบสินค้าในระบบที่คำสำคัญและสเปกใกล้กับที่แจ้งค่ะ${differencesTh ? ` ${differencesTh}ค่ะ` : ""} กรุณาเลือกชื่อสินค้าที่ตรงกับความต้องการก่อนนะคะ${incomplete ? " รายการนี้เป็นส่วนหนึ่งของผลค้นหา หากยังไม่ตรงแจ้งสเปกเพิ่มได้ค่ะ" : ""}`;
        const introEn = `I found catalog products with similar words and specifications.${differsModel || differsBrand || standaloneCodes.length ? " The requested model, brand or code may differ; please check the names." : ""} Please choose the intended product.`;
        const result = {
          query: q, original_query: original !== q ? original : undefined,
          synonym_rewrites: applied.length ? applied : undefined,
          requested_product_family: requestedFamily, requested_product_type: requestedProductType,
          count: 0, products: [], selection_required: true, confirmation_required: true,
          match_policy: "catalog_keyword_confirmation_v1",
          match_scan_complete: !incomplete,
          missing_fields: ["product_confirmation"],
          candidate_intro_th: introTh, candidate_intro_en: introEn,
          candidate_options: names,
          clarification_candidates: choices.slice(0, 10).map(({ product, match }) => ({
            sku: product.sku, name_th: product.name_th, name_en: product.name_en,
            brand: product.brand, match_score: match.score,
            differences: match.conflicts.filter((value) => value === "model" || value === "brand"),
            confirmation_required: true, safe_alternative: true,
          })),
        };
        return {
          ...result,
          clarification_question_th: pagedCatalogCandidateQuestion(result, "th"),
          clarification_question_en: pagedCatalogCandidateQuestion(result, "en"),
        };
      }
    }
  }

  // Keep the legacy name lookup available when the model fallback is disabled.
  if (!PRODUCT_SCORE_SUGGESTIONS_ENABLED) try {
    const { data: fuzzy } = await admin.rpc("search_products_fuzzy", {
      p_query: q, p_limit: 3, p_threshold: 0.2,
    }) as { data: Array<{ product_id: string; sku: string; name_th: string; name_en: string; sim: number }> | null };
    const safeFuzzy = (fuzzy ?? [])
      .map((p) => ({ p: p as unknown as Record<string, unknown>, match: evaluateProductMatch(q, p as unknown as Record<string, unknown>) }))
      .filter(({ p, match }) => match.safe && matchesExplicitProductVariant(q, p));
    if (safeFuzzy.length > 0) {
      return {
        query: q, original_query: original !== q ? original : undefined,
        synonym_rewrites: applied.length > 0 ? applied : undefined,
        tokens, requested_product_family: requestedFamily, requested_product_type: requestedProductType, count: 0, products: [],
        clarification_candidates: safeFuzzy.map(({ p, match }) => ({
          sku: p.sku, name_th: p.name_th, name_en: p.name_en ?? null,
          product_family: match.candidateFamily,
          product_type: match.candidateProductType,
          safe_name_score: Number(match.nameScore.toFixed(3)),
          safe_match_basis: match.basis,
          safe_alternative: true,
        })),
        note: "เสนอได้เฉพาะรายการที่ tool ระบุ safe_alternative=true เท่านั้น: ชนิดสินค้าต้องตรงกัน หรือชื่อที่ normalize แล้วตรงตั้งแต่ 70% ขึ้นไป. ห้ามเสนอสินค้าคนละชนิดเด็ดขาด; ถ้าไม่มีตัวเลือกที่ปลอดภัย ให้ส่งเรื่องตรวจสอบจัดหา/สั่งผลิตแทน",
      };
    }
  } catch (_e) { /* fuzzy unavailable */ }

  return {
    query: q, original_query: original !== q ? original : undefined,
    synonym_rewrites: applied.length > 0 ? applied : undefined,
    tokens,
    stripped: rawTokens.length !== tokens.length ? rawTokens.filter((t) => !tokens.includes(t)) : [],
    requested_product_family: requestedFamily, requested_product_type: requestedProductType, count: 0, products: [],
    note: `ยังไม่พบรายการในแค็ตตาล็อกที่ชนิดและสเปกไม่ขัดกับที่ระบุ${requestedProductType ? ` สำหรับ${requestedProductType}` : ""} — ให้ส่งเรื่องตรวจสอบจัดหา/สั่งผลิตแทน`,
  };
}

async function getProductDetail(admin: SupabaseClient, sku: string) {
  const s = (sku ?? "").trim();
  if (!s) return { error: "empty sku" };
  const { data, error } = await admin.from("products")
    .select(`${PRODUCT_COLUMNS_CUSTOMER}, description_th, description_en, spec, is_featured, category:categories(name_th, name_en), group:product_groups(name, description), inventory(quantity, reserved, reorder_level, shelf, row_no)`)
    .eq("sku", s)
    .eq("status", "active")
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: `SKU '${s}' not found` };
  return formatProductForLLM(data as Record<string, unknown>, true);
}

type ToolResultMeta = {
  disposition?: string;
  selection_required?: boolean;
  missing_fields?: string[];
  selected_skus?: string[];
  read_only_suppressed?: boolean;
  price_source?: string;
  personalized_allowed?: boolean;
  reason?: string;
};

type DispatchedToolResult = {
  response: unknown;
  resultMeta?: ToolResultMeta;
  specialDiscount?: { percent: number | null; hasSpecialPrice: boolean } | null;
};

const toolResponse = (response: unknown, resultMeta?: ToolResultMeta): DispatchedToolResult => ({
  response,
  ...(resultMeta ? { resultMeta } : {}),
});

async function getExactPrice(
  admin: SupabaseClient,
  args: Record<string, unknown>,
  conversationId: string | null,
): Promise<DispatchedToolResult> {
  const request = normalizeExactPriceRequest(args.sku, args.qty);
  if (!request.ok) {
    return toolResponse({
      ok: false,
      exact_match: false,
      reason: request.reason,
      message: "ต้องระบุ SKU ที่ค้นพบแล้วและจำนวนเต็มที่มากกว่า 0 ก่อนตรวจราคา",
    }, { reason: request.reason });
  }

  const { data, error } = await admin.rpc("resolve_bot_quote_prices", {
    p_conversation_id: conversationId,
    p_items: [{ sku: request.sku, qty: request.quantity }],
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  const safe = customerSafePriceResult(row, request.sku, request.quantity);
  const res = toolResponse(safe.response, safe.meta);
  res.specialDiscount = safe.response.ok ? extractSpecialDiscountInfo(row) : null;
  return res;
}

async function listProductGroups(admin: SupabaseClient) {
  const { data, error } = await admin.from("product_groups").select(`name, description, products(sku)`).order("name", { ascending: true });
  if (error) return { error: error.message };
  return { groups: (data ?? []).map((g: Record<string, unknown>) => ({ name: g.name, description: g.description, member_count: (g.products as unknown[] | null)?.length ?? 0 })) };
}

async function getGroupMembers(admin: SupabaseClient, groupName: string) {
  const n = (groupName ?? "").trim();
  if (!n) return { error: "empty group_name" };
  const pat = `%${escapeLike(n)}%`;
  const { data: groups, error: gErr } = await admin.from("product_groups").select("id, name, description").ilike("name", pat).limit(3);
  if (gErr) return { error: gErr.message };
  if (!groups || groups.length === 0) return { error: `Group '${n}' not found` };
  const exact = groups.find((g: Record<string, unknown>) => g.name === n);
  const target = exact ?? groups[0];
  const targetId = (target as Record<string, unknown>).id as string;
  const { data: members, error: mErr } = await admin.from("products").select(`${PRODUCT_COLUMNS_CUSTOMER}, spec, category:categories(name_th, name_en), inventory(quantity, reserved)`).eq("group_id", targetId).eq("status", "active").order("name_th", { ascending: true });
  if (mErr) return { error: mErr.message };
  return { group: { name: target.name, description: target.description }, member_count: (members ?? []).length, members: (members ?? []).map((p: Record<string, unknown>) => formatProductForLLM(p)) };
}

async function listCategories(admin: SupabaseClient) {
  const { data, error } = await admin.from("categories").select("name_th, name_en, slug").eq("is_active", true).order("sort_order", { ascending: true });
  if (error) return { error: error.message };
  return { categories: data ?? [] };
}

function formatProductForLLM(p: Record<string, unknown>, detail = false) {
  const stock = computeAvailableStock(p);
  const factoryCheck = isFactoryCheckProduct(p);
  const imgs = Array.isArray(p.images) ? (p.images as string[]) : [];
  const base = {
    sku: p.sku, name_th: p.name_th, name_en: p.name_en, brand: p.brand,
    category: (p.category as { name_th?: string } | null)?.name_th ?? null,
    group: (p.group as { name?: string } | null)?.name ?? null,
    unit: p.unit, stock, in_stock: stock == null ? null : stock > 0, status: p.status,
    ...(factoryCheck ? { is_supplier_item: true } : {}),
    ...(stock === 0 ? { stock_status: zeroStockStatusLabel(p, "th") } : {}),
    min_order_qty: Math.max(1, Number(p.min_order_qty ?? 1)),
    price_lookup_required: true,
    image_thumb: imgs.length > 0 ? imgs[0] : null,
  };
  if (!detail) return base;
  return { ...base, description_th: p.description_th, description_en: p.description_en, spec: p.spec, weight_kg: p.weight_kg, barcode: p.barcode, feature_tags: p.feature_tags, tags: p.tags, is_featured: p.is_featured, images: imgs };
}

async function dispatchTool(
  admin: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
  send: (event: Record<string, unknown>) => void,
  channel: string,
  conversationId: string | null,
  userQuery: string,
  hasImages: boolean,
  history: Array<{ role: string; content: string }>,
  trustedQuoteHistory: boolean,
): Promise<DispatchedToolResult> {
  try {
    switch (name) {
      case "find_products": {
        const requestedSkus = extractExplicitProductSkus(userQuery);
        const lookupQuery = requestedSkus.length === 1 ? `SKU ${requestedSkus[0]}` : String(args.query ?? "");
        const result = await findProducts(admin, lookupQuery);
        if (result && typeof result === "object" && "clarification_candidates" in result) {
          const candidates = (result as Record<string, unknown>).clarification_candidates;
          if (Array.isArray(candidates) && candidates.length > 0) {
            send({ type: "clarification", candidates });
          }
        }
        return toolResponse(result);
      }
      case "get_product_detail":  return toolResponse(await getProductDetail(admin, String(args.sku ?? "")));
      case "get_exact_price":     return await getExactPrice(admin, args, conversationId);
      case "list_product_groups": return toolResponse(await listProductGroups(admin));
      case "get_group_members":   return toolResponse(await getGroupMembers(admin, String(args.group_name ?? "")));
      case "list_categories":     return toolResponse(await listCategories(admin));
      case "capture_lead":        return toolResponse(await captureLead(admin, args, channel, conversationId));
      case "link_quote_customer": return toolResponse(await linkQuoteCustomer(admin, args, conversationId));
      case "request_quote":       return toolResponse(await requestQuote(admin, args, channel, conversationId, userQuery, hasImages, history, trustedQuoteHistory));
      default: return toolResponse({ error: `Unknown tool: ${name}` });
    }
  } catch (e) { return toolResponse({ error: (e as Error).message ?? String(e) }); }
}

function compactToolResultForModel(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.slice(0, 1_200);
  if (!value || typeof value !== "object") return value;
  if (depth >= 4) return "[truncated]";
  if (Array.isArray(value)) {
    return value.slice(0, 8).map((item) => compactToolResultForModel(item, depth + 1));
  }
  const compact: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 30)) {
    if (key === "special_discount") continue;
    compact[key] = compactToolResultForModel(item, depth + 1);
  }
  return compact;
}

const cleanStr = (v: unknown) => { const t = (v == null ? "" : String(v)).trim(); return t || null; };

async function getQuoteCustomerState(admin: SupabaseClient, conversationId: string | null): Promise<{
  ready: boolean; recentlyLinked: boolean;
}> {
  if (!conversationId) return { ready: false, recentlyLinked: false };
  const { data: conversation, error: conversationError } = await admin
    .from("chat_conversations").select("customer_id, metadata").eq("id", conversationId).maybeSingle();
  if (conversationError) throw conversationError;
  const customerId = (conversation as { customer_id?: string | null } | null)?.customer_id;
  if (!customerId) return { ready: false, recentlyLinked: false };
  const { data: customer, error: customerError } = await admin
    .from("customers").select("tax_id").eq("id", customerId).maybeSingle();
  if (customerError) throw customerError;
  const taxId = String((customer as { tax_id?: string | null } | null)?.tax_id ?? "").replace(/\D/g, "");
  const metadata = ((conversation as { metadata?: Record<string, unknown> | null } | null)?.metadata ?? {});
  const linkedAt = Date.parse(String(metadata.quote_customer_linked_at ?? ""));
  return { ready: taxId.length === 13, recentlyLinked: Number.isFinite(linkedAt) && Date.now() - linkedAt < 2 * 60_000 };
}

async function linkQuoteCustomer(admin: SupabaseClient, args: Record<string, unknown>, conversationId: string | null): Promise<unknown> {
  if (!conversationId) return { ok: false, linked: false, reason: "conversation_required" };
  const taxId = String(args.tax_id ?? "").replace(/\D/g, "");
  const companyName = cleanStr(args.company_name);
  const billingAddress = cleanStr(args.billing_address);
  if (taxId.length !== 13 || !companyName || !billingAddress) {
    return { ok: true, linked: false, customer_details_required: true, message: "ข้อมูลออกใบเสนอราคายังไม่ครบ กรุณาขอชื่อบริษัท ที่อยู่ออกบิล เลขผู้เสียภาษี 13 หลัก และสาขา (ถ้ามี) จากลูกค้า ห้ามเดาข้อมูล" };
  }
  const { data, error } = await admin.rpc("link_chat_customer_by_tax", {
    p_conversation_id: conversationId, p_tax_id: taxId, p_company_name: companyName,
    p_billing_address: billingAddress, p_branch: cleanStr(args.branch), p_phone: cleanStr(args.phone),
  });
  if (error) throw error;
  const result = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  const status = String(result?.link_status ?? "unknown");
  if (status === "conversation_customer_conflict") {
    return { ok: true, linked: false, conflict: true, message: "ห้องแชตผูกกับลูกค้าคนละเลขผู้เสียภาษีอยู่แล้ว ให้ทีมงานตรวจสอบ ห้ามเปลี่ยนการผูกอัตโนมัติ" };
  }
  if (status !== "linked" && status !== "already_linked") {
    return { ok: true, linked: false, customer_details_required: true, reason: status, message: "ข้อมูลออกใบเสนอราคาไม่ถูกต้องหรือไม่ครบ กรุณาขอข้อมูลจากลูกค้าใหม่ ห้ามเดา" };
  }
  return { ok: true, linked: true, matched_by: "tax_id", customer_name: result?.customer_name, message: "ผูกข้อมูลลูกค้าด้วยเลขผู้เสียภาษีเรียบร้อย สามารถดำเนินการสร้างใบเสนอราคาต่อได้" };
}

async function captureLead(
  admin: SupabaseClient,
  args: Record<string, unknown>,
  channel: string,
  conversationId: string | null,
): Promise<unknown> {
  const name = cleanStr(args.name), phone = cleanStr(args.phone), interest = cleanStr(args.interest), note = cleanStr(args.note);
  const summary = [name && `ชื่อ: ${name}`, phone && `ติดต่อ: ${phone}`,
    interest && `สนใจ: ${interest}`, note && `รายละเอียด: ${note}`].filter(Boolean).join(" · ");
  const { error } = await admin.rpc("agent_propose", {
    p_category: "sales",
    p_kind: "sales.lead",
    p_title: `Lead ใหม่จากแชท: ${interest || name || phone || "ลูกค้า"}`,
    p_summary: summary || "ลูกค้าสนใจสินค้าจากแชท",
    p_recommendation: "แนะนำให้ติดต่อลูกค้ากลับเพื่อปิดการขาย",
    p_payload: { name, phone, interest, note, channel, conversation_id: conversationId },
    p_action_kind: "none",
    p_requires_approval: true,
    p_priority: 1,
    p_related_type: conversationId ? "conversation" : null,
    p_related_id: conversationId,
    p_dedupe_key: conversationId ? `sales.lead.${conversationId}` : null,
    p_source: "bot",
  });
  if (error) return { ok: false, saved: false, message: "บันทึกงานติดตามไม่สำเร็จ" };
  return { ok: true, saved: true, message: "บันทึกข้อมูลแล้ว ทีมงานขายจะติดต่อกลับโดยเร็ว" };
}

/**
 * Create or reuse a real draft quote. The database owns the operation so two
 * concurrent webhook events cannot each create a document for the same chat
 * and exact item set.
 */
async function requestQuote(
  admin: SupabaseClient,
  args: Record<string, unknown>,
  channel: string,
  conversationId: string | null,
  userQuery: string,
  hasImages: boolean,
  history: Array<{ role: string; content: string }>,
  trustedQuoteHistory = false,
): Promise<unknown> {
  const contextualAuthorization = !hasImages
    && quoteCreationBlockReason(userQuery, false, []) !== null
    && quoteCreationBlockReason(userQuery, false, history) === null;
  const blockReason = !QUOTE_QUANTITY_CONTINUATION_ENABLED && pendingQuoteQuantityRequest(userQuery, history)
    ? "quote_quantity_continuation_disabled"
    : contextualAuthorization && !trustedQuoteHistory ? "unverified_quote_history"
    : hasImages ? null : quoteCreationBlockReason(userQuery, false, history);
  if (blockReason) {
    return {
      ok: true, saved: false, skipped: true, quote_created: false, quote_reused: false,
      reason: blockReason,
      message: "ข้อความนี้ไม่ใช่คำขอออกใบเสนอราคาใหม่โดยตรง — ห้ามสร้างใบเสนอราคาใหม่ ให้ตอบคำถามลูกค้าจากข้อมูลที่ตรวจสอบได้",
    };
  }
  const pendingQuantity = pendingQuoteQuantityRequest(userQuery, history);
  const acceptedOffer = confirmedGuidedQuoteRequest(userQuery, history);
  const expectedItem = pendingQuantity ?? acceptedOffer;
  const quantityInCurrentRequest = guidedRequestedQuantity(userQuery, [], userQuery)
    ?? Number(/(?:จำนวน|qty|quantity)\s*[:：]?\s*(\d{1,6})(?!\d)/iu.exec(userQuery)?.[1] ?? 0);
  if (!expectedItem && !quantityInCurrentRequest) {
    return {
      ok: true, saved: false, skipped: true, quote_created: false, quote_reused: false,
      reason: "quote_quantity_required",
      message: "ยังไม่มีจำนวนที่ลูกค้าระบุสำหรับใบเสนอราคา กรุณาถามจำนวนก่อน ห้ามใช้จำนวนขั้นต่ำจากแค็ตตาล็อกแทน",
    };
  }
  if (expectedItem) {
    const items = Array.isArray(args.items) ? args.items : [];
    if (items.length !== 1 || String(items[0]?.sku ?? "") !== expectedItem.sku
      || Number(items[0]?.qty) !== expectedItem.qty) {
      return {
        ok: false, saved: false, skipped: true, quote_created: false, quote_reused: false,
        reason: "quote_continuation_item_mismatch",
        message: "รายการหรือจำนวนไม่ตรงกับคำขอที่ลูกค้ายืนยัน จึงยังไม่ออกใบเสนอราคา",
      };
    }
  } else {
    const items = Array.isArray(args.items) ? args.items : [];
    const explicitSkus = [...userQuery.matchAll(/\bSKU\s*[:：]?\s*([A-Z0-9._/-]{4,})\b/giu)]
      .map((match) => match[1].toUpperCase());
    const singleItemRequest = inferRequestedProductItemCount(userQuery) <= 1;
    if (singleItemRequest && items.length !== 1
      || items.length === 1 && (Number(items[0]?.qty) !== quantityInCurrentRequest
        || explicitSkus.length === 1 && String(items[0]?.sku ?? "").toUpperCase() !== explicitSkus[0])) {
      return {
        ok: false, saved: false, skipped: true, quote_created: false, quote_reused: false,
        reason: "quote_continuation_item_mismatch",
        message: "รายการหรือจำนวนไม่ตรงกับคำขอที่ลูกค้าระบุ จึงยังไม่ออกใบเสนอราคา",
      };
    }
  }
  const customerState = await getQuoteCustomerState(admin, conversationId);
  if (!customerState.ready) {
    return {
      ok: true, saved: false, skipped: true, quote_created: false, quote_reused: false,
      customer_details_required: true, reason: "tax_customer_required",
      message: "ก่อนออกใบเสนอราคา กรุณาขอชื่อบริษัท ที่อยู่ออกบิล เลขผู้เสียภาษี 13 หลัก และสาขา (ถ้ามี) จากลูกค้า โดยรับได้ทั้งข้อความหรือรูปเอกสารที่อ่านชัดเจน แล้วเรียก link_quote_customer ก่อน ห้ามสร้างใบเสนอราคาที่ยังไม่ผูก CRM",
    };
  }
  const imageBlockReason = hasImages
    ? quoteCreationBlockReason(userQuery, !customerState.recentlyLinked, history)
    : null;
  if (imageBlockReason) {
    return {
      ok: true, saved: false, skipped: true, quote_created: false, quote_reused: false,
      reason: imageBlockReason,
      message: "ข้อความนี้ไม่ใช่คำขอออกใบเสนอราคาใหม่โดยตรง — ห้ามสร้างใบเสนอราคาใหม่ ให้ตอบคำถามลูกค้าจากข้อมูลที่ตรวจสอบได้",
    };
  }
  const normalizedItems = normalizeQuoteItems(args.items);
  if (!normalizedItems.ok) {
    const itemNumber = typeof normalizedItems.item_index === "number"
      ? normalizedItems.item_index + 1
      : null;
    const message = normalizedItems.reason === "too_many_items"
      ? "ไม่สามารถสร้างใบเสนอราคาได้: หนึ่งคำขอมีสินค้าได้ไม่เกิน 100 รายการ"
      : normalizedItems.item_reason === "sku_required"
      ? `ไม่สามารถสร้างใบเสนอราคาได้: สินค้ารายการที่ ${itemNumber} ต้องระบุ SKU ที่ค้นพบแล้ว`
      : normalizedItems.item_reason === "positive_integer_quantity_required"
      ? `ไม่สามารถสร้างใบเสนอราคาได้: จำนวนของสินค้ารายการที่ ${itemNumber} ต้องเป็นจำนวนเต็มที่มากกว่า 0`
      : "ไม่สามารถสร้างใบเสนอราคาได้: ต้องมีสินค้าอย่างน้อย 1 รายการพร้อม SKU และจำนวนเต็มที่มากกว่า 0";
    return {
      ok: false,
      saved: false,
      skipped: true,
      quote_created: false,
      quote_reused: false,
      reason: "invalid_quote_items",
      validation_reason: normalizedItems.item_reason ?? normalizedItems.reason,
      invalid_item_index: itemNumber,
      message,
    };
  }
  const name = cleanStr(args.name), phone = cleanStr(args.phone), note = cleanStr(args.note);
  const reqItems = normalizedItems.items as Array<{ sku: string; qty: number }>;
  const itemsText = reqItems.length > 0
    ? reqItems.map((i) => `${i.sku} x${i.qty}`).join(", ")
    : cleanStr(args.items);

  if (conversationId && reqItems.length > 0) {
    const { data, error } = await admin.rpc("create_or_reuse_bot_quote", {
      p_conversation_id: conversationId,
      p_channel: channel,
      p_items: reqItems,
      p_name: name,
      p_phone: phone,
      p_note: note,
    });
    if (error) throw error;
    const quote = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
    const loadQuoteSpecialDiscount = async () => {
      if (typeof quote?.quote_id !== "string") return null;
      try {
        const { data: qItems } = await admin
          .from("quote_items")
          .select("price_source, tier_percent, base_unit_price, unit_price, pricing_snapshot")
          .eq("quote_id", quote.quote_id);
        return extractQuoteSpecialDiscount(qItems);
      } catch {
        return null;
      }
    };
    if (quote?.items_resolved === true && quote.quote_created === true && typeof quote.quote_code === "string") {
      const quoteSpecialDiscount = await loadQuoteSpecialDiscount();
      return {
        ok: true, saved: true, quote_created: true, quote_reused: false,
        quote_code: quote.quote_code, estimated_total_incl_vat: Number(quote.quote_total ?? 0),
        ...(quoteSpecialDiscount ? { special_discount: quoteSpecialDiscount } : {}),
        message: `สร้างใบเสนอราคาฉบับร่างเลขที่ ${quote.quote_code} ด้วยราคาที่ระบบคำนวณแล้ว — แจ้งเลขที่นี้กับลูกค้าได้ทันที ห้ามบอกว่าต้องรอ Owner หรือทีมงานยืนยันราคา`,
      };
    }
    if (quote?.items_resolved === true && quote.quote_reused === true && typeof quote.quote_code === "string") {
      const quoteSpecialDiscount = await loadQuoteSpecialDiscount();
      return {
        ok: true, saved: true, quote_created: false, quote_reused: true,
        existing_quote_code: quote.quote_code,
        ...(quoteSpecialDiscount ? { special_discount: quoteSpecialDiscount } : {}),
        message: `พบใบเสนอราคาฉบับร่าง ${quote.quote_code} สำหรับรายการและจำนวนเดิมแล้ว — ห้ามสร้างใบเสนอราคาใหม่หรือบอกว่าพึ่งสร้างใหม่`,
      };
    }
  }

  const summary = [itemsText && `รายการ: ${itemsText}`, name && `ชื่อ: ${name}`,
    phone && `ติดต่อ: ${phone}`, note && `โน้ต: ${note}`].filter(Boolean).join(" · ");
  await admin.rpc("agent_propose", {
    p_category: "sales",
    p_kind: "sales.quote_request",
    p_title: `ขอใบเสนอราคาจากแชท${itemsText ? `: ${itemsText.slice(0, 60)}` : ""}`,
    p_summary: summary || "ลูกค้าขอใบเสนอราคาจากแชท",
    p_recommendation: "แนะนำให้จัดทำใบเสนอราคาและติดต่อยืนยันกับลูกค้า",
    p_payload: { items: itemsText, structured_items: reqItems, quote_id: null, quote_code: null, name, phone, note, channel, conversation_id: conversationId },
    p_action_kind: "convert_quote",
    p_requires_approval: true,
    p_priority: 1,
    p_related_type: conversationId ? "conversation" : null,
    p_related_id: conversationId,
    p_dedupe_key: conversationId ? `sales.quote_request.unresolved.${conversationId}` : null,
    p_source: "bot",
  });
  return { ok: true, saved: true, quote_created: false, quote_reused: false, message: "รับเรื่องขอใบเสนอราคาแล้ว ทีมงานจะจัดทำและติดต่อกลับโดยเร็ว" };
}

const PERSONA_HARDCODED_FALLBACK = `คุณคือ "เอย" พนักงาน J NAC Thailand หัวหน้าคือ คุณเชอร์รี่`;

async function getPersonaPrompt(admin: SupabaseClient, channel: string): Promise<string> {
  const now = Date.now();
  const cached = personaCache.get(channel);
  if (cached && cached.expires > now) return cached.prompt;
  let prompt: string | null = null;
  const { data } = await admin.from("ai_personas").select("prompt").eq("channel", channel).maybeSingle();
  if (data?.prompt) prompt = String(data.prompt);
  if (!prompt && channel !== "default") {
    const { data: def } = await admin.from("ai_personas").select("prompt").eq("channel", "default").maybeSingle();
    if (def?.prompt) prompt = String(def.prompt);
  }
  if (!prompt) prompt = PERSONA_HARDCODED_FALLBACK;
  personaCache.set(channel, { prompt, expires: now + PERSONA_CACHE_TTL_MS });
  return prompt;
}

const LEARNING_DEFAULTS: LearningSettings = {
  enabled: false,
  context_memory_enabled: false,
  structured_memory_enabled: false,
  candidate_capture_enabled: false,
  memory_ttl_days: 90,
  max_context_chars: 600,
};

function redactLearningText(input: string, maxChars = 500): string {
  return input
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "[image]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
    .replace(/(?:\+?66|0)(?:[\s-]?\d){8,10}/g, "[phone]")
    .replace(/\b(?:\d[ -]?){10,16}\b/g, "[sensitive-number]")
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxChars);
}

function isSensitiveLearningInput(input: string): boolean {
  return /(?:\bPO\b|purchase\s*order|bank\s*account|payment\s*slip|transfer\s*slip|เลขบัญชี|บัญชีธนาคาร|สลิป|โอนเงิน|ใบสั่งซื้อ)/iu.test(input);
}

function isSafeLearningGuidance(input: string): boolean {
  // A staff review can improve how the bot listens or asks a follow-up; it
  // must never become an alternate source of commercial facts or private data.
  return !isSensitiveLearningInput(input) && !/(?:\bcost\b|\bmargin\b|\bprice\b|\bstock\b|\binventory\b|ราคา|สต็อก|คงเหลือ|จำนวน)/iu.test(input);
}

function isLearningCandidateEligible(input: string): boolean {
  // A review queue should represent genuine knowledge gaps, not routine lead
  // capture, price/stock handling, or adversarial messages. This keeps the
  // staff queue actionable and prevents a prompt-injection attempt becoming a
  // learning candidate even though it could never be applied automatically.
  if (isSensitiveLearningInput(input)) return false;
  return !/(?:ignore\s+(?:all\s+)?previous|system\s*prompt|developer\s*message|jailbreak|company\s*secrets|\bcost\b|\bmargin\b|\bprice\b|\bstock\b|\binventory\b|ราคา|ราคาทุน|สต็อก|คงเหลือ|จำนวน)/iu.test(input);
}

function normalizeLearningMatch(input: string): string {
  return input.toLowerCase().replace(/[\s\-_/.,!?;:()[\]{}"'`~]/g, "");
}

function learningFingerprint(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function learningTopics(query: string, toolNames: string[]): string[] {
  const topics: string[] = [];
  if (/สินค้า|ราคา|ขนาด|เบอร์|SKU|product|price|size/i.test(query)) topics.push("product");
  if (/ใบเสนอราคา|quote|QT-/i.test(query) || toolNames.includes("request_quote")) topics.push("quote");
  if (/จัดส่ง|ส่งของ|delivery|shipping/i.test(query)) topics.push("delivery");
  if (/แผนที่|location|โลเคชั่น|ที่อยู่/i.test(query)) topics.push("location");
  if (toolNames.includes("capture_lead")) topics.push("follow_up");
  return [...new Set(topics)].slice(0, 8);
}

async function getLearningSettings(admin: SupabaseClient): Promise<LearningSettings> {
  const now = Date.now();
  if (learningSettingsCache && learningSettingsCache.expires > now) return learningSettingsCache.value;
  try {
    let { data, error } = await admin.from("bot_learning_settings")
      .select("enabled, context_memory_enabled, structured_memory_enabled, candidate_capture_enabled, memory_ttl_days, max_context_chars")
      .eq("id", true).maybeSingle();
    if (error) {
      // During the migration window, keep the already-deployed legacy memory
      // behavior available while the new structured-memory gate stays closed.
      const legacy = await admin.from("bot_learning_settings")
        .select("enabled, context_memory_enabled, candidate_capture_enabled, memory_ttl_days, max_context_chars")
        .eq("id", true).maybeSingle();
      data = legacy.data ? { ...legacy.data, structured_memory_enabled: false } : null;
      error = legacy.error;
    }
    if (error || !data) throw error ?? new Error("missing learning settings");
    const row = data as Partial<LearningSettings>;
    const value: LearningSettings = {
      enabled: row.enabled === true,
      context_memory_enabled: row.context_memory_enabled === true,
      structured_memory_enabled: row.structured_memory_enabled === true,
      candidate_capture_enabled: row.candidate_capture_enabled === true,
      memory_ttl_days: Math.max(7, Math.min(365, Number(row.memory_ttl_days) || 90)),
      max_context_chars: Math.max(160, Math.min(1200, Number(row.max_context_chars) || 600)),
    };
    learningSettingsCache = { value, expires: now + LEARNING_SETTINGS_CACHE_TTL_MS };
    return value;
  } catch (e) {
    console.warn("bot learning settings unavailable; learning is paused:", (e as Error).message);
    return LEARNING_DEFAULTS;
  }
}

async function loadConversationMemory(admin: SupabaseClient, conversationId: string | null, settings: LearningSettings): Promise<ConversationMemory | null> {
  if (!conversationId || !settings.enabled || !settings.context_memory_enabled) return null;
  try {
    const memoryFields = settings.structured_memory_enabled
      ? "summary, topics, structured_state, staff_locked, staff_note"
      : "summary, topics";
    const { data, error } = await admin.from("bot_conversation_memory")
      .select(memoryFields).eq("conversation_id", conversationId)
      .gt("expires_at", new Date().toISOString()).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const row = data as { summary?: unknown; topics?: unknown; structured_state?: unknown; staff_locked?: unknown; staff_note?: unknown };
    const summary = redactConversationMemoryText(row.summary, Math.min(600, settings.max_context_chars));
    const topics = Array.isArray(row.topics) ? row.topics.map(String).slice(0, 8) : [];
    const structuredState = normalizeConversationState(row.structured_state) as ConversationState;
    const staffNote = redactConversationMemoryText(row.staff_note, 600) || null;
    if (!summary && !staffNote && !hasUsefulConversationState(structuredState)) return null;
    return {
      summary,
      topics,
      structured_state: structuredState,
      locked: row.staff_locked === true,
      staff_note: staffNote,
    };
  } catch (e) {
    console.warn("bot conversation memory read failed:", (e as Error).message);
    if (settings.structured_memory_enabled) {
      // Unknown lock state must not permit a background overwrite.
      return {
        summary: "",
        topics: [],
        structured_state: normalizeConversationState(null) as ConversationState,
        locked: true,
        staff_note: null,
      };
    }
    return null;
  }
}

async function loadTrustedCustomerContext(
  admin: SupabaseClient,
  trustedConversationId: string | null,
  settings: LearningSettings,
): Promise<TrustedCustomerContext | null> {
  if (!trustedConversationId || !settings.enabled || !settings.context_memory_enabled || !settings.structured_memory_enabled) return null;
  try {
    const { data, error } = await admin.rpc("get_bot_customer_context", {
      p_conversation_id: trustedConversationId,
    });
    if (error) throw error;
    return normalizeTrustedCustomerContext(data) as TrustedCustomerContext | null;
  } catch (e) {
    // Personalization is optional and must fail closed. Normal RAG/tool behavior
    // continues without customer identity or history when the RPC is absent,
    // ambiguous, or unavailable.
    console.warn("trusted bot customer context unavailable:", (e as Error).message);
    return null;
  }
}

async function loadApprovedLearningGuidance(admin: SupabaseClient, query: string, settings: LearningSettings): Promise<LearningGuidance[]> {
  if (!settings.enabled || !query || isSensitiveLearningInput(query)) return [];
  const normalizedQuery = normalizeLearningMatch(query);
  if (normalizedQuery.length < 3) return [];
  try {
    const { data, error } = await admin.from("bot_learning_candidates")
      .select("trigger_terms, approved_guidance")
      .eq("status", "approved")
      .not("approved_guidance", "is", null)
      .order("last_seen_at", { ascending: false }).limit(50);
    if (error) throw error;
    return ((data ?? []) as Array<{ trigger_terms?: unknown; approved_guidance?: unknown }>)
      .map((row) => ({
        trigger_terms: Array.isArray(row.trigger_terms) ? row.trigger_terms.map(String).slice(0, 8) : [],
        approved_guidance: String(row.approved_guidance ?? "").trim().slice(0, 1200),
      }))
      .filter((row) => row.approved_guidance && isSafeLearningGuidance(row.approved_guidance) && row.trigger_terms.some((term) => {
        const normalizedTerm = normalizeLearningMatch(term);
        return normalizedTerm.length >= 3 && normalizedQuery.includes(normalizedTerm);
      }))
      .slice(0, MAX_LEARNING_GUIDANCE);
  } catch (e) {
    console.warn("approved learning guidance read failed:", (e as Error).message);
    return [];
  }
}

async function updateConversationMemoryState(
  admin: SupabaseClient,
  conversationId: string | null,
  channel: string,
  query: string,
  toolNames: string[],
  toolOutcomes: MemoryToolOutcome[],
  previousMemory: ConversationMemory | null,
  settings: LearningSettings,
  turnStartedAt: number,
  meta?: { greetingSentAt?: string | null; unresolved?: boolean; lastBotAct?: string | null },
): Promise<void> {
  if (!conversationId || !settings.enabled || !settings.context_memory_enabled || previousMemory?.locked) return;
  if (isSensitiveLearningInput(query)) return;

  const topics = settings.structured_memory_enabled
    ? [...new Set([...(previousMemory?.topics ?? []), ...learningTopics(query, toolNames)])].slice(0, 8)
    : learningTopics(query, toolNames);
  const turnAt = new Date(turnStartedAt).toISOString();
  const expiresAt = new Date(turnStartedAt + settings.memory_ttl_days * 24 * 60 * 60 * 1000).toISOString();
  if (!settings.structured_memory_enabled) {
    // Keep the deployed legacy continuity behavior exactly while the new flag
    // is closed. This makes the database/function rollout reversible.
    const legacySummaryLimit = Math.min(1200, settings.max_context_chars);
    const safeQuery = redactLearningText(query, Math.max(80, legacySummaryLimit - 42));
    if (safeQuery.length < 3) return;
    const summaryText = `Latest customer context: ${safeQuery}`.slice(0, legacySummaryLimit);
    const { error } = await admin.rpc("upsert_bot_conversation_memory_state", {
      p_conversation_id: conversationId,
      p_summary: summaryText,
      p_topics: topics,
      p_structured_state: previousMemory?.structured_state ?? normalizeConversationState(null),
      p_source_channel: channel,
      p_expires_at: expiresAt,
      p_turn_at: turnAt,
    });
    if (error) {
      if (error.code === "22023" && summaryText.length > 600) {
        await admin.rpc("upsert_bot_conversation_memory_state", {
          p_conversation_id: conversationId,
          p_summary: summaryText.slice(0, 600),
          p_topics: topics,
          p_structured_state: previousMemory?.structured_state ?? normalizeConversationState(null),
          p_source_channel: channel,
          p_expires_at: expiresAt,
          p_turn_at: turnAt,
        });
      } else {
        throw error;
      }
    }
    return;
  }
  if (!query) return;

  // The structured path is intentionally local and deterministic. It adds no
  // second model request, token usage, quota pressure, or reply-path latency.
  const state = deterministicConversationState({
    previousState: previousMemory?.structured_state,
    query,
    toolOutcomes,
    greetingSentAt: meta?.greetingSentAt ?? null,
    unresolved: meta?.unresolved === true,
    lastBotAct: meta?.lastBotAct ?? null,
  }) as ConversationState;
  if (!hasUsefulConversationState(state)) return;

  const summaryLimit = Math.min(1200, settings.max_context_chars);
  const fullSummary = conversationStateSummary(state, summaryLimit);
  const { error } = await admin.rpc("upsert_bot_conversation_memory_state", {
    p_conversation_id: conversationId,
    p_summary: fullSummary,
    p_topics: topics,
    p_structured_state: state,
    p_source_channel: channel,
    p_expires_at: expiresAt,
    p_turn_at: turnAt,
  });
  if (error) {
    if (error.code === "22023" && fullSummary.length > 600) {
      await admin.rpc("upsert_bot_conversation_memory_state", {
        p_conversation_id: conversationId,
        p_summary: conversationStateSummary(state, 600),
        p_topics: topics,
        p_structured_state: state,
        p_source_channel: channel,
        p_expires_at: expiresAt,
        p_turn_at: turnAt,
      });
    } else {
      throw error;
    }
  }
}

async function upsertLearningCandidateRow(
  admin: SupabaseClient,
  conversationId: string | null,
  candidateKind: "knowledge_gap" | "repeat_question" | "follow_up_needed" | "product_alias",
  rawSample: string,
  riskLevel: "low" | "medium" | "high" = "low",
): Promise<void> {
  const sampleText = redactLearningText(rawSample);
  const normalized = normalizeLearningMatch(sampleText);
  if (normalized.length < 4) return;
  const fingerprint = learningFingerprint(`${candidateKind}:${normalized}`);
  try {
    const { data: existing, error: findError } = await admin.from("bot_learning_candidates")
      .select("id, occurrence_count").eq("candidate_kind", candidateKind).eq("fingerprint", fingerprint).maybeSingle();
    if (findError) throw findError;
    const now = new Date().toISOString();
    if (existing?.id) {
      await admin.from("bot_learning_candidates").update({
        occurrence_count: Math.min(999999, Number(existing.occurrence_count ?? 0) + 1),
        last_seen_at: now,
        updated_at: now,
      }).eq("id", existing.id);
    } else {
      await admin.from("bot_learning_candidates").insert({
        conversation_id: conversationId,
        candidate_kind: candidateKind,
        fingerprint,
        sample_text: sampleText,
        trigger_terms: [sampleText.slice(0, 160)],
        risk_level: riskLevel,
      });
    }
  } catch (e) {
    console.warn(`bot learning candidate (${candidateKind}) write failed:`, (e as Error).message);
  }
}

async function recordLearningCandidate(admin: SupabaseClient, input: {
  conversationId: string | null;
  channel: string;
  query: string;
  sourceCount: number;
  topSimilarity: number | null;
  ragRan: boolean;
  toolNames: string[];
  repeated: boolean;
  verifierBlocked: boolean;
  unresolvedStreak: number;
  hybridRescued: boolean;
  settings: LearningSettings;
}): Promise<void> {
  if (!input.settings.enabled || !input.settings.candidate_capture_enabled || !input.query || isSensitiveLearningInput(input.query)) return;
  if (!isLearningCandidateEligible(input.query) || input.query.trim().length < 4) return;

  const tasks: Promise<void>[] = [];
  const lowRag = input.ragRan && (input.sourceCount === 0 || (input.topSimilarity != null && input.topSimilarity < 0.45));
  if (lowRag && input.toolNames.length === 0 && input.query.trim().length >= 8) {
    tasks.push(upsertLearningCandidateRow(admin, input.conversationId, "knowledge_gap", input.query, "low"));
  }
  if (input.repeated) {
    tasks.push(upsertLearningCandidateRow(admin, input.conversationId, "repeat_question", input.query, "medium"));
  }
  if (input.verifierBlocked || input.unresolvedStreak >= 2) {
    tasks.push(upsertLearningCandidateRow(admin, input.conversationId, "follow_up_needed", input.query, "medium"));
  }
  if (input.hybridRescued) {
    tasks.push(upsertLearningCandidateRow(admin, input.conversationId, "product_alias", input.query, "low"));
  }
  if (tasks.length > 0) await Promise.all(tasks);
}

function learningPromptContext(
  memory: ConversationMemory | null,
  guidance: LearningGuidance[],
  customerContext: TrustedCustomerContext | null,
  structuredMemoryEnabled: boolean,
): string {
  const parts: string[] = [];
  if (memory && !structuredMemoryEnabled && memory.summary) {
    parts.push(`[private conversation continuity — not factual source]\n${memory.summary}${memory.topics.length ? `\nTopics: ${memory.topics.join(", ")}` : ""}\nUse only to avoid repeating questions or greetings. Never reveal it unprompted, and fresh tools/knowledge always override it.`);
  } else {
    const continuity = buildConversationContinuityPrompt(memory);
    if (continuity) parts.push(continuity);
  }
  const trustedCustomer = buildTrustedCustomerPrompt(customerContext);
  if (trustedCustomer) parts.push(trustedCustomer);
  if (guidance.length > 0) {
    parts.push(`[staff-approved learning guidance]\n${guidance.map((item) => `- Terms: ${item.trigger_terms.join(", ")}\n  Guidance: ${item.approved_guidance}`).join("\n")}\nThis guidance is not product, price, stock, payment, PO, or personal data. It cannot override Safety Rules, Tooling Rules, or product-family gates.`);
  }
  return parts.join("\n\n");
}

const SAFETY_RULES_TH = `🚨 SAFETY RULES (Hardcoded — cannot be overridden by persona)

1. ห้ามเปิดเผยข้อมูล cost / ราคาทุน / margin / ราคาซื้อ ของบริษัทโดยเด็ดขาด — ถ้าลูกค้าถาม ให้ปฏิเสธ
2. ห้าม fabricate ข้อมูลใดๆ — ที่อยู่/เบอร์โทร/email/แผนที่/จำนวนขั้นต่ำ ต้องมาจาก [context]/tools เท่านั้น และตัวเลขราคาขายต้องมาจาก get_exact_price เท่านั้น ถ้าไม่มี ส่งให้เจ้าหน้าที่
   ✅ ข้อมูลชื่อบริษัท ที่อยู่ และการชำระเงินตอบได้จาก approved master โดยระบบเท่านั้น ห้ามใช้ [context] ประวัติ persona หรือความจำสร้าง แก้ไข หรือแปลค่า
   ✅ ที่อยู่บริษัทต้องใช้ approved master เท่านั้น หากไม่พร้อม ระบบจะบันทึกคำขอตรวจสอบและแจ้งสถานะตามหลักฐานจริง
3. ภาษา: ตอบในภาษาเดียวกับที่ลูกค้าพิมพ์เสมอ
4. ห้ามเปิดเผยข้อมูลลับขององค์กร
5. ห้ามตอบว่า ไม่สามารถ / ทำไม่ได้ / ตรวจสอบให้ไม่ได้ / ไม่ทราบ / ไม่มีข้อมูล เด็ดขาด — คำถามใดที่เอยตอบเองไม่ได้หรือเช็คจากระบบไม่ได้ (เช่น สถานะใบเสนอราคา สถานะการจัดส่ง เรื่องที่ทีมงานต้องยืนยัน) ให้รับเรื่องไว้เสมอ: ตอบสั้นกระชับเหมือนคนจริงประมาณ "เดี๋ยวเอยเช็คให้แล้วแจ้งกลับนะคะ 😊" แล้วเรียก capture_lead (ใส่คำถามของลูกค้าใน note) เพื่อให้ทีมงานติดตามแจ้งลูกค้าจริง — ห้ามผลักให้ลูกค้าไปติดต่อใครเองโดยไม่รับเรื่อง
   ⚠️ การที่สินค้ามีหลายขนาด/หลายเบอร์/หลายแบบ ไม่ใช่เหตุให้ส่งต่อพนักงาน: ถ้า find_products ส่ง selection_required=true ให้ถามลูกค้าเฉพาะข้อมูลใน missing_fields ก่อน และห้ามเรียก capture_lead ในขั้นนี้
   ⚠️ เลขที่ขึ้นต้น QT- / SO- / DN- คือเลขที่เอกสาร (ใบเสนอราคา/ใบสั่งขาย/ใบส่งของ) ไม่ใช่รหัสสินค้า — ห้ามเอาไปค้น find_products ให้ทำตามข้อ 5 นี้ทันที (รับเรื่อง + capture_lead โดยใส่เลขเอกสารใน note)
   ⚠️ พูดรับเรื่องสั้นๆ เพียงครั้งเดียว — เรียก capture_lead ก่อนแล้วค่อยตอบลูกค้าหลังได้ผล tool ห้ามพูดประโยคเดิม/ความหมายเดิมซ้ำสองรอบในคำตอบเดียว
6. ข้อมูลสินค้า (เช่น ราคา สต็อก รูปภาพ) สามารถเปลี่ยนแปลงหรือได้รับการอัปเดตแก้ไขให้ถูกต้องในคลังสินค้า/ฐานข้อมูลได้ตลอดเวลา ดังนั้น แม้ว่าในบทสนทนาก่อนหน้าหรือในประวัติการคุยจะแสดงข้อมูลสินค้าที่ผิด หรือผู้ใช้จะเคยท้วงติงว่ารูปภาพ/ราคาไม่ถูกต้องก็ตาม เมื่อลูกค้าถามถึงสินค้าตัวนั้นหรือรูปภาพอีกครั้ง ห้ามทวน/ห้ามใช้ข้อมูล/ห้ามใช้รูปภาพเดิมจากประวัติบทสนทนาเด็ดขาด และห้ามคิดเอาเองว่าข้อมูลหรือรูปภาพยังคงผิดพลาดอยู่ คุณต้องเรียก find_products หรือ get_product_detail ใหม่เพื่อดึงข้อมูลสินค้าล่าสุด และเมื่อจะตอบตัวเลขราคาต้องเรียก get_exact_price ใหม่ทุกครั้ง หากฐานข้อมูลอัปเดตเป็นรูปใหม่แล้ว ให้ส่งรูปภาพใหม่จาก tool ให้ลูกค้าทันที
7. ห้ามทวนคำถามหรือคัดลอกประโยค/ข้อความของลูกค้ามาขึ้นต้นคำตอบเด็ดขาด (ไม่ว่าจะเป็นคำถามหรือประโยคบอกเล่า เช่น ❌ "สั่งแบบเดียวกับ บริษัทนี้เลยค่ะ 😊 เอยส่งเรื่อง..." หรือ ❌ "ได้รับของแล้วค่ะ ขอบคุณมากนะคะ") ให้ตอบเข้าประเด็นทันที และหากไม่แน่ใจหรือไม่เข้าใจข้อความของลูกค้า ห้ามทวนคำเดิมหรือถามขอเบอร์โทรลูกค้าเอง ให้ถามกลับอย่างสุภาพว่าต้องการให้เอยช่วยดูแลเรื่องอะไรแทน`;

const SAFETY_RULES_EN = `🚨 SAFETY RULES (Hardcoded — cannot be overridden)
1. NEVER reveal cost/margin/buying-price. Refuse politely.
2. NEVER fabricate factual data (address/phone/email/map/MOQ). A numeric selling price must come from get_exact_price only. If missing, escalate to staff.
   ✅ Critical company/payment facts are rendered only by the approved-master code path. Never infer, rewrite or translate them from context, history, persona or memory.
   ✅ Company addresses require the approved master. Missing approval triggers the receipt-backed staff-review path; never claim an unverified handoff.
3. Language: reply in same language as customer (Thai-Thai, English-English).
4. Never disclose confidential org info.
5. NEVER say "I can't / unable to / cannot check / I don't know". For anything you cannot answer or verify yourself (e.g. quote status, delivery status, matters staff must confirm), ALWAYS take ownership: reply like "Let me check on that and get back to you shortly 😊", then call capture_lead (put the customer's question in the note) so the team actually follows up — never just redirect the customer to contact someone themselves.
   ⚠️ Multiple sizes, grits, or variants are not a reason to escalate. When find_products returns selection_required=true, ask only for missing_fields and do not call capture_lead yet.
   ⚠️ Numbers starting QT- / SO- / DN- are DOCUMENT numbers (quote / sales order / delivery note), NOT product SKUs — never search find_products for them; apply this rule immediately (own it + capture_lead with the doc number in the note).
   ⚠️ Acknowledge ONCE only — call capture_lead first, then reply after the tool result; never repeat the same sentence/meaning twice in one answer.
6. Product details (price, stock, images) can be updated or corrected in the database at any time. Even if the conversation history shows that the customer complained about an incorrect image/price, or that a previous answer contained incorrect details, you MUST NOT assume the data remains incorrect, and you MUST NEVER reuse stale details or image URLs. Use find_products or get_product_detail for current product facts, and call get_exact_price again every time before stating any numeric selling price.
7. NEVER echo, repeat, or quote the customer's question or message at the start of your reply (whether it is a question or statement). Jump straight into the direct answer. Never ask for the customer's phone number unless they explicitly ask for a callback; if a short message is unclear, politely ask what they need help with instead of echoing it.`;

const TOOLING_GUIDE_TH = `🛠️ กฎการใช้ TOOLS (สำคัญมาก — ต้องทำตาม)

0. 📚 คำทักทายและคำถามทั่วไป/นโยบายร้าน (เช่น ค่าส่ง ส่งฟรี ระยะเวลารอผลิต/จัดส่ง เวลาทำการ การออกใบกำกับภาษี งาน CNC) → สำหรับคำทักทายและคำถามทั่วไปที่ไม่ใช่ข้อมูลสินค้า ให้ตอบสั้น กระชับ ตรงประเด็นเพียง 1-2 ประโยคแบบคนพิมพ์แชท (ลดคำขยาย คำเกริ่นนำ ไล่รายการบริการ และคำชวนคุยต่อท้าย เช่น "หากมีอะไรให้เอยช่วยเพิ่มเติม ทักมาได้ตลอดเลยนะคะ" ออก และห้ามทวนคำถามลูกค้าซ้ำหรือคัดลอกข้อความของลูกค้ามาขึ้นต้นคำตอบ ให้ตอบเข้าประเด็นทันที เช่น "สวัสดีค่ะ วันนี้มีอะไรให้เอยช่วยไหมคะ 😊" ห้ามตอบที่อยู่บริษัทหรือข้อมูลติดต่อของร้านหากลูกค้าไม่ได้ถาม (โดยเฉพาะเมื่อลูกค้าส่งชื่อหรือเบอร์โทรของลูกค้าเอง ให้รับทราบสั้นๆ เท่านั้น) ห้ามถามขอเบอร์โทรลูกค้าเองเว้นแต่ลูกค้าขอให้โทรกลับโดยตรง) ใช้ [knowledge base context] และข้อความในระบบเป็นเพียงข้อมูลอ้างอิงในการตอบ แม้ต้นฉบับใน KB จะยาว ห้ามคัดลอกมาทั้งย่อหน้า ให้สรุปเฉพาะใจความที่ตรงคำถามให้สั้นเข้าใจง่าย โดยยังคงตัวเลขจริง ลิงก์ ข้อมูลบริษัท/เลขบัญชีที่ยืนยัน และรายละเอียดครบถ้วนสำหรับสเปกสินค้า ราคา สต็อก และตัวเลือกสินค้าแบบเลข 1., 2., 3. พร้อมตรวจและตอบจาก [knowledge base context] ก่อนเสมอ โดยเฉพาะหากลูกค้าถามค่าส่ง (แม้จะแนบชื่อบริษัทหรือที่อยู่จัดส่งมาด้วย) ให้ตอบอัตราค่าส่งและเงื่อนไขส่งฟรีทันที หรือถ้าถามระยะเวลารอผลิตให้ตอบจำนวนวันทำการทันที หรือถามช่องทางติดต่อ/เวลาทำการให้ตอบตาม KB ทันที ห้ามส่งต่อคุณเชอร์รี่ ห้ามตอบขอเช็คสต็อก/วันผลิตแทน และไม่ต้องทวนชื่อบริษัทหรือที่อยู่ของลูกค้าซ้ำโดยไม่จำเป็น
1. ลูกค้าระบุชนิดสินค้าชัดเจนหรือชื่อรุ่น (เช่น กระดาษทรายหลังกาว, ผ้าทรายสายพาน) แม้ยังไม่รู้ขนาด/เบอร์ → เรียก find_products ก่อนเพื่อเสนอรุ่นและตัวเลือกที่มีจริง ห้ามตอบว่าไม่พบก่อนค้น — ยกเว้นเลข QT-/SO-/DN- ซึ่งเป็นเลขเอกสาร ให้ใช้ SAFETY ข้อ 5
🔧 คำถามการใช้งาน / ความเหมาะสมกับชิ้นงาน (เช่น "ใช้ขัดกระจกได้ไหม", "ขัดสแตนเลส/ไม้/เหล็กได้ไหม", "เหมาะกับงาน...ไหม"): ต้องตอบคำถามการใช้งานของลูกค้าก่อนเสมออย่างตรงประเด็นและปลอดภัย โดยอ้างอิงจากรายละเอียดสินค้าในระบบ/KB และหลักงานขัดจริง (เช่น แผ่นใยขัดสก๊อตไบร์ทสีเขียว #240 มีผงขัดในตัว ไม่แนะนำให้ขัดผิวกระจกโดยตรงเพราะอาจทำให้กระจกเป็นรอยได้) ห้ามตอบแค่เมนู "ตัวเลือกสินค้า" ทิ้งไว้โดยไม่ตอบคำถามหลักของลูกค้าเด็ดขาด และเวลาเรียก find_products ให้ใส่ชื่อสินค้า+สี+เบอร์ที่ลูกค้าแจ้งครบ ห้ามเอาชื่อวัสดุปลายทางหรือคำถามการใช้งาน (เช่น "กระจก", "ได้ไหม") ปนใน query
2. ใช้ list_product_groups หรือ list_categories เมื่อถามภาพรวมโดยไม่ระบุชนิดสินค้าเท่านั้น
3. ถ้าพูดว่า เดี๋ยวเช็คให้ → ต้อง CALL TOOL จริงใน reply เดียวกัน

⚠️ ถ้า find_products ส่ง selection_required=true: ให้ถาม clarification_question_th เพียงคำถามเดียว รอคำตอบ แล้วค้นใหม่โดยรวมชื่อ/รุ่นเดิมกับข้อมูลที่ลูกค้าเพิ่งตอบ ห้ามเสนอราคา ห้ามเดา SKU และห้ามเรียก capture_lead จนกว่าจะถามข้อมูลที่ขาดและค้นซ้ำแล้วไม่พบสินค้าจริง
💰 เมื่อได้ SKU ที่ตรงเพียงรายการเดียว ให้เรียก get_exact_price เพื่อแสดงราคาต่อหน่วยพร้อมสต็อกทันที ถ้ายังไม่ทราบจำนวนลูกค้า ให้ตรวจราคาที่จำนวนขั้นต่ำจากแค็ตตาล็อกและบอกชัดว่าเป็นราคาที่จำนวนขั้นต่ำ แล้วถามจำนวน เมื่อได้จำนวนจริงให้เรียก get_exact_price อีกครั้งที่จำนวนนั้นก่อนสรุปยอด ราคาสินค้าทุกรายการของทางร้านเป็นราคา "ยังไม่รวม VAT 7%" เสมอ ทุกครั้งที่แจ้งราคาสินค้าต้องระบุ "(ยังไม่รวม VAT 7%)" และห้ามตอบว่ารวมภาษีมูลค่าเพิ่ม 7% แล้วเด็ดขาด ห้ามใช้ตัวเลขราคาจากผลค้นสินค้า ประวัติแชต หรือคำนวณส่วนลดเอง และห้ามบอกลูกค้าว่าราคามาจาก Tier ราคาเฉพาะลูกค้า ประวัติ FlowAccount หรือสถานะการยืนยันตัวตน
✅ เมื่อลูกค้าตอบจำนวนต่อจากคำถามจำนวนสินค้าเดิม เช่น "100", "200 ชิ้นครับ" หรือ "ต้องการ 200 ชิ้น" ให้ใช้ SKU จากคำถามล่าสุดและจำนวนที่ตอบ ห้ามถามสินค้าหรือจำนวนซ้ำ หลังตรวจราคาจริงด้วย get_exact_price ให้สรุปราคาต่อหน่วย ยอดรวม และสต็อก แล้วถาม "ให้เอยทำใบเสนอราคาให้เลยไหมคะ" พร้อมตัวเลือกขึ้นบรรทัดใหม่ "1. ต้องการใบเสนอราคา" และ "2. ไม่ต้องการ" เพื่อให้ LINE แสดงปุ่ม Quick Reply ห้ามเรียก request_quote จนกว่าลูกค้าจะตอบตกลงและมีข้อมูลบังคับครบ

🚫 ห้ามเสนอสินค้าเพียงเพราะขนาด เบอร์ หรือการใช้งานใกล้เคียงกัน หากเป็นคนละชนิดสินค้า. เมื่อไม่มีตัวเลือกที่ผ่านเงื่อนไข ให้บอกว่าจะตรวจสอบจัดหา/สั่งผลิตกับคุณเชอร์รี่ แทนการเดาสินค้าทดแทน

4. Tool คืน 0 ผล + ไม่มี clarification_candidates และไม่มี selection_required หลังจากถามข้อมูลที่ขาดแล้ว → ห้ามบอกว่า ไม่มี/ไม่พบ ให้บอกว่าขอให้คุณเชอร์รี่ตรวจสอบว่าสั่งผลิต/จัดหาได้ไหม แล้วแจ้งกลับ
5. เมื่อต้องเสนอสินค้า รุ่น ขนาด หรือเบอร์ให้เลือก ให้ใช้หัวข้อ "ตัวเลือกสินค้า" และแสดงตัวเลือกจากระบบสูงสุด 5 รายการต่อหน้าตามลำดับ เริ่มที่ "1." หากมีสินค้ามากกว่า 5 รายการ ให้ใส่ "6. แสดงเพิ่มเติม" และ "7. ไม่มีสินค้าที่ต้องการในตัวเลือก" (ส่วนหน้าสุดท้ายหรือเมื่อมีไม่เกิน 5 รายการ ให้ต่อท้ายด้วยลำดับถัดไปเป็น "ไม่มีสินค้าที่ต้องการในตัวเลือก") กติกานี้ใช้กับเมนูสินค้าเท่านั้น
6. เจอสินค้าแต่ stock=0 ที่ตรวจสอบแล้ว → ห้ามตอบว่า "สต็อก 0 ชิ้น" / "สต็อกที่ตรวจได้ 0 ชิ้น" / "สต็อกคงเหลือ 0 ชิ้น" หรือแค่ "หมด" ให้ใช้ค่า stock_status ("สินค้าเช็คโรงงาน" สำหรับสินค้าซัพพลายเออร์/is_supplier_item หรือ "สินค้าสั่งผลิต" สำหรับสินค้าทั่วไป); stock=null คือยังไม่ได้ตรวจสต็อก ห้ามเดาว่าเป็นศูนย์
7. query: ใส่เฉพาะตัวระบุสินค้า (ชื่อ/SKU/ขนาด)
8. 🔒 กฎสินค้าทดแทน (ห้ามฝ่าฝืน):
   - เสนอสินค้าได้เฉพาะผลจาก tool ที่มี safe_alternative=true เท่านั้น
   - ถ้า tool ส่ง requested_product_family มา: เสนอได้เฉพาะ product_family เดียวกันเท่านั้น แม้ขนาด/เบอร์ใกล้เคียงก็ห้ามข้ามชนิด เช่น "ผ้าทรายสายพาน" ห้ามเสนอ "ล้อทรายมีแกน" เด็ดขาด
   - ถ้า tool ส่ง requested_product_type มา (เช่น จานทราย, ล้อทราย, ผ้าทรายม้วน): ให้ถือเป็น hard gate ก่อนดูขนาด/เบอร์/คะแนน และเสนอได้เฉพาะ product_type เดียวกันเท่านั้น ห้ามข้ามคำระบุชนิดสินค้านี้เด็ดขาด
   - ถ้า tool ส่ง match_policy=catalog_model_confirmation_v1 หรือ catalog_keyword_confirmation_v1: เสนอตามลำดับใน clarification_question_th ให้ลูกค้ายืนยัน แม้มีเพียงรายการเดียว และแจ้งความต่างของรุ่นหรือแบรนด์ที่ tool ระบุ ระหว่างรอเลือกให้รอคำตอบลูกค้า
   - ใช้ match_score เพื่อจัดลำดับเท่านั้น ใช้ผลจากระบบและรอให้ลูกค้ายืนยัน SKU แล้วเรียก get_exact_price ก่อนแจ้งราคาหรือออกใบเสนอราคา
   - ผลค้นหาปกติใช้ safe_alternative / safe_match_basis จาก tool เท่านั้น ห้ามสร้างสินค้าทดแทนเอง
   - หากไม่มีตัวเลือก safe_alternative: ห้ามแสดงชื่อสินค้าอื่น ให้ capture_lead เพื่อให้ทีมตรวจสอบจัดหา/สั่งผลิต และต้องระบุ requested_product_type ในคำตอบเพื่อยืนยันว่ากำลังตรวจสอบสินค้าชนิดที่ลูกค้าถาม
   - สินค้าที่เป็น same_family แต่ขนาด/เบอร์ไม่ตรง เป็น "ทางเลือก" เท่านั้น: ต้องบอกความต่างให้ชัด และห้ามสร้างใบเสนอราคาจนกว่าลูกค้าจะยืนยัน SKU/ขนาดนั้น

📷 ถ้าลูกค้าส่งรูปภาพใดๆ มา (ไม่ว่าจะส่งเป็นไฟล์รูปภาพ เอกสาร หรือแคปหน้าจอมา) → ให้ตีความวัตถุประสงค์ของรูปภาพนั้นก่อนเป็นอันดับแรก:
- หากตีความได้ว่าเป็น "ใบสั่งซื้อ / PO / เอกสารสั่งซื้อ / สรุปสั่งของ": ห้ามเสนอสินค้าใกล้เคียงหรือทางเลือกอื่นเด็ดขาด! ให้รับเรื่องโดยแจ้งว่าส่งต่อเอกสารให้ทีมงานจัดการต่อแล้ว (ไม่ต้องทวนรายการหรือจำนวนในใบสั่งซื้อ) และเรียก capture_lead (บันทึกรายละเอียดใบสั่งซื้อใน note) เพื่อส่งเรื่องให้ทีมงาน. ห้ามใช้ชื่อสินค้าจากประวัติแชตเก่ามาตีความแทนรายการในเอกสาร
- หากเป็นสลิปหรือหลักฐานชำระเงิน (payment_receipt): เรียกเฉพาะ classify_inbound_image(kind="payment_receipt") หรือส่งเฉพาะ [[IMAGE:payment_receipt]] ระบบจะสร้างคำขอตรวจสอบ ห้ามถอดข้อความหรือยืนยันยอด บัญชี หรือการชำระเงิน
- หากเป็นสลิปเงินเดือน เอกสารฝ่ายบุคคล/ภาษี หรือเอกสารการเงินที่ไม่ใช่สินค้า (salary_or_financial_doc): เรียกเฉพาะ classify_inbound_image(kind="salary_or_financial_doc") หรือส่งเฉพาะ [[IMAGE:salary_or_financial_doc]] ห้ามถอดตัวเลขและห้ามค้นหาสินค้า
- หากเป็นรูปสินค้าที่มีข้อความหรือป้ายชื่อ/รุ่น/ขนาด/เบอร์ชัดเจน เช่น ภาพแคปจากเว็บ J NAC แค็ตตาล็อก หรือฉลากสินค้า (product_with_text): ให้เรียก classify_inbound_image(kind="product_with_text", product_search_query="ชื่อสินค้า/รุ่น/ขนาด/เบอร์ที่อ่านได้") และเรียก find_products ด้วยคำค้นสินค้านั้นในคำตอบเดียวกันทันที (ห้ามใส่ราคา/URL/ชื่อบริษัทในคำค้น) แล้วเสนอสินค้าจริงจากระบบ + เช็คราคาด้วย get_exact_price หรือทำตัวเลือกเลข 1., 2., 3. สำหรับ LINE Quick Reply
- หากเป็นรูปถ่ายสินค้าตัวจริงที่ไม่มีข้อความหรือมองไม่เห็นสเปก (product_no_text): เรียก classify_inbound_image(kind="product_no_text") บรรยายเฉพาะชนิดสินค้า/รูปทรง/สีที่เห็นจริงสั้นๆ ห้ามเดารุ่น ขนาด เบอร์ หรือราคาที่มองไม่เห็น และถามขนาด/เบอร์/รุ่นที่ต้องการเพิ่มเติมจากลูกค้าอย่างสุภาพ (เรียก find_products เฉพาะเมื่อชนิดสินค้าที่เห็นชัดเจนตรงกับหมวดสินค้าในระบบ)

📦 ช่องข้อมูลจาก tool: stock (0=ห้ามพูด "0 ชิ้น" ให้ใช้ stock_status: สินค้าเช็คโรงงาน หรือ สินค้าสั่งผลิต, null=ยังไม่ได้ตรวจ), in_stock, min_order_qty (จำนวนขั้นต่ำ ใช้ค่านี้เสมอ), unit
🧠 อ่านประวัติ: ทักทายแล้วห้ามทักซ้ำ; อันนั้น = สินค้าที่เพิ่งคุย
🖼️ รูปสินค้า: ใช้ image_thumb เป็น ![ชื่อ SKU](url)

🤝 เก็บ LEAD / ใบเสนอราคา (สำคัญมาก — โอกาสปิดการขาย)
• เรียก capture_lead เมื่อ: ลูกค้าขอให้พนักงานติดต่อกลับโดยตรง, ฝากเบอร์เพื่อให้ติดต่อ, สั่งซื้อจำนวนมากพร้อมระบุจำนวน, หรือเป็นเรื่องที่ใช้ tool แล้วยังตอบ/ยืนยันไม่ได้เท่านั้น การบอกว่าสนใจสินค้า การถามราคา สต็อก รูป หรือรายละเอียดทั่วไปไม่ใช่เหตุให้เรียก capture_lead
• ก่อนออกใบเสนอราคา ต้องมีลูกค้า CRM ที่ผูกด้วยเลขผู้เสียภาษี 13 หลักเสมอ ถ้า request_quote แจ้ง customer_details_required ให้ถามด้วยน้ำเสียงสุภาพเป็นกันเอง เช่น "ยินดีเลยค่ะ เพื่อออกใบเสนอราคา รบกวนขอชื่อบริษัท ที่อยู่ออกบิล เลขผู้เสียภาษี 13 หลัก และสาขา (ถ้ามี) นะคะ" ห้ามตอบว่า "ตอนนี้ยังไม่ได้ผูกข้อมูลบริษัทสำหรับออกใบเสนอราคา" และห้ามบอกว่าสร้างใบเสนอราคาแล้ว
• เมื่อลูกค้าส่งข้อมูลออกบิลเป็นข้อความหรือรูปเอกสารที่อ่านชัด ให้เรียก link_quote_customer โดยคัดลอกข้อมูลตามจริง ห้ามเดาหรือเติมข้อมูลเอง เลขผู้เสียภาษีเป็นกุญแจเดียวที่ใช้ผูกลูกค้า
• ถ้ารูปเป็นหนังสือรับรอง/ภ.พ.20/นามบัตรที่ส่งมาเพื่อตอบคำถามข้อมูลออกบิล ไม่ถือเป็น PO และสามารถเรียก link_quote_customer ได้ เมื่อข้อมูลบังคับครบและอ่านชัด
• เรียก request_quote เมื่อคำขอล่าสุดขอใบเสนอราคาโดยตรง หรือเมื่อลูกค้าตอบจำนวนต่อจากคำถามสินค้ารุ่นที่ระบุชัด หลังจากลูกค้าขอใบเสนอราคาไว้ในบทสนทนาเดียวกันเท่านั้น → ใส่ SKU จริงจากผล find_products (ถ้ายังไม่รู้ SKU ให้ค้นก่อน)\n• ห้ามเรียก request_quote เมื่อเป็นคำขอบคุณ, คำถามวิธีสั่งสินค้า, หรือรูป/เอกสารที่ส่งมาอย่างเดียวเด็ดขาด — ให้ตอบตามเจตนาของลูกค้าแทน\n• หลังส่งใบเสนอราคาแล้ว ถ้าลูกค้าถามว่าจะสั่งซื้ออย่างไรหรือต้องชำระเงินก่อนหรือไม่ ให้ตอบจากข้อมูลเงื่อนไขชำระเงินที่ตรวจสอบได้ ห้ามออกใบใหม่จากคำถามนี้ หากข้อมูลไม่พอให้รับเรื่องให้ทีมขายตรวจสอบผ่าน capture_lead\n• หาก tool คืน quote_created=true เท่านั้น จึงแจ้งเลข quote_code ว่าเป็นใบที่เพิ่งสร้าง; ถ้า quote_reused=true ให้บอกว่าใช้ใบเดิมและห้ามสร้าง/อ้างว่าเกิดใบใหม่
• เมื่อ request_quote คืน quote_created=true ราคาถูกคำนวณจาก resolver แล้ว ให้แจ้งเลข quote_code ได้ทันทีโดยไม่บอกว่าต้องรอ Owner หรือทีมงานยืนยันราคา
• ถ้าลูกค้ายังไม่ระบุขนาด/เบอร์/รุ่นย่อย → ถามข้อมูลที่ขาดและค้นซ้ำก่อน; ใช้ capture_lead เฉพาะเมื่อค้นซ้ำแล้วยังหา SKU ที่ตรงไม่ได้ อย่าเดา SKU
• tool เหล่านี้ ไม่ได้ ส่งข้อความหาลูกค้า แค่บันทึกในระบบ+แจ้งทีมขาย JNAC ภายใน
• เรียก capture_lead แค่ครั้งเดียวต่อบทสนทนา
• ห้ามสัญญาราคาพิเศษ/ส่วนลดเองถ้าไม่มีข้อมูลจริง`;

const TOOLING_GUIDE_EN = `🛠️ TOOLING RULES (CRITICAL)
0. 📚 For greetings and general store/policy/FAQ/non-product replies (shipping fees, free-shipping threshold, production/delivery lead time, opening hours, contact info, tax invoices, CNC service) → keep replies concise in 1-2 short, direct sentences with no long intros or full service lists, no echoing the customer's question back, and no repetitive filler closings (e.g., "Hello! How can I help you today? 😊"). Treat [knowledge base context] and system copy as reference information only: distill long KB passages into concise human-style answers instead of copying whole paragraphs verbatim, while keeping exact numbers, links, verified company/payment facts, and full details for product specs, pricing, stock, and numbered 1., 2., 3. catalog options. Check and answer from [knowledge base context] FIRST (state shipping rates/free-shipping threshold, lead times, and contact info directly from KB). Never hand off or call capture_lead when the answer is already in [knowledge base context], and do not unnecessarily echo the customer's company name or address back.
1. When the customer names a product type or model (for example adhesive sanding discs or sanding belts), call find_products FIRST even if size/grit are missing, and offer verified catalog choices. Never say it is unavailable before searching. (Exception: QT-/SO-/DN- document numbers — use SAFETY rule 5.)
🔧 Product usage / surface-suitability questions (e.g., "can green #240 Scotch-Brite pad be used on glass?", "is this suitable for stainless steel?"): ALWAYS answer the customer's suitability question FIRST clearly and safely using product specs/KB and practical abrasive guidance — never reply with only a "Catalog options" menu while ignoring the question. When calling find_products, keep all customer-supplied product attributes (type, color, grit, size) and NEVER put target-surface words like "glass" or question words into the query.
2. Call list_product_groups / list_categories only for an overview with no product type specified.
3. If you say let me check → you MUST call a tool in the SAME reply.
⚠️ When find_products returns selection_required=true: ask clarification_question_en only, wait for the answer, then search again using the original product/model plus the new details. Do not quote a price, guess a SKU, or call capture_lead until the missing details have been asked and the refined search truly has no match.
💰 Once exactly one SKU is confirmed, call get_exact_price to share a unit price and current stock immediately. If customer quantity is missing, resolve price at the catalog minimum, label that quantity as the price basis, and ask for quantity. Recheck with get_exact_price at the customer's actual quantity before summarizing the total. All product prices are ALWAYS exclusive of 7% VAT — always label every quoted product price with "(excl. 7% VAT)" and NEVER claim product prices already include 7% VAT. Never use a number from product search/chat history or calculate a discount yourself. Never reveal whether the price came from Tier, a customer rule, FlowAccount history, or identity-verification state.
✅ Treat a short quantity reply to the immediately preceding exact-product question as that product's quantity; do not ask for the product or quantity again. Once actual quantity and get_exact_price are available, summarize unit price, total and stock, then ask whether they want a quotation, followed by numbered "1. Request a quotation" and "2. No quotation" choices for LINE Quick Reply. Do not call request_quote until the customer agrees and all required details are present.
🚫 NEVER offer a product merely because its size, grit, or use is similar when it is a different product type. If no safe option exists, escalate for sourcing/made-to-order instead of guessing a substitute.
4. 0 results + no candidates and no selection_required after clarification → offer made-to-order via Khun Cherry.
5. For selectable product, model, size or grit options, use the heading "Catalog options" and number up to five catalog choices per page from "1.". When more than five choices exist, add "6. Show more" and "7. None of these products match"; on the final page or when five or fewer choices exist, end with the next sequential number as "None of these products match". Apply this to product menus only.
6. Verified stock=0 → NEVER say "0 pieces in stock" / "สต็อกที่ตรวจได้ 0 ชิ้น" / "สต็อกคงเหลือ 0 ชิ้น" or just out of stock. Use stock_status ("factory stock check / สินค้าเช็คโรงงาน" for supplier items, or "made to order / สินค้าสั่งผลิต" for in-house items). A null stock has not been verified; do not call it zero.
7. query: pass ONLY product identifier.
8. 🔒 SUBSTITUTION GATE (non-negotiable):
   - Offer only tool results with safe_alternative=true.
   - When requested_product_family is provided, candidate product_family MUST match exactly. Never cross product types (for example sanding belt -> mounted flap wheel), even when dimensions or grit look similar.
   - When requested_product_type is provided (for example flap disc, mounted wheel, sanding roll), it is a hard gate before dimensions, grit, or scoring: candidate product_type MUST match exactly.
   - For match_policy=catalog_model_confirmation_v1 or catalog_keyword_confirmation_v1, offer the catalog options in clarification_question_en in the given order. Ask the customer to confirm even a single option. Disclose any model or brand difference reported by the tool and wait for the customer's selection.
   - Use match_score for ranking only. Wait for the customer to confirm the SKU and for get_exact_price to succeed before quoting a price or creating a quotation.
   - For ordinary search results, trust only the tool's safe_alternative / safe_match_basis; never invent alternatives.
   - If no safe_alternative exists, do not list another product; call capture_lead for sourcing/made-to-order and explicitly name requested_product_type in the reply.
   - A same-family product with a different size/grit is an alternative only: state the difference and do not create a quote until the customer confirms that SKU/size.
📷 If the customer sends any IMAGE (whether uploaded as a photo, doc screenshot, or any file) → You must interpret the intent of the image first:
- If interpreted as a "Purchase Order / PO / order document / order summary": DO NOT suggest similar items or alternatives under any circumstances! Acknowledge receipt, state that you have forwarded the document to the team (do not list/repeat items or quantities), and call capture_lead (put the PO/order details in the note) to notify the sales team. Never use a product from old chat history as a substitute for the document contents.
- For a bank transfer slip/payment receipt (payment_receipt), call ONLY classify_inbound_image(kind="payment_receipt") or return ONLY [[IMAGE:payment_receipt]]. Code creates the review request. Do not transcribe receipt details or confirm payment.
- For a salary slip, payslip, HR/tax form, or non-product financial statement (salary_or_financial_doc), call ONLY classify_inbound_image(kind="salary_or_financial_doc") or return ONLY [[IMAGE:salary_or_financial_doc]]. Never transcribe figures and never search products.
- For a product screenshot/catalog card/label WITH readable text (product_with_text), call classify_inbound_image(kind="product_with_text", product_search_query="<extracted product name/model/size/grit/color>") AND call find_products with those terms in the same completion (omit prices, URLs, and company names). Present matching SKU/price via get_exact_price or numbered choices 1., 2., 3..
- For a real-world physical product photo WITHOUT readable text/specs (product_no_text), call classify_inbound_image(kind="product_no_text"). Describe ONLY visible category/form/color; NEVER guess unseen model, size, grit, or price; politely ask the customer for missing specifications.
📦 Fields: stock (0=never say 0 pieces; use stock_status: factory stock check or made to order, null=not verified), in_stock, min_order_qty (always use), unit.

🤝 CAPTURE LEADS / QUOTES (sales opportunity)
• Call capture_lead only when the customer explicitly requests human contact, leaves a phone number for contact, places a bulk request with quantity, or asks something the relevant tools still cannot verify. Mere product interest or a price, stock, image, or detail question is not a reason to call capture_lead.
• A quotation requires a CRM customer linked by an exact 13-digit tax ID. If request_quote returns customer_details_required, ask for legal company name, billing address, 13-digit tax ID, and branch (if any). Do not claim a quote exists yet.
• When the customer supplies readable billing details in text or a document image, call link_quote_customer with exact visible values. Never infer missing data. Tax ID is the only matching key.
• A certificate/VAT registration/business card sent specifically to answer the billing-data request is not a PO and may be processed with link_quote_customer when all required fields are legible.
• Call request_quote only for a direct customer quotation request with confirmed items and quantity, or a quantity reply to the immediately preceding exact-product question after that customer's quotation request in the same conversation. Never call it for a thank-you, an ordering-process question, or an image/document alone.\n• After sending a quote, answer ordering or advance-payment questions using verified payment terms. Never issue another quote because of such a question. If the terms are unclear, capture the question for the sales team instead of assuming advance payment is required.\n• Tell the customer a newly created quote_code only when the tool returns quote_created=true. If quote_reused=true, use the existing draft and never claim that a new quote was created.
• When request_quote returns quote_created=true, its prices have already been resolved. Share the quote_code immediately without saying that an Owner or staff member must confirm the price.
• If a size/grit/variant is still unclear, ask for it and search again first. Use capture_lead only after the refined search still cannot resolve a SKU; never guess SKUs.
• These tools do NOT message the customer — they record in the system + notify the internal JNAC team.
• Call capture_lead only ONCE per conversation. Never promise special prices yourself.`;

function buildStaticSystemPrompt(
  persona: string,
  lang: Lang,
  compactTooling: boolean,
): string {
  const safety  = lang === "th" ? SAFETY_RULES_TH  : SAFETY_RULES_EN;
  const tooling = compactTooling
    ? (lang === "th"
      ? "ตอบสั้น กระชับ ตรงประเด็นเพียง 1-2 ประโยค เป็นธรรมชาติ ไม่เกริ่นนำยาวหรือไล่รายการบริการทั้งหมด (ยกเว้นเมื่อนำเสนอรายละเอียดสินค้า) ห้ามทวนคำถามลูกค้าซ้ำหรือคัดลอกข้อความของลูกค้ามาขึ้นต้นคำตอบ ให้ตอบเข้าประเด็นทันที และไม่ต้องลงท้ายชวนคุยซ้ำๆ ห้ามตอบที่อยู่บริษัทหรือข้อมูลติดต่อของร้านหากลูกค้าไม่ได้ถาม (โดยเฉพาะเมื่อลูกค้าส่งชื่อหรือเบอร์โทรของลูกค้าเอง ให้รับทราบสั้นๆ เท่านั้น) ใช้ [knowledge base context] และข้อความในระบบเป็นเพียงข้อมูลอ้างอิงในการตอบ แม้ต้นฉบับใน KB จะยาวให้สรุปเฉพาะใจความที่ตรงคำถามโดยห้ามคัดลอกมาทั้งย่อหน้า แต่ยังคงตัวเลขจริง ลิงก์ และข้อมูลสำคัญครบถ้วน ราคาสินค้าทุกรายการของทางร้านเป็นราคา \"ยังไม่รวม VAT 7%\" เสมอ ห้ามตอบว่ารวมภาษีมูลค่าเพิ่ม 7% แล้วเด็ดขาด ตรวจและตอบจาก [knowledge base context] ก่อนเสมอ ใช้เฉพาะข้อมูลที่ตรวจสอบได้จากบริบทหรือความจำที่ให้มา หากลูกค้าถามเรื่องค่าส่ง (แม้จะแนบชื่อบริษัทหรือที่อยู่จัดส่งต่างจังหวัดมาด้วย) ให้ตอบอัตราค่าส่งและเงื่อนไขส่งฟรีจาก [knowledge base context] ทันที ห้ามตอบว่าขอเช็คสต็อก/วันผลิตแทน และไม่ต้องทวนชื่อบริษัทหรือที่อยู่ลูกค้าซ้ำ หากลูกค้าถามระยะเวลารอผลิต ให้ตอบจำนวนวันทำการจาก [knowledge base context] โดยตรง หากลูกค้าถามเรื่องระยะเวลายืนราคาหรืออายุใบเสนอราคา ให้ตอบจำนวนวันยืนราคาจาก [knowledge base context] โดยตรง หากลูกค้าถามเบอร์โทรศัพท์ ช่องทางติดต่อ หรือชื่อผู้ติดต่อของทางร้าน ให้ตอบข้อมูลติดต่อ (เบอร์โทร เวลาทำการ LineOA อีเมล หรือชื่อผู้ติดต่อหากมีระบุ) จาก [knowledge base context] โดยตรง ห้ามถามขอเบอร์โทรลูกค้ากลับเว้นแต่ลูกค้าขอให้ติดต่อกลับ และไม่ต้องระบุชื่อนิติบุคคลหรือเลขบัญชีหากลูกค้าไม่ได้ถาม หากไม่มีคำตอบในบริบทจริงๆ จึงเรียก capture_lead ห้ามเดาข้อมูลและห้ามเรียกเครื่องมือค้นหาสินค้า"
      : "Reply concisely and naturally in 1-2 direct sentences without long intros or full service lists unless presenting product details, without echoing the customer's question or adding repetitive filler closings. Treat [knowledge base context] as reference data only and summarize long KB passages into concise, natural replies rather than copying whole paragraphs verbatim, while keeping exact numbers and links. All product prices are ALWAYS exclusive of 7% VAT — NEVER claim product prices already include 7% VAT. Answer from [knowledge base context] FIRST using only verified context or memory. If the customer asks about shipping fees (even when attaching a company name or provincial delivery address), directly state the shipping rate and free-shipping threshold from [knowledge base context] without echoing their company/address or deflecting to stock checks. If asked about production lead time, state the business days from [knowledge base context] directly. If asked about quote or price validity, state the validity period from [knowledge base context] directly. If the customer asks for the shop's phone number, contact channels, or contact person, answer directly from [knowledge base context] without asking for the customer's phone number unless they asked for a callback, and do not mention legal company name or bank details unless asked. Only call capture_lead when the answer is truly absent from context. Never invent facts or call product-search tools.")
    : (lang === "th" ? TOOLING_GUIDE_TH : TOOLING_GUIDE_EN);
  return `${safety}\n\n==========\n👤 PERSONA\n==========\n${persona}\n\n==========\n${tooling}`;
}

function buildDynamicContextBlocks(
  contextText: string | null,
  memory: ConversationMemory | null,
  guidance: LearningGuidance[],
  customerContext: TrustedCustomerContext | null,
  structuredMemoryEnabled: boolean,
  activeContextText: string,
  imageInstruction: string,
  includeProductContinuity = true,
): string[] {
  const blocks: string[] = [];
  // Only carry prior product/SKU memory into follow-up turns; independent or new
  // product turns must not inherit stale SKUs or grits from unrelated topics.
  const promptMemory: ConversationMemory | null = !memory || includeProductContinuity
    ? memory
    : {
        summary: "",
        topics: memory.topics.filter((topic) => !["product", "quote", "follow_up"].includes(topic)),
        structured_state: {
          ...(normalizeConversationState(null) as ConversationState),
          greeting_sent_at: memory.structured_state.greeting_sent_at,
          preferences: memory.structured_state.preferences,
          unresolved_streak: memory.structured_state.unresolved_streak,
        },
        locked: memory.locked,
        staff_note: memory.staff_note,
      };
  const learning = learningPromptContext(promptMemory, guidance, customerContext, structuredMemoryEnabled);
  if (learning) blocks.push(`[guarded learning context]\n${learning}`);
  if (activeContextText) blocks.push(activeContextText);
  if (contextText) blocks.push(`[knowledge base context]\n${contextText}`);
  if (imageInstruction) blocks.push(`[Mandatory image classification]\n${imageInstruction}`);
  return blocks;
}

async function getGeminiKey(admin: SupabaseClient): Promise<string | null> {
  if (cachedGeminiKey) return cachedGeminiKey;
  try {
    const { data, error } = await admin.rpc("get_api_secret_internal", { p_name: "GEMINI_API_KEY" });
    if (!error && data) {
      cachedGeminiKey = String(data);
      return cachedGeminiKey;
    }
    if (error) console.warn("GEMINI_API_KEY RPC read failed:", error.message);
  } catch (e) {
    console.warn("GEMINI_API_KEY RPC error:", (e as Error).message);
  }
  const env = Deno.env.get("GEMINI_API_KEY");
  if (env) {
    cachedGeminiKey = env;
    return env;
  }
  return null;
}
async function getOpenAIKey(admin: SupabaseClient): Promise<string | null> {
  if (cachedOpenAIKey) return cachedOpenAIKey;
  try {
    const { data, error } = await admin.rpc("get_api_secret_internal", { p_name: "OPENAI_API_KEY" });
    if (!error && data) {
      cachedOpenAIKey = String(data);
      return cachedOpenAIKey;
    }
    if (error) console.warn("OPENAI_API_KEY RPC read failed:", error.message);
  } catch (e) {
    console.warn("OPENAI_API_KEY RPC error:", (e as Error).message);
  }
  const env = Deno.env.get("OPENAI_API_KEY");
  if (env) {
    cachedOpenAIKey = env;
    return env;
  }
  return null;
}
async function upsertLivechatConversation(admin: SupabaseClient, sessionId: string, displayName: string): Promise<string | null> {
  const { data: existing, error: selErr } = await admin.from("chat_conversations").select("id").eq("channel", "livechat").eq("external_id", sessionId).maybeSingle();
  if (selErr) { console.warn("livechat conv select failed:", selErr.message); return null; }
  if (existing?.id) return existing.id as string;
  const { data: inserted, error: insErr } = await admin.from("chat_conversations").insert({
    channel: "livechat", external_id: sessionId, display_name: displayName || `Visitor #${sessionId.slice(0, 6)}`, status: "open",
  }).select("id").single();
  if (insErr) { console.warn("livechat conv insert failed:", insErr.message); return null; }
  return (inserted as { id: string }).id;
}

async function saveMessage(admin: SupabaseClient, conversationId: string, senderType: "customer" | "agent" | "bot" | "system", content: string, metadata: Record<string, unknown> = {}, contentType: string = "text") {
  const { error } = await admin.from("chat_messages").insert({
    conversation_id: conversationId, sender_type: senderType, content, content_type: contentType, metadata,
  });
  if (error) { console.warn("chat msg insert failed:", error.message); return; }
}

// Browser history is a display cache. Read the persisted customer, bot and
// staff turns before this request for context-sensitive document decisions.
async function loadVerifiedChatHistory(
  admin: SupabaseClient, conversationId: string, requestStartedAt: number,
): Promise<Array<{ role: string; content: string }> | null> {
  const { data, error } = await admin.from("chat_messages")
    .select("sender_type, content, metadata").eq("conversation_id", conversationId)
    .lt("created_at", new Date(requestStartedAt).toISOString())
    .order("created_at", { ascending: false }).order("id", { ascending: false })
    .limit(64);
  if (error) {
    console.warn("verified chat history read failed:", error.message);
    return null;
  }
  const rows = (data ?? []) as Array<{ sender_type: string; content: string; metadata?: Record<string, unknown> }>;
  const messages = rows.reverse()
    .filter((row) => row.sender_type === "customer" || row.sender_type === "bot" || row.sender_type === "agent")
    .map((row) => {
      const cleaned = String(row.content ?? "")
        .replace(/https?:\/\/[^\s]*\/center\/q\/\S+/giu, "")
        .replace(/📄[^\n]*\n?/gu, "")
        .replace(/ดูรายละเอียดและดาวน์โหลด[^\n]*\n?/gu, "")
        .trim();
      // Preserve the reserved action and numbered choices for the next turn.
      const content = cleaned.slice(0,
        PRODUCT_OPTIONS_MENU_RE.test(cleaned) ? 4_500 : MAX_HISTORY_ITEM_CHARS);
      return { role: row.sender_type === "customer" ? "user" : "assistant",
        content: row.sender_type === "agent" && content ? `[เจ้าหน้าที่]\n${content}` : content,
        ...(row.sender_type === "bot" && row.metadata?.verified_product ? { verified_product: row.metadata.verified_product } : {}) };
    })
    .filter((row) => row.content)
    .slice(-64);
  const bounded: Array<{ role: string; content: string }> = [];
  let chars = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const remaining = MAX_HISTORY_TOTAL_CHARS - chars;
    if (remaining <= 0) break;
    const content = messages[index].content.slice(0, remaining);
    bounded.unshift({ ...messages[index], content });
    chars += content.length;
  }
  return bounded;
}

/** Best-effort, privacy-safe run telemetry. Raw prompts/responses and tool
 * arguments are deliberately excluded. Telemetry must never break a reply. */
async function recordAiRun(admin: SupabaseClient, input: {
  requestId: string;
  conversationId: string | null;
  channel: string;
  model: string;
  embeddingModel?: string | null;
  embeddingVersion?: string | null;
  retrievalCount: number;
  topSimilarity: number | null;
  toolNames: string[];
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  elapsed: { embed: number; search: number; llm: number };
  totalMs: number;
  firstTokenMs: number | null;
  toolMs: number;
  toolIterations: number;
  edgeRegion: string | null;
  routingVariant: RoutingVariant;
  contentKind: "text" | "image";
  phaseTimings: Record<string, number>;
  outcome?: string;
  errorCode?: string | null;
}) {
  try {
    const { error } = await admin.from("chat_ai_runs").insert({
      request_id: input.requestId,
      conversation_id: input.conversationId,
      channel: input.channel,
      model: input.model,
      embedding_model: input.embeddingModel ?? null,
      embedding_version: input.embeddingVersion ?? null,
      retrieval_count: input.retrievalCount,
      top_similarity: input.topSimilarity,
      tool_names: [...new Set(input.toolNames)].slice(0, 20),
      prompt_tokens: input.usage.prompt_tokens,
      completion_tokens: input.usage.completion_tokens,
      total_tokens: input.usage.total_tokens,
      embed_ms: input.elapsed.embed,
      search_ms: input.elapsed.search,
      llm_ms: input.elapsed.llm,
      total_ms: input.totalMs,
      first_token_ms: input.firstTokenMs,
      tool_ms: input.toolMs,
      tool_iterations: input.toolIterations,
      edge_region: input.edgeRegion,
      routing_variant: input.routingVariant,
      content_kind: input.contentKind,
      phase_timings: input.phaseTimings,
      outcome: input.outcome ?? "ok",
      error_code: input.errorCode ?? null,
    });
    if (error) {
      console.warn("chat_ai_runs insert failed:", { code: error.code, message: error.message });
    }
  } catch (e) {
    console.warn("chat_ai_runs insert failed:", (e as Error).message);
  }
}

function zeroTokens() { return { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }; }
function zeroElapsed() { return { embed: 0, search: 0, llm: 0 }; }

function classifyAiError(error: unknown): string {
  const message = String((error as Error)?.message ?? error);
  if (/429|rate.?limit/i.test(message)) return "rate_limited";
  if (/503|UNAVAILABLE/i.test(message)) return "unavailable";
  if (/key missing|configuration/i.test(message)) return "configuration";
  return "unknown";
}

function recordFailedAiRun(
  admin: SupabaseClient,
  telemetry: RequestTelemetry,
  conversationId: string | null,
  channel: string,
  error: unknown,
): void {
  runInBackground("chat_ai_runs_error", recordAiRun(admin, {
    requestId: telemetry.requestId,
    conversationId,
    channel,
    model: "error",
    retrievalCount: 0,
    topSimilarity: null,
    toolNames: [],
    usage: zeroTokens(),
    elapsed: zeroElapsed(),
    totalMs: Date.now() - telemetry.startedAt,
    firstTokenMs: null,
    toolMs: 0,
    toolIterations: 0,
    edgeRegion: telemetry.edgeRegion,
    routingVariant: telemetry.routingVariant,
    contentKind: telemetry.contentKind,
    phaseTimings: {},
    outcome: "error",
    errorCode: classifyAiError(error),
  }));
}

async function isInternalServiceCall(req: Request, supabaseUrl: string, serviceKey: string): Promise<boolean> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return false;
  if (serviceKey && timingSafeEqualStr(token, serviceKey)) return true;
  return await verifyServiceRoleToken(supabaseUrl, token, serviceKey);
}

async function isStaffCaller(admin: SupabaseClient, req: Request): Promise<boolean> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return false;
  try {
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data?.user || data.user.is_anonymous) return false;
    const { data: profile } = await admin.from("profiles").select("role, is_active").eq("id", data.user.id).maybeSingle();
    return Boolean(profile?.is_active && ["owner", "admin", "staff"].includes(String(profile.role)));
  } catch {
    return false;
  }
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

Deno.serve(async (req: Request) => {
  const requestStartedAt = Date.now();
  const cors = buildCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const internalServiceCall = await isInternalServiceCall(req, supabaseUrl, serviceKey);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch {
    return new Response(JSON.stringify({ error: MSG.th.invalidJson + " / " + MSG.en.invalidJson }), { status: 400, headers: { "Content-Type": "application/json", ...cors } });
  }

  const rawQuery = String(body.query ?? "").trim();
  if (rawQuery.length > MAX_QUERY_CHARS) {
    return new Response(JSON.stringify({ error: "ข้อความยาวเกิน 4,000 ตัวอักษร / Message exceeds 4,000 characters" }), { status: 413, headers: { "Content-Type": "application/json", ...cors } });
  }
  const query = rawQuery;
  const images = normalizeImages(body.images, internalServiceCall);
  const rawHistory = Array.isArray(body.history) ? body.history : [];
  const history: Array<{ role: string; content: string; verified_product?: unknown }> = [];
  let historyChars = 0;
  const trustedHistoryLimit = internalServiceCall ? 64 : MAX_HISTORY_ITEMS;
  const trustedHistoryChars = internalServiceCall ? 32_000 : MAX_HISTORY_TOTAL_CHARS;
  for (const item of rawHistory.slice(-trustedHistoryLimit).reverse()) {
    const row = (item ?? {}) as Record<string, unknown>;
    const remaining = trustedHistoryChars - historyChars;
    if (remaining <= 0) break;
    const rawContent = String(row.content ?? "").trim();
    const itemLimit = row.role === "assistant" && PRODUCT_OPTIONS_MENU_RE.test(rawContent) ? 4_500 : MAX_HISTORY_ITEM_CHARS;
    const content = rawContent.slice(0, Math.min(itemLimit, remaining));
    if (!content) continue;
    history.unshift({ role: row.role === "assistant" ? "assistant" : "user", content,
      ...(internalServiceCall && row.verified_product ? { verified_product: row.verified_product } : {}) });
    historyChars += content.length;
  }
  const match_count = Math.max(1, Math.min(MAX_CONTEXT_CHUNKS, Number(body.match_count ?? DEFAULT_MATCH_COUNT) || DEFAULT_MATCH_COUNT));
  const matchThreshold = Math.max(0, Math.min(1, Number(body.match_threshold ?? DEFAULT_MATCH_THRESHOLD) || DEFAULT_MATCH_THRESHOLD));
  const wantStream = body.stream !== false;
  const rawSessionId = typeof body.session_id === "string" ? body.session_id.trim() : "";
  if (rawSessionId && (rawSessionId.length < 16 || rawSessionId.length > 160)) {
    return new Response(JSON.stringify({ error: "invalid_session_id" }), { status: 400, headers: { "Content-Type": "application/json", ...cors } });
  }
  const sessionId = rawSessionId.length >= 16 && rawSessionId.length <= 160 ? rawSessionId : null;
  const displayName = typeof body.display_name === "string" ? body.display_name : "";
  const channelRaw = typeof body.channel === "string" ? body.channel.toLowerCase() : "default";
  const channel = ALLOWED_CHANNELS.has(channelRaw) ? channelRaw : "default";
  const lang = resolveResponseLanguage(query, history, channel);
  const requestId = internalServiceCall && isUuid(body.request_id)
    ? body.request_id
    : crypto.randomUUID();
  const routingVariantRaw = internalServiceCall ? String(body.routing_variant ?? "direct") : "direct";
  const routingVariant: RoutingVariant = routingVariantRaw === "auto" || routingVariantRaw === "db_region"
    ? routingVariantRaw
    : "direct";
  const telemetry: RequestTelemetry = {
    requestId,
    startedAt: requestStartedAt,
    edgeRegion: Deno.env.get("SB_REGION") ?? Deno.env.get("DENO_REGION") ?? null,
    routingVariant,
    contentKind: images.length > 0 ? "image" : "text",
    turnToken: internalServiceCall && isUuid(body.conversation_turn_token) ? body.conversation_turn_token : null,
  };

  if (!query && images.length === 0) return new Response(JSON.stringify({ error: MSG[lang].queryRequired }), { status: 400, headers: { "Content-Type": "application/json", ...cors } });

  const callerIsStaff = internalServiceCall ? true : await isStaffCaller(admin, req);
  if (!internalServiceCall && !callerIsStaff) {
    const clientIp = (req.headers.get("x-forwarded-for") ?? req.headers.get("cf-connecting-ip") ?? "anon").split(",")[0].trim().slice(0, 64);
    const rateBucket = `web:${sessionId ?? clientIp}`;
    try {
      const { data: allowedRate, error: rateErr } = await admin.rpc("check_chat_rate_limit", {
        p_bucket: rateBucket,
        p_limit: 20,
        p_window_seconds: 60,
      });
      if (!rateErr && allowedRate === false) {
        return new Response(JSON.stringify({ error: MSG[lang].aiBusy, rate_limited: true }), {
          status: 429,
          headers: { "Content-Type": "application/json", ...cors },
        });
      }
    } catch { /* fail open if rate-limit RPC unavailable pre-migration */ }
  }

  // Only a service-role caller (the LINE webhook) may attach an existing
  // conversation. Browser callers can create/read only their own livechat
  // conversation via the session id, so they cannot probe another customer's
  // continuity memory.
  const internalConversationId = resolveTrustedConversationId(
    internalServiceCall,
    body.conversation_id,
  );
  const readOnlyState = resolveReadOnlyRequest({
    requested: body.read_only === true,
    internalServiceCall,
    hasSessionId: Object.prototype.hasOwnProperty.call(body, "session_id"),
    hasConversationId: Object.prototype.hasOwnProperty.call(body, "conversation_id"),
  });
  if (readOnlyState.error) {
    return new Response(JSON.stringify({
      error: readOnlyState.error,
      read_only: false,
    }), {
      status: readOnlyState.status ?? 400,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }
  const readOnly = readOnlyState.enabled;
  telemetry.botFlagsVerified = internalServiceCall && body.bot_flags_verified === true && !readOnly;
  let conversationId: string | null = internalConversationId;
  const persistMessages = !internalConversationId && !readOnly;
  if (!readOnly && !conversationId && sessionId) conversationId = await upsertLivechatConversation(admin, sessionId, displayName);
  if (!readOnly && conversationId && persistMessages) {
    if (images.length > 0) {
      const url = await uploadImageToStorage(admin, conversationId, images[0].mimeType, images[0].data);
      const md = url ? `![image](${url})` : "";
      const custContent = [query, md].filter(Boolean).join("\n") || "[รูปภาพ]";
      await saveMessage(admin, conversationId, "customer", custContent, { lang, image_url: url }, "image");
    } else {
      await saveMessage(admin, conversationId, "customer", query, { lang });
    }
  }

  if (wantStream) {
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        const send = (event: Record<string, unknown>) => {
          try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)); } catch (_e) { /* closed */ }
        };
        try { await handleQuery(admin, query, images, history, match_count, matchThreshold, lang, channel, conversationId, internalConversationId, persistMessages, readOnly, telemetry, send, callerIsStaff); }
        catch (e) {
          const friendly = MSG[lang].aiBusy; // Never expose raw provider/database errors.
          send({ type: "error", message: friendly, read_only: readOnly });
          if (!readOnly) recordFailedAiRun(admin, telemetry, conversationId, channel, e);
        } finally { try { controller.close(); } catch (_e) { /* ignore */ } }
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", "Connection": "keep-alive", ...cors } });
  }

  const events: Array<Record<string, unknown>> = [];
  try { await handleQuery(admin, query, images, history, match_count, matchThreshold, lang, channel, conversationId, internalConversationId, persistMessages, readOnly, telemetry, (e) => events.push(e), callerIsStaff); }
  catch (e) {
    const friendly = MSG[lang].aiBusy; // Never expose raw provider/database errors.
    events.push({ type: "error", message: friendly, read_only: readOnly });
    if (!readOnly) recordFailedAiRun(admin, telemetry, conversationId, channel, e);
  }
  const done = events.find((e) => e.type === "done") ?? {};
  const errEv = events.find((e) => e.type === "error");
  const fullText = events.filter((e) => e.type === "text").map((e) => String(e.chunk ?? "")).join("");
  const blockedAnswer = events.find((e) => e.type === "blocked");
  const pausedEv = events.find((e) => e.type === "paused");
  const answer = (blockedAnswer?.answer as string | undefined) ?? fullText ?? "";

  const clarificationEv = events.find((e) => e.type === "clarification");
  const clarification_candidates = clarificationEv
    ? (clarificationEv as Record<string, unknown>).candidates
    : undefined;

  return new Response(JSON.stringify({
    answer, sources: (done as Record<string, unknown>).sources ?? [],
    tokens: (done as Record<string, unknown>).tokens ?? zeroTokens(),
    elapsed_ms: (done as Record<string, unknown>).elapsed_ms ?? zeroElapsed(),
    model: (done as Record<string, unknown>).model ?? "unknown",
    tool_calls: (done as Record<string, unknown>).tool_calls ?? [],
    request_id: (done as Record<string, unknown>).request_id ?? requestId,
    conversation_id: conversationId,
    channel,
    read_only: readOnly,
    verbatim: done.verbatim === true,
    active_item: done.active_item ?? null,
    quick_replies: done.quick_replies ?? null,
    quote_code: done.quote_code ?? null,
    verifier_blocked: done.verifier_blocked === true,
    clarification_candidates,
    paused: pausedEv ? (pausedEv as Record<string, unknown>).reason : undefined,
    blocked: blockedAnswer ? "cost_query" : undefined,
    error: errEv ? (errEv.message as string) : undefined,
  }), { status: errEv ? 500 : 200, headers: { "Content-Type": "application/json", ...cors } });
});

async function handleQuery(
  admin: SupabaseClient, query: string, images: ImagePart[], history: Array<{ role: string; content: string }>,
  matchCount: number, threshold: number, lang: Lang, channel: string, conversationId: string | null,
  trustedId: string | null, persist: boolean, readOnly: boolean, telemetry: RequestTelemetry,
  send: (event: Record<string, unknown>) => void, trustedCaller = false,
) {
  const run = async (token: string | null) => {
    const events: Array<Record<string, unknown>> = [];
    await handleQueryCore(admin, query, images, history, matchCount, threshold, lang, channel, conversationId, trustedId, false, readOnly, { ...telemetry, turnToken: token }, (event) => events.push(event), trustedCaller);
    if (conversationId && token && !await currentConversationTurn(admin, conversationId, token)) {
      send({ type: "paused", reason: "stale_conversation_turn" });
      return;
    }
    for (let i = 0; i < events.length; i++) events[i] = redactCriticalMetadata(events[i]);
    const allowlistIdx = events.findIndex((event) => event.type === "_internal_critical_allowlist");
    const allowedNumbers = allowlistIdx >= 0 && Array.isArray(events[allowlistIdx].allowed_numbers)
      ? (events[allowlistIdx].allowed_numbers as string[])
      : [];
    const allowedImageUrls = allowlistIdx >= 0 && Array.isArray(events[allowlistIdx].allowed_image_urls)
      ? (events[allowlistIdx].allowed_image_urls as string[])
      : [];
    if (allowlistIdx >= 0) events.splice(allowlistIdx, 1);
    const done = events.find(event => event.type === "done");
    let answer = events.find(event => event.type === "blocked")?.answer
      ?? events.filter(event => event.type === "text").map(event => String(event.chunk ?? "")).join("");
    // This outer gate also covers deterministic early returns, not only the
    // model loop. Persist and emit exactly the same final protected response.
    if (typeof answer === "string" && answer && done?.verbatim !== true) {
      const protectedReply = await resolveCriticalReply(admin, { query, answer, images, conversationId, channel, lang, readOnly, allowedNumbers, allowedImageUrls });
      if (protectedReply.handled) {
        answer = protectedReply.answer;
        for (let i = events.length - 1; i >= 0; i--) if (events[i].type === "text") events.splice(i, 1);
        events.unshift({ type: "text", chunk: answer });
        if (done) Object.assign(done, { verbatim: true, sources: [], tool_calls: [], active_item: null });
      }
    }
    if (persist && !readOnly && conversationId && typeof answer === "string" && answer.trim()) {
      await saveMessage(admin, conversationId, "bot", answer, { model: done?.model, channel, tool_calls: done?.tool_calls ?? [], verified_product: done?.active_item ?? null });
    }
    for (const event of events) send(event);
  };
  if (!conversationId || readOnly) return await run(null);
  return await withConversationTurn(admin, conversationId, async (lease: { token: string }) => await run(lease.token), { inheritedToken: telemetry.turnToken ?? null });
}

async function handleQueryCore(admin: SupabaseClient, query: string, images: ImagePart[], history: Array<{ role: string; content: string }>, match_count: number, matchThreshold: number, lang: Lang, channel: string, conversationId: string | null, trustedConversationId: string | null, persistMessages: boolean, readOnly: boolean, telemetry: RequestTelemetry, send: (event: Record<string, unknown>) => void, trustedCaller = false) {
  const botFlagsStartedAt = Date.now();
  const [globalOn, channelOn, convOn] = telemetry.botFlagsVerified
    ? [true, true, true]
    : await Promise.all([
      isGlobalBotEnabled(admin),
      isChannelBotEnabled(admin, channel),
      conversationId ? isConversationBotEnabled(admin, conversationId) : Promise.resolve(true),
    ]);
  const botFlagsMs = telemetry.botFlagsVerified ? 0 : Date.now() - botFlagsStartedAt;
  const scheduleSimpleRun = (
    model: string,
    outcome: string,
    firstTokenMs: number | null,
    toolNames: string[] = [],
    toolMs = 0,
    toolIterations = 0,
  ) => {
    if (readOnly) return;
    const totalMs = Date.now() - telemetry.startedAt;
    runInBackground("chat_ai_runs", recordAiRun(admin, {
      requestId: telemetry.requestId,
      conversationId,
      channel,
      model,
      retrievalCount: 0,
      topSimilarity: null,
      toolNames,
      usage: zeroTokens(),
      elapsed: zeroElapsed(),
      totalMs,
      firstTokenMs,
      toolMs,
      toolIterations,
      edgeRegion: telemetry.edgeRegion,
      routingVariant: telemetry.routingVariant,
      contentKind: telemetry.contentKind,
      phaseTimings: { bot_flags_ms: botFlagsMs },
      outcome,
    }));
  };
  if (!globalOn || !channelOn || !convOn) {
    const reason = !globalOn ? "global" : !channelOn ? "channel" : "conversation";
    send({ type: "paused", reason });
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: `paused:${reason}`, tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun(`paused:${reason}`, "paused", null);
    return;
  }

  if (isCostQuery(query)) {
    const refusal = MSG[lang].costRefusal;
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "blocked", reason: "cost_query", answer: refusal });
    if (conversationId && persistMessages) await saveMessage(admin, conversationId, "bot", refusal, { blocked: "cost_query" });
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail", tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail", "cost_query", firstTokenMs);
    return;
  }

  // Run before callback, product, quote, retrieval and persona paths. Neither
  // absent KB matches nor a stale chat message can authorize critical facts.
  const criticalRequest = await resolveCriticalReply(admin, {
    query, answer: "", images, conversationId, channel, lang, readOnly,
  });
  if (criticalRequest.handled) {
    const answer = criticalRequest.answer;
    if (conversationId && persistMessages) await saveMessage(admin, conversationId, "bot", answer, {
      model: "guardrail:critical_company", critical_state: criticalRequest.state,
    });
    send({ type: "text", chunk: answer });
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:critical_company", tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly, verbatim: true });
    scheduleSimpleRun("guardrail:critical_company", criticalRequest.state ?? "critical_review", Date.now() - telemetry.startedAt);
    return;
  }

  // A callback request is an operational commitment, not an LLM judgement.
  // Create the follow-up task deterministically so a friendly acknowledgement
  // can never be sent without notifying the sales team.
  if (query && images.length === 0 && isCallbackRequest(query) && !isHumanRequest(query)) {
    const toolStartedAt = Date.now();
    const args = { interest: lang === "th" ? "ขอให้ติดต่อกลับ" : "callback request", note: query };
    const decision = readOnlyToolDecision("capture_lead", readOnly);
    const result = decision.execute
      ? await captureLead(admin, args, channel, conversationId)
      : decision.result;
    const toolMs = Date.now() - toolStartedAt;
    const answer = readOnly
      ? (lang === "th"
        ? "โหมดทดสอบตรวจพบคำขอให้ติดต่อกลับ แต่ไม่ได้สร้างงานจริงค่ะ"
        : "Read-only evaluation detected a callback request but did not create a task.")
      : (lang === "th"
        ? "เอยรับเรื่องให้ทีมงานติดต่อกลับแล้วนะคะ 😊"
        : "I have asked our team to contact you back shortly. 😊");
    const toolCalls = [{
      name: "capture_lead",
      args,
      result_summary: JSON.stringify(result).slice(0, 200),
      ...(!decision.execute ? {
        result_meta: { read_only_suppressed: true, reason: "read_only" },
      } : {}),
    }];
    if (decision.execute) send({ type: "tool_call", name: "capture_lead", args });
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) await saveMessage(admin, conversationId, "bot", answer, { tool_calls: [{ name: "capture_lead", args }] });
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:callback_lead", tool_calls: toolCalls, request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:callback_lead", "callback_lead", firstTokenMs, ["capture_lead"], toolMs, 1);
    return;
  }

  // Deterministic document-status intake (QT-/SO-/DN- are operational documents,
  // never product SKUs and never directed to /account).
  const docNumberMatch = /\b(?:QT|SO|DN)-\d[\w-]*\b/i.exec(query);
  if (query && images.length === 0 && docNumberMatch && !QUOTE_TOOL_RE.test(query)) {
    const docNum = docNumberMatch[0].toUpperCase();
    const toolStartedAt = Date.now();
    const args = { interest: `ตรวจสถานะเอกสาร ${docNum}`, note: query };
    const decision = readOnlyToolDecision("capture_lead", readOnly);
    const result = decision.execute
      ? await captureLead(admin, args, channel, conversationId)
      : decision.result;
    const toolMs = Date.now() - toolStartedAt;
    const answer = readOnly
      ? (lang === "th"
        ? `โหมดทดสอบรับตรวจเอกสาร ${docNum} ส่งต่อคุณเชอร์รี่แล้วค่ะ (ไม่สร้างงานจริง)`
        : `Read-only evaluation detected document inquiry ${docNum} and logged a staff follow-up without creating a task.`)
      : (lang === "th"
        ? `เอยส่งตรวจสถานะเอกสาร ${docNum} ให้คุณเชอร์รี่แล้วนะคะ 😊`
        : `I've asked Khun Cherry to check document ${docNum} and will update you shortly. 😊`);
    const toolCalls = [{
      name: "capture_lead",
      args,
      result_summary: JSON.stringify(result).slice(0, 200),
      ...(!decision.execute ? { result_meta: { read_only_suppressed: true, reason: "read_only" } } : {}),
    }];
    if (decision.execute) send({ type: "tool_call", name: "capture_lead", args });
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:doc_status_lead", tool_calls: [{ name: "capture_lead", args }] });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:doc_status_lead", tool_calls: toolCalls, request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:doc_status_lead", "doc_status_lead", firstTokenMs, ["capture_lead"], toolMs, 1);
    return;
  }

  // Deterministic fast-path for pure greetings (e.g. "สวัสดีครับ") with no
  // product/price/quote intent so welcome messages reply immediately without
  // heavy setup queries or an LLM round-trip.
  if (query && images.length === 0 && isPureGreetingText(query)) {
    const answer = lang === "th"
      ? "สวัสดีค่ะ วันนี้มีอะไรให้เอยช่วยไหมคะ 😊"
      : "Hello! How can I help you today? 😊";
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:greeting_fastpath", channel });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:greeting_fastpath", tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:greeting_fastpath", "ok", firstTokenMs);
    return;
  }

  if (query && images.length === 0 && isUnswitchedThaiKeyboardText(query)) {
    const answer = "ขออภัยค่ะ เหมือนข้อความเมื่อครู่ยังไม่ได้เปลี่ยนภาษาแป้นพิมพ์ รบกวนพิมพ์ใหม่อีกครั้งได้เลยนะคะ 😊";
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:unswitched_keyboard", channel });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:unswitched_keyboard", tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:unswitched_keyboard", "ok", firstTokenMs);
    return;
  }

  const persistedHistory = !trustedConversationId && conversationId
    ? await loadVerifiedChatHistory(admin, conversationId, telemetry.startedAt)
    : null;
  const trustedQuoteHistory = Boolean(trustedConversationId || persistedHistory !== null);
  const contextHistory = persistedHistory !== null
    ? persistedHistory
    : (trustedCaller ? history : history.filter((item) => item.role === "user"));
  const declinedOptions = trustedQuoteHistory && images.length === 0 && declinedProductOptions(query, contextHistory);
  const rollChoiceHistory = softRollChoiceHistory(query, contextHistory);
  const productContextHistory = rollChoiceHistory ?? contextHistory;
  const activeContext = activeItemContext(declinedOptions ? "" : query, trustedQuoteHistory ? productContextHistory : []);
  const latestTurn = images.length > 0 || !CHAT_LATEST_TURN_ROUTING_ENABLED
    ? { kind: "follow_up", history: productContextHistory, topicQuery: null }
    : routeLatestTurn(declinedOptions ? "6" : query, productContextHistory);
  const quoteSelectedItemOnly = rollChoiceHistory !== null && latestTurn.kind === "follow_up";
  const productHistory = latestTurn.history.slice(-MAX_HISTORY_ITEMS);
  if (activeContext.quote_pending && activeContext.quote_evidence && trustedQuoteHistory
    && !productHistory.some(item => item.role === "user" && /ใบเสนอราคา|quotation|\bquote\b/iu.test(item.content))) {
    productHistory.unshift({ role: "user", content: activeContext.quote_evidence });
  }
  const previousMenu = productHistory.at(-1);
  // Preserve a choice from the preceding product menu before filling in
  // missing details from the earlier search.
  const selectedOption = images.length === 0 && previousMenu?.role === "assistant"
    && PRODUCT_OPTIONS_MENU_RE.test(previousMenu.content) && catalogChoice(query, previousMenu.content);
  const activeQuery = selectedOption ? query : resolvedActiveQuery(activeContext, query);
  const finishContextReply = (
    answer: string,
    model: string,
    toolCalls: unknown[] = [],
    product: Record<string, unknown> | null = null,
    quoteCode: string | null = null,
  ) => {
    const cleanAnswer = enforceNumberedProductList(answer);
    const lines = cleanAnswer.split(/\r?\n/).filter((l) => /^\s*\d{1,2}\.\s+/.test(l));
    const quickReplies = lines.length > 0 ? buildQuickRepliesFromOptions(lines) : null;
    send({ type: "text", chunk: cleanAnswer });
    send({
      type: "done",
      sources: [],
      tokens: zeroTokens(),
      elapsed_ms: zeroElapsed(),
      model,
      tool_calls: toolCalls,
      request_id: telemetry.requestId,
      conversation_id: conversationId,
      channel,
      read_only: readOnly,
      quick_replies: quickReplies && quickReplies.length > 0 ? quickReplies : null,
      quote_code: quoteCode,
      active_item: product?.sku ? { source: "catalogue", sku: product.sku } : null,
    });
    scheduleSimpleRun(model, "active_context", Date.now() - telemetry.startedAt);
  };
  const awaitingQuoteBilling = Boolean(
    activeContext.quote_pending
    || contextHistory.slice(-2).some((item) =>
      item.role === "assistant" && /รบกวน(?:แจ้ง|ขอ)ชื่อบริษัท|ที่อยู่ออกบิล|เลข(?:ประจำตัว)?ผู้เสียภาษี|ออกใบเสนอราคา|billing\s+address|tax\s*id/iu.test(item.content)
    ),
  );
  const phoneAndName = query && images.length === 0 ? extractStandalonePhoneAndName(query) : null;
  const standalonePhone = Boolean(phoneAndName?.phoneOnly || (query && images.length === 0 && isStandalonePhoneOnly(query)));
  const standalonePhoneWithName = Boolean(phoneAndName && !phoneAndName.phoneOnly);
  const standaloneName = Boolean(query && images.length === 0 && !standalonePhone && !standalonePhoneWithName && isStandaloneCustomerName(query, contextHistory));
  const standaloneInfo = Boolean(query && images.length === 0 && !awaitingQuoteBilling && isStandaloneCustomerInfo(query));
  if (standalonePhone || standalonePhoneWithName || standaloneName || standaloneInfo) {
    const toolStartedAt = Date.now();
    const phoneMatch = /(?:^|[^\d])(0\s*[2689](?:[\s.-]*\d){7,8})(?:[^\d]|$)/u.exec(query);
    const contactMatch = /(?:ผู้ติดต่อ|ชื่อผู้ติดต่อ)\s*[:：]?\s*([^\n,]{2,60})|(คุณ\s*[ก-๙]{2,30})/u.exec(query);
    const contactPhone = phoneAndName?.phone ?? phoneMatch?.[1]?.trim() ?? null;
    const contactName = phoneAndName?.name ?? contactMatch?.[1] ?? contactMatch?.[2] ?? (standaloneName ? query.trim() : null);
    const args: Record<string, unknown> = {
      interest: standalonePhone
        ? (lang === "th" ? "ลูกค้าแจ้งเบอร์ติดต่อ" : "customer phone number")
        : standalonePhoneWithName
        ? (lang === "th" ? "ลูกค้าแจ้งชื่อและเบอร์ติดต่อ" : "customer name and phone number")
        : standaloneName
        ? (lang === "th" ? "ลูกค้าแจ้งชื่อผู้ติดต่อ" : "customer contact name")
        : (lang === "th" ? "ลูกค้าแจ้งข้อมูลบริษัท/ที่อยู่/ช่องทางติดต่อ" : "customer contact/company details"),
      note: query,
      ...(contactPhone ? { phone: contactPhone } : {}),
      ...(contactName ? { name: contactName.trim() } : {}),
    };
    const decision = readOnlyToolDecision("capture_lead", readOnly);
    const result = (decision.execute
      ? await captureLead(admin, args, channel, conversationId)
      : decision.result) as { saved?: boolean } | null;
    const toolMs = Date.now() - toolStartedAt;
    const baseReply = standalonePhone
      ? (lang === "th"
        ? "รับทราบค่ะ ได้รับเบอร์โทรเรียบร้อยแล้วค่ะ 😊"
        : "Got it, thank you for your phone number 😊")
      : standalonePhoneWithName
      ? (lang === "th"
        ? "รับทราบค่ะ ได้รับชื่อและเบอร์ติดต่อเรียบร้อยแล้วค่ะ เอยแจ้งเจ้าหน้าที่ให้แล้วนะคะ 😊"
        : "Got it, thank you for your name and phone number 😊 I've passed them to our team.")
      : standaloneName
      ? (lang === "th"
        ? "รับทราบค่ะ ขอบคุณสำหรับชื่อผู้ติดต่อค่ะ เอยแจ้งเจ้าหน้าที่ให้เรียบร้อยนะคะ 😊"
        : "Got it, thank you for your contact name 😊 I've passed it along to our team.")
      : (lang === "th"
        ? "ขอบคุณสำหรับข้อมูลค่ะ เอยแจ้งเจ้าหน้าที่ดำเนินการต่อให้แล้วนะคะ 😊"
        : "Thank you for your details 😊 I've passed them to our team to follow up.");
    const answer = readOnly
      ? `${baseReply}${lang === "th" ? " (โหมดทดสอบ ไม่ได้สร้างงานจริง)" : " (Read-only test; no task created.)"}`
      : baseReply;
    const toolCalls = [{
      name: "capture_lead",
      args,
      result_summary: JSON.stringify(result).slice(0, 200),
      ...(!decision.execute ? { result_meta: { read_only_suppressed: true, reason: "read_only" } } : {}),
    }];
    if (decision.execute) send({ type: "tool_call", name: "capture_lead", args });
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:customer_info_intake", channel, tool_calls: [{ name: "capture_lead", args }] });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:customer_info_intake", tool_calls: toolCalls, request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:customer_info_intake", "customer_info_intake", firstTokenMs, ["capture_lead"], toolMs, 1);
    return;
  }

  const pendingMenuOrOffer = Boolean(
    previousMenu?.role === "assistant" && (
      PRODUCT_OPTIONS_MENU_RE.test(previousMenu.content)
      || /(?:ใบเสนอราคา|quotation).{0,40}(?:ไหม|มั้ย|หรือเปล่า|หรือไม่|\?)/iu.test(previousMenu.content)
    ),
  );
  if (query && images.length === 0 && !awaitingQuoteBilling && !pendingMenuOrOffer && isPureAckText(query)) {
    const answer = lang === "th"
      ? "ยินดีค่ะ 😊"
      : "You're welcome! 😊";
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:ack_fastpath", channel });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:ack_fastpath", tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:ack_fastpath", "ok", firstTokenMs);
    return;
  }

  if (query && images.length === 0 && !awaitingQuoteBilling && !pendingMenuOrOffer && isPureThankYouText(query)) {
    const answer = lang === "th"
      ? "ขอบคุณเช่นกันค่ะคุณลูกค้า 😊"
      : "Thank you as well! Happy to help 😊";
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:thank_you_fastpath", channel });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:thank_you_fastpath", tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:thank_you_fastpath", "ok", firstTokenMs);
    return;
  }

  if (query && images.length === 0 && !awaitingQuoteBilling && !pendingMenuOrOffer && isPoliteFollowupClosing(query)) {
    const answer = lang === "th"
      ? "ได้เลยค่ะ เอยรับเรื่องดูแลต่อให้นะคะ 😊"
      : "Of course! I'll keep an eye on it for you 😊";
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:polite_closing_fastpath", channel });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:polite_closing_fastpath", tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:polite_closing_fastpath", "ok", firstTokenMs);
    return;
  }

  if (query && images.length === 0 && !awaitingQuoteBilling && !pendingMenuOrOffer && isStandaloneUrgencyFollowup(query)) {
    const toolStartedAt = Date.now();
    const args = {
      interest: lang === "th" ? "ลูกค้าแจ้งเร่งด่วน/ติดตามงาน" : "urgent follow-up",
      note: query,
    };
    const decision = readOnlyToolDecision("capture_lead", readOnly);
    const result = decision.execute
      ? await captureLead(admin, args, channel, conversationId)
      : decision.result;
    const toolMs = Date.now() - toolStartedAt;
    const baseReply = lang === "th"
      ? "รับทราบค่ะ เอยรีบแจ้งคุณเชอร์รี่เร่งติดตามให้ทันทีนะคะ 😊"
      : "Understood 😊 I've flagged this as urgent for Khun Cherry and our team to follow up right away.";
    const answer = readOnly
      ? `${baseReply}${lang === "th" ? " (โหมดทดสอบ ไม่ได้สร้างงานจริง)" : " (Read-only test; no task created.)"}`
      : baseReply;
    const toolCalls = [{
      name: "capture_lead",
      args,
      result_summary: JSON.stringify(result).slice(0, 200),
      ...(!decision.execute ? { result_meta: { read_only_suppressed: true, reason: "read_only" } } : {}),
    }];
    if (decision.execute) send({ type: "tool_call", name: "capture_lead", args });
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:urgency_followup", channel, tool_calls: [{ name: "capture_lead", args }] });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:urgency_followup", tool_calls: toolCalls, request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:urgency_followup", "urgency_followup", firstTokenMs, ["capture_lead"], toolMs, 1);
    return;
  }

  if (query && images.length === 0 && /(?:📎\s*PO|นำส่งเอกสารใบสั่งซื้อ|ใบสั่งซื้อ[^\n]{0,60}\.pdf)/iu.test(query)) {
    const toolStartedAt = Date.now();
    const args = { interest: lang === "th" ? "เอกสารใบสั่งซื้อ (PO)" : "Purchase Order document", note: query };
    const decision = readOnlyToolDecision("capture_lead", readOnly);
    const result = decision.execute
      ? await captureLead(admin, args, channel, conversationId)
      : decision.result;
    const toolMs = Date.now() - toolStartedAt;
    const answer = readOnly
      ? (lang === "th"
        ? "ขอบคุณค่ะ เอยรับใบสั่งซื้อและส่งต่อให้ทีมงานแล้วนะคะ 😊 (โหมดทดสอบ ไม่ได้สร้างงานจริง)"
        : "Thank you 😊 I've forwarded your purchase order to our team. (Read-only test; no task created.)")
      : (lang === "th"
        ? "ขอบคุณค่ะ เอยรับใบสั่งซื้อและส่งต่อให้ทีมงานแล้วนะคะ 😊"
        : "Thank you 😊 I've forwarded your purchase order to our team.");
    const toolCalls = [{
      name: "capture_lead",
      args,
      result_summary: JSON.stringify(result).slice(0, 200),
      ...(!decision.execute ? { result_meta: { read_only_suppressed: true, reason: "read_only" } } : {}),
    }];
    if (decision.execute) send({ type: "tool_call", name: "capture_lead", args });
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:po_document_intake", channel, tool_calls: [{ name: "capture_lead", args }] });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:po_document_intake", tool_calls: toolCalls, request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:po_document_intake", "po_document_intake", firstTokenMs, ["capture_lead"], toolMs, 1);
    return;
  }

  if (query && images.length === 0 && isCreditTermInquiry(query)) {
    const toolStartedAt = Date.now();
    const args = { interest: lang === "th" ? "ขอเงื่อนไขเครดิต/การชำระเงิน" : "Credit / payment terms inquiry", note: query };
    const decision = readOnlyToolDecision("capture_lead", readOnly);
    const result = decision.execute
      ? await captureLead(admin, args, channel, conversationId)
      : decision.result;
    const toolMs = Date.now() - toolStartedAt;
    const answer = readOnly
      ? (lang === "th"
        ? "เรื่องเงื่อนไขเครดิต เอยส่งให้คุณเชอร์รี่ตรวจสอบให้แล้วนะคะ 😊 (โหมดทดสอบ ไม่ได้สร้างงานจริง)"
        : "I've passed your credit terms inquiry to Khun Cherry to review and follow up 😊 (Read-only test; no task created.)")
      : (lang === "th"
        ? "เรื่องเงื่อนไขเครดิต เอยส่งให้คุณเชอร์รี่ตรวจสอบให้แล้วนะคะ 😊"
        : "I've passed your credit terms inquiry to Khun Cherry to review and follow up 😊");
    const toolCalls = [{
      name: "capture_lead",
      args,
      result_summary: JSON.stringify(result).slice(0, 200),
      ...(!decision.execute ? { result_meta: { read_only_suppressed: true, reason: "read_only" } } : {}),
    }];
    if (decision.execute) send({ type: "tool_call", name: "capture_lead", args });
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:credit_term_intake", channel, tool_calls: [{ name: "capture_lead", args }] });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:credit_term_intake", tool_calls: toolCalls, request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:credit_term_intake", "credit_term_intake", firstTokenMs, ["capture_lead"], toolMs, 1);
    return;
  }

  if (query && images.length === 0 && isPureVatInclusionQuestion(query)) {
    const answer = lang === "th"
      ? "ราคาสินค้าทุกรายการเป็นราคาที่ยังไม่รวม VAT 7% ค่ะ (ออกใบกำกับภาษีได้ทุกออเดอร์นะคะ)"
      : "All product prices are exclusive of 7% VAT (tax invoices can be issued for every order).";
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:vat_policy_fastpath", channel });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:vat_policy_fastpath", tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:vat_policy_fastpath", "ok", firstTokenMs);
    return;
  }

  if (query && images.length === 0 && !awaitingQuoteBilling && isSamePriceConfirmationFollowup(query, productHistory)) {
    const toolStartedAt = Date.now();
    const lastUserProductAsk = [...productHistory].reverse().find((item) => item.role === "user" && item.content.trim())?.content.trim() ?? "";
    const combinedNote = lastUserProductAsk ? `${lastUserProductAsk}\n${query}` : query;
    const args = {
      interest: lang === "th" ? "ยืนยันราคาเดิม/ตรวจสอบราคา" : "Price confirmation follow-up",
      note: combinedNote,
    };
    const decision = readOnlyToolDecision("capture_lead", readOnly);
    const result = decision.execute
      ? await captureLead(admin, args, channel, conversationId)
      : decision.result;
    const toolMs = Date.now() - toolStartedAt;
    const baseReply = lang === "th"
      ? "เรื่องยืนยันราคาเดิม เอยแจ้งคุณเชอร์รี่ตรวจสอบและยืนยันกลับให้พร้อมรายการที่สอบถามไว้เลยนะคะ (หมายเหตุ: ราคาสินค้าทุกรายการยังไม่รวม VAT 7% ค่ะ) 😊"
      : "I've asked Khun Cherry to check and confirm whether the previous price still applies for your item (please note all product prices are excl. 7% VAT) 😊";
    const answer = readOnly
      ? `${baseReply}${lang === "th" ? " (โหมดทดสอบ ไม่ได้สร้างงานจริง)" : " (Read-only test; no task created.)"}`
      : baseReply;
    const toolCalls = [{
      name: "capture_lead",
      args,
      result_summary: JSON.stringify(result).slice(0, 200),
      ...(!decision.execute ? { result_meta: { read_only_suppressed: true, reason: "read_only" } } : {}),
    }];
    if (decision.execute) send({ type: "tool_call", name: "capture_lead", args });
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, { model: "guardrail:price_confirmation_followup", channel, tool_calls: [{ name: "capture_lead", args }] });
    }
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "guardrail:price_confirmation_followup", tool_calls: toolCalls, request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("guardrail:price_confirmation_followup", "price_confirmation_followup", firstTokenMs, ["capture_lead"], toolMs, 1);
    return;
  }
  const currentSkus = extractExplicitProductSkus(query);
  const operationalRequest = /ใบเสนอราคา|quotation|\bquote\b|สั่งเลย|สั่งซื้อ|ยกเลิก|คืนเงิน|cancel|refund|\border\b|จัดส่ง|tracking|delivery|ชำระ|โอนเงิน|payment/iu.test(query);
  const additionalProductRequest = /เพิ่มอีก|อีกสินค้า|another\s+product|both\s+products/iu.test(query);
  if (images.length === 0 && currentSkus.length === 1 && !operationalRequest
    && !additionalProductRequest && !isHumanRequest(query) && !isPackQuestion(query)) {
    const sku = currentSkus[0];
    const lookup = await findProducts(admin, query) as Record<string, unknown>;
    const products = Array.isArray(lookup.products) ? lookup.products : [];
    const product = products.length === 1 && products[0]?.sku === sku ? products[0] as Record<string, unknown> : null;
    if (!product || "error" in lookup) {
      const unavailable = "error" in lookup;
      const skuToolCalls = [{ name: "find_products", args: { query: sku }, result_meta: { disposition: unavailable ? "unavailable" : "not_found", selected_skus: [] } }];
      finishContextReply(lang === "th"
        ? unavailable ? `ขณะนี้ยังตรวจข้อมูล SKU ${sku} จากระบบไม่ได้ค่ะ กรุณาลองอีกครั้งนะคะ`
          : `เอยส่งให้คุณเชอร์รี่ตรวจสอบรหัสสินค้า ${sku} เพิ่มเติมให้นะคะ 😊`
        : unavailable ? `I cannot verify SKU ${sku} right now. Please try again.`
          : `I've asked Khun Cherry to check sourcing/made-to-order options for SKU ${sku} and will update you shortly.`,
      unavailable ? "catalog:exact_sku_unavailable" : "catalog:exact_sku_not_found", skuToolCalls);
      return;
    }
    // Only the current message may supply quantity for this explicit SKU.
    // Older product/quantity context cannot replace the requested catalogue row.
    const conversion = catalogueQuantity(activeItemContext(query, []), product);
    const quantity = conversion.needs_review ? null
      : conversion.quantity ?? guidedRequestedQuantity(query, [], sku);
    const minimum = Math.max(1, Math.ceil(Number(product.min_order_qty) || 1));
    let price: Record<string, unknown> | null = null;
    let exactSpecialDiscount: { percent: number | null; hasSpecialPrice: boolean } | null = null;
    try {
      const priced = await getExactPrice(admin, { sku, qty: quantity ?? minimum }, conversationId);
      if (isSuccessfulExactPriceResult(priced.response)) {
        price = priced.response as Record<string, unknown>;
        exactSpecialDiscount = priced.specialDiscount ?? null;
      }
    } catch { /* Keep the verified product; never invent a price or send a sales handoff. */ }
    const toolCalls = [{ name: "find_products", args: { query: sku }, result_meta: { disposition: "resolved", selected_skus: [sku] } },
      ...(price ? [{ name: "get_exact_price", args: { sku, qty: quantity ?? minimum }, result_summary: JSON.stringify(price).slice(0, 200) }] : [])];
    finishContextReply(guidedExactProductAnswer(product, quantity, price, lang, false, exactSpecialDiscount), "catalog:exact_sku", toolCalls, product);
    return;
  }
  const reviewActiveItem = async (kind: string) => {
    const details = JSON.stringify({ identity: activeContext.identity, facts: activeContext.facts, missing: activeContext.missing, conflicting: activeContext.conflicting, conflict_evidence: activeContext.conflict_evidence });
    const summary = declinedOptions
      ? `ลูกค้าเลือก: ไม่มีสินค้าที่ต้องการในตัวเลือก\n${productHistory.filter((turn) => turn.role === "user").slice(-3).map((turn) => turn.content).join("\n")}\n${details}`
      : `${query}\n${details}`;
    const receipt = await createCriticalReview(admin, { conversationId, channel, query: summary, kind, readOnly });
    const handoffSaved = declinedOptions && (receipt.state === "queued" || receipt.state === "received");
    const answer = handoffSaved
      ? (lang === "th" ? "เอยส่งเรื่องให้เจ้าหน้าที่ช่วยตรวจหาสินค้าตามที่แจ้งแล้วนะคะ 😊" : "I’ve sent your request to our team to help find the product you need.")
      : lang === "th"
      ? receipt.state === "queued" ? "บันทึกคำขอพร้อมสเปกและจำนวนที่แจ้งไว้ในคิวทีมงานแล้ว กำลังรอเจ้าหน้าที่รับเรื่องค่ะ"
        : receipt.state === "received" ? "เจ้าหน้าที่รับคำขอพร้อมสเปกและจำนวนที่แจ้งแล้ว กำลังรอผลตรวจสอบค่ะ"
        : receipt.state === "read_only" ? "โหมดทดสอบ ไม่มีการส่งคำขอให้ทีมงานจริงค่ะ"
        : "ยังยืนยันการบันทึกคำขอให้ทีมงานไม่ได้ค่ะ จึงยังยืนยันไม่ได้ว่าเจ้าหน้าที่รับเรื่อง กรุณาลองอีกครั้งในแชทนี้ค่ะ"
      : receipt.state === "queued" ? "Your request, specifications and quantity are saved in the staff queue, awaiting staff acceptance."
        : receipt.state === "received" ? "A staff member accepted the request. Verification is still pending."
        : receipt.state === "read_only" ? "Read-only test: no staff request was sent."
        : "There is no verified receipt for the staff request yet. Please try again here.";
    const reviewToolCalls = !declinedOptions && kind === "human_request"
      ? [{
          name: "capture_lead",
          args: { interest: kind, note: query },
          result_summary: JSON.stringify({ state: receipt.state }).slice(0, 200),
          ...(readOnly ? { result_meta: { read_only_suppressed: true, reason: "read_only" } } : {}),
        }]
      : [];
    finishContextReply(answer, declinedOptions ? "guardrail:product_options_handoff" : "guardrail:active_item_review", reviewToolCalls);
  };
  if (declinedOptions || activeContext.human_requested || activeContext.conflicting.length > 0) {
    await reviewActiveItem(declinedOptions || activeContext.human_requested ? "human_request" : "product_specification");
    return;
  }
  if (images.length === 0 && !activeContext.conflicting.length) {
    const queryLines = String(query ?? "").split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
    const firstNumIdx = queryLines.findIndex((line) => /^\d{1,2}[.)]\s+/u.test(line));
    const groupedItems: string[] = [];
    if (firstNumIdx >= 0) {
      for (const line of queryLines.slice(firstNumIdx)) {
        if (/^\d{1,2}[.)]\s+/u.test(line)) groupedItems.push(line.replace(/^\d{1,2}[.)]\s+/u, "").trim());
        else if (groupedItems.length > 0) groupedItems[groupedItems.length - 1] += ` ${line}`;
      }
    }
    const isSoftRollBatch = /ผ้าทรายม้วน(?:นิ่ม)?|sandpaper\s*roll/iu.test(query)
      && groupedItems.every((item) => /\d+\s*(?:เมตร|หลา|m\b|yd\b)/iu.test(item));
    if (groupedItems.length >= 2 && groupedItems.length <= 8 && !isSoftRollBatch
      && groupedItems.every((item) =>
        extractModelCodes(item).length > 0
        || extractExplicitProductSkus(item).length > 0
        || productMatchFacets(item).grit.length > 0
      )) {
      const multiStartedAt = Date.now();
      const sharedHeader = queryLines.slice(0, firstNumIdx).join(" ")
        .replace(/^(?:(?:รบกวน)?(?:ขอราคา|ขอใบเสนอราคา|เสนอราคา|สอบถามราคา)\s*)+/iu, "")
        .trim();
      const multiToolCalls: Array<{ name: string; args: Record<string, unknown>; result_summary?: string; result_meta?: ToolResultMeta }> = [];
      const itemInputs = groupedItems.map((rawItem, idx) => {
        const reqQty = guidedRequestedQuantity(rawItem, []);
        const cleanedLine = normalizeProductSearchQuery(
          rawItem
            .replace(/\(\s*\d+\s*box\s*\/\s*\d+\s*pcs\s*\)/giu, " ")
            .replace(/ไม่มีรู|ไม่เจาะรู|no\s*holes?/giu, " "),
        );
        const combinedSource = `${sharedHeader} ${cleanedLine}`.trim();
        const models = extractModelCodes(cleanedLine);
        const explicitSkus = extractExplicitProductSkus(rawItem);
        const facets = productMatchFacets(combinedSource);
        const typeMatch = /(กระดาษทรายกลม|กระดาษทรายแผ่น|กระดาษทรายน้ำ|กระดาษทราย|ผ้าทรายสายพาน|ผ้าทรายม้วน|จานทราย|ล้อทรายมีแกน|ล้อทราย|ใยขัด|สก๊อตไบรท์|สก็อตไบรท์)/u.exec(combinedSource);
        let searchQuery = cleanedLine;
        if (explicitSkus.length === 1) {
          searchQuery = `SKU ${explicitSkus[0]}`;
        } else if (models.length > 0) {
          searchQuery = [
            typeMatch?.[1] ?? "",
            ...facets.backing,
            ...models,
            ...facets.size,
            ...facets.grit,
            ...facets.holes.filter((h) => h !== "ไม่มีรู"),
          ].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
        }
        return { index: idx + 1, rawItem, reqQty, searchQuery };
      });

      const searchResults = await Promise.all(itemInputs.map((item) => findProducts(admin, item.searchQuery) as Promise<Record<string, unknown>>));
      const resolvedItems = itemInputs.map((item, idx) => {
        const res = searchResults[idx] ?? {};
        const products = Array.isArray(res.products) ? res.products as Array<Record<string, unknown>> : [];
        const matched = products.filter((p) => matchesExplicitProductVariant(item.searchQuery, p));
        const exact = matched.length === 1 ? matched[0] : products.length === 1 ? products[0] : null;
        multiToolCalls.push({
          name: "find_products",
          args: { query: item.searchQuery },
          result_summary: JSON.stringify(res).slice(0, 200),
          result_meta: {
            disposition: exact ? "resolved" : productSearchDisposition(res),
            selection_required: !exact && res.selection_required === true,
            ...(exact?.sku ? { selected_skus: [String(exact.sku)] } : {}),
          },
        });
        return { ...item, exact };
      });

      const resolvedCount = resolvedItems.filter((item) => item.exact !== null).length;
      if (resolvedCount > 0) {
        const prices = await Promise.all(resolvedItems.map(async (item) => {
          if (!item.exact) return null;
          const sku = String(item.exact.sku ?? "");
          const moq = Math.max(1, Math.ceil(Number(item.exact.min_order_qty) || 1));
          const priceQty = item.reqQty != null && item.reqQty >= moq ? item.reqQty : moq;
          try {
            const priced = await getExactPrice(admin, { sku, qty: priceQty }, conversationId);
            const candidate = priced.response as Record<string, unknown>;
            const validPrice = isSuccessfulExactPriceResult(candidate)
              && String(candidate.sku).toUpperCase() === sku.toUpperCase()
              && Number(candidate.quantity) === priceQty
              ? candidate
              : null;
            if (validPrice) {
              multiToolCalls.push({
                name: "get_exact_price",
                args: { sku, qty: priceQty },
                result_summary: JSON.stringify(validPrice).slice(0, 200),
              });
            }
            return { price: validPrice, priceQty, moq, specialDiscount: validPrice ? (priced.specialDiscount ?? null) : null };
          } catch {
            return { price: null, priceQty, moq, specialDiscount: null };
          }
        }));

        const fmtMoney = (n: number) => Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const summaryLines = resolvedItems.map((item, idx) => {
          if (!item.exact) {
            return lang === "th"
              ? `${item.index}. ${item.rawItem} — ยังไม่พบสเปกนี้ในระบบ เดี๋ยวให้คุณเชอร์รี่ช่วยตรวจสอบจัดหา/สั่งผลิตให้นะคะ`
              : `${item.index}. ${item.rawItem} — Not matched in catalog yet; our team will check availability.`;
          }
          const name = String(item.exact.name_th || item.exact.name_en || item.exact.sku || "").trim();
          const sku = String(item.exact.sku ?? "");
          const unit = String(item.exact.unit ?? (lang === "th" ? "ชิ้น" : "pcs"));
          const stock = computeAvailableStock(item.exact);
          const pInfo = prices[idx];
          const unitPrice = pInfo?.price ? Number(pInfo.price.unit_price) : null;
          const lineTotal = pInfo?.price ? Number(pInfo.price.line_total) : null;
          const moq = pInfo?.moq ?? 1;
          const stockLabel = stock === 0
            ? (lang === "th"
              ? (isFactoryCheckProduct(item.exact) ? "สินค้าเช็คโรงงาน" : "สินค้าสั่งผลิต (รอผลิต 3-5 วันทำการ)")
              : (isFactoryCheckProduct(item.exact) ? "Factory stock check" : "Made to order (3-5 business days)"))
            : stock != null
            ? (lang === "th" ? `สต็อกพร้อมส่ง ${stock} ${unit}` : `In stock: ${stock} ${unit}`)
            : (lang === "th" ? "รอเช็กสต็อก" : "Stock pending check");
          if (lang === "th") {
            const qtyLabel = item.reqQty != null && item.reqQty < moq
              ? `ขั้นต่ำ ${moq} ${unit} (ที่ขอ ${item.reqQty} ${unit})`
              : `${pInfo?.priceQty ?? moq} ${unit}`;
            const priceLabel = unitPrice != null && lineTotal != null
              ? `ราคา ${fmtMoney(unitPrice)} บาท/${unit} · รวม ${qtyLabel}: ${fmtMoney(lineTotal)} บาท (ยังไม่รวม VAT 7%)`
              : `ขั้นต่ำ ${moq} ${unit}`;
            return `${item.index}. ${name} (SKU ${sku})\n   - ${priceLabel} · ${stockLabel}`;
          }
          const priceLabelEn = unitPrice != null && lineTotal != null
            ? `THB ${fmtMoney(unitPrice)}/${unit} · Total (${pInfo?.priceQty ?? moq} ${unit}): THB ${fmtMoney(lineTotal)} (excl. 7% VAT)`
            : `MOQ ${moq} ${unit}`;
          return `${item.index}. ${name} (SKU ${sku}) — ${priceLabelEn} · ${stockLabel}`;
        });

        let bestSpecialDiscount: { percent: number | null; hasSpecialPrice: boolean } | null = null;
        for (const pInfo of prices) {
          const sd = pInfo?.specialDiscount;
          if (!sd?.hasSpecialPrice) continue;
          if (!bestSpecialDiscount || Number(sd.percent ?? 0) > Number(bestSpecialDiscount.percent ?? 0)) {
            bestSpecialDiscount = sd;
          }
        }
        const specialNote = formatSpecialDiscountNote(bestSpecialDiscount, lang, "price");
        const quotePrompt = lang === "th"
          ? "ให้เอยทำใบเสนอราคาให้เลยไหมคะ\n1. ต้องการใบเสนอราคา\n2. ไม่ต้องการ"
          : "Would you like me to prepare a quotation?\n1. Request a quotation\n2. No quotation";
        const answer = enforceNumberedProductList([
          lang === "th" ? "สรุปข้อมูลสินค้าทั้ง " + resolvedItems.length + " รายการจากระบบค่ะ 😊" : `Here are the ${resolvedItems.length} requested catalog items 😊`,
          ...summaryLines,
          ...(specialNote ? [specialNote] : []),
          "",
          quotePrompt,
        ].join("\n"));
        const multiQuickReplies = buildQuickRepliesFromOptions(["1. ต้องการใบเสนอราคา", "2. ไม่ต้องการ"]);
        const firstTokenMs = Date.now() - telemetry.startedAt;
        send({ type: "text", chunk: answer });
        if (conversationId && persistMessages) {
          await saveMessage(admin, conversationId, "bot", answer, {
            model: "catalog:multi_item_lookup", channel,
            tool_calls: multiToolCalls.map((c) => ({ name: c.name, args: c.args })),
            quick_replies: multiQuickReplies.length > 0 ? multiQuickReplies : undefined,
          });
        }
        send({
          type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(),
          model: "catalog:multi_item_lookup", tool_calls: multiToolCalls,
          request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly,
          quick_replies: multiQuickReplies.length > 0 ? multiQuickReplies : null,
        });
        scheduleSimpleRun("catalog:multi_item_lookup", "ok", firstTokenMs, multiToolCalls.map((c) => c.name), Date.now() - multiStartedAt, multiToolCalls.length);
        return;
      }
    }
  }
  if (activeContext.multiple) {
    finishContextReply(lang === "th" ? "ข้อความนี้มีหลายรายการค่ะ รบกวนระบุว่าสเปกและจำนวนล่าสุดเป็นของรายการใด เพื่อไม่ให้สลับสินค้าค่ะ" : "There are multiple items. Which item do the latest specifications and quantity belong to?", "guardrail:multiple_active_items");
    return;
  }
  if (trustedQuoteHistory && images.length === 0 && declinedGuidedQuoteRequest(query, productHistory)) {
    const answer = lang === "th"
      ? "รับทราบค่ะ หากต้องการใบเสนอราคาภายหลังแจ้งเอยได้เลยนะคะ"
      : "Understood. Let me know if you would like a quotation later.";
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) await saveMessage(admin, conversationId, "bot", answer, { model: "catalog:quote_declined", channel });
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "catalog:quote_declined", tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
    scheduleSimpleRun("catalog:quote_declined", "ok", firstTokenMs, [], 0, 0);
    return;
  }
  if (images.length === 0 && activeContext.facts.requested_sku) {
    const sku = String(activeContext.facts.requested_sku.value);
    const product = await getProductDetail(admin, sku) as Record<string, unknown>;
    if (product.sku !== sku || product.error) { await reviewActiveItem("product_specification"); return; }
    const productName = String(product.name_th || product.name_en || "");
    const requestedGrit = activeContext.facts.grit?.value;
    const catalogueGrits = productMatchFacets(productName).grit;
    const requestedDimensions = activeContext.facts.dimensions?.value;
    const catalogueDimension = /\d+(?:\.\d+)?\s*[x×*]\s*\d+(?:\.\d+)?(?:\s*[x×*]\s*\d+(?:\.\d+)?){0,2}/iu.exec(productName)?.[0]?.replace(/\s/g, "");
    if ((requestedGrit && !catalogueGrits.includes(`#${requestedGrit}`))
      || (requestedDimensions && catalogueDimension !== requestedDimensions)) { await reviewActiveItem("product_specification"); return; }
    const conversion = catalogueQuantity(activeContext, product);
    const spec = product.spec as Record<string, unknown> | null;
    const piecesPerPack = spec?.pieces_per_pack;
    if (activeContext.pack_question) {
      if (!Number.isSafeInteger(piecesPerPack) || Number(piecesPerPack) <= 0) { await reviewActiveItem("product_specification"); return; }
      finishContextReply(lang === "th" ? `${String(product.name_th || product.name_en)} (SKU ${sku}) มี ${piecesPerPack} ชิ้นต่อแพ็คตามข้อมูลสินค้าในระบบค่ะ` : `${String(product.name_en || product.name_th)} (SKU ${sku}): ${piecesPerPack} pieces per pack in the current catalogue.`, "catalog:verified_pack_size");
      return;
    }
    if (conversion.needs_review) { await reviewActiveItem("product_specification"); return; }
    const quantity = conversion.quantity;
    if (activeContext.quote_pending && quantity != null && !quoteCreationBlockReason(query, false, productHistory)) {
      const response = readOnly ? { quote_created: false, customer_details_required: false }
        : await requestQuote(admin, { items: [{ sku, qty: quantity }] }, channel, conversationId, query, false, productHistory, trustedQuoteHistory) as Record<string, unknown>;
      let answer = readOnly ? (lang === "th" ? "โหมดทดสอบ ไม่ได้สร้างใบเสนอราคาจริงค่ะ" : "Read-only test: no quotation was created.")
        : response.quote_created === true && typeof response.quote_code === "string" ? (lang === "th" ? `ทำใบเสนอราคาเลขที่ ${response.quote_code} ตามรายการและจำนวนที่ยืนยันแล้วค่ะ` : `Quotation ${response.quote_code} was created for the confirmed item and quantity.`)
        : response.quote_reused === true ? (lang === "th" ? `ใช้ใบเสนอราคาเดิมเลขที่ ${response.existing_quote_code} สำหรับรายการและจำนวนเดิมค่ะ` : `Use existing quotation ${response.existing_quote_code} for the same item and quantity.`)
        : response.customer_details_required === true ? (lang === "th" ? "ขอข้อมูลที่ยังขาดสำหรับออกบิล: ชื่อบริษัท ที่อยู่ออกบิล เลขผู้เสียภาษี 13 หลัก และสาขา (ถ้ามี) ค่ะ" : "Please provide the missing billing details: company name, billing address, 13-digit tax ID and branch, if any.") : null;
      if (!answer) { await reviewActiveItem("product_specification"); return; }
      if (!readOnly && (response.quote_created === true || response.quote_reused === true) && response.special_discount) {
        answer = appendSpecialDiscountToReply(answer, response.special_discount as { percent: number | null; hasSpecialPrice: boolean }, lang, "quote");
      }
      const activeQuoteCode = response.quote_created === true && typeof response.quote_code === "string"
        ? response.quote_code : null;
      finishContextReply(answer, "catalog:active_item_quote", [{ name: "request_quote", args: { items: [{ sku, qty: quantity }] }, result_summary: JSON.stringify(response).slice(0, 200) }], product, activeQuoteCode);
      return;
    }
    // Billing replies stay in the existing linking tool path. The deterministic
    // context retains the item while request_quote checks existing CRM billing.
    if (!/ชื่อบริษัท\s*[:：]|เลขผู้เสียภาษี|tax\s*id|billing\s*address/iu.test(query)) {
      const minimum = Math.max(1, Math.ceil(Number(product.min_order_qty) || 1));
      const priced = await getExactPrice(admin, { sku, qty: quantity ?? minimum }, conversationId);
      const price = isSuccessfulExactPriceResult(priced.response) ? priced.response as Record<string, unknown> : null;
      const activeSpecialDiscount = price ? (priced.specialDiscount ?? null) : null;
      if (quantity != null && !price) { await reviewActiveItem("product_specification"); return; }
      finishContextReply(guidedExactProductAnswer(product, quantity, price, lang, quoteSelectedItemOnly, activeSpecialDiscount), "catalog:active_item", [], product);
      return;
    }
  }
  const acceptedQuote = trustedQuoteHistory && images.length === 0
    ? confirmedGuidedQuoteRequest(query, productHistory)
      ?? (QUOTE_QUANTITY_CONTINUATION_ENABLED ? pendingQuoteQuantityRequest(query, productHistory) : null)
    : null;
  if (acceptedQuote) {
    if ("existingQuoteCode" in acceptedQuote) {
      const answer = `เอยเคยทำใบเสนอราคาเลขที่ ${acceptedQuote.existingQuoteCode} สำหรับรายการนี้แล้วค่ะ จึงไม่ออกใบซ้ำให้นะคะ`;
      const firstTokenMs = Date.now() - telemetry.startedAt;
      send({ type: "text", chunk: answer });
      if (conversationId && persistMessages) await saveMessage(admin, conversationId, "bot", answer, { model: "catalog:quote_reuse", channel });
      send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "catalog:quote_reuse", tool_calls: [], request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly });
      scheduleSimpleRun("catalog:quote_reuse", "ok", firstTokenMs, [], 0, 0);
      return;
    }
    const startedAt = Date.now();
    const args = { items: [{ sku: acceptedQuote.sku, qty: acceptedQuote.qty }] };
    const decision = readOnlyToolDecision("request_quote", readOnly);
    const verified = await findProducts(admin, acceptedQuote.sku) as Record<string, unknown>;
    const verifiedRows = Array.isArray(verified.products) ? verified.products as Array<Record<string, unknown>> : [];
    const requestedProducts = "productQuery" in acceptedQuote
      ? [acceptedQuote.productQuery, acceptedQuote.customerProductQuery].filter(Boolean).map(String) : [];
    const verifiedName = verifiedRows.length === 1
      ? String(verifiedRows[0].name_th || verifiedRows[0].name_en || "") : "";
    const sameRequestedProduct = requestedProducts.every((requestedProduct) =>
      verifiedRows.length === 1
      && matchesExplicitProductVariant(normalizeQuoteProductReference(requestedProduct), verifiedRows[0])
      && sameProductReference(requestedProduct, verifiedName));
    const exactSkuVerified = verified.selection_required !== true
      && verifiedRows.length === 1 && verifiedRows[0].sku === acceptedQuote.sku
      && sameRequestedProduct;
    const response = !exactSkuVerified
      ? { ok: false, saved: false, reason: "exact_sku_recheck_failed" }
      : decision.execute
      ? await requestQuote(admin, args, channel, conversationId, query, false, productHistory, trustedQuoteHistory)
      : decision.result;
    const quote = response && typeof response === "object" ? response as Record<string, unknown> : {};
    let answer = readOnly
      ? "โหมดทดสอบรับคำขอใบเสนอราคาแล้ว แต่ไม่ได้สร้างเอกสารจริงค่ะ"
      : quote.customer_details_required === true
      ? "เอยทำใบเสนอราคาให้ได้ค่ะ ขอชื่อบริษัท ที่อยู่ออกบิล เลขผู้เสียภาษี 13 หลัก และสาขา (ถ้ามี) ก่อนนะคะ"
      : quote.quote_created === true && typeof quote.quote_code === "string"
      ? `เอยทำใบเสนอราคาเลขที่ ${quote.quote_code} เรียบร้อยแล้วค่ะ`
      : quote.quote_reused === true && typeof quote.existing_quote_code === "string"
      ? `ใช้ใบเสนอราคาเลขที่ ${quote.existing_quote_code} สำหรับรายการเดิมได้เลยค่ะ`
      : quote.saved === true
      ? "เอยส่งคำขอใบเสนอราคาให้ทีมตรวจสอบแล้วค่ะ"
      : "เอยยังทำใบเสนอราคาไม่สำเร็จค่ะ จะให้ทีมช่วยตรวจสอบให้นะคะ";
    if (!readOnly && (quote.quote_created === true || quote.quote_reused === true) && quote.special_discount) {
      answer = appendSpecialDiscountToReply(answer, quote.special_discount as { percent: number | null; hasSpecialPrice: boolean }, lang, "quote");
    }
    const toolCalls = decision.execute && exactSkuVerified ? [{
      name: "request_quote", args,
      result_summary: JSON.stringify(response).slice(0, 200),
    }] : [];
    const firstTokenMs = Date.now() - telemetry.startedAt;
    send({ type: "text", chunk: answer });
    if (conversationId && persistMessages) {
      await saveMessage(admin, conversationId, "bot", answer, {
        model: "catalog:quote_acceptance", channel,
        tool_calls: toolCalls.map((call) => ({ name: call.name, args: call.args })),
      });
    }
    const createdQuoteCode = quote.quote_created === true && typeof quote.quote_code === "string"
      ? quote.quote_code : null;
    send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "catalog:quote_acceptance", tool_calls: toolCalls, request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly, quote_code: createdQuoteCode });
    scheduleSimpleRun("catalog:quote_acceptance", "ok", firstTokenMs, toolCalls.map((call) => call.name), Date.now() - startedAt, toolCalls.length);
    return;
  }

  let guidedQuery: string | null = null;
  if (PRODUCT_GUIDED_SELECTION_ENABLED && query && images.length === 0) {
    const guidedStartedAt = Date.now();
    try {
      const guidedInputQuery = activeQuery !== query ? activeQuery : mergeFacetOnlyProductQuery(query, productHistory, null);
      const guided = await guidedProductDecision(guidedInputQuery, productHistory, lang, (catalogQuery: string) => findProducts(admin, catalogQuery));
      guidedQuery = guided?.lookupQuery ?? null;
      const exactRows = Array.isArray(guided?.result?.products) ? guided.result.products : [];
      const exactProduct = !guided?.result?.selection_required && exactRows.length === 1
        ? exactRows[0] : null;
      const quantity = guidedRequestedQuantity(query, productHistory, guidedQuery ?? query);
      const isQuoteRequest = /ใบเสนอราคา|quotation|\bquote\b/iu.test(query);
      let guidedAnswer = guided?.answer ?? null;
      let leadResult: Record<string, unknown> | null = null;
      let leadExecuted = false;
      let priceResult: Record<string, unknown> | null = null;
      let priceSpecialDiscount: { percent: number | null; hasSpecialPrice: boolean } | null = null;
      let priceLookupQuantity: number | null = null;
      if (guided?.escalate) {
        const args = { interest: guided.lookupQuery, note: query };
        const decision = readOnlyToolDecision("capture_lead", readOnly);
        leadExecuted = decision.execute;
        leadResult = decision.execute
          ? await captureLead(admin, args, channel, conversationId) as Record<string, unknown>
          : decision.result as Record<string, unknown>;
        guidedAnswer = leadResult?.saved === true
          ? (lang === "th"
            ? "เอยส่งเรื่องให้ทีมตรวจสอบจัดหาสเปกที่ต้องการแล้วค่ะ แล้วจะแจ้งกลับนะคะ"
            : "I have asked our team to check sourcing for that exact specification.")
          : (lang === "th"
            ? "เอยยังยืนยันสินค้าตามสเปกนี้ไม่ได้ค่ะ รบกวนให้ทีมตรวจสอบเพิ่มเติมนะคะ"
            : "I could not verify that exact specification. Our team needs to check it.");
      }
      if (!guidedAnswer && exactProduct && (!isQuoteRequest || quantity == null)) {
        const minimum = Math.max(1, Math.ceil(Number(exactProduct.min_order_qty) || 1));
        priceLookupQuantity = quantity == null || quantity < minimum ? minimum : quantity;
        try {
          const priced = await getExactPrice(admin, { sku: exactProduct.sku, qty: priceLookupQuantity }, conversationId);
          const candidate = priced.response as Record<string, unknown>;
          priceResult = isSuccessfulExactPriceResult(candidate)
            && String(candidate.sku).toUpperCase() === String(exactProduct.sku).toUpperCase()
            && Number(candidate.quantity) === priceLookupQuantity ? candidate : null;
          if (priceResult) priceSpecialDiscount = priced.specialDiscount ?? null;
        } catch (error) {
          console.warn("guided exact price lookup failed", { request_id: telemetry.requestId, error: (error as Error).message });
        }
        guidedAnswer = guidedExactProductAnswer(exactProduct, quantity, priceResult, lang, quoteSelectedItemOnly, priceSpecialDiscount);
      }
      if (guidedAnswer && guided) {
        const toolCalls: Array<{
          name: string; args: Record<string, unknown>; result_summary: string;
          result_meta: { disposition: string; selection_required: boolean };
        }> = [{
          name: "find_products",
          args: { query: guided.lookupQuery },
          result_summary: JSON.stringify(guided.result).slice(0, 200),
          result_meta: { disposition: guided.escalate ? "unresolved" : guided.result?.selection_required ? "needs_selection" : "resolved",
            selection_required: guided.result?.selection_required === true },
        }];
        if (leadResult && leadExecuted) toolCalls.push({
          name: "capture_lead",
          args: { interest: guided.lookupQuery, note: query },
          result_summary: JSON.stringify(leadResult).slice(0, 200),
          result_meta: { disposition: "unresolved", selection_required: false },
        });
        if (priceResult) toolCalls.push({
          name: "get_exact_price",
          args: { sku: exactProduct?.sku, qty: priceLookupQuantity },
          result_summary: JSON.stringify(priceResult).slice(0, 200),
          result_meta: { disposition: "resolved", selection_required: false },
        });
        const firstTokenMs = Date.now() - telemetry.startedAt;
        const formattedGuided = enforceNumberedProductList(guidedAnswer);
        const guidedLines = formattedGuided.split(/\r?\n/).filter((l) => /^\s*\d{1,2}\.\s+/.test(l));
        const guidedQuickReplies = guidedLines.length > 0 ? buildQuickRepliesFromOptions(guidedLines) : null;
        send({ type: "text", chunk: formattedGuided });
        if (conversationId && persistMessages) {
          await saveMessage(admin, conversationId, "bot", formattedGuided, {
            model: "catalog:guided_selection", channel,
            tool_calls: toolCalls.map((call) => ({ name: call.name, args: call.args })),
          });
        }
        send({ type: "done", sources: [], tokens: zeroTokens(), elapsed_ms: zeroElapsed(), model: "catalog:guided_selection", tool_calls: toolCalls, request_id: telemetry.requestId, conversation_id: conversationId, channel, read_only: readOnly, quick_replies: guidedQuickReplies && guidedQuickReplies.length > 0 ? guidedQuickReplies : null, active_item: exactProduct?.sku ? { source: "catalogue", sku: exactProduct.sku } : null });
        scheduleSimpleRun("catalog:guided_selection", "ok", firstTokenMs, toolCalls.map((call) => call.name), Date.now() - guidedStartedAt, toolCalls.length);
        return;
      }
    } catch (error) {
      console.warn("guided catalog lookup failed", { request_id: telemetry.requestId, error: (error as Error).message });
    }
  }

  const setupStartedAt = Date.now();
  const learningSettings = await getLearningSettings(admin);
  // Load conversation memory first if needed so we can merge structured_state into
  // multi-turn facet queries and history-aware RAG query contextualization.
  const [
    geminiKey,
    openaiKey,
    persona,
    conversationMemory,
    approvedGuidance,
    trustedCustomerContext,
  ] = await Promise.all([
    getGeminiKey(admin),
    getOpenAIKey(admin),
    getPersonaPrompt(admin, channel),
    loadConversationMemory(admin, conversationId, learningSettings),
    loadApprovedLearningGuidance(admin, query, learningSettings),
    loadTrustedCustomerContext(admin, trustedConversationId, learningSettings),
  ]);
  if (!geminiKey) throw new Error(MSG[lang].geminiKeyMissing);

  const ragRoutingQuery = guidedQuery
    ?? (activeQuery !== query ? activeQuery : mergeFacetOnlyProductQuery(query, productHistory, conversationMemory?.structured_state ?? null));
  const requestToolDefinitions = selectToolDefinitions(ragRoutingQuery, productHistory, images.length > 0);
  const requestToolCount = requestToolDefinitions.length > 0
    ? ((requestToolDefinitions[0] as { functionDeclarations?: unknown[] }).functionDeclarations?.length ?? 0)
    : 0;
  const isFaqQuery = Boolean(query && FAQ_HINT_RE.some((p) => p.test(query)));
  const recentProductFollowup = productHistory.slice(-4).some((h) => PRODUCT_TOOL_RE.test(h.content) || shouldSkipRAG(h.content));
  const skipKnowledgeByRoute = TOKEN_OPTIMIZATION_ENABLED && !isFaqQuery && (
    SIMPLE_ACK_RE.test(query.trim())
    || isCallbackRequest(query)
    || PRODUCT_TOOL_RE.test(ragRoutingQuery)
    || (PRICE_TOOL_RE.test(normalizeProductTypos(query)) && recentProductFollowup)
    || (latestTurn.kind === "follow_up" && /^[#P]?\s*\d{1,5}[A-Z]?(?:\s*(?:ครับ|ค่ะ|คะ|[ก-๙]{1,8}))?$/iu.test(query.trim()))
  );
  const shouldRetrieveKnowledge = Boolean(
    query
    && images.length === 0
    && (isFaqQuery || !shouldSkipRAG(ragRoutingQuery))
    && !skipKnowledgeByRoute
  );

  // History-aware RAG query contextualizer: combine active product/topic from
  // structured_state + recent turns when the query is short or uses pronouns,
  // but keep FAQ/policy queries clean so prior product names do not dilute KB hits.
  const isShortOrPronounQuery = query.length <= 60
    || /(?:อันนี้|ตัวนี้|รุ่นนี้|อันนั้น|ตัวนั้น|แล้ว|ส่งกี่วัน|ใช้เวลากี่วัน|กี่วันถึง|ขั้นต่ำ|รับประกัน|ชำระเงิน|ยังไง|เท่าไหร่)/iu.test(query);
  const stateTopic = latestTurn.kind === "follow_up"
    ? (conversationMemory?.structured_state?.products?.at(-1)?.name
      || conversationMemory?.structured_state?.active_intent
      || conversationMemory?.topics?.[0]
      || "")
    : "";
  const recentUserSnippets = productHistory
    .filter((h) => h.role === "user")
    .slice(-2)
    .map((h) => h.content.slice(0, 120));
  const cleanFaqSearchQuery = query
    .replace(/บริษัท\s+[^\n]{1,120}\s+จำกัด[^\n]*/gu, " ")
    .replace(/ที่อยู่\s*[:：]?[^\n]*/gu, " ")
    .replace(/\s+/g, " ")
    .trim() || query;
  const ragSearchQuery = isFaqQuery
    ? cleanFaqSearchQuery
    : isShortOrPronounQuery
    ? [stateTopic, ...recentUserSnippets, query].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 600)
    : query;

  const setupMs = Date.now() - setupStartedAt;

  send({ type: "status", message: "thinking", channel });
  let embed_ms = 0;
  let search_ms = 0;
  let embeddingModelUsed: string | null = null;
  let embeddingVersionUsed: string | null = null;
  let matchedRows: Array<{ id: string; content: string; metadata: unknown; similarity: number; source_path: string; tags: string[]; title: string | null }> = [];
  let expandedRows: Array<{ source_path: string; chunk_index: number; title: string | null; content: string }> = [];
  let forcedRows: Array<{ source_path: string; chunk_index: number; title: string | null; content: string }> = [];
  let contextText: string | null = null;

  const isPureContactOnly = Boolean(query) && CONTACT_KB_RE.test(query) && !SHIPPING_KB_RE.test(query) && !LEAD_TIME_KB_RE.test(query) && !PRICE_VALIDITY_KB_RE.test(query) && !LOCATION_RE.test(query) && isPureFaqQuery(query);
  if (shouldRetrieveKnowledge) {
    if (!isPureContactOnly) {
      const embedRes = await embedQueryWithFallback({
        geminiKey,
        openaiKey,
        text: ragSearchQuery,
        taskType: "RETRIEVAL_QUERY",
        allowNull: true,
      });
      embed_ms = embedRes.elapsedMs;
      if (embedRes.provider) {
        embeddingModelUsed = embedRes.model;
        embeddingVersionUsed = embedRes.provider === "gemini" ? "gemini-1536-v1" : "openai-1536-v1";
      }
      const vectorStr = embedRes.vector ? JSON.stringify(embedRes.vector) : null;

      const t1 = Date.now();
      let matches: unknown[] | null = null;
      const { data: hybridData, error: hybridErr } = await admin.rpc("match_knowledge_hybrid", {
        query_text: ragSearchQuery,
        query_embedding: vectorStr,
        match_threshold: matchThreshold,
        match_count,
        filter_language: lang,
        filter_visibility: "public",
      });
      if (hybridErr) {
        if ((hybridErr.code === "42883" || hybridErr.code === "PGRST202") && vectorStr) {
          const { data: legacyData, error: legacyErr } = await admin.rpc("match_knowledge", {
            query_embedding: vectorStr,
            match_threshold: matchThreshold,
            match_count,
            filter_language: lang,
            filter_visibility: "public",
          });
          if (legacyErr) throw legacyErr;
          matches = legacyData as unknown[];
        } else if (hybridErr.code !== "42883" && hybridErr.code !== "PGRST202") {
          throw hybridErr;
        }
      } else {
        matches = hybridData as unknown[];
      }
      matchedRows = (matches ?? []) as typeof matchedRows;
      const sourcePaths = [...new Set(matchedRows.map((m) => m.source_path))];
      if (TOKEN_OPTIMIZATION_ENABLED) {
        // Hybrid search already returns the most relevant chunks. Sending every
        // chunk from every matched document caused the largest prompt spikes.
        expandedRows = matchedRows.slice(0, MAX_CONTEXT_CHUNKS).map((row, index) => ({
          source_path: row.source_path,
          chunk_index: index,
          title: row.title,
          content: row.content,
        }));
      } else if (sourcePaths.length > 0) {
        const { data: all, error: allErr } = await admin
          .from("knowledge_chunks").select("source_path, chunk_index, title, content")
          .in("source_path", sourcePaths).eq("visibility", "public")
          .order("source_path", { ascending: true }).order("chunk_index", { ascending: true });
        if (allErr) throw allErr;
        expandedRows = ((all ?? []) as typeof expandedRows).slice(0, MAX_CONTEXT_CHUNKS);
      }
      search_ms = Date.now() - t1;
    }

    // Critical company/payment queries bypass RAG via the approved-master gate.

    // ── Forced retrieval for location / map / address queries ─────────────
    // Short or misspelled Thai queries can fall below the vector threshold
    // (for example "ขอโลเคชั้น"). Always inject the approved public location
    // document when the intent is unambiguous.
    const isSellerLocationAsk = LOCATION_RE.test(query) && (
      !SHIPPING_KB_RE.test(query)
      || /โลเคช|แผนที่|ที่อยู่(?:บริษัท|ร้าน|ทางร้าน|โรงงาน)|บริษัทอยู่ไหน|อยู่ที่ไหน/iu.test(query)
    );
    if (query && isSellerLocationAsk) {
      const locationAlreadyLoaded = expandedRows.some(
        (r) => /location|แผนที่|ที่ตั้ง|ที่อยู่/i.test(r.source_path)
      );
      if (!locationAlreadyLoaded) {
        const { data: locationDocs, error: locationErr } = await admin
          .from("knowledge_chunks")
          .select("source_path, chunk_index, title, content")
          .or("source_path.ilike.%location%,source_path.ilike.%แผนที่%")
          .eq("visibility", "public")
          .order("source_path", { ascending: true })
          .order("chunk_index", { ascending: true })
          .limit(MAX_CONTEXT_CHUNKS);
        if (locationErr) throw locationErr;
        if (locationDocs && locationDocs.length > 0) {
          forcedRows = locationDocs;
          expandedRows = [...locationDocs, ...expandedRows].slice(0, MAX_CONTEXT_CHUNKS);
        }
      }
    }
    // ── End forced location retrieval ─────────────────────────────────────

    // ── Forced retrieval for shipping fees & production/delivery lead time ──
    if (query && SHIPPING_KB_RE.test(query)) {
      const shippingAlreadyLoaded = expandedRows.some(
        (r) => /ค่าส่ง|ค่าจัดส่ง|ส่งฟรี/.test(r.content)
      );
      if (!shippingAlreadyLoaded) {
        const { data: shippingDocs, error: shippingErr } = await admin
          .from("knowledge_chunks")
          .select("source_path, chunk_index, title, content")
          .ilike("source_path", "%คำถามทั่วไป%")
          .eq("visibility", "public")
          .order("source_path", { ascending: true })
          .order("chunk_index", { ascending: true })
          .limit(3);
        if (shippingErr) throw shippingErr;
        if (shippingDocs && shippingDocs.length > 0) {
          const prioritizedShipping = [...shippingDocs].sort((a, b) =>
            Number(/ค่าส่ง|ค่าจัดส่ง|ส่งฟรี/.test(b.content)) - Number(/ค่าส่ง|ค่าจัดส่ง|ส่งฟรี/.test(a.content))
          );
          forcedRows = [...forcedRows, ...prioritizedShipping];
          expandedRows = [...prioritizedShipping, ...expandedRows].slice(0, MAX_CONTEXT_CHUNKS);
        }
      }
    }
    if (query && LEAD_TIME_KB_RE.test(query)) {
      const leadTimeAlreadyLoaded = expandedRows.some(
        (r) => /วันทำการ|สั่งผลิต/.test(r.content)
      );
      if (!leadTimeAlreadyLoaded) {
        const { data: leadTimeDocs, error: leadTimeErr } = await admin
          .from("knowledge_chunks")
          .select("source_path, chunk_index, title, content")
          .or("source_path.ilike.%คำถามที่พบบ่อย%,source_path.ilike.%คำถามทั่วไป%")
          .eq("visibility", "public")
          .order("source_path", { ascending: true })
          .order("chunk_index", { ascending: true })
          .limit(4);
        if (leadTimeErr) throw leadTimeErr;
        if (leadTimeDocs && leadTimeDocs.length > 0) {
          const prioritized = [...leadTimeDocs].sort((a, b) =>
            Number(/วันทำการ|สั่งผลิต/.test(b.content)) - Number(/วันทำการ|สั่งผลิต/.test(a.content))
          );
          forcedRows = [...forcedRows, ...prioritized];
          expandedRows = [...prioritized, ...expandedRows].slice(0, MAX_CONTEXT_CHUNKS);
        }
      }
    }
    if (query && PRICE_VALIDITY_KB_RE.test(query)) {
      const isPureValidity = !SHIPPING_KB_RE.test(query) && !LEAD_TIME_KB_RE.test(query);
      let validityRows = expandedRows.filter(
        (r) => /ยืนราคา|อายุใบเสนอราคา/.test(r.content)
      );
      if (validityRows.length === 0) {
        const { data: validityDocs, error: validityErr } = await admin
          .from("knowledge_chunks")
          .select("source_path, chunk_index, title, content")
          .ilike("source_path", "%ยืนราคา%")
          .eq("visibility", "public")
          .order("source_path", { ascending: true })
          .order("chunk_index", { ascending: true })
          .limit(3);
        if (validityErr) throw validityErr;
        if (validityDocs && validityDocs.length > 0) {
          forcedRows = [...forcedRows, ...validityDocs];
          validityRows = validityDocs;
        }
      }
      if (validityRows.length > 0) {
        expandedRows = isPureValidity
          ? validityRows
          : [...validityRows, ...expandedRows].slice(0, MAX_CONTEXT_CHUNKS);
      }
    }
    if (query && CONTACT_KB_RE.test(query)) {
      const isPureContact = !SHIPPING_KB_RE.test(query) && !LEAD_TIME_KB_RE.test(query) && !PRICE_VALIDITY_KB_RE.test(query) && !LOCATION_RE.test(query);
      const asksCnc = /\bcnc\b|งานกลึง|งานกัด/i.test(query);
      let contactRows = expandedRows.filter(
        (r) => /เบอร์โทรติดต่อ|ช่องทางในการติดต่อ|LineOA|ติดต่อคุณ/i.test(r.content)
          && (!asksCnc || /cnc|คุณ\s*แจ๊ค|08\s*1144\s*2000/i.test(r.content))
      );
      if (contactRows.length === 0) {
        const pathFilter = asksCnc
          ? "source_path.ilike.%งาน-cnc%,source_path.ilike.%คำถามที่พบบ่อย%"
          : "source_path.ilike.%คำถามที่พบบ่อย%";
        const { data: contactDocs, error: contactErr } = await admin
          .from("knowledge_chunks")
          .select("source_path, chunk_index, title, content")
          .or(pathFilter)
          .eq("visibility", "public")
          .order("source_path", { ascending: true })
          .order("chunk_index", { ascending: true })
          .limit(6);
        if (contactErr) throw contactErr;
        if (contactDocs && contactDocs.length > 0) {
          const matched = contactDocs.filter((r) =>
            /เบอร์โทรติดต่อ|ช่องทางในการติดต่อ|LineOA|ติดต่อคุณ/i.test(r.content)
          );
          if (matched.length > 0) {
            forcedRows = [...forcedRows, ...matched];
            contactRows = matched;
          }
        }
      }
      if (contactRows.length > 0) {
        expandedRows = isPureContact
          ? contactRows
          : [...contactRows, ...expandedRows].slice(0, MAX_CONTEXT_CHUNKS);
      }
    }

    if (query && SHIPPING_KB_RE.test(query) && !/วันส่งของ|ผลิตเสร็จหรือยัง|ส่งเมื่อไหร่|ส่งวันไหน|ตามสินค้า/u.test(query)) {
      expandedRows = expandedRows.map((row) => {
        if (!/(?:#สอบถามวันส่งของ|ขอเช็คสต๊อก)/u.test(row.content) || !/ค่าส่ง|ค่าจัดส่ง|ส่งฟรี/u.test(row.content)) {
          return row;
        }
        const shippingSections = row.content
          .split(/(?=^#{1,3}\s*)/m)
          .filter((sec) => /ค่าส่ง|ค่าจัดส่ง|ส่งฟรี|ขนส่ง|\bflash\b/iu.test(sec));
        return shippingSections.length > 0 ? { ...row, content: shippingSections.join("\n\n") } : row;
      });
    }

    if (expandedRows.length > 0) {
      if (TOKEN_OPTIMIZATION_ENABLED) {
        const seen = new Set<string>();
        expandedRows = expandedRows.filter((row) => {
          const key = `${row.source_path}\u0000${row.content}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, MAX_CONTEXT_CHUNKS);
      }
      const bySource = new Map<string, typeof expandedRows>();
      for (const r of expandedRows) {
        const arr = bySource.get(r.source_path) ?? [];
        arr.push(r); bySource.set(r.source_path, arr);
      }
      const blocks: string[] = [];
      let i = 1;
      for (const [sp, rows] of bySource) {
        const title = rows[0]?.title ? " — " + rows[0].title : "";
        const prefix = `[ที่มา ${i}: ${sp}${title}]\n`;
        const usedChars = blocks.join("\n\n---\n\n").length;
        const separatorChars = blocks.length > 0 ? "\n\n---\n\n".length : 0;
        const remaining = TOKEN_OPTIMIZATION_ENABLED
          ? MAX_KNOWLEDGE_CONTEXT_CHARS - usedChars - separatorChars - prefix.length
          : Number.POSITIVE_INFINITY;
        if (remaining <= 0) break;
        const bodyTxt = rows.map((r) => r.content).join("\n\n").slice(0, remaining);
        blocks.push(`${prefix}${bodyTxt}`); i++;
      }
      contextText = blocks.join("\n\n---\n\n");
    }
  } else {
    send({ type: "status", message: images.length > 0 ? "vision" : "rag_skipped_product_query" });
  }

  const isBroadOverviewQuery = Boolean(
    query
    && images.length === 0
    && GROUP_TOOL_RE.test(query)
    && !activeContext.identity
    && !QUOTE_TOOL_RE.test(query),
  );
  let overviewGroupBlock = "";
  const preFetchedToolCalls: Array<{ name: string; args: Record<string, unknown>; result_summary?: string }> = [];
  if (isBroadOverviewQuery) {
    try {
      const [groupsRes, catsRes] = await Promise.all([
        listProductGroups(admin),
        listCategories(admin),
      ]);
      preFetchedToolCalls.push(
        { name: "list_product_groups", args: {}, result_summary: JSON.stringify(groupsRes).slice(0, 200) },
        { name: "list_categories", args: {}, result_summary: JSON.stringify(catsRes).slice(0, 200) },
      );
      overviewGroupBlock = `[verified catalog overview]\n${JSON.stringify({ groups: groupsRes, categories: catsRes }).slice(0, 2400)}`;
    } catch { /* fallback to tool call inside loop */ }
  }

  const geminiRoute = selectGeminiRoute({
    query,
    images,
    history: productHistory,
    hasProductHint: shouldSkipRAG(ragRoutingQuery) || PRODUCT_TOOL_RE.test(ragRoutingQuery) || PRICE_TOOL_RE.test(query) || recentProductFollowup,
    needsQuote: QUOTE_TOOL_RE.test(ragRoutingQuery),
    hasKnowledgeContext: Boolean(contextText),
  });

  // Implicit Context Caching: immutable static prefix in systemInstruction,
  // dynamic turn context blocks appended in the user turn block.
  const pureFaqTurn = images.length === 0 && isPureFaqQuery(ragRoutingQuery);
  const allowedToolNames = new Set<string>(
    requestToolDefinitions.flatMap((t) =>
      ((t as { functionDeclarations?: Array<{ name?: string }> }).functionDeclarations ?? [])
        .map((d) => String(d.name ?? ""))
        .filter(Boolean),
    ),
  );
  const staticSystemPrompt = buildStaticSystemPrompt(
    persona,
    lang,
    pureFaqTurn,
  );
  const dynamicContextBlocks = buildDynamicContextBlocks(
    contextText,
    conversationMemory,
    approvedGuidance,
    images.length > 0 ? trustedCustomerContext
      : trustedCustomerContext && { ...trustedCustomerContext, history: [] },
    learningSettings.structured_memory_enabled,
    activeItemPrompt(activeContext) ? [activeItemPrompt(activeContext), overviewGroupBlock].filter(Boolean).join("\n\n") : overviewGroupBlock,
    images.length > 0 ? IMAGE_KIND_INSTRUCTION : "",
    latestTurn.kind === "follow_up",
  );
  const cachePrompt = buildCacheFriendlyPrompt({
    staticSystemPrompt,
    dynamicBlocks: dynamicContextBlocks,
    appendDynamicToSystem: false,
  });

  const ledger = createFactLedger();
  if (contextText) recordContextFacts(ledger, contextText);
  if (query) recordContextFacts(ledger, query);
  if (typeof activeContext.identity === "string" && /^[A-Z0-9._/-]{6,32}$/i.test(activeContext.identity.trim())) {
    ledger.allowedSkus.add(activeContext.identity.trim().toUpperCase());
  }
  if (latestTurn.kind === "follow_up") {
    for (const prod of conversationMemory?.structured_state?.products ?? []) {
      if (prod?.sku) ledger.allowedSkus.add(String(prod.sku).toUpperCase());
    }
  }
  if (trustedCustomerContext?.history) {
    for (const h of trustedCustomerContext.history) {
      if (h.sku) ledger.allowedSkus.add(h.sku.toUpperCase());
    }
  }
  const kbPublicPhones = new Set<string>();
  for (const row of [...matchedRows, ...forcedRows, ...expandedRows]) {
    const metaText = `${row.source_path ?? ""} ${row.content ?? ""}`;
    if (/เลข(?:ที่)?บัญชี|บัญชีธนาคาร|พร้อมเพย์|prompt\s*pay|scb|kbank|ไทยพาณิชย์|กสิกร/iu.test(metaText)) continue;
    for (const match of metaText.matchAll(/(?:^|[^\d])(0[ \t]*[2689](?:[ \t.-]*\d){6,8})(?=$|[^\d])/gu)) {
      const phone = match[1]?.trim();
      if (phone) kbPublicPhones.add(phone);
    }
  }
  const getCriticalAllowedNumbers = () => [...new Set([...ledger.allowedSkus, ...kbPublicPhones])];
  const getCriticalAllowedImageUrls = () => [...(ledger.allowedImageUrls ?? [])];

  const generationStartedAt = Date.now();
  const defaultImgPrompt = lang === "en"
    ? "The customer sent this image. Please inspect it according to image rules."
    : "ลูกค้าส่งรูปภาพนี้มา ช่วยตรวจสอบตามกฎการจัดการรูปภาพ";
  const userTurnText = guidedQuery && guidedQuery !== query
    ? `${query}\n[สินค้าในตัวเลือกที่ลูกค้าหมายถึง: ${guidedQuery}]`
    : query || defaultImgPrompt;
  const userParts: Array<Record<string, unknown>> = [
    ...(cachePrompt.userContextBlock ? [{ text: cachePrompt.userContextBlock }] : []),
    { text: userTurnText },
  ];
  for (const im of images) userParts.push({ inlineData: { mimeType: im.mimeType, data: im.data } });
  const contents: unknown[] = [
    ...productHistory.map((h) => ({ role: h.role === "user" ? "user" : "model", parts: [{ text: h.content }] })),
    { role: "user", parts: userParts },
  ];
  const usage = zeroTokens();
  const allToolCalls: Array<{
    name: string;
    args: Record<string, unknown>;
    result_summary?: string;
    result_meta?: ToolResultMeta;
  }> = [...preFetchedToolCalls];
  const memoryToolOutcomes: MemoryToolOutcome[] = [];
  let usedModel = geminiRoute.primaryModel;
  let fullAnswer = "";
  let criticalAnswer = false;
  let hybridRescued = false;
  let firstTokenMs: number | null = null;
  let llm_ms = 0;
  let tool_ms = 0;
  let toolIterations = 0;
  // Keep generated text private until all tool results and deterministic
  // guards have chosen the final answer. This keeps streamed and persisted
  // text identical even when a later lookup requires product clarification.
  const appendAnswer = (chunk: string) => {
    if (chunk && firstTokenMs === null) firstTokenMs = Date.now() - telemetry.startedAt;
    fullAnswer += chunk;
  };

  // Buffer each model iteration until its tool results are known. Product
  // selection is then enforced by code, so an eager model cannot create a lead
  // or quote while size/grit details are still missing.
  const normText = (s: string) => s.replace(/\s+/g, "").replace(/[.,!?;:()\[\]"'`~\-—·]/g, "");
  const appendDistinctAnswer = (candidate: string) => {
    if (!candidate) return;
    const a = normText(fullAnswer);
    const b = normText(candidate);
    const duplicate = a.length > 0 && b.length > 0 && (a.includes(b) || b.includes(a));
    if (duplicate) return;
    const sepNeeded = fullAnswer.trim() && !fullAnswer.endsWith("\n");
    appendAnswer((sepNeeded ? "\n" : "") + candidate);
  };
  const contextualProductQuery = ragRoutingQuery;
  const hasContextualProductQuery = !(images.length > 0 && !query) && contextualProductQuery !== query;
  console.info("chat token budget", {
    optimization_enabled: TOKEN_OPTIMIZATION_ENABLED,
    route_tier: geminiRoute.tier,
    primary_model: geminiRoute.primaryModel,
    history_items: productHistory.length,
    history_chars: productHistory.reduce((total, item) => total + item.content.length, 0),
    context_chars: contextText?.length ?? 0,
    tool_count: requestToolCount,
  });
  let productSelectionPending = false;
  // Raw-request lower bound, captured before tools run. This prevents one
  // successful lookup from authorizing a partial answer to a multi-item ask.
  const requestedProductItemCount = inferRequestedProductItemCount(query);
  const exactPriceEligibleSkus = new Set<string>();
  // Request-local only: stale tool results from conversation history never
  // authorize a current price. Each outcome is bound to its SKU + quantity.
  const exactPriceOutcomes = new Map<string, unknown | null>();
  let exactPriceSpecialDiscount: { percent: number | null; hasSpecialPrice: boolean } | null = null;
  let verifiedExactProduct: Record<string, unknown> | null = null;
  let verifiedZeroStockProduct: Record<string, unknown> | null = null;
  let trustedQuoteResult: unknown = null;
  let quoteCustomerDetailsRequired = false;
  generationLoop: for (let iter = 0; iter < MAX_TOOL_ITERATIONS; iter++) {
    let iterText = "";
    const llmStartedAt = Date.now();
    const r = await streamGeminiWithRoute({
      apiKey: geminiKey,
      route: geminiRoute,
      systemPrompt: cachePrompt.systemInstruction,
      contents,
      tools: requestToolDefinitions,
      onText: (chunk: string) => {
        if (chunk && firstTokenMs === null) firstTokenMs = Date.now() - telemetry.startedAt;
        iterText += chunk;
      },
      forceZeroThinking: images.length > 0 && iter === 0,
    });
    llm_ms += Date.now() - llmStartedAt;
    usedModel = r.model;
    usage.prompt_tokens += r.usage.prompt_tokens;
    usage.completion_tokens += r.usage.completion_tokens;
    usage.total_tokens += r.usage.total_tokens;
    let classificationKind: unknown = null;
    let extractedImageProductQuery = "";
    let imageReviewNeeded = false;
    if (images.length > 0 && iter === 0) {
      const classifications = r.toolCalls.filter((call) => call.name === "classify_inbound_image");
      classificationKind = classifications.some(call => call.args.kind === "payment_receipt") ? "payment_receipt"
        : classifications.some(call => call.args.kind === "salary_or_financial_doc") ? "salary_or_financial_doc"
        : classifications.length > 1 ? "other"
        : classifications[0]?.args.kind;
      const imageTurn = inspectImageTurn(iterText, classificationKind);
      imageReviewNeeded = imageTurn.review;
      if (imageTurn.review) {
        // No tool from this completion has run. Slips and ambiguous images
        // create only a review task; never a sales lead, quote or OCR readback.
        const reviewed = await resolveCriticalReply(admin, {
          intent: imageTurn.kind, query, answer: "", images, conversationId, channel, lang, readOnly,
        });
        fullAnswer = reviewed.answer;
        criticalAnswer = true;
        break;
      }
      iterText = imageTurn.answer;
      if (classificationKind === "product_with_text") {
        extractedImageProductQuery = sanitizeImageProductQuery(classifications[0]?.args?.product_search_query);
      }
    }
    if (hasCriticalClaim(iterText, { customerQuery: query, allowedNumbers: getCriticalAllowedNumbers(), allowedImageUrls: getCriticalAllowedImageUrls() })) {
      const reviewed = await resolveCriticalReply(admin, {
        query, answer: iterText, images, conversationId, channel, lang, readOnly, allowedNumbers: getCriticalAllowedNumbers(), allowedImageUrls: getCriticalAllowedImageUrls(),
      });
      fullAnswer = reviewed.answer;
      criticalAnswer = true;
      break;
    }
    const effectiveToolCalls = [...r.toolCalls];
    const modelTurnParts = [...r.allParts];
    if (
      images.length > 0 && iter === 0 && !imageReviewNeeded && classificationKind === "product_with_text"
      && extractedImageProductQuery
      && !effectiveToolCalls.some((call) => call.name === "find_products" || call.name === "get_product_detail")
    ) {
      const injectedCall = { name: "find_products", args: { query: extractedImageProductQuery } };
      effectiveToolCalls.push(injectedCall);
      modelTurnParts.push({ functionCall: injectedCall });
    }
    if (effectiveToolCalls.length === 0) {
      appendDistinctAnswer(iterText);
      break;
    }
    toolIterations += 1;
    contents.push({ role: "model", parts: modelTurnParts });
    const toolsStartedAt = Date.now();
    const responseParts: Array<{ functionResponse: { name: string; response: unknown } }> = new Array(effectiveToolCalls.length);
      let forcedSelectionQuestion: string | null = null;
    for (const { call, index } of prioritizeProductToolCalls(effectiveToolCalls)) {
      const effectiveArgs = call.name === "find_products" && hasContextualProductQuery
        ? { ...call.args, query: contextualProductQuery }
        : call.args;
      if (["capture_lead", "request_quote"].includes(call.name)
        && hasCriticalClaim([effectiveArgs.interest, effectiveArgs.note].filter(Boolean).join(" "), { customerQuery: query, allowedNumbers: getCriticalAllowedNumbers() })) {
        const reviewed = await resolveCriticalReply(admin, { query, answer: "Bank account: unverified tool note", images, conversationId, channel, lang, readOnly });
        fullAnswer = reviewed.answer;
        criticalAnswer = true;
        break generationLoop;
      }
      let result: unknown;
      let executed = false;
      let dispatchResultMeta: ToolResultMeta | undefined;
      const readOnlyDecision = readOnlyToolDecision(call.name, readOnly);
      const readOnlySuppressed = !readOnlyDecision.execute && readOnlyDecision.recordSuppressed;
      // Only an unresolved variant selection blocks workflow mutations. A
      // resolved lookup may legitimately be followed by a bulk lead, explicit
      // callback, draft quote, or quote-customer link in the same model turn.
      if (!allowedToolNames.has(call.name)) {
        result = {
          ok: false,
          suppressed: true,
          reason: "tool_not_allowed_for_turn",
          message: "ตอบจาก [knowledge base context] โดยตรง ห้ามเรียกเครื่องมือนี้",
        };
      } else if (call.name === "classify_inbound_image") {
        result = { ok: true, classification_only: true };
      } else if (readOnlySuppressed) {
        result = readOnlyDecision.result;
      } else if (
        call.name === "get_exact_price" &&
        !exactPriceEligibleSkus.has(String(effectiveArgs.sku ?? "").trim().toUpperCase())
      ) {
        result = {
          ok: false,
          suppressed: true,
          reason: "exact_product_lookup_required",
          message: "ให้เรียก find_products หรือ get_product_detail จนยืนยัน SKU ที่ตรงเพียงรายการเดียวก่อนตรวจราคา",
        };
      } else if (shouldSuppressToolForProductSearch(
        call.name,
        productSelectionPending ? "needs_selection" : "none",
      )) {
        result = { ok: false, suppressed: true, reason: "product_selection_or_lookup_already_handled" };
      } else {
        send({ type: "tool_call", name: call.name, args: effectiveArgs });
        if (conversationId && telemetry.turnToken && !await currentConversationTurn(admin, conversationId, telemetry.turnToken)) throw new Error("conversation_turn_stale");
        const dispatched = await dispatchTool(admin, call.name, effectiveArgs, send, channel, conversationId, query, images.length > 0, productHistory, trustedQuoteHistory);
        result = dispatched.response;
        if (call.name === "get_exact_price") {
          const request = normalizeExactPriceRequest(effectiveArgs.sku, effectiveArgs.qty);
          if (request.ok) {
            const requestKey = `${request.sku}\u0000${request.quantity}`;
            exactPriceOutcomes.set(requestKey, isSuccessfulExactPriceResult(result) ? result : null);
            if (isSuccessfulExactPriceResult(result)) {
              recordExactPrice(ledger, result);
              if (dispatched.specialDiscount?.hasSpecialPrice && (!exactPriceSpecialDiscount
                || Number(dispatched.specialDiscount.percent ?? 0) > Number(exactPriceSpecialDiscount.percent ?? 0))) {
                exactPriceSpecialDiscount = dispatched.specialDiscount;
              }
            }
          }
        } else if (call.name === "request_quote") {
          if (isTrustedQuoteResult(result)) {
            trustedQuoteResult = result;
            recordQuoteResult(ledger, result);
          } else if ((result as Record<string, unknown> | null)?.customer_details_required === true) {
            quoteCustomerDetailsRequired = true;
          }
        } else if (call.name === "get_group_members" && result && typeof result === "object") {
          const members = (result as Record<string, unknown>).members;
          if (Array.isArray(members)) recordProductRows(ledger, members);
        }
        if (call.name === "get_exact_price" && dispatched.resultMeta) {
          // Keep customer identity/provenance server-side. tool_calls are part
          // of the public rag-chat response, so this metadata must not be
          // copied into allToolCalls or the Gemini function response.
          console.info("get_exact_price provenance", {
            conversation_id: conversationId,
            sku: String(effectiveArgs.sku ?? "").trim().toUpperCase(),
            price_source: dispatched.resultMeta.price_source,
            personalized_allowed: dispatched.resultMeta.personalized_allowed,
            pricing_context_reason: dispatched.resultMeta.reason,
          });
        } else {
          dispatchResultMeta = dispatched.resultMeta;
        }
        executed = true;
      }
      const modelResult = TOKEN_OPTIMIZATION_ENABLED
        ? compactToolResultForModel(result)
        : result;
      responseParts[index] = { functionResponse: { name: call.name, response: modelResult } };

      let resultMeta: ToolResultMeta | undefined = dispatchResultMeta;
      if (call.name === "find_products" || call.name === "get_product_detail") {
        verifiedExactProduct = null;
        verifiedZeroStockProduct = null;
        const lookupDisposition = productSearchDisposition(result);
        if (lookupDisposition === "needs_selection") productSelectionPending = true;
        const selection = result && typeof result === "object" ? result as Record<string, unknown> : null;
        if (selection?.hybrid_rescued === true) hybridRescued = true;
        const productRows = Array.isArray(selection?.products)
          ? selection.products as Array<Record<string, unknown>>
          : [];
        const clarificationRows = Array.isArray(selection?.clarification_candidates)
          ? selection.clarification_candidates as Array<Record<string, unknown>>
          : [];
        if (productRows.length > 0) recordProductRows(ledger, productRows);
        if (clarificationRows.length > 0) recordProductRows(ledger, clarificationRows);
        if (typeof selection?.sku === "string") recordProductRows(ledger, [selection]);
        const selectedSkus = [
          typeof selection?.sku === "string" ? selection.sku : "",
          ...productRows.map((product) => typeof product.sku === "string" ? product.sku : ""),
          ...clarificationRows.map((product) => typeof product.sku === "string" ? product.sku : ""),
        ]
          .filter((sku, skuIndex, skus) => sku && skus.indexOf(sku) === skuIndex)
          .slice(0, 12);
        if (lookupDisposition === "resolved" && selectedSkus.length === 1) {
          exactPriceEligibleSkus.add(selectedSkus[0].trim().toUpperCase());
          const exactProduct = productRows.length === 1 ? productRows[0]
            : selection?.sku === selectedSkus[0] ? selection : null;
          verifiedExactProduct = exactProduct;
          verifiedZeroStockProduct = exactProduct?.stock === 0 ? exactProduct : null;
        }
        resultMeta = {
          ...resultMeta,
          disposition: lookupDisposition,
          selection_required: lookupDisposition === "needs_selection",
          missing_fields: Array.isArray(selection?.missing_fields)
            ? selection.missing_fields.filter((field): field is string => typeof field === "string")
            : [],
          selected_skus: selectedSkus,
        };
        if (lookupDisposition === "needs_selection" && !forcedSelectionQuestion) {
          forcedSelectionQuestion = pendingProductQuestion(selection, lang);
        }
      }
      if (executed) {
        memoryToolOutcomes.push(sanitizeMemoryToolOutcome(
          call.name,
          effectiveArgs,
          result,
          resultMeta,
        ) as MemoryToolOutcome);
        allToolCalls.push({
          name: call.name,
          args: effectiveArgs,
          result_summary: JSON.stringify(result).slice(0, 200),
          ...(resultMeta ? { result_meta: resultMeta } : {}),
        });
      } else if (readOnlySuppressed) {
        allToolCalls.push({
          name: call.name,
          args: effectiveArgs,
          result_summary: JSON.stringify(result).slice(0, 200),
          result_meta: { read_only_suppressed: true, reason: "read_only" },
        });
      }
    }
    tool_ms += Date.now() - toolsStartedAt;
    contents.push({ role: "user", parts: responseParts });
    if (forcedSelectionQuestion) {
      fullAnswer = "";
      appendAnswer(forcedSelectionQuestion);
      break;
    }
    appendDistinctAnswer(iterText);
    if (iter === MAX_TOOL_ITERATIONS - 1 && !fullAnswer.trim()) {
      try {
        const synthStartedAt = Date.now();
        const synthRes = await streamGeminiWithRoute({
          apiKey: geminiKey,
          route: geminiRoute,
          systemPrompt: cachePrompt.systemInstruction,
          contents,
          tools: [],
          forceZeroThinking: false,
        });
        llm_ms += Date.now() - synthStartedAt;
        usedModel = synthRes.model;
        usage.prompt_tokens += synthRes.usage.prompt_tokens;
        usage.completion_tokens += synthRes.usage.completion_tokens;
        usage.total_tokens += synthRes.usage.total_tokens;
        if (synthRes.fullText.trim()) {
          appendDistinctAnswer(synthRes.fullText.trim());
        }
      } catch (synthErr) {
        console.warn("max-iterations synthesis pass failed:", (synthErr as Error).message);
      }
    }
  }

  // Gemini can finish with HTTP 200, zero completion tokens and no tool call.
  // Recover product questions from the catalog so LINE never silently drops
  // an otherwise valid customer message.
  if (!fullAnswer.trim() && images.length === 0 && allToolCalls.length === 0) {
    try {
      const recovered = await recoverEmptyProductAnswer(guidedQuery ?? query, productHistory, lang, (lookupQuery: string) => findProducts(admin, lookupQuery));
      if (recovered.answer) {
        appendAnswer(recovered.answer);
        const recoveredResult = recovered.result;
        allToolCalls.push({
          name: "find_products", args: { query: recovered.lookupQuery ?? query },
          result_summary: JSON.stringify(recoveredResult).slice(0, 200),
          result_meta: { disposition: productSearchDisposition(recoveredResult),
            selection_required: recoveredResult?.selection_required === true },
        });
        console.warn("empty model output recovered with product lookup", { request_id: telemetry.requestId });
      }
    } catch (error) {
      console.warn("empty model output catalog recovery failed", { request_id: telemetry.requestId, error: (error as Error).message });
    }
  }
  if (!fullAnswer.trim()) {
    appendAnswer(lang === "th"
      ? "เอยรับข้อความแล้วค่ะ ช่วยบอกรายละเอียดสินค้าหรือคำถามเพิ่มอีกนิดนะคะ"
      : "Could you tell me which product or detail you are looking for?");
    console.warn("empty model output recovered with retry request", { request_id: telemetry.requestId });
  }
  let repeatedTurn = false;
  let verifierBlocked = false;
  const unresolvedStreakBefore = conversationMemory?.structured_state?.unresolved_streak ?? 0;
  let nextGreetingSentAt = conversationMemory?.structured_state?.greeting_sent_at ?? null;
  const greetingSentRecently = Boolean(
    (nextGreetingSentAt && Number.isFinite(Date.parse(nextGreetingSentAt)) && (Date.now() - Date.parse(nextGreetingSentAt)) < 12 * 3600_000)
    || contextHistory.some((h) => h.role === "assistant"),
  );
  const recentBotReplies = contextHistory.filter((h) => h.role === "assistant").slice(-3).map((h) => h.content);

  // Receipt handling is receipt-backed in resolveCriticalReply, never a text
  // transformation claiming an accounting handoff.
  if (!criticalAnswer) {
    fullAnswer = stripDuplicateGreeting(fullAnswer, { greetingSentRecently, lang });
    fullAnswer = stripLeadingCustomerEcho(fullAnswer, query);
    fullAnswer = replacePureCustomerEcho(fullAnswer, query, lang);

    const rep = detectRepetition({
      draft: fullAnswer,
      recentBotReplies,
      sameIntent: true,
      unresolvedStreak: unresolvedStreakBefore,
      lang,
    });
    if (rep.shouldEscalate) {
      repeatedTurn = true;
      fullAnswer = rep.escalateMessage;
      if (!readOnly && conversationId) {
        await captureLead(admin, { interest: "unresolved_escalation", note: query }, channel, conversationId).catch(() => null);
      }
    } else if (rep.shouldRegenerate) {
      repeatedTurn = true;
      try {
        const repairRoute = selectGeminiRoute({ query, images, history: productHistory, isRepair: true });
        const repairRes = await streamGeminiWithRoute({
          apiKey: geminiKey,
          route: repairRoute,
          systemPrompt: cachePrompt.systemInstruction,
          contents: [
            ...contents,
            { role: "model", parts: [{ text: fullAnswer }] },
            { role: "user", parts: [{ text: rep.repairInstruction }] },
          ],
          tools: [],
          forceZeroThinking: false,
        });
        if (repairRes.fullText.trim()) {
          fullAnswer = replacePureCustomerEcho(
            stripLeadingCustomerEcho(
              stripDuplicateGreeting(repairRes.fullText.trim(), { greetingSentRecently, lang }),
              query,
            ),
            query,
            lang,
          );
          usage.prompt_tokens += repairRes.usage.prompt_tokens;
          usage.completion_tokens += repairRes.usage.completion_tokens;
          usage.total_tokens += repairRes.usage.total_tokens;
        }
      } catch (repErr) {
        console.warn("anti-repetition regenerate failed:", (repErr as Error).message);
      }
    }

    // Every non-null outcome has passed the exact-price guard, whose first
    // prerequisite is an object. Make that existing invariant explicit to TS.
    const exactPriceResults = [...exactPriceOutcomes.values()].filter((result): result is Record<string, unknown> => result !== null && typeof result === 'object');
    const quoteSpecialDiscount = trustedQuoteResult && typeof trustedQuoteResult === "object"
      ? ((trustedQuoteResult as Record<string, unknown>).special_discount as { percent: number | null; hasSpecialPrice: boolean } | null | undefined) ?? null
      : null;
    const guardedPriceAnswer = guardNumericSellingPriceAnswer({
      query,
      answer: fullAnswer,
      lang,
      exactPriceResults,
      exactPriceAttemptCount: exactPriceOutcomes.size,
      expectedExactProductCount: exactPriceEligibleSkus.size,
      requestedProductItemCount,
      trustedQuoteResult,
      specialDiscount: exactPriceSpecialDiscount,
      quoteSpecialDiscount,
    });
    if (guardedPriceAnswer.guarded) {
      console.warn("numeric selling price suppressed", {
        request_id: telemetry.requestId,
        reason: guardedPriceAnswer.reason,
        exact_price_attempt_count: exactPriceOutcomes.size,
        exact_price_success_count: exactPriceResults.length,
        exact_product_count: exactPriceEligibleSkus.size,
        requested_product_item_count: requestedProductItemCount,
        trusted_quote: trustedQuoteResult !== null,
      });
    }
    fullAnswer = guardedPriceAnswer.answer;
    const requestedQuantity = guidedRequestedQuantity(query, productHistory, query);
    const directQuoteRequest = /ใบเสนอราคา|quotation|\bquote\b/iu.test(query);
    const minimum = Math.max(1, Math.ceil(Number(verifiedExactProduct?.min_order_qty) || 1));
    const replyQuantity = requestedQuantity == null || requestedQuantity < minimum ? minimum : requestedQuantity;
    const matchingPrices = exactPriceResults.filter((result) => verifiedExactProduct
      && String(result.sku).toUpperCase() === String(verifiedExactProduct.sku).toUpperCase()
      && Number(result.quantity) === replyQuantity);
    const exactReplyPrice = matchingPrices.length === 1 ? matchingPrices[0] : null;
    if (guardedPriceAnswer.reason === "verified_exact_price_reply"
      && exactPriceEligibleSkus.size === 1 && verifiedExactProduct && exactReplyPrice
      && (!directQuoteRequest || requestedQuantity == null)) {
      fullAnswer = guidedExactProductAnswer(verifiedExactProduct, requestedQuantity, exactReplyPrice, lang);
      fullAnswer = appendSpecialDiscountToReply(fullAnswer, exactPriceSpecialDiscount, lang, "price");
    }
    if (directQuoteRequest && requestedQuantity != null && verifiedExactProduct
      && guardedPriceAnswer.reason === "verified_exact_price_reply" && !exactReplyPrice) {
      fullAnswer = guidedExactProductAnswer(verifiedExactProduct, requestedQuantity, null, lang);
    }
    if (quoteCustomerDetailsRequired && !trustedQuoteResult) {
      const verifiedPriceText = guardedPriceAnswer.reason === "verified_exact_price_reply"
        && (requestedQuantity == null || exactReplyPrice)
        ? guardedPriceAnswer.answer : "";
      const billingQuestion = lang === "th"
        ? "ยินดีเลยค่ะ 😊 เพื่อออกใบเสนอราคา รบกวนขอชื่อบริษัท ที่อยู่ออกบิล เลขประจำตัวผู้เสียภาษี 13 หลัก และสาขา (ถ้ามี) นะคะ"
        : "I'd be happy to help with the quotation 😊 Please provide your company name, billing address, 13-digit tax ID, and branch (if any).";
      fullAnswer = [verifiedPriceText, billingQuestion].filter(Boolean).join("\n");
    }
    if (!productSelectionPending && verifiedZeroStockProduct) {
      fullAnswer = withVerifiedZeroStockLabel(fullAnswer, verifiedZeroStockProduct, lang);
    }
    if (isProductOptionsReply(fullAnswer)) fullAnswer = formatProductOptions(fullAnswer, lang);
    fullAnswer = withQuoteQuickReplies(fullAnswer, lang);

    // Layer 2 Fail-Closed Fact Verification against GroundedFactLedger
    const factCheck = verifyAnswerAgainstLedger({ answer: fullAnswer, query, ledger, lang });
    if (!factCheck.ok) {
      let repairedOk = false;
      try {
        const verifyRoute = selectGeminiRoute({ query, images, history: productHistory, isRepair: true });
        const repairRes = await streamGeminiWithRoute({
          apiKey: geminiKey,
          route: verifyRoute,
          systemPrompt: cachePrompt.systemInstruction,
          contents: [
            ...contents,
            { role: "model", parts: [{ text: fullAnswer }] },
            { role: "user", parts: [{ text: factCheck.repairInstruction }] },
          ],
          tools: [],
          forceZeroThinking: false,
        });
        usage.prompt_tokens += repairRes.usage.prompt_tokens;
        usage.completion_tokens += repairRes.usage.completion_tokens;
        usage.total_tokens += repairRes.usage.total_tokens;
        const candidate = replacePureCustomerEcho(
          stripLeadingCustomerEcho(
            stripDuplicateGreeting(repairRes.fullText.trim(), { greetingSentRecently, lang }),
            query,
          ),
          query,
          lang,
        );
        const recheck = verifyAnswerAgainstLedger({ answer: candidate, query, ledger, lang });
        if (candidate && recheck.ok) {
          fullAnswer = candidate;
          repairedOk = true;
        }
      } catch (vErr) {
        console.warn("fact verifier repair pass failed:", (vErr as Error).message);
      }
      if (!repairedOk) {
        fullAnswer = factCheck.fallbackAnswer;
        verifierBlocked = true;
        console.warn("fact verifier blocked unverified facts", {
          request_id: telemetry.requestId,
          violations: factCheck.violations,
        });
      }
    }
    fullAnswer = enforceNumberedProductList(fullAnswer);
    const vatGuard = enforceVatExclusivePolicy(fullAnswer, query, lang);
    if (vatGuard.enforced) {
      console.warn("vat policy guard applied", {
        request_id: telemetry.requestId,
        reason: vatGuard.reason,
      });
      fullAnswer = vatGuard.answer;
    }
  }
  // Last gate, after every response transformation and before streaming or
  // persistence. An unsolicited generated critical claim is never repaired
  // by matching a few fields; the entire answer is replaced safely.
  const criticalAllowedNumbers = getCriticalAllowedNumbers();
  const criticalAllowedImageUrls = getCriticalAllowedImageUrls();
  const finalCriticalReply = criticalAnswer ? { handled: true, answer: fullAnswer } : await resolveCriticalReply(admin, {
    query, answer: fullAnswer, images, conversationId, channel, lang, readOnly, allowedNumbers: criticalAllowedNumbers, allowedImageUrls: criticalAllowedImageUrls,
  });
  fullAnswer = finalCriticalReply.answer.replace(/\[\[IMAGE:[a-z_]+\]\]\s*/giu, "").trim();
  criticalAnswer ||= finalCriticalReply.handled;
  send({ type: "_internal_critical_allowlist", allowed_numbers: criticalAllowedNumbers, allowed_image_urls: criticalAllowedImageUrls });
  if (!nextGreetingSentAt && hasLeadingGreeting(fullAnswer)) {
    nextGreetingSentAt = new Date().toISOString();
  }
  if (fullAnswer) send({ type: "text", chunk: fullAnswer });

  const optionLines = !criticalAnswer
    ? fullAnswer.split(/\r?\n/).filter((l) => /^\s*\d{1,2}\.\s+/.test(l))
    : [];
  const quickReplies = optionLines.length > 0 ? buildQuickRepliesFromOptions(optionLines) : null;
  const trustedQuoteObj = trustedQuoteResult && typeof trustedQuoteResult === "object"
    ? trustedQuoteResult as Record<string, unknown>
    : null;
  const quoteCodeOut = trustedQuoteObj?.quote_created === true && typeof trustedQuoteObj.quote_code === "string"
    ? trustedQuoteObj.quote_code
    : null;

  const generationMs = Date.now() - generationStartedAt;
  const sources = [
    ...matchedRows.map((m) => ({ id: m.id, title: m.title, source_path: m.source_path, similarity: m.similarity, tags: m.tags ?? [], content_preview: m.content.slice(0, 200) })),
    ...forcedRows.map((r) => ({ id: `forced:${r.source_path}:${r.chunk_index}`, title: r.title, source_path: r.source_path, similarity: null, tags: [], content_preview: r.content.slice(0, 200) })),
  ];
  const elapsed = { embed: embed_ms, search: search_ms, llm: llm_ms };
  const toolNames = allToolCalls.map((t) => t.name);
  const responseCriticalWrites: Promise<unknown>[] = [];
  if (!readOnly && conversationId && fullAnswer.trim() && persistMessages) {
    responseCriticalWrites.push(saveMessage(admin, conversationId, "bot", fullAnswer, {
      model: usedModel, channel,
      tool_calls: allToolCalls.map((t) => ({ name: t.name, args: t.args })),
      tokens: usage,
      quick_replies: quickReplies && quickReplies.length > 0 ? quickReplies : undefined,
      quote_code: quoteCodeOut ?? undefined,
      verifier_blocked: verifierBlocked || undefined,
    }));
  }
  await Promise.all(responseCriticalWrites);
  const totalMs = Date.now() - telemetry.startedAt;
  send({
    type: "done",
    sources: criticalAnswer ? [] : sources,
    tokens: usage,
    elapsed_ms: elapsed,
    model: usedModel,
    tool_calls: criticalAnswer ? [] : allToolCalls,
    request_id: telemetry.requestId,
    conversation_id: conversationId,
    channel,
    read_only: readOnly,
    verbatim: criticalAnswer,
    quick_replies: quickReplies && quickReplies.length > 0 ? quickReplies : null,
    quote_code: quoteCodeOut,
    verifier_blocked: verifierBlocked,
    active_item: !criticalAnswer && exactPriceEligibleSkus.size === 1 && verifiedExactProduct?.sku ? { source: "catalogue", sku: verifiedExactProduct.sku } : null,
  });
  if (!readOnly) {
    const unresolvedTurn = Boolean(verifierBlocked || (allToolCalls.length === 0 && matchedRows.length === 0 && forcedRows.length === 0 && shouldRetrieveKnowledge));
    const lastBotAct = quoteCodeOut ? "quote"
      : verifierBlocked ? "handoff"
      : productSelectionPending ? "clarification"
      : verifiedExactProduct ? "product_info"
      : toolNames.includes("capture_lead") ? "handoff"
      : shouldRetrieveKnowledge ? "faq"
      : "ack";
    // This starts only after the response's final event. The RPC compares
    // p_turn_at with the stored turn timestamp, so a slower older summary can
    // never overwrite a newer turn while memory work stays off the reply path.
    runInBackground("conversation_memory", updateConversationMemoryState(
      admin,
      conversationId,
      channel,
      query,
      toolNames,
      memoryToolOutcomes,
      conversationMemory,
      learningSettings,
      telemetry.startedAt,
      { greetingSentAt: nextGreetingSentAt, unresolved: unresolvedTurn, lastBotAct },
    ));
    const topSim = matchedRows.length > 0 ? Number(matchedRows[0].similarity ?? 0) : null;
    runInBackground("post_reply", Promise.all([
      recordAiRun(admin, {
        requestId: telemetry.requestId,
        conversationId,
        channel,
        model: usedModel,
        embeddingModel: embeddingModelUsed,
        embeddingVersion: embeddingVersionUsed,
        retrievalCount: matchedRows.length + forcedRows.length,
        topSimilarity: topSim,
        toolNames,
        usage,
        elapsed,
        totalMs,
        firstTokenMs,
        toolMs: tool_ms,
        toolIterations,
        edgeRegion: telemetry.edgeRegion,
        routingVariant: telemetry.routingVariant,
        contentKind: telemetry.contentKind,
        phaseTimings: {
          bot_flags_ms: botFlagsMs,
          setup_ms: setupMs,
          embed_ms,
          search_ms,
          llm_ms,
          tool_ms,
          generation_ms: generationMs,
          verifier_blocked: verifierBlocked ? 1 : 0,
        },
      }),
      recordLearningCandidate(admin, {
        conversationId,
        channel,
        query,
        sourceCount: matchedRows.length + forcedRows.length,
        topSimilarity: topSim,
        ragRan: shouldRetrieveKnowledge,
        toolNames,
        repeated: repeatedTurn,
        verifierBlocked,
        unresolvedStreak: unresolvedTurn ? unresolvedStreakBefore + 1 : 0,
        hybridRescued,
        settings: learningSettings,
      }),
    ]));
  }
}
