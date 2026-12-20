#!/usr/bin/env node
/**
 * Builds public/fonts/taka-{600,700}.woff2: a one-glyph subset (U+09F3 ৳) of Noto Sans Bengali.
 * Sora and Inter have no Bengali script, so without this the ৳ would fall back to a system font
 * with different metrics. The subset is a few hundred bytes. Run once: `node scripts/build-taka-font.mjs`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import subsetFont from 'subset-font';

mkdirSync('public/fonts', { recursive: true });
for (const weight of [600, 700]) {
  const src = readFileSync(`node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-${weight}-normal.woff2`);
  const out = await subsetFont(src, '৳', { targetFormat: 'woff2' });
  writeFileSync(`public/fonts/taka-${weight}.woff2`, out);
  console.log(`taka-${weight}.woff2: ${out.length} bytes`);
}
