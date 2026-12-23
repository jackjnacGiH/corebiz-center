import {
  extractModelCodes,
  normalizeProductSearchQuery,
  productIdentitySearchText,
  productMatchFacets,
} from "./product-selection.mjs";

const DIMENSION_UNIT_SOURCE = '(?:"|นิ้ว|inch(?:es)?|in\\b|มม\\.?|mm\\b)\\.?';
const DIMENSION_UNIT_SEPARATOR_SOURCE = "\\s*(?:[-‐‑‒–—]\\s*)?";
const EXPLICIT_VARIANT_RE = new RegExp(
  `(?:\\b\\d+(?:\\.\\d+)?(?:\\s*[x×*]\\s*\\d+(?:\\.\\d+)?){0,3}${DIMENSION_UNIT_SEPARATOR_SOURCE}${DIMENSION_UNIT_SOURCE}|#\\s*\\d{1,5}[A-Z]?|\\bP\\s*\\d{1,5}[A-Z]?\\b|(?:เบอร์|grit)\\s*[:=]?\\s*#?\\s*P?\\s*\\d{1,5}[A-Z]?|\\b\\d{1,5}[A-Z]?\\s*grit\\b|ไม่มีรู|ไม่เจาะรู|no\\s*holes?|\\b\\d{1,3}\\s*รู\\b|\\bholes?\\s*[:=]?\\s*\\d{1,3}\\b|สักหลาด|velcro|hook\\s*(?:and|&)\\s*loop|หลังกาว|adhesive|\\bpsa\\b)`,
  "iu",
);
const VARIANT_QUESTION_RE = /(?:สินค้านี้|product).*(?:ขนาด|ไซซ์|size|เบอร์(?:ความละเอียด)?|กริต|grit|กี่รู|holes?|สักหลาด|หลัง(?:อ่อน|แข็ง|กาว)|backing)|(?:ขนาด|ไซซ์|size|เบอร์(?:ความละเอียด)?|กริต|grit|กี่รู|holes?|สักหลาด|หลัง(?:อ่อน|แข็ง|กาว)|backing).{0,48}(?:อะไร|ไหน|พิเศษ(?:ไหม|มั้ย)|ต้องการ|ดีคะ|ดีครับ|need|which|what|\?)/iu;
const BARE_ABRASIVE_GRIT_RE = /^(16|20|24|30|36|40|46|50|54|60|70|80|90|100|120|150|180|220|240|280|320|360|400|500|600|800|1000|1200|1500|2000|2500|3000|5000)(?:\s*(?:ครับ|ค่ะ|คะ))?$/iu;
const QUANTITY_ASK_RE = /(?:จำนวน\s*กี่|ต้องการ\s*กี่|กี่\s*(?:ชิ้น|ตัว|อัน|แผ่น|ก้อน|แท่ง|ลูก|ดอก|หัว|คู่|หลอด|แพ็ค|แพ็ก|แพค|ชุด|ถุง|เส้น|ใบ|กล่อง|ม้วน|โหล|ลัง|pcs?)|ต้องการปรับจำนวน|how many|what quantity)/iu;
const ASSISTANT_PRODUCT_ANCHOR_RE = /จานทราย(?:เรียงซ้อน|ซ้อน|หลังอ่อน|หลังแข็ง)?|หินเจียร(?:ทรงราบ|ถ้วย|กลม)?|กระดาษทราย(?:กลม(?:หลังกาว|สักหลาด)?|น้ำ)?|ผ้าทราย(?:สายพาน|ม้วนนิ่ม|ม้วน)?|ล้อทราย(?:มีแกน)?|ม้วนใยขัด(?:สังเคราะห์)?|ใบ(?:ตัด|เจียร|ขัด)/iu;
const PRODUCT_HINT_RE = /(?:สินค้า|กระดาษทราย|ผ้าทราย|จานทราย|ล้อทราย|ใบขัด|หินเจียร|แผ่นขัด|แปรง|เทป|กาว|deerfos|mirka|paco|sia|3m|norton|vsm)/iu;

export const PRODUCT_OPTIONS_MENU_RE = /^(?:#{1,6}[ \t]+)?(?:\*\*|__)?(?:ตัวเลือกสินค้า|Catalog options)(?:[ \t]+(?:หน้า|page)[ \t]*\d+\/\d+)?(?:\*\*|__)?[ \t]*\r?$/imu;
const CATALOG_PAGE_SIZE = 5;
const SHOW_MORE_OPTION = { th: "แสดงเพิ่มเติม", en: "Show more" };
const NO_MATCH_OPTION = { th: "ไม่มีสินค้าที่ต้องการในตัวเลือก", en: "None of these products match" };
const NUMBERED_CHOICE_RE = /^[ \t]*(\d+)\.[ \t]+(.+)$/u;
const isShowMoreLabel = (label) => /^(?:แสดงเพิ่มเติม|Show more)$/iu.test(label);
const isMenuControl = (label) => isShowMoreLabel(label) || Object.values(NO_MATCH_OPTION).includes(label);

export function numberedChoices(text) {
  return String(text ?? "").split(/\r?\n/u).flatMap((line) => {
    const match = NUMBERED_CHOICE_RE.exec(line);
    return match ? [{ number: Number(match[1]), label: match[2].trim() }] : [];
  });
}

export function isProductOptionsReply(answer) {
  if (PRODUCT_OPTIONS_MENU_RE.test(answer)) return true;
  const intro = answer.split(/^[ \t]*1\.[ \t]+/mu, 1)[0];
  if (!/เลือก[^\n]{0,40}(?:สินค้า|รุ่น|รายการ|ขนาด|เบอร์)|\b(?:choose|select)\b[^\n]{0,40}\b(?:product|item|model|size|grit)/iu.test(intro)) return false;
  const choices = numberedChoices(answer).filter(({ label }) => !isMenuControl(label));
  return choices.length > 0 && choices.every(({ label }) => PRODUCT_HINT_RE.test(label)
    || EXPLICIT_VARIANT_RE.test(label) || extractModelCodes(label).length > 0 || /^หลัง(?:อ่อน|แข็ง)$/iu.test(label));
}

export function formatProductOptions(answer, lang = "th", offset = 0) {
  const choices = [...new Set(numberedChoices(answer).map(({ label }) => label)
    .filter((label) => !isMenuControl(label)))];
  if (!choices.length) return answer;
  const intro = answer.split(/\r?\n/u).filter((line) => !NUMBERED_CHOICE_RE.test(line)
    && !PRODUCT_OPTIONS_MENU_RE.test(line) && !/^(?:หน้า|page)\s*\d+\/\d+\s*$/iu.test(line)).join("\n").trim();
  const safeOffset = Number.isInteger(offset) && offset >= 0 ? offset : 0;
  const start = safeOffset < choices.length ? safeOffset : 0;
  const totalPages = Math.ceil(choices.length / CATALOG_PAGE_SIZE);
  const currentPage = Math.floor(start / CATALOG_PAGE_SIZE) + 1;
  const hasMore = start + CATALOG_PAGE_SIZE < choices.length;
  const headingBase = lang === "th" ? "ตัวเลือกสินค้า" : "Catalog options";
  const heading = totalPages > 1
    ? `${headingBase} ${lang === "th" ? "หน้า" : "page"} ${currentPage}/${totalPages}`
    : headingBase;
  const pageChoices = choices.slice(start, start + CATALOG_PAGE_SIZE);
  const options = pageChoices.map((label, index) => `${index + 1}. ${label}`);
  const locale = lang === "th" ? "th" : "en";
  const controls = hasMore
    ? [`6. ${SHOW_MORE_OPTION[locale]}`, `7. ${NO_MATCH_OPTION[locale]}`]
    : [`${pageChoices.length + 1}. ${NO_MATCH_OPTION[locale]}`];
  return [intro, heading, ...options, ...controls].filter(Boolean).join("\n");
}

/** Only the sequential action on the immediately preceding bot menu is a handoff. */
export function declinedProductOptions(query, history) {
  const offer = history.at(-1);
  if (offer?.role !== "assistant" || /^\[เจ้าหน้าที่\]/u.test(offer.content)
    || !PRODUCT_OPTIONS_MENU_RE.test(offer.content)) return false;
  const choices = numberedChoices(offer.content);
  const action = choices.at(-1);
  if (choices.length < 2 || choices[0]?.number !== 1 || !action || !Object.values(NO_MATCH_OPTION).includes(action.label)) return false;
  const preceding = choices.at(-2);
  const hasShowMore = Boolean(preceding && isShowMoreLabel(preceding.label));
  const productCount = choices.length - (hasShowMore ? 2 : 1);
  const sequentialProducts = productCount >= 1 && productCount <= CATALOG_PAGE_SIZE
    && choices.slice(0, productCount).every((item, index) => item.number === index + 1);
  const validActionNum = sequentialProducts && (hasShowMore
    ? preceding.number === 6 && action.number === 7
    : action.number === productCount + 1);
  if (!validActionNum) return false;
  const text = String(query ?? "").trim();
  const numPattern = new RegExp(`^(?:ข้อ\\s*)?${action.number}[.)]?(?:\\s*(?:ครับ|ค่ะ|คะ))?$`, "u");
  const labelPrefix = new RegExp(`^${action.number}\\.\\s*`, "u");
  return numPattern.test(text)
    || text.replace(labelPrefix, "").toLowerCase() === action.label.toLowerCase();
}

function hasStrongProductIdentity(value) {
  const identity = String(value ?? "").trim();
  return /\b\d{7,}\b/u.test(identity) ||
    extractModelCodes(identity).length > 0 ||
    PRODUCT_HINT_RE.test(identity);
}

function cleanHistory(history, maxItems = 12) {
  return (Array.isArray(history) ? history : [])
    .map((item) => ({
      role: item?.role === "assistant" ? "assistant" : "user",
      content: String(item?.content ?? "").trim(),
    }))
    .filter((item) => item.content)
    .slice(-maxItems);
}

const BACKING_ONLY_RE = /^(?:หลัง(?:อ่อน|แข็ง|กาว)|สักหลาด|velcro|hook\s*(?:and|&)\s*loop|adhesive|\bpsa\b)(?:\s*(?:ครับ|ค่ะ|คะ))?$/iu;

function isFacetOnlyReply(text) {
  return EXPLICIT_VARIANT_RE.test(text) || BACKING_ONLY_RE.test(text);
}

function collectStateFacets(structuredState, current) {
  if (!structuredState || typeof structuredState !== "object") return { identity: "", facets: [] };
  const products = Array.isArray(structuredState.products) ? structuredState.products : [];
  const lastProduct = products.at(-1);
  const currentFacets = productMatchFacets(current);
  const identity = String(lastProduct?.name || lastProduct?.sku || "").trim();
  const facts = Array.isArray(structuredState.confirmed_facts) ? structuredState.confirmed_facts : [];
  const factMap = new Map();
  for (const fact of facts) {
    const idx = String(fact ?? "").indexOf("=");
    if (idx > 0) factMap.set(fact.slice(0, idx).toLowerCase(), fact.slice(idx + 1).trim());
  }
  const size = currentFacets.size.length ? "" : (lastProduct?.size || factMap.get("size") || "");
  const grit = currentFacets.grit.length ? "" : (lastProduct?.grit || factMap.get("grit") || "");
  const backing = currentFacets.backing.length ? "" : (factMap.get("backing") || "");
  const holes = currentFacets.holes.length ? "" : (factMap.get("holes") || "");
  const formattedGrit = grit && !/^#|เบอร์/i.test(String(grit)) ? `#${grit}` : grit;
  return {
    identity,
    facets: [size, formattedGrit, backing, holes].filter(Boolean),
  };
}

/**
 * Carry the active product identity + prior confirmed facets into a facet-only reply.
 * Uses persisted structured_state (confirmed_facts/products/active_intent) and walks
 * recent conversation turns across multi-turn clarifications to avoid a 3-turn loop,
 * while failing closed when no clarification or active product context exists.
 * @param {string} query
 * @param {any[]} history
 * @param {Record<string, any> | null} [structuredState=null]
 */
export function mergeFacetOnlyProductQuery(query, history, structuredState = null) {
  const current = String(query ?? "").trim();
  const recent = cleanHistory(history, 12);
  const clarification = recent.at(-1);
  let effectiveCurrent = current;
  const gritMatch = clarification?.role === "assistant"
    && !PRODUCT_OPTIONS_MENU_RE.test(clarification.content)
    && !QUANTITY_ASK_RE.test(clarification.content)
    && /(?:เบอร์|กริต|ความละเอียด|grit)/iu.test(clarification.content)
    && VARIANT_QUESTION_RE.test(clarification.content)
    ? BARE_ABRASIVE_GRIT_RE.exec(current)
    : null;
  if (gritMatch) effectiveCurrent = `#${gritMatch[1]}`;
  if (!effectiveCurrent || !isFacetOnlyReply(effectiveCurrent)) return current;

  const normalizedCurrent = normalizeProductSearchQuery(effectiveCurrent);
  const currentIdentity = productIdentitySearchText(normalizedCurrent);
  if (hasStrongProductIdentity(currentIdentity)) return current;

  const stateInfo = collectStateFacets(structuredState, normalizedCurrent);
  const hasStateContext = Boolean(stateInfo.identity && (
    structuredState?.active_intent
    || (Array.isArray(structuredState?.pending_questions) && structuredState.pending_questions.length > 0)
    || (clarification?.role === "assistant" && (VARIANT_QUESTION_RE.test(clarification.content) || PRODUCT_OPTIONS_MENU_RE.test(clarification.content)))
  ));

  if (hasStateContext) {
    const baseIdentity = productIdentitySearchText(normalizeProductSearchQuery(stateInfo.identity)).trim() || stateInfo.identity;
    const baseFacets = productMatchFacets(baseIdentity);
    const extraFacets = stateInfo.facets.filter((facet) => {
      const f = productMatchFacets(facet);
      if (f.size.length && baseFacets.size.length) return false;
      if (f.grit.length && baseFacets.grit.length) return false;
      return true;
    });
    return [baseIdentity, ...extraFacets, normalizedCurrent].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }

  if (
    clarification?.role !== "assistant"
    || (!VARIANT_QUESTION_RE.test(clarification.content) && !PRODUCT_OPTIONS_MENU_RE.test(clarification.content))
  ) return current;

  // Walk backwards through prior user turns to find the product anchor and any
  // intermediate facet answers (e.g., turn 1 product -> turn 2 size -> turn 3 grit).
  const currentFacets = productMatchFacets(normalizedCurrent);
  const intermediateFacets = [];
  let anchorIdentity = "";
  for (let i = recent.length - 2; i >= 0; i--) {
    const turn = recent[i];
    if (turn.role !== "user") continue;
    const normTurn = normalizeProductSearchQuery(turn.content);
    const turnIdentity = productIdentitySearchText(normTurn).trim();
    if (hasStrongProductIdentity(turnIdentity)) {
      if (extractModelCodes(turnIdentity).length > 1) return current;
      anchorIdentity = turnIdentity;
      break;
    }
    if (isFacetOnlyReply(turn.content)) {
      const tf = productMatchFacets(normTurn);
      if (!currentFacets.size.length && tf.size.length) intermediateFacets.unshift(tf.size[0]);
      if (!currentFacets.grit.length && tf.grit.length) intermediateFacets.unshift(tf.grit[0]);
      if (!currentFacets.backing.length && tf.backing.length) intermediateFacets.unshift(tf.backing[0]);
      if (!currentFacets.holes.length && tf.holes.length) intermediateFacets.unshift(tf.holes[0]);
    }
  }

  if (!anchorIdentity && clarification?.role === "assistant" && VARIANT_QUESTION_RE.test(clarification.content)) {
    const botAnchor = ASSISTANT_PRODUCT_ANCHOR_RE.exec(clarification.content)?.[0];
    if (botAnchor) anchorIdentity = normalizeProductSearchQuery(botAnchor).trim();
  }
  if (!anchorIdentity) return current;
  const dedupedIntermediate = [...new Set(intermediateFacets)].filter((f) => !anchorIdentity.includes(f));
  return [anchorIdentity, ...dedupedIntermediate, normalizedCurrent]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function candidateLabel(candidate, lang) {
  if (!candidate || typeof candidate !== "object") return "";
  const name = lang === "th"
    ? candidate.name_th || candidate.name_en
    : candidate.name_en || candidate.name_th;
  const safeName = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 140);
  const safeSku = String(candidate.sku ?? "").replace(/[^A-Z0-9._/-]/gi, "").slice(0, 40);
  if (!safeName) return safeSku;
  return safeSku ? `${safeName} (${safeSku})` : safeName;
}

/** Return one deterministic customer question for every pending disposition. */
export function pendingProductQuestion(result, lang = "th", offset = 0) {
  const row = result && typeof result === "object" ? result : {};
  const provided = lang === "th" ? row.clarification_question_th : row.clarification_question_en;
  if (typeof provided === "string" && provided.trim() && numberedChoices(provided).length > 0) {
    return formatProductOptions(provided.trim(), lang, offset);
  }

  const candidates = Array.isArray(row.clarification_candidates)
    ? row.clarification_candidates.map((candidate) => candidateLabel(candidate, lang)).filter(Boolean)
    : [];
  if (candidates.length > 0) {
    const choices = candidates.map((candidate, index) => `${index + 1}. ${candidate}`).join("\n");
    const answer = lang === "th"
      ? `พบสินค้าที่ชื่อใกล้เคียงกันค่ะ รบกวนเลือกสินค้าที่ต้องการนะคะ\n${choices}`
      : `I found similar product names. Please choose the product you mean:\n${choices}`;
    return formatProductOptions(answer, lang, offset);
  }

  const availableValues = row.available_values && typeof row.available_values === "object"
    ? row.available_values
    : null;
  if (availableValues) {
    const fieldOrder = ["model", "backing", "size", "grit", "holes"];
    const fieldLabelsTh = { model: "รุ่น", backing: "ชนิดหลัง", size: "ขนาด", grit: "เบอร์ความละเอียด", holes: "จำนวนรู" };
    const fieldLabelsEn = { model: "model", backing: "backing", size: "size", grit: "grit", holes: "hole pattern" };
    const targetField = fieldOrder.find((f) => Array.isArray(availableValues[f]) && availableValues[f].length > 0)
      ?? Object.keys(availableValues).find((f) => Array.isArray(availableValues[f]) && availableValues[f].length > 0);
    if (targetField) {
      const vals = [...new Set(availableValues[targetField].map((v) => String(v ?? "").trim()).filter(Boolean))];
      if (vals.length > 0) {
        const numbered = vals.map((v, i) => `${i + 1}. ${v}`).join("\n");
        const intro = typeof provided === "string" && provided.trim()
          ? provided.trim()
          : lang === "th"
          ? `สินค้านี้มีหลาย${fieldLabelsTh[targetField] ?? "ตัวเลือก"}ค่ะ เลือกที่ต้องการได้เลยนะคะ`
          : `This product has multiple ${fieldLabelsEn[targetField] ?? "options"}. Please choose one:`;
        return formatProductOptions(`${intro}\n${numbered}`, lang, offset);
      }
    }
  }

  if (typeof provided === "string" && provided.trim()) {
    return formatProductOptions(provided.trim(), lang, offset);
  }

  return lang === "th"
    ? "สินค้านี้มีหลายตัวเลือกค่ะ รบกวนระบุขนาดและเบอร์ความละเอียดที่ต้องการนะคะ"
    : "This product has several variants. Please tell me the size and grit you need.";
}
