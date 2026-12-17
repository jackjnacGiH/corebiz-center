import {
  DEFAULT_STOREFRONT_OPTIONS_LABEL,
  STANDARD_HOLE_PATTERN_OPTIONS,
  parseStorefrontOptionsFromSpec,
  type HolePatternId,
} from './storefrontOptions';

export interface EcommerceOptionChoice {
  id: string;
  label: string;
  shortNote?: string;
  holeKind?: HolePatternId | 'custom';
}

export interface ResolvedEcommerceOptionPicker {
  label: string;
  options: EcommerceOptionChoice[];
}

export interface SelectorProductLike {
  id: string;
  sku: string;
  name_th: string;
  name_en?: string | null;
  brand?: string | null;
  price: number | string;
  discount_type?: string | null;
  discount_value?: number | null;
  total_quantity: number;
  unit?: string;
  min_order_qty?: number;
  group_id?: string | null;
  group_name?: string | null;
  spec?: unknown;
}

export interface ParsedEcommerceVariant<T extends SelectorProductLike = SelectorProductLike> {
  product: T;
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

export interface EcommerceSizeSummary {
  size: string;
  sizeLabel: string;
  count: number;
  minEffectivePrice: number;
}

export interface EcommerceGroupSelectorModel<T extends SelectorProductLike = SelectorProductLike> {
  sizes: EcommerceSizeSummary[];
  variants: ParsedEcommerceVariant<T>[];
  variantsBySize: Record<string, ParsedEcommerceVariant<T>[]>;
  rowDimensionLabel: string;
}

const HOLE_SHORT_NOTES: Record<HolePatternId, string> = {
  none: 'หลังเรียบ',
  '5': 'มาตรฐาน 5"',
  '6': 'มาตรฐาน 6"',
  '8': 'มาตรฐาน 5"',
  multi: 'หลายรูอเนกประสงค์',
};

export const STANDARD_ECOMMERCE_HOLE_OPTIONS: ReadonlyArray<EcommerceOptionChoice> =
  STANDARD_HOLE_PATTERN_OPTIONS.map((opt) => ({
    id: opt.id === 'none' ? 'no-hole' : opt.id === 'multi' ? 'multi-hole' : `${opt.id}-hole`,
    label: opt.label,
    shortNote: HOLE_SHORT_NOTES[opt.id],
    holeKind: opt.id,
  }));

const HOLE_OPTION_BY_ID: Record<HolePatternId, EcommerceOptionChoice> = {
  none: STANDARD_ECOMMERCE_HOLE_OPTIONS[0],
  '5': STANDARD_ECOMMERCE_HOLE_OPTIONS[1],
  '6': STANDARD_ECOMMERCE_HOLE_OPTIONS[2],
  '8': STANDARD_ECOMMERCE_HOLE_OPTIONS[3],
  multi: STANDARD_ECOMMERCE_HOLE_OPTIONS[4],
};

const SHARK_WOOD_EQUIV: Record<number, string> = {
  0: '≈ #240',
  1: '≈ #180',
  2: '≈ #150',
  3: '≈ #120',
  4: '≈ #100',
  5: '≈ #80',
};

const DENSITY_SHORT_LABEL: Record<string, string> = {
  '5P': 'นิ่ม Soft',
  '7P': 'กลาง Med',
  '9P': 'แน่น Firm',
  '12P': 'แข็ง Hard',
};

/**
 * Formats a quotation/cart line name consistently with `www.jnac.online`:
 * optional `[สั่งผลิต] ` prefix for MTO items and ` (<optionNote>)` suffix.
 */
export function formatCartProductName(
  baseName: string,
  opts?: { madeToOrder?: boolean; optionNote?: string | null },
): string {
  const cleanName = (baseName || '').trim();
  const cleanOption = (opts?.optionNote || '').trim();
  let formatted = cleanName;
  if (cleanOption && !formatted.endsWith(`(${cleanOption})`)) {
    formatted = `${formatted} (${cleanOption})`;
  }
  if (opts?.madeToOrder && !formatted.startsWith('[สั่งผลิต] ')) {
    formatted = `[สั่งผลิต] ${formatted}`;
  }
  return formatted;
}

/**
 * Builds a stable unique key for a quote cart row so the same SKU can coexist
 * as separate lines for different options or in-stock vs MTO status.
 */
export function cartLineKey(
  productId: string,
  madeToOrder?: boolean,
  optionNote?: string | null,
): string {
  return `${productId}::${madeToOrder ? 'mto' : 'std'}::${(optionNote ?? '').trim()}`;
}

function normalizeRawText(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/[”″]/g, '"')
    .replace(/''/g, '"')
    .replace(/[×*]/g, 'x')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDiscInchesForOptions(
  product: Pick<SelectorProductLike, 'name_th' | 'name_en'>,
  groupName?: string | null,
): number | null {
  for (const raw of [normalizeRawText(product.name_th), normalizeRawText(product.name_en), normalizeRawText(groupName)]) {
    if (!raw) continue;
    // Skip 2D sizes like 9"x11" or 4"x50Y
    const cleaned = raw.replace(/\d+(?:\.\d+)?\s*(?:"|นิ้ว)\s*x\s*\d+(?:\/\d+|\.\d+)?\s*(?:"|นิ้ว|y\.?|หลา|m\.?)/gi, ' ');
    const m = cleaned.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:"|นิ้ว)/i);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val)) return val;
    }
  }
  return null;
}

/**
 * Resolves the Step 3 option picker for a product in CoreBiz Center Sales Catalog.
 * Mirrors `apps/storefront/lib/groupShowcase.ts` (`resolveProductOptionPicker` + Velcro >= 4" default).
 */
export function resolveEcommerceOptionPicker(
  product: Pick<SelectorProductLike, 'name_th' | 'name_en' | 'brand' | 'spec'> & { group_name?: string | null },
  groupName?: string | null,
): ResolvedEcommerceOptionPicker | null {
  const draft = parseStorefrontOptionsFromSpec(product.spec);
  if (draft.mode === 'hidden') {
    return null;
  }

  if (draft.mode === 'custom') {
    const options: EcommerceOptionChoice[] = [];
    const seenLabels = new Set<string>();
    for (const id of draft.hole_patterns) {
      const opt = HOLE_OPTION_BY_ID[id];
      if (opt && !seenLabels.has(opt.label)) {
        seenLabels.add(opt.label);
        options.push(opt);
      }
    }
    for (const choice of draft.custom_choices) {
      if (!seenLabels.has(choice)) {
        seenLabels.add(choice);
        options.push({
          id: `custom-${options.length + 1}`,
          label: choice,
          holeKind: 'custom',
        });
      }
    }
    if (options.length === 0) return null;
    return {
      label: draft.label || DEFAULT_STOREFRONT_OPTIONS_LABEL,
      options,
    };
  }

  // Auto mode: match Velcro sanding discs >= 4" (excluding PSA adhesive backing and 2"/3" mini discs).
  const hay = normalizeRawText(
    `${groupName || product.group_name || ''} ${product.name_th || ''} ${product.name_en || ''} ${product.brand || ''}`,
  ).toLowerCase();

  if (!hay) return null;
  if (/หลังกาว|\bpsa\b/.test(hay)) return null;

  const isVelcroDiscFamily =
    (/\bmirka\b/.test(hay) && /\bgold\b/.test(hay)) ||
    /\bsa[- ]?331\b/.test(hay) ||
    (/\bklingspor\b/.test(hay) && /\bps\s*(33|36)\b/.test(hay)) ||
    /\bpke\s*51\b/.test(hay) ||
    (/กระดาษทรายกลม/.test(hay) && /(สักหลาด|velcro)/.test(hay));

  if (!isVelcroDiscFamily) return null;

  const discInches = extractDiscInchesForOptions(product, groupName ?? product.group_name);
  if (discInches !== null && discInches < 4) {
    return null;
  }

  return {
    label: DEFAULT_STOREFRONT_OPTIONS_LABEL,
    options: [...STANDARD_ECOMMERCE_HOLE_OPTIONS],
  };
}

function parseFractionOrFloat(token: string): number {
  const clean = token.trim();
  if (clean.includes('/')) {
    const [num, den] = clean.split('/').map(Number);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) return num / den;
  }
  const n = Number(clean);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

function extractSizeFromText(raw: string): { size: string; sizeLabel: string } | null {
  if (!raw) return null;

  const m3d = raw.match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(?:mm\.?|มม\.?)/i);
  if (m3d) {
    return {
      size: `${m3d[1]}x${m3d[2]}x${m3d[3]}mm`,
      sizeLabel: `${m3d[1]}×${m3d[2]}×${m3d[3]} มม.`,
    };
  }

  const mYard = raw.match(/(\d+(?:\.\d+)?)\s*(?:"|นิ้ว)\s*x\s*(\d+)\s*(?:y\.?|หลา)/i);
  if (mYard) {
    return {
      size: `${mYard[1]}"x${mYard[2]}Y`,
      sizeLabel: `${mYard[1]}" × ${mYard[2]} หลา`,
    };
  }

  const mMeterMm = raw.match(/(\d+(?:\.\d+)?)\s*mm\.?\s*x\s*(\d+(?:\.\d+)?)\s*m\.?/i);
  if (mMeterMm) {
    return {
      size: `${mMeterMm[1]}mmx${mMeterMm[2]}M`,
      sizeLabel: `${mMeterMm[1]} มม. × ${mMeterMm[2]} ม.`,
    };
  }

  const mMeterInch = raw.match(/(\d+(?:\.\d+)?)\s*(?:"|นิ้ว)\s*x\s*(\d+(?:\.\d+)?)\s*m\.?/i);
  if (mMeterInch) {
    return {
      size: `${mMeterInch[1]}"x${mMeterInch[2]}M`,
      sizeLabel: `${mMeterInch[1]}" × ${mMeterInch[2]} ม.`,
    };
  }

  const mInch2d = raw.match(/(\d+(?:\.\d+)?)\s*(?:"|นิ้ว)\s*x\s*(\d+(?:\/\d+|\.\d+)?)\s*(?:"|นิ้ว)/i);
  if (mInch2d) {
    return {
      size: `${mInch2d[1]}"x${mInch2d[2]}"`,
      sizeLabel: `${mInch2d[1]}" × ${mInch2d[2]}"`,
    };
  }

  const withoutParen = raw.replace(/\([^)]*\)/g, ' ');
  const m2d = withoutParen.match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(?:mm\.?|มม\.?)/i);
  if (m2d) {
    return {
      size: `${m2d[1]}x${m2d[2]}mm`,
      sizeLabel: `${m2d[1]}×${m2d[2]} มม.`,
    };
  }

  const mInch = raw.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:"|นิ้ว)/i);
  if (mInch) {
    return {
      size: mInch[1],
      sizeLabel: `${mInch[1]} นิ้ว`,
    };
  }

  const mMm = raw.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:mm\.?|มม\.?)/i);
  if (mMm) {
    return {
      size: `${mMm[1]}mm`,
      sizeLabel: `${mMm[1]} มม.`,
    };
  }

  return null;
}

function extractGritFromText(raw: string): number | null {
  if (!raw) return null;
  const m = raw.match(/#\s*(\d{1,4})\b/);
  if (m) return Number(m[1]);
  const mThai = raw.match(/เบอร์\s*(\d{1,4})\b/);
  if (mThai) return Number(mThai[1]);
  return null;
}

function extractDensityFromText(raw: string): string | undefined {
  const m = raw.match(/(?:^|[^\dA-Za-z])(5|7|9|12)\s*P(?![A-Za-z0-9])/i);
  return m ? `${m[1]}P` : undefined;
}

function extractColorFromText(raw: string): string | undefined {
  if (/สีเขียว|\bgreen\b/i.test(raw)) return 'สีเขียว';
  if (/สีแดง|\bred\b|\bmaroon\b/i.test(raw)) return 'สีแดง';
  if (/สีเทา|\bgr[ae]y\b/i.test(raw)) return 'สีเทา';
  if (/สีดำ|\bblack\b/i.test(raw)) return 'สีดำ';
  if (/สีน้ำเงิน|น้ำเงิน|\bblue\b/i.test(raw)) return 'สีน้ำเงิน';
  if (/สีม่วง|\bpurple\b/i.test(raw)) return 'สีม่วง';
  if (/สีครีม|\bcream\b/i.test(raw)) return 'สีครีม';
  if (/สีน้ำตาล|\bbrown\b/i.test(raw)) return 'สีน้ำตาล';
  if (/สีเหลือง|\byellow\b/i.test(raw)) return 'สีเหลือง';
  if (/สีขาว|\bwhite\b/i.test(raw)) return 'สีขาว';
  return undefined;
}

function extractVariantTypeFromText(raw: string): string | undefined {
  if (/ผสมผ้าทราย/.test(raw)) return 'ผสมผ้าทราย';
  if (/สก๊อตไบร์ทล้วน|ใยสังเคราะห์ล้วน|ใยล้วน/.test(raw)) return 'ใยล้วน';
  if (/ผ้าทรายล้วน/.test(raw)) return 'ผ้าทรายล้วน';
  if (/หลังแข็ง/.test(raw)) return 'หลังแข็ง';
  if (/หลังอ่อน/.test(raw)) return 'หลังอ่อน';
  if (/หลังกาว|\bpsa\b/i.test(raw)) return 'หลังกาว PSA';
  if (/สักหลาด|velcro/i.test(raw)) return 'หลังสักหลาด';
  return undefined;
}

function sizeSortTuple(size: string): number[] {
  if (/^\d+(?:\.\d+)?$/.test(size)) {
    return [0, Number(size), 0, 0];
  }
  const yard = size.match(/^(\d+(?:\.\d+)?)"x(\d+)Y/i);
  if (yard) {
    return [1, Number(yard[1]), Number(yard[2]), 0];
  }
  const inch2d = size.match(/^(\d+(?:\.\d+)?)"x(\d+(?:\/\d+|\.\d+)?)"/i);
  if (inch2d) {
    return [2, Number(inch2d[1]), parseFractionOrFloat(inch2d[2]), 0];
  }
  const m3d = size.match(/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)mm/i);
  if (m3d) {
    return [3, Number(m3d[3]), Number(m3d[1]), Number(m3d[2])];
  }
  const m2d = size.match(/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)mm/i);
  if (m2d) {
    return [4, Number(m2d[1]), Number(m2d[2]), 0];
  }
  const firstNum = size.match(/(\d+(?:\.\d+)?)/);
  if (firstNum) {
    return [5, Number(firstNum[1]), 0, 0];
  }
  return [9, Number.MAX_SAFE_INTEGER, 0, 0];
}

export function compareEcommerceSizeKeys(a: string, b: string): number {
  const ta = sizeSortTuple(a);
  const tb = sizeSortTuple(b);
  for (let i = 0; i < ta.length; i += 1) {
    if (ta[i] !== tb[i]) return ta[i] - tb[i];
  }
  return a.localeCompare(b, 'th');
}

function hasMatrixCollisions<T extends SelectorProductLike>(items: ParsedEcommerceVariant<T>[]): boolean {
  const seen = new Set<string>();
  for (const v of items) {
    const k = `${v.size}::${v.rowKey}`;
    if (seen.has(k)) return true;
    seen.add(k);
  }
  return false;
}

function computeMemberEffectivePrice(p: SelectorProductLike): number {
  const base = Number(p.price) || 0;
  const disc = Number(p.discount_value ?? 0);
  if (!disc) return base;
  if (p.discount_type === 'percent') {
    return Math.max(0, Math.round(base * (1 - disc / 100) * 100) / 100);
  }
  if (p.discount_type === 'amount') {
    return Math.max(0, Math.round((base - disc) * 100) / 100);
  }
  return base;
}

/**
 * Parses and sorts group members by Size x Grit/Density/Sub-variant for CoreBiz Center's
 * visual-first group selector, guaranteeing 0 collisions across all SKUs in the group.
 */
export function parseEcommerceGroupVariants<T extends SelectorProductLike>(
  members: T[],
  groupName?: string | null,
  priceOf: (p: T) => number = computeMemberEffectivePrice,
): EcommerceGroupSelectorModel<T> {
  const grp = normalizeRawText(groupName);
  const grpSingleSize =
    grp && !/\d\s*"\s*-\s*\d/.test(grp) && !/\[.*,.*\]/.test(grp) ? extractSizeFromText(grp) : null;

  const parsed = members.map((product) => {
    const th = normalizeRawText(product.name_th);
    const en = normalizeRawText(product.name_en);
    const sizeInfo =
      extractSizeFromText(th) ??
      extractSizeFromText(en) ??
      grpSingleSize ?? { size: 'มาตรฐาน', sizeLabel: 'มาตรฐาน' };
    const rawGrit = extractGritFromText(th) ?? extractGritFromText(en);
    const density = extractDensityFromText(th) ?? extractDensityFromText(en);
    const color = extractColorFromText(th) ?? extractColorFromText(en);
    const variantType = extractVariantTypeFromText(th) ?? extractVariantTypeFromText(en);

    return {
      product,
      size: sizeInfo.size,
      sizeLabel: sizeInfo.sizeLabel,
      grit: rawGrit !== null ? rawGrit : 9999,
      hasGrit: rawGrit !== null,
      density,
      color,
      variantType,
    };
  });

  const distinctGrits = new Set<number>();
  const distinctDensities = new Set<string>();
  for (const p of parsed) {
    if (p.hasGrit) distinctGrits.add(p.grit);
    if (p.density) distinctDensities.add(p.density);
  }

  const isSharkWoodScale =
    distinctGrits.size >= 2 &&
    Math.max(...distinctGrits) <= 5 &&
    parsed.some((p) => /shark|ตราฉลาม/i.test(`${p.product.name_th} ${p.product.name_en ?? ''}`));

  const densityOnlyMode = distinctGrits.size <= 1 && distinctDensities.size >= 2;
  const densityGritMode = distinctGrits.size >= 2 && distinctDensities.size >= 2;

  const variants: ParsedEcommerceVariant<T>[] = parsed.map((item) => {
    let rowKey: string;
    let rowLabel: string;
    let rowSubLabel: string | undefined;
    let rowSortValue: number;

    if (densityOnlyMode && item.density) {
      const dNum = Number(item.density.replace(/\D/g, '')) || 99;
      rowKey = `density:${item.density}`;
      rowLabel = item.density;
      rowSubLabel = DENSITY_SHORT_LABEL[item.density] ?? (item.hasGrit ? `#${item.grit}` : undefined);
      rowSortValue = dNum;
    } else if (densityGritMode && item.density) {
      const dNum = Number(item.density.replace(/\D/g, '')) || 99;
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

  // Pass 1 collision resolution using semantic traits
  if (hasMatrixCollisions(variants)) {
    const disambiguators: Array<(v: ParsedEcommerceVariant<T>) => string | undefined> = [
      (v) => v.variantType,
      (v) => v.color,
      (v) => v.density,
      (v) => v.product.brand?.trim() || undefined,
    ];
    for (const getter of disambiguators) {
      if (!hasMatrixCollisions(variants)) break;
      const buckets = new Map<string, ParsedEcommerceVariant<T>[]>();
      for (const v of variants) {
        const key = `${v.size}::${v.rowKey}`;
        const list = buckets.get(key) ?? [];
        list.push(v);
        buckets.set(key, list);
      }
      let helpsCollision = false;
      for (const group of buckets.values()) {
        if (group.length > 1 && new Set(group.map((x) => getter(x) ?? '')).size > 1) {
          helpsCollision = true;
          break;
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

  // Pass 2 fallback: disambiguate any remaining collisions by SKU suffix
  if (hasMatrixCollisions(variants)) {
    const buckets = new Map<string, ParsedEcommerceVariant<T>[]>();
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
        let suffix = skuClean.slice(-4) || skuClean;
        if (usedSuffixes.has(suffix)) suffix = skuClean;
        usedSuffixes.add(suffix);
        v.size = `${v.size} (${suffix})`;
        v.sizeLabel = `${v.sizeLabel} (${suffix})`;
      }
    }
  }

  variants.sort((a, b) => {
    const szCmp = compareEcommerceSizeKeys(a.size, b.size);
    if (szCmp !== 0) return szCmp;
    if (a.rowSortValue !== b.rowSortValue) return a.rowSortValue - b.rowSortValue;
    if (a.grit !== b.grit) return a.grit - b.grit;
    return a.product.sku.localeCompare(b.product.sku);
  });

  const variantsBySize: Record<string, ParsedEcommerceVariant<T>[]> = {};
  const sizeLabels: Record<string, string> = {};
  const sizeMinPrice: Record<string, number> = {};

  for (const v of variants) {
    if (!variantsBySize[v.size]) {
      variantsBySize[v.size] = [];
      sizeLabels[v.size] = v.sizeLabel;
      sizeMinPrice[v.size] = priceOf(v.product);
    } else {
      sizeMinPrice[v.size] = Math.min(sizeMinPrice[v.size], priceOf(v.product));
    }
    variantsBySize[v.size].push(v);
  }

  const sizes: EcommerceSizeSummary[] = Object.keys(variantsBySize)
    .sort(compareEcommerceSizeKeys)
    .map((size) => ({
      size,
      sizeLabel: sizeLabels[size] || size,
      count: variantsBySize[size].length,
      minEffectivePrice: sizeMinPrice[size],
    }));

  const rowDimensionLabel = densityOnlyMode
    ? 'เลือกความแข็ง / ความหนาแน่น'
    : densityGritMode
      ? 'เลือกความแข็งและเบอร์ทราย'
      : distinctGrits.size >= 2
        ? 'เลือกเบอร์ความหยาบ'
        : 'เลือกรุ่นย่อย';

  return {
    sizes,
    variants,
    variantsBySize,
    rowDimensionLabel,
  };
}
