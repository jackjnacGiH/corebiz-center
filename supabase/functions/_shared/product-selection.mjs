const MODEL_CODE_RE = /\b([A-Z]{2,6})[\s._/-]*(\d{2,}[A-Z0-9-]*)\b/g;
const NON_MODEL_CODE_PREFIXES = new Set(["GRIT", "SIZE"]);
const THAI_SEARCH_PREFIX_RE = /^(?:(?:ผม|ฉัน|หนู|เรา|ลูกค้า)\s*)?(?:(?:สนใจ(?:ซื้อ)?|สั่ง(?:ซื้อ)?(?!ผลิต)|ต้องการ|อยาก(?:ได้|หา|ทราบ(?:ราคา)?|รู้(?:ราคา)?)|กำลังหา|เอา(?=\s|\d)|ขอเปลี่ยน(?:สินค้า)?(?:เป็น|ไป(?:หา)?)|เปลี่ยน(?:สินค้า)?(?:เป็น|ไป(?:หา)?)|ขอ(?:เป็น|เอา)|ขอ(?:ซื้อ|ราคา|รายละเอียด|สเป[กค]|spec)?|สอบถาม(?:ราคา|รายละเอียด)?|รบกวน(?:ช่วย)?(?:หา|เช็ก|เช็ค|ตรวจสอบ)?|ช่วย(?:หา|เช็ก|เช็ค|ตรวจสอบ)?|หา|เช็ก|เช็ค|ดู|สินค้า)\s*)+/iu;
const THAI_SEARCH_SUFFIX_RE = /\s*(?:(?:มี\s*)?(?:จำหน่าย|ขาย)\s*(?:(?:มี)?(?:ไหม|มั้ย|มั๊ย|หรือเปล่า|ป่ะ))?|(?:มี)?(?:ไหม|มั้ย|มั๊ย|หรือเปล่า|ป่ะ)|มี\s*(?:รุ่น|แบบ|เบอร์|ขนาด)\s*(?:ไหน|อะไร)(?:\s*บ้าง)?|(?:รุ่น|แบบ|เบอร์)\s*(?:ไหน|อะไร)(?:\s*บ้าง)?|หน่อย)?\s*(?:ครับ|ค่ะ|คะ|ฮะ|นะครับ|นะคะ|นะ)?\s*$/iu;
const ENGLISH_SEARCH_PREFIX_RE = /^(?:(?:i|we)\s+)?(?:(?:am|are)\s+)?(?:interested\s+in|want|need|looking\s+for|find|show\s+me|check(?:\s+the)?(?:\s+price\s+of)?)\s+/i;
const THAI_AVAILABILITY_PREFIX_RE = /^มี(?:สินค้า)?(?=\s|[A-Z]{2,6}[\s._/-]*\d{2,}|กระดาษทราย|ผ้าทราย|จานทราย|ม้วน|ใบ(?:ขัด|ตัด|เจียร)|ล้อ|ลูกขัด|หินเจียร|แผ่นขัด|แปรง|สายพาน|สว่านลม|เครื่องมือ)\s*/iu;
const DIMENSION_UNIT_SOURCE = '(?:"|นิ้ว|inch(?:es)?|in\\b|มม\\.?|mm\\b)\\.?';
const DIMENSION_UNIT_SEPARATOR_SOURCE = '\\s*(?:[-‐‑‒–—]\\s*)?';
const SCALAR_DIMENSION_SOURCE = `\\b\\d+(?:\\.\\d+)?${DIMENSION_UNIT_SEPARATOR_SOURCE}${DIMENSION_UNIT_SOURCE}`;
const DIMENSION_TUPLE_SOURCE = `\\b\\d+(?:\\.\\d+)?(?:\\s*[x×*]\\s*\\d+(?:\\.\\d+)?){1,3}${DIMENSION_UNIT_SEPARATOR_SOURCE}${DIMENSION_UNIT_SOURCE}`;
const ROLL_DIMENSION_RE = /\b(\d+(?:\.\d+)?)\s*(?:"|นิ้ว|inch(?:es)?|in\b)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(m(?:eters?)?\.?|เมตร|y(?:ds?|ards?)?\.?|หลา)(?=\s|$|[.,!?)#]|เบอร์)/giu;

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

const rollLengthUnit = (unit) => /^(?:y|หลา)/iu.test(unit) ? "หลา" : "เมตร";

export function productRollDimensions(value) {
  return [...String(value ?? "").matchAll(ROLL_DIMENSION_RE)].map(([raw, width, length, unit]) => ({
    raw, width: Number(width), length: Number(length), unit: rollLengthUnit(unit),
  }));
}

export function normalizeFlapDiscName(value) {
  return String(value ?? "").replace(
    /(?:จาน|แผ่น|ใบ|กระดาษ)\s*ทราย\s*(?:เรียง\s*)?ซ้อน|(?<![\p{L}\p{M}])ทราย\s*ซ้อน|(?<=(?:มี|สั่ง|ซื้อ|หา|ขอ|ต้องการ))ทราย\s*ซ้อน/gu,
    "จานทราย",
  );
}

/** Normalize common Thai sandpaper/backing typos and model/alias variants. */
export function normalizeProductTypos(value) {
  return normalizeFlapDiscName(String(value ?? ""))
    .replace(/(?:กระดา{2,}ทราย|กระดา[ษ?]?ราย|กระดาศทราย|กระดาดทราย|กรดาษทราย)/giu, "กระดาษทราย")
    .replace(/หลังกา+ว/giu, "หลังกาว")
    .replace(/(?:หลัง\s*)?สัก+ลาด/giu, (match) => (/^หลัง/u.test(match) ? "หลังสักหลาด" : "สักหลาด"))
    .replace(/\bMIKA\b/giu, "MIRKA")
    .replace(/จาานราย/giu, "จานทราย")
    .replace(/(?<![\p{L}\p{M}])ราา(?=(?:เดิม|เท่า|เหมือน|นี้|กี่|ประมาณ|ต่อ|ขาย|สินค้า|สุทธิ|\s|$|\d))/gu, "ราคา");
}

/** Customer-authored SKU tokens only; identity still requires an exact DB hit. */
export function extractExplicitProductSkus(value) {
  // A non-code placeholder also prevents an orphaned "SKU" label from
  // consuming the next prose word after an excluded URL or document number.
  const text = String(value ?? "")
    .replace(/(?:https?:\/\/|www\.)[^\s<>]+/giu, " [] ")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, " [] ")
    .replace(/(?<![A-Z0-9._/-])(?:QT|SO|DN)\s*[-/:]?\s*\d[A-Z0-9._/-]*/giu, " [] ")
    .replace(/(?:เบอร์โทร(?:ศัพท์)?|โทร(?:ศัพท์)?|เลข(?:ประจำตัว)?ผู้เสียภาษี|เลขภาษี|\b(?:phone|telephone|tel|mobile|fax|tax\s*id)\b)\s*[.:：]?\s*\+?\d[\d\s().-]*/giu, " [] ")
    .replace(/(?<=[A-Z0-9])\.(?=\s|$|["'”’)\]},;!?])/giu, "");
  const mentions = [
    ...[...text.matchAll(/(?<![A-Z0-9._/-])SKU\s*[:：]?\s*([A-Z0-9][A-Z0-9._/-]{3,63})(?![A-Z0-9._/-])/giu)]
      .map((match) => ({ sku: match[1], index: match.index })),
    ...[...text.matchAll(/(?<![A-Z0-9._/-])20\d{8}(?![A-Z0-9._/-])/giu)]
      .map((match) => ({ sku: match[0], index: match.index })),
  ];
  return unique(mentions.sort((left, right) => left.index - right.index).map(({ sku }) => sku));
}

function naturalSort(values) {
  return [...values].sort((left, right) => left.localeCompare(right, "th", {
    numeric: true,
    sensitivity: "base",
  }));
}

/**
 * Extract catalog model identifiers such as SA331, CS561 or "FA 331".
 * Requiring at least two letters avoids treating a grit such as P120 as a
 * product model.
 */
export function extractModelCodes(value) {
  const text = String(value ?? "").toUpperCase()
    .replace(/\d+(?:\.\d+)?\s*[X×*]\s*\d+(?:\.\d+)?(?:\s*[X×*]\s*\d+(?:\.\d+)?){0,2}/gu, " ");
  return unique([...text.matchAll(MODEL_CODE_RE)]
    .filter((match) => !NON_MODEL_CODE_PREFIXES.has(match[1]))
    .map((match) => `${match[1]}${match[2]}`.replace(/[^A-Z0-9]/g, "")));
}

export function hasExactModelCodeMatch(query, candidate) {
  const requested = extractModelCodes(query);
  if (requested.length === 0) return false;
  const available = new Set(extractModelCodes(candidate));
  return requested.every((code) => available.has(code));
}

/** Remove buying/search intent even when Thai is typed without a space. */
export function normalizeProductSearchQuery(value) {
  let text = normalizeProductTypos(value).trim()
    // A quote request and its quantity describe the transaction, not the
    // product identity. Keep them in the original customer turn for quoting.
    .replace(/^(?:(?:ขอ|ต้องการ|อยากได้|ทำ|ทํา|ออก|ส่ง)\s*)?ใบเสนอราคา\s*(?:ค่ะ|คะ|ครับ)?\s*[:：-]?\s*/iu, "")
    .replace(/หลังสักหลาด/giu, "สักหลาด")
    .replace(/แผ่น\s*ใยขัด\s*(?:สก๊อตไบร์ท|สก็อตไบร์ท|สก๊อตไบรท์|สก็อตไบรท์)(?:\s*ใยขัดสังเคราะห์)?/giu, "แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท")
    .replace(/\bNo\.?\s*(\d{1,5}[A-Z]?)\b/giu, "#$1")
    .replace(/\s*(?:=|จำนวน|qty|quantity)\s*\d{1,6}\s*(?:ชิ้น|ตัว|อัน|แผ่น|แพ็ค|แพ็ก|แพค|ชุด|ถุง|เส้น|ใบ|กล่อง|ม้วน|pcs?)?(?:ครับ|ค่ะ|คะ)?\s*$/iu, (assignment, offset, whole) => {
      // A named product facet is identity, even when it uses '='. Only a
      // trailing order quantity may be removed from the catalog query.
      const preceding = whole.slice(0, offset).trimEnd();
      return /^\s*=/.test(assignment)
        && /(?:เบอร์|grit|ขนาด|size|diameter|width|length|holes?|รู)\s*$/iu.test(preceding)
        ? assignment : "";
    })
    .trim();
  let previous = "";
  while (text && text !== previous) {
    previous = text;
    text = text
      .replace(THAI_AVAILABILITY_PREFIX_RE, "")
      .replace(THAI_SEARCH_PREFIX_RE, "")
      .replace(ENGLISH_SEARCH_PREFIX_RE, "")
      .replace(THAI_SEARCH_SUFFIX_RE, "")
      .replace(/^[\s.:：]+(?=\p{L})/u, "")
      .trim();
  }
  return text || String(value ?? "").trim();
}

/**
 * Keep model/name/brand terms for the database scan and leave exact variant
 * matching to matchesExplicitProductVariant. This bridges equivalent units
 * such as `5 นิ้ว` in chat and `5\"` in the catalog.
 */
export function productIdentitySearchText(value) {
  return String(value ?? "")
    .replace(ROLL_DIMENSION_RE, " ")
    .replace(new RegExp(DIMENSION_TUPLE_SOURCE, "giu"), " ")
    .replace(new RegExp(SCALAR_DIMENSION_SOURCE, "giu"), " ")
    .replace(/(?:เบอร์|grit)\s*[:=]?\s*#?\s*P\s*\d{1,5}[A-Z]?/gi, " ")
    .replace(/\bNo\.?\s*\d{1,5}[A-Z]?\b/gi, " ")
    .replace(/\b\d{1,5}[A-Z]?\s*grit\b/gi, " ")
    .replace(/#\s*\d{1,5}[A-Z]?/gi, " ")
    .replace(/\bP\s*\d{1,5}[A-Z]?\b/gi, " ")
    .replace(/(?:เบอร์|grit)\s*[:=]?\s*#?\s*\d{1,5}[A-Z]?/gi, " ")
    .replace(/(?:ไม่มีรู|ไม่เจาะรู|no\s*holes?|\b\d{1,3}\s*รู\b|\bholes?\s*[:=]?\s*\d{1,3}\b)/giu, " ")
    .replace(/(?:^|\s)(?:ขนาด|ไซซ์|size|เบอร์|grit)\s*[:=]?(?=\s|$)/giu, " ")
    .replace(/สี\s*(?:แดง|เขียว|น้ำเงิน|ดำ|ขาว|เหลือง|เทา|ชมพู|ส้ม)/giu, " ")
    .replace(/ราคา\s*(?:เท่าไหร่|เท่าไร|กี่บาท)?/giu, " ")
    .replace(/(?<![\p{L}\p{M}\p{N}#./,+×*-])\d{1,6}\s*(?:ชิ้น|ตัว|อัน|แผ่น|แพ็ค|แพ็ก|แพค|ชุด|ถุง|เส้น|ใบ|กล่อง|ม้วน|pcs?)\s*$/iu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sourceText(product) {
  const canonicalName = product?.name_th || product?.name_en;
  return [
    canonicalName,
    product?.brand,
  ].filter(Boolean).join(" ");
}

function extractSizes(value) {
  const text = String(value ?? "");
  const dimensions = [];
  const withoutRollDimensions = text.replace(ROLL_DIMENSION_RE, (full, width, length, unit) => {
    dimensions.push(`${Number(width)}นิ้วx${Number(length)}${rollLengthUnit(unit)}`);
    return " ".repeat(full.length);
  });
  const tupleRe = new RegExp(`\\b(\\d+(?:\\.\\d+)?(?:\\s*[x×*]\\s*\\d+(?:\\.\\d+)?){1,3})${DIMENSION_UNIT_SEPARATOR_SOURCE}(${DIMENSION_UNIT_SOURCE})`, "giu");
  const textWithoutTuples = withoutRollDimensions.replace(tupleRe, (full, tuple, rawUnit) => {
    const values = String(tuple).split(/\s*[x×*]\s*/iu).map((part) => Number(part));
    if (values.length >= 2 && values.every((part) => Number.isFinite(part) && part > 0)) {
      const unit = /มม|mm/i.test(rawUnit) ? "มม." : "นิ้ว";
      dimensions.push(`${values.join("x")}${unit}`);
    }
    return " ".repeat(full.length);
  });
  const re = new RegExp(`\\b(\\d+(?:\\.\\d+)?)${DIMENSION_UNIT_SEPARATOR_SOURCE}(${DIMENSION_UNIT_SOURCE})`, "giu");
  for (const match of textWithoutTuples.matchAll(re)) {
    const number = Number(match[1]);
    if (!Number.isFinite(number) || number <= 0) continue;
    const unit = /มม|mm/i.test(match[2]) ? "มม." : "นิ้ว";
    dimensions.push(`${number}${unit}`);
  }
  return unique(dimensions);
}

function extractGrits(value) {
  const text = String(value ?? "");
  const values = [];
  for (const match of text.matchAll(/#\s*(\d{1,5}[A-Z]?)/gi)) values.push(`#${match[1].toUpperCase()}`);
  for (const match of text.matchAll(/\bP\s*(\d{1,5}[A-Z]?)\b/gi)) values.push(`#${match[1].toUpperCase()}`);
  for (const match of text.matchAll(/(?:เบอร์|grit)\s*[:=]?\s*#?\s*(\d{1,5}[A-Z]?)/gi)) values.push(`#${match[1].toUpperCase()}`);
  for (const match of text.matchAll(/\bNo\.?\s*(\d{1,5}[A-Z]?)\b/gi)) values.push(`#${match[1].toUpperCase()}`);
  for (const match of text.matchAll(/\b(\d{1,5}[A-Z]?)\s*grit\b/gi)) values.push(`#${match[1].toUpperCase()}`);
  return unique(values);
}

function extractHoles(value) {
  const text = String(value ?? "");
  const values = [];
  if (/ไม่มีรู|ไม่เจาะรู|no\s*holes?/i.test(text)) values.push("ไม่มีรู");
  for (const match of text.matchAll(/\b(\d{1,3})\s*รู/giu)) values.push(`${Number(match[1])} รู`);
  for (const match of text.matchAll(/\b(?:holes?|孔)\s*[:=]?\s*(\d{1,3})\b/giu)) values.push(`${Number(match[1])} รู`);
  return unique(values);
}

function extractBackings(value) {
  const text = String(value ?? "");
  const values = [];
  if (/สักหลาด|velcro|hook\s*(?:and|&)\s*loop/i.test(text)) values.push("สักหลาด");
  if (/หลังกาว|adhesive|\bpsa\b/i.test(text)) values.push("หลังกาว");
  if (/หลังอ่อน/i.test(text)) values.push("หลังอ่อน");
  if (/หลังแข็ง/i.test(text)) values.push("หลังแข็ง");
  return unique(values);
}

const FIELD_DEFINITIONS = [
  { key: "size", questionTh: "ใช้ขนาดเท่าไร", questionEn: "what size do you need", extract: extractSizes },
  { key: "grit", questionTh: "ต้องการเบอร์ความละเอียดอะไร", questionEn: "what grit do you need", extract: extractGrits },
  { key: "holes", questionTh: "ต้องการกี่รู", questionEn: "what hole pattern do you need", extract: extractHoles },
  { key: "backing", questionTh: "ต้องการแบบสักหลาดหรือหลังกาว", questionEn: "which backing type do you need", extract: extractBackings },
];

export function productMatchFacets(value) {
  const normalized = normalizeProductTypos(value);
  return Object.fromEntries(FIELD_DEFINITIONS.map((field) => [field.key, field.extract(normalized)]));
}

/**
 * Post-filter substring database matches when the customer supplied a precise
 * facet. For example, `%#120%` also matches `#1200`; this guard keeps only the
 * exact requested grit. A catalog row without the supplied facet fails closed.
 */
export function matchesExplicitProductVariant(query, product) {
  const candidate = sourceText(product);
  for (const field of FIELD_DEFINITIONS) {
    const requested = field.extract(query);
    if (requested.length === 0) continue;
    const available = new Set(field.extract(candidate));
    if (field.key === "size") {
      for (const { width } of productRollDimensions(candidate)) available.add(`${width}นิ้ว`);
    }
    if (available.size === 0 || !requested.every((value) => available.has(value))) return false;
  }
  return true;
}

function joinThai(questions) {
  if (questions.length <= 1) return questions[0] ?? "ต้องการรุ่นย่อยแบบไหน";
  return `${questions.slice(0, -1).join(" ")} และ${questions.at(-1)}`;
}

function joinEnglish(questions) {
  if (questions.length <= 1) return questions[0] ?? "which variant do you need";
  if (questions.length === 2) return `${questions[0]} and ${questions[1]}`;
  return `${questions.slice(0, -1).join(", ")}, and ${questions.at(-1)}`;
}

/**
 * Tell the chatbot which variant facts are still missing. The result is based
 * only on fields that actually vary across the matched catalog rows, so the
 * bot does not ask unnecessary questions.
 */
export function buildProductSelection(query, products) {
  if (!Array.isArray(products) || products.length < 2) return null;

  const missing = [];
  /** @type {Record<string, string[]>} */
  const availableValues = {};
  for (const field of FIELD_DEFINITIONS) {
    const values = naturalSort(unique(products.flatMap((product) => field.extract(sourceText(product)))));
    if (values.length > 1 && field.extract(query).length === 0) {
      missing.push(field);
      availableValues[field.key] = values.slice(0, 24);
    }
  }

  if (missing.length === 0) return null;
  const questionsTh = missing.map((field) => field.questionTh);
  const questionsEn = missing.map((field) => field.questionEn);
  return {
    selection_required: true,
    missing_fields: missing.map((field) => field.key),
    available_values: availableValues,
    clarification_question_th: `สินค้านี้มีหลายตัวเลือกค่ะ ${joinThai(questionsTh)}คะ`,
    clarification_question_en: `This product has several variants. Please tell me ${joinEnglish(questionsEn)}.`,
  };
}

export function productSearchDisposition(result) {
  if (!result || typeof result !== "object") return "none";
  if (result.selection_required === true) return "needs_selection";
  if (Array.isArray(result.clarification_candidates) && result.clarification_candidates.length > 0) {
    return "needs_selection";
  }
  if (Array.isArray(result.products) && result.products.length > 0) return "resolved";
  if (result.sku && !result.error) return "resolved";
  if (Number(result.count ?? 0) === 0) return "unresolved";
  return "none";
}

/** Product lookup must run before tools that can mutate sales workflow state. */
export function prioritizeProductToolCalls(calls) {
  return calls
    .map((call, index) => ({ call, index }))
    .sort((left, right) => {
      const leftPriority = left.call?.name === "find_products" || left.call?.name === "get_product_detail" ? 0 : 1;
      const rightPriority = right.call?.name === "find_products" || right.call?.name === "get_product_detail" ? 0 : 1;
      return leftPriority - rightPriority || left.index - right.index;
    });
}

export function shouldSuppressToolForProductSearch(toolName, disposition) {
  if (disposition !== "needs_selection") return false;
  return toolName === "capture_lead" ||
    toolName === "get_exact_price" ||
    toolName === "request_quote" ||
    toolName === "link_quote_customer";
}
