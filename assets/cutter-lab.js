// BakeBuild FDM printability and blade mechanics lab core.
// Pure deterministic ESM: no DOM, no fetch, no timers, no randomness.
// The browser page (assets/lab-ui.js) and the Node test suite run this file.

export const LAB_SCHEMA = "bbclab/1";
export const LAB_NAME = "BakeBuild FDM printability lab";
export const BUILD_LIMIT_MM = 100;
export const HASH_PREFIX = "bbclab=";

export const NOZZLES = Object.freeze([0.25, 0.4, 0.6, 0.8]);

// Filament density is a measured material property. Price is a labelled
// estimate in USD per kg of solid filament, not a quote.
export const FILAMENTS = Object.freeze({
  PETG: Object.freeze({ density: 1.27, pricePerKg: 24, note: "common food-contact grade" }),
  PLA: Object.freeze({ density: 1.24, pricePerKg: 20, note: "common food-contact grade" }),
  ABS: Object.freeze({ density: 1.04, pricePerKg: 22, note: "not food safe; reference only" }),
});

const CANON_MAX_DEPTH = 40;

/* --------------------------------------------------------------- SHA-256 */
// FIPS 180-4, pure JS over Uint8Array or UTF-8 string input.

const SHA_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA_H0 = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

export function utf8Encode(str) {
  return new TextEncoder().encode(String(str));
}

export function utf8Decode(bytes) {
  return new TextDecoder().decode(bytes);
}

export function sha256Bytes(input) {
  const msg = input instanceof Uint8Array ? input : utf8Encode(input);
  const len = msg.length;
  let total = len + 9;
  total += (64 - (total % 64)) % 64;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  const bitHi = Math.floor(len / 0x20000000);
  dv.setUint32(total - 8, bitHi >>> 0);
  dv.setUint32(total - 4, (len * 8) >>> 0);
  const h = new Uint32Array(SHA_H0);
  const w = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      const s0 = (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) >>> 0;
      const s1 = (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (let i = 0; i < 64; i++) {
      const s1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const t1 = (hh + s1 + ch + SHA_K[i] + w[i]) >>> 0;
      const s0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const t2 = (s0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const od = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) od.setUint32(i * 4, h[i]);
  return out;
}

export function hexEncode(bytes) {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

export function sha256Hex(input) {
  return hexEncode(sha256Bytes(input));
}

/* ------------------------------------------------------- Canonical JSON */
// Sorted keys, minimal separators, UTF-16 code-unit key order, cycle-safe and
// depth-bounded. Same value always serializes to the same string.

export function canonicalize(value, maxDepth = CANON_MAX_DEPTH) {
  const active = new Set();
  const enc = (v, depth) => {
    if (v === null) return "null";
    const t = typeof v;
    if (t === "number") {
      if (!Number.isFinite(v)) throw new TypeError("canonical JSON rejects non-finite numbers");
      return JSON.stringify(v);
    }
    if (t === "string") return JSON.stringify(v);
    if (t === "boolean") return v ? "true" : "false";
    if (t === "bigint") throw new TypeError("canonical JSON rejects bigint");
    if (t === "undefined" || t === "function" || t === "symbol") return undefined;
    if (depth > maxDepth) throw new TypeError("canonical JSON depth bound exceeded");
    if (Array.isArray(v)) {
      if (active.has(v)) throw new TypeError("canonical JSON rejects cyclic arrays");
      active.add(v);
      let s = "[";
      for (let i = 0; i < v.length; i++) {
        const item = enc(v[i], depth + 1);
        s += (i ? "," : "") + (item === undefined ? "null" : item);
      }
      active.delete(v);
      return s + "]";
    }
    if (t === "object") {
      if (active.has(v)) throw new TypeError("canonical JSON rejects cyclic objects");
      active.add(v);
      const keys = Object.keys(v).sort();
      const parts = [];
      for (const k of keys) {
        const item = enc(v[k], depth + 1);
        if (item !== undefined) parts.push(JSON.stringify(k) + ":" + item);
      }
      active.delete(v);
      return "{" + parts.join(",") + "}";
    }
    return undefined;
  };
  return enc(value, 0);
}

/* ------------------------------------------------------------ Base64url */

const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_REV = new Map([...B64_ALPHABET].map((c, i) => [c, i]));

export function b64urlEncode(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    s += B64_ALPHABET[(n >>> 18) & 63] + B64_ALPHABET[(n >>> 12) & 63];
    s += i + 1 < bytes.length ? B64_ALPHABET[(n >>> 6) & 63] : "=";
    s += i + 2 < bytes.length ? B64_ALPHABET[n & 63] : "=";
  }
  return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(str) {
  if (typeof str !== "string" || str.length > 8192 ||
      str.length % 4 === 1 || !/^[A-Za-z0-9_-]*$/.test(str)) {
    throw new TypeError("invalid base64url input");
  }
  if (str.length === 0) return new Uint8Array(0);
  const val = (ch) => (ch === "-" ? 62 : ch === "_" ? 63 : B64_REV.get(ch));
  const rem = str.length % 4;
  if (rem === 2 && (val(str[str.length - 1]) & 0x0f) !== 0) {
    throw new TypeError("invalid base64url input");
  }
  if (rem === 3 && (val(str[str.length - 1]) & 0x03) !== 0) {
    throw new TypeError("invalid base64url input");
  }
  const out = [];
  for (let i = 0; i < str.length; i += 4) {
    const chunk = str.slice(i, i + 4);
    const a = val(chunk[0]), b = val(chunk[1]);
    const c = chunk.length > 2 ? val(chunk[2]) : 0;
    const d = chunk.length > 3 ? val(chunk[3]) : 0;
    const n = (((a << 6) | b) << 12) | ((c << 6) | d);
    out.push((n >>> 16) & 255);
    if (chunk.length > 2) out.push((n >>> 8) & 255);
    if (chunk.length > 3) out.push(n & 255);
  }
  return new Uint8Array(out);
}

/* ----------------------------------------------------------- Hash codec */
// Fail-closed: any malformed, hostile or out-of-list input is rejected, never
// coerced into a state the page did not compute.

export function encodeLabState(state) {
  const o = { n: state.nozzle, f: state.filament };
  if (state.sel) o.s = state.sel;
  return HASH_PREFIX + b64urlEncode(utf8Encode(JSON.stringify(o)));
}

export function decodeLabHash(raw, opts = {}) {
  const partIds = Array.isArray(opts.partIds) ? opts.partIds : null;
  const str = String(raw === null || raw === undefined ? "" : raw);
  const m = /^#?bbclab=([A-Za-z0-9_-]{1,512})$/.exec(str);
  if (!m) return { ok: false, error: "malformed" };
  let obj;
  try {
    obj = JSON.parse(utf8Decode(b64urlDecode(m[1])));
  } catch {
    return { ok: false, error: "decode" };
  }
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, error: "type" };
  }
  const keys = Object.keys(obj);
  if (keys.length > 3 || keys.some((k) => k !== "n" && k !== "f" && k !== "s")) {
    return { ok: false, error: "keys" };
  }
  const has = (k) => Object.prototype.hasOwnProperty.call(obj, k);
  if (!has("n") || !has("f")) return { ok: false, error: "missing" };
  const nozzle = obj.n;
  if (typeof nozzle !== "number" || !Number.isFinite(nozzle) || !NOZZLES.includes(nozzle)) {
    return { ok: false, error: "nozzle" };
  }
  const filament = obj.f;
  if (typeof filament !== "string" || !Object.prototype.hasOwnProperty.call(FILAMENTS, filament)) {
    return { ok: false, error: "filament" };
  }
  let sel = null;
  if (has("s")) {
    const s = obj.s;
    if (typeof s !== "string" || s.length === 0 || s.length > 64 || (partIds && !partIds.includes(s))) {
      return { ok: false, error: "sel" };
    }
    sel = s;
  }
  return { ok: true, state: { nozzle, filament, sel } };
}

/* ------------------------------------------------------ Planar geometry */

export function ringAreaSigned(ring) {
  let s = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function ringPerimeter(ring) {
  let p = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    p += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return p;
}

// Cross-section area of one measured plan level: outer minus holes.
export function sectionMetrics(section) {
  const outer = section && Array.isArray(section.outer) ? section.outer : [];
  const holes = section && Array.isArray(section.holes) ? section.holes : [];
  const area = Math.abs(ringAreaSigned(outer)) - holes.reduce((s, r) => s + Math.abs(ringAreaSigned(r)), 0);
  const perimeter = ringPerimeter(outer) + holes.reduce((s, r) => s + ringPerimeter(r), 0);
  return { area, perimeter };
}

export function sectionAt(part, z) {
  const plan = part && Array.isArray(part.plan) ? part.plan : [];
  return plan.find((s) => s.z === z) || null;
}

/* ------------------------------------------------- Mechanics and slicing */

export function printability(wallMinMm, nozzleMm) {
  const ratio = wallMinMm / nozzleMm;
  if (typeof wallMinMm !== "number" || typeof nozzleMm !== "number" ||
      !Number.isFinite(wallMinMm) || !Number.isFinite(nozzleMm) ||
      wallMinMm <= 0 || nozzleMm <= 0 || Number.isNaN(ratio)) {
    return { ratio, code: "fail", label: "FAIL", detail: "wall and nozzle must be positive finite millimetre values" };
  }
  if (ratio < 1) {
    return { ratio, code: "fail", label: "FAIL", detail: "thinnest wall is under one extrusion line" };
  }
  if (ratio < 2) {
    return { ratio, code: "tight", label: "TIGHT", detail: "single perimeter only, zero infill margin" };
  }
  return { ratio, code: "good", label: "GOOD", detail: "two or more perimeters fit" };
}

function requireNonNegativeFinite(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite non-negative number`);
  }
  return value;
}

function requirePositiveFinite(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number`);
  }
  return value;
}

function validateMeasuredPart(part) {
  if (!part || typeof part !== "object") throw new TypeError("part must be an object");
  const id = String(part.id || "part");
  if (!Array.isArray(part.size) || part.size.length !== 3) {
    throw new TypeError(`${id} size must be a three-axis millimetre array`);
  }
  part.size.forEach((v, i) => requireNonNegativeFinite(v, `${id} size[${i}]`));
  requireNonNegativeFinite(part.volume_mm3, `${id} volume_mm3`);
  if (!part.wall || typeof part.wall !== "object") {
    throw new TypeError(`${id} wall measurement is missing`);
  }
  const min = requirePositiveFinite(part.wall.min, `${id} wall minimum`);
  const mean = requirePositiveFinite(part.wall.mean, `${id} wall mean`);
  if (min > mean + 1e-9) throw new RangeError(`${id} wall minimum cannot exceed wall mean`);
}

export function analyzePart(part) {
  validateMeasuredPart(part);
  const lip = sectionAt(part, 3.0);
  const blade = sectionAt(part, 18.0);
  if (!lip) throw new TypeError(`${part.id} requires a measured z=3 lip section`);
  if (!blade) throw new TypeError(`${part.id} requires a measured z=18 blade section`);
  const lipM = sectionMetrics(lip);
  const bladeM = sectionMetrics(blade);
  if (!(lipM.area > 0) || !(bladeM.area > 0)) {
    throw new RangeError(`${part.id} measured lip and blade section areas must be positive`);
  }
  const widest = Math.max(part.size[0], part.size[1]);
  return {
    id: part.id,
    label: part.label,
    title: part.title,
    size: part.size,
    volumeMm3: part.volume_mm3,
    wallMin: part.wall.min,
    wallMean: part.wall.mean,
    lipArea: lipM.area,
    lipPerimeter: lipM.perimeter,
    bladeArea: bladeM.area,
    bladePerimeter: bladeM.perimeter,
    advantage: lipM.area / bladeM.area,
    widest,
    headroom: BUILD_LIMIT_MM - widest,
    fits: Math.max(part.size[0], part.size[1], part.size[2]) <= BUILD_LIMIT_MM,
  };
}

export function massGrams(volumeMm3, densityGcm3) {
  requireNonNegativeFinite(volumeMm3, "volume_mm3");
  requirePositiveFinite(densityGcm3, "density_gcm3");
  const grams = (volumeMm3 / 1000) * densityGcm3;
  if (!Number.isFinite(grams)) throw new RangeError("mass_g overflows the finite number range");
  return grams;
}

export function costUsd(massG, pricePerKg) {
  requireNonNegativeFinite(massG, "mass_g");
  requireNonNegativeFinite(pricePerKg, "price_per_kg");
  const cost = (massG / 1000) * pricePerKg;
  if (!Number.isFinite(cost)) throw new RangeError("cost_usd overflows the finite number range");
  return cost;
}

export function labRows(model, state) {
  const f = FILAMENTS[state.filament];
  return model.parts.map((part) => {
    const a = analyzePart(part);
    const pr = printability(a.wallMin, state.nozzle);
    const m = massGrams(a.volumeMm3, f.density);
    return {
      ...a,
      nozzle: state.nozzle,
      filament: state.filament,
      ratio: pr.ratio,
      status: pr.code,
      statusLabel: pr.label,
      statusDetail: pr.detail,
      massG: m,
      costUsd: costUsd(m, f.pricePerKg),
    };
  });
}

/* ----------------------------------------------------------- Proof brief */

const R4 = (v) => (Number.isFinite(v) ? Math.round(v * 10000) / 10000 : v);

export function labStateKey(state) {
  return `${state.nozzle}|${state.filament}|${state.sel || ""}`;
}

export function proofCore(model, state) {
  const rows = labRows(model, state);
  const f = FILAMENTS[state.filament];
  return {
    schema: LAB_SCHEMA,
    lab: LAB_NAME,
    params: {
      nozzleMm: state.nozzle,
      filament: state.filament,
      filamentDensityGcm3: f.density,
      filamentPricePerKgEst: f.pricePerKg,
      buildLimitMm: BUILD_LIMIT_MM,
      selected: state.sel || null,
    },
    modelSha256: sha256Hex(canonicalize(model)),
    cutters: rows.map((r) => ({
      id: r.id,
      lipAreaMm2: R4(r.lipArea),
      bladeAreaMm2: R4(r.bladeArea),
      lipPerimeterMm: R4(r.lipPerimeter),
      bladePerimeterMm: R4(r.bladePerimeter),
      mechanicalAdvantage: R4(r.advantage),
      wallMinMm: r.wallMin,
      wallMeanMm: r.wallMean,
      wallToNozzle: R4(r.ratio),
      status: r.status,
      headroomMm: R4(r.headroom),
      massG: R4(r.massG),
      costUsdEst: R4(r.costUsd),
    })),
    set: {
      file: model.set.file,
      sizeMm: model.set.size,
      exceedsBuildLimit: Math.max(...model.set.size) > BUILD_LIMIT_MM,
    },
  };
}

const proofCache = new Map();

// One cached digest-stamped payload per state key. The on-page fingerprint,
// JSON export, CSV export and Markdown report all stamp this identical digest.
export function proofBrief(model, state) {
  const modelKey = sha256Hex(canonicalize(model));
  const key = `${modelKey}|${labStateKey(state)}`;
  const hit = proofCache.get(key);
  if (hit) return hit;
  const core = proofCore(model, state);
  const canonicalCore = canonicalize(core);
  const digest = sha256Hex(canonicalCore);
  const stamped = { ...core, sha256: digest };
  const brief = {
    key,
    digest,
    canonicalCore,
    stampedCanonical: canonicalize(stamped),
    csv: proofCsv(model, state, digest),
    markdown: proofMarkdown(model, state, digest),
  };
  proofCache.set(key, brief);
  return brief;
}

export function verifyProofDigest(model, state, digest) {
  return sha256Hex(canonicalize(proofCore(model, state))) === digest;
}

// One-unit tamper demo: a single 0.001 mm change to the first cutter's
// measured wall flips the digest, proving tamper evidence.
export function tamperDemo(model, state) {
  const brief = proofBrief(model, state);
  const mutated = JSON.parse(brief.canonicalCore);
  mutated.cutters[0].wallMinMm = R4(mutated.cutters[0].wallMinMm + 0.001);
  const tampered = sha256Hex(canonicalize(mutated));
  return {
    field: "cutters[0].wallMinMm",
    original: brief.digest,
    tampered,
    changed: tampered !== brief.digest,
  };
}

/* ------------------------------------------------------------ Export CSV */
// Formula-injection safe: cells beginning with =, +, -, @, tab or CR get a
// leading apostrophe before standard quoting.

export function csvCell(v) {
  let s = v === null || v === undefined ? "" : String(v);
  const first = s.replace(/^[\s\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]+/, "").charAt(0);
  if (typeof v !== "number" && (/^[\t\r\n]/.test(s) || (first !== "" && "=+-@".includes(first)))) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export const CSV_COLUMNS = Object.freeze([
  "cutter", "nozzle_mm", "filament", "lip_area_mm2", "blade_area_mm2",
  "lip_perimeter_mm", "blade_perimeter_mm", "mechanical_advantage",
  "wall_min_mm", "wall_to_nozzle", "status", "headroom_mm", "mass_g", "cost_usd_est",
]);

export function proofCsv(model, state, digest) {
  const lines = [
    ["bbclab-proof", LAB_SCHEMA, "sha256", digest].map(csvCell).join(","),
    CSV_COLUMNS.map(csvCell).join(","),
  ];
  for (const r of labRows(model, state)) {
    lines.push([
      r.id, r.nozzle, r.filament, R4(r.lipArea), R4(r.bladeArea),
      R4(r.lipPerimeter), R4(r.bladePerimeter), R4(r.advantage),
      r.wallMin, R4(r.ratio), r.status, R4(r.headroom), R4(r.massG), R4(r.costUsd),
    ].map(csvCell).join(","));
  }
  return lines.join("\r\n");
}

/* ------------------------------------------------------- Export Markdown */

export function proofMarkdown(model, state, digest) {
  const f = FILAMENTS[state.filament];
  const rows = labRows(model, state);
  const lines = [
    "# BakeBuild cutter lab proof",
    "",
    `- schema: ${LAB_SCHEMA}`,
    `- sha256: ${digest}`,
    `- nozzle: ${state.nozzle} mm`,
    `- filament: ${state.filament} at ${f.density} g/cm3, est $${f.pricePerKg}/kg (${f.note})`,
    `- build limit: ${BUILD_LIMIT_MM} mm`,
    "",
    "| cutter | lip area mm2 | blade area mm2 | advantage | wall min mm | wall/nozzle | status | headroom mm | mass g | cost usd est |",
    "| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: |",
  ];
  for (const r of rows) {
    lines.push(`| ${r.id} | ${R4(r.lipArea)} | ${R4(r.bladeArea)} | ${R4(r.advantage)} | ${r.wallMin} | ${R4(r.ratio)} | ${r.statusLabel} | ${R4(r.headroom)} | ${R4(r.massG)} | ${R4(r.costUsd)} |`);
  }
  return lines.join("\n");
}

/* -------------------------------------------------------- Chart helpers */

// Frontier data: wall/nozzle ratio at each nozzle width for every cutter.
export function frontierSeries(model) {
  return {
    nozzles: NOZZLES.slice(),
    lines: [
      { ratio: 1, label: "1x single wall" },
      { ratio: 2, label: "2x dual perimeter" },
    ],
    cutters: model.parts.map((p) => ({
      id: p.id,
      label: p.label,
      minPoints: NOZZLES.map((n) => ({ nozzle: n, ratio: p.wall.min / n, status: printability(p.wall.min, n).code })),
      meanPoints: NOZZLES.map((n) => ({ nozzle: n, ratio: p.wall.mean / n })),
    })),
  };
}

// Grouped bar data: press-lip area, cutting-blade area, concentration factor.
export function barSeries(model) {
  return model.parts.map((p) => {
    const a = analyzePart(p);
    return {
      id: p.id,
      label: p.label,
      lipArea: a.lipArea,
      bladeArea: a.bladeArea,
      factor: a.advantage,
    };
  });
}

// Adaptive hit radius: half the nearest-neighbor distance between distinct
// marker positions, clamped, so no sibling marker steals a click.
export function adaptiveHitRadius(points, { min = 4, max = 13 } = {}) {
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const d = Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]);
      if (d > 1e-6 && d < best) best = d;
    }
  }
  if (!Number.isFinite(best)) best = max * 2;
  return Math.max(min, Math.min(max, best / 2));
}

/* ------------------------------------------------------ In-page self-test */

export function runLabSelfTests(model) {
  const checks = [];
  const add = (name, fn) => {
    try {
      checks.push({ name, pass: fn() === true });
    } catch (e) {
      checks.push({ name, pass: false, error: String((e && e.message) || e) });
    }
  };
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const st = { nozzle: 0.4, filament: "PETG", sel: null };
  const ids = model.parts.map((p) => p.id);

  add("sha256 of empty string matches the FIPS 180-4 KAT", () =>
    sha256Hex("") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  add("sha256 of 'abc' matches the FIPS 180-4 KAT", () =>
    sha256Hex("abc") === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  add("sha256 of the 56-byte two-block message matches the KAT", () =>
    sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq") ===
    "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  add("canonical JSON sorts keys, nests and drops undefined", () =>
    canonicalize({ b: 1, a: { d: undefined, c: 2 } }) === '{"a":{"c":2},"b":1}');
  add("canonical JSON rejects cyclic structures", () => {
    const o = { x: 1 };
    o.self = o;
    try { canonicalize(o); return false; } catch (e) { return /cyclic/.test(String(e)); }
  });
  add("canonical JSON rejects non-finite numbers", () => {
    try { canonicalize({ x: Infinity }); return false; } catch { return true; }
  });
  add("canonical JSON enforces the depth bound", () => {
    let v = 0;
    for (let i = 0; i < CANON_MAX_DEPTH + 2; i++) v = [v];
    try { canonicalize(v); return false; } catch { return true; }
  });

  for (const p of model.parts) {
    for (const s of p.plan) {
      add(`shoelace area agrees with measured ${p.id} section at z=${s.z}`, () => {
        const m = sectionMetrics(s);
        return near(m.area, s.area, Math.max(0.02, s.area * 0.005));
      });
    }
  }

  add("all three single cutters fit the 100 mm build envelope", () =>
    model.parts.every((p) => Math.max(...p.size) <= BUILD_LIMIT_MM));
  add("the 267 mm display set is honestly flagged as over-size", () =>
    Math.max(...model.set.size) > BUILD_LIMIT_MM);
  add("wall ordering is honest: 0.406 < 0.772 < 0.779", () => {
    const w = Object.fromEntries(model.parts.map((p) => [p.id, p.wall.min]));
    return w.cutter_2_octagram_star < w.cutter_3_erlenmeyer_flask &&
      w.cutter_3_erlenmeyer_flask < w.cutter_1_benzene_ring &&
      w.cutter_2_octagram_star === 0.406;
  });
  add("filament mass grows with density at fixed volume", () => {
    const v = model.parts[0].volume_mm3;
    return massGrams(v, 1.27) > massGrams(v, 1.24) && massGrams(v, 1.24) > massGrams(v, 1.04);
  });
  add("filament mass grows with volume at fixed density", () => {
    const vols = model.parts.map((p) => p.volume_mm3).sort((a, b) => a - b);
    return massGrams(vols[2], 1.27) > massGrams(vols[0], 1.27);
  });
  add("cutter 2 fails honestly on 0.60 and 0.80 mm nozzles", () =>
    printability(0.406, 0.6).code === "fail" && printability(0.406, 0.8).code === "fail");
  add("cutter 2 shows a tight single-line margin on the 0.40 mm nozzle", () =>
    printability(0.406, 0.4).code === "tight");
  add("mechanical advantage equals lip area over blade area", () => {
    const a = analyzePart(model.parts[0]);
    return near(a.advantage, a.lipArea / a.bladeArea, 1e-9) && a.advantage > 1;
  });
  add("one canonical digest stamps page, json, csv and markdown", () => {
    const b = proofBrief(model, st);
    return b.stampedCanonical.includes(b.digest) && b.csv.includes(b.digest) && b.markdown.includes(b.digest);
  });
  add("verify digest confirms the cached brief", () => {
    const b = proofBrief(model, st);
    return verifyProofDigest(model, st, b.digest);
  });
  add("a one-unit tamper flips the digest", () => tamperDemo(model, st).changed);
  add("bbclab codec round-trips a full state", () => {
    const s = { nozzle: 0.6, filament: "ABS", sel: "cutter_2_octagram_star" };
    const d = decodeLabHash("#" + encodeLabState(s), { partIds: ids });
    return d.ok && d.state.nozzle === 0.6 && d.state.filament === "ABS" && d.state.sel === s.sel;
  });
  add("bbclab codec rejects hostile input", () => {
    const hostile = [
      "#bbclab=!!!", "#bbclab=", "#other=AAAA",
      "#bbclab=" + b64urlEncode(utf8Encode("[1,2]")),
      "#bbclab=" + b64urlEncode(utf8Encode('{"n":0.33,"f":"PETG"}')),
      "#bbclab=" + b64urlEncode(utf8Encode('{"n":0.4,"f":"PETG","__proto__":1}')),
      "#bbclab=" + b64urlEncode(utf8Encode('{"n":0.4,"f":"__proto__"}')),
      "#bbclab=" + b64urlEncode(utf8Encode('{"n":0.4,"f":"PETG","s":"../../etc"}')),
      "#bbclab=" + b64urlEncode(utf8Encode('{"n":1e999,"f":"PETG"}')),
    ];
    return hostile.every((x) => !decodeLabHash(x, { partIds: ids }).ok);
  });
  add("csv escapes formula-leading cells", () =>
    csvCell("=1+1") === "'=1+1" && csvCell("@x").startsWith("'") &&
    csvCell("\tx").startsWith("'") && csvCell("\rx").includes("'") &&
    csvCell("-2").startsWith("'") && csvCell("+2").startsWith("'"));
  add("csv quotes commas, quotes and newlines", () =>
    csvCell('a,b') === '"a,b"' && csvCell('a"b') === '"a""b"' && csvCell("a\nb") === '"a\nb"');
  add("adaptive hit radius stays below half the nearest-neighbor gap", () => {
    const pts = [[0, 0], [40, 0], [80, 0]];
    return adaptiveHitRadius(pts) <= 20 && adaptiveHitRadius(pts) >= 4;
  });
  add("frontier series covers 3 cutters x 4 nozzles x 2 walls", () => {
    const f = frontierSeries(model);
    return f.cutters.length === 3 && f.cutters.every((c) => c.minPoints.length === 4 && c.meanPoints.length === 4);
  });
  add("bar series reports a concentration factor above 1 for every cutter", () =>
    barSeries(model).every((b) => b.factor > 1 && b.lipArea > b.bladeArea));

  return { pass: checks.filter((c) => c.pass).length, total: checks.length, checks };
}
