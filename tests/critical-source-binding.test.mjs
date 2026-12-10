import assert from "node:assert/strict";
import test from "node:test";
import { resolveSourceBinding } from "../supabase/functions/_shared/critical-source-binding.mjs";
import { prepareCriticalSourceBinding } from "../supabase/functions/_shared/prepare-critical-source-binding.mjs";
import { loadApprovedMaster, resolveCriticalReply } from "../supabase/functions/_shared/critical-company-info.mjs";
import { sourceFixture, database, snapshot, conversationId } from "./helpers/critical-company-fixtures.mjs";

test("source references resolve exact fields without duplicate master values", async () => {
  const fixture = await sourceFixture();
  const row = fixture.master.records[0];
  for (const key of ["legal_name", "registered_address", "bank_accounts"]) assert.equal(row[key], undefined);
  const resolved = await loadApprovedMaster(database(fixture));
  assert.equal(resolved.legal_name, fixture.settings.business_name);
  assert.equal(resolved.registered_address, fixture.settings.address);
  assert.deepEqual(resolved.bank_accounts, snapshot().records[0].bank_accounts);
});

test("changed, deleted, extra, conflicting, private or failed sources fail closed", async () => {
  for (const mutate of [
    f => { f.settings.address += " "; }, f => { f.settings.business_name += " altered"; },
    f => { f.chunks[0].content += " "; }, f => { f.chunks[0].content_hash += "changed"; },
    f => { f.chunks[0].updated_at = "2026-02-01"; }, f => { f.chunks[0].id += "new"; },
    f => { f.chunks.pop(); }, f => { f.chunks.push({ ...f.chunks[0], id: "extra" }); },
    f => { f.chunks[0].visibility = "internal"; }, f => { f.sourceError = true; },
    f => { f.master.records[0].fields.account_number[0].end = 999999; },
    f => { f.master.records[0].fields.account_name = f.master.records[0].fields.bank_name; },
  ]) {
    const fixture = await sourceFixture(); mutate(fixture);
    const db = database(fixture);
    assert.equal(await loadApprovedMaster(db), null);
    const result = await resolveCriticalReply(db, { query: "bank details", conversationId, channel: "line", lang: "en" });
    assert.equal(result.state, "queued");
    assert.doesNotMatch(result.answer, /Account number:/);
  }
  assert.equal(await loadApprovedMaster(database({ master: snapshot() })), null, "value snapshots cannot bypass source checks");
});

test("preparation never grants approval and rejects name/bank ambiguity", async () => {
  const fixture = await sourceFixture();
  const prepared = await prepareCriticalSourceBinding(fixture.settings, fixture.chunks);
  assert.equal(prepared.binding.records[0].status, "draft");
  assert.equal(prepared.binding.records[0].approved_by, undefined);
  assert.equal(await loadApprovedMaster(database({ ...fixture, master: prepared.binding })), null);
  const conflict = structuredClone(fixture.chunks); conflict[1].content += "\nบริษัท อื่น จำกัด";
  await assert.rejects(prepareCriticalSourceBinding(fixture.settings, conflict), /conflicting_company_name/);
  const bank = structuredClone(fixture.chunks); bank[0].content += "\n" + bank[0].content;
  await assert.rejects(prepareCriticalSourceBinding(fixture.settings, bank), /ambiguous/);
  assert.ok(await resolveSourceBinding(fixture.master, fixture.settings, fixture.chunks));
});

test("verified location chunk extracts single Google Maps URL and safe directions without altering digest", async () => {
  const baseFixture = await sourceFixture();
  const basePrepared = await prepareCriticalSourceBinding(baseFixture.settings, baseFixture.chunks);

  const mapUrl = "https://maps.app.goo.gl/AbCdEf12345";
  const directions = "ใกล้ แยกบางนา กม.1";
  const withMap = await sourceFixture();
  withMap.chunks[1].content = `${withMap.settings.business_name}\nแผนที่: ${mapUrl}\n* ${directions}`;
  const mapPrepared = await prepareCriticalSourceBinding(withMap.settings, withMap.chunks);
  Object.assign(mapPrepared.binding.records[0], {
    status: "approved",
    approved_by: baseFixture.master.records[0].approved_by,
    approved_at: baseFixture.master.records[0].approved_at,
    valid_until: baseFixture.master.records[0].valid_until,
  });

  const resolved = await resolveSourceBinding(mapPrepared.binding, withMap.settings, withMap.chunks);
  assert.equal(resolved.records[0].verified_map_url, mapUrl);
  assert.equal(resolved.records[0].verified_directions, directions);
  assert.equal(resolved.records[0].legal_name, withMap.settings.business_name);
  assert.equal(resolved.records[0].registered_address, withMap.settings.address);
  assert.equal(basePrepared.digest.length, 64);

  // Ambiguous (2 distinct) map URLs -> omitted
  const twoUrls = await sourceFixture();
  twoUrls.chunks[1].content = `${twoUrls.settings.business_name}\nhttps://maps.app.goo.gl/First1\nhttps://www.google.com/maps/place/Second2`;
  const twoPrepared = await prepareCriticalSourceBinding(twoUrls.settings, twoUrls.chunks);
  const twoResolved = await resolveSourceBinding(twoPrepared.binding, twoUrls.settings, twoUrls.chunks);
  assert.equal(twoResolved.records[0].verified_map_url, undefined);

  // Unsafe directions (contains http or > 300 chars) -> rejected
  const httpDir = await sourceFixture();
  httpDir.chunks[1].content = `${httpDir.settings.business_name}\nใกล้ https://evil.example/phish`;
  const httpPrepared = await prepareCriticalSourceBinding(httpDir.settings, httpDir.chunks);
  const httpResolved = await resolveSourceBinding(httpPrepared.binding, httpDir.settings, httpDir.chunks);
  assert.equal(httpResolved.records[0].verified_directions, undefined);

  const longDir = await sourceFixture();
  longDir.chunks[1].content = `${longDir.settings.business_name}\nใกล้ ${"ก".repeat(300)}`;
  const longPrepared = await prepareCriticalSourceBinding(longDir.settings, longDir.chunks);
  const longResolved = await resolveSourceBinding(longPrepared.binding, longDir.settings, longDir.chunks);
  assert.equal(longResolved.records[0].verified_directions, undefined);

  // Map URL on payment chunk (non-location) is ignored; untrusted properties on row are stripped
  const paymentOnly = await sourceFixture();
  paymentOnly.chunks[0].content += `\nhttps://maps.app.goo.gl/IgnoredFromPayment`;
  const payPrepared = await prepareCriticalSourceBinding(paymentOnly.settings, paymentOnly.chunks);
  payPrepared.binding.records[0].verified_map_url = "https://maps.app.goo.gl/Tampered";
  const payResolved = await resolveSourceBinding(payPrepared.binding, paymentOnly.settings, paymentOnly.chunks);
  assert.equal(payResolved.records[0].verified_map_url, undefined);
});
