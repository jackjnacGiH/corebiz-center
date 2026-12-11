import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cncPageTsx = readFileSync(new URL('../apps/storefront/app/cnc-service/page.tsx', import.meta.url), 'utf8');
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
