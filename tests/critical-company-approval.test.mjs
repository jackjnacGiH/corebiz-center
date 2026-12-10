import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const digest = "fa35997a7353e13b7c6d8369ecb7923b7aa620da367a1b2cb046161a73281f67";

function runtime(options = {}) {
  let handler, writes = 0;
  const admin = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return {
            data: options.existingMaster !== undefined ? { critical_company_master: options.existingMaster } : {},
            error: options.readError,
          };
        },
        async in() { return { data: [], error: options.readError }; },
      };
    },
  };
  const owner = { from(name) { assert.equal(name, "org_settings"); return { update(value) { writes++; assert.equal(value.critical_company_master.records[0].approved_by, "authenticated-owner"); return this; }, eq() { return this; }, select() { return this; }, async maybeSingle() { return { data: options.emptyReceipt ? null : { critical_company_master: { records: [{ approved_by: "authenticated-owner", approved_at: new Date().toISOString(), valid_until: "2099-01-01T00:00:00Z" }] } }, error: options.rpcError }; } }; } };
  const code = stripTypeScriptTypes(readFileSync(new URL("../supabase/functions/critical-company-approval/index.ts", import.meta.url), "utf8").replace(/^import .*;\r?\n/gmu, ""));
  new Function("Deno", "createClient", "requireStaff", "prepareCriticalSourceBinding", "SOURCE_PATHS", "resolveSourceBinding", code)(
    { env: { get: key => key }, serve: fn => { handler = fn; } },
    (_url, key) => key === "SUPABASE_SERVICE_ROLE_KEY" ? admin : owner,
    async (_admin, _req, roles) => { assert.deepEqual(roles, ["owner"]); return options.authError ? { error: "forbidden", status: 403 } : { actor: { id: "authenticated-owner" } }; },
    async () => ({ binding: { schema_version: 2, records: [{ status: "draft" }] }, preview: { legal_name: "synthetic" }, digest: options.changed ? "changed" : digest }),
    [],
    async () => options.resolvedBinding ?? null);
  return { writes: () => writes, async request(body) { const response = await handler(new Request("https://test.invalid", { method: "POST", body: JSON.stringify(body) })); return { status: response.status, body: await response.json() }; } };
}
test("approval preview is read-only with binding_status; owner-only binding checks exact confirmed preview digest", async () => {
  const preview = runtime();
  const unboundRes = await preview.request({ action: "preview" });
  assert.equal(unboundRes.status, 200);
  assert.equal(unboundRes.body.binding_status, "unbound");
  assert.equal(unboundRes.body.current_approval, null);
  assert.equal(preview.writes(), 0);

  const approvalMeta = { approved_by: "authenticated-owner", approved_at: "2026-01-01T00:00:00Z", valid_until: "2099-01-01T00:00:00Z" };
  const activeRun = runtime({
    existingMaster: { schema_version: 2, records: [{ ...approvalMeta, status: "approved", active: true }] },
    resolvedBinding: { schema_version: 1, records: [{ ...approvalMeta, status: "approved", active: true }] },
  });
  const activeRes = await activeRun.request({ action: "preview" });
  assert.equal(activeRes.status, 200);
  assert.equal(activeRes.body.binding_status, "active");
  assert.deepEqual(activeRes.body.current_approval, approvalMeta);
  assert.equal(activeRun.writes(), 0);

  const rebindRun = runtime({
    existingMaster: { schema_version: 2, records: [{ ...approvalMeta, status: "approved", active: true }] },
    resolvedBinding: null,
  });
  const rebindRes = await rebindRun.request({ action: "preview" });
  assert.equal(rebindRes.status, 200);
  assert.equal(rebindRes.body.binding_status, "needs_rebind");
  assert.deepEqual(rebindRes.body.current_approval, approvalMeta);
  assert.equal(rebindRun.writes(), 0);

  for (const options of [{ authError: true }, { readError: true }, { changed: true }, {}]) {
    const run = runtime(options); const result = await run.request({ action: "bind", digest: options.changed ? "changed" : "stale" });
    assert.notEqual(result.status, 200); assert.equal(run.writes(), 0);
  }
  const success = runtime(); const result = await success.request({ action: "bind", digest });
  assert.equal(result.body.state, "bound"); assert.equal(success.writes(), 1);
  const failure = runtime({ rpcError: true }); assert.equal((await failure.request({ action: "bind", digest })).status, 503);
  const missing = runtime({ emptyReceipt: true }); assert.equal((await missing.request({ action: "bind", digest })).status, 503);
});
