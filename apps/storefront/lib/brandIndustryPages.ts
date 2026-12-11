import type { SProduct } from "./products";

export interface BrandIndustryPage {
  slug: string;
  kind: "brand" | "industry";
  name: string;
  title: string;
  shortTitle: string;
  description: string;
  answer: string;
  tableTitle: string;
  columns: string[];
  rows: string[][];
  faqs: { q: string; a: string }[];
  relatedLinks: { label: string; href: string }[];
  matchBrandRegex?: RegExp;
  matchNameRegex?: RegExp;
  matchCategorySlug?: string;
}

export const BRAND_INDUSTRY_PAGES: BrandIndustryPage[] = [
  {
    slug: "mirka",
    kind: "brand",
    name: "MIRKA",
    title: "กระดาษทรายและวัสดุขัด MIRKA (MIRKA GOLD & MIRLON) สำหรับโรงงานและอู่สี",
    shortTitle: "สินค้า MIRKA (GOLD & MIRLON)",
    description:
      "รวมกระดาษทรายกลมหลังสักหลาด MIRKA GOLD 5\"-6\", หลังกาว PSA 5\" และใยขัด MIRLON จาก JNAC พร้อมราคา สเปก เบอร์ #80-#500 และขอใบเสนอราคาออนไลน์",
    answer:
      "MIRKA เป็นแบรนด์วัสดุขัดระดับพรีเมียมที่เด่นเรื่องความสม่ำเสมอของเม็ดขัดและสารเคลือบลดการอุดตัน เหมาะทั้งงานสีรถยนต์ งานไม้ งานไฟเบอร์กลาส และงานเก็บผิวโลหะ บน jnac.online มีรุ่นหลักพร้อมจำหน่ายได้แก่ MIRKA GOLD หลังสักหลาด [5\", 6\"], MIRKA GOLD หลังกาว PSA 5\" (#80–#500) และใยขัด MIRLON",
    tableTitle: "สรุปรุ่นและสเปก MIRKA ที่จำหน่ายใน JNAC",
    columns: ["กลุ่มสินค้า", "ขนาด & ระบบยึด", "ช่วงเบอร์ / รุ่น", "งานที่แนะนำ"],
    rows: [
      ["MIRKA GOLD (สักหลาด)", "5 นิ้ว / 6 นิ้ว (Hook & Loop)", "#80 – #500", "ขัดแห้งงานสี เตรียมผิวโป๊ว งานไม้ และขัดต่อเนื่องความเร็วสูง"],
      ["MIRKA GOLD (หลังกาว PSA)", "5 นิ้ว (PSA กาวในตัว)", "#80 – #500", "งานต้องการหน้าสัมผัสแนบ pad บางพิเศษ ไม่ให้แผ่นย้วย"],
      ["MIRLON ใยขัดสังเคราะห์", "แผ่น / รูปแบบมาตรฐาน", "UF / VF", "ขัดด้านเก็บผิวซาติน ลูบผิวก่อนพ่นแลคเกอร์/สีทับหน้า"],
    ],
    faqs: [
      {
        q: "MIRKA GOLD สักหลาดกับหลังกาว PSA เลือกต่างกันอย่างไร?",
        a: "เลือกให้ตรงกับแป้นขัดของเครื่องมือเป็นหลัก: หลังสักหลาดเหมาะกับการสลับเบอร์บ่อย ส่วน PSA ให้ชั้นยึดบางแนบแป้นสำหรับขัดต่อเนื่อง",
      },
      {
        q: "สั่ง MIRKA จำนวนมากสำหรับโรงงานหรืออู่สีมีราคาขายส่งไหม?",
        a: "มีครับ เลือกสินค้าใส่ตะกร้าใบเสนอราคาแล้วระบุจำนวน หรือสอบถามผ่าน LINE @jnac ได้ทันที",
      },
    ],
    relatedLinks: [
      { label: "MIRKA vs KLINGSPOR vs DEERFOS", href: "/knowledge/mirka-vs-klingspor-industrial-abrasives" },
      { label: "คู่มือกระดาษทรายอู่สีรถยนต์", href: "/knowledge/automotive-refinishing-sandpaper-guide" },
      { label: "เทียบ PSA vs Hook & Loop", href: "/compare/psa-vs-hook-loop-sandpaper" },
    ],
    matchBrandRegex: /mirka|mirlon/i,
    matchNameRegex: /mirka|mirlon/i,
  },
  {
    slug: "klingspor",
    kind: "brand",
    name: "KLINGSPOR",
    title: "วัสดุขัดอุตสาหกรรม KLINGSPOR (CS310X, PS33, PS36) สำหรับเหล็ก สแตนเลส และไม้",
    shortTitle: "สินค้า KLINGSPOR (CS310X / PS33 / PS36)",
    description:
      "ศูนย์รวมจานทรายซ้อน KLINGSPOR CS310X 4\" (หลังอ่อน-หลังแข็ง #40-#400) และกระดาษทรายกลม PS33 / PS36 5\" บน jnac.online พร้อมสต็อก ราคา และใบกำกับภาษี",
    answer:
      "KLINGSPOR เป็นแบรนด์มาตรฐานอุตสาหกรรมจากเยอรมนีที่มีจุดเด่นด้านจานทรายซ้อนผ้าทนแรงกดและกระดาษทรายกลมอุตสาหกรรม บน jnac.online รวบรวมรุ่นหลักไว้ครบทั้ง CS310X จานทราย 4\" หลังอ่อน/หลังแข็ง (#40–#400), PS33 กระดาษทรายกลมสักหลาด 5\" (#40–#600) และ PS36 (สักหลาด/หลังกาว 5\" #40–#220)",
    tableTitle: "กลุ่มสินค้า KLINGSPOR ยอดนิยมในแคตตาล็อก JNAC",
    columns: ["รุ่น", "ประเภทสินค้า", "ช่วงขนาด & เบอร์", "จุดเด่นใช้งาน"],
    rows: [
      ["CS310X (หลังอ่อน / หลังแข็ง)", "จานทรายเรียงซ้อน (Flap Disc)", "4\" #40 – #400", "งานขัดเหล็กและสแตนเลส ลบรอยเชื่อม เกลี่ยผิว และเตรียมผิวโค้ง-เรียบ"],
      ["PS33", "กระดาษทรายกลมหลังสักหลาด", "5\" #40 – #600", "ขัดแห้งงานสี ไม้ และโลหะบนเครื่องขัด 5 นิ้ว"],
      ["PS36", "กระดาษทรายกลมสักหลาด / หลังกาว PSA", "5\" #40 – #220", "งานไม้ เนื้ออ่อน-แข็ง และผิวงานที่ต้องการแรงขัดต่อเนื่อง"],
    ],
    faqs: [
      {
        q: "CS310X หลังอ่อนกับหลังแข็งใช้งานต่างกันอย่างไร?",
        a: "หลังอ่อนเหมาะกับการเกลี่ยแนวต่อและผิวโค้ง ส่วนหลังแข็งเหมาะกับผิวราบ งานขอบ และงานที่ต้องการการรองรับแน่น",
      },
      {
        q: "ดูสต็อกพร้อมขายของ KLINGSPOR CS310X ได้ที่ไหน?",
        a: "ดูจำนวนพร้อมขาย ราคา และ MOQ ของแต่ละเบอร์ได้ที่หน้ากลุ่มสินค้าและรายการ SKU ด้านล่างนี้เลยครับ",
      },
    ],
    relatedLinks: [
      { label: "คู่มือจานทรายเรียงซ้อน Flap Disc", href: "/knowledge/flap-disc-guide" },
      { label: "เทียบ Soft vs Hard Backing", href: "/compare/flap-disc-soft-vs-hard-backing" },
      { label: "MIRKA vs KLINGSPOR vs DEERFOS", href: "/knowledge/mirka-vs-klingspor-industrial-abrasives" },
    ],
    matchBrandRegex: /klingspor/i,
    matchNameRegex: /klingspor|cs310x|ps33|ps36/i,
  },
  {
    slug: "deerfos",
    kind: "brand",
    name: "DEERFOS",
    title: "กระดาษทรายกลมหลังสักหลาด DEERFOS (SA331 2\"–12\") และผ้าทรายอุตสาหกรรม",
    shortTitle: "สินค้า DEERFOS (SA331 2\"–12\")",
    description:
      "รวมกระดาษทรายกลมสักหลาด DEERFOS SA331 ครบทุกขนาด 2\", 3\", 4\", 5\", 6\", 7\", 8\", 9\", 10\", 12\" เบอร์ #40 ถึง #2000 พร้อมผ้าทรายอุตสาหกรรมบน jnac.online",
    answer:
      "DEERFOS รุ่น SA331 คือกระดาษทรายกลมหลังฟิล์มติดผ้าสักหลาดที่รองรับทั้งขัดแห้งและขัดเปียก ให้ผิวงานเรียบสม่ำเสมอ ฉีกขาดยาก และมีสต็อกครบที่สุดตั้งแต่ 2 นิ้วจนถึง 12 นิ้ว (#40 ถึง #2000) เหมาะกับโรงงานเหล็ก สแตนเลส งานไฟเบอร์กลาส งานไม้ และงานเตรียมผิวสี",
    tableTitle: "ช่วงขนาดและเบอร์ของ DEERFOS SA331 ที่มีบน jnac.online",
    columns: ["ช่วงขนาด", "ขนาดแป้นที่มีครบ", "ช่วงเบอร์ (#)", "งานที่เหมาะ"],
    rows: [
      ["ขนาดเล็ก", "2\", 3\", 4\"", "#40 – #2000", "ซ่อมเฉพาะจุด ซอกมุม งานชิ้นเล็ก ไฟหน้ารถ โมลด์"],
      ["ขนาดมาตรฐานเครื่องขัด", "5\", 6\", 7\"", "#40 – #2000", "งานอู่สี เฟอร์นิเจอร์ สแตนเลส เหล็ก แผ่นเรียบ"],
      ["ขนาดใหญ่ / แท่นขัด", "8\", 9\", 10\", 12\"", "#40 – #2000", "แท่นขัดจานกลมหน้างานใหญ่ในโรงงานผลิต"],
    ],
    faqs: [
      {
        q: "DEERFOS SA331 สามารถใช้งานแบบขัดน้ำได้ไหม?",
        a: "โครงสร้างแผ่นฟิล์มรองรับงานขัดเปียกได้ดี (ตรวจสอบเครื่องมือและขั้นตอนงานที่รองรับน้ำก่อนใช้ทุกครั้ง)",
      },
      {
        q: "มีเบอร์ละเอียดถึง #2000 ครบทุกไซส์หรือไม่?",
        a: "กลุ่ม SA331 มีเบอร์ละเอียดต่อเนื่องตั้งแต่ #40 ไปจนถึง #2000 แสดงสถานะและราคาชัดเจนในหน้าสินค้า",
      },
    ],
    relatedLinks: [
      { label: "ตารางไล่เบอร์กระดาษทราย #40-#5000", href: "/knowledge/sandpaper-grit-progression-chart" },
      { label: "เคล็ดลับการใช้กระดาษทราย", href: "/knowledge/sandpaper-usage-guide" },
      { label: "เทียบกระดาษทรายน้ำ vs แห้ง", href: "/compare/wet-vs-dry-sandpaper" },
    ],
    matchBrandRegex: /deerfos/i,
    matchNameRegex: /deerfos|sa331/i,
  },
  {
    slug: "stainless-hairline",
    kind: "industry",
    name: "งานขัดสแตนเลส & แฮร์ไลน์",
    title: "โซลูชันงานขัดสแตนเลส สร้างลายแฮร์ไลน์ (Hairline) และปั่นเงากระจก",
    shortTitle: "โซลูชันงานขัดสแตนเลส & แฮร์ไลน์",
    description:
      "รวมอุปกรณ์ขัดสแตนเลสครบขั้นตอน: จานทรายซ้อน ล้อแฮร์ไลน์ 4\" ลูกขัดสก๊อตไบร์ทสีเทา 3\"-12\" [5P-12P] จานขนแกะขัดเงา พร้อมคู่มือควบคุมความร้อนและกันสนิม",
    answer:
      "งานสแตนเลสต้องการวัสดุขัดที่ไม่ปนเปื้อนเหล็กและคุมความร้อนได้ดี: ขั้นเปิดรอยเชื่อมใช้จานซ้อน (เช่น CS310X / XA945) ขั้นสร้างลายเส้นคมสม่ำเสมอใช้ล้อขัดใยสังเคราะห์แฮร์ไลน์ 4\" (ล้วนหรือผสมผ้าทราย #60–#320) เก็บผิวซาตินด้วยลูกขัดสีเทา [5P–12P] และปั่นเงาจบด้วยจานขนแกะผ้าสักหลาด 4\" คู่ยาขัดเงา",
    tableTitle: "ชุดอุปกรณ์ขัดสแตนเลสตามขั้นตอนงานจริง",
    columns: ["ขั้นตอน", "ผลิตภัณฑ์แนะนำ", "คำแนะนำหน้างาน"],
    rows: [
      ["เปิดรอยเชื่อม", "จานซ้อน CS310X / XA945 4\" (#60–#120)", "เคลื่อนจานสม่ำเสมอ ไม่กดแช่จุดเดียวจนเกิดสีรุ้ง/ไหม้"],
      ["สร้างลายเส้นแฮร์ไลน์", "ล้อแฮร์ไลน์ 4\" ผ้าทรายล้วน / ใยผสมผ้าทราย (#60–#320)", "เดินทิศทางเดียวตลอดแผ่น คุมรอบเครื่องไม่ให้ใยละลาย"],
      ["เก็บผิวซาติน / ลบรอยขนแมว", "ลูกขัดสก๊อตไบร์ทสีเทา 3\"–12\" [5P, 7P, 9P, 12P]", "5P-7P สำหรับผิวโค้ง/งานเบา, 9P-12P สำหรับผิวเรียบและขอบ"],
      ["ปั่นเงากระจก", "จานขัดเงาขนแกะ ผ้าสักหลาด 4\" + ไขปลาวาฬ", "ไล่เบอร์เตรียมผิวให้เรียบก่อนปั่นเงาทุกครั้ง"],
    ],
    faqs: [
      {
        q: "ทำไมขัดสแตนเลสแล้วเกิดจุดสนิมหลังส่งงาน?",
        a: "มักเกิดจากการนำแปรง จานซ้อน หรือลูกขัดที่เคยใช้กับเหล็กดำมาใช้ต่อกับสแตนเลส จึงควรแยกอุปกรณ์ชุดสแตนเลสโดยเฉพาะ",
      },
      {
        q: "ความต่างของลูกขัด 5P, 7P, 9P, 12P คืออะไร?",
        a: "คือระดับความแน่นแข็งของก้อนใยขัด ยิ่งเลขมากยิ่งแข็งแรงและคมขอบมากขึ้น เลขน้อยจะนุ่มและรับผิวโค้งได้ดีกว่า",
      },
    ],
    relatedLinks: [
      { label: "วิธีขัดแฮร์ไลน์สแตนเลส 4 ขั้นตอน", href: "/knowledge/stainless-hairline-finishing-guide" },
      { label: "คู่มือใยสังเคราะห์และขนแกะขัดเงา", href: "/knowledge/non-woven-and-wool-polishing" },
      { label: "ใบตัดสแตนเลส vs ใบตัดเหล็ก", href: "/knowledge/stainless-vs-steel-cutting-disc" },
    ],
    matchNameRegex: /ใยสังเคราะห์|สก๊อตไบร์ท|แฮร์ไลน์|ขนแกะ|cs310x|xa945/i,
  },
  {
    slug: "automotive-bodyshop",
    kind: "industry",
    name: "อู่สีรถยนต์ & งานซ่อมตัวถัง",
    title: "โซลูชันกระดาษทรายและอุปกรณ์ขัดสำหรับอู่สีรถยนต์และซ่อมบำรุง",
    shortTitle: "โซลูชันอู่สีรถยนต์ & งานซ่อมบำรุง",
    description:
      "รวมกระดาษทรายสำหรับอู่สีรถยนต์ตั้งแต่เบอร์ขัดสีโป๊ว #80 ถึงขัดน้ำ #5000 (MIRKA GOLD, DEERFOS SA331, RMC-CP38, TOA-TNSA, PS33) พร้อมส่งและราคาขายส่ง",
    answer:
      "อู่สีรถยนต์และแผนกพ่นสีโรงงานต้องการกระดาษทรายที่ตัดเร็ว สม่ำเสมอ ไม่เป็นขุยอุดตัน และมีเบอร์ต่อเนื่องจนถึง #5000 สำหรับขัดลูบเปลือกส้ม: ใช้ MIRKA GOLD หรือ SA331 สำหรับเครื่องขัดลม (5\"/6\"), ใช้ TOA-TNSA สำหรับขัดแห้ง 9\"x11\", และใช้ RMC-CP38 (#240–#5000) สำหรับขัดน้ำเก็บผิวเงาก่อนปั่นขนแกะ",
    tableTitle: "จับคู่รุ่นกระดาษทรายตามขั้นตอนอู่สี",
    columns: ["ขั้นตอนงานสี", "ช่วงเบอร์", "รุ่นหลักใน JNAC"],
    rows: [
      ["ลอกสี / แต่งสีโป๊ว", "#80 – #180", "MIRKA GOLD 5\"/6\", SA331, KLINGSPOR PS36"],
      ["ปรับเรียบสีรองพื้น", "#240 – #400", "MIRKA GOLD, TOA-TNSA 9\"x11\", PS33"],
      ["ขัดน้ำเก็บผิว / ลบส้มสี", "#600 – #5000", "RMC-CP38 (#240–#5000), SA331 (ถึง #2000)"],
      ["ขัดเงาจบงาน", "—", "จานขัดเงาขนแกะ ผ้าสักหลาด 4\""],
    ],
    faqs: [
      {
        q: "อู่สีสั่งยกกล่องเป็นประจำขอใบเสนอราคาพิเศษได้ไหม?",
        a: "ได้ครับ หยิบรุ่นที่ใช้งานประจำใส่ตะกร้าแล้วส่งคำขอ หรือแจ้งรายการทาง LINE @jnac เพื่อรับเรทราคาอู่สีและใบกำกับภาษี",
      },
    ],
    relatedLinks: [
      { label: "คู่มือกระดาษทรายอู่สีรถยนต์", href: "/knowledge/automotive-refinishing-sandpaper-guide" },
      { label: "ตารางไล่เบอร์ #40–#5000", href: "/knowledge/sandpaper-grit-progression-chart" },
      { label: "สินค้า MIRKA GOLD", href: "/brands/mirka" },
    ],
    matchNameRegex: /mirka|sa331|rmc|toa-tnsa|ps33|ps36|ขนแกะ/i,
  },
  {
    slug: "engineering-plastics-cnc",
    kind: "industry",
    name: "พลาสติกวิศวกรรม & บริการ CNC",
    title: "พลาสติกวิศวกรรมและบริการงานกลึง กัด โมลด์ จิ๊ก ฟิกซ์เจอร์ CNC ครบวงจร",
    shortTitle: "พลาสติกวิศวกรรม & บริการ CNC",
    description:
      "ข้อมูลคัดเลือกพลาสติกวิศวกรรม POM, MC Nylon, PTFE (Teflon), UHMW-PE, Bakelite พร้อมบริการกลึง-กัด CNC ผลิตชิ้นส่วนเครื่องจักรและจิ๊กฟิกซ์เจอร์ตามแบบจาก JNAC",
    answer:
      "บริษัท เจ แนค (ประเทศไทย) จำกัด ให้บริการจัดหาวัสดุพลาสติกวิศวกรรมและผลิตชิ้นงานด้วยเครื่องจักร CNC ครบวงจร (Turning / Milling / Jig / Fixture / Mold / Spare Parts) ตามไฟล์ Drawing หรือชิ้นงานตัวอย่าง ทั้ง POM, MC Nylon, PTFE (Teflon), UHMW-PE, Bakelite รวมถึงโลหะอย่างสแตนเลส อะลูมิเนียม และเหล็กกล้า",
    tableTitle: "สรุปวัสดุพลาสติกวิศวกรรมและงานผลิต CNC ที่รองรับ",
    columns: ["วัสดุ / งานบริการ", "จุดเด่น", "ตัวอย่างชิ้นงาน"],
    rows: [
      ["POM (Delrin / Acetal)", "กลึงสวย คงรูปแม่นยำ ดูดความชื้นต่ำมาก", "เกียร์ เฟือง บูช ชิ้นส่วนความละเอียดสูง"],
      ["MC Nylon / Nylon 6", "แกร่ง ทนกระแทกและรับโหลดดี น้ำหนักเบา", "ลูกล้อ รอก ลูกกลิ้ง แผ่นกันสึก"],
      ["PTFE (Teflon) & UHMW-PE", "แรงเสียดทานต่ำมาก ทนเคมี / ทนสึกหรอสูง", "ซีล ปะเก็น รางสไลด์สายพาน ชิ้นงานเครื่องบรรจุ"],
      ["งานกลึง กัด CNC (โลหะ & พลาสติก)", "รับทั้งงานชิ้นเดียวตามตัวอย่างและงานล็อตโรงงาน", "จิ๊ก ฟิกซ์เจอร์ โมลด์ อะไหล่ทดแทนเครื่องจักร"],
    ],
    faqs: [
      {
        q: "รายการพลาสติกวิศวกรรมสั่งตัด/สั่งผลิตตามขนาดส่งแบบได้ที่ไหน?",
        a: "ส่งแบบ Drawing หรือรูปชิ้นงานตัวอย่างพร้อมขนาดและจำนวนมาทาง LINE @jnac, แชทหน้าเว็บ หรือดูขั้นตอนเพิ่มเติมที่หน้า /cnc-service",
      },
    ],
    relatedLinks: [
      { label: "ดูหน้ารายละเอียดบริการงาน CNC ครบวงจร", href: "/cnc-service" },
      { label: "เปรียบเทียบ POM vs Nylon vs PTFE", href: "/knowledge/pom-vs-nylon-vs-ptfe-engineering-plastics" },
      { label: "เช็กลิสต์จัดซื้อโรงงาน B2B", href: "/knowledge/b2b-abrasive-procurement-checklist" },
      { label: "ส่งแบบทาง LINE / ติดต่อเรา", href: "/contact" },
    ],
    matchCategorySlug: "engineering-plastics",
  },
];

export const BRAND_INDUSTRY_SLUGS = BRAND_INDUSTRY_PAGES.map((p) => p.slug);

export function getBrandIndustryPage(slug: string): BrandIndustryPage | undefined {
  return BRAND_INDUSTRY_PAGES.find((p) => p.slug === slug);
}

export function filterBrandIndustryProducts(page: BrandIndustryPage, products: SProduct[]): SProduct[] {
  return products.filter((p) => {
    if (page.matchCategorySlug && p.category_slug === page.matchCategorySlug) return true;
    const brandOk = page.matchBrandRegex ? Boolean(p.brand && page.matchBrandRegex.test(p.brand)) : false;
    const nameOk = page.matchNameRegex
      ? page.matchNameRegex.test(`${p.name_th} ${p.name_en ?? ""} ${p.group_name ?? ""}`)
      : false;
    return brandOk || nameOk;
  });
}
