// DOM layer for the FDM printability and blade mechanics lab.
// All computation lives in assets/cutter-lab.js; this file only renders and
// wires events, so the page degrades cleanly if the module is absent.

import { h, svg, num, toast, copy } from "./ui.js";
import * as L from "./cutter-lab.js";

const CUTTER_COLORS = ["--accent", "--color-focus", "--color-ok"];
const STATUS_CLASS = { good: "ok", tight: "flag", fail: "flag" };

const fmt = (v, d = 3) => (Number.isFinite(v) ? num(v, d) : "n/a");

export function mountLab({ root, model, onSelect }) {
  if (!root || !model || !Array.isArray(model.parts)) return null;
  const partIds = model.parts.map((p) => p.id);
  const state = { nozzle: 0.4, filament: "PETG", sel: null };

  try {
    const dec = L.decodeLabHash((globalThis.location && globalThis.location.hash) || "", { partIds });
    if (dec.ok) Object.assign(state, dec.state);
  } catch { /* fail closed: keep defaults */ }

  /* ------------------------------------------------------------- skeleton */

  const nozzleBtns = L.NOZZLES.map((n) =>
    h("button", { type: "button", "data-nozzle": String(n), "aria-pressed": "false", text: `${n} mm` }));
  const filBtns = Object.keys(L.FILAMENTS).map((f) =>
    h("button", { type: "button", "data-fil": f, "aria-pressed": "false", text: f }));

  const tbody = h("tbody", { id: "lab-rows" });
  const frontierSvg = svg("svg", { id: "lab-frontier", viewBox: "0 0 560 320", role: "img",
    "aria-label": "Wall thickness to nozzle ratio for each cutter at four nozzle widths, with 1x and 2x reference lines" });
  const barsSvg = svg("svg", { id: "lab-bars", viewBox: "0 0 560 320", role: "img",
    "aria-label": "Press lip area, cutting blade area, and force concentration factor for each cutter" });
  const digestEl = h("code", { id: "lab-digest", text: "computing" });
  const statusEl = h("p", { id: "lab-status", role: "status", "aria-live": "polite" });
  const summaryEl = h("span", { id: "lab-selftest-summary" });
  const selftestOut = h("ul", { class: "lab-checks", id: "lab-selftest-out" });
  const verifyBtn = h("button", { type: "button", class: "btn", id: "lab-verify", text: "Verify digest" });
  const tamperBtn = h("button", { type: "button", class: "btn", id: "lab-tamper", text: "Tamper demo" });
  const jsonBtn = h("button", { type: "button", class: "btn", id: "lab-export-json", text: "Export JSON" });
  const csvBtn = h("button", { type: "button", class: "btn", id: "lab-export-csv", text: "Export CSV" });
  const mdBtn = h("button", { type: "button", class: "btn", id: "lab-export-md", text: "Export Markdown" });
  const selftestBtn = h("button", { type: "button", class: "btn", id: "lab-selftest-run", text: "Run lab self-tests" });

  const controls = h("div", { class: "lab-controls" },
    h("div", { class: "lab-ctl" },
      h("span", { class: "lab-ctl-k", text: "Nozzle diameter" }),
      h("div", { class: "seg", role: "group", "aria-label": "Nozzle diameter" }, ...nozzleBtns)),
    h("div", { class: "lab-ctl" },
      h("span", { class: "lab-ctl-k", text: "Filament" }),
      h("div", { class: "seg", role: "group", "aria-label": "Filament" }, ...filBtns)));

  const table = h("div", { class: "table-wrap", tabindex: "0", role: "region",
    "aria-label": "Cutter by nozzle by filament comparison, scroll horizontally for all columns" },
    h("table", {},
      h("thead", {}, h("tr", {},
        h("th", { text: "Cutter" }),
        h("th", { class: "num", text: "Lip area mm2" }),
        h("th", { class: "num", text: "Blade area mm2" }),
        h("th", { class: "num", text: "Lip perim mm" }),
        h("th", { class: "num", text: "Blade perim mm" }),
        h("th", { class: "num", text: "Advantage" }),
        h("th", { class: "num", text: "Wall min mm" }),
        h("th", { class: "num", text: "Wall/nozzle" }),
        h("th", { text: `Status @ nozzle` }),
        h("th", { class: "num", text: "Mass g" }),
        h("th", { class: "num", text: "Cost est $" }),
        h("th", { class: "num", text: "Headroom mm" }))),
      tbody));

  const charts = h("div", { class: "lab-grid" },
    h("figure", { class: "lab-chart" }, frontierSvg,
      h("figcaption", { text: "Solid markers: thinnest wall. Open markers: mean wall. Below the 1x line the wall cannot extrude a single line; below 2x it prints one perimeter only." })),
    h("figure", { class: "lab-chart" }, barsSvg,
      h("figcaption", { text: "Press force on the z=3 lip concentrates onto the z=18 cutting edge. The factor is lip area divided by blade area." })));

  const proof = h("div", { class: "lab-proof" },
    h("div", { class: "lab-digest" }, h("span", { text: "Audited proof brief, sha256 " }), digestEl),
    h("div", { class: "lab-actions" }, verifyBtn, tamperBtn, jsonBtn, csvBtn, mdBtn, selftestBtn),
    h("div", {}, statusEl, summaryEl),
    selftestOut);

  root.replaceChildren(controls, table, charts, proof);

  /* ------------------------------------------------------------- helpers */

  const writeHash = () => {
    try {
      if (globalThis.history && globalThis.history.replaceState) {
        globalThis.history.replaceState(null, "", "#" + L.encodeLabState(state));
      }
    } catch { /* non-fatal */ }
  };

  const brief = () => L.proofBrief(model, state);

  function renderControls() {
    nozzleBtns.forEach((b) => b.setAttribute("aria-pressed", String(+b.getAttribute("data-nozzle") === state.nozzle)));
    filBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute("data-fil") === state.filament)));
  }

  function renderTable() {
    const rows = L.labRows(model, state);
    tbody.replaceChildren(...rows.map((r) => {
      const tr = h("tr", { tabindex: "0", "data-id": r.id, "aria-selected": String(state.sel === r.id) },
        h("td", { text: `${r.label}: ${r.title}` }),
        h("td", { class: "num", text: fmt(r.lipArea, 1) }),
        h("td", { class: "num", text: fmt(r.bladeArea, 1) }),
        h("td", { class: "num", text: fmt(r.lipPerimeter, 1) }),
        h("td", { class: "num", text: fmt(r.bladePerimeter, 1) }),
        h("td", { class: "num", text: fmt(r.advantage, 2) + "x" }),
        h("td", { class: "num", text: fmt(r.wallMin, 3) }),
        h("td", { class: "num", text: fmt(r.ratio, 3) }),
        h("td", {}, h("span", { class: `badge ${STATUS_CLASS[r.status]}`, text: r.statusLabel }),
          h("span", { class: "lab-cell-note", text: " " + r.statusDetail })),
        h("td", { class: "num", text: fmt(r.massG, 2) }),
        h("td", { class: "num", text: fmt(r.costUsd, 2) }),
        h("td", { class: "num", text: fmt(r.headroom, 1) }));
      const pick = () => onSelect && onSelect(r.id);
      tr.addEventListener("click", pick);
      tr.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); }
      });
      return tr;
    }));
  }

  /* -------------------------------------------------------- frontier chart */

  const FX = { l: 48, r: 14, t: 16, b: 36, w: 560, hgt: 320 };
  const fx = (mm) => FX.l + ((mm - 0.15) / (0.95 - 0.15)) * (FX.w - FX.l - FX.r);
  const fy = (ratio) => FX.t + (1 - ratio / 3.6) * (FX.hgt - FX.t - FX.b);
  const DODGE = [-10, 0, 10];

  function renderFrontier() {
    const data = L.frontierSeries(model);
    const kids = [];
    for (let g = 0; g <= 3; g++) {
      kids.push(svg("line", { class: "dim", x1: FX.l, x2: FX.w - FX.r, y1: fy(g), y2: fy(g) }));
      kids.push(svg("text", { x: FX.l - 6, y: fy(g) + 3.5, "text-anchor": "end", class: "dimtext" }, `${g}x`));
    }
    data.nozzles.forEach((n) => {
      kids.push(svg("line", { class: "dim", x1: fx(n), x2: fx(n), y1: FX.t, y2: FX.hgt - FX.b }));
      kids.push(svg("text", { x: fx(n), y: FX.hgt - FX.b + 16, "text-anchor": "middle", class: "dimtext" }, `${n}`));
    });
    kids.push(svg("text", { x: fx(0.55), y: FX.hgt - 6, "text-anchor": "middle", class: "dimtext" }, "nozzle mm"));
    data.lines.forEach((ln, i) => {
      kids.push(svg("line", { x1: FX.l, x2: FX.w - FX.r, y1: fy(ln.ratio), y2: fy(ln.ratio),
        style: "stroke:var(--accent-ink);stroke-width:1.4;stroke-dasharray:6 4" }));
      kids.push(svg("text", { x: FX.l + 6, y: fy(ln.ratio) - 5, "text-anchor": "start",
        class: "dimtext", style: "font-weight:600" }, ln.label));
    });
    // selected-nozzle column band
    const nx = fx(state.nozzle);
    const bandW = 22;
    kids.push(svg("rect", { x: nx - bandW / 2, y: FX.t, width: bandW, height: FX.hgt - FX.t - FX.b,
      class: "lab-band" }));

    const markers = [];
    data.cutters.forEach((c, ci) => {
      const col = `var(${CUTTER_COLORS[ci % CUTTER_COLORS.length]})`;
      const minPts = c.minPoints.map((p) => [fx(p.nozzle) + DODGE[ci], fy(p.ratio)]);
      const meanPts = c.meanPoints.map((p) => [fx(p.nozzle) + DODGE[ci], fy(p.ratio)]);
      const dim = state.sel && state.sel !== c.id;
      kids.push(svg("polyline", { points: minPts.map((p) => p.join(",")).join(" "),
        style: `stroke:${col};stroke-width:1.6;fill:none`, opacity: dim ? 0.25 : 1 }));
      kids.push(svg("polyline", { points: meanPts.map((p) => p.join(",")).join(" "),
        style: `stroke:${col};stroke-width:1.3;fill:none;stroke-dasharray:4 3`, opacity: dim ? 0.25 : 1 }));
      c.minPoints.forEach((p, i) => markers.push({ id: c.id, x: minPts[i][0], y: minPts[i][1], col, kind: "min", p, ci }));
      c.meanPoints.forEach((p, i) => markers.push({ id: c.id, x: meanPts[i][0], y: meanPts[i][1], col, kind: "mean", p, ci }));
    });

    // dedupe exact overlaps so the adaptive radius only counts real neighbors
    const seen = new Set();
    const unique = markers.filter((m) => {
      const k = `${m.x.toFixed(2)}|${m.y.toFixed(2)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const rad = L.adaptiveHitRadius(unique.map((m) => [m.x, m.y]));

    const markerEls = unique.map((m) => {
      const dim = state.sel && state.sel !== m.id;
      const same = markers.find((o) => o !== m && Math.hypot(o.x - m.x, o.y - m.y) < 1e-6);
      const label = `${m.id.replace(/_/g, " ")} ${m.kind === "min" ? "thinnest" : "mean"} wall, ` +
        `${fmt(m.p.ratio, 2)}x on ${m.p.nozzle} mm nozzle${same ? " (min equals mean)" : ""}`;
      const shape = m.kind === "min"
        ? svg("circle", { class: "pt-dot", cx: m.x, cy: m.y, r: 3.4, style: `fill:${m.col};stroke:var(--color-ink);stroke-width:1` })
        : svg("rect", { class: "pt-dot", x: m.x - 3, y: m.y - 3, width: 6, height: 6,
          style: `fill:var(--color-paper);stroke:${m.col};stroke-width:1.4` });
      const g = svg("g", { class: "lab-pt", tabindex: "0", role: "button", "aria-label": label,
        "aria-pressed": String(state.sel === m.id), opacity: dim ? 0.25 : 1 },
        svg("circle", { class: "lab-hit", cx: m.x, cy: m.y, r: rad, "pointer-events": "all" }), shape);
      const pick = () => onSelect && onSelect(m.id);
      g.addEventListener("click", pick);
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); }
      });
      return g;
    });
    kids.push(...markerEls);

    // legend in the empty top-right corner (curves run low there)
    data.cutters.forEach((c, ci) => {
      const lx = FX.w - FX.r - (3 - ci) * 108, ly = FX.t + 8;
      kids.push(svg("rect", { x: lx, y: ly - 7, width: 10, height: 10,
        style: `fill:var(${CUTTER_COLORS[ci % CUTTER_COLORS.length]});stroke:var(--color-ink);stroke-width:1` }));
      kids.push(svg("text", { x: lx + 14, y: ly + 1, class: "dimtext" }, c.label));
    });
    frontierSvg.replaceChildren(...kids);
  }

  /* ------------------------------------------------------------- bar chart */

  const BX = { l: 48, r: 14, t: 30, b: 40, w: 560, hgt: 320 };

  function renderBars() {
    const data = L.barSeries(model);
    const maxA = Math.max(...data.map((d) => d.lipArea)) * 1.12;
    const by = (v) => BX.t + (1 - v / maxA) * (BX.hgt - BX.t - BX.b);
    const kids = [];
    for (let g = 0; g <= 4; g++) {
      const v = (maxA / 4) * g;
      kids.push(svg("line", { class: "dim", x1: BX.l, x2: BX.w - BX.r, y1: by(v), y2: by(v) }));
      kids.push(svg("text", { x: BX.l - 6, y: by(v) + 3.5, "text-anchor": "end", class: "dimtext" }, `${Math.round(v)}`));
    }
    kids.push(svg("text", { x: BX.l - 38, y: BX.t - 20, class: "dimtext" }, "mm2"));
    const colW = (BX.w - BX.l - BX.r) / data.length;
    data.forEach((d, i) => {
      const cx = BX.l + colW * i + colW / 2;
      const barW = Math.min(46, colW / 4);
      const col = `var(${CUTTER_COLORS[i % CUTTER_COLORS.length]})`;
      const dim = state.sel && state.sel !== d.id;
      const g = svg("g", { opacity: dim ? 0.3 : 1 });
      g.append(svg("rect", { class: "lab-hit", x: BX.l + colW * i, y: BX.t - 24, width: colW,
        height: BX.hgt - BX.t - BX.b + 24, "pointer-events": "all" }));
      const lipY = by(d.lipArea), bladeY = by(d.bladeArea);
      g.append(svg("rect", { x: cx - barW - 3, y: lipY, width: barW, height: BX.hgt - BX.b - lipY,
        style: `fill:${col};stroke:var(--color-ink);stroke-width:1` }));
      g.append(svg("rect", { x: cx + 3, y: bladeY, width: barW, height: BX.hgt - BX.b - bladeY,
        style: `fill:${col};fill-opacity:0.35;stroke:var(--color-ink);stroke-width:1` }));
      g.append(svg("text", { x: cx - barW / 2 - 3, y: lipY - 5, "text-anchor": "middle", class: "dimtext" }, fmt(d.lipArea, 0)));
      g.append(svg("text", { x: cx + barW / 2 + 3, y: bladeY - 5, "text-anchor": "middle", class: "dimtext" }, fmt(d.bladeArea, 0)));
      g.append(svg("text", { x: cx, y: lipY - 20, "text-anchor": "middle", class: "dimtext",
        style: "font-weight:600" }, `${fmt(d.factor, 1)}x force`));
      g.append(svg("text", { x: cx, y: BX.hgt - BX.b + 16, "text-anchor": "middle", class: "dimtext" }, d.label));
      g.append(svg("text", { x: cx - barW / 2 - 3, y: BX.hgt - BX.b + 30, "text-anchor": "middle", class: "dimtext" }, "lip"));
      g.append(svg("text", { x: cx + barW / 2 + 3, y: BX.hgt - BX.b + 30, "text-anchor": "middle", class: "dimtext" }, "blade"));
      const pick = () => onSelect && onSelect(d.id);
      g.addEventListener("click", pick);
      g.setAttribute("class", "lab-bar-group");
      g.setAttribute("tabindex", "0");
      g.setAttribute("role", "button");
      g.setAttribute("aria-pressed", String(state.sel === d.id));
      g.setAttribute("aria-label", `${d.id.replace(/_/g, " ")}, lip ${fmt(d.lipArea, 0)} mm2, blade ${fmt(d.bladeArea, 0)} mm2, ${fmt(d.factor, 1)}x concentration`);
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); }
      });
      kids.push(g);
    });
    barsSvg.replaceChildren(...kids);
  }

  /* ------------------------------------------------------------- rerender */

  function renderAll() {
    renderControls();
    renderTable();
    renderFrontier();
    renderBars();
    digestEl.textContent = brief().digest;
    writeHash();
  }

  function applySel() {
    state.sel = state.sel || null;
    [...tbody.childNodes].forEach((tr) => {
      if (tr.nodeType === 1) tr.setAttribute("aria-selected", String(tr.getAttribute("data-id") === state.sel));
    });
    renderFrontier();
    renderBars();
    digestEl.textContent = brief().digest;
    writeHash();
  }

  nozzleBtns.forEach((b) => b.addEventListener("click", () => {
    state.nozzle = +b.getAttribute("data-nozzle");
    renderAll();
  }));
  filBtns.forEach((b) => b.addEventListener("click", () => {
    state.filament = b.getAttribute("data-fil");
    renderAll();
  }));

  /* ------------------------------------------------------------- actions */

  const download = (name, text, type) => {
    try {
      const blob = new Blob([text], { type });
      const url = URL.createObjectURL(blob);
      const a = h("a", { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* noop */ } }, 4000);
      toast(`Saved ${name}`);
    } catch {
      copy(text).catch(() => {});
    }
  };

  verifyBtn.addEventListener("click", () => {
    const ok = L.verifyProofDigest(model, state, brief().digest);
    statusEl.textContent = ok
      ? `Digest verified: sha256 ${brief().digest}`
      : "Digest mismatch: the recomputed proof does not match the stamped digest.";
    toast(ok ? "Digest verified" : "Digest mismatch");
  });

  tamperBtn.addEventListener("click", () => {
    const t = L.tamperDemo(model, state);
    statusEl.textContent = t.changed
      ? `One-unit tamper on ${t.field}: forged digest ${t.tampered.slice(0, 16)}... does not match the stamped ${t.original.slice(0, 16)}..., so the change is detected.`
      : "Tamper demo failed to change the digest.";
  });

  jsonBtn.addEventListener("click", () =>
    download("bakebuild-lab-proof.json", brief().stampedCanonical, "application/json"));
  csvBtn.addEventListener("click", () =>
    download("bakebuild-lab-proof.csv", brief().csv, "text/csv"));
  mdBtn.addEventListener("click", () =>
    download("bakebuild-lab-proof.md", brief().markdown, "text/markdown"));

  selftestBtn.addEventListener("click", () => {
    const r = L.runLabSelfTests(model);
    summaryEl.textContent = ` Lab self-tests: ${r.pass}/${r.total} pass.`;
    selftestOut.replaceChildren(...r.checks.map((c) =>
      h("li", {},
        h("span", { class: `badge ${c.pass ? "ok" : "flag"}`, text: c.pass ? "PASS" : "FAIL" }),
        h("span", { text: c.name + (c.error ? ` (${c.error})` : "") }))));
    statusEl.textContent = r.pass === r.total
      ? "All deterministic lab self-tests pass."
      : `${r.total - r.pass} lab self-test(s) failed.`;
  });

  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("hashchange", () => {
      try {
        const dec = L.decodeLabHash(globalThis.location.hash, { partIds });
        if (dec.ok) {
          const selChanged = dec.state.sel !== state.sel;
          state.nozzle = dec.state.nozzle;
          state.filament = dec.state.filament;
          if (selChanged && onSelect) onSelect(dec.state.sel);
          else state.sel = dec.state.sel;
          renderAll();
        }
      } catch { /* fail closed */ }
    });
  }

  renderAll();
  if (state.sel && onSelect) onSelect(state.sel);

  return {
    state,
    elements: { tbody, digestEl, statusEl, summaryEl, selftestOut, frontierSvg, barsSvg, verifyBtn, tamperBtn, selftestBtn, nozzleBtns, filBtns },
    setSelected(id) {
      state.sel = id || null;
      applySel();
    },
    refresh: renderAll,
  };
}
