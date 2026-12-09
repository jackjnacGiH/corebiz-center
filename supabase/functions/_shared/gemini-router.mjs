const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_FETCH_TIMEOUT_MS = 12_000;
const RETRY_PER_MODEL = 2;
const RETRY_BACKOFF_MS = [300, 900];

const GREETING_OR_ACK_RE = /^(?:(?:สวัสดี|หวัดดี|ขอบคุณ|ขอบใจ|โอเค|รับทราบ|ได้)(?:มาก)?(?:ครับ|ค่ะ|คะ|จ้า)?|ครับ|ค่ะ|hello|hi|thanks?|thank\s+you|ok|okay)[\s!🙏😊🙂.]*$/iu;
const MULTI_CONSTRAINT_RE = /(?:และ|กับ|หรือ|vs|compare|เปรียบเทียบ|ต่างกันยังไง|ต่างกันอย่างไร|แนะนำ|เลือกตัวไหน|ใช้กับ|วัสดุ|เครื่อง|สเปก|จำนวน\s*\d+|#\s*\d+.*\d+\s*(?:นิ้ว|มม|mm))/iu;

function readEnvFlag(name, fallback = true) {
  try {
    const val = globalThis?.Deno?.env?.get?.(name);
    if (val === undefined) return fallback;
    return val !== "false";
  } catch {
    return fallback;
  }
}

/**
 * Select optimal Gemini model tier + thinking budget for the turn.
 * Simple turns -> gemini-2.5-flash-lite (thinkingBudget: 0)
 * Complex turns -> gemini-3.5-flash-lite (thinkingLevel: low) with fallback to gemini-2.5-flash-lite (thinkingBudget: 0)
 * @param {{ query?: string, images?: unknown[], history?: unknown[], hasProductHint?: boolean, needsQuote?: boolean, isRepair?: boolean, hasKnowledgeContext?: boolean, smartRoutingEnabled?: boolean }} [opts]
 */
export function selectGeminiRoute({
  query = "",
  images = [],
  history = [],
  hasProductHint = false,
  needsQuote = false,
  isRepair = false,
  hasKnowledgeContext = false,
  smartRoutingEnabled = readEnvFlag("CHAT_SMART_ROUTING_ENABLED", true),
} = {}) {
  const cleanQuery = String(query ?? "").trim();
  const hasImages = Array.isArray(images) && images.length > 0;
  const multiConstraint = cleanQuery.length > 140 || MULTI_CONSTRAINT_RE.test(cleanQuery);
  const isSimpleTurn = !hasImages
    && !hasProductHint
    && !needsQuote
    && !isRepair
    && !hasKnowledgeContext
    && !multiConstraint
    && (GREETING_OR_ACK_RE.test(cleanQuery) || (cleanQuery.length <= 90 && (Array.isArray(history) ? history.length : 0) <= 6));

  if (!smartRoutingEnabled) {
    return {
      tier: "default",
      primaryModel: "gemini-2.5-flash-lite",
      models: [
        { model: "gemini-2.5-flash-lite", thinkingBudget: 0 },
        { model: "gemini-3.5-flash-lite", thinkingLevel: "minimal" },
      ],
      maxOutputTokens: 1024,
      temperature: 0.25,
      timeoutMs: DEFAULT_FETCH_TIMEOUT_MS,
      retryPerModel: RETRY_PER_MODEL,
    };
  }

  if (isSimpleTurn) {
    return {
      tier: "simple",
      primaryModel: "gemini-2.5-flash-lite",
      models: [
        { model: "gemini-2.5-flash-lite", thinkingBudget: 0 },
        { model: "gemini-3.5-flash-lite", thinkingLevel: "minimal" },
      ],
      maxOutputTokens: 1024,
      temperature: 0.25,
      timeoutMs: DEFAULT_FETCH_TIMEOUT_MS,
      retryPerModel: RETRY_PER_MODEL,
    };
  }

  return {
    tier: "complex",
    primaryModel: "gemini-3.5-flash-lite",
    models: [
      { model: "gemini-3.5-flash-lite", thinkingLevel: "low" },
      { model: "gemini-2.5-flash-lite", thinkingBudget: 0 },
    ],
    maxOutputTokens: 1024,
    temperature: 0.25,
    timeoutMs: DEFAULT_FETCH_TIMEOUT_MS,
    retryPerModel: RETRY_PER_MODEL,
  };
}

/**
 * Order prompt blocks for Gemini Implicit Context Caching:
 * - Static immutable prefix (SAFETY_RULES + PERSONA + TOOLING_GUIDE) first.
 * - Dynamic turn context (structured_state, learning_guidance, knowledgeContext, activeItem) appended at the end / user context block.
 * @param {{ staticSystemPrompt: string, dynamicBlocks?: string[], appendDynamicToSystem?: boolean }} opts
 */
export function buildCacheFriendlyPrompt({
  staticSystemPrompt,
  dynamicBlocks = [],
  appendDynamicToSystem = false,
}) {
  const cleanStatic = String(staticSystemPrompt ?? "").trim();
  const cleanDynamic = (Array.isArray(dynamicBlocks) ? dynamicBlocks : [])
    .map((block) => String(block ?? "").trim())
    .filter(Boolean)
    .join("\n\n");

  if (appendDynamicToSystem) {
    return {
      systemInstruction: cleanDynamic ? `${cleanStatic}\n\n${cleanDynamic}` : cleanStatic,
      userContextBlock: "",
    };
  }

  return {
    systemInstruction: cleanStatic,
    userContextBlock: cleanDynamic,
  };
}

function jitteredDelayMs(attempt) {
  const base = RETRY_BACKOFF_MS[Math.min(attempt, RETRY_BACKOFF_MS.length - 1)] ?? 900;
  const jitter = Math.floor(Math.random() * 120);
  return base + jitter;
}

export async function streamGeminiOnce({
  apiKey,
  model,
  thinkingBudget = 0,
  thinkingLevel = null,
  maxOutputTokens = 1024,
  temperature = 0.25,
  systemPrompt,
  contents,
  tools = [],
  onText = () => {},
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  fetchImpl = fetch,
}) {
  const toolConfig = Array.isArray(tools) && tools.length > 0 ? { tools } : {};
  const isGemini3 = /^gemini-3/i.test(String(model ?? ""));
  const thinkingConfig = isGemini3
    ? { thinkingLevel: thinkingLevel ?? (thinkingBudget === 0 ? "minimal" : "low") }
    : { thinkingBudget };
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException(`Gemini ${model} timed out after ${timeoutMs}ms`, "TimeoutError")),
    timeoutMs,
  );
  try {
    const res = await fetchImpl(`${GEMINI_BASE}/${model}:streamGenerateContent?alt=sse&key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        ...toolConfig,
        generationConfig: {
          temperature,
          maxOutputTokens,
          topP: 0.95,
          thinkingConfig,
        },
        safetySettings: [
          { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
          { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
          { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
          { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
        ],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini ${res.status} (${model}): ${errText.slice(0, 500)}`);
    }
    if (!res.body) throw new Error(`Gemini empty body (${model})`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";
    const toolCalls = [];
    const allParts = [];
    const usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n\n")) !== -1 || (idx = buffer.indexOf("\r\n\r\n")) !== -1) {
        const sep = buffer.substring(idx, idx + 4) === "\r\n\r\n" ? 4 : 2;
        const event = buffer.slice(0, idx);
        buffer = buffer.slice(idx + sep);
        const lines = event.split(/\r?\n/);
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const dataStr = line.slice(line[5] === " " ? 6 : 5);
          if (!dataStr || dataStr === "[DONE]") continue;
          try {
            const data = JSON.parse(dataStr);
            const parts = data?.candidates?.[0]?.content?.parts ?? [];
            for (const part of parts) {
              if (typeof part.text === "string" && part.text && !part.thought) {
                fullText += part.text;
                onText(part.text);
              }
              if (part.functionCall) {
                toolCalls.push({ name: part.functionCall.name, args: part.functionCall.args ?? {} });
              }
              allParts.push(part);
            }
            const u = data?.usageMetadata;
            if (u) {
              usage.prompt_tokens = Number(u.promptTokenCount ?? usage.prompt_tokens);
              usage.completion_tokens = Number(u.candidatesTokenCount ?? usage.completion_tokens);
              usage.total_tokens = Number(u.totalTokenCount ?? usage.total_tokens);
            }
          } catch { /* skip malformed SSE chunk */ }
        }
      }
    }
    return { fullText, toolCalls, allParts, usage, model };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {{ apiKey: string, route?: any, systemPrompt: string, contents: any[], tools?: unknown[], onText?: (chunk: string) => void, forceZeroThinking?: boolean, fetchImpl?: typeof fetch, delayFn?: (ms: number) => Promise<void> }} opts
 */
export async function streamGeminiWithRoute({
  apiKey,
  route,
  systemPrompt,
  contents,
  tools = [],
  onText = () => {},
  forceZeroThinking = false,
  fetchImpl = fetch,
  delayFn = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  const activeRoute = route ?? selectGeminiRoute();
  const modelList = Array.isArray(activeRoute.models) && activeRoute.models.length > 0
    ? activeRoute.models
    : [{ model: "gemini-2.5-flash-lite", thinkingBudget: 0 }];
  const retries = Math.max(1, Number(activeRoute.retryPerModel ?? RETRY_PER_MODEL));
  let lastErr = null;

  for (const spec of modelList) {
    const model = spec.model;
    const thinkingBudget = forceZeroThinking ? 0 : (spec.thinkingBudget ?? 0);
    const thinkingLevel = forceZeroThinking ? "minimal" : (spec.thinkingLevel ?? null);
    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        return await streamGeminiOnce({
          apiKey,
          model,
          thinkingBudget,
          thinkingLevel,
          maxOutputTokens: activeRoute.maxOutputTokens ?? 1024,
          temperature: activeRoute.temperature ?? 0.25,
          systemPrompt,
          contents,
          tools,
          onText,
          timeoutMs: activeRoute.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
          fetchImpl,
        });
      } catch (err) {
        lastErr = err;
        const msg = String(err?.message ?? err ?? "");
        const name = String(err?.name ?? "");
        const transient = name === "TimeoutError" || name === "AbortError"
          || /\b(429|500|502|503|504)\b|UNAVAILABLE|timed?\s*out/i.test(msg);
        if (!transient) break;
        if (attempt + 1 < retries) {
          await delayFn(jitteredDelayMs(attempt));
        }
      }
    }
  }
  throw lastErr ?? new Error("Gemini all models failed");
}
