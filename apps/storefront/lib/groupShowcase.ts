import type { SProduct } from "./products";

export interface ShowcaseLayer {
  title: string;
  sub: string;
  shortSvgLabel: string;
  desc: string;
}

export interface ShowcaseGritStage {
  id: string;
  range: [number, number];
  label: string;
  shortLabel: string;
  title: string;
  desc: string;
  badgeClass: string;
}

export interface ShowcaseSubstrate {
  icon: string;
  title: string;
  desc: string;
  accent?: boolean;
}

export interface ShowcaseSizeSpec {
  size: string;
  label: string;
  mmLabel: string;
  hint: string;
}

export interface ShowcaseHoleOption {
  id: string;
  label: string;
  recommendedFor: string;
  pattern: "none" | "5" | "6" | "8" | "multi";
  desc: string;
}

export interface ShowcaseSpecRow {
  label: string;
  value: string;
}

export interface ShowcaseFaqItem {
  q: string;
  a: string;
}

export interface GroupShowcaseConfig {
  groupId: string;
  brandBadge: string;
  highlightBadge: string;
  subtitleNote: string;
  infographicSrc: string;
  infographicAlt: string;
  infographicCaption: string;
  boxQty: number;
  cartonQty: number;
  layers: ShowcaseLayer[];
  gritStages: ShowcaseGritStage[];
  substrates: ShowcaseSubstrate[];
  sizeSpecs: ShowcaseSizeSpec[];
  holeOptions?: ShowcaseHoleOption[];
  specRows: ShowcaseSpecRow[];
  faqs: ShowcaseFaqItem[];
}

export interface ParsedGroupVariant {
  product: SProduct;
  size: string;
  grit: number;
}

export interface MatrixRow {
  grit: number;
  stage: ShowcaseGritStage | null;
  bySize: Record<string, ParsedGroupVariant | undefined>;
}

export const MIRKA_GOLD_GROUP_ID = "a0698188-b36f-4abd-bf19-a599aa956075";

const MIRKA_GOLD_SHOWCASE: GroupShowcaseConfig = {
  groupId: MIRKA_GOLD_GROUP_ID,
  brandBadge: "MIRKA® FINLAND",
  highlightBadge: "ลดปัญหาอุดตัน 2x",
  subtitleNote: "เลือกขนาดและเบอร์ด้านล่าง หรือเทียบตารางรหัส SKU ครบ 22 รายการด้านล่าง",
  infographicSrc: "/showcase/mirka-gold-infographic.jpg",
  infographicAlt: "อินโฟกราฟิกสเปกและโครงสร้าง 4 ชั้น MIRKA GOLD ขนาด 5 นิ้ว และ 6 นิ้ว เบอร์ #80 ถึง #500",
  infographicCaption: "อินโฟกราฟิกโครงสร้าง 4 ชั้น & วัสดุที่รองรับ (Mirka® Gold)",
  boxQty: 100,
  cartonQty: 500,
  layers: [
    {
      title: "1. Stearate Coating",
      sub: "ชั้นสารเคลือบกันอุดตัน",
      shortSvgLabel: "1. ชั้นเคลือบ Stearate (กันอุดตัน)",
      desc: "ลดฝุ่นสีและผงสีโป๊วเกาะติดเป็นก้อนบนหน้ากระดาษทราย ช่วยให้ใบขัดทำงานต่อเนื่องได้นานกว่ากระดาษทรายทั่วไป",
    },
    {
      title: "2. Aluminium Oxide Grain",
      sub: "เม็ดทรายแบบกึ่งเปิด (Semi-open)",
      shortSvgLabel: "2. เม็ดทราย Aluminium Oxide",
      desc: "เม็ดทรายอลูมิเนียมออกไซด์ความแข็งสูง วางระยะแบบกึ่งเปิดให้มีช่องระบายฝุ่น เศษสีหลุดออกง่ายและคมสม่ำเสมอ",
    },
    {
      title: "3. Resin over Resin Bond",
      sub: "กาวเรซินประสาน 2 ชั้น",
      shortSvgLabel: "3. กาว Resin over Resin 2 ชั้น",
      desc: "ยึดเม็ดทรายแน่นเข้ากับแผ่นรองด้วยเรซินสองชั้น ทนความร้อนและแรงเฉือนจากเครื่องขัดลมและเครื่องขัดไฟฟ้าความเร็วสูง",
    },
    {
      title: "4. Latex Paper + Velcro",
      sub: "กระดาษลาเท็กซ์ + หลังสักหลาด",
      shortSvgLabel: "4. กระดาษลาเท็กซ์ + สักหลาด Velcro",
      desc: "กระดาษ D-paper / C-paper ยืดหยุ่นรับส่วนโค้ง ไม่ฉีกขาดง่าย พร้อมหน้าสักหลาดตีนตุ๊กแกถอดเปลี่ยนแผ่นได้ทันที",
    },
  ],
  gritStages: [
    {
      id: "coarse",
      range: [80, 100],
      label: "#80 – #100",
      shortLabel: "หยาบ",
      title: "ลอกสี / ขัดเปิดผิว",
      desc: "เหมาะสำหรับลอกสีเก่า ขัดปรับหน้าไม้ดิบ และกัดเปิดผิวชิ้นงานที่ต้องการอัตราการกินเนื้อสูง",
      badgeClass: "bg-red-600 text-white",
    },
    {
      id: "medium",
      range: [120, 180],
      label: "#120 – #180",
      shortLabel: "กลาง",
      title: "ขัดสีโป๊ว / ลบรอยเดิม",
      desc: "เหมาะสำหรับปั่นแต่งแนวสีโป๊วรถยนต์ เฟอร์นิเจอร์ และเตรียมผิวก่อนพ่นสีรองพื้น",
      badgeClass: "bg-amber-600 text-white",
    },
    {
      id: "fine",
      range: [220, 320],
      label: "#220 – #320",
      shortLabel: "ละเอียด",
      title: "ขัดสีรองพื้นให้เรียบเนียน",
      desc: "เหมาะสำหรับลูบปรับผิวสีรองพื้น (Primer) และไม้ก่อนเคลือบผิว ลดความเสี่ยงรอยขีดข่วนลึก",
      badgeClass: "bg-[#0879BD] text-white",
    },
    {
      id: "finish",
      range: [400, 500],
      label: "#400 – #500",
      shortLabel: "เนียนมาก",
      title: "เก็บละเอียดก่อนพ่นสีจริง",
      desc: "เหมาะสำหรับขัดเก็บผิวละเอียดบนสีรองพื้นและแลกเกอร์ เตรียมพร้อมก่อนพ่นสีทับหน้า",
      badgeClass: "bg-emerald-600 text-white",
    },
  ],
  substrates: [
    {
      icon: "🚗",
      title: "งานสีรถยนต์ / แลกเกอร์",
      desc: "ขัดปรับผิวสีเก่า ขัดเปิดผิว และขัดก่อนพ่นสีทับหน้า",
    },
    {
      icon: "🪣",
      title: "สีโป๊ว / สีรองพื้น",
      desc: "ขัดแต่งแนวสีโป๊วและรองพื้นโดยไม่ทำให้เม็ดสีเกาะก้อน",
    },
    {
      icon: "🪵",
      title: "ไม้และเฟอร์นิเจอร์",
      desc: "ขัดไม้เนื้อแข็ง ไม้เนื้ออ่อน ไม้อัด และงานเตรียมผิวไม้",
    },
    {
      icon: "⚙️",
      title: "เหล็กและโลหะ",
      desc: "ขัดตกแต่งผิวเหล็ก โลหะ และโลหะนอกกลุ่มเหล็ก",
    },
    {
      icon: "🧪",
      title: "พลาสติก / ไฟเบอร์กลาส",
      desc: "ขัดปรับผิวชิ้นส่วนพลาสติกและงานไฟเบอร์กลาสคอมโพสิต",
    },
    {
      icon: "🌀",
      title: "เครื่องขัดสั่นโรตารี่",
      desc: "ระบบตีนตุ๊กแก (Hook & Loop) เปลี่ยนใบไว ยึดแน่น",
      accent: true,
    },
  ],
  sizeSpecs: [
    { size: "5", label: "5 นิ้ว", mmLabel: "125 มม.", hint: "คล่องตัว เข้ามุมแคบ" },
    { size: "6", label: "6 นิ้ว", mmLabel: "150 มม.", hint: "หน้ากว้าง เก็บผิวไวขึ้น" },
  ],
  holeOptions: [
    {
      id: "no-hole",
      label: "ไม่มีรู",
      recommendedFor: "ทุกขนาด · หลังเรียบ",
      pattern: "none",
      desc: "แผ่นทึบไม่เจาะรู เหมาะกับแป้นขัดไม่ต่อดูดฝุ่น หรือขัดมือ/เก็บขอบมุม",
    },
    {
      id: "5-hole",
      label: "5 รู",
      recommendedFor: 'มาตรฐาน 5"',
      pattern: "5",
      desc: "เจาะ 5 รูดูดฝุ่น สำหรับเครื่องขัดกระดาษทรายกลมแป้นขนาด 5 นิ้ว (5 รู)",
    },
    {
      id: "6-hole",
      label: "6 รู",
      recommendedFor: 'มาตรฐาน 6"',
      pattern: "6",
      desc: "เจาะ 6 รูดูดฝุ่น สำหรับเครื่องขัดกระดาษทรายกลมแป้นขนาด 6 นิ้ว (6 รู)",
    },
    {
      id: "8-hole",
      label: "8 รู",
      recommendedFor: 'มาตรฐาน 5"',
      pattern: "8",
      desc: "เจาะ 8 รูดูดฝุ่น ระบายฝุ่นไว สำหรับแป้นขัดขนาด 5 นิ้ว แบบ 8 รู",
    },
    {
      id: "multi-hole",
      label: "Multi-hole",
      recommendedFor: "หลายรู · อเนกประสงค์",
      pattern: "multi",
      desc: "เจาะหลายรูเต็มแผ่น ดูดฝุ่นรอบทิศทางและวางตรงกับแป้นขัดได้หลายรุ่น",
    },
  ],
  specRows: [
    { label: "แบรนด์ / แหล่งผู้ผลิต", value: "Mirka (ประเทศฟินแลนด์) — รุ่น Gold" },
    { label: "ขนาดจำหน่ายบน JNAC", value: "5 นิ้ว (125 มม.) และ 6 นิ้ว (150 มม.)" },
    { label: "ช่วงเบอร์เม็ดทราย", value: "#80, #100, #120, #150, #180, #220, #240, #280, #320, #400, #500 (ครบ 11 เบอร์/ขนาด)" },
    { label: "ชนิดเม็ดทราย (Grain)", value: "Aluminium Oxide เกรดพรีเมียม" },
    { label: "กาวประสาน (Bonding)", value: "Resin over Resin (กาวเรซิน 2 ชั้น ทนแรงเฉือนรอบสูง)" },
    { label: "การเคลือบผิว (Coating)", value: "Semi-open พร้อมชั้นเคลือบพิเศษ Stearate ลดฝุ่นสีอุดตัน" },
    { label: "วัสดุรองหลัง (Backing)", value: "กระดาษลาเท็กซ์ D-paper / C-paper พร้อมสักหลาด Hook & Loop (Velcro)" },
    { label: "สีแผ่นขัด", value: "สีเหลืองทอง (Gold)" },
    { label: "รูปแบบรูดูดฝุ่น (ระบุเป็นหมายเหตุ)", value: "ไม่มีรู (หลังเรียบ), 5 รู, 6 รู, 8 รู และ Multi-hole (หลายรู)" },
    { label: "ขนาดบรรจุมาตรฐาน", value: "100 ชิ้น / กล่อง (Box), 500 ชิ้น / ลัง (CNT)" },
    { label: "วัสดุที่รองรับ", value: "งานสี / แลกเกอร์, สีโป๊ว / รองพื้น, ไม้ / เฟอร์นิเจอร์, โลหะ / เหล็ก, พลาสติก / ไฟเบอร์กลาส" },
  ],
  faqs: [
    {
      q: "MIRKA GOLD ต่างจากกระดาษทรายกลมทั่วไปอย่างไร?",
      a: "ใช้เม็ดทราย Aluminium Oxide คู่กับชั้นเคลือบ Stearate แบบ Semi-open ช่วยให้ฝุ่นสีและผงโป๊วหลุดร่อนออกง่าย ไม่เกาะเป็นก้อนระหว่างขัดด้วยเครื่องขัดรอบสูง จึงคงความคมได้นานและเกิดรอยขัดสม่ำเสมอ",
    },
    {
      q: "ควรเลือกขนาด 5 นิ้ว หรือ 6 นิ้ว และบรรจุกล่องละกี่ชิ้น?",
      a: "เลือกตามขนาดแป้นขัดตีนตุ๊กแกของเครื่องที่ใช้งาน (125 มม. = 5 นิ้ว และ 150 มม. = 6 นิ้ว) โดยแผ่นขนาด 6 นิ้วมีพื้นที่หน้าสัมผัสมากกว่า 5 นิ้วประมาณ 44% บรรจุมาตรฐานกล่องละ 100 ชิ้น และ 500 ชิ้นต่อลัง",
    },
    {
      q: "สามารถสั่งซื้อหรือขอใบเสนอราคาหลายเบอร์พร้อมกันได้หรือไม่?",
      a: "ได้ทันทีครับ สามารถเลือกขนาดและเบอร์ที่ต้องการเพิ่มเข้าตะกร้าทีละรายการ หรือกดสั่งจากตารางรหัส SKU รวมด้านล่าง แล้วกดสร้างใบเสนอราคา PDF ได้ทันทีตลอด 24 ชม.",
    },
  ],
};

const REGISTRY: Record<string, GroupShowcaseConfig> = {
  [MIRKA_GOLD_GROUP_ID]: MIRKA_GOLD_SHOWCASE,
};

/**
 * Returns the visual-first showcase configuration for pilot product groups,
 * or null when a group should render the standard ProductViews grid.
 */
export function getGroupShowcase(groupId: string): GroupShowcaseConfig | null {
  return REGISTRY[groupId] ?? null;
}

/**
 * Extracts disc diameter ("5" | "6") and numeric grit (#80..#500) from a product's title/description.
 */
export function parseVariantAttributes(p: Pick<SProduct, "name_th" | "name_en">): { size: string; grit: number } {
  const source = `${p.name_th || ""} ${p.name_en || ""}`;
  const sizeMatch = source.match(/(?:^|[^\d])(5|6)\s*"/);
  const gritMatch = source.match(/#(\d+)/);
  return {
    size: sizeMatch ? sizeMatch[1] : "อื่นๆ",
    grit: gritMatch ? Number(gritMatch[1]) : 9999,
  };
}

/**
 * Sorts group variants by numeric size ascending ("5" before "6") and numeric grit ascending (#80 before #100).
 */
export function sortShowcaseVariants(products: SProduct[]): ParsedGroupVariant[] {
  return products
    .map((product) => ({
      product,
      ...parseVariantAttributes(product),
    }))
    .sort((a, b) => {
      const aNum = /^\d+$/.test(a.size) ? Number(a.size) : Number.MAX_SAFE_INTEGER;
      const bNum = /^\d+$/.test(b.size) ? Number(b.size) : Number.MAX_SAFE_INTEGER;
      if (aNum !== bNum) return aNum - bNum;
      if (a.size !== b.size) return a.size.localeCompare(b.size);
      if (a.grit !== b.grit) return a.grit - b.grit;
      return a.product.sku.localeCompare(b.product.sku);
    });
}

/**
 * Pivots sorted variants by numeric grit so buyers can scan sizes (e.g. 5" and 6") side-by-side.
 */
export function buildShowcaseMatrix(
  variants: ParsedGroupVariant[],
  stages: ShowcaseGritStage[],
): { sizes: string[]; rows: MatrixRow[] } {
  const sizeOrder = new Map<string, number>();
  for (const v of variants) {
    if (!sizeOrder.has(v.size)) {
      sizeOrder.set(v.size, /^\d+$/.test(v.size) ? Number(v.size) : Number.MAX_SAFE_INTEGER);
    }
  }
  const sizes = [...sizeOrder.keys()].sort((a, b) => {
    const da = sizeOrder.get(a) ?? Number.MAX_SAFE_INTEGER;
    const db = sizeOrder.get(b) ?? Number.MAX_SAFE_INTEGER;
    return da !== db ? da - db : a.localeCompare(b);
  });

  const byGrit = new Map<number, Record<string, ParsedGroupVariant | undefined>>();
  for (const v of variants) {
    const existing = byGrit.get(v.grit) ?? {};
    if (!existing[v.size]) existing[v.size] = v;
    byGrit.set(v.grit, existing);
  }

  const rows: MatrixRow[] = [...byGrit.keys()]
    .sort((a, b) => a - b)
    .map((grit) => ({
      grit,
      stage: stages.find((s) => grit >= s.range[0] && grit <= s.range[1]) ?? null,
      bySize: byGrit.get(grit) ?? {},
    }));

  return { sizes, rows };
}
