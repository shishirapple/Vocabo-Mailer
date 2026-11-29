// Smart Edit — tokenizer + light element tree with exact source offsets. Pure JS, no DOM.
//
// Conditional comments (<!--[if mso]>…<![endif]-->) are opaque comment tokens.
// Downlevel-revealed pairs (<!--[if !mso]><!--> … <!--<![endif]-->) are two comment
// tokens and the markup between them is parsed normally — exactly like a browser.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title', 'xmp']);
const ATTR_RE = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** → [{ type:'open'|'close'|'comment'|'doctype'|'text', name?, attrs?, start, end, selfClose? }] */
export function tokenize(html) {
  html = String(html ?? '');
  const out = [];
  const n = html.length;
  let i = 0;
  let textStart = 0;
  const flushText = (to) => { if (to > textStart) out.push({ type: 'text', start: textStart, end: to }); };
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    const c = html[lt + 1];
    if (html.startsWith('<!--', lt)) {
      const e = html.indexOf('-->', lt + 4);
      const end = e < 0 ? n : e + 3;
      flushText(lt);
      out.push({ type: 'comment', start: lt, end });
      i = textStart = end;
      continue;
    }
    if (c === '!' || c === '?') {
      const e = html.indexOf('>', lt);
      const end = e < 0 ? n : e + 1;
      flushText(lt);
      out.push({ type: 'doctype', start: lt, end });
      i = textStart = end;
      continue;
    }
    if (c === '/' && /[a-zA-Z]/.test(html[lt + 2] || '')) {
      const e = html.indexOf('>', lt);
      const end = e < 0 ? n : e + 1;
      flushText(lt);
      out.push({ type: 'close', name: html.slice(lt + 2, end - 1).trim().split(/\s/)[0].toLowerCase(), start: lt, end });
      i = textStart = end;
      continue;
    }
    if (/[a-zA-Z]/.test(c || '')) {
      // find the end of the tag, respecting quotes
      let j = lt + 1;
      let q = null;
      for (; j < n; j++) {
        const ch = html[j];
        if (q) { if (ch === q) q = null; }
        else if (ch === '"' || ch === "'") q = ch;
        else if (ch === '>') break;
      }
      const end = Math.min(n, j + 1);
      const inner = html.slice(lt + 1, end - 1);
      const name = inner.match(/^[^\s\/>]+/)[0].toLowerCase();
      const attrs = {};
      for (const a of inner.slice(name.length).matchAll(ATTR_RE)) {
        const k = a[1].toLowerCase();
        if (!(k in attrs)) attrs[k] = a[2] ?? a[3] ?? a[4] ?? '';
      }
      const selfClose = /\/\s*$/.test(inner) || VOID.has(name);
      flushText(lt);
      out.push({ type: 'open', name, attrs, start: lt, end, selfClose });
      i = textStart = end;
      if (RAW.has(name) && !selfClose) {
        const re = new RegExp(`</${name}\\s*>`, 'ig');
        re.lastIndex = end;
        const m = re.exec(html);
        const cEnd = m ? m.index : n;
        if (cEnd > end) out.push({ type: 'raw', start: end, end: cEnd });
        if (m) out.push({ type: 'close', name, start: m.index, end: m.index + m[0].length });
        i = textStart = m ? m.index + m[0].length : n;
      }
      continue;
    }
    i = lt + 1; // a lone '<' is text
  }
  flushText(n);
  return out;
}

// implied-end rules (enough for email HTML)
const CLOSES_ON_OPEN = {
  tr: ['td', 'th', 'tr'],
  td: ['td', 'th'],
  th: ['td', 'th'],
  tbody: ['td', 'th', 'tr', 'tbody', 'thead', 'tfoot'],
  thead: ['td', 'th', 'tr', 'tbody', 'thead', 'tfoot'],
  tfoot: ['td', 'th', 'tr', 'tbody', 'thead', 'tfoot'],
  li: ['li'],
  option: ['option'],
};
const TABLE_SCOPE = new Set(['table', 'tbody', 'thead', 'tfoot']);
const ROW_SCOPE = new Set(['tr', 'table']);
const P_CLOSERS = new Set(['p', 'div', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote', 'pre', 'center', 'hr']);

/**
 * Element tree. node = { tag, attrs, start, openEnd, end, children:[node], parent, text, imgs }
 * start/end are exact offsets of the element (end = after its close tag, or where it was implicitly closed).
 * text = visible text length inside, imgs = <img> count inside.
 */
export function parseTree(html, tokens = tokenize(html)) {
  const root = { tag: '#root', attrs: {}, start: 0, openEnd: 0, end: html.length, children: [], parent: null, text: 0, imgs: 0 };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const close = (node, at) => { node.end = at; };
  const popTo = (idx, at) => { while (stack.length > idx) close(stack.pop(), at); };
  for (const t of tokens) {
    if (t.type === 'open') {
      const autoClose = CLOSES_ON_OPEN[t.name];
      if (autoClose) {
        const scope = t.name === 'td' || t.name === 'th' ? ROW_SCOPE : TABLE_SCOPE;
        for (let k = stack.length - 1; k > 0; k--) {
          const tag = stack[k].tag;
          if (autoClose.includes(tag)) { popTo(k, t.start); break; }
          if (scope.has(tag) || tag === 'table') break;
        }
      }
      if (P_CLOSERS.has(t.name) && top().tag === 'p') close(stack.pop(), t.start);
      const node = { tag: t.name, attrs: t.attrs, start: t.start, openEnd: t.end, end: t.end, children: [], parent: top(), text: 0, imgs: 0 };
      top().children.push(node);
      if (t.name === 'img') for (const s of stack) s.imgs++;
      if (!t.selfClose) stack.push(node);
    } else if (t.type === 'close') {
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].tag === t.name) { popTo(k + 1, t.start); close(stack.pop(), t.end); break; }
        if (t.name !== 'table' && stack[k].tag === 'table') break; // don't close across a table
      }
    } else if (t.type === 'text') {
      const len = html.slice(t.start, t.end).replace(/&nbsp;|&#160;/g, ' ').replace(/&[#\w]+;/g, 'x').replace(/\s+/g, ' ').trim().length;
      if (len) for (const s of stack) s.text += len;
    }
  }
  popTo(1, html.length);
  return root;
}

export const elementChildren = (node) => node.children;
export function find(node, pred) {
  for (const c of node.children) {
    if (pred(c)) return c;
    const f = find(c, pred);
    if (f) return f;
  }
  return null;
}
export function walk(node, fn) {
  for (const c of node.children) { fn(c); walk(c, fn); }
}
