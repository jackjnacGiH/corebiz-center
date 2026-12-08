const GEMINI_EMBED_MODEL = "gemini-embedding-001";
const GEMINI_EMBED_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBED_MODEL}:embedContent`;
const GEMINI_BATCH_EMBED_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBED_MODEL}:batchEmbedContents`;
const OPENAI_EMBED_MODEL = "text-embedding-3-small";
const OPENAI_EMBED_URL = "https://api.openai.com/v1/embeddings";
const EMBED_DIMENSIONS = 1536;
const QUERY_TIMEOUT_MS = 4_000;
const BATCH_TIMEOUT_MS = 15_000;
const GEMINI_MAX_BATCH_SIZE = 100;

function isValidVector(vec) {
  return Array.isArray(vec) && vec.length === EMBED_DIMENSIONS && vec.every((n) => typeof n === "number" && Number.isFinite(n));
}

function classifyEmbedError(error) {
  const name = String(error?.name ?? "");
  const msg = String(error?.message ?? error ?? "");
  if (name === "AbortError" || name === "TimeoutError" || /timeout|aborted/i.test(msg)) return "timeout";
  if (/\b429\b|rate.?limit|quota/i.test(msg)) return "rate_limited";
  if (/\b5\d{2}\b|unavailable/i.test(msg)) return "upstream_5xx";
  if (/missing_key/i.test(msg)) return "missing_key";
  return "upstream_error";
}

async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("Embedding request timed out", "TimeoutError")), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function embedSingleGemini({ apiKey, text, taskType = "RETRIEVAL_QUERY", timeoutMs = QUERY_TIMEOUT_MS, fetchImpl = fetch }) {
  const body = JSON.stringify({
    model: `models/${GEMINI_EMBED_MODEL}`,
    content: { parts: [{ text: String(text ?? "") }] },
    taskType,
    outputDimensionality: EMBED_DIMENSIONS,
  });

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(fetchImpl, `${GEMINI_EMBED_URL}?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }, timeoutMs);
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        const err = new Error(`Gemini embed ${res.status}: ${errText.slice(0, 200)}`);
        if (res.status >= 500 && attempt === 0) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 200));
          continue;
        }
        throw err;
      }
      const data = await res.json();
      const vec = data?.embedding?.values;
      if (!isValidVector(vec)) throw new Error("Gemini embed returned invalid vector dimensions");
      return vec;
    } catch (err) {
      lastError = err;
      const code = classifyEmbedError(err);
      if (code === "upstream_5xx" && attempt === 0) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
      throw err;
    }
  }
  throw lastError ?? new Error("Gemini embed failed");
}

async function embedSingleOpenAI({ apiKey, text, timeoutMs = QUERY_TIMEOUT_MS, fetchImpl = fetch }) {
  const res = await fetchWithTimeout(fetchImpl, OPENAI_EMBED_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ input: String(text ?? ""), model: OPENAI_EMBED_MODEL }),
  }, timeoutMs);
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenAI embed ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const vec = data?.data?.[0]?.embedding;
  if (!isValidVector(vec)) throw new Error("OpenAI embed returned invalid vector dimensions");
  return vec;
}

/**
 * Embed a single query using Gemini gemini-embedding-001 (1536d) with OpenAI fallback.
 * With allowNull=true (default), never throws on 429/timeout/error so callers fall back to FTS/trigram.
 * @param {{ geminiKey?: string | null, openaiKey?: string | null, text: string, taskType?: string, allowNull?: boolean, timeoutMs?: number, fetchImpl?: typeof fetch }} opts
 * @returns {Promise<{ vector: number[] | null, provider: string | null, model: string | null, errorCode: string | null, elapsedMs: number }>}
 */
export async function embedQueryWithFallback({
  geminiKey = null,
  openaiKey = null,
  text,
  taskType = "RETRIEVAL_QUERY",
  allowNull = true,
  timeoutMs = QUERY_TIMEOUT_MS,
  fetchImpl = fetch,
}) {
  const startedAt = Date.now();
  const cleanText = String(text ?? "").trim();
  if (!cleanText) {
    if (!allowNull) throw new Error("empty_query_text");
    return { vector: null, provider: null, model: null, errorCode: "empty_text", elapsedMs: 0 };
  }

  let lastErrorCode = "missing_key";
  let lastError = null;

  if (geminiKey) {
    try {
      const vector = await embedSingleGemini({ apiKey: geminiKey, text: cleanText, taskType, timeoutMs, fetchImpl });
      return {
        vector,
        provider: "gemini",
        model: GEMINI_EMBED_MODEL,
        errorCode: null,
        elapsedMs: Date.now() - startedAt,
      };
    } catch (err) {
      lastError = err;
      lastErrorCode = classifyEmbedError(err);
    }
  }

  if (openaiKey) {
    try {
      const vector = await embedSingleOpenAI({ apiKey: openaiKey, text: cleanText, timeoutMs, fetchImpl });
      return {
        vector,
        provider: "openai",
        model: OPENAI_EMBED_MODEL,
        errorCode: null,
        elapsedMs: Date.now() - startedAt,
      };
    } catch (err) {
      lastError = err;
      lastErrorCode = classifyEmbedError(err);
    }
  }

  if (!allowNull) {
    throw lastError ?? new Error(`Embedding failed (${lastErrorCode})`);
  }

  return {
    vector: null,
    provider: null,
    model: null,
    errorCode: lastErrorCode,
    elapsedMs: Date.now() - startedAt,
  };
}

async function embedBatchGemini({ apiKey, texts, taskType = "RETRIEVAL_DOCUMENT", timeoutMs = BATCH_TIMEOUT_MS, fetchImpl = fetch }) {
  const out = [];
  for (let i = 0; i < texts.length; i += GEMINI_MAX_BATCH_SIZE) {
    const slice = texts.slice(i, i + GEMINI_MAX_BATCH_SIZE);
    const body = JSON.stringify({
      requests: slice.map((text) => ({
        model: `models/${GEMINI_EMBED_MODEL}`,
        content: { parts: [{ text: String(text ?? "") }] },
        taskType,
        outputDimensionality: EMBED_DIMENSIONS,
      })),
    });

    let batchResult = null;
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchWithTimeout(fetchImpl, `${GEMINI_BATCH_EMBED_URL}?key=${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        }, timeoutMs);
        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          const err = new Error(`Gemini batch embed ${res.status}: ${errText.slice(0, 200)}`);
          if (res.status >= 500 && attempt === 0) {
            lastError = err;
            await new Promise((r) => setTimeout(r, 250));
            continue;
          }
          throw err;
        }
        const data = await res.json();
        const embeddings = Array.isArray(data?.embeddings) ? data.embeddings.map((e) => e?.values) : [];
        if (embeddings.length !== slice.length || embeddings.some((vec) => !isValidVector(vec))) {
          throw new Error("Gemini batch embed returned invalid vectors");
        }
        batchResult = embeddings;
        break;
      } catch (err) {
        lastError = err;
        if (classifyEmbedError(err) === "upstream_5xx" && attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        throw err;
      }
    }
    if (!batchResult) throw lastError ?? new Error("Gemini batch embed failed");
    out.push(...batchResult);
  }
  return out;
}

async function embedBatchOpenAI({ apiKey, texts, timeoutMs = BATCH_TIMEOUT_MS, fetchImpl = fetch }) {
  const res = await fetchWithTimeout(fetchImpl, OPENAI_EMBED_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ input: texts, model: OPENAI_EMBED_MODEL }),
  }, timeoutMs);
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenAI batch embed ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const vectors = ((data?.data ?? [])).sort((a, b) => a.index - b.index).map((d) => d.embedding);
  if (vectors.length !== texts.length || vectors.some((vec) => !isValidVector(vec))) {
    throw new Error("OpenAI batch embed returned invalid vectors");
  }
  return vectors;
}

/**
 * Embed a batch of KB document chunks (1536d) using Gemini primary with OpenAI fallback.
 * @param {{ geminiKey?: string | null, openaiKey?: string | null, texts: string[], taskType?: string, timeoutMs?: number, fetchImpl?: typeof fetch }} opts
 * @returns {Promise<{ vectors: number[][], provider: string | null, model: string | null, elapsedMs: number }>}
 */
export async function embedDocumentsBatch({
  geminiKey = null,
  openaiKey = null,
  texts,
  taskType = "RETRIEVAL_DOCUMENT",
  timeoutMs = BATCH_TIMEOUT_MS,
  fetchImpl = fetch,
}) {
  if (!Array.isArray(texts) || texts.length === 0) {
    return { vectors: [], provider: null, model: null, elapsedMs: 0 };
  }
  const startedAt = Date.now();
  let lastError = null;

  if (geminiKey) {
    try {
      const vectors = await embedBatchGemini({ apiKey: geminiKey, texts, taskType, timeoutMs, fetchImpl });
      return { vectors, provider: "gemini", model: GEMINI_EMBED_MODEL, elapsedMs: Date.now() - startedAt };
    } catch (err) {
      lastError = err;
    }
  }

  if (openaiKey) {
    try {
      const vectors = await embedBatchOpenAI({ apiKey: openaiKey, texts, timeoutMs, fetchImpl });
      return { vectors, provider: "openai", model: OPENAI_EMBED_MODEL, elapsedMs: Date.now() - startedAt };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError ?? new Error("No embedding API key configured (GEMINI_API_KEY / OPENAI_API_KEY)");
}
