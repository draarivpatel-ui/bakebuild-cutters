// UI helper unit tests, DOM interaction tests, and repository compliance gates.
// Executes the real assets/ui.js module against a small DOM shim and verifies
// the inline viewer logic in index.html against the shipped model.json.

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { ROOT, read, withDom, loadUi, textContentDeep, allTextFiles } from './ui-helpers.mjs';

const html = read('index.html');
const model = JSON.parse(read('assets/model.json'));

/* ----------------------------------------------------------- Pure helpers */

test('mm and num format measured millimetre values without rounding drift', async () => {
  const ui = await loadUi();
  assert.equal(ui.mm(3.14159), '3.14 mm');
  assert.equal(ui.mm(90.4, 1), '90.4 mm');
  assert.equal(ui.mm(-4.25, 2), '-4.25 mm');
  assert.equal(ui.num(0.4056, 3), '0.406');
  assert.equal(ui.num(18, 0), '18');
  assert.ok(Number.isFinite(Number(ui.num(model.parts[0].wall.min, 3))));
});

test('fmtBytes switches units at 1 KiB and 1 MiB', async () => {
  const ui = await loadUi();
  assert.equal(ui.fmtBytes(0), '0 B');
  assert.equal(ui.fmtBytes(1023), '1023 B');
  assert.equal(ui.fmtBytes(1024), '1.0 KB');
  assert.equal(ui.fmtBytes(2048), '2.0 KB');
  assert.equal(ui.fmtBytes(1048576), '1.00 MB');
  // 482,172 bytes is 470.87 KiB, which the 1-decimal spec prints as 470.9 KB.
  assert.equal(ui.fmtBytes(482172), '470.9 KB');
});

/* --------------------------------------------------------------- DOM: h() */

test('h() builds elements, drops null children, and supports on* listeners', async () => {
  const ui = await loadUi();
  await withDom((doc) => {
    let clicks = 0;
    const el = ui.h('div', { class: 'card', id: 'x', text: 'ignored',
      onclick: () => { clicks += 1; }, 'data-n': 7, disabled: true, skip: false },
      'hello', null, ui.h('b', {}, 'bold'), undefined);
    assert.equal(el.tagName, 'DIV');
    assert.equal(el.className, 'card');
    assert.equal(el.getAttribute('id'), 'x');
    assert.equal(el.getAttribute('data-n'), '7');
    assert.equal(el.getAttribute('disabled'), '');
    assert.equal(el.hasAttribute('skip'), false);
    assert.equal(el.textContent, 'ignored');
    assert.equal(textContentDeep(el), 'ignoredhellobold');
    assert.equal(el.children.length, 1);
    el.dispatch('click');
    assert.equal(clicks, 1);
    assert.equal(doc.created.includes(el), true);
  });
});

test('svg() creates namespaced SVG elements and ignores null attributes', async () => {
  const ui = await loadUi();
  await withDom((doc) => {
    const g = ui.svg('g', { transform: 'translate(1 2)', fill: null, opacity: undefined },
      ui.svg('path', { d: 'M0 0Z' }));
    assert.equal(g.namespaceURI, 'http://www.w3.org/2000/svg');
    assert.equal(g.tagName, 'G');
    assert.equal(g.getAttribute('transform'), 'translate(1 2)');
    assert.equal(g.hasAttribute('fill'), false);
    assert.equal(g.hasAttribute('opacity'), false);
    assert.equal(g.children.length, 1);
    assert.equal(g.children[0].getAttribute('d'), 'M0 0Z');
  });
});

test('kv() replaces a definition list with dt/dd pairs for arbitrary row shapes', async () => {
  const ui = await loadUi();
  await withDom(() => {
    const dl = ui.h('dl');
    ui.kv(dl, [['Width', ui.h('span', { text: '76 mm' })], ['Height', '18 mm']]);
    assert.deepEqual(dl.children.map((c) => c.tagName), ['DT', 'DD', 'DT', 'DD']);
    assert.deepEqual(dl.children.filter((c) => c.tagName === 'DT').map((c) => c.textContent), ['Width', 'Height']);
    assert.equal(textContentDeep(dl.children[1]), '76 mm');
    assert.equal(textContentDeep(dl.children[3]), '18 mm');
    ui.kv(dl, []);
    assert.equal(dl.children.length, 0);
  });
});

test('tabs() wires roving tabindex, arrow keys, and panel visibility', async () => {
  const ui = await loadUi();
  await withDom(() => {
    const list = ui.h('div', { role: 'tablist' });
    const a = ui.h('button', { role: 'tab', 'data-tab': 'd3', 'aria-selected': 'true' });
    const b = ui.h('button', { role: 'tab', 'data-tab': 'd2', 'aria-selected': 'false' });
    list.append(a, b);
    const p3 = ui.h('div'), p2 = ui.h('div');
    const changes = [];
    const select = ui.tabs(list, { d3: p3, d2: p2 }, (id) => changes.push(id));
    assert.equal(a.getAttribute('aria-selected'), 'true');
    assert.equal(b.getAttribute('aria-selected'), 'false');
    assert.equal(a.tabIndex, 0);
    assert.equal(b.tabIndex, -1);
    assert.equal(p3.hidden, false);
    assert.equal(p2.hidden, true);
    assert.deepEqual(changes, ['d3']);
    b.click();
    assert.equal(b.getAttribute('aria-selected'), 'true');
    assert.equal(a.tabIndex, -1);
    assert.equal(p2.hidden, false);
    assert.equal(p3.hidden, true);
    assert.deepEqual(changes, ['d3', 'd2']);
    b.dispatch('keydown', { key: 'ArrowRight' });
    assert.equal(a.getAttribute('aria-selected'), 'true', 'arrow key wraps to the first tab');
    a.dispatch('keydown', { key: 'ArrowLeft' });
    assert.equal(b.getAttribute('aria-selected'), 'true', 'arrow key wraps backwards');
    b.dispatch('keydown', { key: 'Home' });
    assert.equal(a.getAttribute('aria-selected'), 'true', 'Home moves to the first tab');
    a.dispatch('keydown', { key: 'End' });
    assert.equal(b.getAttribute('aria-selected'), 'true', 'End moves to the last tab');
    select('d3', true);
    assert.equal(a.getAttribute('aria-selected'), 'true');
  });
});

test('tabs() returns a harmless no-op for an empty tablist', async () => {
  const ui = await loadUi();
  await withDom(() => {
    const list = ui.h('div', { role: 'tablist' });
    let calls = 0;
    const select = ui.tabs(list, {}, () => { calls += 1; });
    assert.equal(typeof select, 'function');
    assert.equal(calls, 0, 'empty input does not manufacture a selection');
    assert.doesNotThrow(() => select('missing'));
  });
});

test('bench() renders download groups with real SHA-256 chips and no hash for unknown files', async () => {
  const ui = await loadUi();
  await withDom(() => {
    const root = ui.h('div');
    const groups = [{ title: 'STEP', files: [{ path: 'cutter_1_benzene_ring.step', desc: 'Hex cutter' }] },
      { title: 'Extra', files: [{ path: 'missing.step', desc: 'No hash' }] }];
    const manifest = [{ path: 'cutter_1_benzene_ring.step', bytes: 199223, sha256: 'a'.repeat(64) }];
    ui.bench(root, groups, manifest);
    const text = textContentDeep(root);
    assert.match(text, /STEP/);
    assert.match(text, /cutter_1_benzene_ring\.step/);
    assert.match(text, /Hex cutter/);
    assert.match(text, /sha256 a{16}\.\.\./);
    assert.match(text, /194\.6 KB/);
    assert.match(text, /Download/);
    assert.match(text, /Copy SHA-256/);
    assert.match(text, /missing\.step/);
    const links = root.querySelectorAll('a');
    assert.equal(links.length, 2);
    assert.equal(links[0].getAttribute('download'), 'cutter_1_benzene_ring.step');
    assert.equal(links[0].getAttribute('href'), 'cutter_1_benzene_ring.step');
    const copy = root.querySelectorAll('button')[0];
    assert.equal(copy.getAttribute('aria-label'), 'Copy SHA-256 of cutter_1_benzene_ring.step');
  });
});

test('copy() prefers the clipboard API and falls back to a hidden textarea', async () => {
  const ui = await loadUi();
  await withDom(async (doc) => {
    let written = null;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: (t) => { written = t; return Promise.resolve(); } } }
    });
    const button = ui.h('button');
    await ui.copy('hash-123', button);
    assert.equal(written, 'hash-123');
    assert.equal(button.classList.contains('is-done'), true);
    assert.match(textContentDeep(doc.querySelector('.toast')), /Copied to clipboard/);
  });
  await withDom(async (doc) => {
    let executed = false;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: () => Promise.reject(new Error('denied')) } }
    });
    doc.execCommand = () => { executed = true; return true; };
    await ui.copy('hash-456');
    assert.equal(executed, true, 'fallback execCommand ran');
    assert.match(textContentDeep(doc.querySelector('.toast')), /Copied to clipboard/);
  });
});

test('copy() reports failure instead of a false success when every clipboard path fails', async () => {
  const ui = await loadUi();
  await withDom(async (doc) => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: () => Promise.reject(new Error('denied')) } }
    });
    doc.execCommand = () => false;
    const ok = await ui.copy('hash-789');
    assert.equal(ok, false);
    assert.match(textContentDeep(doc.querySelector('.toast')), /copy failed|could not copy/i);
    assert.ok(!/Copied to clipboard/.test(textContentDeep(doc.querySelector('.toast'))));
  });
});

test('toast() reuses one status element and reports the latest message', async () => {
  const ui = await loadUi();
  await withDom((doc) => {
    ui.toast('first');
    ui.toast('second');
    const toasts = doc.querySelectorAll('.toast');
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].getAttribute('role'), 'status');
    assert.equal(toasts[0].getAttribute('aria-live'), 'polite');
    assert.equal(textContentDeep(toasts[0]), 'second');
    assert.equal(toasts[0].classList.contains('show'), true);
  });
});

/* ------------------------------------------- Viewer inline module contracts */

test('index.html declares all viewer ids, accessible tabs, and a noscript fallback', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'no duplicate DOM ids');
  for (const id of ['tb-parts', 'tb-height', 'tb-valid', 'model', 'modes', 'views', 'wire', 'toggles',
    'canvas', 'gl', 'flat', 'plan', 'part-rows', 'fits', 'files', 'bench', 'fallback', 'legend',
    'hint', 'fit-note', 'insp-title', 'insp-sub', 'insp-kv', 'insp-checks', 'sep1', 'sep2']) {
    assert.ok(ids.includes(id), `missing DOM id ${id}`);
  }
  assert.match(html, /role="tablist"/);
  assert.match(html, /data-tab="d3" aria-selected="true"/);
  assert.match(html, /data-tab="d2" aria-selected="false"/);
  assert.match(html, /<noscript>/);
  assert.match(html, /<main id="main-content" tabindex="-1">/);
  assert.match(html, /<a class="skip-link skip" href="#main-content">/);
});

test('viewer module fetches model.json and binds the three STL meshes to their assembly offsets', () => {
  assert.match(html, /await fetch\("assets\/model\.json"\)/);
  assert.match(html, /OFFSETS = \{ cutter_1_benzene_ring: \[-95, 0, 0\], cutter_2_octagram_star: \[0, 0, 0\], cutter_3_erlenmeyer_flask: \[95, 0, 0\] \}/);
  assert.match(html, /url: `\$\{p\.id\}\.stl`/);
  assert.match(html, /label: "Three cookie cutters"/);
  assert.equal(model.parts.length, 3);
  assert.deepEqual(model.parts.map((p) => p.id),
    ['cutter_1_benzene_ring', 'cutter_2_octagram_star', 'cutter_3_erlenmeyer_flask']);
});

test('plan view draws measured STEP outlines with the even-odd fill rule', () => {
  assert.match(html, /planSvg\.setAttribute\("viewBox", "-145 -62 290 124"\)/);
  assert.match(html, /"fill-rule": "evenodd"/);
  assert.match(html, /\[s\.outer, \.\.\.s\.holes\]\.map\(ring\)\.join\(" "\)/);
  for (const p of model.parts) {
    assert.ok(p.plan.every((f) => f.outer.length >= 3), `${p.id} has usable plan rings`);
  }
});

test('inspector and build-fit logic use measured limits and show an honest wall warning', () => {
  assert.match(html, /const fits = Math\.max\(p\.size\[0\], p\.size\[1\], p\.size\[2\]\) <= limit/);
  assert.match(html, /Thinnest measured wall is/);
  assert.match(html, /check your slicer's minimum feature size/);
  assert.equal(model.limit_mm, 100);
  for (const p of model.parts) {
    assert.ok(Math.max(...p.size) <= model.limit_mm, `${p.id} fits the 100 mm limit`);
    assert.ok(p.wall.min > 0 && p.wall.min < 0.9, `${p.id} thin wall is disclosed`);
  }
});

test('download bench computes in-browser SHA-256 digests from served file bytes', () => {
  assert.match(html, /crypto\.subtle\.digest\("SHA-256", buf\)/);
  assert.match(html, /bench\(\$\("#bench"\), groups, manifest\)/);
  assert.match(html, /generate_cutters\.py/);
  assert.match(html, /model\.set\.file/);
  assert.ok(fs.existsSync(path.join(ROOT, model.set.file)));
  assert.ok(fs.existsSync(path.join(ROOT, 'generate_cutters.py')));
});

test('mobile viewer and lab controls reserve 44px touch targets', () => {
  const css = read('assets/sheet.css');
  const mobile = css.slice(css.indexOf('@media (max-width: 520px)'));
  assert.match(mobile, /\.btn, \.seg button, \.chip-btn \{[^}]*min-width: 44px/);
  assert.match(mobile, /\.btn, \.seg button, \.chip-btn \{[^}]*min-height: 44px/);
  assert.match(mobile, /\.btn, \.seg button, \.chip-btn \{[^}]*padding: 11px 13px/);
});

test('viewer.js declares camera presets, colour resolution, and a WebGL fallback path', () => {
  const viewer = read('assets/viewer.js');
  assert.match(viewer, /export function cssColor/);
  assert.match(viewer, /export function token/);
  assert.match(viewer, /export async function createViewer/);
  assert.match(viewer, /const VIEWS = \{/);
  for (const view of ['iso', 'top', 'front', 'side']) assert.match(viewer, new RegExp(`\\b${view}:`));
  assert.match(viewer, /new T\.WebGLRenderer/);
  assert.match(viewer, /catch \(err\) \{\s*return null;/);
  assert.match(viewer, /horizontalHalf = Math\.atan\(Math\.tan\(verticalHalf\) \* Math\.max\(camera\.aspect, 0\.01\)\)/);
  assert.match(viewer, /limitingHalf = Math\.min\(verticalHalf, horizontalHalf\)/);
  assert.match(viewer, /setVisible|setHighlight|setWireframe|frame|stats/);
});

/* -------------------------------------------------------------- Compliance */

test('every repository text file has zero em-dashes and zero en-dashes', () => {
  const em = String.fromCodePoint(0x2014), en = String.fromCodePoint(0x2013);
  const bad = allTextFiles().filter((f) => {
    const t = fs.readFileSync(f, 'utf8');
    return t.includes(em) || t.includes(en);
  }).map((f) => path.relative(ROOT, f));
  assert.deepEqual(bad, []);
});

test('no shipped repository file contains AI disclosures or model names', () => {
  const words = ['Anthropic', 'Open' + 'AI', 'Claude', 'Chat' + 'GPT', 'GPT-4', 'GPT-5', 'Copilot', 'Gemini',
    'AI-assisted', 'AI-generated', 'large language model', 'language model', 'LLM'];
  const bad = [];
  for (const file of allTextFiles()) {
    if (file.startsWith(path.join(ROOT, 'tests') + path.sep)) continue;
    const text = fs.readFileSync(file, 'utf8').toLowerCase();
    for (const word of words) if (text.includes(word.toLowerCase())) bad.push(`${path.relative(ROOT, file)}: ${word}`);
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});

test('no personal contact details leak into repository files', () => {
  const bad = allTextFiles().filter((f) => {
    const t = fs.readFileSync(f, 'utf8');
    return /[a-z0-9._%+-]+@gmail\.com/i.test(t) || /\b\d{3,5}\s+[A-Z][a-z]+\s+(Manor|Drive|Dr|Lane|Ln|Street|St|Road|Rd|Court|Ct|Way)\b/.test(t) || /\(?\b\d{3}\)?[-.\s]\d{3}[-.]\d{4}\b/.test(t);
  }).map((f) => path.relative(ROOT, f));
  assert.deepEqual(bad, []);
});

test('README documents measurements, the 100 mm limit, tests, and the upgrade write-up', () => {
  const readme = read('README.md');
  assert.match(readme, /^# BakeBuild/m);
  assert.match(readme, /100 ?x ?100 ?x ?100|100 mm/);
  assert.match(readme, /0\.9 mm/);
  assert.match(readme, /npm test/);
  assert.match(readme, /pytest/);
  assert.match(readme, /DEVPOST_UPGRADE\.md/);
  assert.match(readme, /tools\/inspect_cad\.py/);
});

test('DEVPOST_UPGRADE.md exists, is substantive, and passes compliance gates', () => {
  const text = read('DEVPOST_UPGRADE.md');
  assert.ok(text.length > 1500);
  assert.match(text, /^# /m);
  assert.equal(text.includes(String.fromCodePoint(0x2014)), false);
  assert.equal(text.includes(String.fromCodePoint(0x2013)), false);
  assert.ok(!/\bAI-assisted\b|\bAnthropic\b|\bOpenAI\b|\bClaude\b|\bGPT\b/i.test(text));
});
