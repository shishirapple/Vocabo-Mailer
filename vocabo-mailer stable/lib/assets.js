// Image link fixer — pure functions (no DOM), so they can be unit-tested in Node.
//
// findImageRefs(html) finds every image reference in an email (img src, srcset,
// background="", <link rel=preload as=image>, VML v:image/v:fill, CSS url(...) in
// style="" and <style>), records the EXACT character position of each one and
// groups them into rows (one row per file). applyReplacements() later writes each
// row's new URL only at that row's recorded positions — rows can never mix.

export const DEFAULT_ASSET_BASE = 'https://email-template-assets.pages.dev/';

const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)(?:$|[?#])/i;
const SRC_TAGS = new Set(['img', 'image', 'v:image', 'v:fill', 'source', 'input']);
const TAG_RE = /<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR_RE = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
const CSS_URL_RE = /url\(\s*(&quot;|&#39;|&#34;|["'])?\s*([^"')]*?)\s*(?:&quot;|&#39;|&#34;|["'])?\s*\)/gi;

const decodeEntities = (s) => String(s)
  .replace(/&amp;/g, '&').replace(/&quot;|&#34;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** 'local' | 'online' | 'data' | null (ignore) */
export function classify(raw) {
  const v = decodeEntities(raw).trim();
  if (!v || /^\{\{/.test(v) || /^(cid:|#|mailto:|tel:|javascript:|about:)/i.test(v)) return null;
  if (/^data:image\//i.test(v)) return 'data';
  if (/^data:/i.test(v)) return null;
  if (/^(https?:)?\/\//i.test(v)) return 'online';
  return 'local';
}

/** "./Images\Hero%20Banner.PNG?v=2" → "images/hero banner.png" (used to group the same file). */
export function normalizeLocal(raw) {
  let v = safeDecode(decodeEntities(raw).trim()).replace(/\\/g, '/');
  v = v.replace(/^file:\/\/\/?/i, '').replace(/[?#].*$/, '');
  v = v.replace(/^[a-z]:\//i, (m) => m); // keep drive letters, handled by resolve fallback
  v = v.replace(/^(\.\/)+/, '');
  return v;
}

const dirname = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const basename = (p) => p.slice(p.lastIndexOf('/') + 1);

/** Folder part of a local ref, cleaned for building the online URL: "../images/a.png" → "images" */
export function folderOf(raw) {
  const n = normalizeLocal(raw);
  if (/^[a-z]:\//i.test(n) || n.startsWith('/')) {
    // absolute path on a computer: only the last folder name is meaningful
    const d = dirname(n);
    return d ? basename(d) : '';
  }
  return dirname(n).split('/').filter((s) => s && s !== '.' && s !== '..').join('/');
}

export function withSlash(base) {
  base = String(base || '').trim();
  return base && !base.endsWith('/') ? base + '/' : base;
}

/** What the "online URL" box starts with for a row. */
export function defaultUrl(base, row) {
  if (row.type === 'online') return row.value;
  base = withSlash(base || DEFAULT_ASSET_BASE);
  if (row.type === 'data') return base + 'images/';
  const f = folderOf(row.value);
  return base + (f ? f + '/' : '');
}

function pushRef(out, start, value, kind, tag) {
  if (out.seen.has(start)) return;
  const type = classify(value);
  if (!type) return;
  out.seen.add(start);
  out.list.push({ start, end: start + value.length, value, kind, tag, type });
}

/** Every image reference with its exact position. */
export function scanRefs(html) {
  html = String(html || '');
  const out = { list: [], seen: new Set(), tags: [] };
  for (const t of html.matchAll(TAG_RE)) {
    const tag = t[1].toLowerCase();
    const attrStr = t[2];
    const attrBase = t.index + 1 + t[1].length;
    const attrs = {};
    const pos = {};
    for (const a of attrStr.matchAll(ATTR_RE)) {
      const name = a[1].toLowerCase();
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      const quoted = a[2] !== undefined || a[3] !== undefined;
      const vStart = attrBase + a.index + a[0].length - value.length - (quoted ? 1 : 0);
      attrs[name] = value;
      pos[name] = vStart;
    }
    const info = { tag, width: attrs.width, height: attrs.height, alt: attrs.alt, style: attrs.style };
    const before = out.list.length;
    if ('src' in attrs && (SRC_TAGS.has(tag) || IMG_EXT.test(attrs.src))) pushRef(out, pos.src, attrs.src, 'src', info);
    if ('background' in attrs) pushRef(out, pos.background, attrs.background, 'background', info);
    if (tag === 'link' && 'href' in attrs && (/image/i.test(attrs.as || '') || IMG_EXT.test(attrs.href))) pushRef(out, pos.href, attrs.href, 'preload', info);
    for (const k of ['srcset', 'data-srcset']) {
      if (!(k in attrs)) continue;
      for (const c of attrs[k].matchAll(/([^\s,]+)(?:\s+[^,]*)?(?:,|$)/g)) pushRef(out, pos[k] + c.index + (c[0].length - c[0].trimStart().length), c[1], 'srcset', info);
    }
    if (out.list.length > before) out.tags.push(info);
  }
  for (const m of html.matchAll(CSS_URL_RE)) {
    const value = m[2];
    if (!value) continue;
    const start = m.index + m[0].indexOf(value, 4);
    pushRef(out, start, value, 'css', null);
  }
  return out.list.sort((a, b) => a.start - b.start);
}

function sizeOf(tag) {
  if (!tag) return '';
  let w = parseInt(tag.width, 10), h = parseInt(tag.height, 10);
  if (!w && tag.style) w = parseInt((tag.style.match(/(?:^|;)\s*width\s*:\s*(\d+)px/i) || [])[1], 10);
  if (!h && tag.style) h = parseInt((tag.style.match(/(?:^|;)\s*height\s*:\s*(\d+)px/i) || [])[1], 10);
  return w && h ? `${w}×${h}` : w ? `${w} wide` : '';
}

/**
 * Rows for the fixer table, in the order the images appear in the email.
 * row = { id, type, value, key, refs:[{start,end,kind}], kinds, size, alt, where }
 */
export function findImageRefs(html) {
  html = String(html || '');
  const refs = scanRefs(html);
  const bodyStart = Math.max(0, html.search(/<body[\s>]/i));
  const bodyEnd = html.search(/<\/body>/i) > 0 ? html.search(/<\/body>/i) : html.length;
  const rows = new Map();
  let dataN = 0;
  for (const r of refs) {
    const key = r.type === 'local' ? 'L:' + normalizeLocal(r.value).toLowerCase()
      : r.type === 'online' ? 'O:' + decodeEntities(r.value).trim()
        : 'D:' + r.value.length + ':' + r.value.slice(0, 80) + r.value.slice(-40);
    let row = rows.get(key);
    if (!row) {
      row = { id: 'r' + rows.size, type: r.type, value: decodeEntities(r.value).trim(), key, refs: [], kinds: new Set(), size: '', alt: '', firstBody: null };
      if (r.type === 'data') row.dataName = `embedded-image-${++dataN}.${(row.value.match(/^data:image\/([\w+]+)/i) || [])[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') || 'png'}`;
      rows.set(key, row);
    }
    row.refs.push({ start: r.start, end: r.end, kind: r.kind });
    row.kinds.add(r.kind);
    if (!row.size && r.tag) row.size = sizeOf(r.tag);
    if (!row.alt && r.tag?.alt) row.alt = decodeEntities(r.tag.alt);
    if (row.firstBody === null && r.start >= bodyStart && r.kind !== 'preload') row.firstBody = r.start;
  }
  const span = Math.max(1, bodyEnd - bodyStart);
  const list = [...rows.values()].map((row) => {
    const p = row.firstBody === null ? null : (row.firstBody - bodyStart) / span;
    return {
      ...row,
      kinds: [...row.kinds],
      where: p === null ? 'Head only' : p < 0.34 ? 'Top' : p < 0.67 ? 'Middle' : 'Bottom',
      order: row.firstBody ?? Infinity,
    };
  });
  return list.sort((a, b) => a.order - b.order || a.refs[0].start - b.refs[0].start);
}

/** Make a URL safe to drop into an attribute / css url(). */
export function cleanUrl(u) {
  return String(u || '').trim().replace(/ /g, '%20').replace(/"/g, '%22').replace(/'/g, '%27').replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));
}

/**
 * Write each row's URL only at that row's own positions.
 * items = [{ refs:[{start,end}], url }] — rows with no url (or unchanged) are skipped.
 */
export function applyReplacements(html, items) {
  html = String(html || '');
  const edits = [];
  for (const it of items) {
    if (!it.url) continue;
    const u = cleanUrl(it.url);
    for (const r of it.refs) edits.push({ start: r.start, end: r.end, url: u });
  }
  edits.sort((a, b) => b.start - a.start);
  let out = html;
  let last = Infinity;
  for (const e of edits) {
    if (e.end > last) throw new Error('Overlapping image positions — reload the HTML and try again.');
    out = out.slice(0, e.start) + e.url + out.slice(e.end);
    last = e.start;
  }
  return out;
}

/**
 * Canva footer tags our sender does not know:
 *  {{ update_preferences }} → {{unsubscribe}} (our real unsubscribe link)
 *  "View email in browser" link ({{ view_in_browser }}) → removed
 * {{ unsubscribe }} already works (filled in for every recipient at send time).
 */
export function fixCanvaTags(html) {
  let prefs = 0, viewIn = 0;
  let out = String(html || '').replace(/\{\{\s*(update_preferences|manage_preferences|preferences)\s*\}\}/gi, () => { prefs++; return '{{unsubscribe}}'; });
  out = out.replace(/<a\b[^>]*href\s*=\s*["']\s*\{\{\s*(view_in_browser|webversion|web_version)\s*\}\}\s*["'][^>]*>[\s\S]*?<\/a>/gi, () => { viewIn++; return ''; });
  out = out.replace(/\{\{\s*(view_in_browser|webversion|web_version)\s*\}\}/gi, () => { viewIn++; return '#'; });
  return { html: out, prefs, viewIn };
}

/** Local / embedded images still left (after replacing). */
export const leftovers = (html) => findImageRefs(html).filter((r) => r.type !== 'online');

/** Problems with a row's URL before replacing; returns null when fine. */
export function urlProblem(row, url) {
  url = String(url || '').trim();
  if (!url) return 'Add the online URL';
  if (/\/$/.test(url)) return 'Add the file name at the end of the URL';
  if (!/^https:\/\//i.test(url)) return /^http:\/\//i.test(url) ? 'Use https:// (not http://)' : 'The URL must start with https://';
  if (/^https:\/\/github\.com\/.+\/blob\//i.test(url)) return 'This is a GitHub page, not the image itself — use the pages.dev link';
  if (/\s/.test(url.replace(/ /g, ''))) return 'The URL contains line breaks';
  return null;
}

/** Find the local file for a ref. files: Map(lowercased relative path from the folder root → File-like) */
export function resolveLocal(raw, htmlDir, files) {
  const n = normalizeLocal(raw);
  const parts = (htmlDir ? htmlDir.replace(/\/$/, '') + '/' + n : n).split('/');
  const stack = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') stack.pop();
    else stack.push(p);
  }
  const exact = files.get(stack.join('/').toLowerCase());
  if (exact) return exact;
  // fall back to a unique file name match
  const name = basename(n).toLowerCase();
  const hits = [...files.entries()].filter(([k]) => basename(k) === name);
  return hits.length === 1 ? hits[0][1] : null;
}
