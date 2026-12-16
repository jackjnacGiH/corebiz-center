import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_HOST,
  DEFAULT_INDEXNOW_ENDPOINT,
  MAX_INDEXNOW_BATCH_SIZE,
  buildIndexNowPayload,
  chunkUrls,
  loadSitemapUrls,
  parseCliArgs,
  parseSitemapXml,
  resolveIndexNowKey,
  submitIndexNow,
} from '../scripts/submit-indexnow.mjs';

const publicDir = fileURLToPath(new URL('../apps/storefront/public', import.meta.url));
const scriptPath = fileURLToPath(new URL('../scripts/submit-indexnow.mjs', import.meta.url));

test('apps/storefront/public contains one valid 32-char lowercase hex IndexNow key file matching its exact content', async () => {
  const txtFiles = readdirSync(publicDir).filter((name) => /^[0-9a-f]+\.txt$/i.test(name));
  assert.equal(txtFiles.length, 1, `Expected exactly 1 hex IndexNow key .txt file, found: ${txtFiles.join(', ')}`);

  const filename = txtFiles[0];
  assert.match(filename, /^[0-9a-f]{32}\.txt$/, 'Key filename must be 32 lowercase hex chars + .txt');
  const expectedKey = filename.slice(0, -4);
  const rawBody = readFileSync(join(publicDir, filename), 'utf8');
  assert.equal(rawBody, expectedKey, 'Key file body must strictly equal key without whitespace or newlines');

  const resolved = await resolveIndexNowKey({ publicDir });
  assert.equal(resolved.key, expectedKey);
  assert.equal(resolved.keyLocation, `https://${DEFAULT_HOST}/${expectedKey}.txt`);
});

test('resolveIndexNowKey rejects missing, malformed, or mismatched key files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'indexnow-key-test-'));
  try {
    await assert.rejects(() => resolveIndexNowKey({ publicDir: dir }), /No IndexNow key/);

    const key = '0123456789abcdef0123456789abcdef';
    writeFileSync(join(dir, `${key}.txt`), `${key}\n`, 'utf8');
    await assert.rejects(() => resolveIndexNowKey({ publicDir: dir }), /strictly equal/);

    writeFileSync(join(dir, `${key}.txt`), key, 'utf8');
    const ok = await resolveIndexNowKey({ publicDir: dir });
    assert.equal(ok.key, key);

    writeFileSync(join(dir, 'fedcba9876543210fedcba9876543210.txt'), 'fedcba9876543210fedcba9876543210', 'utf8');
    await assert.rejects(() => resolveIndexNowKey({ publicDir: dir }), /Multiple IndexNow key/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parseSitemapXml and loadSitemapUrls extract deduplicated host-matching URLs and follow sitemapindex', async () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>https://www.jnac.online/</loc></url>
      <url><loc>https://www.jnac.online/products?cat=1&amp;sort=asc</loc></url>
      <url><loc>https://www.jnac.online/products?cat=1&amp;sort=asc</loc></url>
      <url><loc>https://other.example.com/ignored</loc></url>
    </urlset>`;
  const parsed = parseSitemapXml(xml, DEFAULT_HOST);
  assert.deepEqual(parsed.urls, [
    'https://www.jnac.online/',
    'https://www.jnac.online/products?cat=1&sort=asc',
  ]);

  const responses = new Map([
    [
      'https://www.jnac.online/sitemap.xml',
      '<sitemapindex><sitemap><loc>https://www.jnac.online/sitemap-a.xml</loc></sitemap></sitemapindex>',
    ],
    [
      'https://www.jnac.online/sitemap-a.xml',
      '<urlset><url><loc>https://www.jnac.online/cnc-service</loc></url></urlset>',
    ],
  ]);

  const urls = await loadSitemapUrls({
    sitemap: 'https://www.jnac.online/sitemap.xml',
    fetchImpl: async (url) => {
      const body = responses.get(String(url));
      return { ok: Boolean(body), status: body ? 200 : 404, text: async () => body ?? '' };
    },
  });
  assert.deepEqual(urls, ['https://www.jnac.online/cnc-service']);
});

test('chunkUrls and buildIndexNowPayload enforce batch limits, structure, and host matching', async () => {
  const resolved = await resolveIndexNowKey({ publicDir });
  const urls = [
    'https://www.jnac.online/',
    'https://www.jnac.online/products',
    'https://www.jnac.online/cnc-service',
  ];
  const chunks = chunkUrls(urls, 2);
  assert.equal(chunks.length, 2);
  assert.deepEqual(chunks[0], ['https://www.jnac.online/', 'https://www.jnac.online/products']);
  assert.deepEqual(chunks[1], ['https://www.jnac.online/cnc-service']);

  const payload = buildIndexNowPayload({
    host: DEFAULT_HOST,
    key: resolved.key,
    keyLocation: resolved.keyLocation,
    urlList: chunks[0],
  });
  assert.deepEqual(payload, {
    host: 'www.jnac.online',
    key: resolved.key,
    keyLocation: `https://www.jnac.online/${resolved.key}.txt`,
    urlList: ['https://www.jnac.online/', 'https://www.jnac.online/products'],
  });

  assert.throws(() => chunkUrls(urls, MAX_INDEXNOW_BATCH_SIZE + 1), /Invalid batchSize/);
  assert.throws(
    () =>
      buildIndexNowPayload({
        host: DEFAULT_HOST,
        key: resolved.key,
        keyLocation: resolved.keyLocation,
        urlList: ['https://www.jnac.co.th/'],
      }),
    /host mismatch/,
  );
});

test('submitIndexNow dry-run never sends POST requests and mocked live mode submits batches', async () => {
  const resolved = await resolveIndexNowKey({ publicDir });
  const requests = [];
  const sitemapXml = `<urlset>
    <url><loc>https://www.jnac.online/</loc></url>
    <url><loc>https://www.jnac.online/about</loc></url>
    <url><loc>https://www.jnac.online/cnc-service</loc></url>
  </urlset>`;

  const mockFetch = async (url, init) => {
    requests.push({ url: String(url), method: init?.method ?? 'GET', init });
    if (String(url).endsWith('/sitemap.xml')) {
      return { ok: true, status: 200, text: async () => sitemapXml };
    }
    return { ok: true, status: 202, text: async () => '' };
  };

  const dry = await submitIndexNow({
    publicDir,
    batchSize: 2,
    dryRun: true,
    fetchImpl: mockFetch,
  });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.totalUrls, 3);
  assert.equal(dry.batchCount, 2);
  assert.equal(dry.batches[0].key, resolved.key);
  assert.equal(dry.batches[0].keyLocation, resolved.keyLocation);
  assert.equal(requests.length, 1, 'Dry-run must only GET sitemap and never POST to IndexNow');
  assert.equal(requests[0].method, 'GET');

  requests.length = 0;
  const live = await submitIndexNow({
    publicDir,
    batchSize: 2,
    dryRun: false,
    fetchImpl: mockFetch,
  });
  assert.equal(live.dryRun, false);
  assert.equal(live.batchCount, 2);
  assert.deepEqual(
    live.results.map((r) => r.status),
    [202, 202],
  );
  const posts = requests.filter((r) => r.method === 'POST');
  assert.equal(posts.length, 2);
  assert.equal(posts[0].url, DEFAULT_INDEXNOW_ENDPOINT);
  assert.equal(posts[0].init.headers['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(JSON.parse(posts[0].init.body).urlList.length, 2);
  assert.equal(JSON.parse(posts[1].init.body).urlList.length, 1);

  await assert.rejects(
    () =>
      submitIndexNow({
        publicDir,
        urls: ['https://www.jnac.online/'],
        dryRun: false,
        fetchImpl: async () => ({ ok: false, status: 403, text: async () => 'Forbidden' }),
      }),
    /HTTP 403/,
  );
});

test('parseCliArgs and CLI --dry-run --urls work end-to-end without network calls', () => {
  const parsed = parseCliArgs([
    '--dry-run',
    '--batch-size=50',
    '--urls',
    'https://www.jnac.online/',
    'https://www.jnac.online/contact',
  ]);
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.batchSize, 50);
  assert.deepEqual(parsed.urls, ['https://www.jnac.online/', 'https://www.jnac.online/contact']);

  const stdout = execFileSync(
    process.execPath,
    [scriptPath, '--dry-run', '--urls', 'https://www.jnac.online/,https://www.jnac.online/about'],
    { encoding: 'utf8' },
  );
  const report = JSON.parse(stdout);
  assert.equal(report.ok, true);
  assert.equal(report.dryRun, true);
  assert.equal(report.host, 'www.jnac.online');
  assert.equal(report.totalUrls, 2);
  assert.equal(report.batchCount, 1);
  assert.deepEqual(report.batches[0].urlList, [
    'https://www.jnac.online/',
    'https://www.jnac.online/about',
  ]);
});

test('Bing Webmaster verification meta tag and BingSiteAuth.xml match token without affecting IndexNow key resolution', async () => {
  const layoutPath = fileURLToPath(new URL('../apps/storefront/app/layout.tsx', import.meta.url));
  const layoutSrc = readFileSync(layoutPath, 'utf8');
  assert.match(layoutSrc, /"msvalidate\.01":\s*"2D16972269BD442E8FABBE9D28F5AA31"/);

  const bingXml = readFileSync(join(publicDir, 'BingSiteAuth.xml'), 'utf8');
  assert.ok(bingXml.includes('<user>2D16972269BD442E8FABBE9D28F5AA31</user>'));

  const resolved = await resolveIndexNowKey({ publicDir });
  assert.equal(resolved.key, '5b0332704e8ec005480727fc2284bde9');
});
