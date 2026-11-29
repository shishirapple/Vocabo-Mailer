// Smart Edit — what did the user click? (runs on the canvas DOM)
import { bgOf, elGetStyle, toHex } from './style.js';
import { hasButtonVml, vmlInfo } from './vml.js';

const BLOCK_TAGS = new Set(['TABLE', 'TBODY', 'TR', 'TD', 'TH', 'DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'CENTER', 'BLOCKQUOTE', 'IMG', 'HR', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER']);
const TEXT_HOSTS = new Set(['TD', 'TH', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DIV', 'LI', 'SPAN', 'CENTER', 'BLOCKQUOTE']);

const realBg = (el) => { const c = bgOf(el); return c && toHex(c) && !/transparent/i.test(c) ? c : null; };
const text = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();

function within(root, el) { return el && root && root.contains(el) ? el : null; }

/** Outlook button code that belongs to this <a> (same cell or up to 4 ancestors). */
export function vmlFor(a) {
  let n = a.parentElement;
  const href = a.getAttribute('href');
  for (let lvl = 0; n && lvl < 5; lvl++, n = n.parentElement) {
    const walker = a.ownerDocument.createTreeWalker(n, 128 /* comments */);
    const hits = [];
    for (let c = walker.nextNode(); c; c = walker.nextNode()) if (hasButtonVml(c.data)) hits.push(c);
    if (hits.length) return hits.find((c) => vmlInfo(c.data).href === href) || (hits.length === 1 ? hits[0] : null);
  }
  return null;
}

/** The coloured cell behind a button link (if any). */
export function buttonCell(a) {
  let n = a.parentElement;
  for (let lvl = 0; n && lvl < 3; lvl++, n = n.parentElement) {
    if (n.tagName === 'TD' || n.tagName === 'TH' || n.tagName === 'TABLE') {
      if (realBg(n) && text(n) === text(a)) return n;
      if (text(n) !== text(a)) return null;
    }
  }
  return null;
}

export function isButton(a) {
  if (!a || a.tagName !== 'A' || a.querySelector('img')) return false;
  const t = text(a);
  if (!t || t.length > 60) return false;
  if (realBg(a) || buttonCell(a)) return true;
  if (/\b(btn|button)/i.test(a.className || '')) return true;
  const disp = elGetStyle(a, 'display');
  if (/block/.test(disp || '') && elGetStyle(a, 'padding') != null) return true;
  return !!vmlFor(a);
}

/** Nearest element whose content is only text + inline tags. */
export function textBlock(target, root) {
  let n = target.nodeType === 1 ? target : target.parentElement;
  while (n && n !== root.parentElement) {
    if (TEXT_HOSTS.has(n.tagName) && !(n.tagName === 'SPAN' && n.parentElement && TEXT_HOSTS.has(n.parentElement.tagName) && onlyInline(n.parentElement))) {
      if (onlyInline(n) && text(n)) return within(root, n);
      if (BLOCK_TAGS.has(n.tagName)) return null;
    }
    n = n.parentElement;
  }
  return null;
}

function onlyInline(el) {
  for (const d of el.querySelectorAll('*')) if (BLOCK_TAGS.has(d.tagName)) return false;
  return true;
}

/** → { type: 'image'|'button'|'link'|'text'|'cell'|'section', el } */
export function detect(target, root) {
  if (!target || !root) return { type: 'section' };
  const img = within(root, target.closest('img'));
  if (img) return { type: 'image', el: img };
  const a = within(root, target.closest('a'));
  if (a && isButton(a)) return { type: 'button', el: a };
  if (!a) {
    const cell = within(root, target.closest('td,th'));
    if (cell) {
      const links = cell.querySelectorAll('a');
      if (links.length === 1 && isButton(links[0]) && text(cell) === text(links[0])) return { type: 'button', el: links[0] };
    }
  }
  if (a) return { type: 'link', el: a };
  const tb = textBlock(target, root);
  if (tb) return { type: 'text', el: tb };
  let n = target.nodeType === 1 ? target : target.parentElement;
  for (; n && root.contains(n); n = n.parentElement) {
    if ((n.tagName === 'TD' || n.tagName === 'DIV' || n.tagName === 'TABLE') && (realBg(n) || /border/i.test(n.getAttribute('style') || '')) && n !== root) return { type: 'cell', el: n };
    if (n === root) break;
  }
  return { type: 'section' };
}

/** Patterns Smart Convert understands → { kind, block } props (without id), or null. */
export function convertible(root, width = 600) {
  const imgs = [...root.querySelectorAll('img')];
  const t = text(root);
  const links = [...root.querySelectorAll('a')];
  if (imgs.length >= 2 && imgs.length <= 5 && t.length < 40 && imgs.every((i) => (+i.getAttribute('width') || i.naturalWidth || 99) <= 72)) {
    const props = {};
    imgs.forEach((img, i) => {
      const a = img.closest('a');
      props[`i${i + 1}src`] = img.getAttribute('src') || '';
      props[`i${i + 1}href`] = a ? a.getAttribute('href') || '' : '';
      props[`i${i + 1}alt`] = img.getAttribute('alt') || (a?.getAttribute('aria-label') || '').replace(/^https?:\/\/(www\.)?|mailto:/g, '').split(/[/.?]/)[0] || '';
    });
    for (let n = imgs.length + 1; n <= 5; n++) Object.assign(props, { [`i${n}src`]: '', [`i${n}href`]: '', [`i${n}alt`]: '' });
    props.size = Math.max(...imgs.map((i) => +i.getAttribute('width') || 28));
    props.align = 'center';
    return { kind: 'icons', label: `Icon row (${imgs.length} icons)`, props };
  }
  if (imgs.length === 1 && t.length < 20) {
    const img = imgs[0];
    const w = +img.getAttribute('width') || width;
    const a = img.closest('a');
    return { kind: 'image', label: 'Image', props: { src: img.getAttribute('src') || '', alt: img.getAttribute('alt') || '', link: a ? a.getAttribute('href') || '' : '', width: Math.min(100, Math.round((w / width) * 100)), px: 0, pt: 0, pb: 0 } };
  }
  const btns = links.filter(isButton);
  if (btns.length === 1 && !imgs.length && t === text(btns[0])) {
    const a = btns[0];
    const cell = buttonCell(a);
    const bg = toHex(realBg(a) || (cell && realBg(cell)) || '') || '';
    const color = toHex(elGetStyle(a, 'color') || '') || '#ffffff';
    const radius = parseInt(elGetStyle(cell || a, 'border-radius') || '8', 10) || 0;
    return { kind: 'button', label: 'Button', props: { text: text(a), url: a.getAttribute('href') || '', btnBg: bg, btnColor: color, radius, align: 'center' } };
  }
  return null;
}
