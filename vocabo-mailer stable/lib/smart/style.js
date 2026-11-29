// Inline-style string helpers. Pure.
//
// Never edit email styles through element.style (CSSOM): Chrome drops properties it
// doesn't know — mso-line-height-alt, mso-style-textfill-fill-color, … — which breaks
// Outlook. These helpers edit the style attribute TEXT and leave everything else as is.

const declRe = (prop) => new RegExp(`(^|;)(\\s*)(${prop.replace(/[-]/g, '\\-')})(\\s*:\\s*)([^;]*)`, 'gi');

export function getStyle(style, prop) {
  let v = null;
  for (const m of String(style || '').matchAll(declRe(prop))) v = m[5].trim();
  return v;
}

/** Set (or remove with value null/'') a declaration; replaces every occurrence of that property. */
export function setStyle(style, prop, value) {
  style = String(style || '');
  const re = declRe(prop);
  if (value == null || value === '') {
    const r = style.replace(re, (m, sep) => sep).replace(/;{2,}/g, ';').replace(/^\s*;\s*/, '');
    return /;\s*$/.test(style) ? r : r.replace(/;\s*$/, '');
  }
  let done = false;
  const out = style.replace(re, (m, sep, sp, p, colon) => {
    if (done) return sep; // drop duplicates
    done = true;
    return `${sep}${sp}${p}${colon}${value}`;
  }).replace(/;{2,}/g, ';');
  if (done) return /;\s*$/.test(style) ? out : out.replace(/;\s*$/, '');
  const base = out.trim();
  return base ? `${base.replace(/;?\s*$/, ';')}${prop}:${value}` : `${prop}:${value}`;
}

/** Element helpers (work on any object with get/setAttribute). */
export function elGetStyle(el, prop) { return getStyle(el.getAttribute('style'), prop); }
export function elSetStyle(el, prop, value) {
  const next = setStyle(el.getAttribute('style'), prop, value);
  if (next) el.setAttribute('style', next); else el.removeAttribute('style');
}

/** Colour of a "background" shorthand / background-color / bgcolor. */
export function bgOf(el) {
  if (!el?.getAttribute) return null;
  return elGetStyle(el, 'background-color') || colorIn(elGetStyle(el, 'background')) || el.getAttribute('bgcolor') || null;
}
export function colorIn(v) {
  if (!v) return null;
  const m = String(v).match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b(white|black|red|green|blue|transparent)\b/i);
  return m ? m[0] : null;
}

/** Set a background colour everywhere it's expressed on this element (bgcolor, background shorthand, background-color). */
export function elSetBg(el, color) {
  if (el.hasAttribute('bgcolor')) el.setAttribute('bgcolor', color);
  const bg = elGetStyle(el, 'background');
  const inShort = bg && colorIn(bg);
  if (inShort) elSetStyle(el, 'background', bg.replace(inShort, color));
  if (elGetStyle(el, 'background-color') != null || !inShort) elSetStyle(el, 'background-color', color);
}

/** "#abc" | "rgb(1,2,3)" | "white" → "#aabbcc" (lowercase) or null. */
const NAMED = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', gray: '#808080', grey: '#808080', silver: '#c0c0c0', yellow: '#ffff00', orange: '#ffa500', navy: '#000080', teal: '#008080', maroon: '#800000', purple: '#800080' };
export function toHex(c) {
  if (!c) return null;
  c = String(c).trim().toLowerCase();
  if (NAMED[c]) return NAMED[c];
  let m = c.match(/^#([0-9a-f]{3,4})$/);
  if (m) return '#' + m[1].slice(0, 3).split('').map((x) => x + x).join('');
  m = c.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/);
  if (m) return '#' + m[1];
  m = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  if (m) return '#' + [m[1], m[2], m[3]].map((x) => Math.min(255, +x).toString(16).padStart(2, '0')).join('');
  return null;
}

/** WCAG contrast ratio of two colours. */
export function contrast(a, b) {
  const L = (hex) => {
    const h = toHex(hex);
    if (!h) return 1;
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const x = L(a), y = L(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
