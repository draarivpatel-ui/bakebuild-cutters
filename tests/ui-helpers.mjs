// Zero-dependency DOM shim and compliance helpers for the visualizer tests.
// The real assets/ui.js module is imported and executed against this shim.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

class ClassList {
  constructor(initial = '') { this.items = new Set(String(initial).split(/\s+/).filter(Boolean)); }
  add(c) { this.items.add(c); }
  remove(c) { this.items.delete(c); }
  contains(c) { return this.items.has(c); }
  toString() { return [...this.items].join(' '); }
}

class El {
  constructor(tag, doc, ns = null) {
    this.tagName = String(tag).toUpperCase();
    this.doc = doc;
    this.namespaceURI = ns;
    this.childNodes = [];
    this.attributes = {};
    this.listeners = {};
    this.classList = new ClassList();
    this.style = {};
    this.dataset = {};
    this._ownText = null;
    this.hidden = false;
    this.tabIndex = 0;
    this.nodeType = 1;
    this.parentNode = null;
    this.children = [];
  }
  get textContent() { return this._ownText ? this._ownText.textContent : ''; }
  set textContent(v) {
    const t = new TextNode(String(v));
    t.parentNode = this;
    const i = this._ownText ? this.childNodes.indexOf(this._ownText) : -1;
    if (i >= 0) this.childNodes[i] = t; else this.childNodes.unshift(t);
    this._ownText = t;
  }
  get className() { return this.classList.toString(); }
  set className(v) { this.classList = new ClassList(v); }
  append(...kids) {
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      const node = typeof kid === 'object' && kid.nodeType ? kid : new TextNode(String(kid));
      node.parentNode = this;
      this.childNodes.push(node);
      if (node.nodeType === 1) this.children.push(node);
    }
  }
  appendChild(k) { this.append(k); return k; }
  replaceChildren(...kids) { this.childNodes = []; this.children = []; this._ownText = null; this.append(...kids); }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
    if (k === 'class') this.className = String(v);
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v);
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; }
  hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k); }
  removeAttribute(k) { delete this.attributes[k]; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
  dispatch(type, event = {}) {
    const e = {
      type,
      preventDefault() { this.prevented = true; },
      stopPropagation() {},
      currentTarget: this,
      target: this,
      ...event
    };
    for (const fn of this.listeners[type] || []) fn(e);
    return e;
  }
  click() { return this.dispatch('click'); }
  focus() { this.doc.activeElement = this; }
  select() {}
  remove() { if (this.parentNode) this.parentNode.replaceChildren(...this.parentNode.childNodes.filter((n) => n !== this)); }
  querySelectorAll(sel) { return this.doc.querySelectorAll(sel, this); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  matches(sel) {
    if (sel.startsWith('#')) return this.attributes.id === sel.slice(1);
    if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
    return this.tagName === sel.toUpperCase();
  }
}

class TextNode {
  constructor(text) { this.textContent = text; this.nodeType = 3; this.parentNode = null; }
  get nodeValue() { return this.textContent; }
}

export function createDom() {
  const doc = {
    activeElement: null,
    created: [],
    createElement(tag) { const el = new El(tag, doc); doc.created.push(el); return el; },
    createElementNS(ns, tag) { const el = new El(tag, doc, ns); doc.created.push(el); return el; },
    createTextNode(t) { return new TextNode(t); },
    querySelector(sel, scope = null) { return doc.querySelectorAll(sel, scope)[0] || null; },
    querySelectorAll(sel, scope = null) {
      const pool = scope ? descendants(scope) : doc.created;
      if (sel.startsWith('#')) return pool.filter((el) => el.attributes.id === sel.slice(1));
      if (sel.startsWith('.')) return pool.filter((el) => el.classList.contains(sel.slice(1)));
      return pool.filter((el) => el.matches(sel));
    }
  };
  function descendants(node, out = []) {
    for (const child of node.childNodes) {
      if (child.nodeType === 1) { out.push(child); descendants(child, out); }
    }
    return out;
  }
  doc.body = new El('body', doc);
  return doc;
}

/** Install a shim into globalThis for the duration of fn, then restore. */
export async function withDom(fn) {
  const doc = createDom();
  const keys = ['document', 'navigator', 'getComputedStyle', 'requestAnimationFrame'];
  const saved = Object.fromEntries(keys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  globalThis.document = doc;
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#123456' });
  globalThis.requestAnimationFrame = (cb) => { cb(); return 1; };
  try {
    return await fn(doc);
  } finally {
    for (const [k, d] of Object.entries(saved)) {
      if (d === undefined) delete globalThis[k];
      else Object.defineProperty(globalThis, k, d);
    }
  }
}

/** Import the real ui.js with a cache-buster so globals rebind cleanly. */
export async function loadUi() {
  return import(`${pathToFileURL(path.join(ROOT, 'assets', 'ui.js')).href}?v=${Math.random()}`);
}

export function textContentDeep(el) {
  if (!el) return '';
  if (el.nodeType === 3) return el.textContent;
  return el.childNodes.map(textContentDeep).join('');
}

export function allTextFiles() {
  const out = [];
  const skipDirs = new Set(['.git', 'node_modules', '__pycache__', '.pytest_cache',
    '.mypy_cache', '.ruff_cache', '.venv', 'venv', 'dist', 'build', 'coverage']);
  const ext = new Set(['.md', '.html', '.js', '.mjs', '.json', '.txt', '.py', '.css', '.stl', '.step', '.svg']);
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.DS_Store') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!skipDirs.has(entry.name)) walk(full); continue; }
      if (!ext.has(path.extname(entry.name).toLowerCase())) continue;
      const bytes = fs.readFileSync(full);
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (text.includes('')) continue;
      } catch { continue; }
      out.push(full);
    }
  };
  walk(ROOT);
  return out;
}
