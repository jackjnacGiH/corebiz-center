import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { scoreProductCandidate, buildScoredProductSelection, productModelSearchRoot } from "../supabase/functions/_shared/product-match-score.mjs";
import { productSearchDisposition, shouldSuppressToolForProductSearch, matchesExplicitProductVariant, buildProductSelection } from "../supabase/functions/_shared/product-selection.mjs";
import { pendingProductQuestion } from "../supabase/functions/_shared/product-turn-context.mjs";
import { guardNumericSellingPriceAnswer } from "../supabase/functions/_shared/price-answer-guard.mjs";
import { guidedExactProductAnswer } from "../supabase/functions/_shared/guided-product-selection.mjs";
import { messengerQuickReplies, pageEvents } from "../supabase/functions/_shared/facebook-channel.mjs";
import { extractQuickReplies as sharedExtractQuickReplies } from "../supabase/functions/_shared/line-quick-reply.mjs";

const product = { sku: "2020000992", name_th: 'กระดาษทรายกลมสักหลาด SA331 5" #1500', name_en: 'DEERFOS Velcro Sanding Disc 5" #1500', brand: "DEERFOS" };
const generic = { candidateProductType: "sanding_disc" };
const exactType = { requestedProductType: "sanding_disc", candidateProductType: "sanding_disc" };
const query = 'กระดาษทราย DEERFOS SA331VC 5" #1500';
const score = (q = query, p = product, identity = generic) => scoreProductCandidate(q, p, identity);
const result = () => buildScoredProductSelection(query, [{ product, match: score() }]);

test("SA331VC: compatible model evidence requires customer confirmation", () => {
  assert.equal(score().score, 85);
  assert.equal(score().eligible, true);
  assert.equal(score().model_relation, "suffix_unconfirmed");
  assert.equal(score(query, product, exactType).score, 90);
  assert.equal(productModelSearchRoot(query), "SA331");
  assert.equal(productSearchDisposition(result()), "needs_selection");
  assert.deepEqual(result().products, []);
  assert.equal(result().clarification_candidates[0].sku, product.sku);
  assert.match(pendingProductQuestion(result()), /SA331VC.*ต่างกัน/);
});
test("exact model and full evidence scores 100; absent brand does not get points", () => {
  assert.equal(score(query.replace("SA331VC", "SA331"), product, exactType).score, 100);
  assert.equal(score(query.replace("DEERFOS", "")).score, 75);
  assert.equal(score(query.replace("DEERFOS", "")).eligible, true);
  assert.equal(score('กระดาษทรายกลมสักหลาด SA331VC 5" #1500', product, exactType).score, 80);
});
for (const [label, q, p, identity, conflict] of [
  ["wrong size", query.replace('5"', '6"'), product, generic, "size"],
  ["wrong grit", query.replace("#1500", "#120"), product, generic, "grit"],
  ["wrong backing", query + " หลังกาว", product, generic, "backing"],
  ["wrong holes", query + " 6 รู", { ...product, name_th: product.name_th + " ไม่มีรู" }, generic, "holes"],
  ["wrong brand", query.replace("DEERFOS", "MIRKA"), product, generic, "brand"],
  ["neighbour model", query.replace("SA331VC", "SA332"), product, generic, "model"],
  ["prefix-only model", query.replace("SA331VC", "SA3310"), product, generic, "model"],
  ["different suffixes", query, { ...product, name_th: product.name_th.replace("SA331", "SA331PSA") }, generic, "model"],
  ["wrong type", query, product, { ...generic, requestedProductType: "flap_disc" }, "type"],
  ["wrong family", query, product, { ...generic, requestedFamily: "belt", candidateFamily: "disc" }, "family"],
  ["wrong SKU", query + " 2020000993", product, generic, "sku"],
  ["unknown candidate size", query, { ...product, name_th: product.name_th.replace('5"', '') }, generic, "size_unverified"],
]) test(label + " is rejected regardless of weighted total", () => {
  const match = score(q, p, identity);
  assert.ok(match.conflicts.includes(conflict));
  assert.equal(match.eligible, false);
  assert.equal(buildScoredProductSelection(q, [{ product: p, match }]), null);
});
test("model and product class can offer a choice when size and grit are unknown", () => {
  assert.equal(score('กระดาษทราย DEERFOS SA331VC').eligible, true);
  assert.equal(score("SA331VC").eligible, false);
  assert.equal(score('5" #1500').eligible, false);
  assert.equal(matchesExplicitProductVariant('SA331 5 นิ้ว #1500', product), true);
  assert.equal(matchesExplicitProductVariant('SA331 5 นิ้ว #150', product), false);
  const selection = buildProductSelection("SA331", [product, { ...product, name_th: product.name_th.replace('5" #1500', '6" #120') }]);
  assert.deepEqual(selection.missing_fields, ["size", "grit"]);
});
test("rank compatible options by score without a score cutoff and exclude conflicting items", () => {
  const candidates = [20, 45, 55, 75, 90, 100].map((points, i) => ({
    product: { ...product, sku: String(i) },
    match: { ...score(), score: points, eligible: points !== 100 },
  }));
  const selected = buildScoredProductSelection(query, [...candidates, candidates[3]]);
  assert.deepEqual(selected.clarification_candidates.map(c => c.match_score), [90, 75, 55, 45, 20]);
});
test("pending selection blocks lead, price, billing and quotation tools", () => {
  for (const name of ["capture_lead", "get_exact_price", "request_quote", "link_quote_customer"]) {
    assert.equal(shouldSuppressToolForProductSearch(name, productSearchDisposition(result())), true);
  }
});
test("deterministic offer survives numeric price guard without inventing a price", () => {
  const answer = pendingProductQuestion(result());
  const guarded = guardNumericSellingPriceAnswer({ query, answer, lang: "th", exactPriceResults: [] });
  assert.equal(guarded.answer, answer);
  assert.equal(guarded.guarded, false);
});
test("LINE shows a button even for one candidate; it sends the exact product name", () => {
  const extract = sharedExtractQuickReplies;
  const buttons = extract(pendingProductQuestion(result()));
  assert.equal(extract(`1. ${product.name_th}`).items.length, 1);
  assert.equal(buttons.items[0].action.text, product.name_th);
  assert.match(buttons.items[0].action.label, /SA331 #1500/);
  const unverifiedCode = extract('ข้อมูลสินค้าในระบบยังไม่ยืนยันรหัส 7447 กรุณาเลือกยืนยันรายการก่อนทำใบเสนอราคา\n1. ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท 6นิ้วx10M. #320');
  assert.equal(unverifiedCode.items[0].action.text, 'ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท 6นิ้วx10M. #320');
  const guided = extract('เลือกเบอร์ค่ะ\n1. กระดาษทรายกลมหลังกาว PS36 5" #60\n2. กระดาษทรายกลมหลังกาว PS36 5" #80');
  assert.deepEqual(guided.items.map(item => item.action.label), ["1. PS36 #60", "2. PS36 #80"]);
  assert.equal(guided.items[1].action.text, 'กระดาษทรายกลมหลังกาว PS36 5" #80');
  const paged = extract('ตัวเลือกสินค้า หน้า 1/2\n1. กระดาษทรายกลมหลังกาว PS36 5" #80\n11. แสดงเพิ่มเติม');
  assert.deepEqual(paged.items.map(item => item.action.text),
    ['กระดาษทรายกลมหลังกาว PS36 5" #80', 'แสดงเพิ่มเติม']);
  const backings = extract('เลือกแบบค่ะ\n1. จานทรายหลังอ่อน 4 นิ้ว\n2. จานทรายหลังแข็ง 4 นิ้ว');
  assert.deepEqual(backings.items.map(item => item.action.label), ["1. หลังอ่อน", "2. หลังแข็ง"]);
  assert.equal(backings.items[0].action.text, "จานทรายหลังอ่อน 4 นิ้ว");
  const quote = extract(guidedExactProductAnswer({ ...product, unit: "ชิ้น", stock: 0 }, 200,
    { ok: true, exact_match: true, sku: product.sku, quantity: 200, unit_price: 7, line_total: 1400 }));
  assert.deepEqual(quote.items.map(item => item.action.text), ["ต้องการใบเสนอราคา", "ไม่ต้องการ"]);
  assert.deepEqual(quote.items.map(item => item.action.label), ["1. ต้องการใบเสนอราคา", "2. ไม่ต้องการ"]);
  const models = extract('เลือกรุ่นค่ะ\n1. จานทรายหลังอ่อน Eco 4" 46P\n2. จานทรายหลังอ่อน CS310X 48P 4"');
  assert.deepEqual(models.items.map(item => item.action.label), ["1. Eco", "2. CS310X"]);
  const longName = "กระดาษทราย".repeat(12);
  assert.equal(extract(`1. ${longName}`).items[0].action.text, longName);
  const allGrits = [40, 60, 80, 100, 120, 150, 180, 220, 240, 280, 320, 400, 500, 600, 800, 1000, 1200, 1500, 2000];
  const fullList = allGrits.map((grit, index) => `${index + 1}. กระดาษทรายกลมสักหลาด SA331 5" #${grit}`).join("\n");
  const fullListButtons = extract(fullList);
  assert.equal(fullListButtons.items.length, 13);
  assert.equal(fullListButtons.items[12].action.text, 'กระดาษทรายกลมสักหลาด SA331 5" #500');
  const firstPage = `${allGrits.slice(0, 10).map((grit, index) => `${index + 1}. กระดาษทรายกลมสักหลาด SA331 5" #${grit}`).join("\n")}\n11. แสดงเพิ่มเติม`;
  const firstPageButtons = extract(firstPage);
  assert.equal(firstPageButtons.items.length, 11);
  assert.equal(firstPageButtons.items[10].action.text, "แสดงเพิ่มเติม");
  const secondPage = allGrits.slice(10).map((grit, index) => `${index + 1}. กระดาษทรายกลมสักหลาด SA331 5" #${grit}`).join("\n");
  const secondPageButtons = extract(secondPage);
  assert.equal(secondPageButtons.items.length, 9);
  assert.equal(secondPageButtons.items[7].action.text, 'กระดาษทรายกลมสักหลาด SA331 5" #1500');
  assert.equal(extract("ไม่มีตัวเลือก"), undefined);
});

test("LINE and Messenger preserve sequential staff option after one to five products", () => {
  const extract = sharedExtractQuickReplies;
  for (const [option, titleBody] of [
    ["ไม่มีสินค้าที่ต้องการในตัวเลือก", "ไม่มีในตัวเลือก"],
    ["None of these products match", "None of these"],
  ]) {
    for (let count = 1; count <= 5; count++) {
      const nextNum = count + 1;
      const title = `${nextNum}. ${titleBody}`;
      const products = Array.from({ length: count }, (_, i) => `สินค้า SA331 #${40 + i * 20}`);
      const answer = [...products.map((name, i) => `${i + 1}. ${name}`), `${nextNum}. ${option}`].join("\n");
      const line = extract(answer).items;
      const messenger = messengerQuickReplies(answer);
      assert.deepEqual(line.map(item => item.action.text), [...products, option]);
      assert.deepEqual(messenger.map(item => item.payload), [...products, option]);
      assert.equal(line.at(-1).action.label, title);
      assert.equal(messenger.at(-1).title, title);
      const events = pageEvents({ object: "page", entry: [{ id: "test-page", messaging: [{
        sender: { id: "test-customer" },
        message: { mid: "test-message", text: title, quick_reply: { payload: messenger.at(-1).payload } },
      }] }] }, "test-page");
      assert.equal(events[0].text, option);
    }
  }
  assert.equal(messengerQuickReplies("1. สินค้า SA331 #40\n6. สินค้า SA331 #60").length, 1);

  const disambiguated = extract([
    'ตัวเลือกสินค้า',
    '1. กระดาษทรายกลมสักหลาด SA331 2"',
    '2. กระดาษทรายกลมสักหลาด SA331 3"',
    '3. ไม่มีสินค้าที่ต้องการในตัวเลือก',
  ].join("\n")).items;
  assert.deepEqual(disambiguated.map((item) => item.action.label), [
    '1. SA331 2"', '2. SA331 3"', '3. ไม่มีในตัวเลือก',
  ]);

  for (const [moreText, moreTitle, noMatchText, noMatchTitle] of [
    ["แสดงเพิ่มเติม", "6. แสดงเพิ่มเติม", "ไม่มีสินค้าที่ต้องการในตัวเลือก", "7. ไม่มีในตัวเลือก"],
    ["Show more", "6. Show more", "None of these products match", "7. None of these"],
  ]) {
    const five = Array.from({ length: 5 }, (_, i) => `สินค้า SA331 #${40 + i * 20}`);
    const pagedMenu = [
      ...five.map((name, i) => `${i + 1}. ${name}`),
      `6. ${moreText}`,
      `7. ${noMatchText}`,
    ].join("\n");
    const linePaged = extract(pagedMenu).items;
    const msgPaged = messengerQuickReplies(pagedMenu);
    assert.deepEqual(linePaged.map((item) => item.action.text), [...five, moreText, noMatchText]);
    assert.deepEqual(msgPaged.map((item) => item.payload), [...five, moreText, noMatchText]);
    assert.equal(linePaged[5].action.label, moreTitle);
    assert.equal(msgPaged[5].title, moreTitle);
    assert.equal(linePaged[6].action.label, noMatchTitle);
    assert.equal(msgPaged[6].title, noMatchTitle);
  }
});

test("Messenger history retains product menu option 6 and identifies staff turns", async () => {
  const source = readFileSync(new URL("../supabase/functions/facebook-webhook/index.ts", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("async function recentHistory("), source.indexOf("async function askCoreBiz("));
  const history = new Function(stripTypeScriptTypes(block) + "\nreturn recentHistory;")();
  const intro = "รายละเอียดสินค้าที่พบ ".repeat(65);
  const offer = `${intro}\nตัวเลือกสินค้า\n1. สินค้า SA331 #40\n2. ไม่มีสินค้าที่ต้องการในตัวเลือก`;
  assert.ok(offer.length > 1_200 && offer.length < 4_500);
  const rows = [
    { sender_type: "customer", external_msg_id: "later", content: "ข้อความถัดไป" },
    { sender_type: "customer", external_msg_id: "current", content: "6" },
    { sender_type: "bot", external_msg_id: null, content: offer },
    { sender_type: "agent", external_msg_id: null, content: "แจ้งรายละเอียดสินค้าได้เลยค่ะ" },
    { sender_type: "bot", external_msg_id: null, content: intro },
  ];
  const query = {
    select() { return this; }, eq() { return this; }, order() { return this; },
    limit() { return { data: rows.slice(), error: null }; },
  };
  const admin = { from: () => query };
  assert.deepEqual(await history(admin, "room", "current"), [
    { role: "assistant", content: intro.slice(0, 1_200) },
    { role: "assistant", content: "[เจ้าหน้าที่]\nแจ้งรายละเอียดสินค้าได้เลยค่ะ" },
    { role: "assistant", content: offer },
  ]);
  assert.deepEqual(await history(admin, "room", "missing"), []);
});
