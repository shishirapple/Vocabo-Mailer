// Theme: find and replace colours / fonts across the whole email (shell, every section,
// Outlook comments and native block props). Pure, string-based — so untouched bytes stay untouched.

import { toHex } from './style.js';
import { eachSection } from './segment.js';

const NAMES = 'white|black|red|green|blue|gray|grey|silver|yellow|orange|navy|teal|maroon|purple';
// a colour token: #hex (3/4/6/8), rgb()/rgba(), or a colour name right after a colour property / attribute
const COLOR_RE = new RegExp(String.raw`(?<![&\w-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z])|rgba?\(\s*\d+[\s,]+\d+[\s,]+\d+(?:[\s,/]+[\d.]+%?)?\s*\)|(?<=(?:color|background|bgcolor|fillcolor|strokecolor|border(?:-[a-z]+)*)\s*[:=]\s*["']?(?:[^;"'>]*\s)?)(?:${NAMES})\b`, 'gi');

/** Is position i inside a URL-ish attribute value (href, src…)? Then a "#abc" is a fragment, not a colour. */
function inUrlAttr(str, i) {
  const lo = Math.max(0, i - 2000);
  const chunk = str.slice(lo, i);
  const m = chunk.match(/\b(href|src|srcset|action|background|content|xmlns(?::\w+)?|url)\s*=\s*(["'])([^"']*)$/i);
  if (m && m[1].toLowerCase() !== 'background') return true;
  if (m && m[1].toLowerCase() === 'background' && /[/.]/.test(m[3])) return true;
  return /url\(\s*["']?[^)"']*$/i.test(chunk.slice(-300));
}

function roleAt(str, i) {
  const before = str.slice(Math.max(0, i - 60), i).toLowerCase();
  const m = before.match(/([a-z-]+)\s*[:=]\s*["']?[^;:="']*$/);
  const p = m ? m[1] : '';
  if (/background|bgcolor|fillcolor/.test(p)) return 'Background';
  if (/border|stroke|outline/.test(p)) return 'Border';
  if (/color/.test(p)) return 'Text';
  return 'Other';
}

/** All colour tokens in a string → [{ index, raw, key, role }] */
export function colorTokens(str) {
  const out = [];
  for (const m of String(str).matchAll(COLOR_RE)) {
    if (inUrlAttr(str, m.index)) continue;
    const key = toHex(m[0]);
    if (key) out.push({ index: m.index, raw: m[0], key, role: roleAt(str, m.index) });
  }
  return out;
}

/** Every string piece of a smart model, with a setter — the single place theme code touches the model. */
export function pieces(smart) {
  const list = [
    { get: () => smart.shell.before, set: (v) => { smart.shell.before = v; } },
    { get: () => smart.shell.after, set: (v) => { smart.shell.after = v; } },
  ];
  eachSection(smart.sections, (s) => {
    if (s.kind === 'imported') list.push({ get: () => s.html, set: (v) => { s.html = v; }, sec: s });
    if (s.kind === 'group') {
      list.push({ get: () => s.open, set: (v) => { s.open = v; }, sec: s });
      list.push({ get: () => s.close, set: (v) => { s.close = v; }, sec: s });
    }
  });
  return list;
}

/** Swatches sorted by use: [{ key, count, roles:[…] }] */
export function extractColors(smart) {
  const map = new Map();
  const add = (key, role) => {
    const e = map.get(key) || { key, count: 0, roles: new Set() };
    e.count++; e.roles.add(role);
    map.set(key, e);
  };
  for (const p of pieces(smart)) for (const t of colorTokens(p.get())) add(t.key, t.role);
  eachSection(smart.sections, (s) => {
    if (s.kind !== 'block') return;
    for (const [k, v] of Object.entries(s.block)) if (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v)) add(toHex(v), /bg|Bg|border/.test(k) ? 'Background' : 'Text');
  });
  return [...map.values()].map((e) => ({ ...e, roles: [...e.roles] })).sort((a, b) => b.count - a.count);
}

function swap(raw, newHex) {
  const nh = toHex(newHex);
  if (/^rgba\(/i.test(raw)) {
    const a = raw.match(/[\s,/]([\d.]+%?)\s*\)$/);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(nh.slice(i, i + 2), 16));
    return `rgba(${r},${g},${b},${a ? a[1] : 1})`;
  }
  if (/^rgb\(/i.test(raw)) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(nh.slice(i, i + 2), 16)); return `rgb(${r},${g},${b})`; }
  if (/^#[0-9a-f]{8}$/i.test(raw)) return nh + raw.slice(7);
  if (/^#[0-9a-f]{4}$/i.test(raw)) return nh + raw.slice(4) + raw.slice(4);
  return nh;
}

export function replaceColorIn(str, oldKey, newHex) {
  const toks = colorTokens(str).filter((t) => t.key === oldKey);
  let out = String(str);
  for (let i = toks.length - 1; i >= 0; i--) {
    const t = toks[i];
    out = out.slice(0, t.index) + swap(t.raw, newHex) + out.slice(t.index + t.raw.length);
  }
  return out;
}

/** Replace one colour everywhere. Returns the number of places changed. */
export function replaceColor(smart, oldKey, newHex) {
  let n = 0;
  for (const p of pieces(smart)) {
    const before = p.get();
    const after = replaceColorIn(before, oldKey, newHex);
    if (after !== before) { p.set(after); n++; if (p.sec) p.sec.dirty = true; }
  }
  eachSection(smart.sections, (s) => {
    if (s.kind !== 'block') return;
    for (const [k, v] of Object.entries(s.block)) if (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) && toHex(v) === oldKey) { s.block[k] = toHex(newHex); n++; }
  });
  for (const [k, v] of Object.entries(smart.settings || {})) if (typeof v === 'string' && /^#/.test(v) && toHex(v) === oldKey) { smart.settings[k] = toHex(newHex); n++; }
  return n;
}

// ---------- fonts ----------
const FONT_RE = /(font-family\s*:\s*)([^;"}]+?)(\s*(?:;|"|}|$))/gi;
const norm = (f) => f.replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

export function extractFonts(smart) {
  const map = new Map();
  for (const p of pieces(smart)) for (const m of p.get().matchAll(FONT_RE)) { const f = norm(m[2]); map.set(f, (map.get(f) || 0) + 1); }
  return [...map.entries()].map(([font, count]) => ({ font, count })).sort((a, b) => b.count - a.count);
}

export function replaceFont(smart, oldFont, newFont) {
  let n = 0;
  const safe = newFont.replace(/"/g, "'");
  for (const p of pieces(smart)) {
    const before = p.get();
    const after = before.replace(FONT_RE, (m, a, f, z) => (norm(f) === oldFont ? (n++, a + safe + z) : m));
    if (after !== before) { p.set(after); if (p.sec) p.sec.dirty = true; }
  }
  if (smart.settings && norm(smart.settings.font || '') === oldFont) smart.settings.font = safe;
  return n;
}

export const FONT_PRESETS = [
  ["Bangla-friendly (Noto Sans Bengali)", "'Noto Sans Bengali','Hind Siliguri',Arial,Helvetica,sans-serif"],
  ['Arial', 'Arial,Helvetica,sans-serif'],
  ['Helvetica', "'Helvetica Neue',Helvetica,Arial,sans-serif"],
  ['Georgia (serif)', "Georgia,'Times New Roman',serif"],
  ['Trebuchet', "'Trebuchet MS',Arial,sans-serif"],
  ['Verdana', 'Verdana,Geneva,sans-serif'],
];
