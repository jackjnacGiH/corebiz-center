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
export const PILOT_BKK_MODEL_DROPDOWN_GROUP_IDS = new Set<string>([
  "01a27e0c-b6b6-4d78-9953-c3d718a8b51d", // 12x2นิ้ว 305x50x127 เบอร์46-100 หินเจียรสีขาวทรงราบ (4 SKUs)
  "037f10b5-72db-4da0-9b8a-39bdee1a6219", // 5x2"125x50x31.75x15Ex16W เบอร์46-80 หินถ้วยสีขาว (3 SKUs)
  "03dedc1e-70ea-4e42-bcb3-24243229e332", // 16 นิ้ว 405x38x127 เบอร์60-220 หินเจียรราบ สีเขียว (5 SKUs)
  "0451c79b-d7f1-422e-abb5-194a9e48df0b", // 8 นิ้ว 205x20x50.8 เบอร์46-80 หินเจียรราบ สีฟ้า (3 SKUs)
  "06f9a20b-34e2-477b-a2f4-1fd6b987051c", // 6นิ้ว 150x76x31.75 มิล. เบอร์ 36และ60 หินเจียรถ้วยตรง สีชมพู (2 SKUs)
  "07af3e31-43c5-4d5d-88da-269124ac3391", // 8 นิ้ว 205x20x31.75 มิล. เบอร์80 และ 100 หินเจียรทรงราบ สีชมพูเข้ม (2 SKUs)
  "0aa164d1-693b-40b1-a259-4fec50b9a024", // 3นิ้ว 75x38x31.75 เบอร์ 46-80 หินเจียรถ้วยตรง สีขาว (3 SKUs)
  "0b5524dd-9814-4e6a-ba9f-c606749892e7", // 6x2นิ้ว 150x25x31.75 เบอร์80-120 หินเจียรสีเขียวทรงราบ (3 SKUs)
  "0f7be3a5-1825-4e51-a55f-b596850e3af6", // 4x2"100x50x31.75 เบอร์46-80 หินถ้วยสีขาว (3 SKUs)
  "1253a1c1-4129-4bff-b42b-0046b9570298", // 6x2" 150x50x31.75 เบอร์46-80 หินถ้วยสีขาว (3 SKUs)
  "164cf02a-2451-4193-b258-e6a4c36b84b8", // 3นิ้ว 75x38x31.75 มิล. เบอร์ 46 และ60 หินเจียรถ้วยตรง สีเขียว (2 SKUs)
  "1664069e-22ce-4466-b787-69c505b1205d", // 6 นิ้ว 150x13x31.75 มิล. เบอร์ 46-120 หินเจียรราบ สีขาว (5 SKUs)
  "17045be2-9b5e-4088-95b0-4a70973285af", // 12x2นิ้ว 305x50x127 เบอร์46-80 หินเจียรสีฟ้า (3 SKUs)
  "17e9b6ea-f495-4e39-9495-31348c10b5b3", // 7 นิ้ว 180x20x31.75 เบอร์ 46-120 หินเจียรราบ สีขาว (5 SKUs)
  "19358095-ff24-4a9f-9da5-b416647b0eb2", // 12x1นิ้ว 305x25x31.75 เบอร์80-100 หินเจียรสีเขียวทรงราบ (2 SKUs)
  "1aae4448-707f-4c1c-8b20-a25dbc9cc695", // 7 นิ้ว 180x13x31.75 มิล. เบอร์46-100 หินเจียรทรงราบ สีชมพู (4 SKUs)
  "207be33c-3721-43bd-84c1-b5f9bab64cb7", // 5 นิ้ว 125x10x31.75 มิล. เบอร์ 80-100 หินเจียรราบ สีเขียว (3 SKUs)
  "218b34af-2fb7-477e-b5bd-add17b801bef", // 2.4 นิ้ว 65x38x19 เบอร์ 46 และ 60 หินเจียรถ้วยตรง สีขาว (2 SKUs)
  "266ca1c3-a0ff-444b-a4e2-a15e2af021ed", // 8นิ้ว 205x13x50.8 เบอร์ 60-120 หินเจียรราบ สีขาว (3 SKUs)
  "26884d01-6ae1-4c1b-975c-6cd38975fc12", // 8 นิ้ว 205x25x31.75 เบอร์ 46และ80 หินเจียรราบ สีฟ้า (2 SKUs)
  "2ab3aaab-c70c-40de-9e6b-5faff9540934", // 16นิ้ว 405x50x152.4 เบอร์ 46-100 หินเจียรราบ สีขาว (3 SKUs)
  "2b71b5a0-ff0c-47e5-82a8-56a64c33524f", // 7 นิ้ว 180x3.2x31.75 เบอร์ 60 และ 80 หินเจียรราบ สีขาว (2 SKUs)
  "2fecc89d-2dca-4300-a815-d9bc2dbda5d8", // 14นิ้ว 355x38x127 เบอร์ 60-80 หินเจียรราบ สีขาว (2 SKUs)
  "316344fa-4e80-4de5-9169-0baab81ac063", // 7 นิ้ว 180x20x31.75 มิล. เบอร์ 46-100 หินเจียรราบ สีเขียว (4 SKUs)
  "32e08574-e0ca-4d2d-a66e-764968892593", // 8 นิ้ว 205x20x31.75 เบอร์46และ100 หินเจียรราบ สีฟ้า (2 SKUs)
  "34e71d29-1ee7-4212-87b0-2b7d3f89e410", // 8นิ้ว 205x25x50.8 เบอร์ 60-80 หินเจียรราบ สีขาว (2 SKUs)
  "354c17d0-4350-4c6e-9f13-bf3de571f2e6", // 14 นิ้ว 355x50x127 เบอร์ 60-100 หินเจียรราบ สีเขียว (3 SKUs)
  "38f72024-0bf7-415b-b6a0-9f43d4a438cd", // 8 นิ้ว 205x20x31.75 เบอร์ 30-60 หินเจียรราบ สีเทา (4 SKUs)
  "3cbdebac-9ca4-4425-bde8-cca747684d69", // 14นิ้ว 355x50x127 เบอร์46-80 หินเจียรทรงราบ สีชมพู (3 SKUs)
  "3f3b1cd6-c323-4c3a-9639-9f08726c73c3", // 7 นิ้ว 180x25x31.75 เบอร์ 46-80 หินเจียรราบ สีขาว (3 SKUs)
  "404a54cc-fbaa-4f90-8003-b68427404382", // 3นิ้ว 75x38x20 มิล. เบอร์ 60-100 หินเจียรถ้วยตรง สีชมพู (3 SKUs)
  "44b9d1ef-ac4f-4495-ab79-48827e02bafe", // 7 นิ้ว 180x6.4x31.75 มิล. เบอร์60-100 หินเจียรทรงราบ สีชมพูเข้ม (3 SKUs)
  "45bdc3b2-3ad5-4894-85f6-93143852c708", // 14นิ้ว 355X38X127 เบอร์60-100 หินเจียรราบ สีเขียว (3 SKUs)
  "4fe74c49-077c-4f08-9f9c-a4d1dce46f08", // 7 นิ้ว 180x25x31.75 เบอร์ 46-80 หินเจียรราบ สีฟ้า (3 SKUs)
  "5b5889a9-07be-433b-b256-577d8780ce2b", // 8 นิ้ว 205x13x31.75 มิล. เบอร์46-80 หินเจียรทรงราบ สีชมพูเข้ม (3 SKUs)
  "5ba5aa0d-6965-4108-a931-d5882964bedf", // 8 นิ้ว 205x25x31.75 มิล. เบอร์46และ60 หินเจียรทรงราบ สีชมพู (2 SKUs)
  "6136ff22-dccb-4bdd-b9fc-057d9618c068", // 7 นิ้ว 180x20x31.75 เบอร์46/60/120 หินเจียรราบ สีฟ้า (3 SKUs)
  "627070b5-9956-4d13-8ca9-cfa7e6c51ec4", // 6นิ้ว 150x75x31.75 มิล. เบอร์ 60 และ 80 หินเจียรถ้วยตรง สีเขียว (2 SKUs)
  "64d72650-e79b-44ad-b324-8e1b13cd16fb", // 14นิ้ว 355x38x127 เบอร์ 46-100 หินเจียรราบ สีฟ้า (3 SKUs)
  "694da869-dd2a-43d0-a230-1b73794700b7", // 6นิ้ว 150x50x31.75 เบอร์ 46 และ 80 หินเจียรถ้วยตรง สีขาว (2 SKUs)
  "6ae2487d-ed3d-4ee4-aead-0df5e979ea68", // 8 นิ้ว 205x20x31.75 มิล. เบอร์ 46และ60 หินเจียรราบ สีเขียว (2 SKUs)
  "73464555-eaf6-430a-b03d-057c3dc7bbfb", // 7 นิ้ว 180x13x31.75 เบอร์ 46 และ 80 หินเจียรราบ สีเทา (3 SKUs)
  "77b757b2-4705-431d-8bb0-baf44bd53799", // 16 นิ้ว 405x25x152.4 เบอร์ 60-120 หินเจียรสีเขียว (3 SKUs)
  "7843690d-e699-42db-badf-2b6f8f582436", // 16 นิ้ว 405x50x127 มิล. เบอร์46-100 หินเจียรราบ สีฟ้า (4 SKUs)
  "797e437d-6f78-4925-bc32-9e323a54befc", // 12 นิ้ว 305x50x127 เบอร์46-80 หินเจียรราบ สีฟ้า (3 SKUs)
  "7c9cd9d5-5b84-4cc6-8214-f064a498f4f2", // 8 นิ้ว 205x20x50.8มิล. เบอร์80-120 หินเจียรราบ สีเขียว (3 SKUs)
  "825d4be3-9fbf-4ce0-b8cb-baff8ba34c83", // 6x3" 150x76x31.75 เบอร์46-80 หินถ้วยสีขาว (3 SKUs)
  "865fbd39-02f6-4437-9b03-b660c180aa82", // 10นิ้ว 255x25x76 เบอร์60-80 หินเจียรราบ สีฟ้า (2 SKUs)
  "86e92f2c-e5c4-4289-b043-6b483e543c32", // 5นิ้ว 125x50x31.75 มิล. เบอร์ 46-100 หินเจียรถ้วยตรง สีเขียว (4 SKUs)
  "8b173226-bf25-4ccf-8446-7ce7760b103b", // 14 นิ้ว 355x38x127 เบอร์46 และ 100 หินเจียรราบ สีฟ้า (2 SKUs)
  "8d92c9ae-a6a2-48b4-a910-2248a68d7a04", // 16 นิ้ว 405x38x127 เบอร์46-100 หินเจียรราบ สีฟ้า (3 SKUs)
  "8e5d0c9b-b6f5-4fb0-8cb3-8edb12179c68", // 12นิ้ว 305x32x127 เบอร์ 46และ60 หินเจียรราบ สีขาว (2 SKUs)
  "92154b42-331b-437e-9d57-63fcb19fe562", // 4นิ้ว 100x50x20 มิล. เบอร์ 46และ60 หินเจียรถ้วยตรง สีเขียว (2 SKUs)
  "94460be3-23c9-4b9f-a615-fe676d8f9894", // 4 นิ้ว 100x50x31.75 มิล. เบอร์36-100 หินเจียรทรงถ้วยเฉียง สีชมพู (4 SKUs)
  "98df1fc6-5117-40f6-bb44-b282d8486d80", // 3นิ้ว 75x38x12 มิล. เบอร์ 60-100 หินเจียรถ้วยตรง สีชมพู (3 SKUs)
  "9a264c6a-70d3-4266-97e4-82924e663406", // 8นิ้ว 205x10x15.88 มิล เบอร์60-180 หินเจียรทรงจาน สีเทา (3 SKUs)
  "9a9cc210-6d55-409b-82cd-c54fb76e76e0", // 7 นิ้ว 180x13x31.75 มิล. เบอร์46-100 หินเจียรทรงราบ สีชมพูเข้ม (4 SKUs)
  "a01f14fe-100f-487f-8155-4a40218c077c", // 10นิ้ว 255x25x25.4มิล. เบอร์80และ100 หินเจียรราบ สีเขียว (2 SKUs)
  "a1e3b779-1eb7-4913-adbb-81e2b0c86442", // 8 นิ้ว 200x25x31.75 เบอร์ 46-120 หินเจียรราบ สีขาว (4 SKUs)
  "a366f96f-27e3-4e31-98b0-7b7846ced316", // 7 นิ้ว 180x6.4x31.75 มิล. เบอร์60 และ 120 หินเจียรทรงราบ สีชมพู (2 SKUs)
  "a3cb5791-b9df-4110-8b0f-96d10ef25b31", // 10นิ้ว 255x25x31.75 เบอร์ 46-80 หินเจียรราบ สีขาว (3 SKUs)
  "a4a3ed0f-3161-44e6-9c7d-a9eb25855cbd", // 14 นิ้ว 355x38x127 มิล. เบอร์ 46-100 หินเจียรราบ สีฟ้า (3 SKUs)
  "a78cc418-82fd-4abd-a321-464d672ef545", // หินแท่งสีส้ม 38A ขนาด 25x50x150 มิล. เบอร์46-320 Phoenix (5 SKUs)
  "a8321e8c-ac1e-4324-946f-c2de128536fa", // 14x2" 355x50x127 เบอร์46-120 หินเจียรสีขาว (5 SKUs)
  "a9f6daed-e84d-405d-99c9-8e76cf373769", // 12นิ้ว 305X32X127 เบอร์46-80 หินเจียรราบ สีขาว (3 SKUs)
  "b23e9c63-a32e-4aea-9413-190dd3ea613b", // 12 นิ้ว 305x38x127 เบอร์ 46-80 หินเจียรราบ สีขาว (3 SKUs)
  "b2909117-55fb-4602-ab2f-a87bbb8dee46", // 3นิ้ว 75x19x12 เบอร์ 46-80 หินเจียรราบ สีขาว (3 SKUs)
  "b30e04d4-40d4-4af3-bd0a-18c9b55e0ed3", // 12 นิ้ว 305x50x127 เบอร์46 และ 80 หินเจียรราบ สีฟ้า (2 SKUs)
  "b7f093d7-b7db-4bc8-9f53-3f80efa9bc11", // 10นิ้ว 255x25x76 เบอร์ 46-100 หินเจียรราบ สีขาว (4 SKUs)
  "b8812f9b-b0e5-4cd6-aae2-8548e1e86656", // 14นิ้ว 355x32x127 เบอร์ 46-80 หินเจียรราบ สีขาว (3 SKUs)
  "ba0fe922-b523-4cee-85c5-e43ae82de2af", // 7นิ้ว 180x13x31.75 เบอร์ 60-150 หินเจียรราบ สีขาว (5 SKUs)
  "bca284b0-151d-49d3-af12-a82c1618f931", // 8 นิ้ว 205x13x31.75 เบอร์60-100 หินเจียรราบ สีฟ้า (3 SKUs)
  "bd2bff71-482e-4326-a00e-4d49f406a638", // 6x3" 150x76x31.75 เบอร์46-80 หินถ้วยสีขาว (3 SKUs)
  "bd4e88ae-2a3d-4ba2-87ea-007c29873645", // 14 นิ้ว 355X50X127 เบอร์ 60-100 หินเจียรราบ สีฟ้า (4 SKUs)
  "c10a7403-26f9-480c-a6cf-0962892b5d80", // 6นิ้ว 150x50x31.75 มิล. เบอร์ 60และ80 หินเจียรถ้วยตรง สีชมพู (2 SKUs)
  "c13fea83-e9dc-46b6-8235-8f4e3b4d97bd", // 12นิ้ว 305x50x127 เบอร์ 46-80 หินเจียรราบ สีขาว (3 SKUs)
  "c27fc1da-76d3-48ff-bdfb-c57d83eebf20", // 12 นิ้ว 305X25X31.75 เบอร์60-80 หินเจียรทรงราบ สีฟ้า (2 SKUs)
  "c51d1922-2de9-4e37-b58e-76e63e7f1d67", // 4นิ้ว 100x50x31.75 เบอร์ 36-80 หินเจียรถ้วยตรง สีขาว (3 SKUs)
  "c7d143a9-cab9-47d6-9b84-e71773f6d7c1", // 6x4"150x102x31.75 เบอร์ 36-60 หินถ้วยสีขาวทรงกระบอก (3 SKUs)
  "ca9e0357-0e3b-4b8a-9098-833efdfb1bf2", // 8นิ้ว 205x20x50.8 เบอร์ 60 และ 80 หินเจียรราบ สีขาว (2 SKUs)
  "ceb5b2e4-873a-4d56-bea3-1812940696de", // 5 นิ้ว 125x25x31.75 มิล. เบอร์80-120 หินเจียรราบ สีเขียว (3 SKUs)
  "d17fec4a-f38b-4516-b45d-d0d7885568ea", // 16 นิ้ว 405x25x152.4 มิล. เบอร์60-120 หินเจียรราบ สีเขียว (4 SKUs)
  "d3cd3cb5-d479-43c6-ae81-aac7fe89e553", // 12 นิ้ว 305x50x127 เบอร์ 46-80 หินเจียรราบ สีฟ้า (3 SKUs)
  "d703e4d9-2cbe-421c-8ae6-46c5ac22a951", // 4x2" 100x50x31.75 MM. เบอร์46-80 หินถ้วยสีขาว (3 SKUs)
  "de6978c4-d247-46fa-8d2d-769253f8e5c5", // 6x3" 150x76x31.75 เบอร์46-60 หินถ้วยสีขาว (2 SKUs)
  "de6f821a-d6f2-4ae7-93cf-8d70d7f06d16", // 3นิ้ว 75x38x20 มิล. เบอร์ 46 และ 80 หินเจียรถ้วยตรง สีเขียว (2 SKUs)
  "e445d139-b114-42e0-852c-fe2ab8e1003e", // 8 นิ้ว 205x25x31.75 เบอร์ 46-100 หินเจียรราบ สีขาว (3 SKUs)
  "e5687569-552c-464e-843c-e4bba230d9f9", // หินแท่งสีขาว ขนาด 25x50x150 มิล. Phoenix (5 SKUs)
  "e801e75a-e3ce-45ef-af7a-2d56c55f12a8", // 7 นิ้ว 180x6.4x31.75 เบอร์ 46-220 หินเจียรราบ สีขาว (4 SKUs)
  "e8988b73-7273-46f5-bd9b-2c7bb3d2068d", // 8 นิ้ว 205x25x50.8 เบอร์46-100 หินเจียรราบ สีฟ้า (4 SKUs)
  "efc0f835-fa01-44fa-ad39-e3bb370b27f8", // 12 นิ้ว 305x38x127 เบอร์ 60-120 หินเจียรราบ สีเขียว (3 SKUs)
  "f5073ab4-c061-4f9c-b727-87d9cbc508e8", // 5x3" 125x75x31.75 เบอร์46-80 หินถ้วยสีขาว (3 SKUs)
  "f99b081f-1964-4e17-b9b6-07eaa2a17121", // 6 นิ้ว 150x20x31.75 เบอร์ 60-100 หินเจียรราบสีขาว (3 SKUs)
  "fd148bed-6c70-4417-883e-f394c6243794", // 8 นิ้ว 205x25x31.75 มิล. เบอร์46-320 หินเจียรราบ สีเขียว (3 SKUs)
  "ffb1aa0b-f77b-4fc2-b892-5d7c834dd4a6", // 8นิ้ว 205x13x50 เบอร์ 60 และ 100 หินเจียรราบ สีขาว (2 SKUs)
  // Subgroup 1A (16 BKK groups)
  "252851a8-8cf3-4efa-ae02-52e5f2bf29b3", // 7นิ้ว 180x13x31.75 มิล หินเจียราบ สีส้ม (4 SKUs)
  "262dd5f9-dbf2-4371-9906-7c04ab5149ef", // 8นิ้ว 205x25x50.8 หินเจียรราบ สีเทา (3 SKUs)
  "36d64cde-987f-4fb7-a302-a26587f91742", // 8นิ้ว 205x13x31.75 หินเจียรราบ สีเทา (2 SKUs)
  "3b61a6ec-6423-428c-8381-ad31ce6eee75", // 8นิ้ว 205x20x50.8 มิล หินเจียรราบ สีส้ม (2 SKUs)
  "425612e4-944d-4856-b85b-231429caa8f6", // 12x1"305X25X76.2 หินเจียรสีขาวทรงราบ (4 SKUs)
  "4d6fcd43-095d-460a-81cc-c27b30ee1b92", // 14นิ้ว 355x38x76 หินเจียรราบ สีเทา (2 SKUs)
  "54b50ce2-799b-4c7c-9411-0c99de735847", // 6 นิ้ว 150x25x31.75 มิล. หินเจียรราบ สีขาว-เขียว-ส้ม (6 SKUs)
  "78ed3ef2-0eda-439a-9607-0ff409b37507", // 8นิ้ว 205x19x31.75 มิล หินเจียราบ สีส้ม (2 SKUs)
  "7c642907-19f7-46d3-887f-409902faad74", // 8นิ้ว 205x13x31.75 หินเจียรราบ สีขาว (4 SKUs)
  "9e20769e-1503-446d-97ff-1720e5c5c824", // 6 นิ้ว 150x20x31.75 มิล หินเจียราบ สีส้ม (4 SKUs)
  "a00b46da-6ced-4a13-821c-d06f552d8685", // 8นิ้ว 205x25x31.75 มิล หินเจียรราบ สีส้ม (3 SKUs)
  "a0eff469-42b5-45ed-a75d-97e6775ffc48", // 8x1" 205X20X31.75MM หินเจียรสีขาวทรงราบ (4 SKUs)
  "e61383d0-89bb-4dd9-9e7e-27269e228f7f", // 16x2" 405X50X127 หินเจียรสีเขียวทรงราบ (5 SKUs)
  "e8c93e9f-9d33-471f-b359-2a1635339c9d", // 8X1" 205x20x31.75 หินเจียรสีส้มทรงราบ (2 SKUs)
  "f9527692-1a56-4549-87f6-8f815af2eac0", // 7 นิ้ว 180x20x31.75 มิล หินเจียราบ สีส้ม (2 SKUs)
  "fa39d298-eb1d-499c-a0a8-aa48c1148949", // 7 นิ้ว 180x6.4x31.75 หินเจียรราบ สีฟ้า (6 SKUs)
  // Subgroup 1B (1 BKK 5-digit grit group)
  "9eb6bf78-2504-4ba8-b4b5-d6e250e3ce55", // ครีมขัดเพชร รุ่น Best Diamond (#200-#60000)
  // Subgroup 1C (3 BKK DB-fixed grit-range groups)
  "144e6a51-c649-408d-a2c2-cb0d509b81c8", // 12นิ้ว 305x32x127 หินเจียรราบ สีฟ้า
  "1d447a05-dc03-457b-bcbf-cc8e717deb79", // 3 นิ้ว 75x13x31.75 มิล หินเจียรราบ สีส้ม
  "c3d5e90b-d616-4fa1-8921-a09d8da81be3", // ผงเพชร
  // Part 2A (6 clean non-range BKK grit groups)
  "0f8b3df4-38a4-4cf1-8beb-64b264ebc170", // 14นิ้ว 355x38x127 หินเจียรทรงราบ สีชมพู
  "26d996b8-cbae-41f7-bb01-fc30a20e1d95", // 5 นิ้ว 125x25x31.75 หินเจียรราบ สีขาว
  "963386a4-a8b5-41d3-8eb8-4b81606f4459", // 6นิ้ว 150x13x31.75 หินเจียรราบ สีขาว
  "fd5fa743-d756-427e-b712-969b1570c773", // 7นิ้ว 180x50x31.75 หินเจียรราบ สีขาว
  "8621ae47-676d-475c-aab6-4dd831521613", // 10 นิ้ว 250x25x32 มิล. หินเจียรราบ สีเขียว
  "165ef566-46ed-403e-964a-be74ecec0711", // แปรงทองเหลือง UHT30
  // Part 2B-grit (4 BKK grit groups)
  "ab50df6f-26f6-4085-80fb-16d8c88c7c70", // ตะไบเพชรแบน PF-101 รุ่น Best Diamond (บรรจุ 1 ชิ้น)
  "f59a2fcc-440b-4369-9305-a307eeb07d15", // ตะไบเพชรแบน PF-201 รุ่น Best Diamond
  "a573889c-ddaa-4005-b5e3-198be7d2f6bc", // ครีมขัดเงา Best Diamond
  "da0542d9-28ba-4fcc-8ab7-72aec95218ba", // 10 นิ้ว 255x25x76.2 หินเจียรราบ เบอร์ 60 สีขาว/ส้ม
  // Part 3A (5 newly created BKK grit groups)
  "761d97ce-5170-4650-a35f-e660df9dccd3", // 7 นิ้ว 180x6x31.75 หินเจียรราบ สีเทา (32A-46/100)
  "6eceb92d-cbc0-49d1-8c94-7186b71dfad0", // ตะไบเพชรท้องปลิง PF-102 (120..800)
  "7dc7c256-3d52-48fd-9e1a-769f21101160", // ตะไบเพชรกลม PF-103 (120..600)
  "0c9c3a72-1a00-4cff-832b-42c2e44b82a9", // ตะไบเพชร PF-20 (5 ชิ้น/ชุด) (100/120-CN)
  "3b51aefd-9a27-4336-b956-bb6494d4b196", // 12นิ้ว 305x38x127 หินเจียรราบ สีฟ้า (D46J5-46/60/80)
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

function extractSizeFromText(raw: string, pilotMode = false): { size: string; sizeLabel: string } | null {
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

  // 4b. Pilot shorthand compound inch (e.g. 12x2นิ้ว, 5x2", 6x3", 14x2", 12x1นิ้ว, 6x4", 5x3", 4x2")
  if (pilotMode) {
    const mShorthandInch2d = raw.match(
      /(?:^|[^\d.])(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\/\d+|\.\d+)?)\s*(?:"|นิ้ว)/i,
    );
    if (mShorthandInch2d) {
      const size = `${mShorthandInch2d[1]}"x${mShorthandInch2d[2]}"`;
      return { size, sizeLabel: `${mShorthandInch2d[1]}" × ${mShorthandInch2d[2]}"` };
    }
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

function extractPilotModelToken(
  product: Pick<SProduct, "sku" | "name_th" | "name_en">,
): string | null {
  const sku = product.sku.trim();
  const mStd = sku.match(/^BKK-\d+-\d+-(.+)$/i);
  if (mStd) {
    const token = mStd[1].replace(/^-+/, "").trim();
    if (token) return token;
  }
  const mNamed = sku.match(/^BKK-\d+-((?:PF|PDR|MCP|PL|UHT\d+)-.+)$/i);
  if (mNamed) {
    const token = mNamed[1].trim();
    if (token) return token;
  }
  return extractModelToken(product);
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
  /\s*(?:#\s*\d{1,5}(?:,\d{3})?\s*[-–/]\s*#?\s*\d{1,5}(?:,\d{3})?(?:\s*[-–/]\s*#?\s*\d{1,5}(?:,\d{3})?)*|เบอร์\s*\d{1,5}(?:,\d{3})?\s*[-–/]\s*\d{1,5}(?:,\d{3})?(?:\s*[-–/]\s*\d{1,5}(?:,\d{3})?)*|เบอร์\s*\d{1,5}(?:,\d{3})?\s*และ\s*\d{1,5}(?:,\d{3})?)/gu;
const TRAILING_SINGLE_GRIT_RE = /\s+เบอร์\s*\d{1,6}[A-Za-z0-9]*\s*$/u;

function stripGritRangeTokens(raw: string): string {
  return raw
    .replace(GRIT_RANGE_TOKEN_RE, " ")
    .replace(/\s*\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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
  const m = cleaned.match(stripRanges ? /#\s*(\d{1,6})\b/ : /#\s*(\d{1,4})\b/);
  if (m) return Number(m[1]);
  const mThai = cleaned.match(stripRanges ? /เบอร์\s*(\d{1,6})(?:\b|[A-Za-z])/ : /เบอร์\s*(\d{1,4})\b/);
  if (mThai) return Number(mThai[1]);
  return null;
}

function extractGritFromSpec(
  spec: SProduct["spec"] | undefined,
  allowHighGrit = false,
): number | null {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return null;
  const attrs = (spec as Record<string, unknown>).attributes;
  if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) return null;
  const attrsRec = attrs as Record<string, unknown>;
  const maxGrit = allowHighGrit ? 100000 : 9999;
  for (const key of ["ความละเอียด(เบอร์)", "เบอร์"]) {
    const rawVal = attrsRec[key];
    if (typeof rawVal === "number" && Number.isFinite(rawVal) && rawVal >= 0 && rawVal <= maxGrit) {
      return Math.trunc(rawVal);
    }
    if (typeof rawVal !== "string") continue;
    const val = rawVal.trim();
    if (!val) continue;
    if (/\d+\s*[-–/]\s*\d+|\d+\s*และ\s*\d+/.test(val)) continue;
    const m = val.match(allowHighGrit ? /^#?\s*(\d{1,6})(?:\b|[A-Za-z])/ : /^#?\s*(\d{1,4})(?:\b|[A-Za-z])/);
    if (m) {
      const n = Number(m[1]);
      if (n <= maxGrit) return n;
    }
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
  const accurate = Boolean(opts?.accurateGritFromSpec);
  const grpSingleSize =
    grp && !/\d\s*"\s*-\s*\d/.test(grp) && !/\[.*,.*\]/.test(grp)
      ? extractSizeFromText(grp, accurate)
      : null;

  const sizeInfo =
    extractSizeFromText(th, accurate) ??
    extractSizeFromText(en, accurate) ??
    grpSingleSize ?? { size: "มาตรฐาน", sizeLabel: "มาตรฐาน" };
  const rawGrit = accurate
    ? extractGritFromText(th, true) ?? extractGritFromSpec(p.spec, true) ?? extractGritFromText(en, true)
    : extractGritFromText(th, false) ?? extractGritFromText(en, false);
  const density = extractDensityFromText(th) ?? extractDensityFromText(en);
  const color = extractColorFromText(th) ?? extractColorFromText(en);
  const variantType = extractVariantTypeFromText(th) ?? extractVariantTypeFromText(en);

  return {
    size: sizeInfo.size,
    sizeLabel: sizeInfo.sizeLabel,
    grit: rawGrit !== null ? rawGrit : accurate ? 999999 : 9999,
    hasGrit: rawGrit !== null,
    density,
    color,
    variantType,
  };
}

function extractTrailingModelNumber(size: string): number {
  const afterHyphen = size.match(/\([^)]*-[^\d)]*(\d+)[^-)]*\)$/);
  if (afterHyphen) return Number(afterHyphen[1]);
  const fallback = size.match(/\([^)]*(\d+)[^0-9)]*\)$/);
  return fallback ? Number(fallback[1]) : 0;
}

function sizeSortTuple(size: string): number[] {
  const modelNum = extractTrailingModelNumber(size);
  // Pure numeric inch ("2", "5", "6", "12")
  if (/^\d+(?:\.\d+)?$/.test(size)) {
    return [0, Number(size), 0, 0, 0];
  }
  // Yard roll (2"x50Y)
  const yard = size.match(/^(\d+(?:\.\d+)?)"x(\d+)Y/i);
  if (yard) {
    return [1, Number(yard[1]), Number(yard[2]), 0, 0];
  }
  // Compound inch (4"x1/2", 6"x1", 6"x2", 12"x2")
  const inch2d = size.match(/^(\d+(?:\.\d+)?)"x(\d+(?:\/\d+|\.\d+)?)"/i);
  if (inch2d) {
    return [2, Number(inch2d[1]), parseFractionOrFloat(inch2d[2]), modelNum, 0];
  }
  // 3D metric (10x9x3mm, 20x25x6mm)
  const m3d = size.match(/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)mm/i);
  if (m3d) {
    return [3, Number(m3d[3]), Number(m3d[1]), Number(m3d[2]), modelNum];
  }
  // 2D metric (10x330mm, 20x520mm)
  const m2d = size.match(/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)mm/i);
  if (m2d) {
    return [4, Number(m2d[1]), Number(m2d[2]), modelNum, 0];
  }
  // Bare model codes without parentheses (e.g. PF-101-เบอร์120, PF-20-100-CN, PDR-60000, MCP-5000)
  if (/^[A-Za-z][A-Za-z0-9]*-/.test(size)) {
    const parts = size.split("-");
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const dm = parts[i].match(/(\d+)/);
      if (dm) {
        return [5, Number(dm[1]), 0, 0, 0];
      }
    }
  }
  const firstNum = size.match(/(\d+(?:\.\d+)?)/);
  if (firstNum) {
    return [5, Number(firstNum[1]), modelNum, 0, 0];
  }
  return [9, Number.MAX_SAFE_INTEGER, 0, 0, 0];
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
      rowSortValue = dNum * 10000 + (item.hasGrit ? item.grit : pilotMode ? 999999 : 9999);
    } else if (item.hasGrit) {
      rowKey = `grit:${item.grit}`;
      rowLabel = `#${item.grit}`;
      rowSubLabel = isSharkWoodScale ? SHARK_WOOD_EQUIV[item.grit] : undefined;
      rowSortValue = item.grit;
    } else {
      const fallback = item.color ?? item.variantType ?? item.density ?? item.product.sku;
      rowKey = `attr:${fallback}`;
      rowLabel = fallback;
      rowSortValue = pilotMode ? 999999 : 9999;
    }

    return {
      ...item,
      rowKey,
      rowLabel,
      rowSubLabel,
      rowSortValue,
    };
  });

  // Pilot single-size multi-model promotion: keep true grit rows (#46, #60, #80) while
  // differentiating size/model selector options as e.g. 10" (W-46), 10" (W-60), 10" (W-80).
  // Runs before semantic collision pass 1 so multi-color pilot groups (e.g. 54b50ce2) promote
  // their model token cleanly instead of splitting base size first.
  if (pilotMode && variants.length > 1) {
    const distinctBaseSizes = new Set(variants.map((v) => v.size));
    if (distinctBaseSizes.size === 1) {
      const modelTokens = variants.map((v) => extractPilotModelToken(v.product));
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
