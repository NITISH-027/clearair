import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadStaticFiles } from '../server/static.js';

// Paths are relative to the repo root, where `npm test` runs.
const html = readFileSync('public/index.html', 'utf8');
const css = readFileSync('public/styles.css', 'utf8');
const staticFiles = loadStaticFiles();

test('the page has no inline scripts, inline styles or event handler attributes (strict CSP)', () => {
  assert.ok(!/<style[\s>]/i.test(html));
  assert.ok(!/\sstyle\s*=/i.test(html));
  assert.ok(!/\son[a-z]+\s*=/i.test(html));
  assert.equal([...html.matchAll(/<script\b[^>]*>/gi)].filter((m) => !/\bsrc=/.test(m[0])).length, 0);
});

test('the page keeps its accessibility landmarks and decorative art is hidden from assistive tech', () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /class="skip-link" href="#main"/);
  assert.match(html, /<main id="main" tabindex="-1">/);
  assert.match(html, /role="status" aria-live="polite"/);
  assert.match(html, /aria-describedby="household-hint"/);
  for (const [, inner] of html.matchAll(/<legend>([\s\S]*?)<\/legend>/g)) {
    assert.ok(!/<img/.test(inner), 'legends must stay pure text');
  }
  const labelled = [...html.matchAll(/<input id="([^"]+)"/g)].map((m) => m[1]);
  for (const id of labelled) {
    assert.ok(html.includes(`for="${id}"`), `missing label for #${id}`);
  }
});

test('the stylesheet respects reduced motion, forced colors, keeps a focus ring and loads no remote resources', () => {
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /forced-colors: active/);
  assert.match(css, /\.segmented input:checked \+ span[\s\S]*forced-color-adjust:\s*none/);
  assert.match(css, /:focus-visible/);
  assert.ok(!/\.segmented\s*\{[^}]*overflow:\s*hidden/.test(css));
  assert.ok(!/abbr\[title\]/.test(css));
  assert.ok(!/url\(\s*['"]?https?:/i.test(css));
  assert.ok(!/@import/i.test(css));
});

test('every image is a local WebP file, decorative (empty alt), sized and under 60 KB', () => {
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  assert.equal(imgs.length, 6);
  for (const tag of imgs) {
    assert.match(tag, /alt=""/);
    assert.match(tag, /\bwidth="\d+"/);
    assert.match(tag, /\bheight="\d+"/);
    const src = /src="(\/img\/[a-z]+\.webp)"/.exec(tag);
    assert.ok(src, `image must be a local WebP: ${tag}`);
    const asset = staticFiles.get(src[1]);
    assert.ok(asset && asset.data.length < 60 * 1024, `${src[1]} is missing or over 60 KB`);
  }
});

test('every image the scripts add exists on disk', () => {
  const js = readFileSync('public/js/render.js', 'utf8');
  const srcs = [...js.matchAll(/src: '(\/img\/[a-z]+\.webp)'/g)].map((m) => m[1]);
  assert.equal(srcs.length, 3);
  for (const src of srcs) {
    const asset = staticFiles.get(src);
    assert.ok(asset && asset.data.length < 60 * 1024);
  }
  assert.ok(!/<img[^>]*src="http/i.test(html));
});
