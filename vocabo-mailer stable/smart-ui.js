// Smart Edit — visual editing of ANY imported HTML email (HANDOFF §12).
//
// The email is shown in an iframe. Imported sections are exact slices of the original HTML;
// clicking edits the real elements in place and only that section is re-serialised (G2).
// Native builder blocks can be inserted anywhere. Selection boxes, toolbars and "+" buttons
// live in an overlay in the parent page, so editor markup never touches the email.

import { BLOCKS, COMMON_FIELDS, newBlock, renderBlock } from './lib/builder.js';
import { tokenize, parseTree } from './lib/smart/html.js';
import { assemble, wrapBlock, ensureBlockCss } from './lib/smart/assemble.js';
import { locate, eachSection, newId } from './lib/smart/segment.js';
import { detect, isButton, buttonCell, vmlFor, convertible } from './lib/smart/detect.js';
import { elGetStyle, elSetStyle, elSetBg, bgOf, toHex, contrast } from './lib/smart/style.js';
import { vmlInfo, vmlHref, vmlFill, vmlTextColor, vmlText, vmlRadius, msoWidth } from './lib/smart/vml.js';
import { extractColors, replaceColor, extractFonts, replaceFont, FONT_PRESETS } from './lib/smart/theme.js';
import { fieldHtml, wireFields, pickImage } from './ui/fields.js';
import { esc, icon, toast, confirmModal, promptModal, debounce } from './ui/kit.js';

const EDITOR_CSS = `
  a, a * { cursor: default !important; }
  [contenteditable="true"] { outline: none !important; cursor: text !important; caret-color: #06703f; }
  [contenteditable="true"] * { cursor: text !important; }
  ::selection { background: rgba(6,112,63,.22); }
`;
const DARK_CSS = 'html{filter:invert(1) hue-rotate(180deg);background:#fff}img{filter:invert(1) hue-rotate(180deg)}';
const TYPE_LABEL = { image: 'Image', button: 'Button', link: 'Link', text: 'Text', cell: 'Box', section: 'Section' };
const PALETTE_ORDER = ['Basic', 'Layout', 'Social', 'Marketing', 'Advanced'];

const strip = (root) => {
  const all = [root, ...root.querySelectorAll('*')];
  for (const n of all) {
    for (const a of [...n.attributes]) if (a.name.startsWith('data-vm-') || a.name === 'contenteditable' || a.name === 'spellcheck') n.removeAttribute(a.name);
  }
  return root;
};
const serialize = (el) => strip(el.cloneNode(true)).outerHTML;
const deepCopy = (s) => {
  const c = structuredClone(s);
  const re = (x) => { x.id = newId(x.kind === 'group' ? 'g' : 's'); if (x.kind === 'block') x.block.id = newId('b'); if (x.kind === 'group') x.children.forEach(re); };
  re(c);
  return c;
};
const hex6 = (c) => toHex(c) || '#ffffff';

export class SmartEditor {
  constructor(root, smart, { onChange, uploadImage, assetBase, previewVars } = {}) {
    this.root = root;
    this.smart = structuredClone(smart);
    this.onChange = onChange || (() => {});
    this.uploadImage = uploadImage || null;
    this.assetBase = (assetBase || 'https://email-template-assets.pages.dev/').replace(/\/?$/, '/');
    this.previewVars = previewVars || {};
    this.undo = [];
    this.redo = [];
    this.sel = null;         // { sid, type, el, path }
    this.panel = 'select';   // 'select' | 'theme'
    this.device = 'desktop';
    this.dark = false;
    this.parts = {};
    this.editing = null;
    this._typing = null;
    this.mount();
  }

  // ---------- public ----------
  getModel() { this.stopEdit(); return structuredClone(this.smart); }
  getHtml() { this.stopEdit(); return assemble(this.smart); }
  destroy() {
    document.removeEventListener('keydown', this._keys);
    window.removeEventListener('resize', this._relayout);
    this.ro?.disconnect();
    this.root.innerHTML = '';
  }

  // ---------- history ----------
  snapshot() {
    this.undo.push(JSON.stringify(this.smart));
    if (this.undo.length > 80) this.undo.shift();
    this.redo = [];
    this.updateHistory();
  }
  snapshotDebounced() {
    if (!this._typing) this.snapshot();
    clearTimeout(this._typing);
    this._typing = setTimeout(() => (this._typing = null), 900);
  }
  doUndo() { if (!this.undo.length) return; this.stopEdit(false); this.redo.push(JSON.stringify(this.smart)); this.smart = JSON.parse(this.undo.pop()); this.afterStructure(); }
  doRedo() { if (!this.redo.length) return; this.stopEdit(false); this.undo.push(JSON.stringify(this.smart)); this.smart = JSON.parse(this.redo.pop()); this.afterStructure(); }
  updateHistory() {
    const u = this.root.querySelector('[data-sm="undo"]'), r = this.root.querySelector('[data-sm="redo"]');
    if (u) u.disabled = !this.undo.length;
    if (r) r.disabled = !this.redo.length;
  }
  changed() { this.updateHistory(); this.onChange(); }
  afterStructure() { this.renderCanvas(); this.renderProps(); this.changed(); }

  // ---------- layout ----------
  mount() {
    const groups = {};
    for (const [type, def] of Object.entries(BLOCKS)) (groups[def.group] ||= []).push([type, def]);
    const order = [...PALETTE_ORDER, ...Object.keys(groups).filter((g) => !PALETTE_ORDER.includes(g))].filter((g) => groups[g]);
    this.root.innerHTML = `
      <div class="bld smart">
        <aside class="bld-panel bld-palette">
          <button class="btn sm smart-theme-btn" data-sm="theme">${icon('palette', 'sm')}Colours &amp; fonts</button>
          ${order.map((g) => `<div class="bld-group">${esc(g)}</div>
            <div class="bld-tiles">${groups[g].map(([t, d]) => `<div class="bld-tile" draggable="true" data-new="${t}" title="Drag between sections, or click to add after the selected section">${icon(d.icon)}<span>${esc(d.label)}</span></div>`).join('')}</div>`).join('')}
          <div class="bld-hint">Click anything in the email to edit it. Double-click text to type. Move the mouse to the edge between two sections and press <b>+</b> to add a block there — or drag one in.</div>
        </aside>
        <section class="bld-center">
          <div class="bld-toolbar">
            <div class="seg">
              <button data-dev="desktop" class="on">${icon('monitor', 'sm')}Desktop</button>
              <button data-dev="mobile">${icon('phone', 'sm')}Mobile</button>
            </div>
            <button class="btn sm ghost" data-sm="dark" title="Approximate Gmail dark mode">${icon('moon', 'sm')}Dark</button>
            <span class="spacer"></span>
            <span class="xs muted" id="sm-count"></span>
            <button class="icon-btn" data-sm="undo" title="Undo (Ctrl+Z)">${icon('undo')}</button>
            <button class="icon-btn" data-sm="redo" title="Redo (Ctrl+Y)">${icon('redo')}</button>
          </div>
          <div class="smart-stage">
            <div class="smart-wrap">
              <iframe class="smart-frame" title="Email canvas"></iframe>
              <div class="smart-ov">
                <div class="ov-box ov-hover" hidden></div>
                <div class="ov-box ov-sec" hidden><span class="ov-chip"></span>
                  <div class="ov-tools">
                    <button data-st="up" title="Move up">${icon('arrowUp', 'sm')}</button>
                    <button data-st="down" title="Move down">${icon('arrowDown', 'sm')}</button>
                    <button data-st="dup" title="Duplicate (Ctrl+D)">${icon('copy', 'sm')}</button>
                    <button data-st="parent" title="Select the group this section is in">${icon('cornerUp', 'sm')}</button>
                    <button data-st="del" class="danger" title="Delete section">${icon('trash', 'sm')}</button>
                  </div></div>
                <div class="ov-box ov-el" hidden><span class="ov-chip"></span></div>
                <button class="ov-plus" data-plus="before" hidden title="Add a block here">${icon('plus', 'sm')}</button>
                <button class="ov-plus" data-plus="after" hidden title="Add a block here">${icon('plus', 'sm')}</button>
                <div class="ov-drop" hidden></div>
                <div class="ov-text" hidden>
                  <button data-tx="bold" title="Bold">${icon('bold', 'sm')}</button>
                  <button data-tx="italic" title="Italic">${icon('italic', 'sm')}</button>
                  <button data-tx="underline" title="Underline">${icon('underline', 'sm')}</button>
                  <button data-tx="link" title="Link">${icon('link', 'sm')}</button>
                  <label class="ov-color" title="Text colour">${icon('type', 'sm')}<input type="color" data-tx="color"></label>
                  <select data-tx="size" title="Text size"><option value="">Size</option>${[12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36, 44].map((s) => `<option value="${s}">${s}px</option>`).join('')}</select>
                  <button data-tx="var" title="Insert a personal field like {{name}}">${icon('braces', 'sm')}</button>
                  <button data-tx="clear" title="Clear formatting">${icon('eraser', 'sm')}</button>
                  <button data-tx="done" class="done" title="Done (Esc)">${icon('check', 'sm')}Done</button>
                </div>
              </div>
            </div>
          </div>
        </section>
        <aside class="bld-panel bld-props"></aside>
      </div>`;
    this.frame = this.root.querySelector('.smart-frame');
    this.wrap = this.root.querySelector('.smart-wrap');
    this.ov = this.root.querySelector('.smart-ov');
    this.props = this.root.querySelector('.bld-props');
    this.q = (s) => this.root.querySelector(s);

    this.root.querySelectorAll('[data-new]').forEach((el) => {
      el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/vm-new', el.dataset.new); e.dataTransfer.effectAllowed = 'copy'; });
      el.addEventListener('click', () => this.insertAt(el.dataset.new, this.defaultInsertPoint()));
    });
    this.root.querySelectorAll('[data-dev]').forEach((b) => b.addEventListener('click', () => this.setDevice(b.dataset.dev)));
    this.q('[data-sm="dark"]').onclick = (e) => {
      this.dark = !this.dark;
      e.currentTarget.classList.toggle('primary', this.dark); e.currentTarget.classList.toggle('ghost', !this.dark);
      this.renderCanvas();
    };
    this.q('[data-sm="undo"]').onclick = () => this.doUndo();
    this.q('[data-sm="redo"]').onclick = () => this.doRedo();
    this.q('[data-sm="theme"]').onclick = () => { this.stopEdit(); this.select(null); this.panel = 'theme'; this.renderProps(); };
    this.ov.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', () => this.sectionAction(b.dataset.st)));
    this.ov.querySelectorAll('[data-plus]').forEach((b) => b.addEventListener('click', () => this.openInsertMenu(b)));
    this.wireTextToolbar();

    this._keys = (e) => this.onKey(e, false);
    document.addEventListener('keydown', this._keys);
    this._relayout = debounce(() => this.layoutOverlay(), 60);
    window.addEventListener('resize', this._relayout);

    this.renderCanvas();
    this.renderProps();
    this.updateHistory();
  }

  setDevice(d) {
    this.device = d;
    this.root.querySelectorAll('[data-dev]').forEach((b) => b.classList.toggle('on', b.dataset.dev === d));
    this.wrap.classList.toggle('mobile', d === 'mobile');
    setTimeout(() => { this.fitHeight(); this.layoutOverlay(); }, 50);
  }

  // ---------- canvas ----------
  canvasHtml() {
    this.parts = {};
    const html = assemble(this.smart, (s, rowTag) => {
      if (s.kind === 'block') return wrapBlock(renderBlock(s.block, this.smart.settings), rowTag, ` data-vm-p="${s.id}:0"`);
      if (s.kind === 'imported') return this.markLeaf(s);
      if (s.kind === 'group') {
        const t = tokenize(s.open).find((x) => x.type === 'open');
        if (!t) return null;
        const at = s.open[t.end - 2] === '/' ? t.end - 2 : t.end - 1;
        const open = s.open.slice(0, at) + ` data-vm-g="${s.id}"` + s.open.slice(at);
        return open + s.children.map((c) => this.renderChild(c, s.rowTag)).join('') + s.close;
      }
      return null;
    });
    let out = html
      .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
      .replace(/(<[a-z][^>]*?)\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '$1')
      .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');
    const css = `<style id="vm-editor-css">${EDITOR_CSS}${this.dark ? DARK_CSS : ''}</style>`;
    const h = out.search(/<\/head>/i);
    return h >= 0 ? out.slice(0, h) + css + out.slice(h) : css + out;
  }

  renderChild(c, rowTag) {
    if (c.kind === 'block') return wrapBlock(renderBlock(c.block, this.smart.settings), rowTag, ` data-vm-p="${c.id}:0"`);
    if (c.kind === 'imported') return this.markLeaf(c);
    const t = tokenize(c.open).find((x) => x.type === 'open');
    const at = t ? (c.open[t.end - 2] === '/' ? t.end - 2 : t.end - 1) : 0;
    const open = t ? c.open.slice(0, at) + ` data-vm-g="${c.id}"` + c.open.slice(at) : c.open;
    return open + c.children.map((x) => this.renderChild(x, c.rowTag)).join('') + c.close;
  }

  /** Put data-vm-p on every top-level element of a leaf, remembering the text between them. */
  markLeaf(s) {
    const html = s.html;
    const tree = parseTree(html);
    const parts = [];
    let out = '';
    let prev = 0;
    tree.children.forEach((node, k) => {
      if (node.start > prev) parts.push({ str: html.slice(prev, node.start) });
      parts.push({ k, orig: html.slice(node.start, node.end) });
      const tagEnd = node.openEnd;
      const at = html[tagEnd - 2] === '/' ? tagEnd - 2 : tagEnd - 1;
      out += html.slice(prev, at) + ` data-vm-p="${s.id}:${k}"` + html.slice(at, node.end);
      prev = node.end;
    });
    if (prev < html.length) { parts.push({ str: html.slice(prev) }); out += html.slice(prev); }
    this.parts[s.id] = parts;
    return out;
  }

  renderCanvas() {
    const keep = this.sel ? { sid: this.sel.sid, path: this.sel.path, type: this.sel.type } : null;
    this.hideOverlay();
    this.frame.onload = () => {
      this.doc = this.frame.contentDocument;
      this.win = this.frame.contentWindow;
      this.attachCanvas();
      this.fitHeight();
      if (keep) this.restoreSelection(keep);
      this.layoutOverlay();
      this.updateCount();
    };
    this.frame.srcdoc = this.canvasHtml();
  }

  fitHeight() {
    if (!this.doc?.documentElement) return;
    const h = Math.max(this.doc.documentElement.scrollHeight, this.doc.body?.scrollHeight || 0, 400);
    if (Math.abs(this.frame.offsetHeight - h) > 1) this.frame.style.height = h + 'px';
  }

  updateCount() {
    let n = 0;
    eachSection(this.smart.sections, (s) => { if (s.kind !== 'group') n++; });
    const el = this.q('#sm-count');
    if (el) el.textContent = `${n} section${n === 1 ? '' : 's'}`;
  }

  attachCanvas() {
    const d = this.doc;
    try { this.ro?.disconnect(); this.ro = new this.win.ResizeObserver(() => { this.fitHeight(); this.layoutOverlay(); }); this.ro.observe(d.documentElement); } catch { /* ignore */ }
    d.addEventListener('click', (e) => {
      if (e.target.closest('a')) e.preventDefault();
      if (this.editing && this.editing.contains(e.target)) return;
      this.stopEdit();
      this.pick(e.target);
    }, true);
    d.addEventListener('dblclick', (e) => {
      e.preventDefault();
      const sel = this.sel;
      if (sel && (sel.type === 'text' || sel.type === 'link' || sel.type === 'button') ) {
        const host = sel.type === 'text' ? sel.el : sel.type === 'button' ? sel.el : this.textHostOf(sel.el);
        if (host) this.startEdit(host, e);
      }
    });
    d.addEventListener('mousemove', (e) => this.hover(e.target, e.clientY));
    d.addEventListener('mouseleave', () => { this.q('.ov-hover').hidden = true; });
    d.addEventListener('keydown', (e) => this.onKey(e, true));
    d.addEventListener('submit', (e) => e.preventDefault(), true);
    // drag a palette tile into the email
    d.addEventListener('dragover', (e) => {
      if (![...(e.dataTransfer?.types || [])].includes('text/vm-new')) return;
      e.preventDefault();
      const pt = this.dropPoint(e.target, e.clientY);
      const line = this.q('.ov-drop');
      if (!pt) { line.hidden = true; return; }
      line.hidden = false;
      line.style.top = pt.y - 2 + 'px';
      line.style.left = pt.x + 'px';
      line.style.width = pt.w + 'px';
    });
    d.addEventListener('dragleave', () => { this.q('.ov-drop').hidden = true; });
    d.addEventListener('drop', (e) => {
      const type = e.dataTransfer.getData('text/vm-new');
      this.q('.ov-drop').hidden = true;
      if (!type) return;
      e.preventDefault();
      const pt = this.dropPoint(e.target, e.clientY);
      this.insertAt(type, pt ? pt.at : this.defaultInsertPoint());
    });
  }

  // ---------- section geometry ----------
  sectionEls(sid) {
    if (!this.doc) return [];
    const loc = locate(this.smart, sid);
    if (!loc) return [];
    if (loc.section.kind === 'group') return [...this.doc.querySelectorAll(`[data-vm-g="${sid}"]`)];
    return [...this.doc.querySelectorAll(`[data-vm-p^="${sid}:"]`)];
  }
  rectOf(els) {
    let r = null;
    for (const el of els) {
      const b = el.getBoundingClientRect();
      if (!b.width && !b.height) continue;
      r = r ? { left: Math.min(r.left, b.left), top: Math.min(r.top, b.top), right: Math.max(r.right, b.right), bottom: Math.max(r.bottom, b.bottom) } : { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    }
    return r;
  }
  sidOf(node) {
    const p = node?.closest?.('[data-vm-p]');
    return p ? p.getAttribute('data-vm-p').split(':')[0] : null;
  }
  partRoot(node) { return node?.closest?.('[data-vm-p]') || null; }

  // ---------- selection ----------
  pick(target) {
    const sid = this.sidOf(target);
    if (!sid) { this.select(null); return; }
    const loc = locate(this.smart, sid);
    if (!loc) return;
    this.panel = 'select';
    if (loc.section.kind === 'block') return this.select({ sid, type: 'section' });
    const root = this.partRoot(target);
    const hit = detect(target, root);
    if (hit.type === 'section') return this.select({ sid, type: 'section' });
    this.select({ sid, type: hit.type, el: hit.el });
  }

  select(sel) {
    if (sel?.el) sel.path = this.pathOf(sel.el);
    this.sel = sel;
    if (sel) this.panel = 'select';
    this.layoutOverlay();
    this.renderProps();
  }

  pathOf(el) {
    const path = [];
    let n = el;
    while (n && !n.hasAttribute?.('data-vm-p')) { path.unshift([...n.parentElement.children].indexOf(n)); n = n.parentElement; }
    return n ? { part: n.getAttribute('data-vm-p'), idx: path } : null;
  }
  fromPath(p) {
    if (!p || !this.doc) return null;
    let n = this.doc.querySelector(`[data-vm-p="${p.part}"]`);
    for (const i of p.idx) { n = n?.children[i]; }
    return n || null;
  }
  restoreSelection(keep) {
    if (!locate(this.smart, keep.sid)) { this.sel = null; return; }
    if (keep.type === 'section' || !keep.path) { this.sel = { sid: keep.sid, type: 'section' }; return; }
    const el = this.fromPath(keep.path);
    this.sel = el ? { sid: keep.sid, type: keep.type, el, path: keep.path } : { sid: keep.sid, type: 'section' };
  }

  hover(target, y) {
    if (!this.doc) return;
    this._hoverY = y;
    if (this._hoverRaf) return;
    this._hoverRaf = requestAnimationFrame(() => {
      this._hoverRaf = null;
      const box = this.q('.ov-hover');
      const sid = this.sidOf(target);
      if (!sid || this.editing) { box.hidden = true; this.showPlus(null); return; }
      const loc = locate(this.smart, sid);
      let r;
      if (loc?.section.kind === 'block') r = this.rectOf(this.sectionEls(sid));
      else {
        const hit = detect(target, this.partRoot(target));
        r = hit.el ? hit.el.getBoundingClientRect() : this.rectOf(this.sectionEls(sid));
      }
      if (r) this.place(box, r); else box.hidden = true;
      this.showPlus(sid, this._hoverY);
    });
  }

  /** "+" appears only near a section's top or bottom edge, so it never covers what you want to click. */
  showPlus(sid, y) {
    const [b, a] = this.ov.querySelectorAll('[data-plus]');
    if (!sid) { b.hidden = a.hidden = true; return; }
    const r = this.rectOf(this.sectionEls(sid));
    if (!r) return;
    const edge = Math.min(14, (r.bottom - r.top) / 3);
    const nearTop = y != null && y - r.top <= edge;
    const nearBottom = y != null && r.bottom - y <= edge;
    if (!nearTop && !nearBottom) { if (!b.matches(':hover') && !a.matches(':hover')) b.hidden = a.hidden = true; return; }
    const mid = (r.left + r.right) / 2 - 13;
    b.style.left = a.style.left = mid + 'px';
    b.style.top = r.top - 13 + 'px';
    a.style.top = r.bottom - 13 + 'px';
    b.dataset.sid = a.dataset.sid = sid;
    b.hidden = !nearTop;
    a.hidden = !nearBottom;
  }

  place(box, r) {
    box.hidden = false;
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    box.style.width = Math.max(4, r.right - r.left) + 'px';
    box.style.height = Math.max(4, r.bottom - r.top) + 'px';
  }

  hideOverlay() {
    this.ov.querySelectorAll('.ov-box, .ov-plus, .ov-drop, .ov-text').forEach((n) => { n.hidden = true; });
  }

  layoutOverlay() {
    if (!this.doc) return;
    const secBox = this.q('.ov-sec');
    const elBox = this.q('.ov-el');
    const s = this.sel;
    if (!s) { secBox.hidden = elBox.hidden = true; this.q('.ov-text').hidden = !this.editing; return; }
    const loc = locate(this.smart, s.sid);
    if (!loc) { this.sel = null; secBox.hidden = elBox.hidden = true; return; }
    const r = this.rectOf(this.sectionEls(s.sid));
    if (r) {
      this.place(secBox, r);
      secBox.querySelector('.ov-chip').textContent = this.labelOf(loc.section);
      secBox.querySelector('[data-st="parent"]').hidden = !loc.parent;
      secBox.querySelector('[data-st="up"]').disabled = loc.index === 0;
      secBox.querySelector('[data-st="down"]').disabled = loc.index === loc.list.length - 1;
      secBox.classList.toggle('dim', s.type !== 'section');
    } else secBox.hidden = true;
    if (s.el && s.el.isConnected) {
      this.place(elBox, s.el.getBoundingClientRect());
      elBox.querySelector('.ov-chip').textContent = TYPE_LABEL[s.type] || '';
    } else elBox.hidden = true;
    if (this.editing) this.placeTextToolbar();
  }

  labelOf(sec) {
    if (sec.kind === 'block') return BLOCKS[sec.block.type]?.label || 'Block';
    if (sec.kind === 'group') return `${sec.label || 'Group'} · ${sec.children.length} sections`;
    return sec.label || 'Section';
  }

  // ---------- section operations ----------
  defaultInsertPoint() {
    const s = this.sel && locate(this.smart, this.sel.sid);
    if (s) return { list: s.list, index: s.index + 1, rowTag: s.parent ? s.parent.rowTag : this.smart.container.rowTag };
    return { list: this.smart.sections, index: this.smart.sections.length, rowTag: this.smart.container.rowTag };
  }

  dropPoint(target, y) {
    const sid = this.sidOf(target) || this.nearestSection(y);
    if (!sid) return null;
    const loc = locate(this.smart, sid);
    const r = this.rectOf(this.sectionEls(sid));
    if (!loc || !r) return null;
    const after = y > (r.top + r.bottom) / 2;
    return { at: { list: loc.list, index: loc.index + (after ? 1 : 0) }, y: after ? r.bottom : r.top, x: r.left, w: r.right - r.left };
  }
  nearestSection(y) {
    let best = null, bd = Infinity;
    eachSection(this.smart.sections, (s) => {
      if (s.kind === 'group') return;
      const r = this.rectOf(this.sectionEls(s.id));
      if (!r) return;
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < bd) { bd = d; best = s.id; }
    });
    return best;
  }

  openInsertMenu(btn) {
    const loc = locate(this.smart, btn.dataset.sid);
    if (!loc) return;
    const at = { list: loc.list, index: loc.index + (btn.dataset.plus === 'after' ? 1 : 0) };
    this.closeMenu();
    const m = document.createElement('div');
    m.className = 'menu smart-insert';
    m.innerHTML = `<div class="xs muted" style="padding:6px 10px 4px">Add a block ${btn.dataset.plus === 'after' ? 'below' : 'above'}</div>` +
      Object.entries(BLOCKS).map(([t, d]) => `<button class="menu-item" data-ins="${t}">${icon(d.icon, 'sm')}${esc(d.label)}</button>`).join('');
    document.body.append(m);
    const br = btn.getBoundingClientRect();
    m.style.position = 'fixed';
    m.style.left = Math.min(window.innerWidth - 230, br.left - 90) + 'px';
    m.style.top = Math.min(window.innerHeight - 20 - Math.min(m.offsetHeight, 420), br.bottom + 6) + 'px';
    m.style.maxHeight = '420px';
    m.style.overflow = 'auto';
    m.addEventListener('click', (e) => { const b = e.target.closest('[data-ins]'); if (b) { this.closeMenu(); this.insertAt(b.dataset.ins, at); } });
    this._menu = m;
    setTimeout(() => { this._menuClose = (e) => { if (!m.contains(e.target)) this.closeMenu(); }; document.addEventListener('mousedown', this._menuClose); }, 0);
  }
  closeMenu() {
    this._menu?.remove(); this._menu = null;
    if (this._menuClose) document.removeEventListener('mousedown', this._menuClose);
  }

  insertAt(type, at) {
    if (!BLOCKS[type]) return;
    this.stopEdit();
    this.snapshot();
    const overrides = {};
    if (type === 'icons') {
      overrides.i1src = this.assetBase + 'icons/envelope-icon.png';
      overrides.i2src = this.assetBase + 'icons/whatsapp-icon.png';
      overrides.i3src = this.assetBase + 'icons/facebook-icon.png';
    }
    const block = newBlock(type, overrides);
    const sec = { id: newId(), kind: 'block', block };
    ensureBlockCss(this.smart);
    at.list.splice(at.index, 0, sec);
    this.sel = { sid: sec.id, type: 'section' };
    this.panel = 'select';
    this.afterStructure();
    toast(`${BLOCKS[type].label} added — edit it on the right`, 'ok');
  }

  sectionAction(act) {
    const s = this.sel && locate(this.smart, this.sel.sid);
    if (!s) return;
    this.stopEdit();
    if (act === 'parent') { if (s.parent) this.select({ sid: s.parent.id, type: 'section' }); return; }
    this.snapshot();
    if (act === 'up' && s.index > 0) { s.list.splice(s.index - 1, 0, s.list.splice(s.index, 1)[0]); }
    else if (act === 'down' && s.index < s.list.length - 1) { s.list.splice(s.index + 1, 0, s.list.splice(s.index, 1)[0]); }
    else if (act === 'dup') { const c = deepCopy(s.section); s.list.splice(s.index + 1, 0, c); this.sel = { sid: c.id, type: 'section' }; }
    else if (act === 'del') {
      s.list.splice(s.index, 1);
      const next = s.list[s.index] || s.list[s.index - 1];
      this.sel = next ? { sid: next.id, type: 'section' } : (s.parent ? { sid: s.parent.id, type: 'section' } : null);
    } else { this.undo.pop(); this.updateHistory(); return; }
    if (act !== 'dup' && act !== 'del') this.sel = { sid: s.section.id, type: 'section' };
    this.afterStructure();
  }

  // ---------- committing element edits ----------
  /** Re-serialise one imported section from the live canvas (only that section changes — G2). */
  commit(sid) {
    const loc = locate(this.smart, sid);
    const parts = this.parts[sid];
    if (!loc || loc.section.kind !== 'imported' || !parts) return;
    let html = '';
    for (const p of parts) {
      if (p.str != null) { html += p.str; continue; }
      const el = this.doc.querySelector(`[data-vm-p="${sid}:${p.k}"]`);
      if (el) { const out = serialize(el); p.orig = out; html += out; }
      else html += ''; // the element was deleted
    }
    loc.section.html = html;
    loc.section.dirty = true;
    this.layoutOverlay();
    this.fitHeight();
    this.changed();
  }

  /** Run a DOM change on the selected element, then commit its section. */
  edit(fn, { snapshot = true, debounced = false } = {}) {
    const s = this.sel;
    if (!s?.el) return;
    if (snapshot) debounced ? this.snapshotDebounced() : this.snapshot();
    fn(s.el);
    this.commit(s.sid);
  }

  /** Change a string in the shell (e.g. Canva's <link rel=preload> for a swapped image). */
  shellReplaceAll(a, b) {
    if (!a || a === b) return;
    this.smart.shell.before = this.smart.shell.before.split(a).join(b);
  }

  // ---------- inline text editing ----------
  textHostOf(el) {
    let n = el.parentElement;
    while (n && !/^(TD|TH|P|H[1-6]|DIV|LI)$/.test(n.tagName)) n = n.parentElement;
    return n && this.partRoot(n) ? n : null;
  }

  startEdit(el, ev) {
    if (this.editing === el) return;
    this.stopEdit();
    this._editBefore = JSON.stringify(this.smart);
    this._editSid = this.sidOf(el);
    this.editing = el;
    el.setAttribute('contenteditable', 'true');
    el.setAttribute('spellcheck', 'false');
    el.focus();
    try {
      const r = ev && this.doc.caretRangeFromPoint ? this.doc.caretRangeFromPoint(ev.clientX, ev.clientY) : null;
      const sel = this.win.getSelection();
      if (r) { sel.removeAllRanges(); sel.addRange(r); } else { const rr = this.doc.createRange(); rr.selectNodeContents(el); rr.collapse(false); sel.removeAllRanges(); sel.addRange(rr); }
    } catch { /* ignore */ }
    this._onEditKey = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.doc.execCommand('insertLineBreak'); }
      if (e.key === 'Escape') { e.preventDefault(); this.stopEdit(); }
    };
    this._onPaste = (e) => { e.preventDefault(); this.doc.execCommand('insertText', false, e.clipboardData.getData('text/plain')); };
    this._onInput = () => { this.fitHeight(); this.layoutOverlay(); };
    el.addEventListener('keydown', this._onEditKey);
    el.addEventListener('paste', this._onPaste);
    el.addEventListener('input', this._onInput);
    this.q('.ov-hover').hidden = true;
    this.showPlus(null);
    this.placeTextToolbar();
  }

  placeTextToolbar() {
    const tb = this.q('.ov-text');
    if (!this.editing) { tb.hidden = true; return; }
    const r = this.editing.getBoundingClientRect();
    tb.hidden = false;
    const w = tb.offsetWidth || 420;
    tb.style.left = Math.max(0, Math.min(this.wrap.clientWidth - w, r.left)) + 'px';
    tb.style.top = Math.max(-44, r.top - 46) + 'px';
  }

  stopEdit(commit = true) {
    const el = this.editing;
    if (!el) return;
    this.editing = null;
    el.removeEventListener('keydown', this._onEditKey);
    el.removeEventListener('paste', this._onPaste);
    el.removeEventListener('input', this._onInput);
    el.removeAttribute('contenteditable');
    el.removeAttribute('spellcheck');
    this.q('.ov-text').hidden = true;
    if (!commit) return;
    this.cleanInline(el);
    const sid = this._editSid;
    const before = this._editBefore;
    const loc = locate(this.smart, sid);
    const prevHtml = loc?.section.html;
    this.commit(sid);
    if (loc && loc.section.html !== prevHtml) {
      this.undo.push(before);
      if (this.undo.length > 80) this.undo.shift();
      this.redo = [];
      this.updateHistory();
    }
    this.layoutOverlay();
  }

  /** Turn browser formatting output into email-safe inline styles. */
  cleanInline(el) {
    for (const f of [...el.querySelectorAll('font')]) {
      const span = this.doc.createElement('span');
      let st = '';
      if (f.getAttribute('color')) st += `color:${f.getAttribute('color')};`;
      if (f.dataset.px) st += `font-size:${f.dataset.px}px;`;
      if (f.getAttribute('face')) st += `font-family:${f.getAttribute('face')};`;
      if (st) span.setAttribute('style', st);
      while (f.firstChild) span.append(f.firstChild);
      f.replaceWith(span);
    }
    for (const d of [...el.querySelectorAll('div')]) { // Chrome may wrap new lines in <div>
      if (d.attributes.length) continue;
      d.before(this.doc.createElement('br'));
      while (d.firstChild) d.before(d.firstChild);
      d.remove();
    }
    for (const s of [...el.querySelectorAll('span')]) if (!s.attributes.length) { while (s.firstChild) s.before(s.firstChild); s.remove(); }
  }

  wireTextToolbar() {
    const tb = this.q('.ov-text');
    tb.addEventListener('mousedown', (e) => { if (!e.target.closest('select,input')) e.preventDefault(); });
    const saveRange = () => { const s = this.win?.getSelection(); this._range = s && s.rangeCount ? s.getRangeAt(0).cloneRange() : null; };
    const restore = () => { if (!this._range) return; this.editing?.focus(); const s = this.win.getSelection(); s.removeAllRanges(); s.addRange(this._range); };
    tb.querySelectorAll('select,input').forEach((x) => x.addEventListener('mousedown', saveRange));
    tb.addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-tx]');
      if (!b || !this.editing) return;
      const d = this.doc;
      d.execCommand('styleWithCSS', false, false);
      switch (b.dataset.tx) {
        case 'bold': case 'italic': case 'underline': d.execCommand(b.dataset.tx); break;
        case 'clear': d.execCommand('removeFormat'); break;
        case 'link': {
          saveRange();
          const url = await promptModal('Add a link', 'Paste the address (https://…). Leave empty to remove the link.', 'https://');
          restore();
          if (url === null) break;
          if (!url.trim() || url.trim() === 'https://') d.execCommand('unlink');
          else d.execCommand('createLink', false, url.trim());
          break;
        }
        case 'var': {
          saveRange();
          const v = await promptModal('Insert a personal field', 'A column from your recipient list, e.g. name. Add a fallback after | like name|বন্ধু', 'name|বন্ধু');
          restore();
          if (v && v.trim()) d.execCommand('insertText', false, `{{${v.trim().replace(/^\{+|\}+$/g, '')}}}`);
          break;
        }
        case 'done': this.stopEdit(); return;
      }
      this.layoutOverlay();
    });
    tb.querySelector('[data-tx="color"]').addEventListener('change', (e) => {
      restore();
      this.doc.execCommand('styleWithCSS', false, false);
      this.doc.execCommand('foreColor', false, e.target.value);
    });
    tb.querySelector('[data-tx="size"]').addEventListener('change', (e) => {
      const px = e.target.value;
      e.target.value = '';
      if (!px) return;
      restore();
      this.doc.execCommand('styleWithCSS', false, false);
      this.doc.execCommand('fontSize', false, '7');
      this.editing?.querySelectorAll('font[size="7"]').forEach((f) => { f.removeAttribute('size'); f.dataset.px = px; });
    });
  }

  // ---------- keyboard ----------
  onKey(e, fromCanvas) {
    if (!this.root.isConnected) { document.removeEventListener('keydown', this._keys); return; }
    if (this.editing) return; // the browser handles typing; Esc handled in startEdit
    const tag = (fromCanvas ? '' : document.activeElement?.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || document.querySelector('#modal-root .modal')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? this.doRedo() : this.doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); this.doRedo(); return; }
    if (!this.sel) return;
    if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); this.select({ sid: this.sel.sid, type: 'section' }); this.sectionAction('dup'); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (this.sel.type !== 'section') this.select({ sid: this.sel.sid, type: 'section' }); else this.select(null); return; }
    if (e.key === 'Delete' || (e.key === 'Backspace' && fromCanvas)) {
      e.preventDefault();
      if (this.sel.el) this.removeElement(); else this.sectionAction('del');
    }
  }

  removeElement() {
    const s = this.sel;
    if (!s?.el) return;
    const sid = s.sid;
    this.snapshot();
    const el = s.el;
    const a = el.tagName === 'IMG' ? el.closest('a') : null;
    const target = a && a.children.length === 1 && !a.textContent.trim() ? a : el;
    if (s.type === 'button') {
      const cell = buttonCell(el);
      const vml = vmlFor(el);
      if (vml) vml.remove();
      if (cell && cell.tagName !== 'TABLE') { cell.innerHTML = ''; elSetBg(cell, 'transparent'); } else target.remove();
    } else target.remove();
    this.sel = { sid, type: 'section' };
    this.commit(sid);
    this.renderProps();
  }

  // ---------- properties panel ----------
  renderProps() {
    if (this.panel === 'theme') return this.renderTheme();
    const s = this.sel;
    const loc = s && locate(this.smart, s.sid);
    if (!loc) {
      this.props.innerHTML = `<div class="bld-props-head"><div class="t">${icon('wand')}Smart edit</div></div>
        <div class="smart-help">
          <p><b>Click</b> any text, image, button or section in the email.</p>
          <p><b>Double-click</b> text to type directly.</p>
          <p>Move to the <b>edge between two sections</b> and press <b>+</b> to add a block there, or drag one from the left.</p>
          <p><b>Colours &amp; fonts</b> changes the whole email at once.</p>
        </div>
        <div class="bld-tip">Only what you change is touched — the rest of the email stays exactly as designed, including its Outlook code.</div>`;
      return;
    }
    if (s.type === 'section' || !s.el?.isConnected) {
      if (loc.section.kind === 'block') return this.blockPanel(loc);
      return this.sectionPanel(loc);
    }
    const fn = { image: this.imagePanel, button: this.buttonPanel, link: this.linkPanel, text: this.textPanel, cell: this.cellPanel }[s.type];
    if (fn) fn.call(this, s.el, loc); else this.sectionPanel(loc);
  }

  head(title, ic, extra = '') {
    const back = this.sel?.type !== 'section' ? `<button class="icon-btn" data-p="up" title="Select the whole section">${icon('cornerUp', 'sm')}</button>` : '';
    return `<div class="bld-props-head"><div class="t">${icon(ic)}${esc(title)}</div><div class="row" style="gap:2px">${extra}${back}</div></div>`;
  }
  wireHead() {
    this.props.querySelector('[data-p="up"]')?.addEventListener('click', () => this.select({ sid: this.sel.sid, type: 'section' }));
    this.props.querySelector('[data-p="remove"]')?.addEventListener('click', () => this.removeElement());
  }

  sectionPanel(loc) {
    const sec = loc.section;
    const isGroup = sec.kind === 'group';
    const els = this.sectionEls(sec.id);
    const first = els[0];
    const bgEl = first ? this.bgTarget(first) : null;
    const bg = bgEl ? bgOf(bgEl) : '';
    const hidden = first?.classList.contains('vm-hide-mobile');
    let conv = null;
    if (!isGroup && first && els.length === 1) conv = convertible(first, this.smart.container.width);
    this.props.innerHTML = `${this.head(this.labelOf(sec), isGroup ? 'layers' : 'box')}
      <div class="smart-actions">
        <button class="btn sm" data-sa="up" ${loc.index === 0 ? 'disabled' : ''}>${icon('arrowUp', 'sm')}Up</button>
        <button class="btn sm" data-sa="down" ${loc.index === loc.list.length - 1 ? 'disabled' : ''}>${icon('arrowDown', 'sm')}Down</button>
        <button class="btn sm" data-sa="dup">${icon('copy', 'sm')}Duplicate</button>
        <button class="btn sm danger" data-sa="del">${icon('trash', 'sm')}Delete</button>
      </div>
      ${loc.parent ? `<button class="btn sm ghost" data-sa="parent" style="margin-bottom:12px">${icon('cornerUp', 'sm')}Select the whole group</button>` : ''}
      ${isGroup ? '<div class="bld-tip">This group holds several sections. Click inside it to edit one of them.</div>' : `
        ${bgEl ? fieldHtml(['secBg', 'Background colour', 'color'], toHex(bg) || '', 'sec') : ''}
        <label class="check bld-field"><input type="checkbox" data-k="hideMobile" data-scope="sec" ${hidden ? 'checked' : ''}> Hide on phones</label>
        ${conv ? `<div class="bld-section"><div class="small b" style="margin-bottom:4px">Make it a builder block</div>
          <div class="xs muted" style="margin-bottom:8px">This looks like ${esc(conv.label.toLowerCase())}. As a block it gets simple fields (links, sizes, colours).</div>
          <button class="btn sm" data-sa="convert">${icon('wand', 'sm')}Convert to ${esc(BLOCKS[conv.kind].label)} block</button></div>` : ''}
        <div class="bld-tip">Click a text, image or button inside this section to edit it.</div>`}`;
    this.wireHead();
    this.props.querySelectorAll('[data-sa]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.sa === 'convert') return this.convert(loc, conv);
      this.sectionAction(b.dataset.sa);
    }));
    wireFields(this.props, {
      onValue: (scope, key, v) => {
        if (key === 'secBg' && bgEl && /^#[0-9a-f]{6}$/i.test(v)) {
          this.snapshotDebounced();
          elSetBg(bgEl, v);
          this.commit(sec.id);
        }
        if (key === 'hideMobile') {
          this.snapshot();
          if (ensureBlockCss(this.smart)) { els.forEach((e) => e.classList.toggle('vm-hide-mobile', v)); this.commit(sec.id); this.renderCanvas(); return; }
          els.forEach((e) => e.classList.toggle('vm-hide-mobile', v));
          this.commit(sec.id);
        }
      },
    });
  }

  /** Which element carries a section's background: the row's single cell, else the element itself. */
  bgTarget(el) {
    if (el.tagName === 'TR') {
      const cells = [...el.children].filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
      return cells.length === 1 ? cells[0] : null;
    }
    return el;
  }

  async convert(loc, conv) {
    if (!conv) return;
    if (!(await confirmModal(`Convert to a ${BLOCKS[conv.kind].label} block?`, 'The section is rebuilt with the builder’s design, so it can look slightly different. You can undo this.', 'Convert'))) return;
    this.snapshot();
    const block = newBlock(conv.kind, conv.props);
    const sec = { id: newId(), kind: 'block', block };
    ensureBlockCss(this.smart);
    loc.list.splice(loc.index, 1, sec);
    this.sel = { sid: sec.id, type: 'section' };
    this.afterStructure();
  }

  blockPanel(loc) {
    const b = loc.section.block;
    const def = BLOCKS[b.type];
    this.props.innerHTML = `${this.head(def.label, def.icon)}
      <div class="smart-actions">
        <button class="btn sm" data-sa="up" ${loc.index === 0 ? 'disabled' : ''}>${icon('arrowUp', 'sm')}Up</button>
        <button class="btn sm" data-sa="down" ${loc.index === loc.list.length - 1 ? 'disabled' : ''}>${icon('arrowDown', 'sm')}Down</button>
        <button class="btn sm" data-sa="dup">${icon('copy', 'sm')}Duplicate</button>
        <button class="btn sm danger" data-sa="del">${icon('trash', 'sm')}Delete</button>
      </div>
      ${def.fields.map((f) => fieldHtml(f, b[f[0]], 'blk', { canUpload: !!this.uploadImage })).join('')}
      ${['text', 'heading', 'callout', 'columns', 'footer', 'banner', 'coupon', 'columns2', 'columns3', 'imageText'].includes(b.type) ? '<div class="bld-tip"><code>{{name|বন্ধু}}</code> name with fallback · <code>**bold**</code> · <code>*italic*</code> · <code>[text](https://…)</code></div>' : ''}
      <details class="bld-section"><summary>${icon('chevR', 'sm')}Spacing &amp; background</summary>
        ${COMMON_FIELDS.map((f) => fieldHtml(f, b[f[0]] === '__accent__' ? this.smart.settings.accent : b[f[0]], 'blk')).join('')}
      </details>`;
    this.wireHead();
    this.props.querySelectorAll('[data-sa]').forEach((x) => x.addEventListener('click', () => this.sectionAction(x.dataset.sa)));
    const apply = (key, v) => {
      this.snapshotDebounced();
      b[key] = v;
      this.refreshBlock(loc.section);
      this.changed();
    };
    wireFields(this.props, {
      onValue: (scope, key, v) => apply(key, v),
      onUpload: async (scope, key, btn) => {
        const url = await pickImage(this.uploadImage);
        if (!url) return;
        this.props.querySelector(`[data-k="${key}"]`).value = url;
        apply(key, url);
      },
    });
  }

  /** Re-render one native block in place (no full reload). */
  refreshBlock(sec) {
    const el = this.doc?.querySelector(`[data-vm-p="${sec.id}:0"]`);
    const loc = locate(this.smart, sec.id);
    if (!el || !loc) return this.renderCanvas();
    const rowTag = loc.parent ? loc.parent.rowTag : this.smart.container.rowTag;
    el.outerHTML = wrapBlock(renderBlock(sec.block, this.smart.settings), rowTag, ` data-vm-p="${sec.id}:0"`);
    setTimeout(() => { this.fitHeight(); this.layoutOverlay(); }, 30);
  }

  textPanel(el) {
    const color = toHex(elGetStyle(el, 'color') || this.win.getComputedStyle(el).color) || '#000000';
    const size = parseInt(elGetStyle(el, 'font-size') || this.win.getComputedStyle(el).fontSize, 10) || 16;
    const align = elGetStyle(el, 'text-align') || el.getAttribute('align') || this.win.getComputedStyle(el).textAlign || 'left';
    const bold = /bold|[6-9]00/.test(elGetStyle(el, 'font-weight') || this.win.getComputedStyle(el).fontWeight);
    this.props.innerHTML = `${this.head('Text', 'text', `<button class="icon-btn danger" data-p="remove" title="Delete this text">${icon('trash', 'sm')}</button>`)}
      <button class="btn primary sm" data-p="type" style="width:100%;justify-content:center;margin-bottom:14px">${icon('pencil', 'sm')}Edit the text</button>
      <div class="bld-tip" style="margin-top:-6px">Or double-click the text in the email. Select words to make them bold, coloured or a link.</div>
      ${fieldHtml(['color', 'Text colour', 'color'], color, 'el')}
      ${fieldHtml(['size', 'Size (px)', 'number'], size, 'el')}
      ${fieldHtml(['align', 'Align', 'align'], ['left', 'center', 'right'].includes(align) ? align : 'left', 'el')}
      <label class="check bld-field"><input type="checkbox" data-k="bold" data-scope="el" ${bold ? 'checked' : ''}> Bold</label>`;
    this.wireHead();
    this.props.querySelector('[data-p="type"]').onclick = () => this.startEdit(el);
    wireFields(this.props, {
      onValue: (scope, key, v) => this.edit((t) => {
        if (key === 'color' && /^#[0-9a-f]{6}$/i.test(v)) {
          elSetStyle(t, 'color', v);
          // inner spans that hard-code a colour would hide the change
          t.querySelectorAll('[style*="color"]').forEach((c) => { if (c.tagName !== 'A' && elGetStyle(c, 'color')) elSetStyle(c, 'color', v); if (elGetStyle(c, 'mso-style-textfill-fill-color')) elSetStyle(c, 'mso-style-textfill-fill-color', v); });
          t.querySelectorAll('font[color]').forEach((f) => f.setAttribute('color', v));
        }
        if (key === 'size' && v > 0) {
          elSetStyle(t, 'font-size', v + 'px');
          t.querySelectorAll('[style*="font-size"]').forEach((c) => elSetStyle(c, 'font-size', v + 'px'));
          if (elGetStyle(t, 'mso-line-height-alt')) elSetStyle(t, 'mso-line-height-alt', null);
        }
        if (key === 'align') { elSetStyle(t, 'text-align', v); if (t.hasAttribute('align')) t.setAttribute('align', v); }
        if (key === 'bold') elSetStyle(t, 'font-weight', v ? '700' : '400');
      }, { debounced: key !== 'align' && key !== 'bold' }),
    });
  }

  linkPanel(a) {
    const color = toHex(elGetStyle(a, 'color') || this.win.getComputedStyle(a).color) || '#000000';
    const underline = /underline/.test(elGetStyle(a, 'text-decoration') || this.win.getComputedStyle(a).textDecorationLine || '');
    this.props.innerHTML = `${this.head('Link', 'link')}
      ${fieldHtml(['href', 'Link address', 'url'], a.getAttribute('href') || '', 'el')}
      ${fieldHtml(['color', 'Colour', 'color'], color, 'el')}
      <label class="check bld-field"><input type="checkbox" data-k="underline" data-scope="el" ${underline ? 'checked' : ''}> Underline</label>
      <div class="smart-actions"><button class="btn sm" data-p="type">${icon('pencil', 'sm')}Edit text</button><button class="btn sm danger" data-p="unlink">${icon('x', 'sm')}Remove link</button></div>`;
    this.wireHead();
    this.props.querySelector('[data-p="type"]').onclick = () => { const h = this.textHostOf(a) || a; this.startEdit(h); };
    this.props.querySelector('[data-p="unlink"]').onclick = () => this.edit((t) => { while (t.firstChild) t.before(t.firstChild); t.remove(); this.sel = { sid: this.sel.sid, type: 'section' }; });
    wireFields(this.props, {
      onValue: (scope, key, v) => this.edit((t) => {
        if (key === 'href') t.setAttribute('href', v.trim());
        if (key === 'color' && /^#[0-9a-f]{6}$/i.test(v)) { elSetStyle(t, 'color', v); t.querySelectorAll('[style*="color"]').forEach((c) => elSetStyle(c, 'color', v)); }
        if (key === 'underline') { elSetStyle(t, 'text-decoration', v ? 'underline' : 'none'); t.querySelectorAll('[style*="text-decoration"]').forEach((c) => elSetStyle(c, 'text-decoration', v ? 'underline' : 'none')); }
      }, { debounced: key !== 'underline' }),
    });
  }

  imagePanel(img) {
    const a = img.closest('a');
    const w = +img.getAttribute('width') || Math.round(img.getBoundingClientRect().width);
    const src = img.getAttribute('src') || '';
    this.props.innerHTML = `${this.head('Image', 'image', `<button class="icon-btn danger" data-p="remove" title="Delete this image">${icon('trash', 'sm')}</button>`)}
      <div class="smart-img-pv"><img alt="" src="${esc(src)}"><span class="fx-dim"></span></div>
      <div class="bld-field"><label for="sm-src">Image URL</label>
        <div class="row nowrap" style="gap:6px"><input class="input mono" id="sm-src" value="${esc(src)}" placeholder="${esc(this.assetBase)}images/…">${this.uploadImage ? `<button class="btn sm" data-p="upload" style="height:34px">${icon('upload', 'sm')}Upload</button>` : ''}</div>
        <span class="hint">Your images: <code class="k">${esc(this.assetBase)}</code>… · press Enter to apply</span></div>
      ${fieldHtml(['alt', 'Alt text (shown if images are off)', 'text'], img.getAttribute('alt') || '', 'el')}
      ${fieldHtml(['width', 'Width (px)', 'number'], w, 'el')}
      ${fieldHtml(['link', 'Link when clicked (optional)', 'url'], a ? a.getAttribute('href') || '' : '', 'el')}`;
    this.wireHead();
    const pv = this.props.querySelector('.smart-img-pv img');
    const dim = this.props.querySelector('.smart-img-pv .fx-dim');
    pv.onload = () => { dim.textContent = `${pv.naturalWidth}×${pv.naturalHeight}`; };
    pv.onerror = () => { dim.textContent = 'not loading'; };
    const inp = this.props.querySelector('#sm-src');
    const applySrc = (url) => {
      url = url.trim();
      if (!url || url === img.getAttribute('src')) return;
      if (!/^https:\/\//i.test(url)) return toast('Image links must start with https://', 'error');
      const old = img.getAttribute('src');
      this.edit((t) => { t.setAttribute('src', url); t.removeAttribute('srcset'); });
      this.shellReplaceAll(old, url);
      pv.src = url;
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applySrc(inp.value); } });
    inp.addEventListener('change', () => applySrc(inp.value));
    inp.addEventListener('input', debounce(() => { if (/^https:\/\/.+\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(inp.value.trim())) pv.src = inp.value.trim(); }, 400));
    this.props.querySelector('[data-p="upload"]')?.addEventListener('click', async () => { const url = await pickImage(this.uploadImage); if (url) { inp.value = url; applySrc(url); } });
    wireFields(this.props, {
      onValue: (scope, key, v) => {
        if (key === 'alt') return this.edit((t) => t.setAttribute('alt', v), { debounced: true });
        if (key === 'width' && v >= 8) return this.edit((t) => this.setImgWidth(t, Math.round(v)), { debounced: true });
        if (key === 'link') return this.edit((t) => {
          const p = t.closest('a');
          const url = v.trim();
          if (p && url) p.setAttribute('href', url);
          else if (p && !url) { if (p.children.length === 1 && !p.textContent.trim()) { p.before(t); p.remove(); } }
          else if (!p && url) { const na = this.doc.createElement('a'); na.setAttribute('href', url); na.setAttribute('target', '_blank'); na.setAttribute('style', 'display:block;text-decoration:none;'); t.before(na); na.append(t); }
        }, { debounced: true });
      },
    });
  }

  setImgWidth(img, w) {
    const old = +img.getAttribute('width') || Math.round(img.getBoundingClientRect().width);
    const h = +img.getAttribute('height');
    img.setAttribute('width', String(w));
    if (h && old) img.setAttribute('height', String(Math.round((h * w) / old)));
    if (elGetStyle(img, 'width') != null) elSetStyle(img, 'width', `${w}px`);
    if (/px/.test(elGetStyle(img, 'max-width') || '')) elSetStyle(img, 'max-width', `${w}px`);
    // Canva / MSO wrappers sized to the old width
    let n = img.parentElement;
    for (let lvl = 0; n && lvl < 6 && !n.hasAttribute('data-vm-p'); lvl++, n = n.parentElement) {
      if (old && new RegExp(`(^|;)\\s*max-width\\s*:\\s*${old}px`).test(n.getAttribute('style') || '')) elSetStyle(n, 'max-width', `${w}px`);
      for (const c of n.childNodes) if (c.nodeType === 8 && /^\[if/i.test(c.data) && old) c.data = msoWidth(c.data, old, w);
    }
  }

  buttonPanel(a) {
    const cell = buttonCell(a);
    const vml = vmlFor(a);
    const bg = toHex(bgOf(a) || (cell && bgOf(cell)) || (vml && vmlInfo(vml.data).fill)) || '#06703f';
    const fg = toHex(elGetStyle(a, 'color') || this.win.getComputedStyle(a).color) || '#ffffff';
    const radius = parseInt(elGetStyle(cell || a, 'border-radius') || elGetStyle(a, 'border-radius') || '0', 10) || 0;
    const ratio = contrast(bg, fg);
    this.props.innerHTML = `${this.head('Button', 'button', `<button class="icon-btn danger" data-p="remove" title="Delete this button">${icon('trash', 'sm')}</button>`)}
      ${fieldHtml(['text', 'Button text', 'text'], (a.textContent || '').trim(), 'el')}
      ${fieldHtml(['href', 'Link (https://)', 'url'], a.getAttribute('href') || '', 'el')}
      ${fieldHtml(['bg', 'Button colour', 'color'], bg, 'el')}
      ${fieldHtml(['fg', 'Text colour', 'color'], fg, 'el')}
      ${fieldHtml(['radius', 'Roundness (px)', 'number'], radius, 'el')}
      <div class="xs ${ratio < 4.5 ? 'warn-text' : 'muted'}" id="sm-contrast">${ratio < 4.5 ? `${icon('alert', 'sm')} Hard to read (contrast ${ratio.toFixed(1)}:1) — pick a darker button or lighter text.` : `Contrast ${ratio.toFixed(1)}:1 · easy to read`}</div>
      ${vml ? `<div class="bld-tip" style="margin-top:12px">${icon('checkCircle', 'sm')} Outlook version of this button is updated too.</div>` : ''}`;
    this.wireHead();
    let curBg = bg, curFg = fg;
    wireFields(this.props, {
      onValue: (scope, key, v) => this.edit((t) => {
        const c = buttonCell(t);
        const vm = vmlFor(t);
        if (key === 'text') {
          const holder = [...t.querySelectorAll('span')].reverse().find((s) => s.textContent.trim()) || t;
          holder.textContent = v;
          if (vm) vm.data = vmlText(vm.data, v);
        }
        if (key === 'href') { t.setAttribute('href', v.trim()); if (vm) vm.data = vmlHref(vm.data, v.trim()); }
        if (key === 'bg' && /^#[0-9a-f]{6}$/i.test(v)) {
          if (c) elSetBg(c, v);
          if (bgOf(t) || !c) elSetBg(t, v);
          if (vm) vm.data = vmlFill(vm.data, v);
          curBg = v;
        }
        if (key === 'fg' && /^#[0-9a-f]{6}$/i.test(v)) {
          elSetStyle(t, 'color', v);
          t.querySelectorAll('span').forEach((sp) => { if (elGetStyle(sp, 'color')) elSetStyle(sp, 'color', v); if (elGetStyle(sp, 'mso-style-textfill-fill-color')) elSetStyle(sp, 'mso-style-textfill-fill-color', v); });
          if (vm) vm.data = vmlTextColor(vm.data, v);
          curFg = v;
        }
        if (key === 'radius' && v >= 0) {
          if (c) elSetStyle(c, 'border-radius', `${v}px`);
          if (elGetStyle(t, 'border-radius') != null || !c) elSetStyle(t, 'border-radius', `${v}px`);
          if (vm) vm.data = vmlRadius(vm.data, v);
        }
        const r = contrast(curBg, curFg);
        const ce = this.props.querySelector('#sm-contrast');
        if (ce) { ce.className = `xs ${r < 4.5 ? 'warn-text' : 'muted'}`; ce.innerHTML = r < 4.5 ? `${icon('alert', 'sm')} Hard to read (contrast ${r.toFixed(1)}:1) — pick a darker button or lighter text.` : `Contrast ${r.toFixed(1)}:1 · easy to read`; }
      }, { debounced: true }),
    });
  }

  cellPanel(el) {
    const bg = toHex(bgOf(el)) || '#ffffff';
    const radius = parseInt(elGetStyle(el, 'border-radius') || '0', 10) || 0;
    this.props.innerHTML = `${this.head('Box', 'box')}
      ${fieldHtml(['bg', 'Background colour', 'color'], bg, 'el')}
      ${fieldHtml(['radius', 'Roundness (px)', 'number'], radius, 'el')}
      <div class="bld-tip">Click the text inside the box to edit it.</div>`;
    this.wireHead();
    wireFields(this.props, {
      onValue: (scope, key, v) => this.edit((t) => {
        if (key === 'bg' && /^#[0-9a-f]{6}$/i.test(v)) elSetBg(t, v);
        if (key === 'radius' && v >= 0) {
          elSetStyle(t, 'border-radius', `${v}px`);
          for (const c of ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius']) if (elGetStyle(t, c) != null) elSetStyle(t, c, `${v}px`);
        }
      }, { debounced: true }),
    });
  }

  // ---------- theme ----------
  renderTheme() {
    const colors = extractColors(this.smart).slice(0, 18);
    const fonts = extractFonts(this.smart).slice(0, 4);
    const warn = this.contrastWarnings();
    const presetOpts = (cur) => `<option value="">Change to…</option>${FONT_PRESETS.map(([l, v]) => `<option value="${esc(v)}" ${v === cur ? 'disabled' : ''}>${esc(l)}</option>`).join('')}`;
    this.props.innerHTML = `<div class="bld-props-head"><div class="t">${icon('palette')}Colours &amp; fonts</div><button class="icon-btn" data-p="close" title="Close">${icon('x', 'sm')}</button></div>
      <div class="small b" style="margin-bottom:4px">Colours in this email</div>
      <div class="xs muted" style="margin-bottom:10px">Change one and it changes everywhere — buttons, backgrounds, text and the Outlook version.</div>
      <div class="smart-swatches">${colors.map((c) => `<label class="smart-sw" title="${esc(c.roles.join(', '))} · used ${c.count}×">
          <span class="dot" style="background:${esc(c.key)}"></span><span class="mono xs">${esc(c.key)}</span><span class="xs muted">${esc(c.roles[0])} · ${c.count}×</span>
          <input type="color" value="${esc(c.key)}" data-color="${esc(c.key)}"></label>`).join('') || '<div class="xs muted">No colours found.</div>'}</div>
      ${warn.length ? `<div class="alert warn" style="margin:12px 0">${icon('alert')}<div>${warn.map((w) => `<div class="xs">${esc(w)}</div>`).join('')}</div></div>` : ''}
      <div class="bld-section"><div class="small b" style="margin-bottom:8px">Fonts</div>
        ${fonts.map((f, i) => `<div class="bld-field"><label class="ellipsis" title="${esc(f.font)}">${esc(f.font.split(',')[0].replace(/['"]/g, ''))} <span class="muted">· ${f.count}×</span></label><select class="select" data-font="${i}">${presetOpts(f.font)}</select></div>`).join('') || '<div class="xs muted">No fonts set in this email.</div>'}
      </div>
      <details class="bld-section"><summary>${icon('chevR', 'sm')}Style for new blocks</summary>
        ${fieldHtml(['accent', 'Button colour', 'color'], this.smart.settings.accent, 'set')}
        ${fieldHtml(['linkColor', 'Link colour', 'color'], this.smart.settings.linkColor, 'set')}
        ${fieldHtml(['font', 'Font', 'select', FONT_PRESETS.map(([l, v]) => [v, l])], this.smart.settings.font, 'set')}
      </details>`;
    this.props.querySelector('[data-p="close"]').onclick = () => { this.panel = 'select'; this.renderProps(); };
    this.props.querySelectorAll('[data-color]').forEach((inp) => inp.addEventListener('change', () => {
      const v = inp.value.toLowerCase();
      if (v === inp.dataset.color) return;
      this.snapshot();
      replaceColor(this.smart, inp.dataset.color, v);
      this.renderCanvas();
      this.changed();
      setTimeout(() => this.renderTheme(), 120);
    }));
    this.props.querySelectorAll('[data-font]').forEach((sel) => sel.addEventListener('change', () => {
      if (!sel.value) return;
      this.snapshot();
      replaceFont(this.smart, fonts[+sel.dataset.font].font, sel.value);
      this.renderCanvas();
      this.changed();
      setTimeout(() => this.renderTheme(), 120);
    }));
    wireFields(this.props, {
      onValue: (scope, key, v) => {
        if (key !== 'font' && !/^#[0-9a-f]{6}$/i.test(v)) return;
        this.snapshotDebounced();
        this.smart.settings[key] = v;
        let any = false;
        eachSection(this.smart.sections, (s) => { if (s.kind === 'block') any = true; });
        if (any) this.renderCanvas();
        this.changed();
      },
    });
  }

  contrastWarnings() {
    if (!this.doc) return [];
    const out = [];
    for (const a of this.doc.querySelectorAll('a')) {
      if (!isButton(a)) continue;
      const cell = buttonCell(a);
      const bg = bgOf(a) || (cell && bgOf(cell));
      const fg = elGetStyle(a, 'color') || this.win.getComputedStyle(a).color;
      if (!bg || !fg) continue;
      const r = contrast(bg, fg);
      if (r < 4.5) out.push(`Button “${a.textContent.trim().slice(0, 30)}” is hard to read (${r.toFixed(1)}:1).`);
    }
    return out;
  }
}

export const smartStats = (smart) => {
  let n = 0;
  eachSection(smart.sections, (s) => { if (s.kind !== 'group') n++; });
  return n;
};
