import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_HOST = 'www.jnac.online';
export const DEFAULT_SITEMAP_URL = 'https://www.jnac.online/sitemap.xml';
export const DEFAULT_INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const MAX_INDEXNOW_BATCH_SIZE = 10_000;
export const INDEXNOW_KEY_RE = /^[a-zA-Z0-9-]{8,128}$/;

const AUTO_KEY_FILE_RE = /^([0-9a-f]{8,128})\.txt$/i;
const DEFAULT_PUBLIC_DIR = fileURLToPath(new URL('../apps/storefront/public', import.meta.url));

/** Validate a bare hostname (no scheme or path) for IndexNow payloads. */
export function validateHost(host) {
  if (typeof host !== 'string' || !host.trim()) {
    throw new Error('IndexNow host must be a non-empty hostname.');
  }
  const trimmed = host.trim();
  if (trimmed.includes('://') || trimmed.includes('/')) {
    throw new Error(`Invalid IndexNow host "${host}": provide a bare hostname such as "${DEFAULT_HOST}".`);
  }
  return trimmed;
}

/** Validate an IndexNow key against the protocol rules (8-128 [a-zA-Z0-9-]). */
export function validateIndexNowKey(key) {
  if (typeof key !== 'string' || !INDEXNOW_KEY_RE.test(key)) {
    throw new Error('Invalid IndexNow key: expected 8-128 characters matching [a-zA-Z0-9-].');
  }
  return key;
}

/**
 * Resolve and verify the IndexNow key file from apps/storefront/public/<key>.txt.
 * Enforces an exact byte-for-byte match between filename stem and file contents.
 */
export async function resolveIndexNowKey({ publicDir = DEFAULT_PUBLIC_DIR, key, host = DEFAULT_HOST } = {}) {
  const validHost = validateHost(host);
  let resolvedKey = key;
  let keyFilePath;

  if (resolvedKey !== undefined) {
    validateIndexNowKey(resolvedKey);
    keyFilePath = join(publicDir, `${resolvedKey}.txt`);
  } else {
    const entries = await readdir(publicDir, { withFileTypes: true });
    const candidates = entries
      .filter((entry) => entry.isFile() && AUTO_KEY_FILE_RE.test(entry.name))
      .map((entry) => entry.name)
      .sort();

    if (candidates.length === 0) {
      throw new Error(`No IndexNow key .txt file found in ${publicDir}.`);
    }
    if (candidates.length > 1) {
      throw new Error(`Multiple IndexNow key .txt files found in ${publicDir}: ${candidates.join(', ')}.`);
    }

    const match = candidates[0].match(AUTO_KEY_FILE_RE);
    resolvedKey = validateIndexNowKey(match[1]);
    keyFilePath = join(publicDir, candidates[0]);
  }

  const content = await readFile(keyFilePath, 'utf8');
  if (content !== resolvedKey) {
    throw new Error(
      `Invalid IndexNow key file ${keyFilePath}: file content must strictly equal "${resolvedKey}" with no extra text or whitespace.`,
    );
  }

  return {
    key: resolvedKey,
    keyFilePath,
    keyLocation: `https://${validHost}/${resolvedKey}.txt`,
  };
}

function decodeXmlEntities(text) {
  return text
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'");
}

function normalizeUrlsForHost(rawUrls, host, { strict = false } = {}) {
  const validHost = validateHost(host);
  const seen = new Set();
  const normalized = [];

  for (const raw of rawUrls) {
    const candidate = typeof raw === 'string' ? raw.trim() : '';
    if (!candidate) continue;

    let parsed;
    try {
      parsed = new URL(candidate);
    } catch {
      if (strict) throw new Error(`Invalid URL: "${candidate}".`);
      continue;
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      if (strict) throw new Error(`Unsupported URL protocol for IndexNow: "${candidate}".`);
      continue;
    }
    if (parsed.host !== validHost) {
      if (strict) {
        throw new Error(`URL host mismatch for "${candidate}": expected "${validHost}", got "${parsed.host}".`);
      }
      continue;
    }

    const href = parsed.toString();
    if (!seen.has(href)) {
      seen.add(href);
      normalized.push(href);
    }
  }

  return normalized;
}

/** Parse `<loc>` entries from a sitemap `<urlset>` or `<sitemapindex>` XML document. */
export function parseSitemapXml(xml, host = DEFAULT_HOST) {
  if (typeof xml !== 'string' || !xml.trim()) {
    throw new Error('Sitemap XML is empty.');
  }
  const cleanXml = xml.replace(/<!--[\s\S]*?-->/g, '');
  const isIndex = /<sitemapindex\b/i.test(cleanXml);

  if (isIndex) {
    const childSitemaps = [];
    for (const block of cleanXml.matchAll(/<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi)) {
      const loc = block[1].match(/<loc\b[^>]*>([\s\S]*?)<\/loc>/i);
      if (loc) childSitemaps.push(decodeXmlEntities(loc[1].trim()));
    }
    return { childSitemaps: normalizeUrlsForHost(childSitemaps, host), urls: [] };
  }

  const rawLocs = [];
  const urlBlocks = [...cleanXml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)];
  if (urlBlocks.length > 0) {
    for (const block of urlBlocks) {
      const loc = block[1].match(/<loc\b[^>]*>([\s\S]*?)<\/loc>/i);
      if (loc) rawLocs.push(decodeXmlEntities(loc[1].trim()));
    }
  } else {
    for (const loc of cleanXml.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc>/gi)) {
      rawLocs.push(decodeXmlEntities(loc[1].trim()));
    }
  }

  return { childSitemaps: [], urls: normalizeUrlsForHost(rawLocs, host) };
}

async function readSitemapSource(source, fetchImpl) {
  if (/^https?:\/\//i.test(source)) {
    const response = await fetchImpl(source, {
      headers: { Accept: 'application/xml, text/xml;q=0.9, */*;q=0.8' },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch sitemap ${source}: HTTP ${response.status}`);
    }
    return await response.text();
  }
  const filePath = source.startsWith('file://') ? fileURLToPath(source) : source;
  return await readFile(filePath, 'utf8');
}

/** Load and deduplicate all matching-host URLs from a sitemap URL or local XML file. */
export async function loadSitemapUrls({
  sitemap = DEFAULT_SITEMAP_URL,
  host = DEFAULT_HOST,
  fetchImpl = globalThis.fetch,
} = {}) {
  const validHost = validateHost(host);
  const visited = new Set();
  const collected = [];

  async function visit(target, depth) {
    if (visited.has(target) || depth > 2) return;
    visited.add(target);
    const xml = await readSitemapSource(target, fetchImpl);
    const { childSitemaps, urls } = parseSitemapXml(xml, validHost);
    collected.push(...urls);
    for (const child of childSitemaps) {
      await visit(child, depth + 1);
    }
  }

  await visit(sitemap, 0);
  return normalizeUrlsForHost(collected, validHost);
}

/** Split URLs into IndexNow-compliant batches (1..10,000 URLs per batch). */
export function chunkUrls(urls, batchSize = MAX_INDEXNOW_BATCH_SIZE) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_INDEXNOW_BATCH_SIZE) {
    throw new Error(`Invalid batchSize ${batchSize}: must be an integer between 1 and ${MAX_INDEXNOW_BATCH_SIZE}.`);
  }
  const batches = [];
  for (let i = 0; i < urls.length; i += batchSize) {
    batches.push(urls.slice(i, i + batchSize));
  }
  return batches;
}

/** Construct and validate a single IndexNow JSON submission payload. */
export function buildIndexNowPayload({ host = DEFAULT_HOST, key, keyLocation, urlList }) {
  const validHost = validateHost(host);
  const validKey = validateIndexNowKey(key);

  let parsedKeyLocation;
  try {
    parsedKeyLocation = new URL(keyLocation);
  } catch {
    throw new Error(`Invalid keyLocation URL: "${keyLocation}".`);
  }
  if (parsedKeyLocation.host !== validHost) {
    throw new Error(`keyLocation host "${parsedKeyLocation.host}" must match "${validHost}".`);
  }

  if (!Array.isArray(urlList) || urlList.length === 0 || urlList.length > MAX_INDEXNOW_BATCH_SIZE) {
    throw new Error(`urlList must contain between 1 and ${MAX_INDEXNOW_BATCH_SIZE} URLs.`);
  }
  const validUrls = normalizeUrlsForHost(urlList, validHost, { strict: true });
  if (validUrls.length !== urlList.length) {
    throw new Error('urlList contains duplicate or empty URLs.');
  }

  return {
    host: validHost,
    key: validKey,
    keyLocation: parsedKeyLocation.toString(),
    urlList: validUrls,
  };
}

/** Resolve key, gather URLs (explicit or from sitemap), batch them, and submit or dry-run. */
export async function submitIndexNow({
  urls,
  sitemap = DEFAULT_SITEMAP_URL,
  host = DEFAULT_HOST,
  key,
  publicDir = DEFAULT_PUBLIC_DIR,
  batchSize = MAX_INDEXNOW_BATCH_SIZE,
  endpoint = DEFAULT_INDEXNOW_ENDPOINT,
  dryRun = false,
  fetchImpl = globalThis.fetch,
} = {}) {
  const validHost = validateHost(host);
  const resolved = await resolveIndexNowKey({ publicDir, key, host: validHost });
  const targetUrls = Array.isArray(urls)
    ? normalizeUrlsForHost(urls, validHost, { strict: true })
    : await loadSitemapUrls({ sitemap, host: validHost, fetchImpl });

  const batches = chunkUrls(targetUrls, batchSize).map((urlList) =>
    buildIndexNowPayload({
      host: validHost,
      key: resolved.key,
      keyLocation: resolved.keyLocation,
      urlList,
    }),
  );

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      endpoint,
      host: validHost,
      key: resolved.key,
      keyFilePath: resolved.keyFilePath,
      keyLocation: resolved.keyLocation,
      totalUrls: targetUrls.length,
      batchCount: batches.length,
      batches,
    };
  }

  const results = [];
  for (let i = 0; i < batches.length; i++) {
    const payload = batches[i];
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status !== 200 && response.status !== 202 && !response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `IndexNow batch ${i + 1}/${batches.length} failed with HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`,
      );
    }
    results.push({
      batchIndex: i + 1,
      count: payload.urlList.length,
      status: response.status,
    });
  }

  return {
    ok: true,
    dryRun: false,
    endpoint,
    host: validHost,
    key: resolved.key,
    keyFilePath: resolved.keyFilePath,
    keyLocation: resolved.keyLocation,
    totalUrls: targetUrls.length,
    batchCount: batches.length,
    results,
  };
}

/** Parse CLI flags for scripts/submit-indexnow.mjs. */
export function parseCliArgs(argv) {
  const options = {
    dryRun: false,
    help: false,
    sitemap: DEFAULT_SITEMAP_URL,
    host: DEFAULT_HOST,
    batchSize: MAX_INDEXNOW_BATCH_SIZE,
    endpoint: DEFAULT_INDEXNOW_ENDPOINT,
  };
  const explicitUrls = [];
  let hasExplicitUrls = false;

  const takeValue = (args, index, flag) => {
    const eqIdx = args[index].indexOf('=');
    if (eqIdx !== -1) return { value: args[index].slice(eqIdx + 1), nextIndex: index };
    if (index + 1 >= args.length || args[index + 1].startsWith('--')) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return { value: args[index + 1], nextIndex: index + 1 };
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--urls' || arg.startsWith('--urls=')) {
      hasExplicitUrls = true;
      if (arg.startsWith('--urls=')) {
        const items = arg.slice('--urls='.length).split(',').map((s) => s.trim()).filter(Boolean);
        if (items.length === 0) throw new Error('Missing value for --urls.');
        explicitUrls.push(...items);
      } else {
        let collected = 0;
        while (i + 1 < argv.length && !argv[i + 1].startsWith('-')) {
          i++;
          const items = argv[i].split(',').map((s) => s.trim()).filter(Boolean);
          explicitUrls.push(...items);
          collected += items.length;
        }
        if (collected === 0) throw new Error('Missing value for --urls.');
      }
    } else if (arg === '--url' || arg.startsWith('--url=')) {
      hasExplicitUrls = true;
      const { value, nextIndex } = takeValue(argv, i, '--url');
      i = nextIndex;
      explicitUrls.push(value);
    } else if (arg === '--sitemap' || arg.startsWith('--sitemap=')) {
      const { value, nextIndex } = takeValue(argv, i, '--sitemap');
      i = nextIndex;
      options.sitemap = value;
    } else if (arg === '--host' || arg.startsWith('--host=')) {
      const { value, nextIndex } = takeValue(argv, i, '--host');
      i = nextIndex;
      options.host = value;
    } else if (arg === '--key' || arg.startsWith('--key=')) {
      const { value, nextIndex } = takeValue(argv, i, '--key');
      i = nextIndex;
      options.key = value;
    } else if (arg === '--endpoint' || arg.startsWith('--endpoint=')) {
      const { value, nextIndex } = takeValue(argv, i, '--endpoint');
      i = nextIndex;
      options.endpoint = value;
    } else if (arg === '--batch-size' || arg.startsWith('--batch-size=')) {
      const { value, nextIndex } = takeValue(argv, i, '--batch-size');
      i = nextIndex;
      const parsed = Number(value);
      if (!Number.isInteger(parsed)) {
        throw new Error(`Invalid --batch-size "${value}": expected an integer.`);
      }
      options.batchSize = parsed;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (hasExplicitUrls) {
    options.urls = explicitUrls;
  }

  return options;
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const current = resolve(fileURLToPath(import.meta.url));
  return process.platform === 'win32'
    ? entry.toLowerCase() === current.toLowerCase()
    : entry === current;
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2));
  if (options.help) {
    console.log(
      'Usage: node scripts/submit-indexnow.mjs [--dry-run] [--urls <u1,u2>] [--sitemap <url>] [--batch-size <n>] [--host <host>] [--key <key>]',
    );
    return;
  }
  const output = await submitIndexNow(options);
  console.log(JSON.stringify(output, null, 2));
}

if (isDirectExecution()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
