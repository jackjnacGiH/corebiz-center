import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const uiTsx = readFileSync(new URL('../apps/storefront/components/ui.tsx', import.meta.url), 'utf8');
const mobileNavTsx = readFileSync(
  new URL('../apps/storefront/components/MobileNavigation.tsx', import.meta.url),
  'utf8',
);
const nextConfigTs = readFileSync(new URL('../apps/storefront/next.config.ts', import.meta.url), 'utf8');

function sectionBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing marker: ${startMarker}`);
  if (!endMarker) return source.slice(start);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `Missing end marker: ${endMarker}`);
  return source.slice(start, end);
}

test('Footer renders the Download column with the 3 downloadable customer assets', () => {
  const footerSection = sectionBetween(uiTsx, 'export const FOOTER_DOWNLOADS', null);

  assert.match(footerSection, /<h3 className=\{underline\}>Download<\/h3>/);
  assert.match(footerSection, /label:\s*"Catalogs"/);
  assert.match(footerSection, /\/downloads\/jnac_Catalog_2025\.pdf/);
  assert.match(footerSection, /label:\s*"แผนที่"/);
  assert.match(footerSection, /\/downloads\/jnac_Map\.jpg/);
  assert.match(footerSection, /label:\s*"Company Profile"/);
  assert.match(footerSection, /\/downloads\/jnac_Company_Profile\.pdf/);
  assert.match(footerSection, /download=\{item\.filename\}/);
});

test('Download menu is restricted to Footer only (not in Nav or MobileNavigation)', () => {
  const navSection = sectionBetween(uiTsx, 'export function Nav', 'export const FOOTER_DOWNLOADS');

  assert.doesNotMatch(navSection, /Download|ดาวน์โหลด|\/downloads\//);
  assert.doesNotMatch(mobileNavTsx, /Download|ดาวน์โหลด|\/downloads\//);
});

test('next.config.ts attaches Content-Disposition: attachment header for /downloads/:path*', () => {
  assert.match(nextConfigTs, /source:\s*"\/downloads\/:path\*"/);
  assert.match(nextConfigTs, /key:\s*"Content-Disposition",\s*value:\s*"attachment"/);
});

test('All 3 download files exist in apps/storefront/public/downloads/ with valid headers', () => {
  const catalog = readFileSync(
    new URL('../apps/storefront/public/downloads/jnac_Catalog_2025.pdf', import.meta.url),
  );
  const profile = readFileSync(
    new URL('../apps/storefront/public/downloads/jnac_Company_Profile.pdf', import.meta.url),
  );
  const mapJpg = readFileSync(
    new URL('../apps/storefront/public/downloads/jnac_Map.jpg', import.meta.url),
  );

  assert.ok(catalog.length > 0, 'Catalog PDF must be non-empty');
  assert.equal(catalog.subarray(0, 5).toString('ascii'), '%PDF-', 'Catalog must be a valid PDF');

  assert.ok(profile.length > 0, 'Company Profile PDF must be non-empty');
  assert.equal(profile.subarray(0, 5).toString('ascii'), '%PDF-', 'Company Profile must be a valid PDF');

  assert.ok(mapJpg.length > 0, 'Map JPG must be non-empty');
  assert.deepEqual([...mapJpg.subarray(0, 3)], [0xff, 0xd8, 0xff], 'Map must be a valid JPEG');
});

test('Header navigation replaces เปรียบเทียบ with external Google Drive แคตตาล็อก while keeping เปรียบเทียบ in Footer เมนูด่วน', () => {
  const driveUrl = 'https://drive.google.com/file/d/1bQFFiagZfiNxjkfL8xJFEpBTvFNxNeCZ/view?usp=drive_link';
  const navSection = sectionBetween(uiTsx, 'export const HEADER_CATALOG_URL', 'export const FOOTER_DOWNLOADS');
  const footerQuickMenu = sectionBetween(uiTsx, '<h3 className={underline}>เมนูด่วน</h3>', '</ul>');

  assert.ok(navSection.includes(driveUrl), 'Desktop Nav must include Google Drive catalog URL');
  assert.match(navSection, />[\s\n]*แคตตาล็อก[\s\n]*<\/a>/);
  assert.match(navSection, /target="_blank"/);
  assert.match(navSection, /rel="noopener noreferrer"/);
  assert.doesNotMatch(navSection, /href="\/compare"/);

  assert.ok(mobileNavTsx.includes(driveUrl), 'MobileNavigation must include Google Drive catalog URL');
  assert.match(mobileNavTsx, /label:\s*"แคตตาล็อก"/);
  assert.doesNotMatch(mobileNavTsx, /href:\s*"\/compare"/);

  assert.match(footerQuickMenu, /<Link href="\/compare"[^>]*>เปรียบเทียบและเลือกสินค้า<\/Link>/);
});

