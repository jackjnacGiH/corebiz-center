import assert from "node:assert/strict";
import test from "node:test";
import { approvedMaster, criticalIntent, hasCriticalClaim, inspectImageTurn, isCreditTermInquiry, isMapLocationQuery, isPureAckText, isStandaloneCustomerInfo, isUnswitchedThaiKeyboardText, redactCriticalMetadata, renderApprovedMaster, resolveCriticalReply } from "../supabase/functions/_shared/critical-company-info.mjs";
import { prepareCriticalSourceBinding } from "../supabase/functions/_shared/prepare-critical-source-binding.mjs";
import { approver, conversationId, database, snapshot, sourceFixture } from "./helpers/critical-company-fixtures.mjs";

const request = (extra = {}) => ({ query: "ขอเลขที่บัญชีชำระค่าสินค้าค่ะ", answer: "", conversationId, channel: "line", lang: "th", ...extra });

test("natural Thai/English critical requests and customer billing remain distinct", () => {
  for (const query of ["ขอเลขที่บัญชีชำระค่าสินค้าค่ะ", "ขอเลขบัญชีค่ะ", "บัญชีสำหรับโอนเงิน", "โอนค่าสินค้าไปที่ไหน", "พร้อมเพย์", "Please send bank details", "What is your account number?", "How do I pay?"]) assert.equal(criticalIntent(query), "payment", query);
  for (const query of ["ชื่อบริษัทอะไรคะ", "ขอชื่อและที่อยู่บริษัท", "ขอที่อยู่จดทะเบียน", "ขอโลเคชั่น", "ขอพิกัดร้าน", "Your company name please", "What is your registered address?"]) assert.equal(criticalIntent(query), "company", query);
  for (const query of ["โอนแล้วค่ะ", "ส่งสลิปให้ค่ะ", "หลักฐานการชำระเงิน", "I sent a payment receipt"]) assert.equal(criticalIntent(query), "payment_receipt", query);
  for (const query of ["ขอราคา SA331", "ชื่อบริษัท: บริษัทลูกค้าทดสอบ ที่อยู่: ทดสอบ เลขผู้เสียภาษี: ทดสอบ", "my company needs a quote"]) assert.equal(criticalIntent(query), null, query);
});

test("outbound source previews and tool metadata cannot leak unapproved critical values", () => {
  const result = redactCriticalMetadata({ type: "done", sources: [
    { source_path: "faq/เลขบัญชี.md", content_preview: "unapproved data" },
    { source_path: "products.md", content_preview: "product details" },
  ], tool_calls: [
    { name: "capture_lead", args: { note: "Bank account: INVENTED" }, result_summary: "Bank account: INVENTED" },
    { name: "get_product_detail", args: { sku: "2020004210" }, result_summary: JSON.stringify({ sku: "2020004210" }) },
  ] });
  assert.equal(result.sources.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /INVENTED|unapproved data/);
  assert.equal(result.tool_calls[1].args.sku, "2020004210");
});

test("approved values are byte-exact, with labels localized but no field translation", async () => {
  const master = snapshot();
  for (const lang of ["th", "en"]) {
    const db = database(await sourceFixture());
    const result = await resolveCriticalReply(db, request({ lang }));
    assert.equal(result.state, "approved_master");
    assert.equal(result.answer, renderApprovedMaster(master.records[0], "payment", lang));
    for (const value of [master.records[0].legal_name, master.records[0].registered_address, ...Object.values(master.records[0].bank_accounts[0])]) assert.ok(result.answer.includes(value));
    assert.equal(db.calls.length, 0);
    assert.deepEqual(db.reads, ["org_settings", "knowledge_chunks", "profiles"]);
  }
});

test("no master, unapproved, conflicting, expired, incomplete and unsafe values fail closed", async () => {
  const invalid = [null, {}, { ...snapshot(), schema_version: 2 }];
  for (const mutate of [
    row => { row.status = "draft"; }, row => { row.active = false; },
    row => { row.approved_by = "unknown"; }, row => { row.approved_at = "2098-01-01"; },
    row => { row.valid_until = "2025-01-01"; }, row => { row.legal_name = ""; },
    row => { row.bank_accounts = []; }, row => { row.registered_address = "https://example.invalid/account"; },
    row => { row.legal_name = "**rewritten**"; }, row => { row.registered_address = " first line"; },
  ]) { const value = snapshot(); mutate(value.records[0]); invalid.push(value); }
  const conflict = snapshot(); conflict.records.push({ ...conflict.records[0], revision: "different" }); invalid.push(conflict);
  const draftConflict = snapshot(); draftConflict.records.push({ ...draftConflict.records[0], status: "draft" }); invalid.push(draftConflict);
  for (const master of invalid) {
    const db = database({ master });
    const result = await resolveCriticalReply(db, request());
    assert.equal(result.state, "queued");
    assert.equal(result.answer.includes(snapshot().records[0].bank_accounts[0].account_number), false);
    assert.match(result.answer, /กำลังรอเจ้าหน้าที่รับเรื่อง/);
    assert.equal(db.calls[0].args.p_kind, "ops.critical_company_review");
  }
  for (const person of [{ ...approver, role: "staff" }, { ...approver, is_active: false }, { ...approver, id: conversationId }]) assert.equal(approvedMaster(snapshot(), person), null);
});

test("RPC/readback failures, terminal tasks and actual staff acceptance stay distinct", async () => {
  for (const options of [{ rpcError: true }, { rpcThrow: true }, { emptyReceipt: true }, { readError: true }, { readMissing: true }, { wrongReceipt: true }]) {
    const result = await resolveCriticalReply(database(options), request());
    assert.equal(result.state, "uncertain");
    assert.match(result.answer, /ยังไม่มีหลักฐานยืนยัน/);
  }
  for (const taskStatus of ["rejected", "failed", "dismissed", "executed", "approved"]) assert.equal((await resolveCriticalReply(database({ taskStatus }), request())).state, "failed");
  assert.equal((await resolveCriticalReply(database({ taskStatus: "approved", reviewed: true }), request())).state, "received");
  assert.equal((await resolveCriticalReply(database(), request({ conversationId: null }))).state, "failed");
});

test("slips acknowledge a saved review only; read-only never creates a task or confirms payment", async () => {
  for (const options of [{}, { taskStatus: "approved", reviewed: true }]) {
    const queued = database(options);
    const result = await resolveCriticalReply(queued, request({ query: "ส่งสลิปให้ค่ะ" }));
    assert.equal(result.answer, "ขอบพระคุณค่ะ 🙏 เอยส่งเรื่องให้ฝ่ายบัญชีตรวจสอบเรียบร้อยแล้วนะคะ 😊");
    assert.equal(queued.calls[0].args.p_payload.review_kind, "payment_receipt");
    assert.equal(queued.calls[0].args.p_payload.verification_pending, true);
  }
  for (const options of [{ rpcError: true }, { readMissing: true }, { taskStatus: "failed" }]) {
    const result = await resolveCriticalReply(database(options), request({ query: "ส่งสลิปให้ค่ะ" }));
    assert.doesNotMatch(result.answer, /ฝ่ายบัญชี.*เรียบร้อย/);
  }
  const db = database({ master: snapshot() });
  const result = await resolveCriticalReply(db, request({ query: "ส่งสลิปให้ค่ะ", answer: "OCR must never be used", readOnly: true }));
  assert.equal(result.state, "read_only");
  assert.equal(db.calls.length, 0);
  assert.equal(db.reads.length, 0);
  assert.match(result.answer, /ยังไม่ได้ยืนยันการชำระเงิน/);
  assert.doesNotMatch(result.answer, /OCR|ฝ่ายบัญชี.*เรียบร้อย/);
});

test("same events dedupe concurrently; new question and different slip remain separate", async () => {
  const db = database();
  const input = request({ query: "ส่งสลิปให้ค่ะ", images: [{ mimeType: "image/png", data: "synthetic-image-one" }] });
  await Promise.all([resolveCriticalReply(db, input), resolveCriticalReply(db, input)]);
  assert.equal(db.tasks.size, 1);
  await resolveCriticalReply(db, { ...input, images: [{ mimeType: "image/png", data: "synthetic-image-two" }] });
  await resolveCriticalReply(db, request({ query: "ขอที่อยู่บริษัท" }));
  assert.equal(db.tasks.size, 3);
  for (const call of db.calls) assert.equal(JSON.stringify(call.args.p_payload).includes("synthetic-image"), false);
});

test("unexpected generated facts and unclassified images cannot authorize master data or tools", async () => {
  const db = database({ master: snapshot() });
  const result = await resolveCriticalReply(db, request({ query: "hello", answer: "เลขบัญชี: INVENTED" }));
  assert.equal(result.state, "queued");
  assert.doesNotMatch(result.answer, /INVENTED/);
  for (const answer of ["บริษัท สมมติ จำกัด", "Bank account: invented", "Account number: invented", "ที่อยู่: invented", "Our accounting team will review this payment slip"]) assert.equal(hasCriticalClaim(answer), true, answer);
  assert.equal(hasCriticalClaim("สินค้า (SKU 2020004210) ราคา 10 บาท"), false);
  for (const answer of ["[[IMAGE:payment_receipt]]", "[[IMAGE:other]]", "", "I have forwarded the payment slip", "[[IMAGE:product]] Account number: invented"]) assert.equal(inspectImageTurn(answer).review, true);
  assert.deepEqual(inspectImageTurn("[[IMAGE:product]] Product selection"), { answer: "Product selection", review: false, kind: "image_review" });
  assert.equal(inspectImageTurn("", "product").review, false);
  assert.equal(inspectImageTurn("", "purchase_order").review, false);
  assert.equal(inspectImageTurn("[[IMAGE:billing]] Please confirm billing details").review, false);
});

test("customer billing/shipping address and allowlisted SKUs or public KB phones do not false-trigger critical guard", async () => {
  const shippingQuery = "ม่ีค่าส่งเท่าไหร่คะ\nบริษัท แอลซัพพลาย จำกัด (สำนักงานใหญ่)\nที่อยู่ 169 หมู่ 7 ตำบลเวียงยอง อำเภอเมือง จังหวัดลำพูน 51000";
  assert.equal(criticalIntent(shippingQuery), null);

  const echoedShippingAnswer = "ค่าส่งสำหรับจัดส่งไป บริษัท แอลซัพพลาย จำกัด (สำนักงานใหญ่) ที่อยู่ 169 หมู่ 7 ตำบลเวียงยอง อำเภอเมือง จังหวัดลำพูน 51000 ค่าส่งทั่วไทย 100 บาท/ครั้ง (จัดส่งทาง FLASH) ค่ะ";
  assert.equal(hasCriticalClaim(echoedShippingAnswer, { customerQuery: shippingQuery }), false);

  // Security invariant: even with customerQuery, seller company claims or bank account/payment numbers stay blocked
  assert.equal(hasCriticalClaim("บริษัท สมมติ จำกัด เลขที่บัญชี 123-4-56789-0", { customerQuery: shippingQuery }), true);
  assert.equal(hasCriticalClaim("โอนเข้าบัญชี 1234567890 บริษัท แอลซัพพลาย จำกัด", { customerQuery: shippingQuery }), true);

  // Verified SKU (without "SKU" prefix) and verified public non-bank KB phone are allowed, unless paired with bank label
  assert.equal(hasCriticalClaim("รุ่น 2020002847 สั่งผลิต 3-5 วันทำการ โทรสอบถาม 08 0016 1700", {
    allowedNumbers: ["2020002847", "08 0016 1700"],
  }), false);
  assert.equal(hasCriticalClaim("โอนเข้าเลขที่บัญชี 08 0016 1700", {
    allowedNumbers: ["08 0016 1700"],
  }), true);
  assert.equal(hasCriticalClaim("ติดต่อ 0899999999", { allowedNumbers: ["08 0016 1700"] }), true);

  const db = database({ master: snapshot() });
  const passThrough = await resolveCriticalReply(db, request({
    query: shippingQuery,
    answer: echoedShippingAnswer,
    allowedNumbers: ["2020002847"],
  }));
  assert.equal(passThrough.handled, false);
  assert.equal(passThrough.answer, echoedShippingAnswer);
});

test("isStandaloneCustomerInfo matches standalone company/address/contact details without breaking mixed questions or critical asks", () => {
  for (const standalone of [
    "บริษัท แอลซัพพลาย จำกัด (สำนักงานใหญ่)\nที่อยู่ 169 หมู่ 7 ตำบลเวียงยอง อำเภอเมือง จังหวัดลำพูน 51000",
    "คุณสมชาย 081-234-5678\nที่อยู่จัดส่ง 88/1 ต.บางปลา อ.บางพลี จ.สมุทรปราการ 10540",
    "เบอร์ติดต่อ 081-234-5678 คุณวิชัย",
  ]) {
    assert.equal(isStandaloneCustomerInfo(standalone), true, standalone);
    assert.equal(criticalIntent(standalone), null, standalone);
  }

  for (const nonStandalone of [
    "ม่ีค่าส่งเท่าไหร่คะ\nบริษัท แอลซัพพลาย จำกัด (สำนักงานใหญ่)\nที่อยู่ 169 หมู่ 7 ตำบลเวียงยอง อำเภอเมือง จังหวัดลำพูน 51000",
    "ขอชื่อและที่อยู่บริษัท",
    "ขอเลขที่บัญชี",
    "ขอใบเสนอราคา ชื่อบริษัท: บริษัทลูกค้าทดสอบ ที่อยู่: ทดสอบ",
    "2020002847",
    "สวัสดีครับ",
  ]) {
    assert.equal(isStandaloneCustomerInfo(nonStandalone), false, nonStandalone);
  }
});

test("receipt confirmation, credit-term inquiries, acks, and unswitched Thai keyboard inputs classify safely", () => {
  assert.equal(criticalIntent("ยอดโอนชำระคะ่"), "payment_receipt");
  assert.equal(criticalIntent("การชำระเงินขอเป็นโอนเงินภายใน 7 วันหลังส่งสินค้าได้ไหมค่ะ"), null);
  assert.equal(criticalIntent("เป็นโอนเงินให้ภายใน 7 วันหลังส่งสินค้านะค่ะ"), null);
  assert.equal(criticalIntent("ขอเลขที่บัญชีชำระค่าสินค้าค่ะ"), "payment");

  for (const ack of ["รับทราบค่ะ", "รับทราบครับ", "รับทราบ ขอบคุณค่ะ", "โอเคครับ", "เข้าใจแล้วค่ะ"]) {
    assert.equal(isPureAckText(ack), true, ack);
  }
  for (const nonAck of ["ได้ค่ะ", "ตกลงครับ", "รับทราบค่ะ ขอราคาเพิ่ม", "สวัสดีครับ", "thank you", "ขอบคุณครับ"]) {
    assert.equal(isPureAckText(nonAck), false, nonAck);
  }

  assert.equal(isUnswitchedThaiKeyboardText("i[d;o-vgxHo.[glovik8kwfhws,8iy["), true);
  for (const normal of ["hello world", "SKU-2020002847", "https://example.com/a-b", "Mirka"]) {
    assert.equal(isUnswitchedThaiKeyboardText(normal), false, normal);
  }

  assert.equal(isCreditTermInquiry("การชำระเงินขอเป็นโอนเงินภายใน 7 วันหลังส่งสินค้าได้ไหมค่ะ"), true);
  assert.equal(isCreditTermInquiry("ขอเครดิต 30 วันได้ไหมคะ"), true);
  for (const nonCredit of ["ขอเลขที่บัญชี", "ยอดโอนชำระคะ่", "จัดส่งภายใน 3 วันได้ไหมคะ"]) {
    assert.equal(isCreditTermInquiry(nonCredit), false, nonCredit);
  }
});

test("public 8-digit landline and KB contact phones pass allowlist without weakening bank/unlisted phone blocking", () => {
  const allowedNumbers = ["0 201 5587", "08 0016 1700", "08 7869 0252"];
  assert.equal(
    hasCriticalClaim(
      "สามารถติดต่อได้ที่เบอร์ 0 201 5587, 08 0016 1700, 08 7869 0252\nLineOA : @jnac\nEmail: jnac.co.th@gmail.com ค่ะ",
      { allowedNumbers },
    ),
    false,
  );
  assert.equal(hasCriticalClaim("ติดต่อ 02 999 8888", { allowedNumbers }), true);
  assert.equal(hasCriticalClaim("เลขที่บัญชี 0 201 5587", { allowedNumbers }), true);
});

test("map/location intents classify safely and render verified map + directions only when asked", async () => {
  for (const query of ["location", "ขอ location", "แผนที่โรงงาน", "แผนที่", "ขอแผนที่ โรงงานหน่อยครับ", "google map", "โรงงานอยู่ไหน", "ขอโลเคชั่น", "ขอพิกัดร้าน", "บริษัทอยู่ไหน"]) {
    assert.equal(isMapLocationQuery(query), true, query);
    assert.equal(criticalIntent(query), "company", query);
  }
  for (const query of ["ขอที่อยู่บริษัท", "ขอชื่อบริษัท", "ขอราคา SA331"]) {
    assert.equal(isMapLocationQuery(query), false, query);
  }
  assert.equal(criticalIntent("my company location is Bangkok"), null);
  assert.equal(criticalIntent("บริษัท แอลซัพพลาย จำกัด ที่อยู่ 169 หมู่ 7 ตำบลเวียงยอง อำเภอเมือง จังหวัดลำพูน 51000 ขอ location"), null);

  const masterWithMap = {
    ...snapshot().records[0],
    verified_map_url: "https://maps.app.goo.gl/AbCdEf12345",
    verified_directions: "ใกล้แยกบางนา กม.1",
  };
  assert.equal(
    renderApprovedMaster(masterWithMap, "company", "th"),
    `ชื่อบริษัท: ${masterWithMap.legal_name}\nที่อยู่จดทะเบียน: ${masterWithMap.registered_address}`,
  );
  assert.equal(
    renderApprovedMaster(masterWithMap, "company", "th", { includeMap: true }),
    `ชื่อบริษัท: ${masterWithMap.legal_name}\nที่อยู่จดทะเบียน: ${masterWithMap.registered_address}\nแผนที่ (Google Maps): https://maps.app.goo.gl/AbCdEf12345\nการเดินทาง: ใกล้แยกบางนา กม.1`,
  );
  assert.equal(
    renderApprovedMaster(masterWithMap, "company", "en", { includeMap: true }),
    `Legal company name: ${masterWithMap.legal_name}\nRegistered address: ${masterWithMap.registered_address}\nGoogle Maps: https://maps.app.goo.gl/AbCdEf12345`,
  );
  assert.equal(
    renderApprovedMaster({ ...masterWithMap, verified_map_url: "https://evil.example/maps", verified_directions: undefined }, "company", "th", { includeMap: true }),
    `ชื่อบริษัท: ${masterWithMap.legal_name}\nที่อยู่จดทะเบียน: ${masterWithMap.registered_address}`,
  );

  const fixture = await sourceFixture();
  fixture.chunks[1].content = `${fixture.settings.business_name}\nhttps://maps.app.goo.gl/FactoryMap1\n* ใกล้ แยกบางนา กม.1`;
  const prepared = await prepareCriticalSourceBinding(fixture.settings, fixture.chunks);
  Object.assign(prepared.binding.records[0], {
    status: "approved",
    approved_by: approver.id,
    approved_at: "2026-01-01T00:00:00Z",
    valid_until: "2099-01-01T00:00:00Z",
  });
  const db = database({ ...fixture, master: prepared.binding });
  const mapReply = await resolveCriticalReply(db, request({ query: "ขอแผนที่ โรงงานหน่อยครับ", lang: "th" }));
  assert.equal(mapReply.state, "approved_master");
  assert.match(mapReply.answer, /แผนที่ \(Google Maps\): https:\/\/maps\.app\.goo\.gl\/FactoryMap1/);
  assert.match(mapReply.answer, /การเดินทาง: ใกล้ แยกบางนา กม\.1/);

  const addressOnlyReply = await resolveCriticalReply(db, request({ query: "ขอที่อยู่บริษัท", lang: "th" }));
  assert.equal(addressOnlyReply.state, "approved_master");
  assert.doesNotMatch(addressOnlyReply.answer, /Google Maps|การเดินทาง/);
});

test("unsolicited critical claims on product queries use general staff review text instead of company/payment prompt", async () => {
  const db = database();
  const productClaim = await resolveCriticalReply(db, request({
    query: "หัวเจียรคาร์ไบด์  แกน 6 มิล",
    answer: "ติดต่อเลขที่บัญชี: INVENTED",
    lang: "th",
  }));
  assert.equal(productClaim.handled, true);
  assert.equal(productClaim.state, "queued");
  assert.doesNotMatch(productClaim.answer, /INVENTED|ข้อมูลบริษัทหรือการชำระเงิน/);
  assert.match(productClaim.answer, /เรื่องนี้ขอให้เจ้าหน้าที่ตรวจสอบเพิ่มเติมให้ก่อนนะคะ.*กำลังรอเจ้าหน้าที่รับเรื่องค่ะ/);

  const explicitPayment = await resolveCriticalReply(database(), request({
    query: "ขอเลขที่บัญชี",
    answer: "",
    lang: "th",
  }));
  assert.equal(explicitPayment.state, "queued");
  assert.match(explicitPayment.answer, /^ข้อมูลบริษัทหรือการชำระเงินต้องให้เจ้าหน้าที่ตรวจสอบก่อนค่ะ/);
});
