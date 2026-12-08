const ALLOWED_ORIGIN_EXACT = new Set([
  "https://www.jnac.online",
  "https://jnac.online",
  "https://www.jnac.co.th",
  "https://jnac.co.th",
]);
const LOCAL_ORIGIN_RE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;

/** Constant-time string comparison using UTF-8 byte XOR. */
export function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  const len = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < len; i++) {
    const ba = i < bufA.length ? bufA[i] : 0;
    const bb = i < bufB.length ? bufB[i] : 0;
    diff |= ba ^ bb;
  }
  return diff === 0;
}

/** Build origin-restricted CORS headers with Vary: Origin. */
export function buildCorsHeaders(req, extraAllowHeaders = "") {
  const origin = req?.headers?.get?.("origin")?.trim() ?? "";
  const allowed = origin && (ALLOWED_ORIGIN_EXACT.has(origin) || LOCAL_ORIGIN_RE.test(origin));
  const baseHeaders = [
    "authorization",
    "x-client-info",
    "apikey",
    "content-type",
    ...String(extraAllowHeaders || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  ];
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": [...new Set(baseHeaders)].join(", "),
    "Vary": "Origin",
  };
  if (allowed) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

const verifiedServiceTokenCache = new Map();
const SERVICE_TOKEN_CACHE_TTL_MS = 60_000;

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(String(value ?? ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Verify a Supabase service_role or sb_secret_* token against either the runtime
 * SUPABASE_SERVICE_ROLE_KEY (0ms fast path) or GoTrue /auth/v1/admin/users (cached 60s).
 * @param {string} supabaseUrl
 * @param {string} token
 * @param {string | null} [serviceKey=null]
 * @param {typeof fetch} [fetchImpl=fetch]
 */
export async function verifyServiceRoleToken(supabaseUrl, token, serviceKey = null, fetchImpl = fetch) {
  if (!token || typeof token !== "string") return false;
  if (serviceKey && timingSafeEqualStr(token, serviceKey)) return true;
  if (!supabaseUrl) return false;
  if (!token.startsWith("sb_secret_") && token.split(".").length !== 3) return false;

  const cacheKey = await sha256Hex(token);
  const now = Date.now();
  const cachedExp = verifiedServiceTokenCache.get(cacheKey);
  if (typeof cachedExp === "number" && cachedExp > now) return true;

  try {
    const res = await fetchImpl(`${String(supabaseUrl).replace(/\/+$/, "")}/auth/v1/admin/users?page=1&per_page=1`, {
      method: "GET",
      headers: { apikey: token, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      verifiedServiceTokenCache.set(cacheKey, now + SERVICE_TOKEN_CACHE_TTL_MS);
      return true;
    }
  } catch { /* fall through */ }
  return false;
}

/** Authorize before privileged lookups, secrets, model calls, or writes.
 * @param {string | null} [serviceKey=null]
 */
export async function requireStaff(admin, req, roles = ['owner', 'admin'], serviceKey = null) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return { error: 'unauthorized', status: 401 };
  const supabaseUrl = globalThis?.Deno?.env?.get?.('SUPABASE_URL') ?? admin?.supabaseUrl ?? '';
  if (await verifyServiceRoleToken(supabaseUrl, token, serviceKey)) {
    return { actor: { id: null, role: 'service_role' } };
  }
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user || data.user.is_anonymous) return { error: 'unauthorized', status: 401 };
  const profile = await admin.from('profiles').select('id,role,is_active').eq('id', data.user.id).maybeSingle();
  if (profile.error) return { error: 'authorization_unavailable', status: 503 };
  if (!profile.data?.is_active || !roles.includes(profile.data.role)) return { error: 'forbidden', status: 403 };
  return { actor: profile.data };
}

export function embeddingInputError(texts, model, allowedModel = 'text-embedding-3-small') {
  if (model && model !== allowedModel) return 'embedding_model_not_allowed';
  if (!Array.isArray(texts) || texts.length < 1 || texts.length > 100) return 'texts_batch_out_of_range';
  if (texts.some(text => typeof text !== 'string' || !text.trim() || text.length > 12000)) return 'text_out_of_range';
  if (texts.reduce((sum, text) => sum + text.length, 0) > 200000) return 'embedding_batch_too_large';
  return null;
}

export function knowledgeInputError(body, sourceRequired = false) {
  if (!body || typeof body !== 'object') return 'invalid_knowledge_input';
  for (const [field, limit, required] of [['title', 200, true], ['content', 200000, true], ['source_path', 512, sourceRequired], ['category', 120, false]]) {
    const value = body[field];
    if ((required && (typeof value !== 'string' || !value.trim())) || (value !== undefined && (typeof value !== 'string' || value.length > limit))) return `invalid_${field}`;
  }
  if (body.language !== undefined && !['th', 'en', 'mixed'].includes(body.language)) return 'invalid_language';
  if (body.visibility !== undefined && !['public', 'internal'].includes(body.visibility)) return 'invalid_visibility';
  if (body.tags !== undefined && (!Array.isArray(body.tags) || body.tags.length > 50 || body.tags.some(tag => typeof tag !== 'string' || tag.length > 80))) return 'invalid_tags';
  return null;
}
