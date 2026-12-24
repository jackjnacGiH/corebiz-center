import type { SGroup, SProduct } from "./products";
import {
  buildFamilyShowcase,
  detectShowcaseFamily,
  isNonSandpaperProductLike,
  MIRKA_GOLD_GROUP_ID,
  MIRKA_GOLD_SHOWCASE,
  VELCRO_HOLE_OPTIONS,
  type FamilyBuildContext,
  type GroupShowcaseConfig,
  type ShowcaseGritStage,
  type ShowcaseHoleOption,
} from "./showcaseFamilies";

export {
  MIRKA_GOLD_GROUP_ID,
  MIRKA_GOLD_SHOWCASE,
  VELCRO_HOLE_OPTIONS,
  detectShowcaseFamily,
  isNonSandpaperProductLike,
  type GroupShowcaseConfig,
  type ShowcaseFamilyId,
  type ShowcaseFaqItem,
  type ShowcaseGritStage,
  type ShowcaseHoleOption,
  type ShowcaseLayer,
  type ShowcaseQuickSpec,
  type ShowcaseSizeSpec,
  type ShowcaseSpecRow,
  type ShowcaseSubstrate,
  type ShowcaseTip,
} from "./showcaseFamilies";

/**
 * Reversible rollout gating for the compact-Hero + full-width 20-row SKU table layout.
 * Piloted initially on the 9 groups of category "ตะไบเพชร"; flip
 * ENABLE_FULLWIDTH_TABLE_ALL_LARGE_GROUPS to true to roll out across all large (>6 sizes) groups.
 */
export const ENABLE_FULLWIDTH_TABLE_ALL_LARGE_GROUPS = false;

export const FULLWIDTH_TABLE_CATEGORY_SLUGS = new Set<string>([
  "grinding-wheels", // หินเจียร
  "diamond-files", // ตะไบเพชร
  "polishing-stones", // หินขัดแม่พิมพ์
  "abrasive-points", // หัวเจียร
  "grinding-wheel-dressers", // อุปกรณ์แต่งหินเจียร
  "abrasive-sheets", // แผ่นขัดงาน
  "carbide-burrs", // หัวเจียรคาร์ไบด์
  "abrasive-compounds", // อุปกรณ์ขัดแบบครีม
  "ceramic-fiber-polishing-brush", // แปรงเซรามิกไฟเบอร์
  "cup-wheels", // หินถ้วย
  "internal-grinding-wheels", // หินเจียรรูใน
  "stick-grinding-stones", // หินแท่ง
  "resin-bond-diamond-wheels", // หินเพชรเรซินบอนด์
  "polishing-brushes", // แปรงขัดเงา
  "diamond-stones", // หินเพชร
  "diamond-needles", // เข็มเพชร
  "technician-files", // ตะไบช่าง
  "rubber-polishing-points", // ลูกยางขัดเงา
]);

export const PILOT_FULLWIDTH_TABLE_GROUP_IDS = new Set<string>([
  "4d8ad341-5582-41b0-bf54-60572d097f70", // ตะไบเพชร Diamond File
  "d63c2050-76f4-44ae-a204-95a16b457895", // ตะไบเพชร Diamond Bent File
  "6e82c0ea-5279-4c2e-88b4-6836fb8ccc9d", // ตะไบเพชร Diamond Machine File
  "7682e588-3daa-4ac6-af81-e2d854e32f51", // ตะไบเพชร Thin Diamond Tip File
  "32e86158-63c7-4aad-89df-6b7fbb13fcde", // ตะไบเพชร Diamond Tapered Machine File
  "66dd9ceb-7856-4ef3-88fa-1c18c37657c1", // ตะไบเพชร Diamond Tip File
  "d25ca092-2e74-4c2a-bbe2-e64fe55a3e66", // ตะไบเพชร Tapered Diamond File
  "14b94ecd-c2c4-4672-ba54-96b073c0ed56", // ตะไบเพชร Thin Flat Diamond File
  "de326d50-ec6b-46b7-bce9-43d255f447e7", // ตะไบเพชร Diamond Tapered File
]);

// Reversible pilot flag for BKK single-size multi-model groups: promotes model token
// (e.g. W-46, W-60, W-80) into the size/model dropdown alongside true per-SKU grit.
const ENABLE_BKK_MODEL_DROPDOWN_ALL_GROUPS = false;
const PILOT_BKK_MODEL_DROPDOWN_GROUP_IDS = new Set<string>([
  "a3cb5791-b9df-4110-8b0f-96d10ef25b31", // 10นิ้ว 255x25x31.75 หินเจียรราบ สีขาว W-46/W-60/W-80
]);

export function isBkkModelDropdownPilot(groupId?: string | null): boolean {
  if (ENABLE_BKK_MODEL_DROPDOWN_ALL_GROUPS) return true;
  if (!groupId) return false;
  return PILOT_BKK_MODEL_DROPDOWN_GROUP_IDS.has(groupId);
}

export function shouldUseFullWidthGroupLayout(
  groupId: string,
  sizeCount: number,
  categorySlugs?: ReadonlyArray<string | null | undefined>,
): boolean {
  if (PILOT_FULLWIDTH_TABLE_GROUP_IDS.has(groupId)) return true;
  if (categorySlugs?.some((slug) => Boolean(slug && FULLWIDTH_TABLE_CATEGORY_SLUGS.has(slug.trim())))) {
    return true;
  }
  return ENABLE_FULLWIDTH_TABLE_ALL_LARGE_GROUPS && sizeCount > 10;
}

export interface ParsedGroupVariant {
  product: SProduct;
  size: string;
  sizeLabel: string;
  grit: number;
  hasGrit: boolean;
  rowKey: string;
  rowLabel: string;
  rowSubLabel?: string;
  rowSortValue: number;
  density?: string;
  color?: string;
  variantType?: string;
}

export interface MatrixRow {
  rowKey: string;
  rowLabel: string;
  rowSubLabel?: string;
  grit: number;
  hasGrit: boolean;
  rowSortValue: number;
  stage: ShowcaseGritStage | null;
  bySize: Record<string, ParsedGroupVariant | undefined>;
}

const SHARK_WOOD_EQUIV: Record<number, string> = {
  0: "≈ #240",
  1: "≈ #180",
  2: "≈ #150",
  3: "≈ #120",
  4: "≈ #100",
  5: "≈ #80",
};

const DENSITY_SHORT_LABEL: Record<string, string> = {
  "5P": "นิ่ม Soft",
  "7P": "กลาง Med",
  "9P": "แน่น Firm",
  "12P": "แข็ง Hard",
};

function normalizeRawText(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(/[”″]/g, '"')
    .replace(/''/g, '"')
    .replace(/[×*]/g, "x")
    .replace(/\s+/g, " ")
    .trim();
}

function parseFractionOrFloat(token: string): number {
  const clean = token.trim();
  if (clean.includes("/")) {
    const [num, den] = clean.split("/").map(Number);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) return num / den;
  }
  const n = Number(clean);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

function extractSizeFromText(raw: string): { size: string; sizeLabel: string } | null {
  if (!raw) return null;

  // 1. 3D metric (e.g. 10x9x3mm, 15x13.5x3mm, 40x25x6mm.)
  const m3d = raw.match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(?:mm\.?|มม\.?)/i);
  if (m3d) {
    const size = `${m3d[1]}x${m3d[2]}x${m3d[3]}mm`;
    return { size, sizeLabel: `${m3d[1]}×${m3d[2]}×${m3d[3]} มม.` };
  }

  // 2. Yard roll (e.g. 2"x50Y., 4" x 50Y, 12"x50Y)
  const mYard = raw.match(/(\d+(?:\.\d+)?)\s*(?:"|นิ้ว)\s*x\s*(\d+)\s*(?:y\.?|หลา)/i);
  if (mYard) {
    const size = `${mYard[1]}"x${mYard[2]}Y`;
    return { size, sizeLabel: `${mYard[1]}" × ${mYard[2]} หลา` };
  }

  // 3. Roll in meters (e.g. 140mm.x10M., 6นิ้วx10M.)
  const mMeterMm = raw.match(/(\d+(?:\.\d+)?)\s*mm\.?\s*x\s*(\d+(?:\.\d+)?)\s*m\.?/i);
  if (mMeterMm) {
    const size = `${mMeterMm[1]}mmx${mMeterMm[2]}M`;
    return { size, sizeLabel: `${mMeterMm[1]} มม. × ${mMeterMm[2]} ม.` };
  }
  const mMeterInch = raw.match(/(\d+(?:\.\d+)?)\s*(?:"|นิ้ว)\s*x\s*(\d+(?:\.\d+)?)\s*m\.?/i);
  if (mMeterInch) {
    const size = `${mMeterInch[1]}"x${mMeterInch[2]}M`;
    return { size, sizeLabel: `${mMeterInch[1]}" × ${mMeterInch[2]} ม.` };
  }

  // 4. Compound inch x inch (e.g. 6"x1", 4"x1/2", 9"x11", 6" x 9")
  const mInch2d = raw.match(/(\d+(?:\.\d+)?)\s*(?:"|นิ้ว)\s*x\s*(\d+(?:\/\d+|\.\d+)?)\s*(?:"|นิ้ว)/i);
  if (mInch2d) {
    const size = `${mInch2d[1]}"x${mInch2d[2]}"`;
    return { size, sizeLabel: `${mInch2d[1]}" × ${mInch2d[2]}"` };
  }

  // 5. 2D metric NOT parenthetical after an inch size (e.g. 10x330mm., 20x520mm.)
  const withoutParen = raw.replace(/\([^)]*\)/g, " ");
  const m2d = withoutParen.match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(?:mm\.?|มม\.?)/i);
  if (m2d) {
    const size = `${m2d[1]}x${m2d[2]}mm`;
    return { size, sizeLabel: `${m2d[1]}×${m2d[2]} มม.` };
  }

  // 6. Single inch size (e.g. 5", 6", 4นิ้ว, 12")
  const mInch = raw.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:"|นิ้ว)/i);
  if (mInch) {
    const size = mInch[1];
    return { size, sizeLabel: `${size}"` };
  }

  // 7. Single metric diameter (e.g. 100mm, 125mm)
  const mMm = raw.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:mm\.?|มม\.?)/i);
  if (mMm) {
    const size = `${mMm[1]}mm`;
    return { size, sizeLabel: `${mMm[1]} มม.` };
  }

  // 8. Unitless 3D fractional/decimal dimensions (e.g. 1/16x1/4x6, 5/32x5/32x6)
  const mUnitless3d = withoutParen.match(
    /(?:^|\s)(\d+(?:\/\d+|\.\d+)?)\s*x\s*(\d+(?:\/\d+|\.\d+)?)\s*x\s*(\d+(?:\/\d+|\.\d+)?)(?=\s|$)/i,
  );
  if (mUnitless3d) {
    const size = `${mUnitless3d[1]}x${mUnitless3d[2]}x${mUnitless3d[3]}`;
    return { size, sizeLabel: `${mUnitless3d[1]}×${mUnitless3d[2]}×${mUnitless3d[3]}` };
  }

  // 9. Unitless 2D dimensions (e.g. 5.5x0.5, 5.5x1.5)
  const mUnitless2d = withoutParen.match(
    /(?:^|\s)(\d+(?:\/\d+|\.\d+)?)\s*x\s*(\d+(?:\/\d+|\.\d+)?)(?=\s|$)/i,
  );
  if (mUnitless2d) {
    const size = `${mUnitless2d[1]}x${mUnitless2d[2]}`;
    return { size, sizeLabel: `${mUnitless2d[1]}×${mUnitless2d[2]}` };
  }

  // 10. Metric shank/diameter specs (e.g. D0.3x2-4x35L)
  const mShankD = raw.match(/\b(D\d+(?:\.\d+)?(?:\s*x\s*[\d.-]+)+L?)\b/i);
  if (mShankD) {
    const size = mShankD[1].replace(/\s+/g, "");
    return { size, sizeLabel: size.replace(/x/gi, "×") };
  }

  return null;
}

function extractModelToken(product: Pick<SProduct, "name_th" | "name_en">): string | null {
  const th = normalizeRawText(product.name_th);
  const en = normalizeRawText(product.name_en);
  const mTh = th.match(/\b([A-Z]{1,6}-\d+[A-Z0-9-]*)\b/);
  if (mTh) return mTh[1];
  const mEn = en.match(/\b([A-Z]{1,6}-\d+[A-Z0-9-]*)\b/);
  if (mEn) return mEn[1];
  return null;
}

function extractModelCodeLabel(
  product: Pick<SProduct, "sku" | "name_th" | "name_en" | "spec">,
): { size: string; sizeLabel: string } {
  const th = normalizeRawText(product.name_th);
  const en = normalizeRawText(product.name_en);
  const token = extractModelToken(product);
  const rawSpec = product.spec as Record<string, unknown> | null | undefined;
  const mfgSku =
    typeof rawSpec?.manufacturer_sku === "string" ? rawSpec.manufacturer_sku.trim() : "";
  const code = token || mfgSku || product.sku.trim().replace(/^SR-/i, "");

  const packMatch =
    th.match(/\((\d+)\s*pcs\.?\/set\)/i) ?? en.match(/\((\d+)\s*pcs\.?\/set\)/i);
  if (packMatch) {
    return {
      size: `${code}-${packMatch[1]}pcs`,
      sizeLabel: `${code} (${packMatch[1]} ชิ้น/ชุด)`,
    };
  }
  return { size: code, sizeLabel: code };
}

const GRIT_RANGE_TOKEN_RE =
  /\s*(?:#\s*\d{1,4}\s*[-–/]\s*#?\s*\d{1,4}(?:\s*[-–/]\s*#?\s*\d{1,4})*|เบอร์\s*\d{1,4}\s*[-–/]\s*\d{1,4}(?:\s*[-–/]\s*\d{1,4})*|เบอร์\s*\d{1,4}\s*และ\s*\d{1,4})/gu;
const TRAILING_SINGLE_GRIT_RE = /\s+เบอร์\s*\d{1,4}[A-Za-z0-9]*\s*$/u;

function stripGritRangeTokens(raw: string): string {
  return raw.replace(GRIT_RANGE_TOKEN_RE, " ").replace(/\s+/g, " ").trim();
}

/**
 * Strips embedded grit-range spans (e.g. `เบอร์ 46-80`, `เบอร์46 และ 100`, `เบอร์ 46/60/80`)
 * and, by default, trailing redundant single-grit suffixes (`เบอร์ 60`) from a variant
 * heading shown on `/g/[id]`.
 */
export function formatGroupVariantHeading(
  nameTh: string | null | undefined,
  opts?: { stripTrailingSingleGrit?: boolean },
): string {
  if (!nameTh) return "";
  let cleaned = stripGritRangeTokens(nameTh);
  if (opts?.stripTrailingSingleGrit !== false) {
    cleaned = cleaned.replace(TRAILING_SINGLE_GRIT_RE, "").trim();
  }
  return cleaned;
}

function extractGritFromText(raw: string, stripRanges = false): number | null {
  if (!raw) return null;
  const cleaned = stripRanges ? stripGritRangeTokens(raw) : raw;
  const m = cleaned.match(/#\s*(\d{1,4})\b/);
  if (m) return Number(m[1]);
  const mThai = cleaned.match(stripRanges ? /เบอร์\s*(\d{1,4})(?:\b|[A-Za-z])/ : /เบอร์\s*(\d{1,4})\b/);
  if (mThai) return Number(mThai[1]);
  return null;
}

function extractGritFromSpec(spec: SProduct["spec"] | undefined): number | null {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return null;
  const attrs = (spec as Record<string, unknown>).attributes;
  if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) return null;
  const attrsRec = attrs as Record<string, unknown>;
  for (const key of ["ความละเอียด(เบอร์)", "เบอร์"]) {
    const rawVal = attrsRec[key];
    if (typeof rawVal === "number" && Number.isFinite(rawVal) && rawVal >= 0 && rawVal <= 9999) {
      return Math.trunc(rawVal);
    }
    if (typeof rawVal !== "string") continue;
    const val = rawVal.trim();
    if (!val) continue;
    if (/\d+\s*[-–/]\s*\d+|\d+\s*และ\s*\d+/.test(val)) continue;
    const m = val.match(/^#?\s*(\d{1,4})(?:\b|[A-Za-z])/);
    if (m) return Number(m[1]);
  }
  return null;
}

function extractDensityFromText(raw: string): string | undefined {
  // Only match non-woven fiber densities (5P, 7P, 9P, 12P), never flap counts (46P, 48P, 72P).
  const m = raw.match(/(?:^|[^\dA-Za-z])(5|7|9|12)\s*P(?![A-Za-z0-9])/i);
  return m ? `${m[1]}P` : undefined;
}

function extractColorFromText(raw: string): string | undefined {
  if (/สีเขียว|\bgreen\b/i.test(raw)) return "สีเขียว";
  if (/สีแดง|\bred\b|\bmaroon\b/i.test(raw)) return "สีแดง";
  if (/สีเทา|\bgr[ae]y\b/i.test(raw)) return "สีเทา";
  if (/สีดำ|\bblack\b/i.test(raw)) return "สีดำ";
  if (/สีน้ำเงิน|น้ำเงิน|\bblue\b/i.test(raw)) return "สีน้ำเงิน";
  if (/สีม่วง|\bpurple\b/i.test(raw)) return "สีม่วง";
  if (/สีครีม|\bcream\b/i.test(raw)) return "สีครีม";
  if (/สีน้ำตาล|\bbrown\b/i.test(raw)) return "สีน้ำตาล";
  if (/สีเหลือง|\byellow\b/i.test(raw)) return "สีเหลือง";
  if (/สีขาว|\bwhite\b/i.test(raw)) return "สีขาว";
  return undefined;
}

function extractVariantTypeFromText(raw: string): string | undefined {
  if (/ผสมผ้าทราย/.test(raw)) return "ผสมผ้าทราย";
  if (/สก๊อตไบร์ทล้วน|ใยสังเคราะห์ล้วน|ใยล้วน/.test(raw)) return "ใยล้วน";
  if (/ผ้าทรายล้วน/.test(raw)) return "ผ้าทรายล้วน";
  if (/หลังแข็ง/.test(raw)) return "หลังแข็ง";
  if (/หลังอ่อน/.test(raw)) return "หลังอ่อน";
  if (/หลังกาว|\bpsa\b/i.test(raw)) return "หลังกาว PSA";
  if (/สักหลาด|velcro/i.test(raw)) return "หลังสักหลาด";
  return undefined;
}

/**
 * Extracts normalized size, numeric grit (including #0!), density (5P/7P/9P/12P),
 * color, and variant type. Always prioritizes `name_th` over `name_en` to avoid
 * upstream English translation typos in catalog metadata.
 */
export function parseVariantAttributes(
  p: Pick<SProduct, "name_th" | "name_en"> & { group_name?: string | null; spec?: SProduct["spec"] },
  opts?: { accurateGritFromSpec?: boolean },
): {
  size: string;
  sizeLabel: string;
  grit: number;
  hasGrit: boolean;
  density?: string;
  color?: string;
  variantType?: string;
} {
  const th = normalizeRawText(p.name_th);
  const en = normalizeRawText(p.name_en);
  const grp = normalizeRawText(p.group_name);
  const grpSingleSize = grp && !/\d\s*"\s*-\s*\d/.test(grp) && !/\[.*,.*\]/.test(grp) ? extractSizeFromText(grp) : null;

  const sizeInfo =
    extractSizeFromText(th) ??
    extractSizeFromText(en) ??
    grpSingleSize ?? { size: "มาตรฐาน", sizeLabel: "มาตรฐาน" };
  const accurate = Boolean(opts?.accurateGritFromSpec);
  const rawGrit = accurate
    ? extractGritFromText(th, true) ?? extractGritFromSpec(p.spec) ?? extractGritFromText(en, true)
    : extractGritFromText(th, false) ?? extractGritFromText(en, false);
  const density = extractDensityFromText(th) ?? extractDensityFromText(en);
  const color = extractColorFromText(th) ?? extractColorFromText(en);
  const variantType = extractVariantTypeFromText(th) ?? extractVariantTypeFromText(en);

  return {
    size: sizeInfo.size,
    sizeLabel: sizeInfo.sizeLabel,
    grit: rawGrit !== null ? rawGrit : 9999,
    hasGrit: rawGrit !== null,
    density,
    color,
    variantType,
  };
}

function sizeSortTuple(size: string): number[] {
  // Pure numeric inch ("2", "5", "6", "12")
  if (/^\d+(?:\.\d+)?$/.test(size)) {
    return [0, Number(size), 0, 0];
  }
  // Yard roll (2"x50Y)
  const yard = size.match(/^(\d+(?:\.\d+)?)"x(\d+)Y/i);
  if (yard) {
    return [1, Number(yard[1]), Number(yard[2]), 0];
  }
  // Compound inch (4"x1/2", 6"x1", 6"x2", 12"x2")
  const inch2d = size.match(/^(\d+(?:\.\d+)?)"x(\d+(?:\/\d+|\.\d+)?)"/i);
  if (inch2d) {
    return [2, Number(inch2d[1]), parseFractionOrFloat(inch2d[2]), 0];
  }
  // 3D metric (10x9x3mm, 20x25x6mm)
  const m3d = size.match(/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)mm/i);
  if (m3d) {
    return [3, Number(m3d[3]), Number(m3d[1]), Number(m3d[2])];
  }
  // 2D metric (10x330mm, 20x520mm)
  const m2d = size.match(/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)mm/i);
  if (m2d) {
    return [4, Number(m2d[1]), Number(m2d[2]), 0];
  }
  const firstNum = size.match(/(\d+(?:\.\d+)?)/);
  if (firstNum) {
    const modelSuffixNum = size.match(/\([^)]*?(\d+)[^)]*\)$/);
    return [5, Number(firstNum[1]), modelSuffixNum ? Number(modelSuffixNum[1]) : 0, 0];
  }
  return [9, Number.MAX_SAFE_INTEGER, 0, 0];
}

export function compareSizeKeys(a: string, b: string): number {
  const ta = sizeSortTuple(a);
  const tb = sizeSortTuple(b);
  for (let i = 0; i < ta.length; i += 1) {
    if (ta[i] !== tb[i]) return ta[i] - tb[i];
  }
  return a.localeCompare(b, "th");
}

function hasMatrixCollisions(items: ParsedGroupVariant[]): boolean {
  const seen = new Set<string>();
  for (const v of items) {
    const k = `${v.size}::${v.rowKey}`;
    if (seen.has(k)) return true;
    seen.add(k);
  }
  return false;
}

/**
 * Sorts group variants cleanly across all 76 product groups and guarantees ZERO
 * `(size, rowKey)` collisions so every SKU is always selectable and placed in the matrix.
 */
export function sortShowcaseVariants(
  products: SProduct[],
  groupId?: string | null,
): ParsedGroupVariant[] {
  const pilotMode = isBkkModelDropdownPilot(groupId);
  const parsed = products.map((product) => ({
    product,
    ...parseVariantAttributes(product, { accurateGritFromSpec: pilotMode }),
  }));

  const distinctGrits = new Set<number>();
  const distinctDensities = new Set<string>();
  let isSharkWoodScale = false;

  for (const p of parsed) {
    if (p.hasGrit) distinctGrits.add(p.grit);
    if (p.density) distinctDensities.add(p.density);
  }

  if (
    distinctGrits.size >= 2 &&
    Math.max(...distinctGrits) <= 5 &&
    parsed.some((p) => /shark|ตราฉลาม/i.test(`${p.product.name_th} ${p.product.name_en ?? ""}`))
  ) {
    isSharkWoodScale = true;
  }

  // Row dimension mode:
  // 1) All SKUs share the same grit (or none) & differ by density (5P/7P/9P/12P) -> density rows!
  // 2) Multiple densities AND multiple grits (e.g. 33-SKU grey nonwoven group) -> composite density + grit rows!
  // 3) Standard grit rows (#0..#5000).
  const densityOnlyMode = distinctGrits.size <= 1 && distinctDensities.size >= 2;
  const densityGritMode = distinctGrits.size >= 2 && distinctDensities.size >= 2;

  const variants: ParsedGroupVariant[] = parsed.map((item) => {
    let rowKey: string;
    let rowLabel: string;
    let rowSubLabel: string | undefined;
    let rowSortValue: number;

    if (densityOnlyMode && item.density) {
      const dNum = Number(item.density.replace(/\D/g, "")) || 99;
      rowKey = `density:${item.density}`;
      rowLabel = item.density;
      rowSubLabel = DENSITY_SHORT_LABEL[item.density] ?? (item.hasGrit ? `#${item.grit}` : undefined);
      rowSortValue = dNum;
    } else if (densityGritMode && item.density) {
      const dNum = Number(item.density.replace(/\D/g, "")) || 99;
      rowKey = item.hasGrit ? `dg:${item.density}:${item.grit}` : `density:${item.density}`;
      rowLabel = item.hasGrit ? `${item.density} #${item.grit}` : item.density;
      rowSubLabel = DENSITY_SHORT_LABEL[item.density];
      rowSortValue = dNum * 10000 + (item.hasGrit ? item.grit : 9999);
    } else if (item.hasGrit) {
      rowKey = `grit:${item.grit}`;
      rowLabel = `#${item.grit}`;
      rowSubLabel = isSharkWoodScale ? SHARK_WOOD_EQUIV[item.grit] : undefined;
      rowSortValue = item.grit;
    } else {
      const fallback = item.color ?? item.variantType ?? item.density ?? item.product.sku;
      rowKey = `attr:${fallback}`;
      rowLabel = fallback;
      rowSortValue = 9999;
    }

    return {
      ...item,
      rowKey,
      rowLabel,
      rowSubLabel,
      rowSortValue,
    };
  });

  // Collision-proof pass 1: disambiguate `size` with semantic attributes when needed
  if (hasMatrixCollisions(variants)) {
    const disambiguators: Array<(v: ParsedGroupVariant) => string | undefined> = [
      (v) => v.variantType,
      (v) => v.color,
      (v) => v.density,
      (v) => v.product.brand?.trim() || undefined,
    ];

    for (const getter of disambiguators) {
      if (!hasMatrixCollisions(variants)) break;
      // Check if this attribute distinguishes at least one colliding pair
      const buckets = new Map<string, ParsedGroupVariant[]>();
      for (const v of variants) {
        const key = `${v.size}::${v.rowKey}`;
        const list = buckets.get(key) ?? [];
        list.push(v);
        buckets.set(key, list);
      }
      let helpsCollision = false;
      for (const group of buckets.values()) {
        if (group.length > 1) {
          const vals = new Set(group.map((x) => getter(x) ?? ""));
          if (vals.size > 1) {
            helpsCollision = true;
            break;
          }
        }
      }
      if (helpsCollision) {
        for (const v of variants) {
          const tag = getter(v);
          if (tag && !v.size.includes(tag)) {
            v.size = `${v.size} ${tag}`;
            v.sizeLabel = `${v.sizeLabel} · ${tag}`;
          }
        }
      }
    }
  }

  // Model-code promotion: replace generic "มาตรฐาน" with explicit model codes (e.g. BF-600, PTF-12F, MBF-600)
  // when variants collide, mix sized + unsized items, or carry explicit model tokens.
  if (
    variants.length > 1 &&
    variants.some((v) => v.size === "มาตรฐาน") &&
    (hasMatrixCollisions(variants) ||
      variants.some((v) => v.size !== "มาตรฐาน") ||
      variants.some((v) => extractModelToken(v.product) !== null))
  ) {
    for (const v of variants) {
      if (v.size === "มาตรฐาน") {
        const modelInfo = extractModelCodeLabel(v.product);
        v.size = modelInfo.size;
        v.sizeLabel = modelInfo.sizeLabel;
      }
    }
  }

  // Pilot single-size multi-model promotion: keep true grit rows (#46, #60, #80) while
  // differentiating size/model selector options as e.g. 10" (W-46), 10" (W-60), 10" (W-80).
  if (pilotMode && variants.length > 1) {
    const distinctBaseSizes = new Set(variants.map((v) => v.size));
    if (distinctBaseSizes.size === 1) {
      const modelTokens = variants.map((v) => extractModelToken(v.product));
      if (modelTokens.every((t): t is string => Boolean(t)) && new Set(modelTokens).size === variants.length) {
        variants.forEach((v, idx) => {
          const token = modelTokens[idx];
          if (v.size === "มาตรฐาน") {
            v.size = token;
            v.sizeLabel = token;
          } else {
            v.size = `${v.size} (${token})`;
            v.sizeLabel = `${v.sizeLabel} (${token})`;
          }
        });
      }
    }
  }

  // Collision-proof pass 2: guarantee 100% uniqueness via model code or SKU if identical names ever exist
  if (hasMatrixCollisions(variants)) {
    const buckets = new Map<string, ParsedGroupVariant[]>();
    for (const v of variants) {
      const key = `${v.size}::${v.rowKey}`;
      const list = buckets.get(key) ?? [];
      list.push(v);
      buckets.set(key, list);
    }
    for (const group of buckets.values()) {
      if (group.length <= 1) continue;
      const usedSuffixes = new Set<string>();
      for (const v of group) {
        const skuClean = v.product.sku.trim();
        const modelInfo = extractModelCodeLabel(v.product);
        let suffix = extractModelToken(v.product) || modelInfo.size || skuClean.replace(/^SR-/i, "");
        if (usedSuffixes.has(suffix)) suffix = skuClean;
        usedSuffixes.add(suffix);
        if (v.size === "มาตรฐาน") {
          v.size = suffix;
          v.sizeLabel = suffix === modelInfo.size ? modelInfo.sizeLabel : suffix;
        } else {
          v.size = `${v.size} (${suffix})`;
          v.sizeLabel = `${v.sizeLabel} (${suffix})`;
        }
      }
    }
  }

  return variants.sort((a, b) => {
    const szCmp = compareSizeKeys(a.size, b.size);
    if (szCmp !== 0) return szCmp;
    if (a.rowSortValue !== b.rowSortValue) return a.rowSortValue - b.rowSortValue;
    if (a.grit !== b.grit) return a.grit - b.grit;
    return a.product.sku.localeCompare(b.product.sku);
  });
}

/**
 * Pivots sorted variants by rowKey (grit, density, or composite density+grit) so buyers
 * can scan all sizes side-by-side. Guarantees total placed cells === variants.length.
 */
export function buildShowcaseMatrix(
  variants: ParsedGroupVariant[],
  stages: ShowcaseGritStage[],
): { sizes: string[]; sizeLabels: Record<string, string>; rows: MatrixRow[] } {
  const sizeLabels: Record<string, string> = {};
  for (const v of variants) {
    if (!(v.size in sizeLabels)) {
      sizeLabels[v.size] = v.sizeLabel || v.size;
    }
  }
  const sizes = Object.keys(sizeLabels).sort(compareSizeKeys);

  const byRow = new Map<string, MatrixRow>();
  for (const v of variants) {
    let row = byRow.get(v.rowKey);
    if (!row) {
      const matchedStage = v.hasGrit
        ? stages.find((s) => v.grit >= s.range[0] && v.grit <= s.range[1]) ?? null
        : stages[0] ?? null;
      row = {
        rowKey: v.rowKey,
        rowLabel: v.rowLabel,
        rowSubLabel: v.rowSubLabel,
        grit: v.grit,
        hasGrit: v.hasGrit,
        rowSortValue: v.rowSortValue,
        stage: matchedStage,
        bySize: {},
      };
      byRow.set(v.rowKey, row);
    }
    row.bySize[v.size] = v;
  }

  const rows = [...byRow.values()].sort((a, b) => {
    if (a.rowSortValue !== b.rowSortValue) return a.rowSortValue - b.rowSortValue;
    return a.rowLabel.localeCompare(b.rowLabel, "th");
  });

  return { sizes, sizeLabels, rows };
}

function inferPackagingFromProducts(products: SProduct[]): { boxQty: number; cartonQty: number } {
  let boxQty = 0;
  let cartonQty = 0;
  for (const p of products.slice(0, 8)) {
    const desc = p.description_th || "";
    if (!boxQty) {
      const mBox =
        desc.match(/Qty[’'\s]*Box\s*[:=]?\s*(\d+)/i) ??
        desc.match(/Qty[’'\s]*(\d+)\s*(?:Pcs\.?|ชิ้น|แผ่น|เส้น|ใบ)\s*\/\s*(?:Pack|Box|กล่อง|แพ็ค)/i) ??
        desc.match(/1\s*แพ็ค\s*(?:มี|บรรจุ)\s*(\d+)\s*(?:ชิ้น|แผ่น|ใบ)/i) ??
        desc.match(/(?:กล่องละ|แพ็คละ)\s*(\d+)/i);
      if (mBox) boxQty = Number(mBox[1]);
    }
    if (!cartonQty) {
      const mCtn =
        desc.match(/(?:CNT|CTN|Carton)\s*[:=]?\s*(\d+)/i) ??
        desc.match(/ลังละ\s*(\d+)/i);
      if (mCtn) cartonQty = Number(mCtn[1]);
    }
    if (boxQty && cartonQty) break;
  }
  return { boxQty, cartonQty };
}

function inferDiscInches(title: string, sizes: string[]): number | null {
  const numericSizes = sizes
    .map((s) => {
      const m = s.match(/^(\d+(?:\.\d+)?)$/);
      return m ? Number(m[1]) : null;
    })
    .filter((n): n is number => n !== null);
  if (numericSizes.length > 0) {
    return Math.min(...numericSizes);
  }
  const mTitle = normalizeRawText(title).match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:"|นิ้ว)/i);
  return mTitle ? Number(mTitle[1]) : null;
}

function buildContext(group: SGroup, products: SProduct[]): { ctx: FamilyBuildContext; sizes: string[] } {
  const variants = sortShowcaseVariants(products, group.id);
  const sizes = Array.from(new Set(variants.map((v) => v.size))).sort(compareSizeKeys);
  const sizeLabels = Array.from(new Set(variants.map((v) => v.sizeLabel || v.size)));
  const grits = Array.from(new Set(variants.filter((v) => v.hasGrit).map((v) => v.grit))).sort((a, b) => a - b);
  const brands = Array.from(new Set(products.map((p) => (p.brand || "").trim()).filter(Boolean)));
  const { boxQty, cartonQty } = inferPackagingFromProducts(products);
  const unitLabel = products.find((p) => p.unit?.trim())?.unit?.trim() || "ชิ้น";

  const gritListText =
    grits.length > 0
      ? grits.length <= 12
        ? grits.map((g) => `#${g}`).join(", ")
        : `#${grits[0]} – #${grits[grits.length - 1]} (ครบ ${grits.length} เบอร์)`
      : "";

  const cleanSizeLabels = sizeLabels.filter((s) => s !== "มาตรฐาน");
  const sizeListText =
    cleanSizeLabels.length === 0
      ? ""
      : cleanSizeLabels.length <= 4
        ? cleanSizeLabels.join(", ")
        : `ครบ ${cleanSizeLabels.length} รุ่น / ขนาด`;

  const ctx: FamilyBuildContext = {
    groupId: group.id,
    title: group.name,
    description: group.description ?? "",
    products,
    brands,
    discSizeInches: inferDiscInches(group.name, sizes),
    boxQty,
    cartonQty,
    gritMin: grits.length > 0 ? grits[0] : null,
    gritMax: grits.length > 0 ? grits[grits.length - 1] : null,
    gritListText,
    sizeListText,
    unitLabel,
  };

  return { ctx, sizes };
}

/**
 * Resolves the Visual-First White-Theme Showcase configuration for ANY product group.
 * Backwards-compatible when called with a bare `string` ID (`MIRKA_GOLD_GROUP_ID`).
 */
export function getGroupShowcase(group: SGroup, products?: SProduct[]): GroupShowcaseConfig;
export function getGroupShowcase(groupId: string, products?: SProduct[]): GroupShowcaseConfig | null;
export function getGroupShowcase(
  groupOrId: string | SGroup,
  products: SProduct[] = [],
): GroupShowcaseConfig | null {
  if (typeof groupOrId === "string") {
    if (groupOrId === MIRKA_GOLD_GROUP_ID) {
      return MIRKA_GOLD_SHOWCASE;
    }
    if (products.length === 0) {
      return null;
    }
    const inferredGroup: SGroup = {
      id: groupOrId,
      name: products[0]?.group_name || products[0]?.name_th || groupOrId,
      cover_image: null,
      description: null,
    };
    const { ctx, sizes } = buildContext(inferredGroup, products);
    const familyId = detectShowcaseFamily(inferredGroup.name, ctx.brands, products);
    return buildFamilyShowcase(familyId, ctx, sizes);
  }

  if (groupOrId.id === MIRKA_GOLD_GROUP_ID && products.length === 0) {
    return MIRKA_GOLD_SHOWCASE;
  }

  const { ctx, sizes } = buildContext(groupOrId, products);
  const familyId = detectShowcaseFamily(groupOrId.name, ctx.brands, products);
  return buildFamilyShowcase(familyId, ctx, sizes);
}

export function shouldShowShowcaseInfographic(
  showcase: Pick<GroupShowcaseConfig, "familyId" | "showInfographic">,
  product?: Pick<SProduct, "name_th" | "name_en" | "group_name" | "category_slug" | "spec">,
): boolean {
  if (showcase.showInfographic === false || showcase.familyId === "universal-abrasive") {
    return false;
  }
  if (product && isNonSandpaperProductLike(product.name_th, [product])) {
    return false;
  }
  return true;
}

/**
 * Resolves the Visual-First Showcase configuration for ANY individual product `/p/[sku]`
 * (covers all 880 active SKUs including all 25 ungrouped products!).
 */
export function getProductShowcase(product: SProduct): GroupShowcaseConfig {
  const syntheticGroup: SGroup = {
    id: product.group_id || `sku-${product.sku}`,
    name: product.group_name || product.name_th,
    cover_image: product.images?.[0] ?? null,
    description: product.description_th,
  };
  const { ctx, sizes } = buildContext(syntheticGroup, [product]);
  const familyId = detectShowcaseFamily(
    `${product.group_name || ""} ${product.name_th}`.trim(),
    ctx.brands,
    [product],
  );
  return buildFamilyShowcase(familyId, ctx, sizes);
}

export type HolePatternId = "none" | "5" | "6" | "8" | "multi";

export interface StorefrontOptionsSpec {
  enabled: boolean;
  label?: string;
  hole_patterns?: HolePatternId[];
  custom_choices?: string[];
}

export interface ResolvedProductOptionPicker {
  label: string;
  options: ShowcaseHoleOption[];
}

const DEFAULT_OPTION_PICKER_LABEL = "เลือกรูปแบบรูดูดฝุ่น";
const STANDARD_HOLE_ORDER: HolePatternId[] = ["none", "5", "6", "8", "multi"];

/**
 * Client-safe bullet extractor mirroring `descriptionBullets` in `lib/products.ts`
 * without pulling in server-only Supabase imports.
 */
export function extractProductBullets(
  desc?: string | null,
  nameTh?: string | null,
): string[] {
  const out: string[] = [];
  const trimmedName = (nameTh || "").trim();
  for (let line of (desc || "").split(/\r?\n/)) {
    line = line.replace(/^\s*[-•*–·]+\s*/u, "").trim();
    if (!line) continue;
    if (trimmedName && line === trimmedName) continue;
    out.push(line);
  }
  return out;
}

/**
 * Resolves the Step 3 special option picker for an individual SKU by checking
 * `product.spec.storefront_options` first, then falling back to family defaults.
 */
export function resolveProductOptionPicker(
  product: Pick<SProduct, "spec">,
  familyDefaultHoles?: ShowcaseHoleOption[],
): ResolvedProductOptionPicker | null {
  const raw = (product.spec as Record<string, unknown> | null | undefined)?.storefront_options;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>;
    if (rec.enabled === false) {
      return null;
    }
    if (rec.enabled === true) {
      const options: ShowcaseHoleOption[] = [];
      const seenLabels = new Set<string>();

      if (Array.isArray(rec.hole_patterns)) {
        const requested = new Set<string>(
          rec.hole_patterns.filter((p): p is string => typeof p === "string"),
        );
        for (const patternId of STANDARD_HOLE_ORDER) {
          if (!requested.has(patternId)) continue;
          const match = VELCRO_HOLE_OPTIONS.find((opt) => opt.pattern === patternId);
          if (match && !seenLabels.has(match.label)) {
            seenLabels.add(match.label);
            options.push(match);
          }
        }
      }

      if (Array.isArray(rec.custom_choices)) {
        let customIdx = 0;
        for (const entry of rec.custom_choices) {
          if (typeof entry !== "string") continue;
          const choice = entry.trim();
          if (!choice || seenLabels.has(choice)) continue;
          seenLabels.add(choice);
          options.push({
            id: `custom-${customIdx}`,
            label: choice,
            recommendedFor: "ตัวเลือกเพิ่มเติม",
            pattern: "custom",
            desc: "ระบุต่อท้ายชื่อสินค้าในใบเสนอราคา (ไม่สร้าง SKU ใหม่)",
          });
          customIdx += 1;
        }
      }

      if (options.length === 0) {
        return null;
      }

      const label =
        typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim()
          : DEFAULT_OPTION_PICKER_LABEL;

      return { label, options };
    }
  }

  if (familyDefaultHoles && familyDefaultHoles.length > 0) {
    return { label: DEFAULT_OPTION_PICKER_LABEL, options: familyDefaultHoles };
  }
  return null;
}
