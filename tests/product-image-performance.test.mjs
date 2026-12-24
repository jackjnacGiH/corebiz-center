import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { optimizeProductImage } from '../frontend/src/lib/optimize-product-image.ts';

test('new product images follow uniform WebP standard (max 1200px, adaptive q=0.86..0.70 targeting <= 200 KB), skip GIF/small WebP, and keep original on encoder failure', async () => {
  const bitmapDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  let closes = 0, qualities = [], width, height, resultSize = 50_000;
  Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: async () => ({ width: 4000, height: 2000, close() { closes++; } }) });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({
    getContext: () => ({ drawImage(_bitmap, _x, _y, w, h) { width = w; height = h; } }),
    toBlob(resolve, type, q) { qualities.push(q); resolve(new Blob([new Uint8Array(typeof resultSize === 'function' ? resultSize(q) : resultSize)], { type })); },
  }) } });
  try {
    const original = new File([new Uint8Array(6_000_000)], 'product.jpg', { type: 'image/jpeg' });
    const result = await optimizeProductImage(original);
    assert.equal(result.type, 'image/webp'); assert.equal(result.name, 'product.webp');
    assert.equal(width, 1200); assert.equal(height, 600); assert.deepEqual(qualities, [0.86]); assert.equal(closes, 1);

    // Adaptive quality drops down until <= 200 KB (or hits floor 0.70)
    qualities = []; resultSize = (q) => q > 0.75 ? 260_000 : 180_000;
    const adapted = await optimizeProductImage(original);
    assert.equal(adapted.type, 'image/webp'); assert.equal(adapted.size, 180_000);
    assert.deepEqual(qualities, [0.86, 0.82, 0.78, 0.74]);

    // Oversized WebP (> 200 KB) is compressed; already small WebP (<= 200 KB) is skipped
    qualities = []; resultSize = 150_000;
    const bigWebp = new File([new Uint8Array(3_500_000)], 'cover.webp', { type: 'image/webp' });
    const shrunkWebp = await optimizeProductImage(bigWebp);
    assert.equal(shrunkWebp.size, 150_000);
    const smallWebp = new File([new Uint8Array(150_000)], 'ok.webp', { type: 'image/webp' });
    assert.strictEqual(await optimizeProductImage(smallWebp), smallWebp);

    // WebP original that does not shrink stays original
    resultSize = 4_000_000;
    assert.strictEqual(await optimizeProductImage(bigWebp), bigWebp);

    // GIF stays original; encoder error falls back to original
    const gif = new File([new Uint8Array(300_000)], 'anim.gif', { type: 'image/gif' });
    assert.strictEqual(await optimizeProductImage(gif), gif);
    Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: async () => { throw new Error('unsupported'); } });
    assert.strictEqual(await optimizeProductImage(original), original);
  } finally {
    if (bitmapDescriptor) Object.defineProperty(globalThis, 'createImageBitmap', bitmapDescriptor); else delete globalThis.createImageBitmap;
    if (documentDescriptor) Object.defineProperty(globalThis, 'document', documentDescriptor); else delete globalThis.document;
  }
});

const variants = JSON.parse(readFileSync(new URL('../frontend/src/lib/product-image-variants.json', import.meta.url), 'utf8'));
const source = readFileSync(new URL('../frontend/src/lib/product-list-image.ts', import.meta.url), 'utf8');
const exports = {};
runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  { exports, URL, require: () => ({ default: variants }) });
test('only existing public product variants are used; unknown URLs, private/signed images and logos retain originals', () => {
  const origin = 'https://owoedccmuqnzdtxvywgt.supabase.co';
  const prefix = `${origin}/storage/v1/object/public/products/`;
  const [path, variant] = Object.entries(variants)[0];
  assert.equal(exports.productListImage(prefix + path), prefix + variant);
  for (const url of [prefix + 'new-product.jpg', prefix + 'org/logo.jpg', prefix + path + '?token=signed', 'https://example.com/image.jpg', 'bad url']) {
    assert.equal(exports.productListImage(url), url);
  }
});
