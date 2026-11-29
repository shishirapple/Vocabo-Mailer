// Smart Edit — import pipeline: HTML → { shell, sections } with a byte-exact round trip.
// Pure JS, no DOM.
//
// Model (see HANDOFF §12.3):
//   smart = { v, shell:{before, after}, container:{rowTag, width}, settings, sections:[S] }
//   S = { id, kind:'imported', html, label }
//     | { id, kind:'group', open, close, rowTag, label, children:[S] }   ← a big section split into its own rows
//     | { id, kind:'block', block }                                      ← native builder block
//
// Guarantee G1: assemble(importSmart(html).smart) === html, asserted here; on failure we fall back.

import { tokenize, parseTree } from './html.js';
import { assemble } from './assemble.js';

let seq = 0;
export const newId = (p = 's') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function widthPx(node) {
  const w = parseInt(node.attrs.width, 10);
  if (w && !/%/.test(node.attrs.width)) return w;
  const st = node.attrs.style || '';
  const m = st.match(/(?:^|;)\s*max-width\s*:\s*(\d+)px/i) || st.match(/(?:^|;)\s*width\s*:\s*(\d+)px/i);
  return m ? +m[1] : null;
}
const score = (n) => n.text + n.imgs * 50;

function findBody(tree) {
  const stack = [...tree.children];
  while (stack.length) {
    const n = stack.shift();
    if (n.tag === 'body') return n;
    if (n.tag === 'html') stack.unshift(...n.children);
  }
  return tree;
}

/** The element that holds the email's content (usually the 600px table). */
export function findContainer(tree) {
  const body = findBody(tree);
  const cands = [];
  const visit = (n) => {
    for (const c of n.children) {
      if ((c.tag === 'table' || c.tag === 'div' || c.tag === 'center') && c.tag !== 'center') {
        const w = widthPx(c);
        if (w && w >= 320 && w <= 800 && score(c) > 0) cands.push(c);
      }
      visit(c);
    }
  };
  visit(body);
  if (cands.length) {
    let best = cands[0];
    for (const c of cands) if (score(c) > score(best)) best = c; // ties keep the outermost (found first)
    // MJML-style: several 600px blocks side by side under one parent → the parent is the container
    const sibs = cands.filter((c) => c.parent === best.parent);
    if (sibs.length >= 2 && best.parent && best.parent !== tree) {
      const sum = sibs.reduce((n, c) => n + score(c), 0);
      if (sum >= score(best.parent) * 0.8) return best.parent;
    }
    return best;
  }
  // no width hint: deepest element holding ≥90% of the content with ≥2 children
  const total = score(body) || 1;
  let best = body;
  const deeper = (n) => {
    for (const c of n.children) if (score(c) >= total * 0.9) { if (c.children.length >= 2) best = c; deeper(c); }
  };
  deeper(body);
  return best;
}

const SKIP = new Set(['style', 'script', 'title', 'meta', 'link', 'head', 'colgroup', 'col', 'caption']);

/** Rows of a container: <tr>s for tables, element children otherwise. */
export function rowsOf(c) {
  if (c.tag === 'table') {
    const rows = [];
    for (const k of c.children) {
      if (k.tag === 'tr') rows.push(k);
      else if (k.tag === 'tbody' || k.tag === 'thead' || k.tag === 'tfoot') for (const r of k.children) if (r.tag === 'tr') rows.push(r);
    }
    return rows;
  }
  return c.children.filter((k) => !SKIP.has(k.tag));
}

const BLOCKISH = new Set(['table', 'div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'center', 'ul', 'ol', 'hr', 'section', 'article', 'header', 'footer', 'blockquote']);

/** A row whose single cell holds ≥2 block elements (builder output, hand-written emails) → that cell is the container. */
function cellContainer(row) {
  if (row.tag !== 'tr') return null;
  const cells = row.children.filter((k) => k.tag === 'td' || k.tag === 'th');
  if (cells.length !== 1) return null;
  const kids = cells[0].children.filter((k) => !SKIP.has(k.tag));
  return kids.length >= 2 && kids.every((k) => BLOCKISH.has(k.tag)) ? cells[0] : null;
}

/** If a row is just a wrapper around one table/div, return that inner element. */
function singleWrapper(row) {
  let cell = row;
  if (row.tag === 'tr') {
    const cells = row.children.filter((k) => k.tag === 'td' || k.tag === 'th');
    if (cells.length !== 1) return null;
    cell = cells[0];
  }
  const kids = cell.children.filter((k) => !SKIP.has(k.tag));
  if (kids.length === 1 && (kids[0].tag === 'table' || kids[0].tag === 'div' || kids[0].tag === 'center')) return kids[0];
  if (row.tag !== 'tr' && (row.tag === 'center')) return kids.length === 1 ? kids[0] : null;
  return null;
}

/** Descend through single wrappers until a level with ≥2 rows. */
export function sectionLevel(container, max = 10) {
  let c = container;
  let rows = rowsOf(c);
  for (let d = 0; d < max && rows.length === 1; d++) {
    const inner = singleWrapper(rows[0]) || cellContainer(rows[0]) || (rows[0].tag === 'table' || rows[0].tag === 'div' ? rows[0] : null);
    if (!inner || inner === c) break;
    c = inner;
    rows = rowsOf(c);
  }
  return { container: c, rows };
}

/** How native blocks are wrapped in a container: table → <tr><td>, cell → bare, div → <div>. */
export const rowTagOf = (c) => (c.tag === 'table' ? 'tr' : c.tag === 'td' || c.tag === 'th' ? 'raw' : 'div');

// ---------- balance ----------
const BAL_TAGS = new Set(['table', 'tbody', 'thead', 'tfoot', 'tr', 'td', 'th', 'div', 'center', 'a', 'span', 'p', 'font', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li']);
const OPTIONAL_END = new Set(['td', 'th', 'tr', 'tbody', 'thead', 'tfoot', 'li', 'p']);
export function isBalanced(str) {
  let ifs = 0;
  const depth = {};
  const count = (tokens, src, prefix) => {
    for (const t of tokens) {
      if (t.type === 'open' && !t.selfClose && BAL_TAGS.has(t.name)) depth[prefix + t.name] = (depth[prefix + t.name] || 0) + 1;
      else if (t.type === 'close' && BAL_TAGS.has(t.name)) depth[prefix + t.name] = (depth[prefix + t.name] || 0) - 1;
      else if (t.type === 'comment' && !prefix) {
        const c = src.slice(t.start, t.end);
        if (/^<!--\[if\b[^\]]*\]><!-->$/i.test(c)) ifs++;            // downlevel-revealed opener
        else if (/^<!--<!\[endif\]-->$/i.test(c)) ifs--;               // …and its closer
        else if (/^<!--\[if\b/i.test(c)) {                             // Outlook-only block: tags inside must balance too
          const inner = c.replace(/^<!--\[if[^\]]*\]>/i, '').replace(/<!\[endif\]-->$/i, '');
          count(tokenize(inner), inner, 'mso:');
        }
      }
    }
  };
  count(tokenize(str), str, '');
  if (ifs !== 0) return false;
  for (const [k, v] of Object.entries(depth)) if (v !== 0 && !(OPTIONAL_END.has(k.replace('mso:', '')) && v > 0)) return false;
  return true;
}

// ---------- labels ----------
export function guessLabel(str) {
  const noHead = str.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  const text = noHead.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&[#\w]+;/g, 'x').replace(/\s+/g, ' ').trim();
  const imgs = (noHead.match(/<img\b/gi) || []).length;
  const btn = /v:roundrect/i.test(str) || /<a\b[^>]*style="[^"]*(background|padding)[^"]*"/i.test(noHead) || /<td\b[^>]*bgcolor[^>]*>\s*<a\b/i.test(noHead);
  if (!text && !imgs) return 'Spacer';
  if (/unsubscribe|©|all rights reserved/i.test(text)) return 'Footer';
  if (imgs >= 2 && text.length < 40) return 'Icons';
  if (imgs === 1 && text.length < 20) return 'Image';
  if (btn && text.length < 60) return 'Button';
  if (!imgs) return 'Text';
  return 'Section';
}

// ---------- slicing ----------
/** Slice contiguous rows into sections (whitespace/comments between rows go to the next section). */
function sliceRows(html, rows, ctx, depth) {
  let secs = rows.map((r, i) => ({ start: i === 0 ? r.start : rows[i - 1].end, rowStart: r.start, end: r.end, row: r, merged: false }));
  // merge unbalanced sections forward
  for (let i = 0; i < secs.length;) {
    if (i < secs.length - 1 && !isBalanced(html.slice(secs[i].start, secs[i].end))) {
      secs[i].end = secs[i + 1].end;
      secs[i].merged = true;
      secs.splice(i + 1, 1);
    } else i++;
  }
  return secs.map((s) => toSection(html, s, ctx, depth));
}

function toSection(html, s, ctx, depth) {
  const str = html.slice(s.start, s.end);
  // split big single-row sections into a group of their own rows
  if (!s.merged && depth < 3 && score(s.row) >= ctx.total * 0.35) {
    const lvl = innerLevel(s.row);
    if (lvl && lvl.rows.length >= 2) {
      const first = lvl.rows[0].start;
      const last = lvl.rows[lvl.rows.length - 1].end;
      const open = html.slice(s.start, first);
      const close = html.slice(last, s.end);
      if (isBalancedPair(open, close)) {
        const children = sliceRows(html, lvl.rows, ctx, depth + 1);
        return { id: newId('g'), kind: 'group', open, close, rowTag: rowTagOf(lvl.container), label: 'Content', children };
      }
    }
  }
  return { id: newId(), kind: 'imported', html: str, label: guessLabel(str) };
}

function innerLevel(row) {
  const inner = (row.tag === 'table' || row.tag === 'div' || row.tag === 'center') ? row : singleWrapper(row) || cellContainer(row);
  if (!inner) return null;
  const lvl = sectionLevel(inner);
  return lvl.rows.length >= 2 ? lvl : null;
}

const isBalancedPair = (open, close) => isBalanced(open + close);

// ---------- settings for native blocks ----------
function mostCommon(list) {
  const m = new Map();
  for (const x of list) m.set(x, (m.get(x) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}
export function deriveSettings(html, width) {
  const fonts = [...html.matchAll(/font-family\s*:\s*([^;"}]+)/gi)].map((m) => m[1].replace(/&quot;/g, "'").trim()).filter(Boolean);
  const btnBgs = [
    ...[...html.matchAll(/fillcolor="(#[0-9a-f]{6})"/gi)].map((m) => m[1].toLowerCase()),
    ...[...html.matchAll(/<td\b[^>]*bgcolor="(#[0-9a-f]{6})"[^>]*>\s*<a\b/gi)].map((m) => m[1].toLowerCase()),
  ];
  const links = [...html.matchAll(/<a\b[^>]*style="[^"]*?(?:^|;|")\s*color\s*:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1].toLowerCase());
  const accent = mostCommon(btnBgs) || '#06703f';
  return {
    font: mostCommon(fonts) || "'Noto Sans Bengali','Hind Siliguri',Arial,Helvetica,sans-serif",
    accent,
    linkColor: mostCommon(links) || accent,
    width: width || 600,
    contentBg: '#ffffff',
  };
}

/**
 * Import any HTML email.
 * Returns { smart, level } — level 1 = sections found, 2 = one section (whole body), or null when it cannot be parsed (→ Custom HTML).
 */
export function importSmart(html) {
  html = String(html ?? '');
  try {
    const tree = parseTree(html);
    const ctx = { total: Math.max(1, score(findBody(tree))) };
    const found = findContainer(tree);
    const { container, rows } = sectionLevel(found);
    if (rows.length >= 2 || (rows.length === 1 && container !== tree)) {
      const sections = sliceRows(html, rows, ctx, 0);
      const smart = {
        v: 1,
        shell: { before: html.slice(0, rows[0].start), after: html.slice(rows[rows.length - 1].end) },
        container: { rowTag: rowTagOf(container), width: widthPx(container) || widthPx(found) || 600 },
        settings: deriveSettings(html, widthPx(found)),
        sections,
      };
      if (assemble(smart) === html) return { smart, level: 1 };
    }
    // L2: the whole body as one section
    const body = findBody(tree);
    const a = body === tree ? 0 : body.openEnd;
    const closeIdx = body === tree ? html.length : html.lastIndexOf('</body', body.end);
    const b = closeIdx > a ? closeIdx : html.length;
    const smart = {
      v: 1,
      shell: { before: html.slice(0, a), after: html.slice(b) },
      container: { rowTag: 'div', width: 600 },
      settings: deriveSettings(html, 600),
      sections: [{ id: newId(), kind: 'imported', html: html.slice(a, b), label: 'Email' }],
    };
    if (assemble(smart) === html) return { smart, level: 2 };
    return null;
  } catch (e) {
    console.warn('Smart import failed', e);
    return null;
  }
}

/** Walk every section (depth-first). fn(section, list, index, parentGroup) */
export function eachSection(sections, fn, parent = null) {
  sections.forEach((s, i) => {
    fn(s, sections, i, parent);
    if (s.kind === 'group') eachSection(s.children, fn, s);
  });
}

/** { section, list, index, parent } for an id. */
export function locate(smart, id) {
  let hit = null;
  eachSection(smart.sections, (s, list, index, parent) => { if (!hit && s.id === id) hit = { section: s, list, index, parent }; });
  return hit;
}
