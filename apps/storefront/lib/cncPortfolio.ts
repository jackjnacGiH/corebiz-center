export type CncCategoryId = "machining" | "lathe" | "jig-fixture" | "ict-tester";

export type CncWorkType = "งานชิ้นเดียว" | "งานแมสจำนวนมาก" | "งานโปรเจกต์";

export interface CncPortfolioCategory {
  id: CncCategoryId;
  label: string;
  shortLabel: string;
  coverSrc: string;
}

export interface CncPortfolioItem {
  id: string;
  categoryId: CncCategoryId;
  workType: CncWorkType;
  title: string;
  description: string;
  imageSrc: string;
  imageAlt: string;
}

export const CNC_PORTFOLIO_CATEGORIES: readonly CncPortfolioCategory[] = [
  {
    id: "machining",
    label: "CNC Machining Center",
    shortLabel: "CNC Machining Center",
    coverSrc: "/cnc-portfolio/cnc-machining-single.webp",
  },
  {
    id: "lathe",
    label: "CNC Lathe & Spare Parts",
    shortLabel: "CNC Lathe & Spare Parts",
    coverSrc: "/cnc-portfolio/cnc-lathe-single.webp",
  },
  {
    id: "jig-fixture",
    label: "Jig, Fixture & Checking Fixture (CF)",
    shortLabel: "Jig, Fixture & CF",
    coverSrc: "/cnc-portfolio/jig-fixture-project.webp",
  },
  {
    id: "ict-tester",
    label: "ICT Tester & Function Test Automation",
    shortLabel: "ICT Tester & Function Test",
    coverSrc: "/cnc-portfolio/ict-tester-single.webp",
  },
] as const;

export const CNC_PORTFOLIO_ITEMS: readonly CncPortfolioItem[] = [
  {
    id: "machining-single",
    categoryId: "machining",
    workType: "งานชิ้นเดียว",
    title: "บล็อกแม่พิมพ์และเสื้อเกียร์ CNC ชิ้นเดียว",
    description: "กัดขึ้นรูปชิ้นส่วนเครื่องจักรและงานต้นแบบตาม Drawing ด้วยเครื่อง Machining Center",
    imageSrc: "/cnc-portfolio/cnc-machining-single.webp",
    imageAlt: "ตัวอย่างงานกัด CNC Machining Center ชิ้นเดียว สำหรับบล็อกแม่พิมพ์และเสื้อเกียร์",
  },
  {
    id: "machining-mass",
    categoryId: "machining",
    workType: "งานแมสจำนวนมาก",
    title: "ขายึดอลูมิเนียมและแผ่นเพลทงานแมส",
    description: "ผลิตชิ้นส่วนกัด CNC ปริมาณมาก คุมขนาดและตำแหน่งรูเจาะสม่ำเสมอทุกชิ้น",
    imageSrc: "/cnc-portfolio/cnc-machining-mass.webp",
    imageAlt: "ตัวอย่างงานกัด CNC Machining Center งานแมสจำนวนมาก ขายึดและแผ่นเพลท",
  },
  {
    id: "machining-project",
    categoryId: "machining",
    workType: "งานโปรเจกต์",
    title: "ชุดโครงสร้างฐานเครื่องจักร Double Column",
    description: "งานกัดเบสโครงสร้างและชิ้นส่วนขนาดใหญ่แบบครบชุดสำหรับโปรเจกต์โรงงาน",
    imageSrc: "/cnc-portfolio/cnc-machining-project.webp",
    imageAlt: "ตัวอย่างงานกัด CNC Machining Center งานโปรเจกต์ ชุดโครงสร้างฐานเครื่องจักร",
  },
  {
    id: "lathe-single",
    categoryId: "lathe",
    workType: "งานชิ้นเดียว",
    title: "เพลาและหน้าแปลนอะไหล่เครื่องจักรตามแบบ",
    description: "กลึงขึ้นรูปเพลา บูช และข้อต่อเฉพาะทางสำหรับงานซ่อมบำรุงและอะไหล่ทดแทน",
    imageSrc: "/cnc-portfolio/cnc-lathe-single.webp",
    imageAlt: "ตัวอย่างงานกลึง CNC Lathe ชิ้นเดียว เพลาและหน้าแปลนอะไหล่เครื่องจักร",
  },
  {
    id: "lathe-mass",
    categoryId: "lathe",
    workType: "งานแมสจำนวนมาก",
    title: "สลักและพินความละเอียดสูง Swiss Type 5 Axis",
    description: "งานกลึงชิ้นส่วนขนาดเล็กจำนวนมากความแม่นยำสูง รองรับการผลิตต่อเนื่อง",
    imageSrc: "/cnc-portfolio/cnc-lathe-mass.webp",
    imageAlt: "ตัวอย่างงานกลึง CNC Swiss Type 5 Axis งานแมสจำนวนมาก สลักและพินความละเอียดสูง",
  },
  {
    id: "lathe-project",
    categoryId: "lathe",
    workType: "งานโปรเจกต์",
    title: "ชุดเพลา ลูกกลิ้ง และอะไหล่ประกอบครบเซต",
    description: "ผลิตชิ้นส่วนกลึง CNC หลายรายการตามบอมบ์เพื่อประกอบใช้งานร่วมกันในระบบเครื่องจักร",
    imageSrc: "/cnc-portfolio/cnc-lathe-project.webp",
    imageAlt: "ตัวอย่างงานกลึง CNC Lathe งานโปรเจกต์ ชุดเพลา ลูกกลิ้ง และอะไหล่ประกอบ",
  },
  {
    id: "jig-fixture-single",
    categoryId: "jig-fixture",
    workType: "งานชิ้นเดียว",
    title: "จิ๊กจับยึดชิ้นงานเฉพาะรุ่นสำหรับงานเจาะและกัด",
    description: "ออกแบบและผลิต Fixture จับยึดชิ้นงานเฉพาะทาง ช่วยตั้งศูนย์ไวและลดความคลาดเคลื่อน",
    imageSrc: "/cnc-portfolio/jig-fixture-single.webp",
    imageAlt: "ตัวอย่างงาน Jig and Fixture ชิ้นเดียว ชุดจับยึดชิ้นงานเฉพาะรุ่น",
  },
  {
    id: "jig-fixture-mass",
    categoryId: "jig-fixture",
    workType: "งานแมสจำนวนมาก",
    title: "ชุดบล็อกและแขนจับยึดสำรองสำหรับไลน์ผลิต",
    description: "ผลิตชิ้นส่วนจิ๊กและอุปกรณ์จับยึดหลายชุดสำหรับสถานีประกอบในสายการผลิต",
    imageSrc: "/cnc-portfolio/jig-fixture-mass.webp",
    imageAlt: "ตัวอย่างงาน Jig and Fixture งานแมสจำนวนมาก ชุดบล็อกจับยึดสำหรับไลน์ผลิต",
  },
  {
    id: "jig-fixture-project",
    categoryId: "jig-fixture",
    workType: "งานโปรเจกต์",
    title: "Checking Fixture (CF) ตรวจสอบขนาดชิ้นงาน",
    description: "ออกแบบและสร้างชุด Checking Fixture ครบชุดสำหรับตรวจเช็กมิติในสายการผลิต",
    imageSrc: "/cnc-portfolio/jig-fixture-project.webp",
    imageAlt: "ตัวอย่างงาน Checking Fixture (CF) งานโปรเจกต์ ชุดตรวจสอบขนาดชิ้นงาน",
  },
  {
    id: "ict-tester-single",
    categoryId: "ict-tester",
    workType: "งานชิ้นเดียว",
    title: "ชุดทดสอบบอร์ด ICT Tester ตามแบบ PCB",
    description: "ออกแบบและเจาะแผ่นเทสต์พร้อมประกอบพินให้ตรงจุดสัมผัสของบอร์ดอิเล็กทรอนิกส์",
    imageSrc: "/cnc-portfolio/ict-tester-single.webp",
    imageAlt: "ตัวอย่างงาน ICT Tester ชิ้นเดียว ชุดทดสอบบอร์ด PCB ตามแบบ",
  },
  {
    id: "ict-tester-mass",
    categoryId: "ict-tester",
    workType: "งานแมสจำนวนมาก",
    title: "แผ่นเพลทและชุดจับยึด Function Test หลายสถานี",
    description: "ผลิตชิ้นส่วนเทสต์ฟิกซ์เจอร์และบล็อกประคองบอร์ดจำนวนมากสำหรับไลน์อิเล็กทรอนิกส์",
    imageSrc: "/cnc-portfolio/ict-tester-mass.webp",
    imageAlt: "ตัวอย่างงาน Function Test งานแมสจำนวนมาก แผ่นเพลทและชุดจับยึดหลายสถานี",
  },
  {
    id: "ict-tester-project",
    categoryId: "ict-tester",
    workType: "งานโปรเจกต์",
    title: "ชุด Function Test Automation ครบระบบ",
    description: "ออกแบบและประกอบชุดทดสอบอัตโนมัติพร้อมโครงสร้างนิวแมติกส์และชุดควบคุมหน้างาน",
    imageSrc: "/cnc-portfolio/ict-tester-project.webp",
    imageAlt: "ตัวอย่างงาน Function Test Automation งานโปรเจกต์ ชุดทดสอบอัตโนมัติครบระบบ",
  },
] as const;
