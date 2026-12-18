import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const cncPageTsx = readFileSync(new URL('../apps/storefront/app/cnc-service/page.tsx', import.meta.url), 'utf8');
const cncPortfolioTs = readFileSync(new URL('../apps/storefront/lib/cncPortfolio.ts', import.meta.url), 'utf8');
const cncGalleryTsx = readFileSync(new URL('../apps/storefront/components/CncPortfolioGallery.tsx', import.meta.url), 'utf8');
const uiTsx = readFileSync(new URL('../apps/storefront/components/ui.tsx', import.meta.url), 'utf8');
const mobileNavTsx = readFileSync(
  new URL('../apps/storefront/components/MobileNavigation.tsx', import.meta.url),
  'utf8',
);
const homePageTsx = readFileSync(new URL('../apps/storefront/app/page.tsx', import.meta.url), 'utf8');
const sitemapTs = readFileSync(new URL('../apps/storefront/app/sitemap.ts', import.meta.url), 'utf8');
const vercelJson = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const customerChatTsx = readFileSync(new URL('../frontend/src/pages/CustomerChat.tsx', import.meta.url), 'utf8');

function sectionBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing marker: ${startMarker}`);
  if (!endMarker) return source.slice(start);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `Missing end marker: ${endMarker}`);
  return source.slice(start, end);
}

test('CNC service page exists with SEO metadata, JSON-LD, and verified machine groups', () => {
  assert.match(cncPageTsx, /alternates:\s*\{\s*canonical:\s*"\/cnc-service"\s*\}/);
  assert.match(cncPageTsx, /บริการงาน CNC ครบวงจร/);
  assert.match(cncPageTsx, /"@type":\s*"Service"/);
  assert.match(cncPageTsx, /faqLd\(FAQS\)/);
  assert.match(cncPageTsx, /breadcrumbLd\(/);

  for (const model of ['VTEC', 'CHEVALIER', 'AWEA', 'Kraft', 'AMS', 'EXCEL', 'JINN FA', 'MIYANO', 'Cincom']) {
    assert.ok(cncPageTsx.includes(model), `Expected verified machine model ${model} on /cnc-service`);
  }
});

test('Footer quick menu includes CNC service link, and top navigation excludes it', () => {
  const footerQuickMenu = sectionBetween(uiTsx, '<h3 className={underline}>เมนูด่วน</h3>', '</ul>');
  assert.match(footerQuickMenu, /<Link href="\/cnc-service"[^>]*>บริการงาน CNC ครบวงจร<\/Link>/);

  const navSection = sectionBetween(uiTsx, 'export function Nav', 'export const FOOTER_DOWNLOADS');
  assert.doesNotMatch(navSection, /\/cnc-service|CNC/);
  assert.doesNotMatch(mobileNavTsx, /\/cnc-service|CNC/);
});

test('Homepage CNC card routes internally to /cnc-service and sitemap lists it', () => {
  assert.match(homePageTsx, /href:\s*"\/cnc-service"/);
  assert.doesNotMatch(homePageTsx, /\/widget/);
  assert.match(sitemapTs, /\/cnc-service/);
});

test('CNC service contact section uses 081-144-2000 directly for Jack and preserves emails', () => {
  assert.match(cncPageTsx, /081-144-2000/);
  assert.match(cncPageTsx, /Line ID: 081-144-2000/);
  assert.match(cncPageTsx, /ติดต่อคุณแจ็คโดยตรง/);
  assert.match(cncPageTsx, /info@jnac\.co\.th, jnac\.co\.th@gmail\.com/);
  assert.doesNotMatch(cncPageTsx, /02-101-5587|08-0016-1700|Line ID:\s*@jnac/);
});

test('vercel.json redirects top-level bare /center/widget navigations to /cnc-service', () => {
  const rule = vercelJson.redirects?.find((r) => r.source === '/center/widget');
  assert.ok(rule, 'Expected /center/widget redirect rule in vercel.json');
  assert.equal(rule.destination, '/cnc-service');
  assert.equal(rule.permanent, false);
  assert.deepEqual(rule.has, [{ type: 'header', key: 'sec-fetch-dest', value: 'document' }]);
  assert.deepEqual(
    rule.missing.map((m) => m.key).sort(),
    ['label', 'offset', 'open', 'pos'],
  );
});

test('CustomerChat.tsx falls back to redirecting bare top-level /center/widget to /cnc-service while preserving iframe embeds', () => {
  assert.match(customerChatTsx, /export function shouldRedirectStandaloneWidgetToCnc/);
  assert.match(customerChatTsx, /window\.location\.replace\('\/cnc-service'\)/);

  const fnStart = customerChatTsx.indexOf('export function shouldRedirectStandaloneWidgetToCnc');
  const fnEnd = customerChatTsx.indexOf('export default function CustomerChat', fnStart);
  assert.notEqual(fnStart, -1);
  assert.notEqual(fnEnd, -1);
  const fnBody = customerChatTsx
    .slice(fnStart, fnEnd)
    .replace('export function shouldRedirectStandaloneWidgetToCnc(', 'function shouldRedirectStandaloneWidgetToCnc(')
    .replace(/:\s*Pick<Window,[^>]+>\s*\|\s*undefined/, '')
    .replace(/\):\s*boolean\s*\{/, ') {');

  const evaluate = new Function(`${fnBody}; return shouldRedirectStandaloneWidgetToCnc;`)();

  const sameWin = { location: { search: '' } };
  sameWin.self = sameWin;
  sameWin.top = sameWin;
  assert.equal(evaluate(sameWin), true);

  const withQuery = { location: { search: '?pos=br&offset=16' } };
  withQuery.self = withQuery;
  withQuery.top = withQuery;
  assert.equal(evaluate(withQuery), false);

  const inIframe = { self: {}, top: {}, location: { search: '' } };
  assert.equal(evaluate(inIframe), false);
});

const EXPECTED_CNC_WEBP_FILES = [
  'cnc-machining-single.webp',
  'cnc-machining-mass.webp',
  'cnc-machining-project.webp',
  'cnc-lathe-single.webp',
  'cnc-lathe-mass.webp',
  'cnc-lathe-project.webp',
  'jig-fixture-single.webp',
  'jig-fixture-mass.webp',
  'jig-fixture-project.webp',
  'ict-tester-single.webp',
  'ict-tester-mass.webp',
  'ict-tester-project.webp',
];

function loadCncPortfolioModule() {
  const exports = {};
  const code = ts.transpileModule(cncPortfolioTs, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  runInNewContext(code, { exports, Object, Array });
  return exports;
}

test('All 12 CNC portfolio WebP images exist, are non-empty, < 220 KB, and have valid RIFF....WEBP magic bytes', () => {
  const maxBytes = 220 * 1024;
  for (const fileName of EXPECTED_CNC_WEBP_FILES) {
    const fileUrl = new URL(`../apps/storefront/public/cnc-portfolio/${fileName}`, import.meta.url);
    assert.equal(existsSync(fileUrl), true, `Missing WebP image: ${fileName}`);

    const { size } = statSync(fileUrl);
    assert.ok(size > 0, `Expected non-empty WebP image: ${fileName}`);
    assert.ok(size < maxBytes, `Expected ${fileName} (${size} bytes) to be < ${maxBytes} bytes`);

    const header = readFileSync(fileUrl).subarray(0, 12);
    assert.equal(header.subarray(0, 4).toString('ascii'), 'RIFF', `Invalid RIFF header in ${fileName}`);
    assert.equal(header.subarray(8, 12).toString('ascii'), 'WEBP', `Invalid WEBP signature in ${fileName}`);
  }
});

test('cncPortfolio.ts covers all 4 category IDs and all 3 work types per category (12 items total)', () => {
  const { CNC_PORTFOLIO_CATEGORIES, CNC_PORTFOLIO_ITEMS } = loadCncPortfolioModule();

  const expectedCategories = ['machining', 'lathe', 'jig-fixture', 'ict-tester'];
  const expectedWorkTypes = ['งานชิ้นเดียว', 'งานแมสจำนวนมาก', 'งานโปรเจกต์'];

  assert.equal(CNC_PORTFOLIO_CATEGORIES.length, 4);
  assert.deepEqual(
    Array.from(CNC_PORTFOLIO_CATEGORIES, (c) => c.id),
    expectedCategories,
  );
  for (const category of CNC_PORTFOLIO_CATEGORIES) {
    assert.ok(category.coverSrc.startsWith('/cnc-portfolio/'), `Unexpected coverSrc: ${category.coverSrc}`);
    const coverFile = category.coverSrc.replace('/cnc-portfolio/', '');
    assert.ok(EXPECTED_CNC_WEBP_FILES.includes(coverFile), `Unknown category coverSrc file: ${coverFile}`);
  }

  assert.equal(CNC_PORTFOLIO_ITEMS.length, 12);
  const seenIds = new Set();
  const seenImageSrcs = new Set();

  for (const categoryId of expectedCategories) {
    const items = Array.from(CNC_PORTFOLIO_ITEMS).filter((item) => item.categoryId === categoryId);
    assert.equal(items.length, 3, `Expected 3 items for category ${categoryId}`);
    assert.deepEqual(
      items.map((item) => item.workType),
      expectedWorkTypes,
      `Expected all 3 work types for category ${categoryId}`,
    );

    for (const item of items) {
      assert.ok(item.id.length > 0 && !seenIds.has(item.id), `Duplicate or empty item id: ${item.id}`);
      seenIds.add(item.id);
      assert.ok(item.title.trim().length > 0, `Missing title on ${item.id}`);
      assert.ok(item.description.trim().length > 0, `Missing description on ${item.id}`);
      assert.ok(item.imageAlt.trim().length > 0, `Missing imageAlt on ${item.id}`);
      assert.ok(item.imageSrc.startsWith('/cnc-portfolio/'), `Invalid imageSrc on ${item.id}`);
      const fileName = item.imageSrc.replace('/cnc-portfolio/', '');
      assert.ok(EXPECTED_CNC_WEBP_FILES.includes(fileName), `Unexpected WebP filename on ${item.id}: ${fileName}`);
      seenImageSrcs.add(fileName);
    }
  }

  assert.equal(seenImageSrcs.size, 12, 'Expected all 12 distinct WebP files to be referenced by CNC_PORTFOLIO_ITEMS');
});

test('cnc-service/page.tsx renders service card cover images and CncPortfolioGallery', () => {
  assert.match(cncPageTsx, /import CncPortfolioGallery from "@\/components\/CncPortfolioGallery"/);
  assert.match(cncPageTsx, /import \{ CNC_PORTFOLIO_CATEGORIES \} from "@\/lib\/cncPortfolio"/);
  assert.match(cncPageTsx, /<Image[\s\S]*?src=\{`\$\{SHOP_BASE_PATH\}\$\{svc\.coverSrc\}`\}/);
  assert.match(cncPageTsx, /href="#portfolio-gallery"/);
  assert.match(cncPageTsx, /<section id="portfolio-gallery"/);
  assert.match(cncPageTsx, /<CncPortfolioGallery shopBasePath=\{SHOP_BASE_PATH\} \/>/);

  assert.match(cncGalleryTsx, /^"use client";/);
  assert.match(cncGalleryTsx, /<Image[\s\S]*?src=\{`\$\{shopBasePath\}\$\{item\.imageSrc\}`\}/);
  assert.match(cncGalleryTsx, /role="dialog"/);
});
