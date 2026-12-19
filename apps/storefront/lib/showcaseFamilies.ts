import type { SProduct } from "./products";

export type ShowcaseFamilyId =
  | "mirka-gold-velcro"
  | "mirka-gold-psa"
  | "deerfos-sa331"
  | "klingspor-ps33"
  | "klingspor-ps36"
  | "pke51-velcro"
  | "flap-disc-4in"
  | "mounted-flap-wheel"
  | "interleaved-flap-wheel"
  | "unmounted-flap-wheel"
  | "nonwoven-wheel"
  | "cloth-roll-jb5"
  | "paco-sanding-belt"
  | "sandpaper-sheet"
  | "mt-cc41p-psa"
  | "pva-spongy-disc"
  | "strip-wool-specialty"
  | "universal-abrasive";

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
  pattern: "none" | "5" | "6" | "8" | "multi" | "custom";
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

export interface ShowcaseQuickSpec {
  label: string;
  value: string;
}

export interface ShowcaseTip {
  title: string;
  desc: string;
}

export interface GroupShowcaseConfig {
  familyId: ShowcaseFamilyId;
  showInfographic?: boolean;
  groupId: string;
  brandBadge: string;
  highlightBadge: string;
  subtitleNote: string;
  infographicSrc: string;
  infographicAlt: string;
  infographicCaption: string;
  infographicSourceLabel: string;
  cutawayTitle: string;
  cutawaySubtitle: string;
  primaryDimLabel: string;
  secondaryDimLabel: string;
  gritRangeLabel: string;
  sizeComparisonNote?: string;
  applicationTips: ShowcaseTip[];
  quickSpecs: ShowcaseQuickSpec[];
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

export const MIRKA_GOLD_GROUP_ID = "a0698188-b36f-4abd-bf19-a599aa956075";

export const VELCRO_HOLE_OPTIONS: ShowcaseHoleOption[] = [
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
];

export const MIRKA_GOLD_SHOWCASE: GroupShowcaseConfig = {
  familyId: "mirka-gold-velcro",
  groupId: MIRKA_GOLD_GROUP_ID,
  brandBadge: "MIRKA® FINLAND",
  highlightBadge: "ลดปัญหาอุดตัน 2x",
  subtitleNote: "เลือกขนาดและเบอร์ด้านล่าง หรือเทียบตารางรหัส SKU ครบทุกรายการ",
  infographicSrc: "/showcase/mirka-gold-infographic.jpg",
  infographicAlt: "อินโฟกราฟิกสเปกและโครงสร้าง 4 ชั้น MIRKA GOLD ขนาด 5 นิ้ว และ 6 นิ้ว เบอร์ #80 ถึง #500",
  infographicCaption: "อินโฟกราฟิกโครงสร้าง 4 ชั้น & วัสดุที่รองรับ (Mirka® Gold)",
  infographicSourceLabel: "สเปกทางการ Mirka® Finland",
  cutawayTitle: "แผนภาพผ่าโครงสร้าง 4 ชั้น (คลิกดูคำอธิบายแต่ละชั้น)",
  cutawaySubtitle: "โครงสร้างมาตรฐานโรงงาน Mirka ประเทศฟินแลนด์",
  primaryDimLabel: "เลือกขนาดใบขัด (เส้นผ่านศูนย์กลาง)",
  secondaryDimLabel: "เลือกเบอร์ความหยาบ",
  gritRangeLabel: "#80 → #500",
  sizeComparisonNote:
    "พื้นที่หน้าสัมผัสของใบ 6 นิ้ว (150 มม.) กว้างกว่าใบ 5 นิ้ว (125 มม.) ประมาณ 44% ช่วยเก็บงานพื้นที่ใหญ่ได้เร็วขึ้น",
  applicationTips: [
    {
      title: "ต่อระบบดูดฝุ่นให้ตรงรู",
      desc: "เลือกรูปแบบรูดูดฝุ่นให้ตรงกับแป้นขัด (5 รู / 6 รู / 8 รู / Multi-hole) ช่วยยืดอายุเม็ดทรายและลดฝุ่นฟุ้งกระจาย",
    },
    {
      title: "ไล่เบอร์ทีละขั้นไม่ข้ามช่วง",
      desc: "ไม่ควรข้ามเบอร์เกิน 2 ขั้นต่อรอบขัด เพื่อให้รอยกระดาษทรายเบอร์ก่อนหน้าหายสนิทและผิวเรียบก่อนพ่นสี",
    },
    {
      title: "ใช้แรงกดสม่ำเสมอ",
      desc: "ปล่อยให้เม็ดทราย Aluminium Oxide และสารเคลือบ Stearate ทำงานด้วยรอบเครื่อง แรงกดที่พอดีช่วยลดความร้อนสะสม",
    },
  ],
  quickSpecs: [
    { label: "เม็ดทราย", value: "Aluminium Oxide" },
    { label: "เคลือบผิว", value: "Semi-open Stearate" },
    { label: "กาวประสาน", value: "Resin over Resin" },
    { label: "แผ่นหลัง", value: "กระดาษลาเท็กซ์ + ตีนตุ๊กแก" },
  ],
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
      desc: "เม็ดทรายอะลูมิเนียมออกไซด์ความแข็งสูง วางระยะแบบกึ่งเปิดให้มีช่องระบายฝุ่น เศษสีหลุดออกง่ายและคมสม่ำเสมอ",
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
  holeOptions: VELCRO_HOLE_OPTIONS,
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

export interface FamilyBuildContext {
  groupId: string;
  title: string;
  description: string;
  products: SProduct[];
  brands: string[];
  discSizeInches: number | null;
  boxQty: number;
  cartonQty: number;
  gritMin: number | null;
  gritMax: number | null;
  gritListText: string;
  sizeListText: string;
  unitLabel: string;
}

const INCH_MM_MAP: Record<string, { label: string; mmLabel: string; hint: string }> = {
  "2": { label: "2 นิ้ว", mmLabel: "50 มม.", hint: "จุดเล็ก ซอกมุม เก็บงานเฉพาะจุด" },
  "3": { label: "3 นิ้ว", mmLabel: "75 มม.", hint: "มุมแคบ โคมไฟ ชิ้นส่วนขนาดเล็ก" },
  "4": { label: "4 นิ้ว", mmLabel: "100 มม.", hint: "คล่องตัว เครื่องเจียร/ขัด 4 นิ้ว" },
  "5": { label: "5 นิ้ว", mmLabel: "125 มม.", hint: "ขนาดมาตรฐาน คล่องตัว เข้ามุมดี" },
  "6": { label: "6 นิ้ว", mmLabel: "150 มม.", hint: "หน้ากว้าง เก็บผิวเรียบไวขึ้น" },
  "7": { label: "7 นิ้ว", mmLabel: "180 มม.", hint: "หน้ากว้าง งานแผ่นใหญ่และงานโลหะ" },
  "8": { label: "8 นิ้ว", mmLabel: "200 มม.", hint: "แท่นขัดจาน 8 นิ้ว งานอุตสาหกรรม" },
  "9": { label: "9 นิ้ว", mmLabel: "225 มม.", hint: "เครื่องขัดผนัง/หน้ากว้าง 9 นิ้ว" },
  "10": { label: "10 นิ้ว", mmLabel: "250 มม.", hint: "แท่นขัดจาน 10 นิ้ว แม่พิมพ์/โลหะ" },
  "12": { label: "12 นิ้ว", mmLabel: "300 มม.", hint: "แท่นขัดจานใหญ่ 12 นิ้ว ผิวเรียบเสมอกัน" },
};

export function buildDynamicSizeSpecs(sizes: string[]): ShowcaseSizeSpec[] {
  const out: ShowcaseSizeSpec[] = [];
  for (const sz of sizes) {
    const clean = sz.replace(/"/g, "").trim();
    const mapped = INCH_MM_MAP[clean];
    if (mapped) {
      out.push({ size: sz, ...mapped });
    }
  }
  return out;
}

function makeRangeLabel(ctx: FamilyBuildContext, fallback: string): string {
  if (ctx.gritMin !== null && ctx.gritMax !== null) {
    return ctx.gritMin === ctx.gritMax ? `#${ctx.gritMin}` : `#${ctx.gritMin} → #${ctx.gritMax}`;
  }
  return fallback;
}

function packagingText(boxQty: number, cartonQty: number, unit: string): string {
  if (boxQty > 1 && cartonQty > 1) {
    return `${boxQty} ${unit} / กล่อง (แพ็ค), ${cartonQty} ${unit} / ลัง (CNT)`;
  }
  if (boxQty > 1) {
    return `${boxQty} ${unit} / กล่อง (แพ็ค)`;
  }
  return `จำหน่ายต่อ ${unit} (เช็คจำนวนสั่งขั้นต่ำและสต็อกจริงด้านบน)`;
}

function detectPsa(haystack: string): boolean {
  return /หลังกาว|\bpsa\b|self[\s-]*adhesive|link\s*roll/i.test(haystack);
}

export const NON_SANDPAPER_CATEGORY_SLUGS = new Set([
  "tools",
  "air-tools",
  "ultrasonic-lapping-machines",
  "engineering-plastics",
  "grinding-wheels",
  "diamond-files",
  "polishing-stones",
  "abrasive-points",
  "grinding-wheel-dressers",
  "carbide-burrs",
  "abrasive-compounds",
  "ceramic-fiber-polishing-brush",
  "cup-wheels",
  "internal-grinding-wheels",
  "stick-grinding-stones",
  "resin-bond-diamond-wheels",
  "polishing-brushes",
  "diamond-stones",
  "diamond-needles",
  "technician-files",
  "rubber-polishing-points",
]);

export const NON_SANDPAPER_TEXT_RE =
  /เครื่องเจียร|เครื่องขัด|เครื่องมือลม|อัลตร้าโซนิค|ultrasonic|air\s*tool|micro\s*grinder|die\s*grinder|pencil\s*grinder|หินเจียร|หัวเจียร|คาร์ไบด์|carbide\s*burr|ตะไบเพชร|diamond\s*file|หินขัดแม่พิมพ์|polishing\s*stone|mounted\s*point|rubber\s*point|เพชรแต่งหิน|dresser|ครีมขัด|กากเพชร|diamond\s*paste|แปรงเซรามิก|ceramic\s*fiber|พลาสติกวิศวกรรม/i;

export function isNonSandpaperProductLike(
  title: string,
  products: Array<
    Pick<SProduct, "name_th" | "name_en" | "group_name"> &
      Partial<Pick<SProduct, "category_slug" | "spec">>
  >,
): boolean {
  if (products.some((p) => p.category_slug && NON_SANDPAPER_CATEGORY_SLUGS.has(p.category_slug))) {
    return true;
  }
  const text = [
    title,
    ...products.slice(0, 6).flatMap((p) => [p.name_th, p.name_en ?? "", p.group_name ?? ""]),
  ].join(" ");
  if (
    NON_SANDPAPER_TEXT_RE.test(text) &&
    !/กระดาษทราย|ผ้าทราย|จานทราย|ล้อทราย|ใยขัด|สก๊อตไบร์ท|\bpva\b|สาหร่าย|ขนแกะ/i.test(text)
  ) {
    return true;
  }
  return false;
}

export function detectShowcaseFamily(
  title: string,
  brands: string[],
  products: Array<
    Pick<SProduct, "name_th" | "name_en" | "brand" | "description_th" | "group_name"> &
      Partial<Pick<SProduct, "category_slug" | "spec">>
  >,
): ShowcaseFamilyId {
  if (isNonSandpaperProductLike(title, products)) {
    return "universal-abrasive";
  }

  const joined = [
    title,
    ...brands,
    ...products.slice(0, 6).flatMap((p) => [p.name_th, p.name_en ?? "", p.brand ?? "", p.group_name ?? ""]),
  ]
    .join(" ")
    .toLowerCase();

  // 1-2. MIRKA GOLD (Velcro vs PSA)
  if (/mirka\s*gold|mirka.*กระดาษทรายกลม/.test(joined)) {
    return detectPsa(joined) ? "mirka-gold-psa" : "mirka-gold-velcro";
  }

  // 3. DEERFOS SA331
  if (/\bsa\s*331\b|deerfos.*331/.test(joined)) {
    return "deerfos-sa331";
  }

  // 4. KLINGSPOR PS33 / PS36
  if (/\bps\s*33\b/.test(joined)) return "klingspor-ps33";
  if (/\bps\s*36\b/.test(joined)) return "klingspor-ps36";

  // 5. PKE51 Velcro
  if (/\bpke[\s-]*51\b/.test(joined)) return "pke51-velcro";

  // 14. MT CC41P PSA
  if (/\bcc\s*41\s*p\b/.test(joined)) return "mt-cc41p-psa";

  // 15. PVA Spongy Disc
  if (/\bpva\b|spongy\s*disc|ใบขัดกระจก/.test(joined)) return "pva-spongy-disc";

  // 12. PACO Sanding Belt
  if (/\bpaco\b|ผ้าทรายสายพาน|\bx201f\b|\by966\b|10x330|20x520/.test(joined)) {
    return "paco-sanding-belt";
  }

  // 11. Cloth Roll JB-5
  if (/\bjb[\s-]*5\b|ผ้าทรายม้วนนิ่ม|ผ้าทรายม้วน/.test(joined)) {
    return "cloth-roll-jb5";
  }

  // 13. Sandpaper Sheet (RMC CP38, TOA TNSA, TOA SHARK)
  if (
    /\bcp\s*38\b|\btnsa\b|\bshark\b|ตราฉลาม|กระดาษทรายแผ่น|กระดาษทรายขัดแห้ง|กระดาษทรายขัดไม้|9"\s*x\s*11"/.test(
      joined,
    )
  ) {
    return "sandpaper-sheet";
  }

  // 6. Flap Disc 4" (CS310X, XA911, XA945, Eco, จานทรายซ้อน / หลังแข็ง / หลังอ่อน)
  if (
    /จานทรายหลังแข็ง|จานทรายหลังอ่อน|จานทรายซ้อน|\bcs310x\b|\bxa911\b|\bxa945\b|flap\s*disc/.test(joined)
  ) {
    return "flap-disc-4in";
  }

  // 8. Interleaved Flap Wheel (ล้อทรายผสมสก๊อตไบร์ทแกน 6 mm)
  if (/ล้อทรายผสมสก๊อตไบร์ท|interleaved/.test(joined)) {
    return "interleaved-flap-wheel";
  }

  // 9. Unmounted Flap Wheel (ล้อผ้าทรายตั้ง / ล้อทรายตั้ง)
  if (/ล้อผ้าทรายตั้ง|ล้อทรายตั้ง/.test(joined)) {
    return "unmounted-flap-wheel";
  }

  // 7. Mounted Flap Wheel (ล้อทรายมีแกน 3 mm / ล้อทรายแกน 6 mm)
  if (/ล้อทรายมีแกน|ล้อทรายแกน\s*[36]|ล้อผ้าทรายแกน/.test(joined)) {
    return "mounted-flap-wheel";
  }

  // 16. Specialty Strip & Wool Felt Discs
  if (/สาหร่าย|ขนแกะ|wool\s*felt|clean\s*&?\s*strip/.test(joined)) {
    return "strip-wool-specialty";
  }

  // 10. Non-woven Wheels / Discs / Pads / Rolls / MIRLON
  if (/ใยสังเคราะห์|ใยขัด|สก๊อตไบร์ท|แฮร์ไลน์|\bmirlon\b|non[\s-]*woven/.test(joined)) {
    return "nonwoven-wheel";
  }

  return "universal-abrasive";
}

export function buildFamilyShowcase(
  familyId: ShowcaseFamilyId,
  ctx: FamilyBuildContext,
  detectedSizes: string[],
): GroupShowcaseConfig {
  const hay = [ctx.title, ...ctx.brands, ...ctx.products.slice(0, 4).map((p) => `${p.name_th} ${p.description_th ?? ""}`)].join(" ");
  const rangeLabel = makeRangeLabel(ctx, "#40 → #600");
  const sizeSpecs = buildDynamicSizeSpecs(detectedSizes);
  const pkg = packagingText(ctx.boxQty, ctx.cartonQty, ctx.unitLabel);

  switch (familyId) {
    case "mirka-gold-velcro": {
      if (ctx.groupId === MIRKA_GOLD_GROUP_ID) {
        return {
          ...MIRKA_GOLD_SHOWCASE,
          boxQty: ctx.boxQty || MIRKA_GOLD_SHOWCASE.boxQty,
          cartonQty: ctx.cartonQty || MIRKA_GOLD_SHOWCASE.cartonQty,
        };
      }
      return {
        ...MIRKA_GOLD_SHOWCASE,
        groupId: ctx.groupId,
        gritRangeLabel: rangeLabel,
        boxQty: ctx.boxQty || 100,
        cartonQty: ctx.cartonQty || 500,
        sizeSpecs: sizeSpecs.length ? sizeSpecs : MIRKA_GOLD_SHOWCASE.sizeSpecs,
        holeOptions: ctx.discSizeInches === null || ctx.discSizeInches >= 4 ? VELCRO_HOLE_OPTIONS : undefined,
      };
    }

    case "mirka-gold-psa": {
      return {
        ...MIRKA_GOLD_SHOWCASE,
        familyId: "mirka-gold-psa",
        groupId: ctx.groupId,
        brandBadge: "MIRKA® FINLAND · PSA",
        highlightBadge: "หลังกาว PSA ติดแน่นเรียบ · ลดอุดตัน 2x",
        subtitleNote: "กระดาษทรายกลมหลังกาว (Self-Adhesive) ลอกแปะแป้นขัดเรียบได้ทันที",
        infographicSrc: "/showcase/mirka-gold-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกสเปกและโครงสร้าง 4 ชั้น ${ctx.title}`,
        infographicCaption: "อินโฟกราฟิกโครงสร้าง 4 ชั้น (Mirka® Gold PSA)",
        infographicSourceLabel: "สเปกทางการ Mirka® Finland",
        cutawayTitle: "แผนภาพผ่าโครงสร้าง 4 ชั้น (รุ่นหลังกาว PSA)",
        cutawaySubtitle: "มาตรฐานโรงงาน Mirka ฟินแลนด์ — หน้าขัดเรียบสนิทไม่มีชั้นสักหลาดยุบตัว",
        gritRangeLabel: rangeLabel,
        quickSpecs: [
          { label: "เม็ดทราย", value: "Aluminium Oxide" },
          { label: "เคลือบผิว", value: "Semi-open Stearate" },
          { label: "กาวประสาน", value: "Resin over Resin" },
          { label: "แผ่นหลัง", value: "กระดาษลาเท็กซ์ + หลังกาว PSA" },
        ],
        boxQty: ctx.boxQty || 100,
        cartonQty: ctx.cartonQty || 500,
        sizeSpecs,
        holeOptions: undefined,
        layers: [
          MIRKA_GOLD_SHOWCASE.layers[0],
          MIRKA_GOLD_SHOWCASE.layers[1],
          MIRKA_GOLD_SHOWCASE.layers[2],
          {
            title: "4. Latex Paper + PSA Adhesive",
            sub: "กระดาษลาเท็กซ์ + หลังกาวในตัว",
            shortSvgLabel: "4. กระดาษลาเท็กซ์ + กาว PSA",
            desc: "แผ่นรองกระดาษแข็งแรงเคลือบกาว PSA (Pressure Sensitive Adhesive) ลอกแปะลงแป้นไวนิลเรียบได้ทันที ให้ความเรียบคมสูงกว่าแบบตีนตุ๊กแก",
          },
        ],
        applicationTips: [
          {
            title: "ทำความสะอาดแป้นก่อนแปะ",
            desc: "เช็ดฝุ่นบนแป้นขัดไวนิลให้สะอาดทุกครั้งก่อนติดแผ่น PSA เพื่อให้กาวแนบสนิทตลอดแผ่นไม่หลุดขอบ",
          },
          {
            title: "เก็บในที่แห้งพ้นแสงแดด",
            desc: "ม้วน Link Roll / กล่อง PSA ควรเก็บในอุณหภูมิห้องเพื่อคงความเหนียวของชั้นกาวได้ยาวนาน",
          },
          {
            title: "ผิวเรียบคมกว่าแป้นสักหลาด",
            desc: "เหมาะกับงานขัดระนาบที่ต้องการความเรียบเป๊ะ เช่น สีโป๊วรถยนต์ โลหะ และแม่พิมพ์",
          },
        ],
        specRows: [
          { label: "แบรนด์ / แหล่งผู้ผลิต", value: "Mirka (ประเทศฟินแลนด์) — รุ่น Gold PSA (Link Roll)" },
          { label: "ขนาดจำหน่ายบน JNAC", value: ctx.sizeListText || '5 นิ้ว (125 มม.)' },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#80 – #500" },
          { label: "ชนิดเม็ดทราย (Grain)", value: "Aluminium Oxide เกรดพรีเมียม" },
          { label: "กาวประสาน (Bonding)", value: "Resin over Resin (กาวเรซิน 2 ชั้น)" },
          { label: "การเคลือบผิว (Coating)", value: "Semi-open พร้อมชั้นเคลือบ Stearate ลดฝุ่นสีอุดตัน" },
          { label: "วัสดุรองหลัง (Backing)", value: "กระดาษลาเท็กซ์หนาเคลือบหลังกาว PSA (Pressure Sensitive Adhesive)" },
          { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
          { label: "วัสดุที่รองรับ", value: "สีรถยนต์, สีโป๊ว/รองพื้น, ไม้/เฟอร์นิเจอร์, โลหะ, ไฟเบอร์กลาส" },
        ],
        faqs: [
          {
            q: "รุ่นหลังกาว PSA ต่างจากรุ่นหลังสักหลาด (Velcro) อย่างไร?",
            a: "รุ่นหลังกาว PSA แปะแนบลงบนแป้นขัดผิวเรียบ (Vinyl Pad) โดยตรง ไม่มีชั้นขนสักหลาดยุบตัว จึงขัดปรับระนาบได้เรียบคมและควบคุมขอบชิ้นงานได้แม่นยำกว่า ส่วนรุ่นสักหลาดจะเด่นเรื่องถอดสลับเบอร์ซ้ำไปมาได้ง่ายกว่า",
          },
          {
            q: "รุ่นหลังกาว PSA ต้องเจาะรูดูดฝุ่นไหม?",
            a: "รุ่นหลังกาว PSA เป็นแผ่นทึบแบบเต็มหน้าสำหรับแป้นไวนิลเรียบ จึงไม่มีตัวเลือกเจาะรูดูดฝุ่น และให้พื้นที่หน้าสัมผัสเม็ดทรายเต็ม 100%",
          },
          {
            q: "สามารถสั่งซื้อหรือขอใบเสนอราคาหลายเบอร์พร้อมกันได้หรือไม่?",
            a: "ได้ทันทีครับ สามารถเลือกเบอร์ที่ต้องการเพิ่มลงตะกร้าจากตารางรหัส SKU ด้านล่าง แล้วออกใบเสนอราคา PDF ได้ทันทีตลอด 24 ชม.",
          },
        ],
      };
    }

    case "deerfos-sa331": {
      const enableHoles = !detectPsa(hay) && (ctx.discSizeInches === null || ctx.discSizeInches >= 4);
      const isMiniDisc = ctx.discSizeInches !== null && ctx.discSizeInches < 4;
      return {
        familyId: "deerfos-sa331",
        groupId: ctx.groupId,
        brandBadge: "DEERFOS KOREA · SA331",
        highlightBadge: "ฟิล์ม PE สีฟ้า · ขัดแห้งและขัดน้ำ",
        subtitleNote: isMiniDisc
          ? "แผ่นขัดฟิล์มขนาดเล็กสำหรับจุดแคบ ครบเบอร์หยาบถึงละเอียดพิเศษ"
          : "แผ่นขัดฟิล์มโพลีเอสเตอร์สีฟ้า ทนฉีกขาดสูง ใช้ได้ทั้งขัดแห้งและขัดน้ำ",
        infographicSrc: "/showcase/deerfos-sa331-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกสเปกและโครงสร้าง 4 ชั้น DEERFOS SA331 ฟิล์มสีฟ้า ${ctx.title}`,
        infographicCaption: "อินโฟกราฟิกโครงสร้าง 4 ชั้น DEERFOS SA331 (Blue PE Film · Wet & Dry)",
        infographicSourceLabel: "สเปกทางการ Deerfos Korea (SA331)",
        cutawayTitle: "แผนภาพผ่าโครงสร้าง 4 ชั้น DEERFOS SA331",
        cutawaySubtitle: "แผ่นฟิล์ม PE สีฟ้าจากประเทศเกาหลี ทนน้ำ ไม่ย่นไม่ฉีกขาดง่าย",
        primaryDimLabel: "ขนาดใบขัด (เส้นผ่านศูนย์กลาง)",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: "ใช้ได้ทั้งระบบขัดแห้งและขัดน้ำ (Wet & Dry)",
            desc: "แผ่นรอง Blue PE Film และกาวเรซินกันน้ำ ช่วยให้ขัดน้ำลบรอยส้มบนเคลียร์โค้ทได้โดยแผ่นไม่เปื่อยยุ่ย",
          },
          {
            title: "รอยขัดสม่ำเสมอกว่ากระดาษทั่วไป",
            desc: "ผิวฟิล์มโพลีเอสเตอร์มีความเรียบระดับไมครอน ทำให้เม็ดทราย Al₂O₃ สูงเสมอกัน ลดรอยลึกแปลกปลอม",
          },
          {
            title: isMiniDisc ? "เหมาะกับงานเฉพาะจุดและซ่อมสี" : "เลือกรูดูดฝุ่นให้ตรงแป้นขัด",
            desc: isMiniDisc
              ? "ขนาด 2–3 นิ้ว ออกแบบมาเพื่อขัดซ่อมสีเฉพาะจุด โคมไฟหน้า และขอบโค้งแคบโดยไม่ต้องเจาะรู"
              : "ขนาด 4 นิ้วขึ้นไปสามารถระบุรูปแบบรูดูดฝุ่น (ไม่มีรู / 5 รู / 6 รู / 8 รู / Multi-hole) ในหมายเหตุคำสั่งซื้อได้ทันที",
          },
        ],
        quickSpecs: [
          { label: "เม็ดทราย", value: "Aluminium Oxide (Al₂O₃)" },
          { label: "แผ่นหลัง", value: "Blue PE Film + สักหลาด" },
          { label: "เคลือบผิว", value: "Open Coat + Anti-Clog" },
          { label: "การใช้งาน", value: "ขัดแห้ง & ขัดน้ำ (Wet/Dry)" },
        ],
        boxQty: ctx.boxQty || 100,
        cartonQty: ctx.cartonQty || 500,
        layers: [
          {
            title: "1. Anti-Clogging Top Coat",
            sub: "สารเคลือบกันอุดตัน",
            shortSvgLabel: "1. ชั้นเคลือบ Anti-Clogging",
            desc: "ชั้นเคลือบพิเศษป้องกันฝุ่นสี ผงโป๊ว และเศษเคลียร์โค้ทเกาะอุดตันหน้าทราย ยืดอายุการใช้งานต่อเนื่อง",
          },
          {
            title: "2. Al₂O₃ Grain (Open Coat)",
            sub: "เม็ดทรายอะลูมิเนียมออกไซด์คัดเกรด",
            shortSvgLabel: "2. เม็ดทราย Al₂O₃ Open Coat",
            desc: "เม็ดทราย Al₂O₃ ความคมสูงเรียงตัวแบบ Open Coat ระบายฝุ่นได้ดี กัดงานสม่ำเสมอตั้งแต่เบอร์ #40 ถึง #2000",
          },
          {
            title: "3. Resin over Resin Bond",
            sub: "กาวเรซินกันน้ำ 2 ชั้น",
            shortSvgLabel: "3. กาว Resin over Resin กันน้ำ",
            desc: "ยึดเม็ดทรายแน่นหนา ทนความร้อนและทนน้ำ 100% ไม่หลุดร่อนแม้ขัดน้ำรอบสูง",
          },
          {
            title: "4. Blue PE Film + Velcro",
            sub: "ฟิล์มโพลีเอสเตอร์สีฟ้า + สักหลาด",
            shortSvgLabel: "4. ฟิล์ม Blue PE + สักหลาด",
            desc: "แผ่นรองฟิล์มโพลีเอสเตอร์สีฟ้าเรียบสนิท ทนแรงฉีกขาดสูงกว่ากระดาษ ไม่เปื่อยยุ่ยเมื่อโดนน้ำ พร้อมสักหลาดตีนตุ๊กแก",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [40, 100],
            label: "#40 – #100",
            shortLabel: "หยาบ",
            title: "ลอกสี / กัดเปิดผิวหนัก",
            desc: "ขัดลอกสีเก่า ปรับแต่งผิวโป๊วหนา ขัดแต่งผิวโลหะ ไม้ดิบ และไฟเบอร์กลาส",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [120, 240],
            label: "#120 – #240",
            shortLabel: "กลาง",
            title: "ขัดสีโป๊ว / เตรียมผิวรองพื้น",
            desc: "ขัดปรับแนวสีโป๊วรถยนต์ เฟอร์นิเจอร์ ลบรอยหยาบและเตรียมผิวก่อนพ่นสีรองพื้น",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [280, 600],
            label: "#280 – #600",
            shortLabel: "ละเอียด",
            title: "ขัดรองพื้น / ขัดน้ำก่อนพ่นสี",
            desc: "ลูบสีรองพื้นและสีพื้นให้เนียนเสมอกัน เตรียมผิวพ่นสีจริงและแลกเกอร์",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "ultra",
            range: [800, 2500],
            label: "#800 – #2000",
            shortLabel: "ละเอียดมาก",
            title: "ขัดน้ำลบรอยส้ม / เตรียมขัดเงา",
            desc: "ขัดน้ำเก็บผิวเคลียร์โค้ท โคมไฟหน้า หินสังเคราะห์ และเตรียมผิวเงากระจกก่อนลงยาขัด",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "🚗", title: "สีรถยนต์ / เคลียร์โค้ท", desc: "ขัดแห้งเตรียมผิวและขัดน้ำลบรอยส้ม (#800–#2000)" },
          { icon: "🪣", title: "สีโป๊ว / สีรองพื้น", desc: "Open Coat + Anti-Clog ไม่เกาะก้อนอุดตันง่าย" },
          { icon: "🪵", title: "ไม้และเฟอร์นิเจอร์", desc: "ขอบฟิล์มแข็งแรงไม่ขาดง่ายเวลาขัดขอบมุมไม้" },
          { icon: "⚙️", title: "เหล็กและโลหะ", desc: "ขัดเตรียมผิวโลหะ อะลูมิเนียม และงานพ่นสีอุตสาหกรรม" },
          { icon: "💧", title: "ขัดน้ำ (Wet Sanding)", desc: "ฟิล์ม PE กันน้ำ 100% ใช้งานร่วมกับน้ำได้ไม่เปื่อยยุ่ย", accent: true },
          { icon: "🧪", title: "พลาสติก / ไฟเบอร์ / โคมไฟ", desc: "เหมาะกับงานคอมโพสิต เรซิน และขัดฟื้นฟูโคมไฟ" },
        ],
        sizeSpecs,
        holeOptions: enableHoles ? VELCRO_HOLE_OPTIONS : undefined,
        specRows: [
          { label: "แบรนด์ / แหล่งผู้ผลิต", value: "DEERFOS (ประเทศเกาหลีใต้) — รุ่น SA331" },
          { label: "ขนาดกลุ่มสินค้านี้", value: ctx.sizeListText || (ctx.discSizeInches ? `${ctx.discSizeInches} นิ้ว` : "หลายขนาด") },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#40 – #2000" },
          { label: "ชนิดเม็ดทราย (Grain)", value: "Premium Aluminium Oxide (Al₂O₃)" },
          { label: "แผ่นรองหลัง (Backing)", value: "Blue Polyester (PE) Film + สักหลาด Hook & Loop (Velcro)" },
          { label: "การเคลือบ / กาวประสาน", value: "Open Coat + Anti-Clogging Top Coat · Resin over Resin (กันน้ำ)" },
          { label: "ระบบการใช้งาน", value: "ใช้ได้ทั้งขัดแห้งและขัดน้ำ (Wet & Dry Sanding)" },
          ...(enableHoles
            ? [{ label: "รูปแบบรูดูดฝุ่น (ระบุเป็นหมายเหตุ)", value: "ไม่มีรู (หลังเรียบ), 5 รู, 6 รู, 8 รู และ Multi-hole" }]
            : [{ label: "รูปแบบแผ่นขัด", value: "แผ่นทึบไม่มีรู เหมาะกับแป้นขัดขนาดเล็ก" }]),
          { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
        ],
        faqs: [
          {
            q: "DEERFOS SA331 แผ่นฟิล์มสีฟ้าดีกว่ากระดาษทรายหลังกระดาษอย่างไร?",
            a: "แผ่นรองเป็นฟิล์ม PE สีฟ้าที่มีความเรียบและเหนียวกว่ากระดาษมาก ทำให้เม็ดทรายเรียงสม่ำเสมอ เกิดรอยขัดเนียนไม่เป็นเส้นลึก ทนแรงฉีกขาดตามขอบชิ้นงาน และสามารถใช้ขัดน้ำได้โดยไม่เปื่อยยุ่ย",
          },
          {
            q: "รุ่น SA331 ใช้ขัดน้ำได้ทุกเบอร์หรือไม่?",
            a: "ใช้ได้ทั้งขัดแห้งและขัดน้ำครับ เนื่องจากใช้แผ่นฟิล์มโพลีเอสเตอร์และกาวเรซิน 2 ชั้นกันน้ำ โดยเฉพาะเบอร์ #600 ถึง #2000 นิยมใช้ขัดน้ำลบรอยส้มก่อนขัดเงา",
          },
          {
            q: "สามารถสั่งซื้อหรือขอใบเสนอราคาหลายเบอร์พร้อมกันได้หรือไม่?",
            a: "ได้ทันทีครับ สามารถเลือกเบอร์ที่ต้องการใส่ตะกร้าจากตารางด้านล่าง แล้วกดสร้างใบเสนอราคา PDF ได้ทันทีตลอด 24 ชม.",
          },
        ],
      };
    }

    case "klingspor-ps33":
    case "klingspor-ps36": {
      const isPs36 = familyId === "klingspor-ps36";
      const isPsa = detectPsa(hay);
      const enableHoles = !isPsa && (ctx.discSizeInches === null || ctx.discSizeInches >= 4);
      return {
        familyId,
        groupId: ctx.groupId,
        brandBadge: isPs36 ? "KLINGSPOR GERMANY · PS 36" : "KLINGSPOR GERMANY · PS 33",
        highlightBadge: isPs36
          ? isPsa
            ? "เม็ดทราย Z/A + Stearate · หลังกาว PSA"
            : "เม็ดทราย Zirconia/AlOx + Stearate กันอุดตัน"
          : "AlOx อบความร้อน · กระดาษลาเท็กซ์ C-wt",
        subtitleNote: isPsa
          ? "มาตรฐานเยอรมัน หลังกาว PSA ติดแนบสนิทกับแป้นไวนิลเรียบ"
          : "มาตรฐานเยอรมัน หลังสักหลาด Hook & Loop เปลี่ยนใบไว เลือกรูดูดฝุ่นได้",
        infographicSrc: "/showcase/klingspor-ps-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกสเปกและโครงสร้าง 4 ชั้น ${ctx.title}`,
        infographicCaption: `อินโฟกราฟิกโครงสร้าง 4 ชั้น Klingspor Germany (${isPs36 ? "PS 36" : "PS 33"})`,
        infographicSourceLabel: `สเปกทางการ Klingspor Germany (${isPs36 ? "PS 36" : "PS 33"})`,
        cutawayTitle: `แผนภาพผ่าโครงสร้าง 4 ชั้น Klingspor ${isPs36 ? "PS 36" : "PS 33"}`,
        cutawaySubtitle: "ผลิตตามมาตรฐานอุตสาหกรรม Klingspor ประเทศเยอรมนี",
        primaryDimLabel: "ขนาดใบขัด (เส้นผ่านศูนย์กลาง)",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: isPs36 ? "จุดเด่นเม็ดทราย Zirconia/AlOx สีฟ้า" : "จุดเด่น AlOx อบความร้อนสีเหลือง",
            desc: isPs36
              ? "เม็ดทรายผสม Zirconia Alumina คมจัดและแตกตัวสร้างคมใหม่ได้ดี กัดสีเก่า โป๊ว และไม้เนื้อแข็งได้เร็วพร้อมสาร Stearate ลดอุดตัน"
              : "เม็ดทราย Aluminium Oxide อบความร้อนและเรียงแบบ Semi-open ให้ผิวขัดเรียบสวย ลดการเกาะติดของฝุ่นสีและเรซินไม้",
          },
          {
            title: isPsa ? "แป้นไวนิลเรียบสำหรับหลังกาว PSA" : "เลือกเจาะรูให้ตรงแป้นขัด",
            desc: isPsa
              ? "รุ่นหลังกาว PSA ใช้คู่กับแป้นขัดหน้าเรียบ (Vinyl Pad) ช่วยรักษาความเรียบของระนาบชิ้นงานได้ดีเยี่ยม"
              : "สามารถระบุตัวเลือกรูดูดฝุ่น (ไม่มีรู / 5 รู / 6 รู / 8 รู / Multi-hole) เพื่อแนบลงใบเสนอราคาได้ทันที",
          },
          {
            title: "มาตรฐานความทนทานเยอรมัน",
            desc: "กาว Synthetic Resin ยึดเม็ดทรายแน่น ลดการร่วงของเม็ดทรายแม้ใช้งานรอบเครื่องสูงต่อเนื่อง",
          },
        ],
        quickSpecs: isPs36
          ? [
              { label: "เม็ดทราย", value: "Zirconia / AlOx (Z/A)" },
              { label: "เคลือบผิว", value: "Stearate Anti-Clog" },
              { label: "กาวประสาน", value: "Synthetic Resin Bond" },
              { label: "แผ่นหลัง", value: isPsa ? "C/D-wt Paper + กาว PSA" : "C/D-wt Paper + สักหลาด" },
            ]
          : [
              { label: "เม็ดทราย", value: "Heat-Tempered AlOx" },
              { label: "เคลือบผิว", value: "Semi-Open Coat" },
              { label: "กาวประสาน", value: "Synthetic Resin Bond" },
              { label: "แผ่นหลัง", value: "C-wt Latex Paper + สักหลาด" },
            ],
        boxQty: ctx.boxQty || 100,
        cartonQty: ctx.cartonQty || 500,
        layers: [
          {
            title: isPs36 ? "1. Stearate Anti-Clog Coat" : "1. Semi-Open Dust-Release Coat",
            sub: isPs36 ? "ชั้นเคลือบ Stearate กันอุดตัน" : "การเรียงเม็ดทรายกึ่งเปิดลดฝุ่นติด",
            shortSvgLabel: isPs36 ? "1. ชั้นเคลือบ Stearate" : "1. เคลือบ Semi-Open",
            desc: isPs36
              ? "ชั้นสาร Stearate บนแผ่นสีฟ้าช่วยลดฝุ่นสี โป๊ว และผงไม้ติดหน้าทราย ทำความสะอาดตัวเองขณะขัด"
              : "โครงสร้าง Semi-open เว้นช่องว่างระบายฝุ่นสีและเศษไม้อย่างสมดุล ลดปัญหาแผ่นขัดตันก่อนเวลา",
          },
          {
            title: isPs36 ? "2. Zirconia / AlOx Blend Grain" : "2. Heat-Tempered Aluminium Oxide",
            sub: isPs36 ? "เม็ดทรายผสม Z/A คมจัด ทนร้อน" : "เม็ดทราย AlOx อบความร้อน",
            shortSvgLabel: isPs36 ? "2. เม็ดทราย Z/A คมสูง" : "2. เม็ดทราย AlOx เยอรมัน",
            desc: isPs36
              ? "เม็ดทราย Zirconia/AlOx ความเหนียวและคมสูง ขัดเปิดผิวและแต่งสีโป๊วได้ไวโดยยังคงผิวเรียบสม่ำเสมอ"
              : "เม็ดทราย AlOx อบความร้อนมาตรฐาน Klingspor คมสม่ำเสมอ ใช้งานได้หลากหลายทั้งไม้ สี โป๊ว และโลหะ",
          },
          {
            title: "3. Synthetic Resin Bond",
            sub: "กาวเรซินสังเคราะห์ 2 ชั้น",
            shortSvgLabel: "3. กาว Synthetic Resin",
            desc: "กาวเรซินสังเคราะห์ยึดเกาะเม็ดทรายแน่นเข้ากับกระดาษลาเท็กซ์ ทนแรงเฉือนและความร้อนจากการขัดต่อเนื่อง",
          },
          {
            title: isPsa ? "4. C/D-wt Paper + PSA Adhesive" : "4. C/D-wt Latex Paper + Velcro",
            sub: isPsa ? "กระดาษเหนียว + กาว PSA" : "กระดาษลาเท็กซ์ + สักหลาด",
            shortSvgLabel: isPsa ? "4. กระดาษ + กาว PSA" : "4. กระดาษลาเท็กซ์ + สักหลาด",
            desc: isPsa
              ? "กระดาษ C/D-weight เคลือบกาว PSA ลอกแปะแป้นเรียบได้ทันที ไม่ย่น ไม่หลุดขอบง่าย"
              : "กระดาษลาเท็กซ์ C/D-weight ยืดหยุ่นรับผิวโค้งดีเยี่ยม พร้อมแผ่นสักหลาด Hook & Loop เปลี่ยนใบสะดวก",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [40, 80],
            label: "#40 – #80",
            shortLabel: "หยาบ",
            title: "ลอกสี / ขัดเปิดผิว",
            desc: "ขัดลอกสีเก่า ปรับหน้าไม้ดิบ และกัดเปิดผิวชิ้นงานที่ต้องการอัตราการกินเนื้อสูง",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [100, 150],
            label: "#100 – #150",
            shortLabel: "กลาง",
            title: "ขัดสีโป๊ว / แต่งผิวไม้",
            desc: "ปั่นแต่งแนวสีโป๊วรถยนต์ เฟอร์นิเจอร์ไม้ และเตรียมผิวก่อนลงรองพื้น",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [180, 240],
            label: "#180 – #240",
            shortLabel: "ละเอียด",
            title: "ขัดสีรองพื้น / ลบรอยเดิม",
            desc: "ลูบปรับผิวสีรองพื้น ไม้ และพลาสติกก่อนพ่นสีทับหน้าให้เรียบเนียน",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "finish",
            range: [320, 600],
            label: "#320 – #600",
            shortLabel: "เนียนมาก",
            title: "เก็บผิวละเอียดก่อนพ่นสีจริง",
            desc: "ขัดเก็บผิวละเอียดบนรองพื้นและแลกเกอร์ ลดความเสี่ยงรอยขีดข่วนลึก",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "🚗", title: "สีรถยนต์ / แลกเกอร์", desc: "ขัดเตรียมผิวและเก็บงานสีโดยไม่เกิดเม็ดอุดตัน" },
          { icon: "🪣", title: "สีโป๊ว / สีรองพื้น", desc: "ขัดแต่งแนวสีโป๊วไว เรียบสม่ำเสมอ" },
          { icon: "🪵", title: "ไม้เนื้อแข็ง / เฟอร์นิเจอร์", desc: "ขัดหน้าไม้ดิบและเตรียมผิวพ่นยูรีเทน" },
          { icon: "⚙️", title: "เหล็กและโลหะ", desc: "ขัดแต่งผิวโลหะ ลบคราบสนิมบาง และเปิดผิวพ่นสี" },
          { icon: "🧪", title: "พลาสติก / คอมโพสิต", desc: "ขัดแต่งผิวไฟเบอร์กลาสและชิ้นส่วนพลาสติก" },
          {
            icon: isPsa ? "🧲" : "🌀",
            title: isPsa ? "แป้นขัดผิวเรียบ (PSA)" : "เครื่องขัดสั่นโรตารี่",
            desc: isPsa ? "หลังกาวในตัว แปะแน่น เรียบคมสูง" : "หลังสักหลาด Hook & Loop เปลี่ยนใบไว",
            accent: true,
          },
        ],
        sizeSpecs,
        holeOptions: enableHoles ? VELCRO_HOLE_OPTIONS : undefined,
        specRows: [
          { label: "แบรนด์ / แหล่งผู้ผลิต", value: `Klingspor (ประเทศเยอรมนี) — รุ่น ${isPs36 ? "PS 36" : "PS 33"}` },
          { label: "ขนาดจำหน่ายบน JNAC", value: ctx.sizeListText || '5 นิ้ว (125 มม.)' },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#40 – #600" },
          { label: "ชนิดเม็ดทราย (Grain)", value: isPs36 ? "Zirconia / Aluminium Oxide Mix (Z/A)" : "Heat-Tempered Aluminium Oxide (A/O)" },
          { label: "การเคลือบ / กาวประสาน", value: isPs36 ? "Stearate Anti-Clog · Synthetic Resin Bond" : "Semi-Open Coat · Synthetic Resin Bond" },
          { label: "วัสดุรองหลัง (Backing)", value: isPsa ? "กระดาษ C/D-weight + หลังกาว PSA" : isPs36 ? "กระดาษ C/D-weight + สักหลาด Velcro" : "กระดาษลาเท็กซ์ C-weight + สักหลาด Velcro" },
          { label: "สีแผ่นขัด", value: isPs36 ? "สีฟ้า (Blue)" : "สีเหลือง (Yellow)" },
          ...(enableHoles ? [{ label: "รูปแบบรูดูดฝุ่น (ระบุเป็นหมายเหตุ)", value: "ไม่มีรู, 5 รู, 6 รู, 8 รู และ Multi-hole" }] : []),
          { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
        ],
        faqs: [
          {
            q: isPs36 ? "Klingspor PS 36 ต่างจาก PS 33 อย่างไร?" : "Klingspor PS 33 เหมาะกับงานประเภทใด?",
            a: isPs36
              ? "PS 36 (แผ่นสีฟ้า) ใช้เม็ดทรายผสม Zirconia/AlOx คู่กับสารเคลือบ Stearate บนกระดาษ C/D-weight จึงกัดงานหนัก (สีโป๊ว ไม้แข็ง สีเก่า) ได้ไวและทนกว่า ส่วน PS 33 (แผ่นสีเหลือง) ใช้ AlOx ล้วนบนกระดาษ C-weight ยืดหยุ่นสูงเหมาะกับงานขัดสี ไม้ และเก็บรองพื้นทั่วไป"
              : "PS 33 ใช้เม็ดทราย Aluminium Oxide อบความร้อนแบบ Semi-open บนกระดาษลาเท็กซ์ C-weight ให้ความยืดหยุ่นดีมาก เหมาะกับงานสี โป๊ว เฟอร์นิเจอร์ไม้ และโลหะทั่วไป มีเบอร์ให้เลือกกว้างตั้งแต่ #40 ถึง #600",
          },
          {
            q: isPsa ? "หลังกาว PSA ใช้กับเครื่องขัดแบบไหน?" : "สามารถเลือกแบบเจาะรูดูดฝุ่นได้หรือไม่?",
            a: isPsa
              ? "ใช้กับเครื่องขัดลมหรือเครื่องขัดไฟฟ้าที่ติดแป้นผิวเรียบไวนิล (PSA Vinyl Pad) เพียงลอกแผ่นรองแล้วแปะลงบนแป้นได้ทันทีครับ"
              : "ได้ครับ สามารถเลือกตัวเลือกรูดูดฝุ่น (ไม่มีรู / 5 รู / 6 รู / 8 รู / Multi-hole) ด้านบนก่อนกดใส่ตะกร้า ระบบจะแนบระบุลงในรายการใบเสนอราคาให้อัตโนมัติ",
          },
          {
            q: "บรรจุกล่องละกี่ชิ้นและออกใบเสนอราคาได้หรือไม่?",
            a: `บรรจุมาตรฐาน ${pkg} สามารถกดเพิ่มหลายเบอร์เข้าตะกร้าแล้วออกใบเสนอราคา PDF ได้ทันทีตลอด 24 ชม.`,
          },
        ],
      };
    }

    case "pke51-velcro": {
      const enableHoles = !detectPsa(hay) && (ctx.discSizeInches === null || ctx.discSizeInches >= 4);
      return {
        familyId: "pke51-velcro",
        groupId: ctx.groupId,
        brandBadge: "PKE51 · E-WEIGHT KRAFT",
        highlightBadge: "กระดาษคราฟท์หนา 230 g/m² ทนแรงกดสูง",
        subtitleNote: "กระดาษทรายกลมหลังสักหลาดเกรดโรงงาน คุ้มค่าสำหรับงานไม้และโลหะ",
        infographicSrc: "/showcase/pke51-disc-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกสเปกและโครงสร้าง 4 ชั้น ${ctx.title}`,
        infographicCaption: "อินโฟกราฟิกโครงสร้าง 4 ชั้น PKE51 (E-Weight Kraft Paper · Velcro)",
        infographicSourceLabel: "สเปกเชิงเทคนิค PKE51 Industrial",
        cutawayTitle: "แผนภาพผ่าโครงสร้าง 4 ชั้น PKE51",
        cutawaySubtitle: "กระดาษคราฟท์หนาเกรด E-Weight 230 g/m² รับแรงกดสูงไม่ฉีกขาดง่าย",
        primaryDimLabel: "เลือกขนาดใบขัด (เส้นผ่านศูนย์กลาง)",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        sizeComparisonNote:
          'ขนาด 4 นิ้ว (100 มม.) คล่องตัวสูงเหมาะกับมุมแคบและเครื่องขัด 4" ส่วนขนาด 5 นิ้ว (125 มม.) เก็บหน้างานได้กว้างกว่า 56%',
        applicationTips: [
          {
            title: "กระดาษคราฟท์ E-Weight ทนแรงกด",
            desc: "กระดาษหนา 230 g/m² ช่วยให้ขัดกดลงบนไม้เนื้อแข็งและเหล็กได้มั่นคง แผ่นไม่ย่นหรือขาดขอบง่าย",
          },
          {
            title: "คุ้มค่าสำหรับงานผลิตจำนวนมาก",
            desc: "ราคาประหยัดต่อแผ่น เหมาะกับโรงงานเฟอร์นิเจอร์ อู่ต่อตัวถัง และงานขัดเตรียมผิวจำนวนมาก",
          },
          {
            title: "รองรับการระบุรูดูดฝุ่น 5 รูปแบบ",
            desc: "เลือกรูปแบบรู (ไม่มีรู / 5 รู / 6 รู / 8 รู / Multi-hole) ให้ตรงแป้นขัดได้ก่อนเพิ่มลงตะกร้า",
          },
        ],
        quickSpecs: [
          { label: "เม็ดทราย", value: "Aluminium Oxide (A/O)" },
          { label: "แผ่นหลัง", value: "E-wt 230g/m² Kraft" },
          { label: "กาวประสาน", value: "Resin over Resin" },
          { label: "ระบบยึด", value: "สักหลาด Hook & Loop" },
        ],
        boxQty: ctx.boxQty || 100,
        cartonQty: ctx.cartonQty || 500,
        layers: [
          {
            title: "1. Surface Anti-Load Coat",
            sub: "ชั้นเคลือบลดการอุดตัน",
            shortSvgLabel: "1. ชั้นเคลือบลดฝุ่นเกาะ",
            desc: "ช่วยลดเศษไม้และฝุ่นสีเกาะติดบนหน้าทรายสีแดง ทำให้ขัดต่อเนื่องได้ลื่นไหล",
          },
          {
            title: "2. Aluminium Oxide Grain",
            sub: "เม็ดทราย AlOx คมสม่ำเสมอ",
            shortSvgLabel: "2. เม็ดทราย Aluminium Oxide",
            desc: "เม็ดทรายอะลูมิเนียมออกไซด์เกรดอุตสาหกรรม กัดกินเนื้อไม้และโลหะได้ไวในต้นทุนที่คุ้มค่า",
          },
          {
            title: "3. Resin over Resin Bond",
            sub: "กาวเรซินประสาน 2 ชั้น",
            shortSvgLabel: "3. กาว Resin over Resin 2 ชั้น",
            desc: "ยึดเม็ดทรายเข้ากับกระดาษคราฟท์แน่นหนา ทนความร้อนจากการขัดต่อเนื่องได้ดี",
          },
          {
            title: "4. E-Weight Kraft + Velcro",
            sub: "กระดาษคราฟท์หนา 230 g/m² + สักหลาด",
            shortSvgLabel: "4. กระดาษ E-wt 230g + สักหลาด",
            desc: "แผ่นรองกระดาษคราฟท์เกรด E-Weight หนาเป็นพิเศษ ไม่ขาดขอบง่าย พร้อมหลังสักหลาดติดแป้นแน่น",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [40, 100],
            label: "#80 – #100",
            shortLabel: "หยาบ",
            title: "ขัดไม้ดิบ / เปิดผิว",
            desc: "ขัดปรับหน้าไม้ ลอกสีเก่า ขัดสนิมบาง และเปิดผิวชิ้นงานก่อนตกแต่ง",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [120, 180],
            label: "#120 – #180",
            shortLabel: "กลาง",
            title: "ปรับผิวไม้ / ขัดโป๊ว",
            desc: "ขัดเรียบงานเฟอร์นิเจอร์ ไม้อัด สีโป๊ว และชิ้นงานโลหะทั่วไป",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [220, 240],
            label: "#220 – #240",
            shortLabel: "ละเอียด",
            title: "เตรียมผิวพ่นรองพื้น",
            desc: "ขัดเก็บเสี้ยนไม้และสีรองพื้นให้เนียนก่อนลงสีเคลือบหรือแลกเกอร์",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "finish",
            range: [280, 400],
            label: "#280 – #320",
            shortLabel: "เนียน",
            title: "เก็บละเอียดก่อนเคลือบจริง",
            desc: "ขัดเก็บผิวละเอียดขั้นสุดท้ายบนงานไม้ เฟอร์นิเจอร์ และงานสี",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "🪵", title: "ไม้เนื้อแข็ง / เฟอร์นิเจอร์", desc: "ขัดหน้าไม้ดิบ ไม้อัด และงานช่างไม้ทุกประเภท" },
          { icon: "⚙️", title: "เหล็กและโลหะทั่วไป", desc: "ขัดเปิดผิว ลบคราบสนิม และเตรียมผิวพ่นสี" },
          { icon: "🪣", title: "สีโป๊ว / สีรองพื้น", desc: "ขัดแต่งแนวโป๊วและรองพื้นงานทั่วไป" },
          { icon: "🎨", title: "ลอกสีเก่า / เตรียมผิว", desc: "กระดาษ E-wt แข็งแรงไม่ฉีกขาดง่ายเวลาออกแรงกด" },
          { icon: "🧪", title: "ไฟเบอร์กลาส / พลาสติก", desc: "แต่งขอบและปรับผิวชิ้นงานเรซิน-คอมโพสิต" },
          { icon: "🌀", title: "แป้นขัดตีนตุ๊กแก 4\" & 5\"", desc: "ติดตั้งไว ถอดเปลี่ยนเบอร์ได้ทันที", accent: true },
        ],
        sizeSpecs,
        holeOptions: enableHoles ? VELCRO_HOLE_OPTIONS : undefined,
        specRows: [
          { label: "รุ่นสินค้า", value: "PKE51 (กระดาษทรายกลมสีแดงหลังสักหลาด)" },
          { label: "ขนาดจำหน่ายบน JNAC", value: ctx.sizeListText || '4 นิ้ว (100 มม.) และ 5 นิ้ว (125 มม.)' },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#80 – #320" },
          { label: "ชนิดเม็ดทราย (Grain)", value: "Aluminium Oxide (A/O)" },
          { label: "วัสดุรองหลัง (Backing)", value: "กระดาษคราฟท์หนา E-Weight (230 g/m²) + สักหลาด Hook & Loop" },
          { label: "กาวประสาน (Bonding)", value: "Resin over Resin (กาวเรซิน 2 ชั้น)" },
          ...(enableHoles ? [{ label: "รูปแบบรูดูดฝุ่น (ระบุเป็นหมายเหตุ)", value: "ไม่มีรู, 5 รู, 6 รู, 8 รู และ Multi-hole" }] : []),
          { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
        ],
        faqs: [
          {
            q: "กระดาษทราย PKE51 เหมาะกับงานแบบไหนมากที่สุด?",
            a: "เด่นมากกับงานไม้ เฟอร์นิเจอร์ และงานโลหะที่ต้องการความคุ้มค่าและแผ่นรองที่หนาแข็งแรง (กระดาษคราฟท์ E-Weight 230 g/m²) ไม่ฉีกขาดง่ายเมื่อกดขัดแรง",
          },
          {
            q: "PKE51 มีขนาดและตัวเลือกรูดูดฝุ่นอะไรบ้าง?",
            a: "มีขนาด 4 นิ้ว (100 มม.) และ 5 นิ้ว (125 มม.) ครบเบอร์ #80 ถึง #320 พร้อมเลือกแจ้งรูปแบบรูดูดฝุ่น (ไม่มีรู / 5 รู / 6 รู / 8 รู / Multi-hole) ในตะกร้าใบเสนอราคาได้ทันที",
          },
          {
            q: "บรรจุกล่องละกี่ชิ้นและสั่งคละเบอร์ได้หรือไม่?",
            a: `บรรจุมาตรฐาน ${pkg} สามารถสั่งคละขนาดและคละเบอร์ในใบเสนอราคาเดียวกันได้ทันที`,
          },
        ],
      };
    }

    case "flap-disc-4in": {
      const isSoft = /หลังอ่อน/.test(hay);
      const isCs310 = /cs310x/i.test(hay);
      const isXa945 = /xa945/i.test(hay);
      const isXa911 = /xa911/i.test(hay);

      const brandBadge = isCs310
        ? "KLINGSPOR GERMANY · CS310X"
        : isXa945
          ? "DEERFOS KOREA · XA945 ZIRCONIA"
          : isXa911
            ? "DEERFOS KOREA · XA911"
            : "JNAC INDUSTRIAL · ECO FLAP DISC";

      const grainLabel = isXa945
        ? "Zirconia Alumina (Self-Sharpening)"
        : isCs310
          ? "Aluminium Oxide (Close Coat)"
          : isXa911
            ? "Top-Sized AlOx (Anti-Burning)"
            : "Aluminium Oxide เกรดอุตสาหกรรม";

      const clothLabel = isXa945
        ? "X-wt Poly-Cotton (ผ้าสีฟ้า Heavy-Duty)"
        : isCs310
          ? "X-Cotton Heavy Cloth (เยอรมัน)"
          : isXa911
            ? "X-wt Poly-Cotton สีดำ เคลือบลดความร้อน"
            : "ผ้าทรายฝ้ายสีแดงมาตรฐาน";

      const backingShort = isSoft ? "หลังอ่อน (Flexible · 46–48 ใบ)" : "หลังแข็ง Fiberglass (72 ใบ)";
      const backingTitle = isSoft ? "หลังอ่อน (Flexible Backing)" : "หลังแข็ง (Hard Fiberglass Backing)";

      return {
        familyId: "flap-disc-4in",
        groupId: ctx.groupId,
        brandBadge,
        highlightBadge: `${backingShort} · Max 15,300 RPM`,
        subtitleNote: isSoft
          ? 'จานทรายซ้อน 4" (100×16 มม.) แบบหลังอ่อน ยืดหยุ่นแนบแนวเชื่อมโค้ง ไม่กินขอบลึก'
          : 'จานทรายซ้อน 4" (100×16 มม.) แบบหลังแข็ง 72 ใบ รับแรงกดสูง เจียรเปิดแนวเชื่อมได้ไว',
        infographicSrc: "/showcase/flap-disc-4in-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกสเปกจานทรายซ้อน 4 นิ้ว ${ctx.title}`,
        infographicCaption: `อินโฟกราฟิกจานทรายซ้อน 4" (100×16 มม.) — เทียบหลังแข็ง vs หลังอ่อน`,
        infographicSourceLabel: isCs310
          ? "สเปกผ้าทราย Klingspor Germany (CS310X)"
          : isXa945 || isXa911
            ? "สเปกผ้าทราย Deerfos Korea"
            : "สเปกมาตรฐาน JNAC Industrial",
        cutawayTitle: `โครงสร้างจานทรายซ้อน 4" (${backingTitle})`,
        cutawaySubtitle: `ขนาด 100×16 มม. · ความเร็วรอบสูงสุด 15,300 RPM (80 m/s)`,
        primaryDimLabel: "ขนาดใบเจียร",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: isSoft ? "ข้อดีของจานทรายหลังอ่อน (46–48 ใบ)" : "ข้อดีของจานทรายหลังแข็ง (72 ใบ)",
            desc: isSoft
              ? "แผ่นรองยืดหยุ่นตัวตามแนวโค้งและมุมเชื่อม ลดอาการจิกกินเนื้อชิ้นงานมากเกินไป เหมาะกับงานแต่งผิวและสเตนเลส"
              : "แผ่นหลังไฟเบอร์กลาสแข็งแกร่ง ผ้าทรายเรียงแน่น 72 ใบ รับแรงกดหนักได้ดี เจียรเปิดแนวเชื่อมเหล็กและสเตนเลสได้รวดเร็ว",
          },
          {
            title: "มุมเจียรที่แนะนำ 15°–25°",
            desc: "เอียงเครื่องเจียรลูกหมู 4 นิ้ว ประมาณ 15–25 องศา ให้ผ้าทรายเรียงใบสัมผัสชิ้นงานเต็มหน้า จะคมนานและไม่ไหม้ผิว",
          },
          {
            title: "ความปลอดภัยรอบหมุน 15,300 RPM",
            desc: "ตรวจสอบการ์ดบังใบและใส่แว่นตานิรภัยทุกครั้ง ใช้กับเครื่องเจียร 4 นิ้วที่ความเร็วรอบไม่เกิน 15,300 RPM",
          },
        ],
        quickSpecs: [
          { label: "เม็ดทราย", value: isXa945 ? "Zirconia Alumina" : isXa911 ? "AlOx Anti-Burning" : "Aluminium Oxide" },
          { label: "แผ่นหลัง", value: backingShort },
          { label: "ขนาดใบ", value: '4" (100 × 16 มม.)' },
          { label: "รอบสูงสุด", value: "15,300 RPM (80 m/s)" },
        ],
        boxQty: ctx.boxQty || 10,
        cartonQty: ctx.cartonQty || 100,
        layers: [
          {
            title: isXa945 ? "1. Self-Sharpening Zirconia Grain" : isXa911 ? "1. Anti-Burning Top-Size Coat" : "1. Precision Coated Abrasive Grain",
            sub: grainLabel,
            shortSvgLabel: isXa945 ? "1. เม็ดทราย Zirconia สีฟ้า" : isXa911 ? "1. เคลือบกันไหม้ Anti-Burn" : "1. เม็ดทราย AlOx คมสูง",
            desc: isXa945
              ? "เม็ดทรายเซอร์โคเนียสีฟ้าแตกตัวสร้างคมใหม่ตลอดเวลา กัดแนวเชื่อมสเตนเลสและเหล็กกล้าหนักได้ไวกว่า AlOx ทั่วไป"
              : isXa911
                ? "เม็ดทรายสีดำเคลือบสาร Top-Size ช่วยระบายความร้อน ป้องกันรอยไหม้ดำบนผิวสเตนเลสและโลหะบาง"
                : "เม็ดทราย Aluminium Oxide คัดเกรดเคลือบแน่นแบบ Close Coat ให้ความคมคงที่ตลอดอายุใบ",
          },
          {
            title: "2. Radial Overlapping Flaps",
            sub: isSoft ? "ผ้าทรายเรียงซ้อน 46–48 ใบ (ให้ตัวได้)" : "ผ้าทรายเรียงซ้อนแน่น 72 ใบ",
            shortSvgLabel: isSoft ? "2. ผ้าทรายซ้อน 46-48 ใบ" : "2. ผ้าทรายซ้อนแน่น 72 ใบ",
            desc: `${clothLabel} ตัดเรียงซ้อนเป็นครีบกระจายความร้อนได้ดี เมื่อใบสึกจะเผยเม็ดทรายคมชั้นใหม่ขึ้นมาทำงานแทนต่อเนื่อง`,
          },
          {
            title: "3. Industrial Epoxy Resin Core",
            sub: "กาวอีพ็อกซี่แรงยึดเกาะสูง",
            shortSvgLabel: "3. กาวอีพ็อกซี่ทนแรงเหวี่ยง",
            desc: "ยึดโคนผ้าทรายทุกใบติดกับแผ่นรองแน่นหนา ผ่านสมดุลรอบหมุนสูงสุด 15,300 RPM ลดแรงสั่นสะเทือนมือ",
          },
          {
            title: isSoft ? "4. Flexible Soft Backing Pad" : "4. Reinforced Fiberglass Backing",
            sub: backingTitle,
            shortSvgLabel: isSoft ? "4. แผ่นหลังอ่อนยืดหยุ่น" : "4. แผ่นหลังไฟเบอร์กลาสแข็ง",
            desc: isSoft
              ? "แผ่นหลังชนิดอ่อนยืดหยุ่นรับแนวเชื่อมและผิวโค้ง ลดรอยขั้นบันไดและรอยจิกขอบบนชิ้นงาน"
              : "แผ่นหลังไฟเบอร์กลาสหลายชั้นแข็งแกร่ง ทนแรงกดสูง รูกลาง 16 มม. ใส่เครื่องเจียรลูกหมู 4 นิ้วได้ทุกรุ่น",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [40, 60],
            label: "#40 – #60",
            shortLabel: "เจียรหนัก",
            title: "เจียรเปิดแนวเชื่อม / ลบครีบหนา",
            desc: "กัดแนวเชื่อมเหล็กและสเตนเลสหนา ลบขอบคมและลอกสนิมหนักได้รวดเร็ว",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [80, 100],
            label: "#80 – #100",
            shortLabel: "เจียรกลาง",
            title: "ปั่นแนวเชื่อมเรียบ / เตรียมผิว",
            desc: "ปรับแนวเชื่อมให้เสมอผิวเดิม ลบสนิมและสีเก่าก่อนทำสีหรือขัดละเอียด",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [120, 180],
            label: "#120 – #180",
            shortLabel: "แต่งผิว",
            title: "ลบรอยเจียร / ขัดแต่งสเตนเลส",
            desc: "ลบรอยจากใบเจียรหยาบ สร้างผิวเรียบเนียนพร้อมพ่นสีหรือเข้าสู่ขั้นตอนขัดซาติน",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "finish",
            range: [240, 400],
            label: "#240 – #400",
            shortLabel: "เก็บละเอียด",
            title: "ขัดเนียนก่อนขัดเงากระจก",
            desc: "แต่งผิวสเตนเลส อะลูมิเนียม และงานเฟอร์นิเจอร์โลหะให้เนียนละเอียดก่อนปัดเงา",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "🔩", title: "สเตนเลส (SUS304/316)", desc: isXa945 || isXa911 ? "ลดความร้อนสะสม ป้องกันรอยไหม้บนสเตนเลส" : "เจียรแต่งแนวเชื่อมและปรับผิวสเตนเลส" },
          { icon: "⚙️", title: "เหล็กกล้า / เหล็กโครงสร้าง", desc: "ปั่นแนวเชื่อม ลบคม ลอกสนิมและสะเก็ดเชื่อม" },
          { icon: "🔧", title: "อะลูมิเนียม / โลหะนอกกลุ่มเหล็ก", desc: "ขัดแต่งผิวและลบครีบชิ้นงานหล่อ-เชื่อม" },
          { icon: "🪵", title: "ไม้แข็ง / แต่งรูปทรงไม้", desc: "ใช้เบอร์ละเอียดขัดแต่งขอบและปรับผิวไม้ได้" },
          { icon: "🏭", title: "เครื่องเจียรลูกหมู 4 นิ้ว", desc: "ขนาด 100×16 มม. ใส่เครื่องเจียร 4\" มาตรฐานทุกรุ่น", accent: true },
          { icon: "⚡", title: "ความเร็วรอบสูง 15,300 RPM", desc: "สมดุลนิ่ง ลดแรงสั่นสะเทือนขณะเจียรต่อเนื่อง" },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "รุ่นผ้าทราย / แบรนด์", value: brandBadge },
          { label: "ชนิดแผ่นหลัง", value: backingTitle },
          { label: "ขนาดใบเจียร (Size)", value: '4 นิ้ว (100 × 16 มม.) สำหรับเครื่องเจียรลูกหมู 4"' },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#40 – #400" },
          { label: "ชนิดเม็ดทราย (Grain)", value: grainLabel },
          { label: "ผ้าทราย (Backing Cloth)", value: clothLabel },
          { label: "ความเร็วรอบสูงสุด (Max Speed)", value: "15,300 RPM (80 m/s)" },
          { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
        ],
        faqs: [
          {
            q: "จานทรายซ้อน หลังแข็ง กับ หลังอ่อน เลือกต่างกันอย่างไร?",
            a: "หลังแข็ง (72 ใบ) เหมาะกับงานเจียรแนวเชื่อมหนักและพื้นผิวเรียบที่ต้องออกแรงกดมาก ใบทนและกัดไว ส่วนหลังอ่อน (46–48 ใบ) มีความยืดหยุ่นสูง เหมาะกับงานเจียรผิวโค้ง ขอบมุม และงานที่ต้องการเก็บผิวเนียนโดยไม่จิกเนื้อโลหะลึก",
          },
          {
            q: "รุ่น CS310X, XA911, XA945 และ Eco แตกต่างกันอย่างไร?",
            a: "XA945 (เม็ดสีฟ้า Zirconia) กัดหนักและคมอึดที่สุดสำหรับงานสเตนเลส-เหล็กหนา; XA911 (เม็ดสีดำ Top-Sized) เด่นเรื่องระบายความร้อนลดรอยไหม้สเตนเลส; CS310X (ผ้า Klingspor เยอรมัน) คมสม่ำเสมอได้ผิวงานเรียบสวย; Eco (เม็ดสีแดง) ประหยัดคุ้มค่าสำหรับงานเหล็กทั่วไป",
          },
          {
            q: "บรรจุกล่องละกี่ใบและขอใบเสนอราคาหลายเบอร์ได้หรือไม่?",
            a: `บรรจุมาตรฐาน ${pkg} สามารถเลือกเบอร์และจำนวนใส่ตะกร้าแล้วออกใบเสนอราคา PDF ได้ทันที`,
          },
        ],
      };
    }

    case "mounted-flap-wheel": {
      const is3mm = /แกน\s*3\s*mm|x3mm/i.test(hay);
      const shankLabel = is3mm ? "แกน 3 มม. (เครื่องเจียรสายอ่อน/เจียรลมเล็ก)" : "แกน 6 มม. (เครื่องเจียรแกนตรง / สว่านไฟฟ้า)";
      const safeRpm = is3mm
        ? "Ø10–20 มม. แนะนำ 15,000–25,000 RPM (ไม่เกิน 30,000 RPM)"
        : "Ø20–30 มม. แนะนำ 12,000–18,000 RPM · Ø40–50 มม. แนะนำ 9,000–15,000 RPM";
      return {
        familyId: "mounted-flap-wheel",
        groupId: ctx.groupId,
        brandBadge: is3mm ? "JNAC · GXK51 แกน 3 มม." : "JNAC · GXK51 แกน 6 มม.",
        highlightBadge: is3mm ? "เจียรในรูเล็ก แม่พิมพ์ ซอกแคบ" : "ขัดในท่อ ขอบโค้ง ซอกมุมเข้าถึงยาก",
        subtitleNote: `ล้อผ้าทรายเรียงใบมีแกนเหล็ก ${is3mm ? "3 มม." : "6 มม."} ผ้าทราย GXK51 เม็ดทราย Aluminium Oxide`,
        infographicSrc: "/showcase/mounted-flap-wheel-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกสเปกล้อผ้าทรายมีแกน ${ctx.title}`,
        infographicCaption: `อินโฟกราฟิกล้อผ้าทรายมีแกน (Mounted Flap Wheel · ${is3mm ? "3mm" : "6mm"} Shank)`,
        infographicSourceLabel: "สเปกมาตรฐาน JNAC Industrial (GXK51)",
        cutawayTitle: "โครงสร้างล้อผ้าทรายมีแกน (Mounted Flap Wheel)",
        cutawaySubtitle: `${shankLabel} · ผ้าทรายฝ้าย GXK51 Aluminium Oxide`,
        primaryDimLabel: "ขนาดล้อ (เส้นผ่านศูนย์กลาง × หน้ากว้าง × แกน)",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: "รอบหมุนที่ปลอดภัยตามเส้นผ่านศูนย์กลาง",
            desc: safeRpm,
          },
          {
            title: "จับแกนให้ลึกอย่างน้อย 15–20 มม.",
            desc: "สอดก้านเหล็กเข้าคอลเล็ตให้ลึกและขันแน่น ลดระยะยื่นเพื่อป้องกันแกนคดและแรงสั่นสะเทือนขณะหมุนรอบสูง",
          },
          {
            title: "ไม่ควรกดแรงเกินไป",
            desc: "ให้ปลายครีบผ้าทรายสัมผัสชิ้นงานเบาๆ เพื่อลดความร้อนและได้ลายขัดที่เรียบเนียนตามส่วนโค้ง",
          },
        ],
        quickSpecs: [
          { label: "ผ้าทราย", value: "GXK51 Aluminium Oxide" },
          { label: "แกนจับ", value: is3mm ? "แกนเหล็ก 3 มม." : "แกนเหล็ก 6 มม." },
          { label: "โครงสร้าง", value: "ผ้าทรายฝ้ายเรียงครีบรอบแกน" },
          { label: "จุดเด่น", value: "ขัดในรู-ซอกโค้งไม่เสียรูป" },
        ],
        boxQty: ctx.boxQty || 10,
        cartonQty: ctx.cartonQty || 100,
        layers: [
          {
            title: "1. GXK51 Aluminium Oxide Grain",
            sub: "เม็ดทราย AlOx คมสม่ำเสมอ",
            shortSvgLabel: "1. เม็ดทราย AlOx (GXK51)",
            desc: "เม็ดทรายอะลูมิเนียมออกไซด์ความแข็งสูง กัดลบครีบ สนิม และรอยเชื่อมเล็กในรูและซอกโค้งได้อย่างแม่นยำ",
          },
          {
            title: "2. Flexible Cotton Cloth Flaps",
            sub: "ผ้าทรายฝ้ายเรียงใบยืดหยุ่น",
            shortSvgLabel: "2. ครีบผ้าทรายฝ้ายเรียงรอบ",
            desc: "แผ่นผ้าทรายตัดเรียงเป็นแฉกรอบแกน โค้งรับผนังรูและส่วนเว้าได้แนบสนิท คายเม็ดทรายใหม่ตลอดการใช้งาน",
          },
          {
            title: "3. High-Bond Resin Core",
            sub: "แกนเรซินอัดแน่นยึดใบ",
            shortSvgLabel: "3. แกนเรซินยึดครีบแน่น",
            desc: "เรซินอุตสาหกรรมยึดโคนผ้าทรายทุกใบเข้ากับแกนเหล็ก ทนแรงเหวี่ยงรอบสูงไม่หลุดกระเด็น",
          },
          {
            title: is3mm ? "4. 3mm Precision Steel Shank" : "4. 6mm Hardened Steel Shank",
            sub: shankLabel,
            shortSvgLabel: is3mm ? "4. แกนเหล็ก 3 มม. ตรงศูนย์" : "4. แกนเหล็ก 6 มม. ตรงศูนย์",
            desc: "ก้านเหล็กกล้าชุบแข็งได้ศูนย์ร่วมแกน ลดอาการแกว่งขณะใช้งานกับเครื่องเจียรลมหรือเครื่องเจียรแกนตรง",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [40, 80],
            label: "#40 – #80",
            shortLabel: "หยาบ",
            title: "ลบครีบคม / กัดรอยเชื่อมในรู",
            desc: "ขัดลบครีบโลหะ สนิมหนัก และแต่งแนวเชื่อมตามซอกมุมและด้านในท่อ",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [100, 150],
            label: "#100 – #150",
            shortLabel: "กลาง",
            title: "ปรับผิวโค้ง / ลบรอยกลึง",
            desc: "ขัดแต่งรอยเครื่องกลึง รอยเจียรหยาบ และเตรียมผิวแม่พิมพ์หรือชิ้นงานโลหะ",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [180, 240],
            label: "#180 – #240",
            shortLabel: "ละเอียด",
            title: "ขัดเนียน / แต่งลายโลหะ",
            desc: "ขัดแต่งผิวสเตนเลส อะลูมิเนียม และงานไม้แกะสลักให้เรียบเนียน",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "finish",
            range: [320, 600],
            label: "#320 – #600",
            shortLabel: "เนียนมาก",
            title: "ขัดละเอียดแม่พิมพ์ / เตรียมเงา",
            desc: "ขัดเก็บผิวละเอียดขั้นสุดท้ายในร่องแม่พิมพ์และชิ้นส่วนเครื่องจักร",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "🔩", title: "สเตนเลส / ท่อโลหะ", desc: "ขัดด้านในท่อและลบครีบรูเจาะโดยไม่เสียรูป" },
          { icon: "⚙️", title: "เหล็กและงานหล่อ", desc: "ลบตะเข็บงานหล่อ สนิม และรอยเชื่อมตามซอก" },
          { icon: "🧩", title: "แม่พิมพ์ (Mold & Die)", desc: "ขัดแต่งร่องเว้าและผิวโค้งในงานแม่พิมพ์" },
          { icon: "🔧", title: "อะลูมิเนียม / ทองเหลือง", desc: "ตกแต่งผิวโลหะอ่อนโดยไม่กินลึกเกินควบคุม" },
          { icon: "🪵", title: "งานไม้แกะสลัก / โค้ง", desc: "ขัดซอกลึกเฟอร์นิเจอร์และขอบโค้งไม้" },
          { icon: "🌀", title: is3mm ? "เครื่องเจียรสายอ่อน 3 มม." : "เครื่องเจียรแกนตรง 6 มม.", desc: "ใช้งานกับคอลเล็ตมาตรฐานหรือหัวจับสว่าน", accent: true },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "ประเภทสินค้า", value: `ล้อผ้าทรายมีแกน (Mounted Flap Wheel) ${is3mm ? "แกน 3 มม." : "แกน 6 มม."}` },
          { label: "ขนาดในกลุ่มนี้", value: ctx.sizeListText || ctx.title },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#40 – #600" },
          { label: "ชนิดผ้าทราย / เม็ดทราย", value: "ผ้าทรายฝ้าย GXK51 · Aluminium Oxide (A/O)" },
          { label: "ขนาดก้านจับ (Shank)", value: shankLabel },
          { label: "คำแนะนำความเร็วรอบปลอดภัย", value: safeRpm },
          { label: "หน่วย / ขนาดบรรจุ", value: pkg },
        ],
        faqs: [
          {
            q: "วิธีอ่านขนาดล้อผ้าทรายมีแกน เช่น 30×25×6mm ดูอย่างไร?",
            a: "ตัวเลขแรก (30) คือเส้นผ่านศูนย์กลางล้อ (มม.), ตัวเลขที่สอง (25) คือความหนาหน้ากว้างล้อ (มม.) และตัวเลขที่สาม (6) คือขนาดเส้นผ่านศูนย์กลางแกนเหล็กสำหรับจับกับเครื่องเจียรครับ",
          },
          {
            q: "ควรใช้ความเร็วรอบเท่าไรจึงจะปลอดภัยและใบทน?",
            a: `${safeRpm} โดยควรสอดก้านจับเข้าหัวเครื่องให้ลึกที่สุดเท่าที่ทำได้เพื่อลดอาการแกว่งครับ`,
          },
          {
            q: "สามารถสั่งซื้อหลายขนาดและหลายเบอร์รวมกันได้ไหม?",
            a: "ได้ครับ สามารถเลือกเบอร์ที่ต้องการเพิ่มลงตะกร้าจากตารางด้านล่าง แล้วสร้างใบเสนอราคา PDF ได้ทันทีตลอด 24 ชม.",
          },
        ],
      };
    }

    case "interleaved-flap-wheel": {
      const isGreen = /สีเขียว/.test(hay);
      const colorLabel = isGreen ? "สีเขียว (Green · ขัดแต่งไว)" : "สีแดง (Maroon · ลายซาตินเนียน)";
      return {
        familyId: "interleaved-flap-wheel",
        groupId: ctx.groupId,
        brandBadge: isGreen ? "JNAC · INTERLEAVED สีเขียว" : "JNAC · INTERLEAVED สีแดง",
        highlightBadge: "ผ้าทรายสลับสก๊อตไบร์ท 6 มม. · จบในขั้นเดียว",
        subtitleNote: "ผ้าทราย AlOx เรียงสลับแผ่นใยขัดไนลอน 3D ลบครีบพร้อมสร้างลายซาตินในรอบเดียว",
        infographicSrc: "/showcase/interleaved-wheel-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกสเปกล้อทรายผสมสก๊อตไบร์ทแกน 6mm ${ctx.title}`,
        infographicCaption: "อินโฟกราฟิกล้อทรายผสมสก๊อตไบร์ทแกน 6 มม. (Alternating Cloth + 3D Nylon Web)",
        infographicSourceLabel: "สเปกมาตรฐาน JNAC Industrial",
        cutawayTitle: "โครงสร้างสลับชั้น ผ้าทราย + ใยสก๊อตไบร์ท 3 มิติ",
        cutawaySubtitle: `แกนเหล็ก 6 มม. · ${colorLabel}`,
        primaryDimLabel: "ขนาดล้อ (เส้นผ่านศูนย์กลาง × หน้ากว้าง × แกน)",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: "ลดขั้นตอนงานจาก 2 ขั้นเหลือ 1 ขั้น",
            desc: "ครีบผ้าทรายช่วยกัดลบรอยขีดข่วนและครีบคม ขณะที่แผ่นใยสก๊อตไบร์ทที่คั่นสลับช่วยเกลี่ยผิวให้เกิดลายซาตินสม่ำเสมอทันที",
          },
          {
            title: "รอบหมุนที่แนะนำ 3,000–6,000 RPM",
            desc: "ล้อผสมสก๊อตไบร์ทควรใช้รอบต่ำกว่าล้อผ้าทรายล้วน เพื่อป้องกันใยไนลอนละลายและได้ลายแฮร์ไลน์/ซาตินที่คมสวย",
          },
          {
            title: "ไม่ทำให้ชิ้นงานบางเสียขนาด",
            desc: "โครงสร้างยืดหยุ่นแบบสปริงช่วยประคองแรงกด เหมาะมากกับงานสเตนเลส อะลูมิเนียม และท่อเครื่องครัว-เฟอร์นิเจอร์",
          },
        ],
        quickSpecs: [
          { label: "โครงสร้าง", value: "ผ้าทรายสลับใยไนลอน 3D" },
          { label: "เม็ดทราย", value: "Aluminium Oxide + ใยขัด" },
          { label: "สีใยขัด", value: isGreen ? "สีเขียว (Green)" : "สีแดง (Maroon)" },
          { label: "แกนจับ", value: "แกนเหล็ก 6 มม." },
        ],
        boxQty: ctx.boxQty || 10,
        cartonQty: ctx.cartonQty || 100,
        layers: [
          {
            title: "1. Alternating AlOx Cloth Flaps",
            sub: "ใบผ้าทราย Aluminium Oxide",
            shortSvgLabel: "1. ใบผ้าทราย AlOx กัดรอย",
            desc: "ครีบผ้าทรายทำหน้าที่กัดลบรอยเชื่อมบาง คราบออกไซด์ และรอยขีดข่วนลึกได้อย่างรวดเร็ว",
          },
          {
            title: "2. 3D Non-Woven Nylon Web",
            sub: `แผ่นใยสก๊อตไบร์ท${isGreen ? "สีเขียว" : "สีแดง"}คั่นสลับ`,
            shortSvgLabel: "2. ใยสก๊อตไบร์ท 3D เกลี่ยผิว",
            desc: "แผ่นใยไนลอน 3 มิติแทรกเม็ดทรายคั่นสลับทุกใบ ช่วยลดรอยคมของผ้าทรายและเกลี่ยผิวให้ขึ้นลายซาตินเนียนตา",
          },
          {
            title: "3. Heat-Dissipating Resin Core",
            sub: "แกนเรซินยึดใบระบายความร้อน",
            shortSvgLabel: "3. แกนเรซินระบายความร้อน",
            desc: "โครงสร้างโปร่งระบายอากาศได้ดี ลดความร้อนสะสมไม่ให้สเตนเลสเปลี่ยนสีหรือไหม้ดำ",
          },
          {
            title: "4. 6mm Precision Steel Shank",
            sub: "แกนเหล็กกล้า 6 มม.",
            shortSvgLabel: "4. แกนเหล็กมาตรฐาน 6 มม.",
            desc: "ใช้งานร่วมกับเครื่องเจียรแกนตรง (Die Grinder) เครื่องปรับรอบ หรือสว่านไฟฟ้าได้ทันที",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [60, 100],
            label: "#60 – #100",
            shortLabel: "หยาบ",
            title: "ลบครีบ / เปิดลายซาตินชัด",
            desc: "ลบรอยเชื่อมบาง คราบสนิม และสร้างลายขัดชัดเจนบนเหล็กและสเตนเลส",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [120, 180],
            label: "#120 – #180",
            shortLabel: "กลาง",
            title: "สร้างลายแฮร์ไลน์ / ซาตินมาตรฐาน",
            desc: "เบอร์ยอดนิยมสำหรับแต่งผิวสเตนเลส อะลูมิเนียม และเครื่องครัวให้เนียนเสมอกัน",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [240, 320],
            label: "#240 – #320",
            shortLabel: "ละเอียด",
            title: "เกลี่ยผิวซาตินละเอียด",
            desc: "เกลี่ยผิวโลหะให้เนียนละมุน ลดรอยเส้นหยาบ เหมาะกับงานตกแต่งพรีเมียม",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "finish",
            range: [400, 600],
            label: "#400 – #600",
            shortLabel: "เนียนมาก",
            title: "เก็บผิวกึ่งเงา / เตรียมขัดเงา",
            desc: "เก็บรายละเอียดผิวขั้นสุดท้ายก่อนเข้าขั้นตอนปัดเงากระจก",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "✨", title: "สเตนเลส (SUS304/316)", desc: "ลบรอยและขึ้นลายซาติน/แฮร์ไลน์ในขั้นตอนเดียว", accent: true },
          { icon: "🔧", title: "อะลูมิเนียม / ทองเหลือง", desc: "ทำความสะอาดคราบออกไซด์และเกลี่ยผิวเนียน" },
          { icon: "⚙️", title: "เหล็กและโลหะทั่วไป", desc: "ลบครีบเบา ขัดคราบสนิม และเตรียมผิวชุบ-พ่นสี" },
          { icon: "🚰", title: "เครื่องครัว / เฟอร์นิเจอร์โลหะ", desc: "เข้าซอกมุมและแนวเชื่อมท่อโค้งได้สวยงาม" },
          { icon: "🪵", title: "ไม้และงานตกแต่ง", desc: "ขัดลบเสี้ยนไม้ตามร่องบัวและขอบโค้ง" },
          { icon: "🌀", title: "เครื่องเจียรแกนตรงปรับรอบ", desc: "แนะนำ 3,000–6,000 RPM เพื่อลายขัดที่คมสวย" },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "ประเภทสินค้า", value: "ล้อทรายผสมสก๊อตไบร์ทมีแกน (Interleaved Mounted Flap Wheel)" },
          { label: "ขนาดในกลุ่มนี้", value: ctx.sizeListText || ctx.title },
          { label: "สีใยสก๊อตไบร์ท", value: colorLabel },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#80 – #400" },
          { label: "วัสดุขัด", value: "ผ้าทราย Aluminium Oxide สลับแผ่นใยไนลอน 3D" },
          { label: "ขนาดก้านจับ (Shank)", value: "แกนเหล็ก 6 มม." },
          { label: "ความเร็วรอบที่แนะนำ", value: "3,000 – 6,000 RPM (ไม่ควรใช้รอบสูงเกินเพื่อป้องกันใยไหม้)" },
          { label: "หน่วย / ขนาดบรรจุ", value: pkg },
        ],
        faqs: [
          {
            q: "ล้อทรายผสมสก๊อตไบร์ทต่างจากล้อผ้าทรายมีแกนล้วนอย่างไร?",
            a: "ล้อผสมมีแผ่นสก๊อตไบร์ทคั่นสลับระหว่างใบผ้าทราย ทำให้ได้ทั้งแรงกัดลบรอยจากผ้าทรายและความเนียนละมุนของลายซาตินจากใยขัดพร้อมกันในขั้นตอนเดียว ลดโอกาสกินเนื้อโลหะลึกเกินไป",
          },
          {
            q: "สีแดง กับ สีเขียว ต่างกันอย่างไร?",
            a: "สีแดง (Maroon) ให้ลายขัดซาตินที่เนียนละมุน นิยมใช้กับงานสเตนเลสและเครื่องครัว ส่วนสีเขียว (Green) มีแรงขัดที่คมและเปิดผิวได้ไว เหมาะกับงานขัดแต่งโลหะ อะลูมิเนียม และลบรอยออกไซด์",
          },
          {
            q: "ควรใช้กับเครื่องมือชนิดใดและรอบหมุนเท่าไร?",
            a: "ใช้กับเครื่องเจียรแกนตรง 6 มม. แบบปรับรอบ หรือสว่านไฟฟ้า โดยแนะนำรอบประมาณ 3,000–6,000 RPM เพื่อให้ได้ลายขัดสม่ำเสมอและยืดอายุใยไนลอนครับ",
          },
        ],
      };
    }

    case "unmounted-flap-wheel": {
      return {
        familyId: "unmounted-flap-wheel",
        groupId: ctx.groupId,
        brandBadge: "JNAC · BENCH FLAP WHEEL",
        highlightBadge: "ล้อผ้าทรายตั้งโต๊ะ · เรียงใบแน่น อายุยาว",
        subtitleNote: "ล้อผ้าทรายตั้งสำหรับมอเตอร์หินไฟและแท่นขัดเพลา ขัดลบรอยเชื่อมและขึ้นลายโลหะต่อเนื่อง",
        infographicSrc: "/showcase/unmounted-flap-wheel-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกสเปกล้อผ้าทรายตั้ง ${ctx.title}`,
        infographicCaption: "อินโฟกราฟิกล้อผ้าทรายตั้ง (Bench / Stationary Unmounted Flap Wheel)",
        infographicSourceLabel: "สเปกมาตรฐาน JNAC Industrial",
        cutawayTitle: "โครงสร้างล้อผ้าทรายตั้ง (Unmounted Flap Wheel)",
        cutawaySubtitle: "ครีบผ้าทราย AlOx เรียงแน่นรอบแกนเรซิน สำหรับมอเตอร์หินไฟและแท่นขัดตั้งโต๊ะ",
        primaryDimLabel: "ขนาดล้อผ้าทรายตั้ง",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: "เหมาะกับงานผลิตชิ้นส่วนต่อเนื่องหน้าแท่น",
            desc: "ติดตั้งบนมอเตอร์หินไฟตั้งโต๊ะหรือแท่นขัดเพลา ช่วยให้ช่างจับชิ้นงานป้อนเข้าหาล้อได้สองมือ ควบคุมมุมและลายขัดแม่นยำ",
          },
          {
            title: "ตรวจสอบรูเพลาและทิศทางหมุน",
            desc: "ขนาด 4\"×1\" (100×25×13 มม.) รองรับความเร็วรอบสูงสุด 5,500 RPM และขนาด 6\"×1\" ใช้กับแท่นหินไฟ 6 นิ้วมาตรฐาน",
          },
          {
            title: "หน้าล้อโค้งรับชิ้นงานไม่ทิ้งรอยขอบ",
            desc: "ครีบผ้าทรายให้ตัวตามความโค้งของชิ้นงานได้ดีกว่าหินเจียร ช่วยให้ผิวเรียบเนียนและลดความร้อนสะสม",
          },
        ],
        quickSpecs: [
          { label: "เม็ดทราย", value: "Aluminium Oxide เกรดโรงงาน" },
          { label: "ผ้าทราย", value: "ผ้าฝ้ายเคลือบเรซิน 2 ชั้น" },
          { label: "แกนกลาง", value: "แกนเรซินแข็ง + รูเพลา" },
          { label: "เครื่องที่ใช้", value: "มอเตอร์หินไฟ / แท่นขัด" },
        ],
        boxQty: ctx.boxQty || 1,
        cartonQty: ctx.cartonQty || 1,
        layers: [
          {
            title: "1. Premium Aluminium Oxide Grain",
            sub: "เม็ดทราย AlOx ความคมสูง",
            shortSvgLabel: "1. เม็ดทราย AlOx คมทน",
            desc: "เม็ดทรายอะลูมิเนียมออกไซด์เกรดอุตสาหกรรม กัดลบรอยเชื่อม คราบสนิม และแต่งลายโลหะได้สม่ำเสมอ",
          },
          {
            title: "2. High-Density Radial Cloth Flaps",
            sub: "ผ้าทรายเรียงใบหนาแน่นเต็มวง",
            shortSvgLabel: "2. ผ้าทรายเรียงใบแน่นพิเศษ",
            desc: "ครีบผ้าทรายจำนวนมากเรียงตัวสม่ำเสมอ ลดการกระแทก ให้ผิวงานเนียนเรียบและอายุการใช้งานยาวนาน",
          },
          {
            title: "3. Double-Resin Bonded Core",
            sub: "แกนเรซินหล่อแข็งรับแรงเหวี่ยง",
            shortSvgLabel: "3. แกนเรซินหล่อสมดุลสูง",
            desc: "ยึดโคนผ้าทรายทั้งหมดไว้ในแกนเรซินแข็งที่ถ่วงสมดุลมาอย่างดี ลดอาการสั่นของมอเตอร์ตั้งโต๊ะ",
          },
          {
            title: "4. Precision Arbor Bore",
            sub: "รูเพลาแกนกลางพร้อมใช้งาน",
            shortSvgLabel: "4. รูเพลาติดตั้งแท่นขัด",
            desc: "รองรับการติดตั้งบนแกนเพลาของเครื่องหินไฟตั้งโต๊ะ แท่นขัดมอเตอร์ หรือเครื่องขัดมือถือแบบมีเพลา",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [40, 80],
            label: "#40 – #80",
            shortLabel: "หยาบ",
            title: "ลบครีบหนัก / ปรับแนวเชื่อม",
            desc: "ขัดลบตะเข็บเชื่อม ลบคมตัดเลเซอร์ และขัดเปิดผิวเหล็ก-สเตนเลส",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [100, 150],
            label: "#100 – #150",
            shortLabel: "กลาง",
            title: "ปรับผิวโลหะ / เตรียมผิว",
            desc: "ลบรอยหยาบและเกลี่ยผิวชิ้นส่วนโลหะก่อนชุบหรือพ่นสี",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [180, 240],
            label: "#180 – #240",
            shortLabel: "ละเอียด",
            title: "สร้างลาย / เกลี่ยผิวสเตนเลส",
            desc: "ขัดแต่งผิวสเตนเลส อะลูมิเนียม และงานท่อให้เรียบเนียนเสมอกัน",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "finish",
            range: [320, 400],
            label: "#320 – #400",
            shortLabel: "เนียนมาก",
            title: "เก็บละเอียดก่อนขัดเงา",
            desc: "ขัดเก็บผิวละเอียดขั้นสุดท้ายบนงานโลหะและเครื่องประดับ-ฮาร์ดแวร์",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "🔩", title: "สเตนเลสและฮาร์ดแวร์", desc: "ลบรอยเชื่อมและขึ้นลายชิ้นส่วนสเตนเลสหน้าแท่น" },
          { icon: "⚙️", title: "เหล็กกล้า / ชิ้นส่วนปั๊ม", desc: "ลบครีบขอบตัดและทำความสะอาดสนิมได้รวดเร็ว" },
          { icon: "🔧", title: "อะลูมิเนียม / ทองเหลือง", desc: "แต่งผิวงานหล่อและงานกลึงโดยไม่เสียรูปทรง" },
          { icon: "🪵", title: "งานไม้และเฟอร์นิเจอร์", desc: "ขัดแต่งขอบโค้งชิ้นส่วนไม้หน้าแท่นขัด" },
          { icon: "🏭", title: "มอเตอร์หินไฟตั้งโต๊ะ", desc: "ติดตั้งกับเพลาแท่นขัด 4\" หรือ 6\" ได้ทันที", accent: true },
          { icon: "🛡️", title: "ระบายความร้อนดี", desc: "ครีบผ้าทรายพัดพาอากาศช่วยลดชิ้นงานร้อนไหม้" },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "ประเภทสินค้า", value: "ล้อผ้าทรายตั้ง (Stationary / Unmounted Flap Wheel)" },
          { label: "ขนาดในกลุ่มนี้", value: ctx.sizeListText || ctx.title },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#40 – #400" },
          { label: "ชนิดเม็ดทราย / ผ้า", value: "Aluminium Oxide (A/O) บนผ้าฝ้ายเคลือบเรซิน 2 ชั้น" },
          { label: "ความเร็วรอบปลอดภัย", value: '4"×1": สูงสุด 5,500 RPM · 6"×1": สูงสุด 3,800 RPM' },
          { label: "เครื่องมือที่รองรับ", value: "มอเตอร์หินไฟตั้งโต๊ะ, แท่นขัดเพลา" },
          { label: "หน่วย / ขนาดบรรจุ", value: pkg },
        ],
        faqs: [
          {
            q: "ล้อผ้าทรายตั้ง 4\"×1\" และ 6\"×1\" ใส่กับเครื่องอะไรได้บ้าง?",
            a: "ออกแบบสำหรับติดตั้งบนมอเตอร์หินไฟตั้งโต๊ะ (Bench Grinder) หรือแท่นขัดเพลา (Polishing Lathe) เพื่อป้อนชิ้นงานขัดด้วยสองมือได้อย่างมั่นคงและแม่นยำครับ",
          },
          {
            q: "ข้อดีของล้อผ้าทรายตั้งเทียบกับหินเจียรคืออะไร?",
            a: "ล้อผ้าทรายตั้งมีความยืดหยุ่นรับผิวโค้งได้ ไม่กินเนื้องานลึกจนเสียรูป ระบายความร้อนดีกว่า และให้ผิวงานที่เรียบสวยสม่ำเสมอพร้อมเข้าสู่ขั้นตอนขัดเงาได้เร็วกว่า",
          },
          {
            q: "สามารถสั่งซื้อคละเบอร์และขอใบเสนอราคาได้หรือไม่?",
            a: "ได้ทันทีครับ สามารถกดเพิ่มแต่ละเบอร์จากตารางด้านล่างลงตะกร้าแล้วออกใบเสนอราคา PDF ได้ตลอด 24 ชม.",
          },
        ],
      };
    }

    case "nonwoven-wheel": {
      const isMirlon = /\bmirlon\b/i.test(hay);
      const isHairline = /แฮร์ไลน์/.test(hay);
      const isPadOrRoll = /แผ่นใยขัด|ม้วนใยขัด/.test(hay);
      const hasDensity = /\b(?:5|7|9|12)\s*p\b/i.test(hay);

      const brandBadge = isMirlon
        ? "MIRKA® MIRLON FINLAND"
        : isHairline
          ? "JNAC · HAIRLINE DRUM 4\""
          : isPadOrRoll
            ? "JNAC · 3D NON-WOVEN PAD/ROLL"
            : "JNAC · 3D NON-WOVEN WHEEL";

      return {
        familyId: "nonwoven-wheel",
        groupId: ctx.groupId,
        brandBadge,
        highlightBadge: isMirlon
          ? "ใยขัด 3 มิติยืดหยุ่นสูง · เข้าซอกโค้งดีเยี่ยม"
          : hasDensity
            ? "ใยไนลอน 66 3D · เลือกความแข็ง 5P / 7P / 9P / 12P"
            : "ใยไนลอน 66 โครงสร้าง 3 มิติ · ลายขนแมว SUS304",
        subtitleNote: isMirlon
          ? "ม้วนใยขัดสังเคราะห์ 3 มิติจาก Mirka ฟินแลนด์ ขัดซอกมุมและสร้างผิวซาตินสม่ำเสมอ"
          : hasDensity
            ? "ลูกขัด/จานขัดใยสังเคราะห์สีเทาอัดแน่น เลือกระดับความแข็ง 5P นิ่ม → 12P แข็ง ให้เหมาะกับชิ้นงาน"
            : "โครงสร้างใยไนลอน 3D โปร่งระบายความร้อน ไม่กินเนื้อโลหะเสียรูป เหมาะกับลายแฮร์ไลน์สเตนเลส",
        infographicSrc: "/showcase/nonwoven-wheel-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกลูกขัดและใยขัดสังเคราะห์ 3D ${ctx.title}`,
        infographicCaption: "อินโฟกราฟิกใยขัดสังเคราะห์ 3D (Nylon 66 Web & 5P / 7P / 9P / 12P Density Guide)",
        infographicSourceLabel: isMirlon ? "สเปกทางการ Mirka® Finland (Mirlon)" : "สเปกมาตรฐาน JNAC 3D Non-Woven",
        cutawayTitle: "โครงสร้างใยขัดสังเคราะห์ 3 มิติ (Nylon 66 Open-Mesh)",
        cutawaySubtitle: isMirlon
          ? "เส้นใยสามมิติยืดหยุ่นสูง แทรกเม็ดทรายสม่ำเสมอทั่วแผ่น"
          : "ใยไนลอน 66 + เม็ดทราย AlOx/SiC · ค่าความแข็งมาตรฐาน 5P (Soft) → 12P (Hard)",
        primaryDimLabel: "เลือกขนาด / ชนิดลูกขัด",
        secondaryDimLabel: hasDensity ? "เลือกความแข็ง (P) / เบอร์" : "เลือกเบอร์ความหยาบ",
        gritRangeLabel: hasDensity ? "5P Soft → 12P Hard" : rangeLabel,
        applicationTips: [
          {
            title: "คู่มือความแข็ง 5P / 7P / 9P / 12P",
            desc: "5P (นิ่ม Soft) เข้ารูปโค้งได้ดีมาก · 7P (กลาง Medium) อเนกประสงค์ยอดนิยม · 9P (แน่น Firm) กัดรอยและขัดเงาด้านไว · 12P (แข็ง Hard) รับแรงกดสูง คงรูปขอบได้ดีเยี่ยม",
          },
          {
            title: "ลายแฮร์ไลน์ (Hairline) บน SUS304 สวยสม่ำเสมอ",
            desc: "โครงสร้าง 3D แบบเปิดช่วยระบายความร้อน ไม่ทำให้ผิวสเตนเลสไหม้เปลี่ยนสี และไม่กินเนื้อโลหะจนเสียขนาด",
          },
          {
            title: isHairline ? "รอบหมุนเครื่องขัดแฮร์ไลน์ ≤ 2,100 RPM" : "ใช้รอบหมุนเหมาะสมเพื่อกันใยละลาย",
            desc: isHairline
              ? "ลูกกลิ้งแฮร์ไลน์ 4\" (100×120×19 มม.) แนะนำความเร็วรอบไม่เกิน 2,100 RPM ลากตรงแนวเดียวเพื่อเส้นขนแมวคมชัด"
              : "จานขัด 4\" ≤ 8,500 RPM · ล้อขัด 6\" ≤ 3,000 RPM ช่วยให้ใยไนลอนไม่ร้อนหลอมและได้ลายขัดเนียนสวย",
          },
        ],
        quickSpecs: [
          { label: "เส้นใยหลัก", value: "Nylon 66 3D Open-Mesh" },
          { label: "เม็ดทราย", value: "AlOx / Silicon Carbide" },
          { label: "ความแข็ง (P)", value: hasDensity ? "5P Soft → 12P Hard" : isMirlon ? "ยืดหยุ่นพิเศษ 3D" : "มาตรฐานอุตสาหกรรม" },
          { label: "ผิวงานหลัก", value: "ลายขนแมว Hairline / Satin" },
        ],
        boxQty: ctx.boxQty || (isPadOrRoll ? 1 : 10),
        cartonQty: ctx.cartonQty || (isPadOrRoll ? 1 : 100),
        layers: [
          {
            title: "1. 3D Open-Mesh Nylon 66 Web",
            sub: "โครงสร้างตาข่ายไนลอน 66 สามมิติ",
            shortSvgLabel: "1. ตาข่ายใยไนลอน 66 แบบ 3D",
            desc: "เส้นใยไนลอนเหนียวและโปร่ง ระบายความร้อนและฝุ่นโลหะได้ดี ลดอาการอุดตันและไม่ทำให้สเตนเลสไหม้สี",
          },
          {
            title: "2. Uniform AlOx / SiC Abrasive",
            sub: "เม็ดทรายแทรกทั่วทุกชั้นเส้นใย",
            shortSvgLabel: "2. เม็ดทราย AlOx / SiC ทั่วเนื้อ",
            desc: "เม็ดทรายกระจายสม่ำเสมอทั่วทั้งก้อน ไม่ใช่แค่ผิวหน้า จึงคงความคมและลายขัดเหมือนกันตั้งแต่เริ่มใช้จนหมดก้อน",
          },
          {
            title: "3. Controlled Density Resin Bond",
            sub: "เรซินคุมความหนาแน่น 5P / 7P / 9P / 12P",
            shortSvgLabel: "3. เรซินคุมความแข็ง 5P–12P",
            desc: "ควบคุมระดับความแข็งตั้งแต่ 5P (Soft), 7P (Medium), 9P (Firm) จนถึง 12P (Hard) ให้ตรงกับแรงกดและรูปทรงงาน",
          },
          {
            title: isPadOrRoll ? "4. Tearable / Cut-to-Size Web" : "4. Balanced Core / Backing",
            sub: isPadOrRoll ? "ตัดแบ่งใช้มือหรือเครื่องขัดสั่น" : "แกนกลาง / แผ่นรองสมดุลรอบหมุน",
            shortSvgLabel: isPadOrRoll ? "4. ยืดหยุ่นสูง ใช้ได้แห้ง/เปียก" : "4. แกนกลางสมดุล ลดแรงสั่น",
            desc: isPadOrRoll
              ? "พับหรือตัดตามขนาดมือและเข้าซอกมุมแคบได้สะดวก ใช้ได้ทั้งแบบแห้งและร่วมกับน้ำหรือน้ำยาทำความสะอาด"
              : "แกนกลางแข็งแรงได้ศูนย์ รองรับการติดตั้งบนเครื่องเจียร 4\", แท่นขัด 6\"–12\" หรือเครื่องขัดแฮร์ไลน์ 19 มม.",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [60, 120],
            label: "#60 – #120",
            shortLabel: "ขัดเปิดลาย",
            title: "ลบรอยเชื่อมบาง / คราบออกไซด์",
            desc: "ขัดเปิดผิวสเตนเลส ลบคราบสนิม คราบน้ำยาเชื่อม และขึ้นลายเส้นคมชัด",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [150, 220],
            label: "#180 – #220",
            shortLabel: "ซาตินกลาง",
            title: "ลายขนแมว Hairline มาตรฐาน",
            desc: "เบอร์มาตรฐานสำหรับงานสเตนเลส SUS304 ลบคราบสกปรกและสร้างลายซาตินสม่ำเสมอ",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [240, 360],
            label: "#240 – #360",
            shortLabel: "ซาตินละเอียด",
            title: "เกลี่ยผิวเนียน / เตรียมเงา",
            desc: "เกลี่ยผิวโลหะ สเตนเลส อะลูมิเนียม และขัดลูบสีรองพื้นให้เนียนละเอียด",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "finish",
            range: [400, 800],
            label: "#400 – #600",
            shortLabel: "เนียนพิเศษ",
            title: "ขัดกึ่งเงา / เก็บผิวขั้นสุดท้าย",
            desc: "เก็บความเงาเนียนบนสเตนเลส ทองเหลือง และงานสีรถยนต์ก่อนพ่นเคลียร์",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "✨", title: "สเตนเลส SUS304 / ลายขนแมว", desc: "สร้างลาย Hairline และ Satin คมสวยไม่ไหม้ผิว", accent: true },
          { icon: "🔧", title: "อะลูมิเนียม / ทองแดง / ทองเหลือง", desc: "ลบรอยขีดข่วนและคราบออกไซด์อย่างนุ่มนวล" },
          { icon: "⚙️", title: "เหล็กและงานชุบ", desc: "ทำความสะอาดคราบสนิมบางและเตรียมผิวชุบ-พ่นสี" },
          { icon: "🚰", title: "เครื่องครัว / ถังอุตสาหกรรม", desc: "ตกแต่งผิวงานเชื่อมสะอาดได้มาตรฐานอาหาร" },
          { icon: "🪵", title: "ไม้ / สีแลกเกอร์", desc: "ขัดลูบเสี้ยนไม้และปรับผิวสีระหว่างชั้นพ่น" },
          { icon: "🎛️", title: "ระดับความแข็ง 5P–12P", desc: "5P นิ่ม · 7P กลาง · 9P แน่น · 12P แข็งพิเศษ" },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "แบรนด์ / ประเภท", value: isMirlon ? "Mirka® MIRLON (ประเทศฟินแลนด์)" : "ใยขัดสังเคราะห์ 3 มิติ (Non-Woven Abrasive)" },
          { label: "ขนาดในกลุ่มนี้", value: ctx.sizeListText || ctx.title },
          { label: "ช่วงเบอร์ / ความละเอียด", value: ctx.gritListText || "#60 – #600" },
          { label: "โครงสร้างวัสดุ", value: "เส้นใยไนลอน 66 (3D Open-Mesh Web) แทรกเม็ดทราย AlOx / SiC" },
          { label: "คู่มือระดับความแข็ง (Density)", value: "5P = Soft (นิ่มเข้ารูป) · 7P = Medium (กลางยอดนิยม) · 9P = Firm (แน่น) · 12P = Hard (แข็งทนแรงกด)" },
          { label: "งานหลักที่แนะนำ", value: "สร้างลายขนแมว Hairline บนสเตนเลส, ขัดซาติน, ลบคราบสนิม/ออกไซด์, ขัดแต่งไม่กินเนื้อ" },
          { label: "หน่วย / ขนาดบรรจุ", value: pkg },
        ],
        faqs: [
          {
            q: "ตัวเลข 5P, 7P, 9P, 12P บนลูกขัดใยสังเคราะห์หมายถึงอะไร?",
            a: "คือระดับความหนาแน่นและความแข็งของเส้นใยครับ: 5P นิ่มสุดเหมาะกับงานโค้งและขัดเงาเบา, 7P แข็งปานกลางเป็นเกรดยอดนิยมใช้งานได้หลากหลาย, 9P แน่นขึ้นสำหรับลบรอยและขัดสเตนเลสไวขึ้น และ 12P แข็งที่สุดสำหรับกดขัดหนักและคงรูปขอบได้นาน",
          },
          {
            q: "ล้อใยสังเคราะห์ล้วน กับ แบบผสมผ้าทราย ต่างกันอย่างไร?",
            a: "แบบใยสังเคราะห์ล้วนให้ลายขัดที่นุ่มนวลสม่ำเสมอ ไม่กินเนื้อโลหะ ส่วนแบบผสมผ้าทรายจะมีครีบผ้าทรายแทรกช่วยกัดลบรอยขีดข่วนลึกหรือรอยเชื่อมได้ไวกว่าในขั้นตอนเดียวครับ",
          },
          {
            q: "สามารถสั่งซื้อหลายขนาด/หลายความแข็งในใบเสนอราคาเดียวได้ไหม?",
            a: "ได้ทันทีครับ สามารถเลือกขนาด ความแข็ง หรือเบอร์ที่ต้องการเพิ่มลงตะกร้าแล้วออกใบเสนอราคา PDF ได้ตลอด 24 ชม.",
          },
        ],
      };
    }

    case "cloth-roll-jb5": {
      return {
        familyId: "cloth-roll-jb5",
        groupId: ctx.groupId,
        brandBadge: "JB-5 · FLEXIBLE J-WT CLOTH",
        highlightBadge: "ผ้าฝ้ายนิ่มฉีกมือได้ตรงแนว · ยาว 50 หลา",
        subtitleNote: "ผ้าทรายม้วนนิ่มเกรดอุตสาหกรรม (45.7 เมตร/ม้วน) โค้งรับงานกลึงและงานไม้ได้แนบสนิท",
        infographicSrc: "/showcase/cloth-roll-jb5-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกผ้าทรายม้วนนิ่ม JB-5 ${ctx.title}`,
        infographicCaption: "อินโฟกราฟิกผ้าทรายม้วนนิ่ม JB-5 (J-Weight Polycotton · 50 Yards Roll)",
        infographicSourceLabel: "สเปกเชิงเทคนิค JB-5 Cloth Roll",
        cutawayTitle: "โครงสร้าง 4 ชั้น ผ้าทรายม้วนนิ่ม JB-5",
        cutawaySubtitle: "เม็ดทราย Brown Fused AlOx บนผ้าฝ้าย J-Weight นิ่มพิเศษ ยาว 50 หลา",
        primaryDimLabel: "เลือกหน้ากว้างม้วน (× 50 หลา)",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: "ฉีกมือเป็นเส้นตรงได้ทันทีไม่ต้องใช้กรรไกร",
            desc: "โครงสร้างผ้าทอ J-Weight Polycotton ออกแบบให้ฉีกตามความยาวหรือแบ่งหน้าแคบได้ตรงแนว สะดวกมากหน้างานกลึงและงานซ่อม",
          },
          {
            title: "นิ่มยืดหยุ่น ไม่หักแตกเมื่อพับหรือรัดท่อ",
            desc: "เหมาะมากสำหรับขัดขัดเพลาบนเครื่องกลึง งานจับขัดมือ งานท่อโค้ง และงานแกะสลักไม้",
          },
          {
            title: "คุ้มค่ายาวเต็ม 50 หลา (45.7 เมตร)",
            desc: "ม้วนเดียวใช้งานได้ยาวนาน ตัดแบ่งใช้ได้ตามขนาดที่ต้องการ ช่วยลดต้นทุนต่อชิ้นงาน",
          },
        ],
        quickSpecs: [
          { label: "เม็ดทราย", value: "Brown Fused AlOx" },
          { label: "แผ่นหลัง", value: "J-Weight Polycotton นิ่ม" },
          { label: "กาวประสาน", value: "Resin over Resin" },
          { label: "ความยาว", value: "50 หลา (45.7 ม./ม้วน)" },
        ],
        boxQty: 1,
        cartonQty: 1,
        layers: [
          {
            title: "1. Anti-Clog Sizing Layer",
            sub: "ชั้นกาวทับหน้าคงความคม",
            shortSvgLabel: "1. ชั้นกาวทับหน้าคงความคม",
            desc: "เคลือบเรซินทับหน้าแบบพอดีเพื่อยึดเม็ดทรายให้ตั้งคม ลดการหลุดร่วงเวลาพับผ้าทรายขัดตามซอกโค้ง",
          },
          {
            title: "2. Brown Fused Aluminium Oxide",
            sub: "เม็ดทราย AlOx สีน้ำตาลแดง",
            shortSvgLabel: "2. เม็ดทราย Brown Fused AlOx",
            desc: "เม็ดทรายอะลูมิเนียมออกไซด์ความเหนียวสูง คมทน เหมาะทั้งงานโลหะบนเครื่องกลึงและงานไม้โค้ง",
          },
          {
            title: "3. Resin over Resin Bond",
            sub: "กาวเรซินประสาน 2 ชั้น",
            shortSvgLabel: "3. กาว Resin over Resin 2 ชั้น",
            desc: "ยึดเม็ดทรายแน่นเข้ากับเนื้อผ้า ทนแรงเสียดสีและความร้อนขณะขัดเพลาหมุนความเร็วสูง",
          },
          {
            title: "4. Soft J-Weight Polycotton",
            sub: "ผ้าฝ้ายโพลีฯ J-wt นิ่มฉีกง่าย",
            shortSvgLabel: "4. ผ้าฝ้าย J-wt นิ่ม ฉีกตรงแนว",
            desc: "ผ้าหลังน้ำหนักเบาเกรด J-Weight นิ่มและโค้งตัวแนบตามขอบมุม เพลา และซอกลึกได้ดีกว่าผ้าหนา X-wt",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [40, 80],
            label: "#40 – #80",
            shortLabel: "หยาบ",
            title: "ขัดสนิม / เปิดผิวโลหะ-ไม้ดิบ",
            desc: "ขัดลอกสนิม สะเก็ดเหล็ก แต่งขอบชิ้นงานหล่อ และขัดปรับหน้าไม้ดิบ",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [100, 150],
            label: "#100 – #150",
            shortLabel: "กลาง",
            title: "ขัดลบรอยกลึง / แต่งผิวโค้ง",
            desc: "ขัดเก็บผิวเพลาบนเครื่องกลึง ลบรอยมีดกลึง และแต่งขอบเฟอร์นิเจอร์ไม้",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [180, 240],
            label: "#180 – #240",
            shortLabel: "ละเอียด",
            title: "ขัดเนียน / เตรียมชุบ-พ่นสี",
            desc: "ขัดแต่งผิวเหล็ก ทองเหลือง สเตนเลส และไม้ก่อนพ่นสีหรือเคลือบผิว",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "finish",
            range: [320, 600],
            label: "#320 – #400",
            shortLabel: "เนียนมาก",
            title: "ขัดละเอียดเพลา / เตรียมเงา",
            desc: "ขัดเก็บผิวละเอียดขั้นสุดท้ายบนเพลาโลหะ ท่อสเตนเลส และงานไม้ประณีต",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "⚙️", title: "งานเครื่องกลึง / ขัดเพลา", desc: "ฉีกแบ่งเป็นแถบคล้องขัดเพลาหมุนได้ปลอดภัยและแนบสนิท", accent: true },
          { icon: "🔩", title: "สเตนเลส / ท่อโลหะโค้ง", desc: "โอบรัดท่อและราวบันไดขัดแต่งแนวเชื่อมง่าย" },
          { icon: "🪵", title: "ไม้แกะสลัก / บัวคิ้ว / เฟอร์นิเจอร์", desc: "ผ้านิ่มเข้าซอกลายไม้ลึกไม่หักแตกเหมือนกระดาษ" },
          { icon: "🔧", title: "อะลูมิเนียม / ทองเหลือง", desc: "ขัดแต่งชิ้นงานหล่อและลบครีบด้วยมือ" },
          { icon: "✂️", title: "ฉีกแบ่งหน้าแคบได้ด้วยมือ", desc: "ไม่ต้องเสียเวลาตัด ฉีกตรงแนวได้ตามความยาวที่ต้องการ" },
          { icon: "📏", title: "ความยาวมาตรฐาน 50 หลา", desc: "ยาว 45.7 เมตรต่อม้วน มีหน้ากว้าง 2\", 3\", 4\", 6\", 12\"" },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "รุ่นสินค้า", value: "ผ้าทรายม้วนนิ่ม JB-5 (Flexible Emery Cloth Roll)" },
          { label: "ขนาดในกลุ่มนี้", value: ctx.sizeListText || '2"–12" × 50 หลา' },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#40 – #400" },
          { label: "ชนิดเม็ดทราย (Grain)", value: "Brown Fused Aluminium Oxide (A/O)" },
          { label: "ผ้าหลัง (Backing)", value: "ผ้าฝ้ายโพลีคอตตอน J-Weight (นิ่มพิเศษ ฉีกมือตรงแนวได้)" },
          { label: "กาวประสาน (Bonding)", value: "Resin over Resin" },
          { label: "ความยาวต่อม้วน", value: "50 หลา (ประมาณ 45.7 เมตร)" },
          { label: "หน่วยจำหน่าย", value: "จำหน่ายเป็นม้วน (สั่งขั้นต่ำ 1 ม้วน)" },
        ],
        faqs: [
          {
            q: "ผ้าทรายม้วนนิ่ม JB-5 ต่างจากผ้าทรายม้วนแข็ง (X-Weight) อย่างไร?",
            a: "JB-5 ใช้ผ้า J-Weight ที่นิ่มและโค้งตัวได้มาก จึงไม่หักแตกเวลาพับขัดด้วยมือหรือคล้องขัดชิ้นงานทรงกระบอก/ซอกโค้ง และฉีกแบ่งด้วยมือได้ตรงแนว ส่วนผ้าแข็ง X-Weight จะเน้นการตัดเชื่อมทำสายพานเข้าเครื่องขัดครับ",
          },
          {
            q: "1 ม้วนยาวเท่าไรและมีหน้ากว้างอะไรให้เลือกบ้าง?",
            a: "ยาวมาตรฐาน 50 หลา (45.7 เมตร) ต่อม้วน บน JNAC มีหน้ากว้างให้เลือกครบทั้ง 2 นิ้ว, 3 นิ้ว, 4 นิ้ว, 6 นิ้ว และ 12 นิ้วครับ",
          },
          {
            q: "สามารถสั่งซื้อคละเบอร์ในใบเสนอราคาเดียวกันได้ไหม?",
            a: "ได้ครับ สั่งขั้นต่ำเพียง 1 ม้วนต่อเบอร์ สามารถกดเพิ่มหลายเบอร์ลงตะกร้าแล้วออกใบเสนอราคา PDF ได้ทันที",
          },
        ],
      };
    }

    case "paco-sanding-belt": {
      const isY966 = /y966/i.test(hay);
      const is20x520 = /20x520/i.test(hay);
      const beltDim = is20x520 ? "20 × 520 มม." : "10 × 330 มม.";
      return {
        familyId: "paco-sanding-belt",
        groupId: ctx.groupId,
        brandBadge: isY966 ? "PACO KOREA · Y966 ZIRCONIA" : "PACO KOREA · X201F AlOx",
        highlightBadge: isY966
          ? `เซอร์โคเนียผ้าโพลีฯ Y-wt · กัดแนวเชื่อมหนัก (${beltDim})`
          : `AlOx ผ้าฝ้าย X-wt · ขัดอเนกประสงค์ (${beltDim})`,
        subtitleNote: isY966
          ? "ผ้าทรายสายพานแคบเกรดหนัก PACO เกาหลี เม็ดทราย Zirconia Alumina ทนแรงดึงสูง"
          : "ผ้าทรายสายพานแคบ PACO เกาหลี สำหรับเครื่องขัดสายพานลม/ไฟฟ้า เข้าซอกและแนวเชื่อมแคบ",
        infographicSrc: "/showcase/paco-belt-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกผ้าทรายสายพาน PACO ${ctx.title}`,
        infographicCaption: `อินโฟกราฟิกสายพานกระดาษทราย PACO Korea (${isY966 ? "Y966 Zirconia" : "X201F AlOx"} · ${beltDim})`,
        infographicSourceLabel: `สเปกทางการ PACO Korea (${isY966 ? "Y966" : "X201F"})`,
        cutawayTitle: `โครงสร้าง 4 ชั้น สายพาน PACO รุ่น ${isY966 ? "Y966" : "X201F"}`,
        cutawaySubtitle: isY966
          ? "ผ้าโพลีเอสเตอร์ Y-Weight แข็งแกร่งพิเศษ + เม็ดทราย Zirconia สีฟ้า-เขียว"
          : "ผ้า Poly/Cotton X-Weight ยืดหยุ่นกำลังดี + เม็ดทราย Aluminium Oxide",
        primaryDimLabel: "ขนาดสายพาน",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: isY966 ? "Y966 เกิดมาเพื่องานเชื่อมสเตนเลส-เหล็กหนัก" : "X201F ครอบคลุมงานขัดแต่งตั้งแต่ #60–#400",
            desc: isY966
              ? "เม็ดทราย Zirconia Alumina บนผ้า Y-Weight Polyester แข็งแกร่งไม่ยืดตัว ขัดเปิดจุดเชื่อมแต้ม (Spot Weld) และแนวเชื่อมสเตนเลสได้ไวและทนกว่ามาก"
              : "เม็ดทราย Aluminium Oxide บนผ้า X-Weight Poly/Cotton สมดุลระหว่างความทนและความนุ่มนวล ขัดได้ทั้งเหล็ก อะลูมิเนียม ไม้ และพลาสติก",
          },
          {
            title: "รอยต่อเรียบ (Butt Joint) ไม่สะดุดชิ้นงาน",
            desc: "ต่อสายพานมาตรฐานโรงงาน ลดอาการกระตุกที่รอยต่อขณะวิ่งรอบสูงบนลูกกลิ้งหน้าแคบ",
          },
          {
            title: "ตรวจสอบทิศทางลูกศร (ถ้ามี) และความตึงสายพาน",
            desc: "ปรับความตึงแขนลูกกลิ้งให้พอดีไม่ตึงเกินไป เพื่อป้องกันผ้าสายพานฉีกและช่วยระบายความร้อนได้เต็มที่",
          },
        ],
        quickSpecs: isY966
          ? [
              { label: "เม็ดทราย", value: "Zirconia Alumina (Z/A)" },
              { label: "ผ้าสายพาน", value: "Stiff Y-wt Polyester" },
              { label: "ขนาดสายพาน", value: beltDim },
              { label: "งานหลัก", value: "กัดแนวเชื่อมหนัก / SUS" },
            ]
          : [
              { label: "เม็ดทราย", value: "Aluminium Oxide (A/O)" },
              { label: "ผ้าสายพาน", value: "X-wt Poly / Cotton" },
              { label: "ขนาดสายพาน", value: beltDim },
              { label: "ช่วงเบอร์", value: rangeLabel },
            ],
        boxQty: ctx.boxQty || 10,
        cartonQty: ctx.cartonQty || 100,
        layers: [
          {
            title: isY966 ? "1. Self-Sharpening Zirconia Grain" : "1. Precision Aluminium Oxide Grain",
            sub: isY966 ? "เม็ดทรายเซอร์โคเนียคมจัด แตกคมใหม่" : "เม็ดทราย AlOx เกรดเกาหลี",
            shortSvgLabel: isY966 ? "1. เม็ดทราย Zirconia กัดไว" : "1. เม็ดทราย AlOx เกาหลี",
            desc: isY966
              ? "เม็ดทราย Zirconia Alumina กัดเนื้อสเตนเลสและเหล็กกล้าได้เร็ว ลดความร้อนสะสมที่แนวเชื่อม"
              : "เม็ดทราย Aluminium Oxide เคลือบสม่ำเสมอ ใช้งานได้หลากหลายตั้งแต่ขัดหยาบลบรอยถึงขัดเนียน #400",
          },
          {
            title: "2. Full Synthetic Resin Bond",
            sub: "กาวเรซินสังเคราะห์ทนความร้อน",
            shortSvgLabel: "2. กาวเรซินทนความร้อนสูง",
            desc: "ยึดเม็ดทรายแน่นเข้ากับผ้าสายพาน ทนแรงเฉือนและความร้อนจากการเสียดสีรอบสูงบนแขนขัดแคบ",
          },
          {
            title: isY966 ? "3. Heavy Y-Weight Polyester Cloth" : "3. Durable X-Weight Poly/Cotton",
            sub: isY966 ? "ผ้าโพลีเอสเตอร์ Y-wt ไม่ยืดไม่ขาด" : "ผ้า Poly/Cotton X-wt สมดุลสูง",
            shortSvgLabel: isY966 ? "3. ผ้าโพลีฯ Y-wt แข็งแกร่ง" : "3. ผ้า X-wt Poly/Cotton",
            desc: isY966
              ? "ผ้าโพลีเอสเตอร์ Y-Weight แกร่งและทนแรงดึงสูงสุด ไม่ยืดหย่อนเมื่อกดเจียรแนวเชื่อมหนัก"
              : "ผ้า X-Weight Poly/Cotton แข็งแรงแต่ยังให้ตัวตามลูกกลิ้งขนาดเล็กได้ดี ลดโอกาสขาดขอบ",
          },
          {
            title: "4. Precision Smooth Belt Joint",
            sub: "รอยต่อสายพานมาตรฐานโรงงาน",
            shortSvgLabel: "4. รอยต่อเรียบ วิ่งนิ่งไม่สะดุด",
            desc: "เทปต่อสายพานบางและแข็งแรง ช่วยให้สายพานวิ่งนิ่งไม่กระตุกและไม่ทิ้งรอยสะดุดบนชิ้นงาน",
          },
        ],
        gritStages: isY966
          ? [
              {
                id: "heavy",
                range: [40, 60],
                label: "#60",
                shortLabel: "กัดหนักสุด",
                title: "เจียรจุดเชื่อมแต้ม / แนวเชื่อมหนา",
                desc: "กัดเม็ดเชื่อมและแนวเชื่อมสเตนเลส-เหล็กหนาได้อย่างรวดเร็ว",
                badgeClass: "bg-red-600 text-white",
              },
              {
                id: "medium",
                range: [80, 80],
                label: "#80",
                shortLabel: "กัดกลาง",
                title: "ปรับแนวเชื่อมในซอกมุม",
                desc: "ปั่นแนวเชื่อมให้เรียบเสมอผิวเดิมตามมุมกล่องและโครงสร้างโลหะ",
                badgeClass: "bg-amber-600 text-white",
              },
              {
                id: "smooth",
                range: [100, 100],
                label: "#100",
                shortLabel: "แต่งเรียบ",
                title: "ลบรอยหยาบ / แต่งขอบสเตนเลส",
                desc: "เกลี่ยรอยเจียรหยาบให้เนียนพร้อมสำหรับงานตกแต่งขั้นต่อไป",
                badgeClass: "bg-[#0879BD] text-white",
              },
              {
                id: "fine",
                range: [120, 240],
                label: "#120",
                shortLabel: "เก็บผิว",
                title: "เก็บเรียบแนวเชื่อมก่อนขัดซาติน",
                desc: "แต่งแนวเชื่อมในมุมแคบให้เรียบเนียนพร้อมลงใยขัดหรือขัดเงา",
                badgeClass: "bg-emerald-600 text-white",
              },
            ]
          : [
              {
                id: "coarse",
                range: [40, 80],
                label: "#60 – #80",
                shortLabel: "หยาบ",
                title: "กัดแนวเชื่อม / ลบครีบ",
                desc: "ขัดลบรอยเชื่อมในมุมแคบ ลบครีบชิ้นงานปั๊ม และลอกสนิม",
                badgeClass: "bg-red-600 text-white",
              },
              {
                id: "medium",
                range: [100, 150],
                label: "#100 – #150",
                shortLabel: "กลาง",
                title: "ปรับผิวโลหะ / งานไม้",
                desc: "แต่งแนวเชื่อมเรียบ ขัดขอบชิ้นงานเหล็ก อะลูมิเนียม และไม้",
                badgeClass: "bg-amber-600 text-white",
              },
              {
                id: "fine",
                range: [180, 240],
                label: "#180 – #240",
                shortLabel: "ละเอียด",
                title: "ลบรอยเดิม / แต่งผิวสเตนเลส",
                desc: "เกลี่ยผิวโลหะให้เนียนเรียบก่อนพ่นสีหรือขัดลายซาติน",
                badgeClass: "bg-[#0879BD] text-white",
              },
              {
                id: "finish",
                range: [320, 400],
                label: "#320 – #400",
                shortLabel: "เนียนมาก",
                title: "เก็บละเอียดในซอกมุม",
                desc: "ขัดเก็บผิวละเอียดขั้นสุดท้ายในจุดที่เครื่องขัดจานเข้าไม่ถึง",
                badgeClass: "bg-emerald-600 text-white",
              },
            ],
        substrates: [
          { icon: "🔩", title: "สเตนเลส / มุมเชื่อมแคบ", desc: "เข้าซอกกล่อง เฟรม และรอยเชื่อมจุดที่ลูกหมูเข้าไม่ถึง", accent: true },
          { icon: "⚙️", title: "เหล็กกล้า / ตัวถังรถยนต์", desc: "เจียรจุด Spot Weld และแต่งแนวเชื่อมตัวถัง" },
          { icon: "🔧", title: "อะลูมิเนียม / งานหล่อ", desc: "ลบตะเข็บงานหล่อและแต่งขอบชิ้นงาน" },
          { icon: "🪵", title: "งานไม้และเฟอร์นิเจอร์", desc: "ขัดขอบเว้าและซอกเล็กของชิ้นงานไม้" },
          { icon: "🧪", title: "พลาสติก / คอมโพสิต", desc: "ลบครีบขอบฉีดพลาสติกและไฟเบอร์กลาส" },
          { icon: "💨", title: `เครื่องขัดสายพาน ${beltDim}`, desc: "ใช้ได้กับเครื่องขัดสายพานลมและไฟฟ้าทุกยี่ห้อ" },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "แบรนด์ / แหล่งผู้ผลิต", value: `PACO (ประเทศเกาหลีใต้) — รุ่น ${isY966 ? "Y966" : "X201F"}` },
          { label: "ขนาดสายพาน (Size)", value: beltDim },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || (isY966 ? "#60 – #120" : "#60 – #400") },
          { label: "ชนิดเม็ดทราย (Grain)", value: isY966 ? "Zirconia Alumina (เม็ดสีฟ้า-เขียว)" : "Aluminium Oxide (เม็ดสีน้ำตาลแดง)" },
          { label: "วัสดุผ้าสายพาน (Backing)", value: isY966 ? "Stiff Y-Weight Polyester Cloth" : "X-Weight Poly / Cotton Cloth" },
          { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
        ],
        faqs: [
          {
            q: "สายพาน PACO รุ่น X201F กับ Y966 ต่างกันอย่างไร?",
            a: "รุ่น Y966 ใช้เม็ดทราย Zirconia Alumina บนผ้าโพลีเอสเตอร์ Y-Weight แข็งแกร่ง กัดแนวเชื่อมสเตนเลสและเหล็กหนาได้ไวและทนกว่า (มีเบอร์ #60–#120) ส่วนรุ่น X201F ใช้เม็ดทราย Aluminium Oxide บนผ้า X-Weight Poly/Cotton อเนกประสงค์และมีเบอร์ละเอียดให้เลือกกว้างถึง #400 ครับ",
          },
          {
            q: "ขนาด 10×330 มม. และ 20×520 มม. เลือกตามอะไร?",
            a: "เลือกให้ตรงกับขนาดแขนลูกกลิ้งของเครื่องขัดสายพาน (Air Belt Sander / Electric File Sander) ที่ใช้อยู่ โดย 10×330 มม. เด่นเรื่องเข้าซอกแคบมาก ส่วน 20×520 มม. หน้ากว้างกว่าสองเท่าจึงเก็บงานเร็วและอายุสายพานยาวกว่า",
          },
          {
            q: "1 แพ็คบรรจุกี่เส้นและสั่งคละเบอร์ได้หรือไม่?",
            a: `บรรจุมาตรฐาน ${pkg} สามารถกดเพิ่มหลายเบอร์ลงตะกร้าเพื่อขอใบเสนอราคา PDF ได้ทันที`,
          },
        ],
      };
    }

    case "sandpaper-sheet": {
      const isShark = /shark|ตราฉลาม|ขัดไม้/i.test(hay);
      const isTnsa = /tnsa|ขัดแห้ง/i.test(hay);

      if (isShark) {
        return {
          familyId: "sandpaper-sheet",
          groupId: ctx.groupId,
          brandBadge: "TOA SHARK · กระดาษทรายขัดไม้",
          highlightBadge: 'แผ่น 9"×11" · ตารางเทียบเบอร์ #0–#5 ทางการ',
          subtitleNote: "กระดาษทรายขัดไม้ตราปลาฉลาม เม็ดทราย AlOx กระดาษคราฟท์ C-Weight เหนียวไม่ขาดง่าย",
          infographicSrc: "/showcase/sandpaper-sheet-infographic.jpg",
          infographicAlt: `อินโฟกราฟิกกระดาษทรายแผ่น 9x11 นิ้ว ${ctx.title}`,
          infographicCaption: 'อินโฟกราฟิกกระดาษทรายแผ่น 9"×11" (Waterproof / Dry Non-Filling / Wood Kraft)',
          infographicSourceLabel: "สเปกทางการ TOA SHARK (Wood Abrasive)",
          cutawayTitle: "โครงสร้าง 4 ชั้น กระดาษทรายขัดไม้ TOA SHARK",
          cutawaySubtitle: 'ขนาดมาตรฐาน 9"×11" (230×280 มม.) · ระบบเบอร์ไม้ #0 (ละเอียด) ถึง #5 (หยาบ)',
          primaryDimLabel: "ขนาดแผ่น",
          secondaryDimLabel: "เลือกเบอร์กระดาษทรายไม้ (#0 ละเอียด → #5 หยาบ)",
          gritRangeLabel: "#0 (ละเอียด) → #5 (หยาบ)",
          applicationTips: [
            {
              title: "ตารางเทียบเบอร์ตราปลาฉลามกับเบอร์มาตรฐานสากล (P-Grit)",
              desc: "#5 ≈ #80 (หยาบ) · #4 ≈ #100 · #3 ≈ #120 · #2 ≈ #150 · #1 ≈ #180 · #0 ≈ #240 (ละเอียดสุด) — ตัวเลขยิ่งน้อยยิ่งละเอียด!",
            },
            {
              title: "เม็ดทราย AlOx คมทนเฉพาะงานไม้",
              desc: "เม็ดทรายอะลูมิเนียมออกไซด์ออกแบบให้แตกคมใหม่เมื่อขัดเสี้ยนไม้ ไม่ทื่อเร็วเหมือนกระดาษทรายแก้วทั่วไป",
            },
            {
              title: "พับหรือตัดใส่แป้นขัดมือได้ไม่แตกร่อน",
              desc: "กระดาษคราฟท์หนาเกรด C-Weight เหนียวทนแรงดึง ใช้งานได้ดีทั้งขัดมือและเครื่องขัดสั่นสี่เหลี่ยม",
            },
          ],
          quickSpecs: [
            { label: "เม็ดทราย", value: "Aluminium Oxide (A/O)" },
            { label: "กระดาษรอง", value: "C-Weight Kraft Paper" },
            { label: "ขนาดแผ่น", value: '9" × 11" (230×280 มม.)' },
            { label: "ระบบเบอร์", value: "#0 (≈240) → #5 (≈80)" },
          ],
          boxQty: ctx.boxQty || 100,
          cartonQty: ctx.cartonQty || 500,
          layers: [
            {
              title: "1. Open-Structure Wood Coat",
              sub: "การเรียงเม็ดทรายลดขี้เลื่อยอุดตัน",
              shortSvgLabel: "1. โครงสร้างลดฝุ่นไม้อุดตัน",
              desc: "ลดเศษขี้เลื่อยและยางไม้เกาะอุดหน้ากระดาษ ช่วยให้ขัดแผ่นไม้กว้างได้ต่อเนื่อง",
            },
            {
              title: "2. Synthetic Aluminium Oxide",
              sub: "เม็ดทรายสังเคราะห์ AlOx คมสูง",
              shortSvgLabel: "2. เม็ดทราย AlOx ขัดไม้คม",
              desc: "คมกว่ากระดาษทรายทรายธรรมชาติ ขัดเปิดเสี้ยนไม้เนื้อแข็งและไม้อัดได้ไวและเรียบสม่ำเสมอ",
            },
            {
              title: "3. Industrial Glue / Resin Bond",
              sub: "กาวยึดเม็ดทรายทนแรงฉีก",
              shortSvgLabel: "3. กาวยึดเม็ดทรายแน่นหนา",
              desc: "ยึดเม็ดทรายแน่น ไม่ร่วงง่ายเมื่อพับกระดาษขัดตามขอบมุมเฟอร์นิเจอร์",
            },
            {
              title: "4. Heavy C-Weight Kraft Paper",
              sub: "กระดาษคราฟท์หนาเกรด C-wt",
              shortSvgLabel: "4. กระดาษคราฟท์ C-wt เหนียว",
              desc: "กระดาษหลังเหนียวไม่ฉีกขาดง่าย จับกระชับมือและหนีบเข้าเครื่องขัดสั่นแผ่นได้แน่น",
            },
          ],
          gritStages: [
            {
              id: "fine-wood",
              range: [0, 1],
              label: "#0 – #1",
              shortLabel: "ละเอียด",
              title: "เก็บละเอียดก่อนลงแลกเกอร์ (#0≈240, #1≈180)",
              desc: "ขัดลูบผิวไม้และเสี้ยนไม้ให้เนียนละเอียดพร้อมลงแชล็ก แลกเกอร์ หรือยูรีเทน",
              badgeClass: "bg-emerald-600 text-white",
            },
            {
              id: "med-fine",
              range: [2, 2],
              label: "#2",
              shortLabel: "กลางละเอียด",
              title: "ปรับผิวไม้เรียบ (#2 ≈ #150)",
              desc: "ขัดปรับหน้าไม้เฟอร์นิเจอร์ ลบรอยกระดาษทรายเบอร์หยาบก่อนเก็บงานละเอียด",
              badgeClass: "bg-[#0879BD] text-white",
            },
            {
              id: "medium-wood",
              range: [3, 4],
              label: "#3 – #4",
              shortLabel: "กลาง-หยาบ",
              title: "ขัดไม้ดิบ / ลอกสีบาง (#3≈120, #4≈100)",
              desc: "ขัดปรับหน้าไม้ดิบ ไม้แปรรูป และลบรอยไสกบได้อย่างรวดเร็ว",
              badgeClass: "bg-amber-600 text-white",
            },
            {
              id: "coarse-wood",
              range: [5, 5],
              label: "#5",
              shortLabel: "หยาบสุด",
              title: "ขัดเปิดหน้าไม้หยาบ (#5 ≈ #80)",
              desc: "ขัดปรับหน้าไม้หยาบ ไม้เก่า และลอกสีเคลือบหนาบนชิ้นงานไม้",
              badgeClass: "bg-red-600 text-white",
            },
          ],
          substrates: [
            { icon: "🪵", title: "ไม้เนื้อแข็ง / ไม้เนื้ออ่อน", desc: "ขัดหน้าไม้ดิบ เก็บเสี้ยน และเตรียมผิวเฟอร์นิเจอร์", accent: true },
            { icon: "🪑", title: "เฟอร์นิเจอร์และงานบิวท์อิน", desc: "พับขัดขอบบัว คิ้วไม้ และหน้าบานได้สะดวก" },
            { icon: "🎨", title: "งานสีไม้ / แชล็ก / แลกเกอร์", desc: "ใช้ #0–#1 ลูบระหว่างเที่ยวพ่นเพื่อความเนียนเงา" },
            { icon: "🧱", title: "ไม้เทียม / ไม้อัด / MDF", desc: "ปรับรอยต่อและลบคมขอบตัดแผ่นไม้" },
            { icon: "✋", title: "ขัดมือ / แป้นขัดมือ", desc: "กระดาษ C-wt หนากำลังดีจับถนัดไม่บาดมือ" },
            { icon: "📐", title: 'ขนาดมาตรฐาน 9"×11"', desc: "แบ่งตัด 1/2, 1/3 หรือ 1/4 แผ่นใส่เครื่องขัดสั่นได้พอดี" },
          ],
          sizeSpecs,
          holeOptions: undefined,
          specRows: [
            { label: "แบรนด์ / รุ่น", value: "TOA — SHARK (กระดาษทรายขัดไม้ตราปลาฉลาม)" },
            { label: "ขนาดแผ่น (Size)", value: '9" × 11" (230 × 280 มม.)' },
            { label: "ตารางเทียบเบอร์ทางการ", value: "#5 ≈ #80 · #4 ≈ #100 · #3 ≈ #120 · #2 ≈ #150 · #1 ≈ #180 · #0 ≈ #240" },
            { label: "ชนิดเม็ดทราย (Grain)", value: "Aluminium Oxide (A/O) เฉพาะงานขัดแห้ง" },
            { label: "กระดาษรองหลัง (Backing)", value: "กระดาษคราฟท์ C-Weight เหนียวพิเศษ" },
            { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
          ],
          faqs: [
            {
              q: "เบอร์กระดาษทรายขัดไม้ #0 ถึง #5 เทียบกับเบอร์สากล (#80–#240) อย่างไร?",
              a: "ระบบเบอร์กระดาษทรายไม้ตัวเลขยิ่งน้อยยิ่งละเอียดครับ: #5 ≈ #80 (หยาบสุด), #4 ≈ #100, #3 ≈ #120, #2 ≈ #150, #1 ≈ #180 และ #0 ≈ #240 (ละเอียดสุดสำหรับเก็บผิวก่อนทาสี/แลกเกอร์)",
            },
            {
              q: "กระดาษทรายตราปลาฉลามใช้ขัดน้ำได้หรือไม่?",
              a: "ไม่ได้ครับ รุ่นนี้เป็นกระดาษทรายขัดแห้ง (Dry Sanding) สำหรับงานไม้โดยเฉพาะ หากต้องการขัดน้ำแนะนำรุ่นกระดาษทรายน้ำ RMC CP38 ครับ",
            },
            {
              q: "สั่งซื้อคละเบอร์และออกใบเสนอราคาได้ทันทีหรือไม่?",
              a: "ได้ทันทีครับ สามารถเลือกเบอร์ที่ต้องการจากตารางด้านล่างเพิ่มลงตะกร้าแล้วออกใบเสนอราคา PDF ได้ตลอด 24 ชม.",
            },
          ],
        };
      }

      if (isTnsa) {
        return {
          familyId: "sandpaper-sheet",
          groupId: ctx.groupId,
          brandBadge: "TOA · DRY TNSA NON-FILLING",
          highlightBadge: 'ขัดแห้งไม่ติดเนื้อสี · กระดาษลาเท็กซ์ A-wt 9"×11"',
          subtitleNote: "กระดาษทรายขัดแห้งซิลิคอนคาร์ไบด์เคลือบสารกันอุดตัน นุ่มมือ พับไม่แตก",
          infographicSrc: "/showcase/sandpaper-sheet-infographic.jpg",
          infographicAlt: `อินโฟกราฟิกกระดาษทรายขัดแห้ง TOA-TNSA ${ctx.title}`,
          infographicCaption: 'อินโฟกราฟิกกระดาษทรายแผ่น 9"×11" (TOA TNSA Non-Filling Dry Paper)',
          infographicSourceLabel: "สเปกทางการ TOA (TNSA Non-Filling)",
          cutawayTitle: "โครงสร้าง 4 ชั้น กระดาษทรายขัดแห้ง TOA-TNSA",
          cutawaySubtitle: 'เม็ดทราย Silicon Carbide เคลือบ Non-Filling บนกระดาษลาเท็กซ์ A-Weight ยืดหยุ่นสูง',
          primaryDimLabel: "ขนาดแผ่น",
          secondaryDimLabel: "เลือกเบอร์ความหยาบ",
          gritRangeLabel: rangeLabel,
          applicationTips: [
            {
              title: "เคลือบสาร Non-Filling กันฝุ่นสีและผงโป๊วเกาะ",
              desc: "เคาะฝุ่นออกง่าย ไม่เป็นก้อนแข็งขูดชิ้นงาน เหมาะอย่างยิ่งกับการขัดสีโป๊วรถยนต์ สีรองพื้น และสีเฟอร์นิเจอร์",
            },
            {
              title: "กระดาษลาเท็กซ์ A-Weight นิ่มและเหนียว",
              desc: "แนบเข้ากับสันโค้ง คิ้วไม้ และรอยเว้าชิ้นงานได้แนบสนิท พับแล้วไม่หักแตกเป็นรอยขาว",
            },
            {
              title: "เม็ดทราย Silicon Carbide คมไว",
              desc: "ตัดผ่านชั้นสีแลกเกอร์และสีรองพื้นได้เรียบเนียน ไม่ต้องออกแรงกดหนัก",
            },
          ],
          quickSpecs: [
            { label: "เม็ดทราย", value: "Silicon Carbide (SiC)" },
            { label: "เคลือบผิว", value: "Non-Filling (กันอุดตัน)" },
            { label: "กระดาษรอง", value: "A-wt Flexible Latex" },
            { label: "ขนาดแผ่น", value: '9" × 11" (ขัดแห้ง)' },
          ],
          boxQty: ctx.boxQty || 100,
          cartonQty: ctx.cartonQty || 500,
          layers: [
            {
              title: "1. Non-Filling Anti-Clog Coat",
              sub: "สารเคลือบพิเศษไม่ติดเนื้อสี",
              shortSvgLabel: "1. สารเคลือบ Non-Filling",
              desc: "ป้องกันฝุ่นสีรองพื้น แลกเกอร์ และสีโป๊วเกาะอุดตันหน้าทราย ยืดอายุแผ่นได้ยาวนานกว่ากระดาษทรายแห้งทั่วไป",
            },
            {
              title: "2. Sharp Silicon Carbide Grain",
              sub: "เม็ดทรายซิลิคอนคาร์ไบด์คมจัด",
              shortSvgLabel: "2. เม็ดทราย Silicon Carbide",
              desc: "เม็ดทรายคมพิเศษ ตัดผิวสีและเรซินได้เรียบเนียนสม่ำเสมอ ไม่ต้องออกแรงกดมาก",
            },
            {
              title: "3. Flexible Resin Bond",
              sub: "กาวเรซินยืดหยุ่นสูง",
              shortSvgLabel: "3. กาวเรซินยืดหยุ่นไม่แตก",
              desc: "ยึดเม็ดทรายแน่นแต่ยังคงความนุ่มของแผ่น พับตามซอกมุมได้โดยเม็ดทรายไม่ร่วง",
            },
            {
              title: "4. A-Weight Anti-Slip Latex Paper",
              sub: "กระดาษลาเท็กซ์ A-wt กันลื่น",
              shortSvgLabel: "4. กระดาษลาเท็กซ์ A-wt นุ่ม",
              desc: "กระดาษผสมลาเท็กซ์บางนุ่มและเหนียว จับขัดมือไม่ลื่นมือและเข้าโค้งได้ดีเยี่ยม",
            },
          ],
          gritStages: [
            {
              id: "coarse",
              range: [100, 150],
              label: "#100 – #150",
              shortLabel: "หยาบ-กลาง",
              title: "ขัดสีโป๊ว / ปรับผิวไม้",
              desc: "ขัดแต่งแนวสีโป๊วและปรับหน้าไม้ก่อนพ่นสีรองพื้น",
              badgeClass: "bg-red-600 text-white",
            },
            {
              id: "medium",
              range: [180, 240],
              label: "#180 – #240",
              shortLabel: "กลาง",
              title: "ขัดสีรองพื้น / ลบเสี้ยนไม้",
              desc: "ขัดปรับสีรองพื้นและเสี้ยนไม้ให้เรียบก่อนลงสีจริง",
              badgeClass: "bg-amber-600 text-white",
            },
            {
              id: "fine",
              range: [280, 400],
              label: "#280 – #400",
              shortLabel: "ละเอียด",
              title: "ลูบสีระหว่างเที่ยวพ่น",
              desc: "ขัดลูบสีรองพื้น แลกเกอร์ และยูรีเทนให้เรียบสนิทไร้เม็ดฝุ่น",
              badgeClass: "bg-[#0879BD] text-white",
            },
            {
              id: "finish",
              range: [500, 1000],
              label: "#500 – #1000",
              shortLabel: "เนียนมาก",
              title: "เก็บละเอียดก่อนพ่นเคลียร์",
              desc: "ขัดเก็บผิวละเอียดขั้นสุดท้ายในระบบงานสีแห้งและงานเฟอร์นิเจอร์ไฮกลอส",
              badgeClass: "bg-emerald-600 text-white",
            },
          ],
          substrates: [
            { icon: "🪑", title: "สีเฟอร์นิเจอร์ / แลกเกอร์", desc: "ลูบสีระหว่างเที่ยวพ่น ฝุ่นไม่เกาะเป็นเม็ด", accent: true },
            { icon: "🚗", title: "สีโป๊ว / สีรองพื้นรถยนต์", desc: "ขัดแห้งระบบงานสีอู่ซ่อมตัวถังได้ลื่นไหล" },
            { icon: "🪵", title: "งานไม้และบิวท์อิน", desc: "กระดาษ A-wt อ่อนตัวรับคิ้วบัวและขอบโค้ง" },
            { icon: "🧪", title: "พลาสติก / เรซิน / ไฟเบอร์", desc: "เม็ด SiC คม ตัดผิวพลาสติกเนียนไม่เป็นขุย" },
            { icon: "✋", title: "ขัดมือ (Anti-Slip)", desc: "กระดาษลาเท็กซ์ด้านหลังกันลื่น จับกระชับมือ" },
            { icon: "📐", title: 'ขนาดมาตรฐาน 9"×11"', desc: "ตัดแบ่งใช้งานกับแป้นขัดมือหรือเครื่องขัดสั่นได้พอดี" },
          ],
          sizeSpecs,
          holeOptions: undefined,
          specRows: [
            { label: "แบรนด์ / รุ่น", value: "TOA — รุ่น TNSA (Dry Sanding Non-Filling Paper)" },
            { label: "ขนาดแผ่น (Size)", value: '9" × 11" (230 × 280 มม.)' },
            { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#100 – #1000" },
            { label: "ชนิดเม็ดทราย (Grain)", value: "Silicon Carbide (SiC)" },
            { label: "การเคลือบพิเศษ", value: "Non-Filling Anti-Clog Coating (ไม่ติดเนื้อสี)" },
            { label: "กระดาษรองหลัง (Backing)", value: "A-Weight Anti-Slip Latex Paper (เหนียวนุ่ม)" },
            { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
          ],
          faqs: [
            {
              q: "กระดาษทรายขัดแห้ง TOA-TNSA ต่างจากกระดาษทรายน้ำอย่างไร?",
              a: "TNSA เคลือบสาร Non-Filling สำหรับขัดแห้งโดยเฉพาะ ช่วยให้ขัดสีโป๊ว แลกเกอร์ และงานไม้ได้โดยไม่ต้องใช้น้ำ ฝุ่นสีไม่เกาะตันแผ่นและมองเห็นรอยขัดได้ทันที ส่วนกระดาษทรายน้ำ (CP38) จะเน้นขัดเปียกเพื่อลดฝุ่นและเก็บผิวละเอียดถึง #5000 ครับ",
            },
            {
              q: "สามารถพับขัดตามร่องไม้โดยไม่แตกได้หรือไม่?",
              a: "ได้ครับ เพราะใช้กระดาษลาเท็กซ์ A-Weight ที่นุ่มและยืดหยุ่นสูง พับเข้าร่องมุมได้โดยไม่หักเป็นเส้นหรือทำให้เม็ดทรายร่วง",
            },
            {
              q: "สามารถสั่งซื้อคละเบอร์ในใบเสนอราคาเดียวได้หรือไม่?",
              a: "ได้ทันทีครับ สามารถเลือกเบอร์ที่ต้องการจากตารางด้านล่างเพิ่มลงตะกร้าแล้วออกใบเสนอราคา PDF ได้ตลอด 24 ชม.",
            },
          ],
        };
      }

      // Default sandpaper-sheet: RMC CP38 Waterproof Wet & Dry SiC (#240 - #5000)
      return {
        familyId: "sandpaper-sheet",
        groupId: ctx.groupId,
        brandBadge: "RMC · WATERPROOF CP38",
        highlightBadge: 'กระดาษทรายน้ำ SiC · ละเอียดสูงสุดถึง #5000',
        subtitleNote: 'กระดาษทรายน้ำแผ่น 9"×11" ขัดได้ทั้งเปียกและแห้ง กระดาษลาเท็กซ์ C-wt กันน้ำไม่เปื่อยยุ่ย',
        infographicSrc: "/showcase/sandpaper-sheet-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกกระดาษทรายน้ำ RMC CP38 ${ctx.title}`,
        infographicCaption: 'อินโฟกราฟิกกระดาษทรายน้ำ RMC CP38 (Waterproof SiC · #240–#5000)',
        infographicSourceLabel: "สเปกเชิงเทคนิค RMC CP38 Waterproof",
        cutawayTitle: "โครงสร้าง 4 ชั้น กระดาษทรายน้ำ RMC CP38",
        cutawaySubtitle: 'เม็ดทราย Silicon Carbide กันน้ำ 100% บนกระดาษลาเท็กซ์ C-Weight 9"×11"',
        primaryDimLabel: "ขนาดแผ่น",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: "แช่น้ำ 3–5 นาทีก่อนขัดเพื่อความนุ่มสูงสุด",
            desc: "การแช่น้ำช่วยให้กระดาษลาเท็กซ์ C-Weight นิ่มแนบชิ้นงาน และน้ำยังช่วยชะล้างผงขัดป้องกันรอยขีดข่วนลึก",
          },
          {
            title: "เบอร์ละเอียดพิเศษ #2000–#5000 สำหรับขัดเงากระจก",
            desc: "เหมาะมากสำหรับลบรอยส้มเคลียร์โค้ท ขัดโคมไฟหน้า เรซิน เครื่องประดับ และงานโลหะก่อนลงครีมขัดเงา",
          },
          {
            title: "เม็ดทราย Silicon Carbide คมระดับไมครอน",
            desc: "คัดขนาดเม็ดทรายสม่ำเสมอไม่ปนเม็ดใหญ่ ลดความเสี่ยงรอยเส้นแปลกปลอมบนผิวสีเงา",
          },
        ],
        quickSpecs: [
          { label: "เม็ดทราย", value: "Silicon Carbide (SiC)" },
          { label: "กระดาษรอง", value: "C-wt Waterproof Latex" },
          { label: "ขนาดแผ่น", value: '9" × 11" (230×280 มม.)' },
          { label: "ระบบใช้งาน", value: "ขัดน้ำ & ขัดแห้ง (#240–#5000)" },
        ],
        boxQty: ctx.boxQty || 100,
        cartonQty: ctx.cartonQty || 500,
        layers: [
          {
            title: "1. Electro-Coated Silicon Carbide",
            sub: "เม็ดทราย SiC คัดไซซ์ละเอียดพิเศษ",
            shortSvgLabel: "1. เม็ดทราย SiC คัดเกรดแม่นยำ",
            desc: "เม็ดทรายซิลิคอนคาร์ไบด์ความคมสูงตั้งตรงด้วยไฟฟ้าสถิต ให้รอยขัดสม่ำเสมอตั้งแต่ #240 ถึง #5000",
          },
          {
            title: "2. Waterproof Synthetic Resin",
            sub: "กาวเรซินสังเคราะห์กันน้ำ 100%",
            shortSvgLabel: "2. กาวเรซินกันน้ำไม่หลุดร่อน",
            desc: "ยึดเม็ดทรายแน่นแม้แช่น้ำเป็นเวลานาน ไม่เปื่อยยุ่ยและไม่หลุดร่อนขณะขัดเปียก",
          },
          {
            title: "3. C-Weight Waterproof Latex Paper",
            sub: "กระดาษลาเท็กซ์ C-wt กันน้ำเหนียวนุ่ม",
            shortSvgLabel: "3. กระดาษลาเท็กซ์ C-wt กันน้ำ",
            desc: "แผ่นหลังกระดาษผสมลาเท็กซ์กันน้ำ โค้งรับส่วนเว้าชิ้นงานได้ดี ไม่ม้วนงอหรือฉีกขาดง่าย",
          },
          {
            title: "4. Non-Slip Back Print",
            sub: "ด้านหลังพิมพ์เบอร์ชัด กันลื่นมือ",
            shortSvgLabel: "4. พิมพ์เบอร์ชัดเจน ไม่ลื่นมือ",
            desc: "พิมพ์รหัสเบอร์คมชัดด้านหลังแผ่น ช่วยแยกเบอร์ #1000–#5000 ได้ง่ายแม้เปียกน้ำ",
          },
        ],
        gritStages: [
          {
            id: "fine",
            range: [240, 400],
            label: "#240 – #400",
            shortLabel: "เตรียมผิว",
            title: "ขัดสีรองพื้น / ปรับผิวเรียบ",
            desc: "ขัดน้ำปรับผิวสีรองพื้น สีโป๊วละเอียด และชิ้นงานโลหะ-พลาสติก",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "extra-fine",
            range: [500, 1000],
            label: "#500 – #1000",
            shortLabel: "ละเอียด",
            title: "ขัดเตรียมพ่นสีจริง / โคมไฟ",
            desc: "ลูบปรับผิวสีพื้นก่อนพ่นสีจริง และขัดเปิดผิวโคมไฟหน้ารถยนต์",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "micro",
            range: [1200, 2000],
            label: "#1200 – #2000",
            shortLabel: "ลบรอยส้ม",
            title: "ขัดน้ำลบรอยส้มเคลียร์โค้ท",
            desc: "ขัดปรับผิวแลกเกอร์และเคลียร์โค้ทให้เรียบสนิท เตรียมเข้าสู่ขั้นตอนขัดยาเงา",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "mirror",
            range: [2500, 5000],
            label: "#2500 – #5000",
            shortLabel: "ระดับกระจก",
            title: "ขัดเงาละเอียดพิเศษ Mirror Pre-Polish",
            desc: "ขัดเก็บผิวระดับไมครอนบนเคลียร์โค้ท โมลด์ แม่พิมพ์ อะคริลิก และเรซิน ก่อนปัดเงากระจก",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "🚗", title: "สีรถยนต์ / เคลียร์โค้ท", desc: "ขัดน้ำลบรอยส้มและเตรียมขัดเงา (#1200–#5000)", accent: true },
          { icon: "💡", title: "โคมไฟหน้า / อะคริลิก / เรซิน", desc: "ฟื้นฟูความใสและเก็บผิวงานหล่อเรซินใส" },
          { icon: "⚙️", title: "โลหะ / แม่พิมพ์ / สเตนเลส", desc: "ขัดละเอียดแม่พิมพ์โลหะและเตรียมปัดเงา" },
          { icon: "🪵", title: "งานสีเฟอร์นิเจอร์ไฮกลอส", desc: "ขัดน้ำลูบชั้นแลกเกอร์เงาให้เรียบดุจกระจก" },
          { icon: "💧", title: "ขัดน้ำไร้ฝุ่นฟุ้งกระจาย", desc: "กระดาษลาเท็กซ์กันน้ำ ไม่เปื่อยยุ่ยระหว่างใช้งาน" },
          { icon: "📐", title: 'ขนาดมาตรฐาน 9"×11"', desc: "ครบ 15 เบอร์ตั้งแต่ #240 จนถึง #5000" },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "แบรนด์ / รุ่น", value: "RMC — รุ่น CP38 (Waterproof Wet & Dry Silicon Carbide)" },
          { label: "ขนาดแผ่น (Size)", value: '9" × 11" (230 × 280 มม.)' },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#240 – #5000" },
          { label: "ชนิดเม็ดทราย (Grain)", value: "Electro-Coated Silicon Carbide (SiC)" },
          { label: "กระดาษรองหลัง (Backing)", value: "C-Weight Waterproof Latex Paper" },
          { label: "ระบบการใช้งาน", value: "ขัดเปียก (Wet) และขัดแห้ง (Dry)" },
          { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
        ],
        faqs: [
          {
            q: "กระดาษทรายน้ำ RMC CP38 เบอร์ #2500 ถึง #5000 ใช้กับงานอะไร?",
            a: "เบอร์ระดับไมโคร #2500–#5000 ใช้สำหรับขัดน้ำเก็บผิวละเอียดสูงสุด เช่น ลบรอยส้มบนแลกเกอร์รถยนต์, ขัดใสโคมไฟ/อะคริลิก/เรซิน และเตรียมผิวแม่พิมพ์โลหะก่อนลงยาขัดเงากระจก ทำให้ประหยัดเวลาปัดเงาได้มากครับ",
          },
          {
            q: "ควรแช่น้ำก่อนใช้งานนานแค่ไหน?",
            a: "แนะนำแช่ในน้ำสะอาดประมาณ 3–5 นาทีก่อนขัด เพื่อให้กระดาษลาเท็กซ์นุ่มและแนบไปกับพื้นผิวชิ้นงานได้ดีที่สุดครับ",
          },
          {
            q: "สามารถสั่งซื้อหลายเบอร์พร้อมกันในใบเสนอราคาเดียวได้หรือไม่?",
            a: "ได้ทันทีครับ กดเลือกเบอร์ที่ต้องการจากตารางด้านล่างเพิ่มลงตะกร้าแล้วออกใบเสนอราคา PDF ได้ทันที",
          },
        ],
      };
    }

    case "mt-cc41p-psa": {
      return {
        familyId: "mt-cc41p-psa",
        groupId: ctx.groupId,
        brandBadge: "MT · CC41P WATERPROOF PSA",
        highlightBadge: "ซิลิคอนคาร์ไบด์กันน้ำ · หลังกาว PSA แท่นขัดจาน",
        subtitleNote: 'กระดาษทรายกลมหลังกาวกันน้ำ 10" / 12" สำหรับแท่นขัดจาน งานโลหะวิทยา และงานขัดระนาบ',
        infographicSrc: "/showcase/psa-cc41p-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกกระดาษทรายกลมหลังกาวกันน้ำ CC41P ${ctx.title}`,
        infographicCaption: 'อินโฟกราฟิก CC41P Waterproof SiC PSA Disc (10" & 12" · Wet & Dry)',
        infographicSourceLabel: "สเปกเชิงเทคนิค MT CC41P Waterproof PSA",
        cutawayTitle: "โครงสร้าง 4 ชั้น กระดาษทรายกลมหลังกาวกันน้ำ CC41P",
        cutawaySubtitle: "เม็ดทราย Electro-Coated SiC + กระดาษกันน้ำ C-wt + กาว PSA เต็มแผ่น",
        primaryDimLabel: "ขนาดจานขัด (เส้นผ่านศูนย์กลาง)",
        secondaryDimLabel: "เลือกเบอร์ความหยาบ",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: "เหมาะสำหรับแท่นขัดจาน (Disc Grinder / Metallography)",
            desc: 'ขนาดใหญ่ 10" (250 มม.) และ 12" (300 มม.) หลังกาว PSA แปะแนบบนจานอะลูมิเนียม/เหล็กเรียบสนิท ให้ความเรียบระนาบสูงมาก',
          },
          {
            title: "ใช้งานร่วมกับระบบหล่อน้ำได้ 100%",
            desc: "กาวเรซินและกระดาษ C-wt กันน้ำ ช่วยให้ขัดเปียกลดความร้อนบนชิ้นงานเหล็ก แม่พิมพ์ แก้ว และเซรามิกได้ไม่เปื่อย",
          },
          {
            title: "ทำความสะอาดจานแท่นก่อนแปะแผ่นใหม่",
            desc: "เช็ดน้ำและคราบกาวเดิมบนจานแท่นขัดให้แห้งสะอาดก่อนลอกฟิล์มแปะแผ่น CC41P จะยึดติดแน่นไม่หลุดระหว่างหมุน",
          },
        ],
        quickSpecs: [
          { label: "เม็ดทราย", value: "Electro-Coated SiC" },
          { label: "กระดาษรอง", value: "C-wt Waterproof Paper" },
          { label: "แผ่นหลัง", value: "หลังกาว PSA เต็มแผ่น" },
          { label: "การใช้งาน", value: "ขัดเปียก & แห้ง (Wet/Dry)" },
        ],
        boxQty: ctx.boxQty || 100,
        cartonQty: ctx.cartonQty || 500,
        layers: [
          {
            title: "1. Electro-Coated Silicon Carbide",
            sub: "เม็ดทราย SiC ตั้งคมด้วยไฟฟ้าสถิต",
            shortSvgLabel: "1. เม็ดทราย SiC คมสม่ำเสมอ",
            desc: "เม็ดทรายซิลิคอนคาร์ไบด์ความแข็งสูง ตัดผิวเหล็ก โลหะวิทยา แก้ว หิน และพลาสติกได้คมเรียบสม่ำเสมอ",
          },
          {
            title: "2. Waterproof Resin Bond",
            sub: "กาวเรซินกันน้ำ 2 ชั้น",
            shortSvgLabel: "2. กาวเรซินกันน้ำทนรอบหมุน",
            desc: "ยึดเม็ดทรายแน่นหนา ทนน้ำและน้ำยาหล่อเย็นในเครื่องขัดจานความเร็วสูง",
          },
          {
            title: "3. C-Weight Waterproof Paper",
            sub: "กระดาษกันน้ำ C-wt เรียบแน่น",
            shortSvgLabel: "3. กระดาษกันน้ำ C-wt เรียบ",
            desc: "กระดาษกันน้ำความหนาเสมอกันทั้งแผ่น ช่วยรักษาความเรียบระนาบของชิ้นงานทดสอบและงานแม่พิมพ์",
          },
          {
            title: "4. Full-Face PSA Adhesive + Liner",
            sub: "กาว PSA เต็มแผ่นพร้อมกระดาษลอก",
            shortSvgLabel: "4. กาว PSA แปะจานแน่นสนิท",
            desc: "ชั้นกาว PSA เหนียวสม่ำเสมอ ลอกแผ่นรองแล้วแปะลงจานแท่นขัดได้ทันที ไม่เกิดฟองอากาศหรือขยับตัว",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [100, 180],
            label: "#100 – #180",
            shortLabel: "ปรับระนาบ",
            title: "ขัดปรับหน้าเรียบ / เปิดผิว",
            desc: "ปรับระนาบชิ้นงานโลหะ ชิ้นงานตัดเตรียมตัวอย่าง และลบครีบหยาบ",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [240, 400],
            label: "#240 – #400",
            shortLabel: "กลาง",
            title: "ลบรอยหยาบ / แต่งระนาบ",
            desc: "ลบรอยจากเบอร์หยาบ เตรียมผิวชิ้นงานโลหะ แม่พิมพ์ และแก้วให้เรียบเสมอกัน",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [600, 1000],
            label: "#600 – #1000",
            shortLabel: "ละเอียด",
            title: "ขัดละเอียด / เตรียมตรวจผิว",
            desc: "ขัดเปียกเก็บผิวละเอียดสำหรับงานห้องปฏิบัติการโลหะวิทยาและงานชิ้นส่วนความแม่นยำสูง",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "ultra",
            range: [1200, 2500],
            label: "#1200 – #2000",
            shortLabel: "ละเอียดมาก",
            title: "ขัดเนียนก่อนปัดเงากระจก",
            desc: "เก็บผิวระดับไมครอนก่อนเข้าขั้นตอนปัดเงาผ้าสักหลาดหรือผงเพชร",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "🔬", title: "งานโลหะวิทยา / ห้องแล็บ", desc: "ขัดเตรียมชิ้นงานทดสอบโลหะ (Metallography) บนจานขัดน้ำ", accent: true },
          { icon: "⚙️", title: "เหล็ก / แม่พิมพ์ / อะไหล่", desc: "ปรับระนาบชิ้นงานเหล็ก สเตนเลส และอะลูมิเนียม" },
          { icon: "🪟", title: "กระจก / เซรามิก / หิน", desc: "เม็ด SiC คมและกันน้ำ เหมาะกับวัสดุแข็งเปราะ" },
          { icon: "🪵", title: "งานไม้และพลาสติก", desc: "ขัดแต่งหน้าเรียบบนแท่นขัดจาน 10\" และ 12\"" },
          { icon: "💧", title: "ระบบขัดเปียก (Wet Grinding)", desc: "ลดความร้อนและฝุ่นโลหะขณะขัดต่อเนื่อง" },
          { icon: "🧲", title: "หลังกาว PSA เต็มแผ่น", desc: "ติดเรียบสนิทกับจานขัดโดยไม่มีชั้นยุบตัว" },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "แบรนด์ / รุ่น", value: "MT — รุ่น CC41P (Waterproof Silicon Carbide PSA Disc)" },
          { label: "ขนาดในกลุ่มนี้", value: ctx.sizeListText || '10" / 12"' },
          { label: "ช่วงเบอร์เม็ดทราย", value: ctx.gritListText || "#100 – #2000" },
          { label: "ชนิดเม็ดทราย (Grain)", value: "Electro-Coated Silicon Carbide (SiC)" },
          { label: "วัสดุรองหลัง (Backing)", value: "C-Weight Waterproof Paper + หลังกาว PSA (Self-Adhesive)" },
          { label: "ระบบการใช้งาน", value: "ขัดเปียก (Wet) และขัดแห้ง (Dry) บนแท่นขัดจาน" },
          { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
        ],
        faqs: [
          {
            q: "กระดาษทรายกลมหลังกาว CC41P ใช้กับเครื่องแบบไหน?",
            a: "ใช้แปะลงบนจานของแท่นขัดจานขนาด 10 นิ้ว (250 มม.) หรือ 12 นิ้ว (300 มม.) รวมถึงเครื่องขัดตัวอย่างโลหะวิทยาแบบหล่อน้ำ (Metallographic Grinder/Polisher) ครับ",
          },
          {
            q: "เวลาขัดเปียกกาว PSA จะหลุดหรือไม่?",
            a: "หากเช็ดหน้าจานให้แห้งและสะอาดก่อนแปะแผ่นใหม่ กาว PSA กันน้ำจะยึดติดแน่นตลอดการขัดเปียก และสามารถลอกออกเปลี่ยนเบอร์ใหม่ได้เมื่อใช้งานเสร็จครับ",
          },
          {
            q: "บรรจุกล่องละกี่แผ่นและออกใบเสนอราคาได้ไหม?",
            a: `บรรจุมาตรฐาน ${pkg} สามารถเลือกเบอร์ที่ต้องการใส่ตะกร้าแล้วออกใบเสนอราคา PDF ได้ทันที`,
          },
        ],
      };
    }

    case "pva-spongy-disc": {
      return {
        familyId: "pva-spongy-disc",
        groupId: ctx.groupId,
        brandBadge: "PVA SPONGY · GLASS POLISH",
        highlightBadge: "ฟองน้ำ PVA ยืดหยุ่น · ขัดขอบกระจกไม่บิ่นไม่ร้อน",
        subtitleNote: 'ใบขัดกระจก PVA Spongy Disc 4" (100×10×16 มม.) โครงสร้างรูพรุนระบายความร้อนดีเยี่ยม',
        infographicSrc: "/showcase/pva-spongy-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกใบขัดกระจก PVA Spongy Disc ${ctx.title}`,
        infographicCaption: 'อินโฟกราฟิก PVA Spongy Disc 4" (Porous Elastic Resin Matrix · Glass Edge Polishing)',
        infographicSourceLabel: "สเปกเชิงเทคนิค PVA Spongy Abrasive",
        cutawayTitle: "โครงสร้าง 4 ชั้น ใบขัดกระจก PVA Spongy Disc",
        cutawaySubtitle: 'โครงสร้างฟองน้ำเรซิน PVA รูพรุนยืดหยุ่น · ลดความร้อนและแรงกระแทกบนขอบกระจก',
        primaryDimLabel: "ขนาดใบขัด",
        secondaryDimLabel: "เลือกเบอร์ความละเอียด",
        gritRangeLabel: rangeLabel,
        applicationTips: [
          {
            title: "ลดการบิ่นและการแตกร้าวของขอบกระจก",
            desc: "เนื้อฟองน้ำเรซิน PVA มีความยืดหยุ่นดูดซับแรงสั่นสะเทือนขณะขัดลบคมและเจียรเงาขอบกระจก จึงไม่กระเทือนเนื้อกระจกเหมือนหินเจียรแข็ง",
          },
          {
            title: "ใช้หล่อน้ำช่วยเพิ่มความเงาและลดความร้อน",
            desc: "รูพรุนของฟองน้ำ PVA กักเก็บน้ำและชะล้างผงแก้วได้ดี ป้องกันความร้อนสะสมที่ทำให้กระจกร้าว",
          },
          {
            title: "ไล่ระดับ 3 ขั้น: #220 → #400 → #600",
            desc: "เริ่มจาก #220 ลบคม/ปรับขอบกระจก ต่อด้วย #400 เกลี่ยเนียนใส และจบด้วย #600 เพื่อผิวขอบกระจกเนียนกึ่งใสก่อนปัดเงา",
          },
        ],
        quickSpecs: [
          { label: "โครงสร้าง", value: "Porous Elastic PVA Matrix" },
          { label: "ขนาดใบ", value: '4" (100 × 10 × 16 มม.)' },
          { label: "ระบบใช้งาน", value: "ขัดน้ำ & แห้ง (Low-Heat)" },
          { label: "ความเร็วสูงสุด", value: "2,700 m/min" },
        ],
        boxQty: ctx.boxQty || 10,
        cartonQty: ctx.cartonQty || 100,
        layers: [
          {
            title: "1. Fine Abrasive Embedded in PVA",
            sub: "เม็ดทรายละเอียดฝังทั่วเนื้อฟองน้ำ",
            shortSvgLabel: "1. เม็ดทรายละเอียดทั่วเนื้อ PVA",
            desc: "เม็ดทรายคุณภาพสูงกระจายสม่ำเสมอทั่วเนื้อใบ ให้รอยขัดขอบกระจกและหินที่เนียนละเอียดไม่เกิดรอยลึก",
          },
          {
            title: "2. Micro-Porous Elastic PVA Matrix",
            sub: "โครงสร้างรูพรุน PVA ยืดหยุ่น",
            shortSvgLabel: "2. โครงสร้างรูพรุน PVA ยืดหยุ่น",
            desc: "เนื้อโพลีไวนิลแอลกอฮอล์ (PVA) มีรูพรุนละเอียดช่วยระบายความร้อน อุ้มน้ำหล่อเย็น และดูดซับแรงกระแทก",
          },
          {
            title: "3. Low-Heat Cushion Bond",
            sub: "เรซินนุ่มลดอาการสะท้านมือ",
            shortSvgLabel: "3. เรซินยืดหยุ่นกันขอบบิ่น",
            desc: "ลดแรงสั่นสะเทือนขณะขัดขอบกระจกแผ่นบาง ช่วยให้แนวลบมุมเรียบตรงและไม่บิ่นเป็นฟันปลา",
          },
          {
            title: "4. Reinforced 4\" Fiberglass Back",
            sub: "แผ่นรอง 4\" รูกลาง 16 มม.",
            shortSvgLabel: "4. แผ่นรอง 4\" (100×16 มม.)",
            desc: "แผ่นรองหลังเสริมความแข็งแรง รูกลาง 16 มม. ใส่เครื่องเจียรลูกหมู 4 นิ้วหรือเครื่องขัดปรับรอบได้ทันที",
          },
        ],
        gritStages: [
          {
            id: "bevel",
            range: [180, 260],
            label: "#220",
            shortLabel: "ลบคม/ปรับขอบ",
            title: "ลบคมกระจก / ปรับแนวขอบเรียบ",
            desc: "ลบรอยตัดกระจก ลบมุมคม และปรับความเรียบของขอบกระจกหรือหินอ่อน",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "smooth",
            range: [320, 480],
            label: "#400",
            shortLabel: "เกลี่ยเนียน",
            title: "เกลี่ยผิวขอบกระจกให้เนียนใส",
            desc: "ลบรอยฝ้าจากเบอร์ #220 ทำให้ขอบกระจกเริ่มโปร่งเนียนและสัมผัสลื่นมือ",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "polish",
            range: [500, 1000],
            label: "#600",
            shortLabel: "เก็บเงา",
            title: "ขัดขอบกระจกกึ่งเงา / เตรียมปัดเงาใส",
            desc: "เก็บความละเอียดขั้นสุดท้ายบนขอบกระจก สเตนเลส และหินแกรนิตก่อนปัดเงากระจก",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "🪟", title: "กระจกแผ่น / กระจกเงา", desc: "ขัดลบคม เจียรปลี และแต่งขอบกระจกไม่บิ่น", accent: true },
          { icon: "🪨", title: "หินอ่อน / แกรนิต / เซรามิก", desc: "ลบคมขอบกระเบื้องและหินตกแต่งให้เนียนสวย" },
          { icon: "✨", title: "สเตนเลส / อะลูมิเนียม", desc: "ขัดเก็บผิวละเอียดแบบเย็นไม่ทำให้โลหะไหม้สี" },
          { icon: "💧", title: "ใช้งานร่วมกับน้ำหล่อเย็น", desc: "รูพรุน PVA อุ้มน้ำได้ดี ลดฝุ่นและป้องกันกระจกร้อนร้าว" },
          { icon: "🔧", title: "เครื่องเจียร 4\" ปรับรอบ", desc: "ขนาด 100×10×16 มม. แนะนำใช้รอบต่ำ-ปานกลาง" },
          { icon: "🛡️", title: "ยืดหยุ่นลดรอยสะท้าน", desc: "เนื้อนุ่มกว่าหินเจียรแข็ง ควบคุมงานละเอียดได้ง่าย" },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "ประเภทสินค้า", value: "ใบขัดกระจก PVA Spongy Disc (Elastic Porous Wheel)" },
          { label: "ขนาดใบขัด (Size)", value: '4 นิ้ว (100 × 10 × 16 มม.)' },
          { label: "เบอร์ความละเอียด", value: ctx.gritListText || "#220, #400, #600" },
          { label: "โครงสร้างวัสดุ", value: "Porous Elastic PVA Sponge Resin Matrix + Fine Abrasive" },
          { label: "ความเร็วสูงสุด (Max Speed)", value: "2,700 m/min (แนะนำใช้เครื่องปรับรอบความเร็วต่ำ–กลาง)" },
          { label: "ระบบการใช้งาน", value: "ขัดน้ำ (Wet แนะนำสำหรับกระจก) และขัดแห้ง" },
          { label: "ขนาดบรรจุมาตรฐาน", value: pkg },
        ],
        faqs: [
          {
            q: "ใบขัดกระจก PVA ใช้กับเครื่องเจียรลูกหมู 4 นิ้วทั่วไปได้ไหม?",
            a: "ใส่แกน 16 มม. ของเครื่องเจียร 4 นิ้วได้พอดีครับ แต่แนะนำอย่างยิ่งให้ใช้กับเครื่องเจียรแบบปรับรอบได้ (ความเร็วต่ำ-กลาง) เพื่อคุมความร้อนและได้ขอบกระจกที่เนียนไม่บิ่นครับ",
          },
          {
            q: "ควรเลือกใช้เบอร์ #220, #400 หรือ #600 ดี?",
            a: "หากเพิ่งตัดกระจกและต้องการลบคม/ปรับขอบให้เริ่มที่ #220, จากนั้นไล่ด้วย #400 เพื่อลดความฝ้า และเก็บงานเนียนใสด้วย #600 ครับ",
          },
          {
            q: "จำเป็นต้องใช้น้ำร่วมด้วยไหมเวลาขัดกระจก?",
            a: "แนะนำให้พรมน้ำหรือใช้น้ำหล่อเลี้ยงขณะขัดครับ เพราะรูพรุนของฟองน้ำ PVA จะอุ้มน้ำช่วยลดฝุ่นแก้ว ลดความร้อน และได้ขอบกระจกที่ใสเนียนกว่าขัดแห้งมาก",
          },
        ],
      };
    }

    case "strip-wool-specialty": {
      const isWool = /ขนแกะ|wool|felt|สักหลาด.*4/i.test(hay);
      if (isWool) {
        return {
          familyId: "strip-wool-specialty",
          groupId: ctx.groupId,
          brandBadge: "JNAC · WOOL FELT 4\"",
          highlightBadge: "จานขัดขนแกะอัดแน่น · ขัดเงากระจก Mirror Finish",
          subtitleNote: 'จานขัดเงาขนแกะผ้าสักหลาด 4" (100×16 มม.) ใช้คู่ยาขัดไขปลาวาฬหรือครีมขัดเงาโลหะ',
          infographicSrc: "/showcase/strip-wool-specialty-infographic.jpg",
          infographicAlt: `อินโฟกราฟิกจานขัดเงาขนแกะ 4 นิ้ว ${ctx.title}`,
          infographicCaption: 'อินโฟกราฟิกจานขัดเงาขนแกะ Wool Felt 4" & Clean-Strip Specialty Discs',
          infographicSourceLabel: "สเปกมาตรฐาน JNAC Finishing",
          cutawayTitle: "โครงสร้างจานขัดเงาขนแกะ (Compressed Wool Felt 4\")",
          cutawaySubtitle: "ขนแกะธรรมชาติอัดแน่น ยึดบนแผ่นหลังไฟเบอร์กลาส รูกลาง 16 มม.",
          primaryDimLabel: "ขนาดจานขัดเงา",
          secondaryDimLabel: "รุ่นสินค้า",
          gritRangeLabel: "Mirror Polish",
          applicationTips: [
            {
              title: "ใช้คู่กับยาขัดเงา (ไขปลาวาฬ / ครีมขัดโลหะ)",
              desc: "แตะยาขัดเงาลงบนหน้าจานขนแกะขณะหมุนรอบต่ำก่อนนำไปปัดบนสเตนเลส อะลูมิเนียม หรือกระจก เพื่อขึ้นเงากระจกใส",
            },
            {
              title: "เตรียมผิวให้ละเอียดอย่างน้อย #600–#1200 ก่อนปัดเงา",
              desc: "การเตรียมผิวที่เรียบก่อนปัดด้วยจานขนแกะจะช่วยให้ขึ้นเงากระจกเร็วและไม่มีรอยเส้นหลงเหลือ",
            },
            {
              title: "แยกใบขัดตามชนิดยาขัด",
              desc: "ไม่ควรใช้จานขนแกะใบเดียวกันปนกับยาขัดหยาบและยาขัดเงาละเอียด เพื่อให้ได้ผิวเงาใสสูงสุด",
            },
          ],
          quickSpecs: [
            { label: "วัสดุหน้าขัด", value: "100% Compressed Wool Felt" },
            { label: "ขนาดใบ", value: '4" (100 × 16 มม.)' },
            { label: "งานหลัก", value: "ขัดเงากระจก Mirror Finish" },
            { label: "ใช้ร่วมกับ", value: "ไขปลาวาฬ / ครีมขัดเงา" },
          ],
          boxQty: 1,
          cartonQty: 1,
          layers: [
            {
              title: "1. Compressed Natural Wool Felt",
              sub: "ขนแกะธรรมชาติอัดแน่นพิเศษ",
              shortSvgLabel: "1. ขนแกะอัดแน่นอุ้มยาขัดดี",
              desc: "เส้นใยขนแกะนุ่มและแน่น ช่วยอุ้มยาขัดไขปลาวาฬและสร้างความเงาระดับกระจกโดยไม่สร้างรอยขีดข่วนใหม่",
            },
            {
              title: "2. Cushioning Radial Structure",
              sub: "ความหนาซับแรงกดสม่ำเสมอ",
              shortSvgLabel: "2. ซับแรงกด ปัดเงาไม่สะท้าน",
              desc: "กระจายแรงกดทั่วหน้าสัมผัส ทำให้ผิวงานเงาใสเสมอกันไม่เป็นคลื่น",
            },
            {
              title: "3. Heat-Resistant Adhesive Bond",
              sub: "กาวยึดแน่นทนความร้อนจากการปัดเงา",
              shortSvgLabel: "3. กาวยึดขนแกะทนความร้อน",
              desc: "ยึดชั้นสักหลาดขนแกะเข้ากับแผ่นรองหลังแข็งแรง ไม่หลุดลอกเมื่อปัดเงาต่อเนื่อง",
            },
            {
              title: "4. Reinforced 4\" Backing Disc",
              sub: "แผ่นรอง 4\" รูกลาง 16 มม.",
              shortSvgLabel: "4. แผ่นรอง 4\" ใส่ลูกหมู 4\"",
              desc: "ติดตั้งเข้ากับเครื่องเจียรลูกหมู 4 นิ้ว (แนะนำรุ่นปรับรอบได้) พร้อมใช้งานทันที",
            },
          ],
          gritStages: [
            {
              id: "mirror",
              range: [0, 9999],
              label: "Mirror",
              shortLabel: "ขัดเงากระจก",
              title: "ปัดเงาขั้นสุดท้าย (Final Mirror Polish)",
              desc: "ใช้คู่กับยาขัดเงาสเตนเลส อะลูมิเนียม ทองเหลือง กระจก และหินอ่อน",
              badgeClass: "bg-emerald-600 text-white",
            },
          ],
          substrates: [
            { icon: "✨", title: "สเตนเลส Mirror Finish", desc: "ปัดขึ้นเงากระจกคู่กับไขปลาวาฬสีฟ้า/ขาว", accent: true },
            { icon: "🔧", title: "อะลูมิเนียม / ทองเหลือง / ทองแดง", desc: "ฟื้นฟูความเงาวาวบนชิ้นส่วนตกแต่งและล้อแม็ก" },
            { icon: "🪟", title: "กระจก / อะคริลิก", desc: "ปัดเก็บความใสคู่กับผงขัดกระจกซีเรียมออกไซด์" },
            { icon: "🪨", title: "หินอ่อน / หินแกรนิต", desc: "ปัดเงาขอบและหน้าหินหลังขัดละเอียด" },
            { icon: "🚗", title: "อะไหล่รถยนต์ / มอเตอร์ไซค์", desc: "ปัดเงาแคร้งเครื่อง ฝาสูบ และงานโครเมียม" },
            { icon: "🌀", title: "เครื่องเจียร 4\" ปรับรอบ", desc: "แนะนำใช้รอบต่ำ–กลาง 2,000–4,500 RPM" },
          ],
          sizeSpecs,
          holeOptions: undefined,
          specRows: [
            { label: "ประเภทสินค้า", value: "จานขัดเงาขนแกะ ผ้าสักหลาด (Wool Felt Polishing Disc)" },
            { label: "ขนาดใบ (Size)", value: '4 นิ้ว (100 × 16 มม.)' },
            { label: "วัสดุหน้าขัด", value: "ขนแกะธรรมชาติอัดแน่น (Compressed Wool Felt)" },
            { label: "การใช้งานแนะนำ", value: "ใช้ร่วมกับไขปลาวาฬหรือครีมขัดเงา ที่ความเร็วรอบต่ำ–กลาง" },
            { label: "หน่วยจำหน่าย", value: pkg },
          ],
          faqs: [
            {
              q: "จานขัดเงาขนแกะต้องใช้คู่กับยาขัดเงาหรือไม่?",
              a: "ใช่ครับ ควรแตะไขปลาวาฬหรือครีมขัดเงาลงบนหน้าจานขนแกะเพื่อเป็นตัวกลางในการสร้างความเงากระจกบนสเตนเลส อะลูมิเนียม หรือกระจกครับ",
            },
            {
              q: "ใช้กับเครื่องเจียรลูกหมู 4 นิ้วได้ไหม?",
              a: "ติดตั้งกับแกน 16 มม. ของเครื่องเจียร 4 นิ้วได้ทันที โดยแนะนำเครื่องแบบปรับรอบได้เพื่อให้ปัดเงาได้ใสและไม่ร้อนเกินไปครับ",
            },
            {
              q: "สามารถขอใบเสนอราคาได้ทันทีหรือไม่?",
              a: "ได้ทันทีครับ กดเพิ่มสินค้าลงตะกร้าแล้วออกใบเสนอราคา PDF ได้ตลอด 24 ชม.",
            },
          ],
        };
      }

      // Clean & Strip disc (จานขัดสาหร่าย Black / Blue / Purple)
      const colorGrade = /ม่วง|purple/i.test(hay)
        ? "สีม่วง (Purple · อึดพิเศษ งานหนัก)"
        : /น้ำเงิน|blue/i.test(hay)
          ? "สีน้ำเงิน (Blue · ทนทานสูง)"
          : "สีดำ (Black · มาตรฐานอเนกประสงค์)";
      return {
        familyId: "strip-wool-specialty",
        groupId: ctx.groupId,
        brandBadge: "JNAC · CLEAN & STRIP 4\"",
        highlightBadge: `จานขัดสาหร่าย ${colorGrade} · ลอกสี-สนิมไม่กินเนื้อเหล็ก`,
        subtitleNote: 'ใยไนลอนโครงสร้างเปิดชุบเม็ดซิลิคอนคาร์ไบด์หยาบพิเศษ ลอกสีและสนิมไวโดยไม่ขูดเนื้อโลหะ',
        infographicSrc: "/showcase/strip-wool-specialty-infographic.jpg",
        infographicAlt: `อินโฟกราฟิกจานขัดสาหร่ายลอกสนิม ${ctx.title}`,
        infographicCaption: 'อินโฟกราฟิกจานขัดสาหร่าย 4" (Open-Web SiC Strip Disc: Black / Blue / Purple)',
        infographicSourceLabel: "สเปกมาตรฐาน JNAC Clean & Strip",
        cutawayTitle: "โครงสร้างจานขัดสาหร่าย (Open-Web Clean & Strip Disc)",
        cutawaySubtitle: `${colorGrade} · เม็ดทราย Silicon Carbide หยาบพิเศษในใยไนลอนเปิด`,
        primaryDimLabel: "ขนาดจานขัด",
        secondaryDimLabel: "เกรดสี / รุ่น",
        gritRangeLabel: "Extra-Coarse SiC",
        applicationTips: [
          {
            title: "เทียบความอึด 3 สี: ดำ → น้ำเงิน → ม่วง",
            desc: "สีดำ (Standard) นุ่มยืดหยุ่นเหมาะกับลอกสี-สนิมทั่วไป · สีน้ำเงิน (Heavy) ใยเหนียวและอายุยาวขึ้น · สีม่วง (Extra Heavy) ทนขอบคมและแนวเชื่อมหนักได้ดีที่สุด",
          },
          {
            title: "ลอกสีและสนิมโดยไม่กินเนื้อเหล็กบาง",
            desc: "โครงสร้างใยโปร่งคล้ายสาหร่ายช่วยดีดสีและสนิมออกโดยไม่ขูดทำลายเนื้อโลหะด้านล่าง เหมาะกับตัวถังรถยนต์และงานเชื่อม",
          },
          {
            title: "ไม่เกิดความร้อนสะสมและไม่อุดตัน",
            desc: "ช่องว่างโปร่งขนาดใหญ่ช่วยระบายเศษสีและคราบกาวออกได้ทันที ไม่เกาะก้อนติดใบเหมือนกระดาษทราย",
          },
        ],
        quickSpecs: [
          { label: "เม็ดทราย", value: "Extra-Coarse SiC" },
          { label: "โครงสร้าง", value: "3D Open-Web Strip Nylon" },
          { label: "เกรดสี", value: colorGrade.split(" · ")[0] },
          { label: "ขนาดใบ", value: '4" (100 × 16 มม.)' },
        ],
        boxQty: 1,
        cartonQty: 1,
        layers: [
          {
            title: "1. Extra-Coarse Silicon Carbide",
            sub: "เม็ดทราย SiC หยาบพิเศษ",
            shortSvgLabel: "1. เม็ดทราย SiC ลอกสี-สนิมไว",
            desc: "เม็ดซิลิคอนคาร์ไบด์ขนาดใหญ่คมจัด ช่วยกะเทาะสีเก่า สนิมหนา และคราบกาวออกได้รวดเร็ว",
          },
          {
            title: "2. High-Loft Open Nylon Web",
            sub: "ใยไนลอนโปร่งคล้ายสาหร่าย",
            shortSvgLabel: "2. ใยไนลอนโปร่งกันอุดตัน",
            desc: "โครงสร้างโปร่งระบายเศษสีและฝุ่นทันที ไม่เกิดการอุดตันและไม่สร้างความร้อนจนเหล็กบิดตัว",
          },
          {
            title: "3. Tough Urethane / Resin Bond",
            sub: "เรซินเหนียวเสริมอายุการใช้งาน",
            shortSvgLabel: "3. เรซินยืดหยุ่นไม่กินเนื้อเหล็ก",
            desc: "ยืดหยุ่นตามผิวโลหะ ลดการกินเนื้อเหล็กต้นฉบับและลดเสียงดัง-ประกายไฟเทียบกับแปรงลวด",
          },
          {
            title: "4. Reinforced Fiberglass Backing",
            sub: "แผ่นหลังไฟเบอร์ 4\" รูกลาง 16 มม.",
            shortSvgLabel: "4. แผ่นหลัง 4\" (100×16 มม.)",
            desc: "ติดตั้งบนเครื่องเจียรลูกหมู 4 นิ้วได้ทันที แข็งแรงปลอดภัย",
          },
        ],
        gritStages: [
          {
            id: "strip",
            range: [0, 9999],
            label: "Strip",
            shortLabel: "ลอกสี/สนิม",
            title: "ลอกสีเก่า สนิม คราบกาว และคราบเชื่อม",
            desc: "ทำความสะอาดพื้นผิวโลหะก่อนเชื่อมหรือก่อนพ่นสีใหม่โดยไม่ทำให้เนื้อเหล็กบางลง",
            badgeClass: "bg-red-600 text-white",
          },
        ],
        substrates: [
          { icon: "🚗", title: "ตัวถังรถยนต์ / ลอกสีเก่า", desc: "ลอกสีโป๊วและสีเก่าถึงเนื้อเหล็กโดยไม่ทำเหล็กบาง", accent: true },
          { icon: "⚙️", title: "เหล็กกล้า / ลอกสนิมหนา", desc: "ขจัดสนิมและสะเก็ดมิลล์สเกลไวและปลอดภัยกว่าแปรงลวด" },
          { icon: "🔩", title: "สเตนเลส / คราบสีเชื่อม", desc: "ขัดคราบไหม้แนวเชื่อมให้สะอาดโดยไม่เสียผิว" },
          { icon: "🧱", title: "ปูน / ไม้ / ไฟเบอร์กลาส", desc: "ลอกสีทาอาคาร คราบกาว และซีลแลนท์เก่า" },
          { icon: "💨", title: "ไม่อุดตัน ระบายความร้อนดี", desc: "โครงสร้างเปิดช่วยสลัดเศษสีหลุดออกตลอดเวลา" },
          { icon: "🏭", title: "เครื่องเจียรลูกหมู 4 นิ้ว", desc: "รูกลาง 16 มม. ใช้งานสะดวกและเสียงเงียบกว่าหินเจียร" },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "ประเภทสินค้า", value: "จานขัดสาหร่าย ลอกสี-ลอกสนิม (Clean & Strip Disc)" },
          { label: "เกรดสี", value: colorGrade },
          { label: "ขนาดใบ (Size)", value: '4 นิ้ว (100 × 16 มม.)' },
          { label: "วัสดุขัด", value: "Extra-Coarse Silicon Carbide + 3D Open Nylon Web" },
          { label: "งานหลัก", value: "ลอกสีเก่า ลอกสนิม ลบคราบกาว ทำความสะอาดรอยเชื่อมโดยไม่กินเนื้อโลหะ" },
          { label: "หน่วยจำหน่าย", value: pkg },
        ],
        faqs: [
          {
            q: "จานขัดสาหร่าย สีดำ สีน้ำเงิน สีม่วง ต่างกันอย่างไร?",
            a: "สีดำเป็นเกรดมาตรฐานนุ่มยืดหยุ่นดี, สีน้ำเงินเสริมความเหนียวทนทานขึ้นเหมาะกับงานสนิมหนัก และสีม่วงทนการสึกหรอและขอบคมได้ดีที่สุด อายุการใช้งานยาวนานกว่าครับ",
          },
          {
            q: "ทำไมช่างอู่สีนิยมใช้จานขัดสาหร่ายแทนใบเจียรหรือแปรงลวด?",
            a: "เพราะลอกสีและสนิมออกได้เร็วโดยไม่กินเนื้อเหล็กบาง ไม่ทำให้เหล็กเกิดคลื่นหรือความร้อนสูง และปลอดภัยไม่มีเส้นลวดหลุดกระเด็นครับ",
          },
          {
            q: "สามารถสั่งซื้อและขอใบเสนอราคาได้ทันทีหรือไม่?",
            a: "ได้ทันทีครับ กดเพิ่มสินค้าลงตะกร้าแล้วออกใบเสนอราคา PDF ได้ตลอด 24 ชม.",
          },
        ],
      };
    }

    case "universal-abrasive":
    default: {
      const brandLabel = ctx.brands.length === 1 ? ctx.brands[0].toUpperCase() : "JNAC INDUSTRIAL";
      const nonSandpaper =
        isNonSandpaperProductLike(ctx.title, ctx.products) ||
        ctx.products.some((p) => p.spec?.is_supplier_item === true);
      const fallbackImg = nonSandpaper
        ? "/showcase/strip-wool-specialty-infographic.jpg"
        : /belt|สายพาน/i.test(hay)
          ? "/showcase/paco-belt-infographic.jpg"
          : /sheet|แผ่น|9"x11"/i.test(hay)
            ? "/showcase/sandpaper-sheet-infographic.jpg"
            : /แกน|mounted/i.test(hay)
              ? "/showcase/mounted-flap-wheel-infographic.jpg"
              : /ใย|สก๊อต|non[\s-]*woven/i.test(hay)
                ? "/showcase/nonwoven-wheel-infographic.jpg"
                : /จานทราย|flap/i.test(hay)
                  ? "/showcase/flap-disc-4in-infographic.jpg"
                  : "/showcase/strip-wool-specialty-infographic.jpg";
      const universalRangeLabel =
        ctx.gritMin !== null ? rangeLabel : nonSandpaper ? "มาตรฐานอุตสาหกรรม" : rangeLabel;

      return {
        familyId: "universal-abrasive",
        showInfographic: false,
        groupId: ctx.groupId,
        brandBadge: brandLabel,
        highlightBadge: "คัดเกรดอุตสาหกรรม · พร้อมใบเสนอราคา PDF",
        subtitleNote: "เลือกขนาดและสเปกด้านล่างเพื่อเช็กราคา สต็อก และจำนวนสั่งขั้นต่ำแบบเรียลไทม์",
        infographicSrc: fallbackImg,
        infographicAlt: `อินโฟกราฟิกสเปกสินค้า ${ctx.title}`,
        infographicCaption: `ภาพรวมสเปกและการใช้งาน ${ctx.title}`,
        infographicSourceLabel: `ข้อมูลสเปกจากคลัง ${brandLabel}`,
        cutawayTitle: `โครงสร้างและคุณสมบัติหลัก (${ctx.title})`,
        cutawaySubtitle: "คัดสรรมาตรฐานสินค้าอุตสาหกรรมโดย JNAC (Thailand)",
        primaryDimLabel: "เลือกขนาด / รุ่นย่อย",
        secondaryDimLabel: nonSandpaper ? "เลือกรุ่น / สเปก" : "เลือกเบอร์ความหยาบ / ตัวเลือก",
        gritRangeLabel: universalRangeLabel,
        applicationTips: [
          {
            title: "เลือกเบอร์ให้ตรงกับขั้นตอนงาน",
            desc: "เริ่มจากเบอร์หยาบเพื่อปรับผิวและลบรอยหนัก แล้วไล่เบอร์ละเอียดขึ้นทีละขั้นเพื่อให้ได้ผิวงานเรียบสม่ำเสมอ",
          },
          {
            title: "ตรวจสอบความเร็วรอบและอุปกรณ์ป้องกัน",
            desc: "สวมแว่นตานิรภัยและใช้เครื่องมือที่ความเร็วรอบเหมาะสมกับขนาดใบขัดทุกครั้ง",
          },
          {
            title: "ขอคำแนะนำทางเทคนิคจากทีม JNAC",
            desc: "หากไม่แน่ใจเรื่องเบอร์หรือชนิดวัสดุขัดที่เหมาะกับชิ้นงาน สามารถติดต่อทีมเทคนิค JNAC ได้ทันที",
          },
        ],
        quickSpecs: [
          { label: "แบรนด์", value: brandLabel },
          {
            label: ctx.sizeListText.startsWith("ครบ ") ? "รุ่น / ขนาด" : "ช่วงขนาด",
            value: ctx.sizeListText || "มาตรฐานอุตสาหกรรม",
          },
          {
            label: ctx.gritMin !== null ? "ช่วงเบอร์" : nonSandpaper ? "มาตรฐาน" : "ช่วงเบอร์",
            value: universalRangeLabel,
          },
          { label: "หน่วยจำหน่าย", value: ctx.unitLabel },
        ],
        boxQty: ctx.boxQty || 1,
        cartonQty: ctx.cartonQty || 1,
        layers: [
          {
            title: "1. Industrial Abrasive Surface",
            sub: "หน้าขัดเกรดอุตสาหกรรม",
            shortSvgLabel: "1. หน้าขัดเกรดอุตสาหกรรม",
            desc: "ออกแบบมาเพื่องานขัด-แต่งผิวที่ต้องการความสม่ำเสมอและอายุการใช้งานที่คุ้มค่า",
          },
          {
            title: "2. High-Strength Resin Bond",
            sub: "ชั้นกาวเรซินยึดเกาะสูง",
            shortSvgLabel: "2. กาวเรซินทนแรงเฉือน",
            desc: "ช่วยยึดเม็ดทรายและโครงสร้างแน่นหนา ทนความร้อนจากการใช้งานต่อเนื่อง",
          },
          {
            title: "3. Engineered Backing Support",
            sub: "วัสดุรองหลังแข็งแรง",
            shortSvgLabel: "3. แผ่นรองรับแรงกดได้ดี",
            desc: "รองรับแรงกดและลดการฉีกขาด ช่วยให้ควบคุมทิศทางการขัดได้แม่นยำ",
          },
          {
            title: "4. Quality Control by JNAC",
            sub: "คัดเกรดพร้อมสต็อกในไทย",
            shortSvgLabel: "4. มาตรฐานคลัง JNAC ไทย",
            desc: "พร้อมตรวจสอบสต็อกและออกใบเสนอราคา PDF ได้ทันทีตลอด 24 ชม.",
          },
        ],
        gritStages: [
          {
            id: "coarse",
            range: [0, 80],
            label: "#40 – #80",
            shortLabel: "หยาบ",
            title: "ขัดเปิดผิว / ลบครีบหนัก",
            desc: "เหมาะกับงานเปิดผิว ลอกสนิม และปรับแต่งชิ้นงานขั้นต้น",
            badgeClass: "bg-red-600 text-white",
          },
          {
            id: "medium",
            range: [100, 180],
            label: "#100 – #180",
            shortLabel: "กลาง",
            title: "ปรับผิวเรียบ / ลบรอยเดิม",
            desc: "เหมาะกับงานขัดปรับผิวโลหะ ไม้ และเตรียมผิวก่อนเคลือบ",
            badgeClass: "bg-amber-600 text-white",
          },
          {
            id: "fine",
            range: [220, 400],
            label: "#220 – #400",
            shortLabel: "ละเอียด",
            title: "เก็บผิวเนียน / เตรียมพ่นสี",
            desc: "เหมาะกับงานขัดละเอียดและเตรียมผิวพ่นสีหรือขัดลาย",
            badgeClass: "bg-[#0879BD] text-white",
          },
          {
            id: "finish",
            range: [500, 5000],
            label: "#500+",
            shortLabel: "เนียนมาก",
            title: "เก็บผิวละเอียดพิเศษ / เตรียมเงา",
            desc: "เหมาะกับงานขัดละเอียดสูงก่อนเข้าขั้นตอนปัดเงา",
            badgeClass: "bg-emerald-600 text-white",
          },
        ],
        substrates: [
          { icon: "⚙️", title: "เหล็กและโลหะทั่วไป", desc: "ขัดเตรียมผิว ลบครีบ และทำความสะอาดสนิม" },
          { icon: "🔩", title: "สเตนเลส / อะลูมิเนียม", desc: "ขัดแต่งผิวและปรับความเรียบเนียน" },
          { icon: "🪵", title: "ไม้และเฟอร์นิเจอร์", desc: "ปรับผิวไม้และเตรียมผิวเคลือบสี" },
          { icon: "🎨", title: "งานสี / สีรองพื้น", desc: "ขัดเตรียมผิวและเก็บงานสีให้เรียบ" },
          { icon: "🧪", title: "พลาสติก / คอมโพสิต", desc: "แต่งขอบและปรับผิวชิ้นงานอุตสาหกรรม" },
          { icon: "🏭", title: "งานซ่อมบำรุงและโรงงาน", desc: "พร้อมส่งและออกใบเสนอราคา PDF ทันที", accent: true },
        ],
        sizeSpecs,
        holeOptions: undefined,
        specRows: [
          { label: "กลุ่มสินค้า", value: ctx.title },
          { label: "แบรนด์", value: brandLabel },
          {
            label: ctx.sizeListText.startsWith("ครบ ") ? "รุ่น / ขนาดที่มีจำหน่าย" : "ขนาดที่มีจำหน่าย",
            value: ctx.sizeListText || "ดูรายการ SKU ด้านบน",
          },
          { label: nonSandpaper ? "มาตรฐาน / สเปก" : "ช่วงเบอร์ / สเปก", value: ctx.gritListText || universalRangeLabel },
          { label: "หน่วย / ขนาดบรรจุ", value: pkg },
        ],
        faqs: [
          {
            q: `สินค้ากลุ่ม ${ctx.title} มีสต็อกพร้อมส่งหรือไม่?`,
            a: "ระบบแสดงสถานะพร้อมส่ง (พร้อมจำนวนคงเหลือ) หรือสั่งผลิตแบบเรียลไทม์บนหน้าเว็บทุกรายการ สามารถเช็กได้ทันทีจากตัวเลือกด้านบนครับ",
          },
          {
            q: "สามารถสั่งซื้อหรือขอใบเสนอราคาหลายรายการพร้อมกันได้หรือไม่?",
            a: "ได้ทันทีครับ เพียงกดเพิ่มรายการที่ต้องการลงตะกร้าแล้วกดสร้างใบเสนอราคา PDF ระบบจะคำนวณราคาและจำนวนขั้นต่ำให้อัตโนมัติ",
          },
          {
            q: "หากต้องการคำแนะนำเลือกเบอร์หรือขนาดที่เหมาะสมต้องทำอย่างไร?",
            a: "สามารถโทรสอบถามทีมเทคนิค JNAC หรือส่งรายละเอียดชิ้นงานพร้อมใบเสนอราคาเพื่อรับคำแนะนำเฉพาะหน้างานได้ครับ",
          },
        ],
      };
    }
  }
}
