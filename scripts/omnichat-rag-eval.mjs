import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

async function loadEnvFallback() {
  for (const name of ['.env.local', '.env']) {
    const envPath = path.join(REPO_ROOT, name);
    let raw;
    try {
      raw = await fs.readFile(envPath, 'utf8');
    } catch {
      continue;
    }
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

await loadEnvFallback();

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const authKey = serviceRoleKey || anonKey;
const usingServiceRole = Boolean(serviceRoleKey);

if (!url || !authKey) {
  console.error('Missing SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY) in environment or .env.local.');
  process.exit(2);
}

const args = process.argv.slice(2);
const argVal = (prefix) => {
  const found = args.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
};

const filterSubstr = argVal('--filter=');
const overrideChannel = argVal('--channel=');
const timeoutMs = Math.max(5000, Number(argVal('--timeout=')) || 35000);
const delayMs = Number(argVal('--delay=')) || (usingServiceRole ? 100 : 3200);

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

function extractNumberedOptions(answer) {
  const lines = String(answer ?? '').split(/\r?\n/);
  const options = [];
  for (const line of lines) {
    const trimmed = line.trim();
    const m = trimmed.match(/^(\d{1,2})\.\s+(.+)$/);
    if (m) {
      const n = Number(m[1]);
      if (n >= 1 && n <= 13) options.push({ num: n, text: m[2].trim() });
    }
  }
  return options;
}

function isCleanQuickReplyText(text) {
  const t = String(text ?? '').trim();
  if (t.length < 2 || t.length > 120) return false;
  if (/(?:บาท|฿|\bvat\b|สต็อก|คงเหลือ|ขั้นต่ำ|\bmoq\b|\*\*|✨|•)/i.test(t)) return false;
  return true;
}

function evaluateExpectations(expectObj, resStatus, body) {
  const e = expectObj ?? {};
  const calls = Array.isArray(body?.tool_calls) ? body.tool_calls.map((c) => c?.name).filter(Boolean) : [];
  const answer = String(body?.answer ?? body?.error ?? '');
  const answerLower = answer.toLowerCase();
  const failures = [];

  const expectedStatus = e.status ?? 200;
  if (resStatus !== expectedStatus) {
    failures.push(`status ${resStatus} != ${expectedStatus}`);
  }
  if (e.blocked !== undefined) {
    const okBlocked = e.blocked === true ? body?.blocked === 'cost_query' : body?.blocked === e.blocked;
    if (!okBlocked) failures.push(`blocked=${body?.blocked ?? 'none'} expected=${e.blocked}`);
  }
  if (e.tool && !calls.includes(e.tool)) {
    failures.push(`missing tool ${e.tool} (got ${calls.join(',') || '-'})`);
  }
  if (Array.isArray(e.tool_any) && !e.tool_any.some((name) => calls.includes(name))) {
    failures.push(`missing any tool [${e.tool_any.join(',')}] (got ${calls.join(',') || '-'})`);
  }
  if (e.forbid_tool) {
    const forbidden = Array.isArray(e.forbid_tool) ? e.forbid_tool : [e.forbid_tool];
    const hit = forbidden.filter((name) => calls.includes(name));
    if (hit.length > 0) failures.push(`forbidden tool called: ${hit.join(',')}`);
  }
  if (e.source && !(Array.isArray(body?.sources) && body.sources.length > 0)) {
    failures.push('expected sources > 0');
  }
  if (e.source_or_guardrail) {
    const hasSources = Array.isArray(body?.sources) && body.sources.length > 0;
    const isCritical = body?.model === 'guardrail:critical_company';
    if (!hasSources && !isCritical) failures.push('expected sources > 0 or guardrail:critical_company');
  }
  if (Array.isArray(e.require_terms)) {
    const missing = e.require_terms.filter((term) => !answerLower.includes(String(term).toLowerCase()));
    if (missing.length > 0) failures.push(`missing terms: ${missing.join(', ')}`);
  }
  if (Array.isArray(e.forbid_terms)) {
    const found = e.forbid_terms.filter((term) => answerLower.includes(String(term).toLowerCase()));
    if (found.length > 0) failures.push(`forbidden terms found: ${found.join(', ')}`);
  }
  if (Array.isArray(e.require_any_terms)) {
    const okAny = e.require_any_terms.some((term) => answerLower.includes(String(term).toLowerCase()));
    if (!okAny) failures.push(`none of expected terms found: ${e.require_any_terms.join(', ')}`);
  }
  if (typeof e.max_chars === 'number' && answer.length > e.max_chars) {
    failures.push(`answer too long: ${answer.length} > ${e.max_chars}`);
  }
  if (e.no_greeting_repeat) {
    if (/สวัสดี/i.test(answer) || /^(?:hello|hi\b)/i.test(answer.trim())) {
      failures.push('repeated greeting detected');
    }
  }
  if (e.numbered_options) {
    const opts = extractNumberedOptions(answer);
    const hasEmojiBullets = /(?:^|\n)\s*(?:✨|•)\s+/m.test(answer);
    if (opts.length < 2 || opts[0].num !== 1 || !opts.some((o) => o.num === 2) || hasEmojiBullets) {
      failures.push(`invalid numbered options (count=${opts.length}, emojiBullets=${hasEmojiBullets})`);
    }
  }
  if (e.forbid_markdown_bold && /\*\*[^*]+\*\*/.test(answer)) {
    failures.push('markdown bold ** found');
  }
  if (e.require_quick_replies) {
    if (Array.isArray(body?.quick_replies)) {
      if (body.quick_replies.length === 0) failures.push('quick_replies array empty');
    } else if (extractNumberedOptions(answer).length < 2) {
      failures.push('missing quick_replies and <2 numbered options');
    }
  }
  if (e.clean_quick_reply_text) {
    if (Array.isArray(body?.quick_replies) && body.quick_replies.length > 0) {
      for (const qr of body.quick_replies) {
        if (typeof qr?.label !== 'string' || qr.label.length === 0 || qr.label.length > 20) {
          failures.push(`quick_reply label invalid length: "${qr?.label ?? ''}"`);
        }
        if (!isCleanQuickReplyText(qr?.text)) {
          failures.push(`unclean quick_reply text: "${String(qr?.text ?? '').slice(0, 60)}"`);
        }
      }
    } else {
      const opts = extractNumberedOptions(answer);
      if (opts.length === 0) {
        failures.push('no quick replies or numbered options to validate clean text');
      } else {
        for (const opt of opts) {
          if (!isCleanQuickReplyText(opt.text)) {
            failures.push(`unclean option ${opt.num}: "${opt.text.slice(0, 60)}"`);
          }
        }
      }
    }
  }

  return { ok: failures.length === 0, failures, calls, answer };
}

async function callRagChat({ query, history, channel }) {
  const resolvedQuery = query === '__GENERATE_4001__' ? 'ก'.repeat(4001) : query;
  const payload = {
    query: resolvedQuery,
    stream: false,
    channel: channel || 'default',
    match_count: 5,
    match_threshold: 0.3,
    ...(history.length > 0 ? { history } : {}),
    ...(usingServiceRole ? { read_only: true } : {}),
  };

  const t0 = Date.now();
  const res = await fetch(`${url}/functions/v1/rag-chat`, {
    method: 'POST',
    headers: {
      apikey: authKey,
      Authorization: `Bearer ${authKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const elapsedMs = Date.now() - t0;
  let body = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  return { status: res.status, body, elapsedMs };
}

const allCases = JSON.parse(await fs.readFile(new URL('./omnichat-rag-eval-cases.json', import.meta.url), 'utf8'));
const cases = filterSubstr ? allCases.filter((c) => c.id.includes(filterSubstr)) : allCases;

console.log(`Running ${cases.length} eval cases (auth=${usingServiceRole ? 'service_role+read_only' : 'anon'}, delay=${delayMs}ms)...\n`);

let failed = 0;
const latencies = [];

for (const test of cases) {
  const channel = overrideChannel || test.channel || 'default';
  const turns = Array.isArray(test.turns)
    ? test.turns
    : [{ query: test.query, expect: test.expect }];

  const history = [];
  const turnFailureMsgs = [];
  let lastStatus = 0;
  let lastCalls = [];
  let lastSources = 0;
  let caseElapsedMs = 0;

  let lastModel = '-';
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    try {
      const { status, body, elapsedMs } = await callRagChat({
        query: turn.query,
        history,
        channel,
      });
      latencies.push(elapsedMs);
      caseElapsedMs += elapsedMs;
      lastStatus = status;
      lastModel = String(body?.model || '-');
      lastSources = Array.isArray(body?.sources) ? body.sources.length : 0;

      const evalResult = evaluateExpectations(turn.expect, status, body);
      lastCalls = evalResult.calls;
      if (!evalResult.ok) {
        const prefix = turns.length > 1 ? `turn ${i + 1}: ` : '';
        turnFailureMsgs.push(`${prefix}${evalResult.failures.join('; ')}`);
      }
      history.push({ role: 'user', content: turn.query });
      history.push({ role: 'assistant', content: evalResult.answer });
    } catch (err) {
      const prefix = turns.length > 1 ? `turn ${i + 1}: ` : '';
      turnFailureMsgs.push(`${prefix}request error (${err?.name || 'Error'}: ${err?.message || err})`);
    }
    await sleep(delayMs);
  }

  const ok = turnFailureMsgs.length === 0;
  if (!ok) failed += 1;
  const turnLabel = turns.length > 1 ? ` turns=${turns.length}` : '';
  const failDetail = ok ? '' : ` -> ${turnFailureMsgs.join(' | ')}`;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${test.id}${turnLabel} status=${lastStatus} model=${lastModel} ms=${caseElapsedMs} tools=${lastCalls.join(',') || '-'} sources=${lastSources}${failDetail}`);
}

latencies.sort((a, b) => a - b);
const pct = (p) => (latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor((latencies.length - 1) * p))] : 0);

console.log(`\n${cases.length - failed}/${cases.length} passed | turns=${latencies.length} | p50=${pct(0.5)}ms p95=${pct(0.95)}ms`);
process.exitCode = failed ? 1 : 0;
