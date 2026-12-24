import { extractExplicitProductSkus, extractModelCodes, matchesExplicitProductVariant, normalizeProductSearchQuery, normalizeProductTypos, productMatchFacets, productRollDimensions } from "./product-selection.mjs";
import { formatProductOptions, numberedChoices, pendingProductQuestion, PRODUCT_OPTIONS_MENU_RE } from "./product-turn-context.mjs";
import { computeAvailableStock, isFactoryCheckProduct, zeroStockStatusLabel } from "./fact-ledger.mjs";
import { formatSpecialDiscountNote } from "./customer-pricing.mjs";

const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const PRODUCT_RE = /กระดาษทราย|ผ้าทราย|สายพาน(?:ขัด|ทราย)|จานทราย|จาานราย|ม้วน\s*ใย(?:ขัด)?\s*สังเคราะห์|\b(?:SA331|PS36|MIRKA|MIKA)\b/iu;
const FLAP_DISC_RE = /จานทราย|\bflap\s*disc\b/iu;
const NONWOVEN_ROLL_RE = /ม้วน\s*ใย(?:ขัด)?\s*สังเคราะห์|\b(?:nonwoven|scotch\s*brite)\s*roll\b/iu;
const SOFT_SANDING_ROLL_RE = /ผ้าทราย\s*ม้วน\s*นิ่ม/iu;
const SOFT_ROLL_BATCH_INTRO = { th: "เอยตรวจผ้าทรายม้วนนิ่มแยกตามเบอร์แล้วค่ะ", en: "I checked each flexible sanding roll separately." };
const COMPETING_PRODUCT_FORM_RE = /ล้อ(?:ขัด|ทราย)|ลูกขัด|แผ่น(?:ใย|ขัด|สก๊อต)|ใบขัด|จานทราย|ผ้าทราย|กระดาษทราย|สายพาน/iu;
const OTHER_PRODUCT_RE = /กระดาษทราย|ผ้าทราย|ม้วน\s*ใย(?:ขัด)?\s*สังเคราะห์|ล้อทราย|(?:ล้อ|ลูก)ขัด|ใบ(?:ขัด|ตัด|เจียร)|หินเจียร|แผ่น(?:ขัด|เจียร)|แปรง(?:ลวด|ขัด)|สายพาน(?:ขัด|ทราย)|สว่านลม|เครื่องมือ(?:ลม)?|ลูกยาง|\b(?:SA331|PS36|MIRKA|MIKA)\b/iu;
const MENU_CONTROL_RE = /^(?:แสดงเพิ่มเติม|Show more|ไม่มีสินค้าที่ต้องการในตัวเลือก|None of these products match)$/iu;
const APPLICATION_QUESTION_RE = /(?:ใช้)?ขัด[^\n]{1,24}(?:ได้ไหม|ได้มั้ย|ได้หรือเปล่า|ได้หรือไม่|เหมาะไหม)|ใช้กับ[^\n]{1,24}(?:ได้ไหม|ได้มั้ย|ได้หรือไม่)|เหมาะกับงาน/iu;
const isProductOfferMenu = (text) => PRODUCT_OPTIONS_MENU_RE.test(text)
  || (numberedChoices(text).length >= 2 && /ไม่มีสินค้าที่ต้องการในตัวเลือก|None of these products match|แสดงเพิ่มเติม|Show more/iu.test(text));

function isFacetOnlyChoice(text) {
  const remaining = clean(text)
    .replace(/\d+(?:\.\d+)?\s*(?:"|นิ้ว|mm|มม|cm|ซม|m|เมตร)?(?:\s*[x×*]\s*\d+(?:\.\d+)?\s*(?:"|นิ้ว|mm|มม|cm|ซม|m|เมตร)?)?/giu, " ")
    .replace(/(?:#|เบอร์|grit)\s*#?\s*\d{1,5}[A-Z]?/giu, " ")
    .replace(/หลัง(?:อ่อน|แข็ง|กาว)|สักหลาด|velcro/giu, " ")
    .replace(/\d+\s*(?:รู|holes?)/giu, " ")
    .replace(/(?:ชิ้น|แผ่น|ก้อน|แท่ง|ลูก|ดอก|หัว|คู่|หลอด|ม้วน|ใบ|อัน|ตัว|แพ็ค|กล่อง|โหล|ลัง|pcs?)/giu, " ")
    .replace(/[^A-Za-z\u0E00-\u0E7F]/gu, "");
  return remaining.length < 3;
}
const PRODUCT_SWITCH_RE = /(?:ขอ)?เปลี่ยน(?:สินค้า)?(?:เป็น|ไป(?:หา)?)/iu;
const FOLLOW_UP_RE = /(?:^|\s)(?:#\s*\d+|(?:เบอร์|grit)\s*#?\s*\d+|(?:ขนาด|ไซซ์|size)\s*\d+(?:\.\d+)?\s*(?:"|นิ้ว|mm|มม)|\d+(?:\.\d+)?\s*(?:"|นิ้ว|mm|มม)|\d+\s*(?:ชิ้น|ตัว|อัน|แผ่น|ก้อน|แท่ง|ลูก|ดอก|หัว|คู่|หลอด|แพ็ค|แพ็ก|แพค|ชุด|ถุง|เส้น|ใบ|กล่อง|ม้วน|โหล|ลัง|pcs?))|มีรุ่นไหน|รุ่นไหน|แนะนำ|\bmi(?:r)?ka\b|^\d{1,6}$/iu;
const QUANTITY_REPLY_RE = /^(?:(?:ต้องการ|เอา|สั่ง|จำนวน)\s*)?(\d{1,6})\s*(?:ชิ้น|ตัว|อัน|แผ่น|ก้อน|แท่ง|ลูก|ดอก|หัว|คู่|หลอด|แพ็ค|แพ็ก|แพค|ชุด|ถุง|เส้น|ใบ|กล่อง|ม้วน|โหล|ลัง|pcs?)?(?:\s*(?:ครับ|ค่ะ|คะ))?$/iu;
const QUANTITY_QUESTION_RE = /(?:จำนวน\s*กี่|ต้องการ\s*กี่|กี่\s*(?:ชิ้น|ตัว|อัน|แผ่น|ก้อน|แท่ง|ลูก|ดอก|หัว|คู่|หลอด|แพ็ค|แพ็ก|แพค|ชุด|ถุง|เส้น|ใบ|กล่อง|ม้วน|โหล|ลัง|pcs?)|ต้องการปรับจำนวน|how many|what quantity)/iu;
const SKU_RE = /\bSKU\s*[:：]?\s*([A-Z0-9._/-]+)/giu;
const PRODUCT_IN_QUESTION_RE = /(?:กระดาษทราย|ผ้าทราย|สายพาน(?:ขัด|ทราย)|จานทราย|ม้วน\s*ใย(?:ขัด)?\s*สังเคราะห์|ล้อทราย|ใบ(?:ขัด|ตัด|เจียร)|หินเจียร|แผ่น(?:ขัด|เจียร)|แปรง(?:ลวด|ขัด)|ลูกขัด|ล้อขัด)/iu;

function quantityPrompt(query, history) {
  const match = QUANTITY_REPLY_RE.exec(clean(query));
  const last = history.at(-1);
  return match && last?.role === "assistant" && QUANTITY_QUESTION_RE.test(last.content)
    ? { qty: Number(match[1]), question: clean(last.content) } : null;
}

function productInQuantityQuestion(question) {
  const text = clean(question);
  const start = PRODUCT_IN_QUESTION_RE.exec(text)?.index;
  if (start == null) return null;
  return clean(text.slice(start)
    .split(/(?:จำนวน\s*กี่|ต้องการ\s*กี่|กี่\s*(?:ชิ้น|ตัว|อัน|แผ่น|ก้อน|แท่ง|ลูก|ดอก|หัว|คู่|หลอด|แพ็ค|แพ็ก|แพค|ชุด|ถุง|เส้น|ใบ|กล่อง|ม้วน|โหล|ลัง|pcs?)|ราคา|สต็อก|ขั้นต่ำ)/iu)[0]
    .replace(/\(?SKU\s*[:：]?\s*[A-Z0-9._/-]+\)?/giu, "")
    .replace(/\s*(?:ค่ะ|ครับ|คะ)\s*$/u, ""));
}

function skuCodes(text) {
  return [...String(text ?? "").matchAll(SKU_RE)].map((match) => match[1]);
}

export function normalizeQuoteProductReference(text) {
  return String(text ?? "").replace(/\bNo\.?\s*(\d{1,5}[A-Z]?)\b/giu, "#$1");
}

export function sameProductReference(question, card) {
  const family = (text) => {
    if (/สายพาน|\b(?:abrasive|sanding)\s+belt\b/iu.test(text)) return "belt";
    if (/ผ้าทราย\s*ม้วน|\bsanding\s*roll\b/iu.test(text)) return "sanding_roll";
    if (/จานทราย|\bflap\s*disc\b/iu.test(text)) return "flap_disc";
    if (/ใบเจียร|แผ่นเจียร|\bgrinding\s*disc\b/iu.test(text)) return "grinding_disc";
    if (/ใบตัด|\bcutting\s*disc\b/iu.test(text)) return "cutting_disc";
    if (/กระดาษทราย|ผ้าทราย|\bsanding\s*disc\b/iu.test(text)) return "sandpaper";
    return null;
  };
  const askedFamily = family(question);
  const cardFamily = family(card);
  if (askedFamily && cardFamily && askedFamily !== cardFamily) return false;
  const color = (text) => {
    const value = /(?:สี\s*(ฟ้า|น้ำเงิน|แดง|เขียว|ดำ|ขาว|เหลือง|เทา|ชมพู|ส้ม)|\b(blue|red|green|black|white|yellow|grey|gray|pink|orange)\b)/iu.exec(text)?.[1]
      ?? /\b(blue|red|green|black|white|yellow|grey|gray|pink|orange)\b/iu.exec(text)?.[1];
    if (!value) return null;
    const names = { ฟ้า: "blue", น้ำเงิน: "blue", แดง: "red", เขียว: "green",
      ดำ: "black", ขาว: "white", เหลือง: "yellow", เทา: "gray", ชมพู: "pink", ส้ม: "orange", grey: "gray" };
    return names[value.toLowerCase()] ?? value.toLowerCase();
  };
  const askedColor = color(question);
  const cardColor = color(card);
  // A customer who asks for a quote after the exact SKU card has selected that
  // item. Reject a stated color conflict, but never invent an unstated color.
  if (askedColor && cardColor && askedColor !== cardColor) return false;
  const models = (text) => [...String(text).toUpperCase().matchAll(/\b[A-Z]{1,6}[- ]?\d{2,}[A-Z0-9-]*\b/gu)]
    .map((match) => match[0].replace(/[^A-Z0-9]/gu, ""));
  const askedModels = models(question);
  const cardModels = models(card);
  if (askedModels.length && cardModels.length && !askedModels.some((model) => cardModels.includes(model))) return false;
  const askedFacets = productMatchFacets(normalizeQuoteProductReference(question));
  const cardFacets = productMatchFacets(normalizeQuoteProductReference(card));
  return ["size", "grit", "backing"].every((field) =>
    !askedFacets[field].length || !cardFacets[field].length
      || askedFacets[field].some((value) => cardFacets[field].includes(value)));
}

export function normalizeGuidedProductTerm(value) {
  const text = normalizeProductTypos(clean(value))
    .replace(/ม้วน\s*นิ่ม\s*ผ้าทราย/gu, "ผ้าทรายม้วนนิ่ม")
    .replace(/ม้วน\s*ใย\s*สังเคราะห์/gu, "ม้วนใยขัดสังเคราะห์")
    .replace(/สก๊อตไบรท์/gu, "สก๊อตไบร์ท");
  if (COMPETING_PRODUCT_FORM_RE.test(text)) return text;
  return text
    .replace(/ใย(?:ขัดสังเคราะห์|ขัด|สังเคราะห์)\s*สก๊อตไบร์ท\s*(?:แบบ\s*)?ม้วน/gu,
      "ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท")
    .replace(/ม้วน\s*ใย(?:ขัดสังเคราะห์|ขัด|สังเคราะห์)\s*สก๊อตไบร์ท/gu,
      "ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท")
    .replace(/(?:สก๊อตไบร์ท\s*(?:แบบ\s*)?ม้วน|ม้วน\s*สก๊อตไบร์ท)/gu,
      "ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท");
}

const normalized = normalizeGuidedProductTerm;
const CATALOG_PAGE_SIZE = 5;
const LEGACY_CATALOG_PAGE_SIZE = 10;

function nextCatalogPage(query, history) {
  const offer = history.at(-1);
  if (offer?.role !== "assistant") return null;
  const text = clean(query);
  const hasMore5 = /^6\.\s+(?:แสดงเพิ่มเติม|Show more)\s*$/imu.test(offer.content)
    && /^(?:(?:ข้อ\s*)?6[.)]?|แสดงเพิ่มเติม|Show more)(?:\s*(?:ครับ|ค่ะ|คะ))?$/iu.test(text);
  const hasMore10 = /^11\.\s+(?:แสดงเพิ่มเติม|Show more)\s*$/imu.test(offer.content)
    && /^(?:(?:ข้อ\s*)?11[.)]?|แสดงเพิ่มเติม|Show more)(?:\s*(?:ครับ|ค่ะ|คะ))?$/iu.test(text);
  if (!hasMore5 && !hasMore10) return null;
  const page = /(?:หน้า|page)\s*(\d+)\s*\/\s*(\d+)/iu.exec(offer.content);
  if (!page) return null;
  const currentPage = Number(page[1]);
  const totalPages = Number(page[2]);
  if (!Number.isFinite(currentPage) || !Number.isFinite(totalPages) || currentPage >= totalPages) return null;
  const pageSize = hasMore10 && !hasMore5 ? LEGACY_CATALOG_PAGE_SIZE : CATALOG_PAGE_SIZE;
  const offset = currentPage * pageSize;
  const isMoreReply = (content) => /^(?:(?:ข้อ\s*)?(?:6|11)[.)]?|แสดงเพิ่มเติม|Show more)(?:\s*(?:ครับ|ค่ะ|คะ))?$/iu.test(clean(content));
  const sourceIndex = history.findLastIndex((item) => item.role === "user" && !isMoreReply(item.content));
  const source = sourceIndex >= 0 ? history[sourceIndex] : null;
  const sourceLookup = source
    && (guidedCatalogQuery(source.content, history.slice(0, sourceIndex)) || normalizeProductSearchQuery(normalized(source.content)));
  if (sourceLookup && !/^\d{1,2}[.)]?$/u.test(sourceLookup)) {
    return { lookupQuery: sourceLookup, offset, candidates: /ตัวเลือกสินค้า\s*หน้า|Catalog options page/iu.test(offer.content) };
  }
  const firstOption = /^1\.\s+(.+)$/mu.exec(offer.content)?.[1] ?? "";
  const cleanedOption = firstOption
    .replace(/\s*·\s*(?:สินค้าสั่งผลิต|สินค้าเช็คโรงงาน|made to order|factory stock check)\s*$/iu, "")
    .replace(/\s*\(SKU\s+[^)]+\)\s*$/iu, "")
    .trim();
  const rawCatalogQuery = /^(.+?)\s*#\s*\d{1,5}[A-Z]?\s*$/iu.exec(cleanedOption)?.[1]?.trim() || cleanedOption;
  const catalogQuery = rawCatalogQuery ? normalizeProductSearchQuery(normalized(rawCatalogQuery)) : "";
  return catalogQuery ? { lookupQuery: catalogQuery, offset } : null;
}

export function pagedCatalogCandidateQuestion(result, lang, offset = 0) {
  const options = result?.candidate_options;
  if (!Array.isArray(options) || options.length === 0) return pendingProductQuestion(result, lang, offset);
  const intro = lang === "th" ? result.candidate_intro_th : result.candidate_intro_en;
  const choices = options.map((name, index) => `${index + 1}. ${clean(name)}`);
  return formatProductOptions([intro, ...choices].filter(Boolean).join("\n"), lang, offset);
}

function pagedGritQuestion(result, lang, offset = 0) {
  return pendingProductQuestion(result, lang, offset);
}
const isOtherProductTurn = (value) => !FLAP_DISC_RE.test(value)
  && (OTHER_PRODUCT_RE.test(value) || PRODUCT_SWITCH_RE.test(value)
    && !productMatchFacets(value).size.length && !productMatchFacets(value).grit.length
    && !/หลังอ่อน|หลังแข็ง|หลังกาว|สักหลาด/iu.test(value));

function numberedChoice(query, history) {
  const last = history.at(-1);
  if (last?.role !== "assistant") return query;
  const options = numberedChoices(last.content);
  const numberedLineMatch = /^(\d{1,2})[.)]\s+(.+)$/u.exec(query);
  const choice = /^\d{1,2}[.)]?$/u.test(query)
    ? options.find(({ number }) => number === Number.parseInt(query, 10))?.label
    : numberedLineMatch
    ? options.find(({ number, label }) => {
      if (number !== Number.parseInt(numberedLineMatch[1], 10)) return false;
      const target = numberedLineMatch[2].trim();
      return label === target || label.replace(/\s*\(SKU\s+[^)]+\)\s*$/iu, "").trim() === target;
    })?.label
    : (() => {
      const term = query.replace(/^(?:ขอ(?:เป็น|เอา)|เอา)\s*/iu, "");
      if (!/^[A-Z][A-Z0-9 ._-]{2,30}$/iu.test(term)) return null;
      const matches = options.filter(({ label }) => label.toUpperCase().includes(term.toUpperCase()));
      return matches.length === 1 ? matches[0].label : null;
    })();
  const catalogChoice = isProductOfferMenu(last.content)
    && choice && !MENU_CONTROL_RE.test(choice);
  return choice && (PRODUCT_RE.test(choice) || OTHER_PRODUCT_RE.test(choice) || catalogChoice) ? choice : query;
}

function pendingExactQuantitySku(query, history) {
  const prompt = quantityPrompt(query, history);
  if (!prompt) return null;
  const exactSku = /\(SKU\s+([A-Z0-9._/-]+)\)/iu.exec(prompt.question)?.[1];
  if (exactSku) return exactSku;
  const product = productInQuantityQuestion(prompt.question);
  if (product) return product;
  if (history.slice(0, -1).some((item) => item.role === "user" && PRODUCT_RE.test(item.content))) return null;
  const priorCards = history.slice(0, -1).filter((item) => item.role === "assistant")
    .flatMap((item) => skuCodes(item.content));
  return [...new Set(priorCards)].length === 1 ? priorCards[0] : null;
}

function guidedFlapDiscQuery(current, history) {
  const currentIsFlapDisc = FLAP_DISC_RE.test(current) && !OTHER_PRODUCT_RE.test(current);
  const userTurns = history.slice(-12).filter((item) => item.role === "user")
    .map((item) => normalized(item.content));
  const lastProductTurn = [...userTurns].reverse().find((item) =>
    FLAP_DISC_RE.test(item) || isOtherProductTurn(item));
  if (!currentIsFlapDisc && (!lastProductTurn || !FLAP_DISC_RE.test(lastProductTurn)
    || isOtherProductTurn(current))) return null;
  const currentFacets = productMatchFacets(current);
  if (!currentIsFlapDisc && !FOLLOW_UP_RE.test(current)
    && !currentFacets.size.length && !currentFacets.grit.length
    && !/หลังอ่อน|หลังแข็ง|\bEco\b/iu.test(current)) return null;

  const lastOtherIndex = userTurns.findLastIndex(isOtherProductTurn);
  const sameTopicTurns = userTurns.slice(lastOtherIndex + 1);
  const freshRequestIndex = sameTopicTurns.findLastIndex((item) =>
    /^(?:มี|ขอ|สนใจ|ต้องการ|อยากได้)\s*จานทราย/iu.test(item));
  const context = /^(?:มี|ขอ|สนใจ|ต้องการ|อยากได้)\s*จานทราย/iu.test(current)
    ? [] : sameTopicTurns.slice(Math.max(0, freshRequestIndex));
  const values = [current, ...context.reverse()];
  const facets = values.map(productMatchFacets);
  const backing = facets.flatMap((item) => item.backing)
    .find((item) => item === "หลังอ่อน" || item === "หลังแข็ง") ?? "";
  const size = facets.flatMap((item) => item.size)[0] ?? "";
  const grit = facets.flatMap((item) => item.grit)[0] ?? "";
  const model = values.map((item) => extractModelCodes(item)[0]
    ?? /\bEco\b/iu.exec(item)?.[0]).find(Boolean) ?? "";
  const fullCatalogChoice = /^จานทรายหลัง(?:อ่อน|แข็ง)\s+(?:[A-Z]{2,6}\d+[A-Z0-9-]*|Eco)\b/iu.test(current);
  const base = fullCatalogChoice ? current : ["จานทราย" + backing, model].filter(Boolean).join(" ");
  return [base,
    ...(size && !productMatchFacets(base).size.length ? [size] : []),
    ...(grit && !productMatchFacets(base).grit.length ? [grit] : []),
  ].join(" ");
}

/** A narrow, catalog-derived query for disc selections and adjacent replies. */
export function guidedCatalogQuery(query, history = []) {
  const quantitySku = pendingExactQuantitySku(clean(query), history);
  if (quantitySku) return quantitySku;
  const offeredChoice = numberedChoice(clean(query), history);
  const current = normalized(offeredChoice);
  const offer = String(history.at(-1)?.content ?? "");
  const fromCatalogMenu = isProductOfferMenu(offer)
    && !MENU_CONTROL_RE.test(offeredChoice)
    && numberedChoices(offer).some(({ label }) => label === offeredChoice);
  if (!fromCatalogMenu && APPLICATION_QUESTION_RE.test(clean(query))) return null;
  const offeredSku = fromCatalogMenu && /\(SKU\s+([A-Z0-9._/-]+)\)\s*$/iu.exec(offeredChoice)?.[1];
  if (offeredSku) return offeredSku;
  if (fromCatalogMenu && /ตัวเลือกสินค้า\s*หน้า|Catalog options page/iu.test(offer)) return normalizeProductSearchQuery(current);
  const skus = extractExplicitProductSkus(current);
  if (skus.length > 1) return null;
  if (skus.length === 1) return /^20\d{8}$/u.test(skus[0]) ? skus[0] : `SKU ${skus[0]}`;
  const flapDiscQuery = guidedFlapDiscQuery(current, history);
  if (flapDiscQuery) return flapDiscQuery;
  if (NONWOVEN_ROLL_RE.test(current)) return normalizeProductSearchQuery(current);
  const needsContext = !PRODUCT_RE.test(current) && FOLLOW_UP_RE.test(current)
    || /\bMIRKA\b/iu.test(current) && !/กระดาษทราย/iu.test(current);
  const context = needsContext
    ? [...history].slice(-8).reverse().find((item) =>
      item.role === "user" && (PRODUCT_RE.test(normalized(item.content)) || /หลังกาว|สักหลาด/iu.test(normalized(item.content))))
    : null;
  const prior = normalized(context?.content);
  const backingText = /หลังกาว/iu.test(current) ? "หลังกาว"
    : /สักหลาด|velcro/iu.test(current) ? "สักหลาด"
    : /หลังกาว/iu.test(prior) ? "หลังกาว"
    : /สักหลาด|velcro/iu.test(prior) ? "สักหลาด" : "";
  if (!backingText || !/(?:กระดาษทราย|SA331|PS36|MIRKA)/iu.test(current + " " + prior) && !/หลังกาว/iu.test(current)) {
    if (OTHER_PRODUCT_RE.test(current) || extractModelCodes(current).length || fromCatalogMenu && !isFacetOnlyChoice(current)) {
      return normalizeProductSearchQuery(current);
    }
    if (!FOLLOW_UP_RE.test(current)) return null;
    const lastProduct = [...history].reverse().find((item) => item.role === "user"
      && (OTHER_PRODUCT_RE.test(normalized(item.content)) || extractModelCodes(item.content).length
        || isOtherProductTurn(normalized(item.content))));
    if (!lastProduct) return null;
    if (!OTHER_PRODUCT_RE.test(normalized(lastProduct.content)) && !extractModelCodes(lastProduct.content).length) return null;
    let base = normalizeProductSearchQuery(normalized(lastProduct.content));
    const facets = productMatchFacets(current);
    if (facets.size.length) base = base.replace(/\d+(?:\.\d+)?\s*(?:"|นิ้ว|mm|มม)/giu, " ");
    if (facets.grit.length) base = base.replace(/#\s*\d{1,5}[A-Z]?|(?:เบอร์|grit)\s*#?\s*\d{1,5}[A-Z]?/giu, " ");
    const additional = [facets.size[0], facets.grit[0], facets.backing[0], facets.holes[0]]
      .filter(Boolean).join(" ");
    return clean(`${base} ${additional}`);
  }

  const currentModel = extractModelCodes(current)[0]
    ?? (/MIRKA\s+GOLD/iu.test(current) ? "MIRKA GOLD" : /\bMIRKA\b/iu.test(current) ? "MIRKA" : "");
  const model = currentModel || (needsContext
    ? extractModelCodes(prior)[0]
      ?? (/MIRKA\s+GOLD/iu.test(prior) ? "MIRKA GOLD" : "")
    : "");
  const currentFacets = productMatchFacets(current);
  const priorFacets = productMatchFacets(prior);
  const carryFacets = needsContext && !currentFacets.size.length && !currentFacets.grit.length;
  const size = currentFacets.size[0] ?? (carryFacets ? priorFacets.size[0] : "");
  const grit = currentFacets.grit[0] ?? (carryFacets ? priorFacets.grit[0] : "");
  return ["กระดาษทรายกลม" + backingText, model, size, grit].filter(Boolean).join(" ");
}

export function guidedRequestedQuantity(query, history = [], resolvedQuery = query) {
  const current = clean(query);
  const pending = quantityPrompt(current, history);
  if (pending) return pending.qty;
  const explicit = /(?:^|\s)(\d{1,6})\s*(?:ชิ้น|ตัว|อัน|แผ่น|ก้อน|แท่ง|ลูก|ดอก|หัว|คู่|หลอด|แพ็ค|แพ็ก|แพค|ชุด|ถุง|เส้น|ใบ|กล่อง|ม้วน|โหล|ลัง|pcs?)(?=\s|$|ครับ|ค่ะ|คะ)/iu.exec(current);
  if (explicit) return Number(explicit[1]);
  const statedQuantity = /(?:จำนวน|qty|quantity)\s*[:：]?\s*(\d{1,6})(?!\d)/iu.exec(current);
  if (statedQuantity) return Number(statedQuantity[1]);
  if (/^\d{1,6}$/u.test(current) && QUANTITY_QUESTION_RE.test(String(history.at(-1)?.content ?? ""))) {
    return Number(current);
  }
  if (PRODUCT_RE.test(clean(resolvedQuery)) && history.at(-1)?.role === "assistant") {
    const modelOf = (value) => extractModelCodes(value)[0]
      ?? (/MIRKA\s+GOLD/iu.test(value) ? "MIRKA GOLD" : /\bEco\b/iu.test(value) ? "Eco" : "");
    const resolvedModel = modelOf(resolvedQuery);
    const resolvedBacking = productMatchFacets(resolvedQuery).backing;
    for (const item of [...history].slice(-8).reverse()) {
      if (item.role !== "user") continue;
      const prior = normalized(item.content);
      const priorModel = modelOf(prior);
      const priorBacking = productMatchFacets(prior).backing;
      if (NONWOVEN_ROLL_RE.test(prior) !== NONWOVEN_ROLL_RE.test(resolvedQuery)) break;
      if (NONWOVEN_ROLL_RE.test(resolvedQuery)) {
        const priorFacets = productMatchFacets(prior);
        const currentFacets = productMatchFacets(resolvedQuery);
        if (["size", "grit"].some((field) => priorFacets[field].length && currentFacets[field].length
          && !priorFacets[field].every((value) => currentFacets[field].includes(value)))) break;
      }
      if (priorModel && resolvedModel && priorModel !== resolvedModel) break;
      if (priorBacking.length && resolvedBacking.length && !priorBacking.every((backing) => resolvedBacking.includes(backing))) break;
      const quantity = /(?:^|\s)(\d{1,6})\s*(?:ชิ้น|ตัว|อัน|แผ่น|ก้อน|แท่ง|ลูก|ดอก|หัว|คู่|หลอด|แพ็ค|แพ็ก|แพค|ชุด|ถุง|เส้น|ใบ|กล่อง|ม้วน|โหล|ลัง|pcs?)(?=\s|$|ครับ|ค่ะ|คะ)/iu.exec(prior);
      if (quantity) return Number(quantity[1]);
    }
  }
  return null;
}

/**
 * @param {Record<string, unknown>} product
 * @param {number | null} [quantity]
 * @param {Record<string, unknown> | null} [price]
 * @param {string} [lang]
 * @param {boolean} [quoteSelectedItemOnly]
 * @param {{ percent: number | null, hasSpecialPrice: boolean } | null} [specialDiscount]
 * @returns {string}
 */
export function guidedExactProductAnswer(product, quantity = null, price = null, lang = "th", quoteSelectedItemOnly = false, specialDiscount = null) {
  const name = clean(lang === "th" ? product.name_th || product.name_en : product.name_en || product.name_th);
  const verifiedColor = clean(product.verified_color);
  const displayName = lang === "th" && verifiedColor && !name.includes(`สี${verifiedColor}`)
    ? `${name} สี${verifiedColor}` : name;
  const sku = clean(product.sku);
  const unit = clean(product.unit) || (lang === "th" ? "ชิ้น" : "piece");
  const rawStock = computeAvailableStock(product);
  const stock = rawStock == null ? NaN : rawStock;
  const zeroLabel = zeroStockStatusLabel(product, lang);
  const stockText = Number.isFinite(stock)
    ? (stock === 0
      ? `(${zeroLabel})`
      : (lang === "th" ? `สต็อกที่ตรวจได้ ${stock} ${unit}` : `Current stock: ${stock} ${unit}`))
    : "";
  const minimum = Math.max(1, Math.ceil(Number(product.min_order_qty) || 1));
  const pricedQuantity = quantity == null || quantity < minimum ? minimum : quantity;
  const verifiedPrice = price?.ok === true && price?.exact_match === true && price?.sku === sku
    && Number(price.quantity) === pricedQuantity && Number.isFinite(Number(price.unit_price))
    && Number(price.unit_price) > 0 && Number.isFinite(Number(price.line_total));
  const specialNote = verifiedPrice ? formatSpecialDiscountNote(specialDiscount, lang, "price") : "";
  const money = (value) => Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (quantity != null && quantity < minimum) {
    return (lang === "th"
      ? `พบ ${displayName} (SKU ${sku}) ค่ะ${verifiedPrice ? ` ราคา ณ จำนวนขั้นต่ำ ${minimum} ${unit}: ${money(price.unit_price)} บาท/${unit} (ยังไม่รวม VAT 7%)` : ""}${stockText ? ` ${stockText}` : ""} ขั้นต่ำ ${minimum} ${unit} ต้องการปรับจำนวนเป็นเท่าไรคะ`
      : `I found ${name} (SKU ${sku}).${verifiedPrice ? ` At ${minimum} ${unit}, the verified price is THB ${money(price.unit_price)}/${unit} (excl. 7% VAT).` : ""}${stockText ? ` ${stockText}.` : ""} The minimum is ${minimum} ${unit}. What quantity would you like?`)
      + (specialNote ? `\n${specialNote}` : "");
  }
  if (quantity != null && verifiedPrice) {
    const quoteQuestion = lang === "th"
      ? quoteSelectedItemOnly ? "ให้เอยทำใบเสนอราคาเฉพาะรายการนี้เลยไหมคะ" : "ให้เอยทำใบเสนอราคาให้เลยไหมคะ"
      : quoteSelectedItemOnly ? "Would you like a quotation for this item only?" : "Would you like a quotation?";
    return lang === "th"
      ? `ราคาปัจจุบันที่ตรวจสอบจากระบบแล้ว:\n${displayName} (SKU ${sku}): ${money(price.unit_price)} บาท/${unit} สำหรับ ${quantity} ${unit} (รวม ${money(price.line_total)} บาท ยังไม่รวม VAT 7%)${stockText ? `\n${stock === 0 ? `${displayName} เป็น${zeroLabel}ค่ะ` : stockText}` : ""}${specialNote ? `\n${specialNote}` : ""}\n${quoteQuestion}\n1. ต้องการใบเสนอราคา\n2. ไม่ต้องการ`
      : `Current verified price:\n${name} (SKU ${sku}): THB ${money(price.unit_price)}/${unit} for ${quantity} ${unit} (total THB ${money(price.line_total)}, excl. 7% VAT).${stockText ? `\n${stock === 0 ? `${name} is ${zeroLabel}.` : stockText}` : ""}${specialNote ? `\n${specialNote}` : ""}\n${quoteQuestion}\n1. Request a quotation\n2. No quotation`;
  }
  if (quantity != null) return lang === "th"
    ? `รับจำนวน ${quantity} ${unit} สำหรับ ${displayName} (SKU ${sku}) แล้วค่ะ${stockText ? ` ${stockText}` : ""} แต่ยังตรวจราคาปัจจุบันจากระบบไม่ได้ จึงยังยืนยันยอดและออกใบเสนอราคาไม่ได้ค่ะ`
    : `I have the quantity of ${quantity} ${unit} for ${name} (SKU ${sku}).${stockText ? ` ${stockText}.` : ""} I cannot verify the current price yet, so I cannot confirm the total or issue a quotation.`;
  return (lang === "th"
    ? `พบ ${displayName} (SKU ${sku}) ค่ะ${verifiedPrice ? ` ราคา ณ จำนวนขั้นต่ำ ${minimum} ${unit}: ${money(price.unit_price)} บาท/${unit} (ยังไม่รวม VAT 7%)` : " ยังตรวจราคาปัจจุบันไม่ได้"}${stockText ? ` ${stockText}` : ""} ต้องการกี่${unit}คะ${minimum > 1 ? ` (ขั้นต่ำ ${minimum} ${unit})` : ""}`
    : `I found ${name} (SKU ${sku}).${verifiedPrice ? ` At ${minimum} ${unit}, the verified price is THB ${money(price.unit_price)}/${unit} (excl. 7% VAT).` : " I cannot verify the current price yet."}${stockText ? ` ${stockText}.` : ""} How many ${unit} would you like?${minimum > 1 ? ` (Minimum ${minimum} ${unit})` : ""}`)
    + (specialNote ? `\n${specialNote}` : "");
}

/** Keep quote choices actionable in LINE even when the answer came from the model. */
export function withQuoteQuickReplies(answer, lang = "th") {
  const text = String(answer ?? "");
  const offerQuestion = /(?:คุณลูกค้า)?(?:ให้เอยทำใบเสนอราคาให้เลยไหมคะ|(?:ต้องการ|สนใจ|ให้เอย|ให้เรา).{0,40}ใบเสนอราคา.{0,30}(?:(?:ไหม|มั้ย|หรือไม่)(?:คะ|ครับ|ค่ะ)?|\?))|Would you like a quotation\?/iu.exec(text)?.[0];
  const exactOffer = new Set(skuCodes(text)).size === 1
    && /(?:จำนวน|สำหรับ|For)\s+\d{1,6}\s+/iu.test(text);
  if (!offerQuestion || /ใบเสนอราคา(?:เดิม|อีก|ซ้ำ|เลขที่)|QT-\d+/iu.test(offerQuestion)
    || !exactOffer || /^\s*\d{1,2}[.)]\s+/mu.test(text)) return text;
  const canonicalQuestion = lang === "th" ? "ให้เอยทำใบเสนอราคาให้เลยไหมคะ" : "Would you like a quotation?";
  return `${text.replace(offerQuestion, canonicalQuestion).trimEnd()}\n${lang === "th"
    ? "1. ต้องการใบเสนอราคา\n2. ไม่ต้องการ"
    : "1. Request a quotation\n2. No quotation"}`;
}

/** Only label a product made-to-order / factory-check when the current lookup verified zero stock. */
export function withVerifiedZeroStockLabel(answer, product, lang = "th") {
  const rawStock = computeAvailableStock(product);
  const stock = rawStock == null ? NaN : rawStock;
  if (stock !== 0) return String(answer ?? "");
  const zeroLabel = zeroStockStatusLabel(product, lang);
  const factoryCheck = isFactoryCheckProduct(product);
  let text = String(answer ?? "")
    .replace(/สต็อก(?:ที่ตรวจได้|คงเหลือ|พร้อมส่ง)?\s*[:：]?\s*0\s*[ก-๙a-zA-Z.]*(?:\s*\((?:สินค้าสั่งผลิต|สินค้าเช็คโรงงาน)\))?/giu, `(${zeroLabel})`)
    .replace(/(?:Current|Available)\s+stock\s*[:：]?\s*0\s*[a-zA-Z.]*(?:\s*\([^)]*\))?/giu, `(${zeroLabel})`);
  if (factoryCheck && lang === "th") {
    text = text.replace(/สินค้าสั่งผลิต/gu, "สินค้าเช็คโรงงาน");
  }
  if (/สินค้าสั่งผลิต|สินค้าเช็คโรงงาน|made.to.order|factory.stock.check/iu.test(text)) return text;
  const name = clean(lang === "th" ? product.name_th || product.name_en : product.name_en || product.name_th);
  if (!name) return text;
  return `${text.trimEnd()}\n${lang === "th" ? `${name} เป็น${zeroLabel}ค่ะ` : `${name} is ${zeroLabel}.`}`;
}

const SHORT_QUOTE_CONSENT_RE = /^(?:เอา|ได้|ตกลง|ทำ|ทํา|จัด|โอเค|ต้องการ|yes|please do)(?:เลย)?(?:ครับ|ค่ะ|คะ|ด้วย)?[.!\s]*$/iu;
const QUOTE_DECLINE_RE = /^(?:(?:ขอ\s*)?(?:ยัง\s*)?ไม่\s*(?:ต้องการ|เอา|(?:ต้อง)?(?:ทำ|ทํา|ออก)|อยากได้)(?:\s*(?:ให้(?:เอย|เรา)?\s*)?(?:ทำ|ทํา|ออก))?(?:\s*ใบ(?:เสนอ)?ราคา)?(?:\s*(?:ก่อน|ตอนนี้|แล้ว))?|no(?:\s+quotation)?|not\s+now|no\s+thanks)(?:ครับ|ค่ะ|คะ|นะครับ|นะคะ)?[.!?\s]*$/iu;
const DIRECT_QUOTE_RE = /(?:ขอ|ต้องการ|อยากได้|ออก|ทำ|ทํา|จัดทำ|จัดทํา|ส่ง)\s*(?:ใบเสนอราคา|ใบราคา)|\b(?:issue|prepare|create|make|send|need|want|request)\s+(?:me\s+)?(?:a\s+)?(?:new\s+)?(?:quotation|quote)\b/iu;
const EXACT_QUOTE_OFFER_RE = /ให้เอยทำใบเสนอราคาให้เลยไหมคะ|Would you like a quotation\?/iu;
const COMPLETED_QUOTE_RE = /(?:ทำ|ทํา|สร้าง|ออก|ใช้)ใบเสนอราคา(?:ฉบับ)?(?:เลขที่|หมายเลข)?\s*(QT-\d+)/iu;
const numberedQuoteChoice = (text, history, number) => {
  if (!new RegExp(`^${number}[.)]?$`, "u").test(text)) return false;
  const last = history.at(-1);
  return last?.role === "assistant" && EXACT_QUOTE_OFFER_RE.test(last.content)
    && /^\s*1\.\s+(?:ต้องการใบเสนอราคา|Request a quotation)\s*$/imu.test(last.content)
    && /^\s*2\.\s+(?:ไม่ต้องการ(?:ใบเสนอราคา)?|No quotation)\s*$/imu.test(last.content);
};
const bareQuoteRequest = (text) => !QUOTE_DECLINE_RE.test(text) && DIRECT_QUOTE_RE.test(text)
  && !/ใบเสนอราคาใหม่|\bnew\s+(?:quotation|quote)\b|\bQT-\d+\b/iu.test(text)
  && !OTHER_PRODUCT_RE.test(text) && extractModelCodes(text).length === 0
  && !/(?:\bSKU\s*[:：]?\s*[A-Z0-9._/-]+|\d{1,6}\s*(?:ชิ้น|ตัว|อัน|แผ่น|ก้อน|แท่ง|ลูก|ดอก|หัว|คู่|หลอด|แพ็ค|แพ็ก|แพค|ชุด|ถุง|เส้น|ใบ|กล่อง|ม้วน|โหล|ลัง|pcs?)|#\s*\d+|(?:เบอร์|ขนาด|ไซซ์|size|grit)\s*\d+)/iu.test(text);

/** Resolve a confirmed exact offer, including a direct repeat after one short consent. */
export function confirmedGuidedQuoteRequest(query, history = []) {
  const text = clean(query);
  if (QUOTE_DECLINE_RE.test(text)) return null;
  const shortConsent = SHORT_QUOTE_CONSENT_RE.test(text) || numberedQuoteChoice(text, history, 1);
  const directRequest = bareQuoteRequest(text);
  if (!shortConsent && !directRequest) return null;
  const offerIndex = history.findLastIndex((item) => item.role === "assistant"
    && EXACT_QUOTE_OFFER_RE.test(item.content));
  if (offerIndex < 0 || shortConsent && offerIndex !== history.length - 1) return null;
  const offer = history[offerIndex].content;
  const skus = [...new Set(skuCodes(offer))];
  const quantity = /(?:จำนวน|สำหรับ|For)\s+(\d{1,6})\s+/iu.exec(offer)?.[1];
  if (skus.length !== 1 || !quantity) return null;
  let existingQuoteCode = null;
  for (const item of history.slice(offerIndex + 1)) {
    if (item.role === "user" && (SHORT_QUOTE_CONSENT_RE.test(clean(item.content))
      || bareQuoteRequest(clean(item.content)))) continue;
    const completed = item.role === "assistant" && COMPLETED_QUOTE_RE.exec(item.content);
    if (!completed) return null;
    existingQuoteCode = completed[1];
  }
  return existingQuoteCode
    ? { sku: skus[0], qty: Number(quantity), existingQuoteCode }
    : { sku: skus[0], qty: Number(quantity) };
}

/** A decline applies only to the immediately preceding exact-item offer. */
export function declinedGuidedQuoteRequest(query, history = []) {
  const text = clean(query);
  if (!QUOTE_DECLINE_RE.test(text) && !numberedQuoteChoice(text, history, 2)) return false;
  const last = history.at(-1);
  if (last?.role !== "assistant" || !EXACT_QUOTE_OFFER_RE.test(last.content)) return false;
  return new Set(skuCodes(last.content)).size === 1
    && /(?:จำนวน|สำหรับ|For)\s+\d{1,6}\s+/iu.test(last.content);
}

/** Quantity may finish only the customer's immediately pending, exact-SKU quote request. */
export function pendingQuoteQuantityRequest(query, history = []) {
  const prompt = quantityPrompt(query, history);
  if (!prompt || /\bQT-\d+\b|(?:สร้าง|ทำ|ส่ง)ใบเสนอราคา(?:เลขที่|แล้ว)/iu.test(prompt.question)) return null;
  const quoteIndex = history.findLastIndex((item) => item.role === "user");
  const quoteText = clean(history[quoteIndex]?.content);
  if (quoteIndex < 0 || QUOTE_DECLINE_RE.test(quoteText) || !DIRECT_QUOTE_RE.test(quoteText)
    || /\bQT-\d+\b|ใบเสนอราคา(?:ฉบับ)?เดิม/iu.test(quoteText)) return null;
  if (history.slice(quoteIndex + 1).some((item) => /\bQT-\d+\b|(?:สร้าง|ทำ|ส่ง)ใบเสนอราคา(?:เลขที่|แล้ว)/iu.test(item.content))) return null;
  if (!/ใบเสนอราคาใหม่|new\s+(?:quotation|quote)/iu.test(quoteText)
    && history.slice(0, quoteIndex).some((item) => item.role === "assistant"
      && /\bQT-\d+\b|(?:สร้าง|ทำ|ส่ง)ใบเสนอราคา(?:เลขที่|แล้ว)/iu.test(item.content))) return null;

  const questionSku = [...new Set(skuCodes(prompt.question))];
  const questionProduct = productInQuantityQuestion(prompt.question);
  const priorProduct = [...history.slice(0, quoteIndex)].reverse().find((item) =>
    item.role === "user" && PRODUCT_IN_QUESTION_RE.test(item.content));
  if (questionProduct && priorProduct && !sameProductReference(questionProduct, priorProduct.content)) return null;
  const cards = history.slice(0, quoteIndex).filter((item) => item.role === "assistant")
    .flatMap((item) => skuCodes(item.content).map((sku) => ({ sku, content: item.content })));
  const matches = cards.filter((card) =>
    (!questionProduct || sameProductReference(questionProduct, card.content))
    && (!priorProduct || sameProductReference(priorProduct.content, card.content)));
  const candidates = questionSku.length ? questionSku : [...new Set(matches.map((card) => card.sku))];
  if (candidates.length !== 1) return null;
  const sku = candidates[0];
  if (cards.length && !matches.some((card) => card.sku === sku)) return null;
  return {
    sku, qty: prompt.qty,
    productQuery: questionProduct ?? clean(priorProduct?.content),
    customerProductQuery: clean(priorProduct?.content),
  };
}

/** A model tool call is not consent to issue a document. Check the customer turn. */
export function quoteCreationBlockReason(query, hasImages, history = []) {
  if (hasImages) return "image_or_document";
  const text = clean(query);
  if (!text) return "empty_message";
  if (QUOTE_DECLINE_RE.test(text) || declinedGuidedQuoteRequest(text, history)) return "quote_declined";
  if (/^(?:ขอบคุณ|ขอบใจ|thanks?|thank\s+you)(?:\s*(?:มาก|มากครับ|มากค่ะ|ครับ|ค่ะ|นะ|นะครับ|นะคะ|so\s+much|very\s+much|again|!|🙏|😊|🙂))*$/iu.test(text)) {
    return "acknowledgement";
  }
  if (/(?:สั่งสินค้า|สั่งของ).{0,16}(?:ยังไง|อย่างไร|วิธี)|(?:วิธี|ขั้นตอน).{0,16}(?:สั่งสินค้า|สั่งของ)/iu.test(text)) {
    return "ordering_information";
  }
  if (/(?:ชำระ|ชําระ|จ่าย|โอน|มัดจำ|มัดจํา|payment|pay\b)/iu.test(text)
    && /(?:ก่อน|ไหม|มั้ย|หรือไม่|อย่างไร|ยังไง|วิธี|เมื่อไร|\?)/iu.test(text)) {
    return "payment_question";
  }
  if (/(?:QT-\d+|ใบเสนอราคา(?:ฉบับ)?เดิม|ใบเสนอราคา.{0,20}(?:เลขที่|ที่ส่ง|ที่ทำ|แล้วหรือยัง|ส่งแล้ว|สถานะ))/iu.test(text)
    && !/ใบเสนอราคาใหม่/iu.test(text)) {
    return "existing_quote_followup";
  }
  const acceptedExactOffer = confirmedGuidedQuoteRequest(text, history);
  if (acceptedExactOffer) return "existingQuoteCode" in acceptedExactOffer ? "existing_quote_followup" : null;
  const directRequest = DIRECT_QUOTE_RE.test(text);
  const latestCustomerQuote = history.findLastIndex((item) => item.role === "user" && DIRECT_QUOTE_RE.test(item.content));
  const billingReply = /ชื่อบริษัท\s*[:：]|เลขผู้เสียภาษี|tax\s*id|billing\s*address|company\s*name\s*[:：]/iu.test(text)
    && history.at(-1)?.role === "assistant"
    && /ชื่อบริษัท|ที่อยู่ออกบิล|เลขผู้เสียภาษี|billing\s*(?:address|details)|tax\s*id/iu.test(history.at(-1).content);
  if (billingReply && latestCustomerQuote >= 0
    && !history.slice(latestCustomerQuote + 1).some((item) => item.role === "assistant" && COMPLETED_QUOTE_RE.test(item.content))) return null;
  const latestOfferIndex = history.findLastIndex((item) => item.role === "assistant"
    && EXACT_QUOTE_OFFER_RE.test(item.content));
  if (bareQuoteRequest(text)
    && history.slice(latestOfferIndex + 1).some((item) => item.role === "assistant"
      && COMPLETED_QUOTE_RE.test(item.content))) return "existing_quote_followup";
  if (directRequest) return null;
  if (pendingQuoteQuantityRequest(text, history)) return null;
  const shortConsent = SHORT_QUOTE_CONSENT_RE.test(text);
  const last = history.at(-1);
  const quoteOffer = last?.role === "assistant"
    && /(?:ใบเสนอราคา|quotation).{0,40}(?:ไหม|มั้ย|หรือเปล่า|หรือไม่|\?)/iu.test(last.content);
  return shortConsent && quoteOffer && confirmedGuidedQuoteRequest(text, history)
    ? null : "not_explicit_quote_request";
}

function softRollRequestLines(query) {
  const lines = String(query ?? "").split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const start = lines.findIndex(line => /^\d{1,2}[.)]/u.test(line));
  if (start < 0 || lines.length - start < 2 || lines.length - start > 5) return [];
  const requests = lines.slice(start).map(line => normalized(/^\d{1,2}[.)]\s*(.+)$/u.exec(line)?.[1]));
  if (!requests.every(line => SOFT_SANDING_ROLL_RE.test(line) && productRollDimensions(line).length === 1
    && productMatchFacets(line).grit.length === 1 && guidedRequestedQuantity(line, []) > 0)) return [];
  return new Set(requests.map(line => productMatchFacets(line).grit[0])).size === requests.length ? requests : [];
}

/** Bind a batch-menu selection to its original row, including that row's quantity. */
export function softRollChoiceHistory(query, history) {
  for (let index = history.length - 1; index > 0; index--) {
    const menu = history[index], request = history[index - 1];
    if (menu.role !== "assistant" || request.role !== "user"
      || !Object.values(SOFT_ROLL_BATCH_INTRO).some(intro => menu.content.startsWith(intro))) continue;
    const rows = softRollRequestLines(request.content);
    const choice = index === history.length - 1 ? query
      : history[index + 1]?.role === "user" ? history[index + 1].content : "";
    const selected = numberedChoice(clean(choice), [menu]);
    if (!SOFT_SANDING_ROLL_RE.test(selected) || !numberedChoices(menu.content).some(({ label }) => label === selected)) return null;
    const grit = productMatchFacets(selected).grit[0];
    const row = rows.find(line => productMatchFacets(line).grit[0] === grit);
    return row ? [{ ...request, content: row }, ...history.slice(index)] : null;
  }
  return null;
}

function verifiedSoftRollNames(query, result) {
  return (result?.products ?? []).filter(product => SOFT_SANDING_ROLL_RE.test(product.name_th)
    && matchesExplicitProductVariant(query, product)).map(product => product.name_th.trim());
}

async function softRollYardOptions(query, lang, lookup) {
  if (!SOFT_SANDING_ROLL_RE.test(query) || /เท่านั้น|ไม่เอา.{0,15}(?:หลา|สเปกอื่น)|\b(?:only|exactly)\b/iu.test(query)) return null;
  const dimensions = productRollDimensions(query);
  if (dimensions.length !== 1 || dimensions[0].unit !== "เมตร" || productMatchFacets(query).grit.length !== 1) return null;
  const { raw, width, length } = dimensions[0];
  const alternateQuery = query.replace(raw, `${width}นิ้วx${length}หลา`);
  const names = verifiedSoftRollNames(alternateQuery, await lookup(alternateQuery));
  if (!names.length) return null;
  const equivalent = Number((length * 0.9144).toFixed(4));
  return { names, note: lang === "th"
    ? `ความยาวที่แจ้ง ${length} เมตร รุ่นที่เสนอมีความยาว ${length} หลา (${equivalent} เมตร) ค่ะ`
    : `Requested length: ${length} m. These options are ${length} yd (${equivalent} m).` };
}

function softRollOptionsReply(lookupQuery, intro, names, lang) {
  const choices = names.map((name, index) => `${index + 1}. ${name}`).join("\n");
  return {
    answer: formatProductOptions(`${intro}\n${choices}`, lang), lookupQuery,
    result: { count: 0, products: [], selection_required: true, confirmation_required: true },
  };
}

export async function guidedProductDecision(query, history, lang, lookup) {
  const rollRequests = softRollRequestLines(query);
  if (rollRequests.length) {
    const results = await Promise.all(rollRequests.map(async (line) => {
      const lookupQuery = normalizeProductSearchQuery(line);
      const result = await lookup(lookupQuery);
      const names = verifiedSoftRollNames(lookupQuery, result);
      const alternatives = !names.length && !result?.error ? await softRollYardOptions(lookupQuery, lang, lookup) : null;
      const grit = productMatchFacets(lookupQuery).grit[0];
      const quantity = guidedRequestedQuantity(line, []);
      return { names: alternatives?.names ?? names, grit, quantity, note: alternatives?.note };
    }));
    // Give each requested grit a place before showing additional models.
    const names = [...results.flatMap(item => item.names.slice(0, 1)), ...results.flatMap(item => item.names.slice(1))];
    if (!names.length) return { answer: null, lookupQuery: query, result: { count: 0, products: [] }, escalate: true };
    const lines = results.map(({ names, grit, quantity, note }) => {
      if (lang === "th") {
        const detail = note ?? (names.length ? "มีรุ่นในตัวเลือกค่ะ" : "ยังยืนยันรายการตรงสเปกในแค็ตตาล็อกไม่ได้ค่ะ");
        return `เบอร์ ${grit} จำนวน ${quantity} ม้วน · ${detail}`;
      }
      const detail = note ?? (names.length ? "See options below." : "An exact catalog item could not be verified.");
      return `Grit ${grit}, ${quantity} rolls · ${detail}`;
    });
    const instruction = lang === "th" ? "กรุณาเลือกรุ่นที่ต้องการตรวจราคาค่ะ" : "Select a product to check its price.";
    return softRollOptionsReply(query, [SOFT_ROLL_BATCH_INTRO[lang], ...lines, instruction].join("\n"), names, lang);
  }

  const nextPage = nextCatalogPage(query, history);
  const lookupQuery = nextPage?.lookupQuery ?? guidedCatalogQuery(query, history);
  if (!lookupQuery) return null;
  const result = await lookup(lookupQuery);
  if (result?.selection_required) {
    const offset = nextPage?.offset ?? 0;
    const answer = result.candidate_options
      ? pagedCatalogCandidateQuestion(result, lang, offset)
      : pagedGritQuestion(result, lang, offset);
    return { answer, lookupQuery, result };
  }

  if (!result?.error && Number(result?.count ?? 0) === 0 && !result?.products?.length) {
    const alternatives = await softRollYardOptions(lookupQuery, lang, lookup);
    if (alternatives) {
      const instruction = lang === "th" ? "รับความยาวนี้ได้ไหมคะ กรุณาเลือกสินค้าก่อนตรวจราคาค่ะ" : "Select an item if that length works for you.";
      return softRollOptionsReply(lookupQuery, `${alternatives.note}\n${instruction}`, alternatives.names, lang);
    }
  }

  // An unavailable grit is not proof that the product family is unavailable.
  // Keep the requested backing/model/size, then offer only real catalog rows.
  const grit = productMatchFacets(lookupQuery).grit[0];
  if (grit && Number(result?.count ?? 0) === 0 && !result?.error) {
    if (/เท่านั้น|ไม่เอา.*(?:เบอร์|รุ่น|แบบ)อื่น|ต้อง(?:เป็น|ใช้)\s*#\s*\d+/iu.test(query)) {
      return { answer: null, lookupQuery, result, escalate: true };
    }
    const relaxedQuery = lookupQuery.replace(/\s*#\s*\d{1,5}[A-Z]?\b/iu, "").trim();
    const available = await lookup(relaxedQuery);
    if (available?.selection_required && available.match_scan_complete === true) {
      const intro = lang === "th"
        ? `ยังไม่พบเบอร์ ${grit} ของสินค้าที่ระบุในรายการที่ตรวจได้ค่ะ ตัวเลือกที่มีในระบบ:`
        : `I could not find grit ${grit} for that product. Available catalog choices:`;
      return {
        answer: `${intro}\n${pagedGritQuestion(available, lang, nextPage?.offset ?? 0)}`,
        lookupQuery: relaxedQuery,
        result: available,
      };
    }
  }
  return { answer: null, lookupQuery, result };
}
