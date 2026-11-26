import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/sheet.css'), 'utf8');
const printableCss = css.slice(css.indexOf('@media print'));
const scripts = ['assets/ui.js', 'assets/viewer.js', 'assets/cutter-lab.js', 'assets/lab-ui.js']
  .map((rel) => fs.readFileSync(path.join(root, rel), 'utf8')).join('\n');

function maskedHtml(text) {
  return text.replace(/(<(?:script|style)\b[^>]*>)[\s\S]*?(<\/(?:script|style)\s*>)/gi,
    (whole, open, close) => open + ' '.repeat(Math.max(0, whole.length - open.length - close.length)) + close);
}
function attrsOf(raw) {
  const out = {};
  for (const m of raw.matchAll(/([^\s=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)) {
    let value = m[2] || '';
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[m[1].toLowerCase()] = value;
  }
  return out;
}
function tags() {
  return [...maskedHtml(html).matchAll(/<([a-z][\w-]*)\b([^<>]*)>/gi)]
    .map((m) => ({ name: m[1].toLowerCase(), attrs: attrsOf(m[2]), raw: m[0] }));
}
const allTags = tags();
const ids = allTags.flatMap((tag) => tag.attrs.id ? [tag.attrs.id] : []);

test('plain table rows do not misuse aria-selected outside a grid', () => {
  for (const tag of allTags) {
    assert.ok(!(tag.name === 'tr' && 'aria-selected' in tag.attrs),
      tag.raw + ' uses aria-selected on a plain table row');
  }
  assert.doesNotMatch(html + "\n" + scripts, /tr\.setAttribute\(["']aria-selected["']/);
});

test('static DOM ids are unique and every ID reference resolves', () => {
  assert.equal(new Set(ids).size, ids.length, 'duplicate id values in index.html');
  const idSet = new Set(ids);
  for (const tag of allTags) {
    for (const attr of ['for', 'aria-controls', 'aria-describedby', 'aria-labelledby', 'aria-details']) {
      for (const id of (tag.attrs[attr] || '').split(/\s+/).filter(Boolean)) {
        assert.ok(idSet.has(id), `${tag.raw} references missing #${id}`);
      }
    }
  }
});

test('static controls have accessible names and non-submit buttons declare type', () => {
  const labelTargets = new Set(allTags.filter((tag) => tag.name === 'label' && tag.attrs.for).map((tag) => tag.attrs.for));
  for (const tag of allTags) {
    if (['input', 'select', 'textarea'].includes(tag.name) && tag.attrs.type !== 'hidden') {
      assert.ok(tag.attrs['aria-label'] || tag.attrs['aria-labelledby'] || labelTargets.has(tag.attrs.id),
        `${tag.raw} has no accessible label`);
    }
    if (tag.name === 'button') assert.equal(tag.attrs.type, 'button', `${tag.raw} must not implicitly submit`);
  }
});

test('HTML and CSS local assets exist and no runtime asset comes from a CDN', () => {
  for (const tag of allTags) {
    const attr = tag.name === 'script' ? 'src' : tag.name === 'link' ? 'href' : tag.name === 'img' ? 'src' : null;
    const url = attr && tag.attrs[attr];
    if (!url || url.startsWith('data:') || url.startsWith('#')) continue;
    assert.doesNotMatch(url, /^(?:https?:)?\/\//i, `${tag.raw} is an external runtime dependency`);
    const clean = decodeURI(url.split(/[?#]/)[0]);
    assert.ok(fs.existsSync(path.resolve(root, clean)), `${url} does not exist`);
  }
  for (const m of css.matchAll(/\burl\(\s*['"]?([^)'"]+)['"]?\s*\)/gi)) {
    const url = m[1];
    assert.doesNotMatch(url, /^(?:https?:)?\/\//i, `${url} is an external CSS dependency`);
    if (!url.startsWith('data:') && !url.startsWith('#')) {
      assert.ok(fs.existsSync(path.resolve(root, 'assets', decodeURI(url.split(/[?#]/)[0]))), `${url} does not exist`);
    }
  }
  assert.doesNotMatch(html + "\n" + scripts, /https?:\/\/(?:cdn\.|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.(?:googleapis|gstatic)\.com)/i);
});

test('print stylesheet resets paper output and focus and motion contracts stay present', () => {
  assert.match(css, /@media print\b/);
  assert.match(css, /:focus-visible\b/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(printableCss, /\.toolbar, \.canvas/);
  assert.match(printableCss, /\.file \.actions, button \{ display: none !important; \}/);
  assert.match(printableCss, /html, body \{ background: #fff !important; color: #111 !important; overflow: visible !important; \}/);
  assert.match(printableCss, /\.table-wrap, \.lab-checks \{ overflow: visible !important; max-height: none !important; \}/);
});
