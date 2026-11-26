// cutter-lab deterministic core tests: pure-JS SHA-256 vs node:crypto,
// canonical JSON, base64url, the fail-closed #bbclab codec, shoelace geometry
// cross-checked against the measured model.json sections, the nozzle x
// filament matrix, CSV escaping, digest parity, and DOM wiring of lab-ui.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, read, withDom, textContentDeep } from './ui-helpers.mjs';
import * as L from '../assets/cutter-lab.js';

const model = JSON.parse(read('assets/model.json'));
const html = read('index.html');
const ids = model.parts.map((p) => p.id);
const ST = { nozzle: 0.4, filament: 'PETG', sel: null };

/* ---------------------------------------------------------- SHA-256 KATs */

const KATS = [
  ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
  ['abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
    'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1'],
  ['The quick brown fox jumps over the lazy dog',
    'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592'],
];
for (const [msg, want] of KATS) {
  test(`sha256 KAT: ${msg.length}-byte message`, () => {
    assert.equal(L.sha256Hex(msg), want);
    assert.equal(L.sha256Hex(L.utf8Encode(msg)), want);
  });
}

test('sha256 of one million a bytes matches the FIPS KAT', () => {
  const data = new Uint8Array(1000000).fill(97);
  assert.equal(L.sha256Hex(data), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
});

/* ------------------------------------------- SHA-256 sweep vs node crypto */

for (let n = 0; n <= 255; n++) {
  test(`sha256 matches node:crypto for a ${n}-byte payload`, () => {
    const data = new Uint8Array(n);
    for (let i = 0; i < n; i++) data[i] = (i * 31 + n * 7) & 255;
    const want = crypto.createHash('sha256').update(data).digest('hex');
    assert.equal(L.sha256Hex(data), want);
  });
}

test('sha256 accepts plain arrays of bytes via Uint8Array coercion', () => {
  const data = new Uint8Array([104, 101, 108, 108, 111]);
  assert.equal(L.sha256Hex(data), crypto.createHash('sha256').update('hello').digest('hex'));
});

test('hexEncode renders lowercase zero-padded bytes', () => {
  assert.equal(L.hexEncode(new Uint8Array([0, 1, 15, 16, 255])), '00010f10ff');
  assert.equal(L.hexEncode(new Uint8Array([])), '');
});

/* --------------------------------------------------------- Canonical JSON */

test('canonicalize sorts object keys by UTF-16 code units', () => {
  assert.equal(L.canonicalize({ b: 1, a: 2, A: 3 }), '{"A":3,"a":2,"b":1}');
});

test('canonicalize produces minimal separators and JSON string escapes', () => {
  assert.equal(L.canonicalize({ s: 'a"b\nc' }), '{"s":"a\\"b\\nc"}');
  assert.equal(L.canonicalize({ euro: '1' }), '{"euro":"1"}');
});

test('canonicalize handles nested arrays and objects deterministically', () => {
  const a = L.canonicalize({ x: [1, { y: [true, null] }], z: {} });
  const b = L.canonicalize({ z: {}, x: [1, { y: [true, null] }] });
  assert.equal(a, b);
  assert.equal(a, '{"x":[1,{"y":[true,null]}],"z":{}}');
});

test('canonicalize serializes -0 as 0 and keeps integral floats', () => {
  assert.equal(L.canonicalize([-0, 1.5, 1000000]), '[0,1.5,1000000]');
});

test('canonicalize drops undefined, function and symbol object members', () => {
  const sym = Symbol('k');
  assert.equal(L.canonicalize({ a: undefined, b: () => 1, c: sym, d: 4 }), '{"d":4}');
});

test('canonicalize maps undefined, function and symbol array items to null', () => {
  assert.equal(L.canonicalize([undefined, () => 1, Symbol('s'), 5]), '[null,null,null,5]');
});

test('canonicalize rejects NaN, Infinity and -Infinity', () => {
  for (const v of [NaN, Infinity, -Infinity]) {
    assert.throws(() => L.canonicalize({ v }), /non-finite/);
    assert.throws(() => L.canonicalize([v]), /non-finite/);
  }
});

test('canonicalize rejects bigint values', () => {
  assert.throws(() => L.canonicalize({ v: 10n }), /bigint/);
});

test('canonicalize rejects a cyclic object with a clear error', () => {
  const o = { a: 1 };
  o.self = o;
  assert.throws(() => L.canonicalize(o), /cyclic/);
});

test('canonicalize rejects a cyclic array', () => {
  const a = [1];
  a.push(a);
  assert.throws(() => L.canonicalize(a), /cyclic/);
});

test('canonicalize rejects deep mutual cycles', () => {
  const a = { b: {} };
  a.b.a = a;
  assert.throws(() => L.canonicalize(a), /cyclic/);
});

test('canonicalize allows shared non-cyclic references', () => {
  const inner = { v: 1 };
  assert.equal(L.canonicalize({ a: inner, b: inner }), '{"a":{"v":1},"b":{"v":1}}');
});

test('canonicalize enforces the depth bound', () => {
  let v = 0;
  for (let i = 0; i < 60; i++) v = [v];
  assert.throws(() => L.canonicalize(v), /depth bound/);
});

test('canonicalize safely reads an own __proto__ key', () => {
  const o = JSON.parse('{"__proto__":{"polluted":true},"a":1}');
  const s = L.canonicalize(o);
  assert.match(s, /"a":1/);
  assert.equal({}.polluted, undefined);
});

test('canonicalize ignores non-enumerable and inherited keys', () => {
  const base = { inherited: 1 };
  const o = Object.create(base);
  o.own = 2;
  assert.equal(L.canonicalize(o), '{"own":2}');
});

test('canonicalize matches JSON.stringify output shape for plain data', () => {
  const v = { a: [1, 'x', null, true], b: { c: 2.5 } };
  assert.equal(JSON.parse(L.canonicalize(v)).a.length, 4);
});

/* -------------------------------------------------------------- Base64url */

test('b64url encode/decode round-trips every length 0..17', () => {
  for (let n = 0; n <= 17; n++) {
    const data = new Uint8Array(n).map((_, i) => (i * 17 + n) & 255);
    assert.deepEqual([...L.b64urlDecode(L.b64urlEncode(data))], [...data]);
  }
});

test('b64url output never contains +, /, or = padding', () => {
  const data = crypto.randomBytes(64);
  assert.match(L.b64urlEncode(data), /^[A-Za-z0-9_-]+$/);
});

test('b64url matches Buffer base64url encoding both directions', () => {
  const data = new Uint8Array([1, 2, 3, 250, 251, 252, 253, 254, 255]);
  assert.equal(L.b64urlEncode(data), Buffer.from(data).toString('base64url'));
  assert.deepEqual([...L.b64urlDecode('Af_-__4')], [...Buffer.from('Af_-__4', 'base64url')]);
  assert.deepEqual([...L.b64urlDecode('')], []);
});

test('b64urlDecode rejects non-alphabet characters and bad lengths', () => {
  for (const bad of ['a b', 'a=b', 'A', 'AAAAA', 'a'.repeat(9000), null, 5]) {
    assert.throws(() => L.b64urlDecode(bad), /invalid base64url/);
  }
});

test('b64urlDecode rejects non-canonical trailing pad bits', () => {
  // In unpadded base64url, a final 2-character quantum carries 4 zero pad bits
  // and a final 3-character quantum carries 2 zero pad bits. Mutations that
  // decode to the same bytes are malformed aliases, not alternate valid input.
  assert.equal(L.b64urlDecode('AA')[0], 0);
  assert.deepEqual([...L.b64urlDecode('AAA')], [0, 0]);
  for (const bad of ['AB', 'Af', 'AAB', 'AA-']) {
    assert.throws(() => L.b64urlDecode(bad), /invalid base64url/);
  }
});

/* ------------------------------------------------------------- Hash codec */

test('encodeLabState emits a bbclab= base64url hash', () => {
  const h = L.encodeLabState(ST);
  assert.match(h, /^bbclab=[A-Za-z0-9_-]+$/);
});

for (const nozzle of L.NOZZLES) {
  test(`codec round-trips nozzle ${nozzle}`, () => {
    const s = { nozzle, filament: 'PETG', sel: null };
    const d = L.decodeLabHash('#' + L.encodeLabState(s), { partIds: ids });
    assert.equal(d.ok, true);
    assert.equal(d.state.nozzle, nozzle);
    assert.equal(d.state.filament, 'PETG');
    assert.equal(d.state.sel, null);
  });
}

for (const fil of Object.keys(L.FILAMENTS)) {
  test(`codec round-trips filament ${fil}`, () => {
    const s = { nozzle: 0.25, filament: fil, sel: 'cutter_2_octagram_star' };
    const d = L.decodeLabHash(L.encodeLabState(s), { partIds: ids });
    assert.equal(d.ok, true);
    assert.deepEqual(d.state, s);
  });
}

test('codec accepts a leading # and rejects a wrong prefix', () => {
  const h = L.encodeLabState(ST);
  assert.equal(L.decodeLabHash('#' + h, { partIds: ids }).ok, true);
  assert.equal(L.decodeLabHash('other=' + h.slice(7), { partIds: ids }).ok, false);
});

const HOSTILE_HASHES = [
  '', '#', '#bbclab', '#bbclab=', '#bbclab=!!!', '#bbclab=a b', 'bbclab=',
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('not json')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('null')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('[1,2,3]')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":0.4}')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"f":"PETG"}')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":0.33,"f":"PETG"}')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":0.4,"f":"NYLON"}')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":0.4,"f":"PETG","x":1}')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":0.4,"f":"PETG","__proto__":{}}')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":0.4,"f":"PETG","s":5}')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":0.4,"f":"PETG","s":"not-a-part"}')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":1e999,"f":"PETG"}')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":"0.4","f":"PETG"}')),
  '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":0.4,"f":"__proto__"}')),
  '#bbclab=' + 'A'.repeat(600),
];
for (const hx of HOSTILE_HASHES) {
  test(`hostile hash rejected: ${hx.slice(0, 40)}`, () => {
    const d = L.decodeLabHash(hx, { partIds: ids });
    assert.equal(d.ok, false);
    assert.equal(d.state, undefined);
  });
}

test('decodeLabHash never pollutes Object.prototype', () => {
  const hx = '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":0.4,"f":"PETG","__proto__":{"x":1}}'));
  L.decodeLabHash(hx, { partIds: ids });
  assert.equal({}.x, undefined);
});

test('decoded state cannot smuggle an unlisted part id', () => {
  const hx = '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":0.4,"f":"PETG","s":"constructor"}'));
  const d = L.decodeLabHash(hx, { partIds: ids });
  assert.equal(d.ok, false);
});

/* ------------------------------------------------- Shoelace geometry data */

test('ringAreaSigned measures a unit square as 1 with orientation sign', () => {
  const cw = [[0, 0], [1, 0], [1, 1], [0, 1]];
  assert.equal(Math.abs(L.ringAreaSigned(cw)), 1);
  assert.equal(L.ringAreaSigned(cw), -L.ringAreaSigned([...cw].reverse()));
});

test('ringPerimeter measures a unit square as 4', () => {
  assert.equal(L.ringPerimeter([[0, 0], [1, 0], [1, 1], [0, 1]]), 4);
});

test('ringPerimeter handles an explicitly closed first point', () => {
  const open = [[0, 0], [2, 0], [2, 2], [0, 2]];
  const closed = [...open, [0, 0]];
  assert.equal(L.ringPerimeter(open), L.ringPerimeter(closed));
  assert.equal(L.ringAreaSigned(open), L.ringAreaSigned(closed));
});

test('sectionMetrics subtracts hole rings from the outer ring', () => {
  const s = { outer: [[0, 0], [4, 0], [4, 4], [0, 4]], holes: [[[1, 1], [2, 1], [2, 2], [1, 2]]] };
  const m = L.sectionMetrics(s);
  assert.equal(m.area, 15);
  assert.equal(m.perimeter, 16 + 4);
});

for (const p of model.parts) {
  for (const s of p.plan) {
    test(`shoelace area agrees with model.json: ${p.id} z=${s.z}`, () => {
      const m = L.sectionMetrics(s);
      const tol = Math.max(0.02, s.area * 0.005);
      assert.ok(Math.abs(m.area - s.area) <= tol,
        `${p.id} z=${s.z}: shoelace ${m.area} vs measured ${s.area}`);
    });
    test(`shoelace perimeter is positive and sane: ${p.id} z=${s.z}`, () => {
      const m = L.sectionMetrics(s);
      assert.ok(m.perimeter > 20, `perimeter ${m.perimeter}`);
      assert.ok(m.perimeter < 2000, `perimeter ${m.perimeter}`);
      const span = Math.max(
        Math.max(...s.outer.map((q) => q[0])) - Math.min(...s.outer.map((q) => q[0])),
        Math.max(...s.outer.map((q) => q[1])) - Math.min(...s.outer.map((q) => q[1])));
      assert.ok(m.perimeter >= 2 * span, 'perimeter covers the bounding span');
    });
  }
}

/* ------------------------------------------------------------- Mechanics */

test('analyzePart finds lip at z=3 and blade at z=18 for every cutter', () => {
  for (const p of model.parts) {
    const a = L.analyzePart(p);
    assert.ok(a.lipArea > 0 && a.bladeArea > 0);
    assert.equal(a.lipArea, L.sectionMetrics(L.sectionAt(p, 3)).area);
    assert.equal(a.bladeArea, L.sectionMetrics(L.sectionAt(p, 18)).area);
  }
});

test('mechanical advantage is lip area over blade area, always above 1', () => {
  for (const p of model.parts) {
    const a = L.analyzePart(p);
    assert.ok(Math.abs(a.advantage - a.lipArea / a.bladeArea) < 1e-9);
    assert.ok(a.advantage > 1, `${p.id} advantage ${a.advantage}`);
  }
});

test('headroom equals 100 mm minus the widest footprint side', () => {
  for (const p of model.parts) {
    const a = L.analyzePart(p);
    assert.equal(a.headroom, 100 - Math.max(p.size[0], p.size[1]));
    assert.ok(a.headroom > 0 && a.fits);
  }
});

test('wall ordering is 0.406 star < 0.772 flask < 0.779 ring', () => {
  const w = Object.fromEntries(model.parts.map((p) => [p.id, p.wall.min]));
  assert.ok(w.cutter_2_octagram_star < w.cutter_3_erlenmeyer_flask);
  assert.ok(w.cutter_3_erlenmeyer_flask < w.cutter_1_benzene_ring);
  assert.equal(w.cutter_2_octagram_star, 0.406);
  assert.equal(w.cutter_3_erlenmeyer_flask, 0.772);
  assert.equal(w.cutter_1_benzene_ring, 0.779);
});

/* -------------------------------------------------- Printability matrix */

for (const p of model.parts) {
  for (const n of L.NOZZLES) {
    test(`printability: ${p.id} wall ${p.wall.min} on ${n} mm nozzle`, () => {
      const pr = L.printability(p.wall.min, n);
      assert.equal(pr.ratio, p.wall.min / n);
      const code = pr.ratio < 1 ? 'fail' : pr.ratio < 2 ? 'tight' : 'good';
      assert.equal(pr.code, code);
      assert.ok(pr.label.length > 0 && pr.detail.length > 0);
    });
  }
}

test('cutter 2 fails on 0.60 and 0.80 mm nozzles and is tight on 0.40', () => {
  const w = model.parts[1].wall.min;
  assert.equal(w, 0.406);
  assert.equal(L.printability(w, 0.6).code, 'fail');
  assert.equal(L.printability(w, 0.8).code, 'fail');
  assert.equal(L.printability(w, 0.4).code, 'tight');
  assert.equal(L.printability(w, 0.25).code, 'tight');
});

test('exact 1x and 2x ratios land on the boundary codes', () => {
  assert.equal(L.printability(0.4, 0.4).code, 'tight');
  assert.equal(L.printability(0.8, 0.4).code, 'good');
  assert.equal(L.printability(0.39999, 0.4).code, 'fail');
});

test('printability fails closed on zero, negative and non-finite input', () => {
  for (const [w, n] of [[0, 0.4], [-1, 0.4], [NaN, 0.4], [Infinity, 0.4], [0.4, 0], [0.4, -1]]) {
    assert.equal(L.printability(w, n).code, 'fail', `${w}/${n}`);
  }
});

test('printability treats a saturated huge ratio as printable, not invalid', () => {
  const r = L.printability(1e100, 1e-308);
  assert.equal(r.ratio, Infinity);
  assert.equal(r.code, 'good');
  assert.match(r.detail, /two or more perimeters/);
});

test('printability never upgrades two invalid negative dimensions to a passing ratio', () => {
  for (const [w, n] of [[-1, -1], [-2, -1], [-0.8, -0.4]]) {
    const pr = L.printability(w, n);
    assert.equal(pr.code, 'fail', `${w}/${n}`);
    assert.match(pr.detail, /positive|invalid/i);
  }
});

/* ------------------------------------------------------ Mass and costing */

for (const p of model.parts) {
  for (const [fil, f] of Object.entries(L.FILAMENTS)) {
    test(`mass: ${p.id} in ${fil} is volume times density`, () => {
      const m = L.massGrams(p.volume_mm3, f.density);
      assert.ok(Math.abs(m - (p.volume_mm3 / 1000) * f.density) < 1e-9);
      assert.ok(m > 0 && m < 100);
    });
  }
}

test('mass ordering follows density at fixed volume', () => {
  const v = model.parts[0].volume_mm3;
  assert.ok(L.massGrams(v, 1.27) > L.massGrams(v, 1.24));
  assert.ok(L.massGrams(v, 1.24) > L.massGrams(v, 1.04));
});

test('cost scales with mass and price per kg', () => {
  assert.equal(L.costUsd(1000, 20), 20);
  assert.ok(Math.abs(L.costUsd(10.4, 24) - 0.2496) < 1e-9);
});

test('mass and cost reject negative or non-finite physical inputs', () => {
  for (const bad of [-1, NaN, Infinity, -Infinity]) {
    assert.throws(() => L.massGrams(bad, 1.27), /volume/i);
    assert.throws(() => L.massGrams(1000, bad), /density/i);
    assert.throws(() => L.costUsd(bad, 20), /mass/i);
    assert.throws(() => L.costUsd(10, bad), /price/i);
  }
  assert.equal(L.massGrams(0, 1.27), 0);
  assert.equal(L.costUsd(0, 20), 0);
});

test('mass and cost reject finite inputs whose results overflow', () => {
  assert.throws(() => L.massGrams(1e308, 1e100), /overflows/);
  assert.throws(() => L.costUsd(1e308, 1e100), /overflows/);
});

test('corrupt negative model geometry cannot be stamped into a proof brief', () => {
  const corrupt = JSON.parse(JSON.stringify(model));
  corrupt.parts[0].volume_mm3 = -10;
  assert.throws(() => L.proofBrief(corrupt, ST), /volume/i);
});

test('corrupt wall measurements and missing measured sections fail closed', () => {
  const badWall = JSON.parse(JSON.stringify(model));
  badWall.parts[0].wall.min = -0.1;
  assert.throws(() => L.labRows(badWall, ST), /wall/i);

  const invertedWall = JSON.parse(JSON.stringify(model));
  invertedWall.parts[0].wall.min = 1.2;
  invertedWall.parts[0].wall.mean = 0.8;
  assert.throws(() => L.labRows(invertedWall, ST), /wall/i);

  const missingSection = JSON.parse(JSON.stringify(model));
  missingSection.parts[0].plan = missingSection.parts[0].plan.filter((s) => s.z !== 18);
  assert.throws(() => L.analyzePart(missingSection.parts[0]), /z=18|blade|section/i);
});

test('labRows computes the full matrix for a nozzle and filament', () => {
  const rows = L.labRows(model, { nozzle: 0.6, filament: 'ABS' });
  assert.equal(rows.length, 3);
  for (const r of rows) {
    assert.equal(r.nozzle, 0.6);
    assert.equal(r.filament, 'ABS');
    assert.ok(r.massG > 0 && r.costUsd > 0);
    assert.ok(['good', 'tight', 'fail'].includes(r.status));
  }
  assert.equal(rows[1].status, 'fail', 'cutter 2 honestly fails at 0.6 mm');
});

/* ------------------------------------------------------------ CSV safety */

test('csvCell prefixes formula-leading characters with an apostrophe', () => {
  for (const [v, want] of [['=1+1', '\'=1+1'], ['+1', '\'+1'], ['-1', '\'-1'],
    ['@sum', '\'@sum'], ['\tx', '\'\tx']]) {
    assert.equal(L.csvCell(v), want);
  }
  // a leading CR is apostrophe-prefixed and then quoted for CSV validity
  assert.equal(L.csvCell('\rx'), '"\'\rx"');
});

test('csvCell guards formula payloads hidden behind whitespace or invisible characters', () => {
  for (const v of [' =1+1', '\n+2', '\u200b@sum', '\ufeff=cmd']) {
    const escaped = L.csvCell(v);
    const firstContentChar = escaped.charAt(0) === '"' ? escaped.charAt(1) : escaped.charAt(0);
    assert.equal(firstContentChar, "'", JSON.stringify(v));
  }
});

test('csvCell leaves plain values untouched and handles null', () => {
  assert.equal(L.csvCell('abc'), 'abc');
  assert.equal(L.csvCell(0.406), '0.406');
  assert.equal(L.csvCell(null), '');
  assert.equal(L.csvCell(undefined), '');
});

test('csvCell quotes commas, quotes and newlines', () => {
  assert.equal(L.csvCell('a,b'), '"a,b"');
  assert.equal(L.csvCell('a"b'), '"a""b"');
  assert.equal(L.csvCell('a\nb'), '"a\nb"');
});

test('proofCsv stamps the digest and emits one row per cutter', () => {
  const b = L.proofBrief(model, ST);
  const lines = b.csv.split('\r\n');
  assert.ok(lines[0].includes(b.digest));
  assert.ok(lines[1].startsWith('cutter,nozzle_mm'));
  assert.equal(lines.length, 2 + 3);
  assert.match(b.csv, /cutter_2_octagram_star/);
  assert.ok(!lines.some((ln) => /^[=+\-@\t\r]/.test(ln)), 'no formula-leading line');
});

/* -------------------------------------------------------- Digest and proof */

test('proofBrief caches one stamped payload per state key', () => {
  const a = L.proofBrief(model, ST);
  const b = L.proofBrief(model, { ...ST });
  assert.equal(a, b, 'same state key returns the identical cached brief');
  const c = L.proofBrief(model, { ...ST, nozzle: 0.6 });
  assert.notEqual(a.digest, c.digest);
});

test('proofBrief cache is keyed by canonical model content, not state alone', () => {
  const baseline = L.proofBrief(model, ST);
  const changedModel = JSON.parse(JSON.stringify(model));
  changedModel.parts[1].wall.min = R4ForTest(changedModel.parts[1].wall.min + 0.001);
  const changed = L.proofBrief(changedModel, ST);
  assert.notEqual(changed.digest, baseline.digest);
  assert.equal(JSON.parse(changed.canonicalCore).cutters[1].wallMinMm, changedModel.parts[1].wall.min);
  assert.equal(L.proofBrief(changedModel, { ...ST }), changed, 'identical model and state still hit the cache');

  const mutable = JSON.parse(JSON.stringify(model));
  const before = L.proofBrief(mutable, ST);
  mutable.parts[1].wall.min = R4ForTest(mutable.parts[1].wall.min + 0.001);
  const after = L.proofBrief(mutable, ST);
  assert.notEqual(after.digest, before.digest, 'mutating the same object must invalidate the cached proof');
});

function R4ForTest(v) {
  return Math.round(v * 10000) / 10000;
}

for (const nozzle of L.NOZZLES) {
  test(`digest parity across all four surfaces at ${nozzle} mm`, () => {
    const b = L.proofBrief(model, { ...ST, nozzle });
    assert.match(b.digest, /^[0-9a-f]{64}$/);
    assert.ok(b.stampedCanonical.includes(`"sha256":"${b.digest}"`));
    assert.ok(b.csv.split('\r\n')[0].includes(b.digest));
    assert.ok(b.markdown.includes(`sha256: ${b.digest}`));
    assert.equal(L.verifyProofDigest(model, { ...ST, nozzle }, b.digest), true);
  });
}

test('digest is deterministic across independent computations', () => {
  const fresh = L.proofCore(model, ST);
  const manual = L.sha256Hex(L.canonicalize(fresh));
  assert.equal(manual, L.proofBrief(model, ST).digest);
});

test('verifyProofDigest rejects a wrong or mutated digest', () => {
  const b = L.proofBrief(model, ST);
  assert.equal(L.verifyProofDigest(model, ST, '0'.repeat(64)), false);
  assert.equal(L.verifyProofDigest(model, { ...ST, filament: 'PLA' }, b.digest), false);
});

test('tamperDemo flips the digest with a single 0.001 mm change', () => {
  const t = L.tamperDemo(model, ST);
  assert.equal(t.changed, true);
  assert.notEqual(t.tampered, t.original);
  assert.equal(t.field, 'cutters[0].wallMinMm');
});

test('proofCore embeds the model.json sha256 and set oversize flag', () => {
  const core = L.proofCore(model, ST);
  assert.match(core.modelSha256, /^[0-9a-f]{64}$/);
  assert.equal(core.modelSha256, L.sha256Hex(L.canonicalize(model)));
  assert.equal(core.set.exceedsBuildLimit, true);
  assert.equal(core.cutters.length, 3);
});

test('model digest changes if the model is tampered', () => {
  const tampered = JSON.parse(JSON.stringify(model));
  tampered.parts[1].wall.min = 0.999;
  assert.notEqual(
    L.sha256Hex(L.canonicalize(tampered)),
    L.sha256Hex(L.canonicalize(model)));
});

test('proofMarkdown emits a table with honest statuses', () => {
  const b = L.proofBrief(model, { nozzle: 0.8, filament: 'PLA', sel: null });
  assert.match(b.markdown, /\| cutter \|/);
  assert.match(b.markdown, /sha256: [0-9a-f]{64}/);
  const b2 = L.proofBrief(model, { nozzle: 0.8, filament: 'PLA', sel: null });
  const core = JSON.parse(b2.canonicalCore);
  assert.equal(core.cutters[1].status, 'fail');
});

/* -------------------------------------------------------------- Series data */

test('frontierSeries yields 3 cutters x 4 nozzles with ref lines', () => {
  const f = L.frontierSeries(model);
  assert.equal(f.cutters.length, 3);
  assert.deepEqual(f.nozzles, [0.25, 0.4, 0.6, 0.8]);
  assert.deepEqual(f.lines.map((l) => l.ratio), [1, 2]);
  for (const c of f.cutters) {
    assert.equal(c.minPoints.length, 4);
    assert.equal(c.meanPoints.length, 4);
    c.minPoints.forEach((p, i) => assert.equal(p.nozzle, L.NOZZLES[i]));
  }
});

test('barSeries reports lip area, blade area and factor per cutter', () => {
  const bars = L.barSeries(model);
  assert.equal(bars.length, 3);
  for (const b of bars) {
    assert.ok(b.lipArea > b.bladeArea);
    assert.ok(b.factor > 1 && b.factor < 10);
  }
});

test('adaptiveHitRadius caps at half the nearest gap and respects clamps', () => {
  assert.equal(L.adaptiveHitRadius([[0, 0], [40, 0], [80, 0]]), 13);
  assert.equal(L.adaptiveHitRadius([[0, 0], [10, 0], [40, 0]]), 5);
  assert.equal(L.adaptiveHitRadius([[0, 0], [6, 0]]), 4);
  assert.equal(L.adaptiveHitRadius([[0, 0]]), 13);
});

/* ----------------------------------------------------------- Self tests */

test('runLabSelfTests runs at least 18 checks and all pass', () => {
  const r = L.runLabSelfTests(model);
  assert.ok(r.total >= 18, `expected >=18 checks, got ${r.total}`);
  const failed = r.checks.filter((c) => !c.pass);
  assert.deepEqual(failed, [], failed.map((f) => f.name).join('; '));
  assert.equal(r.pass, r.total);
});

test('self-test names are unique and descriptive', () => {
  const r = L.runLabSelfTests(model);
  const names = r.checks.map((c) => c.name);
  assert.equal(new Set(names).size, names.length);
});

/* ----------------------------------------------------- DOM wiring (shim) */

async function loadLabUi() {
  return import(`${pathToFileURL(path.join(ROOT, 'assets', 'lab-ui.js')).href}?v=${Math.random()}`);
}

test('lab-ui mounts a comparator table with one row per cutter', async () => {
  const mod = await loadLabUi();
  await withDom((doc) => {
    const root = doc.createElement('div');
    const picked = [];
    const api = mod.mountLab({ root, model, onSelect: (id) => picked.push(id) });
    assert.ok(api);
    const rows = api.elements.tbody.childNodes.filter((n) => n.nodeType === 1);
    assert.equal(rows.length, 3);
    assert.match(textContentDeep(rows[1]), /TIGHT/, 'cutter 2 shows honest TIGHT at 0.4 mm');
    rows[2].dispatch('click');
    assert.deepEqual(picked, ['cutter_3_erlenmeyer_flask']);
    rows[0].dispatch('keydown', { key: 'Enter' });
    assert.deepEqual(picked, ['cutter_3_erlenmeyer_flask', 'cutter_1_benzene_ring']);
  });
});

test('lab-ui nozzle buttons rebuild rows and re-stamp the digest', async () => {
  const mod = await loadLabUi();
  await withDom(() => {
    const root = document.createElement('div');
    const api = mod.mountLab({ root, model, onSelect: () => {} });
    const first = api.elements.digestEl.textContent;
    assert.match(first, /^[0-9a-f]{64}$/);
    const btn80 = api.elements.nozzleBtns.find((b) => b.getAttribute('data-nozzle') === '0.8');
    btn80.dispatch('click');
    assert.equal(api.state.nozzle, 0.8);
    assert.match(textContentDeep(api.elements.tbody), /FAIL/, 'all cutters fail at 0.8 mm');
    assert.notEqual(api.elements.digestEl.textContent, first);
  });
});

test('lab-ui filament buttons switch density, mass and cost', async () => {
  const mod = await loadLabUi();
  await withDom(() => {
    const root = document.createElement('div');
    const api = mod.mountLab({ root, model, onSelect: () => {} });
    api.elements.filBtns.find((b) => b.getAttribute('data-fil') === 'ABS').dispatch('click');
    assert.equal(api.state.filament, 'ABS');
    const petgRow = L.labRows(model, { nozzle: 0.4, filament: 'PETG' })[0];
    const absRow = L.labRows(model, { nozzle: 0.4, filament: 'ABS' })[0];
    assert.ok(absRow.massG < petgRow.massG);
    assert.ok(textContentDeep(api.elements.tbody).includes(absRow.massG.toFixed(2)));
  });
});

test('lab-ui frontier chart draws clickable markers with hit circles', async () => {
  const mod = await loadLabUi();
  await withDom(() => {
    const root = document.createElement('div');
    const picked = [];
    const api = mod.mountLab({ root, model, onSelect: (id) => picked.push(id) });
    const pts = api.elements.frontierSvg.querySelectorAll('.lab-pt');
    assert.ok(pts.length >= 20, `expected >=20 markers, got ${pts.length}`);
    const hit = api.elements.frontierSvg.querySelectorAll('.lab-hit');
    assert.ok(hit.length >= 20);
    const r = +hit[0].getAttribute('r');
    assert.ok(r >= 4 && r <= 13, `hit radius ${r}`);
    pts[0].dispatch('click');
    assert.equal(picked.length, 1);
  });
});

test('lab-ui bars chart draws full-column hit rects per cutter', async () => {
  const mod = await loadLabUi();
  await withDom(() => {
    const root = document.createElement('div');
    const picked = [];
    const api = mod.mountLab({ root, model, onSelect: (id) => picked.push(id) });
    const groups = api.elements.barsSvg.querySelectorAll('.lab-bar-group');
    assert.equal(groups.length, 3);
    assert.ok(api.elements.barsSvg.querySelectorAll('.lab-hit').length >= 3);
    assert.match(textContentDeep(api.elements.barsSvg), /x force/);
    groups[1].dispatch('click');
    assert.deepEqual(picked, ['cutter_2_octagram_star']);
  });
});

test('lab-ui verify button confirms the digest and tamper demo flags change', async () => {
  const mod = await loadLabUi();
  await withDom(() => {
    const root = document.createElement('div');
    const api = mod.mountLab({ root, model, onSelect: () => {} });
    api.elements.verifyBtn.dispatch('click');
    assert.match(api.elements.statusEl.textContent, /Digest verified/);
    api.elements.tamperBtn.dispatch('click');
    assert.match(api.elements.statusEl.textContent, /One-unit tamper/);
  });
});

test('lab-ui self-test runner reports all checks passing', async () => {
  const mod = await loadLabUi();
  await withDom(() => {
    const root = document.createElement('div');
    const api = mod.mountLab({ root, model, onSelect: () => {} });
    api.elements.selftestBtn.dispatch('click');
    assert.match(api.elements.summaryEl.textContent, /Lab self-tests: (\d+)\/\1 pass/);
    const items = api.elements.selftestOut.childNodes.filter((n) => n.nodeType === 1);
    assert.ok(items.length >= 18);
    assert.match(textContentDeep(api.elements.selftestOut), /sha256 of 'abc'/);
    assert.ok(!textContentDeep(api.elements.selftestOut).includes('FAIL'));
  });
});

test('lab-ui setSelected marks rows and exposes selection state in both charts', async () => {
  const mod = await loadLabUi();
  await withDom(() => {
    const root = document.createElement('div');
    const api = mod.mountLab({ root, model, onSelect: () => {} });
    api.setSelected('cutter_1_benzene_ring');
    const rows = api.elements.tbody.childNodes.filter((n) => n.nodeType === 1);
    assert.equal(rows[0].getAttribute('aria-selected'), 'true');
    assert.equal(rows[1].getAttribute('aria-selected'), 'false');
    const bars = api.elements.barsSvg.querySelectorAll('.lab-bar-group');
    assert.equal(bars[0].getAttribute('aria-pressed'), 'true');
    assert.equal(bars[1].getAttribute('aria-pressed'), 'false');
    const points = api.elements.frontierSvg.querySelectorAll('.lab-pt');
    assert.ok(points.some((p) => p.getAttribute('aria-pressed') === 'true'), 'selected cutter markers expose pressed state');
    assert.ok(points.some((p) => p.getAttribute('aria-pressed') === 'false'), 'unselected cutter markers expose unpressed state');
    api.setSelected(null);
    assert.equal(rows[0].getAttribute('aria-selected'), 'false');
    assert.ok(api.elements.barsSvg.querySelectorAll('.lab-bar-group').every((g) => g.getAttribute('aria-pressed') === 'false'));
  });
});

test('lab-ui restores state from a valid #bbclab hash', async () => {
  const mod = await loadLabUi();
  await withDom(() => {
    const hash = '#' + L.encodeLabState({ nozzle: 0.6, filament: 'ABS', sel: 'cutter_3_erlenmeyer_flask' });
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'location');
    globalThis.location = { hash };
    try {
      const root = document.createElement('div');
      const picked = [];
      const api = mod.mountLab({ root, model, onSelect: (id) => picked.push(id) });
      assert.equal(api.state.nozzle, 0.6);
      assert.equal(api.state.filament, 'ABS');
      assert.deepEqual(picked, ['cutter_3_erlenmeyer_flask']);
    } finally {
      if (saved) Object.defineProperty(globalThis, 'location', saved);
      else delete globalThis.location;
    }
  });
});

test('lab-ui ignores a hostile #bbclab hash and keeps defaults', async () => {
  const mod = await loadLabUi();
  await withDom(() => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'location');
    globalThis.location = { hash: '#bbclab=' + L.b64urlEncode(L.utf8Encode('{"n":9,"f":"X"}')) };
    try {
      const root = document.createElement('div');
      const api = mod.mountLab({ root, model, onSelect: () => {} });
      assert.equal(api.state.nozzle, 0.4);
      assert.equal(api.state.filament, 'PETG');
    } finally {
      if (saved) Object.defineProperty(globalThis, 'location', saved);
      else delete globalThis.location;
    }
  });
});

test('lab-ui mount returns null instead of throwing on a bad model', async () => {
  const mod = await loadLabUi();
  await withDom(() => {
    const root = document.createElement('div');
    assert.equal(mod.mountLab({ root, model: null }), null);
    assert.equal(mod.mountLab({ root: null, model }), null);
  });
});

/* ---------------------------------------------------- Page integration */

test('index.html wires the lab section, preload and mount call', () => {
  assert.match(html, /id="lab"/);
  assert.match(html, /id="lab-body"/);
  assert.match(html, /assets\/cutter-lab\.js/);
  assert.match(html, /assets\/lab-ui\.js/);
  assert.match(html, /mountLab\(\{/);
  assert.match(html, /labApi\.setSelected/);
  assert.match(html, /href="#lab"/);
});

test('index.html keeps zero runtime dependencies and no external assets', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.dependencies, {});
  const refs = [...html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]);
  const external = refs.filter((u) => !u.startsWith('https://aariv.me') && !u.startsWith('https://github.com'));
  assert.deepEqual(external, []);
});

test('lab assets exist on disk and stay dependency-free', () => {
  for (const f of ['assets/cutter-lab.js', 'assets/lab-ui.js', 'assets/model.json']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} exists`);
  }
  const lab = read('assets/cutter-lab.js');
  assert.ok(!/import\s+.*from\s+["'][^./]/.test(lab), 'cutter-lab.js has no external imports');
  assert.ok(!/fetch\s*\(/.test(lab), 'cutter-lab.js makes no network calls');
  assert.ok(!/Math\.random|Date\.now|new Date/.test(lab), 'cutter-lab.js is deterministic');
});

test('mobile layout guard: lab grids use minmax(0,1fr) and scroll wraps', () => {
  const css = read('assets/sheet.css');
  assert.match(css, /\.lab-grid\s*\{[^}]*minmax\(0,\s*1fr\)/);
  assert.match(css, /min-width:\s*0/);
  assert.match(css, /\.table-wrap\s*\{[^}]*overflow-x:\s*auto/);
});

test('csvCell keeps negative numbers numeric while escaping invisible formula prefixes', () => {
  assert.equal(L.csvCell(-2), '-2');
  for (const input of ['\u200b=1+1', '\u061c+2', '\u00a0@sum', '\tx']) {
    const escaped = L.csvCell(input);
    const first = escaped.charAt(0) === '"' ? escaped.charAt(1) : escaped.charAt(0);
    assert.equal(first, "'", input);
  }
});
