// Drag-and-drop visual email builder (palette · canvas · properties).
// Canvas lives in a Shadow DOM so the app's CSS never leaks into the email.

import { fieldHtml } from './ui/fields.js';
import { BLOCKS, COMMON_FIELDS, SETTINGS_FIELDS, DEFAULT_SETTINGS, IF_OPS, hasCondition, newBlock, renderBlock, renderEmail } from './lib/builder.js';
import { escapeHtml as esc, renderTemplate } from './lib/util.js';
import { icon } from './ui/icons.js';

const INLINE = { heading: 'text', text: 'text', banner: 'text', callout: 'text', button: 'text' };

export class Builder {
  constructor(root, design, { onChange, uploadImage, previewVars } = {}) {
    this.root = root;
    this.design = structuredClone(design);
    this.design.settings = { ...DEFAULT_SETTINGS, ...(this.design.settings || {}) };
    this.onChange = onChange || (() => {});
    this.uploadImage = uploadImage; // async (file) => url, or null when the cloud isn't connected
    this.previewVars = previewVars || {};
    this.sel = null;
    this.view = 'edit';
    this.dark = false;
    this.undo = [];
    this.redo = [];
    this._typing = null;
    this.mount();
  }

  getDesign() { return structuredClone(this.design); }

  // ---------- history ----------
  snapshot() {
    this.undo.push(JSON.stringify(this.design));
    if (this.undo.length > 80) this.undo.shift();
    this.redo = [];
    this.updateHistoryButtons();
  }
  snapshotDebounced() {
    if (!this._typing) this.snapshot();
    clearTimeout(this._typing);
    this._typing = setTimeout(() => (this._typing = null), 800);
  }
  doUndo() { if (!this.undo.length) return; this.redo.push(JSON.stringify(this.design)); this.design = JSON.parse(this.undo.pop()); this.afterStructureChange(); }
  doRedo() { if (!this.redo.length) return; this.undo.push(JSON.stringify(this.design)); this.design = JSON.parse(this.redo.pop()); this.afterStructureChange(); }
  updateHistoryButtons() {
    const u = this.root.querySelector('[data-b="undo"]'), r = this.root.querySelector('[data-b="redo"]');
    if (u) u.disabled = !this.undo.length;
    if (r) r.disabled = !this.redo.length;
  }

  // ---------- layout ----------
  mount() {
    const groups = {};
    for (const [type, def] of Object.entries(BLOCKS)) (groups[def.group] ||= []).push([type, def]);
    this.root.innerHTML = `
      <div class="bld">
        <aside class="bld-panel bld-palette">
          ${Object.entries(groups).map(([g, items]) => `<div class="bld-group">${g}</div>
            <div class="bld-tiles">${items.map(([t, d]) => `<div class="bld-tile" draggable="true" data-new="${t}" title="Drag onto the email, or click to add">${icon(d.icon)}<span>${esc(d.label)}</span></div>`).join('')}</div>`).join('')}
          <div class="bld-hint">Drag blocks onto the email. Click a block to edit it, double-click text to type directly.</div>
        </aside>
        <section class="bld-center">
          <div class="bld-toolbar">
            <div class="seg">
              <button data-v="edit">${icon('pencil', 'sm')}Edit</button>
              <button data-v="desktop">${icon('monitor', 'sm')}Desktop</button>
              <button data-v="mobile">${icon('phone', 'sm')}Mobile</button>
            </div>
            <button class="btn sm ghost" data-b="dark" title="Approximate Gmail dark mode">${icon('moon', 'sm')}Dark</button>
            <span class="spacer"></span>
            <button class="icon-btn" data-b="undo" title="Undo (Ctrl+Z)">${icon('undo')}</button>
            <button class="icon-btn" data-b="redo" title="Redo (Ctrl+Y)">${icon('redo')}</button>
            <button class="btn sm" data-b="settings">${icon('palette', 'sm')}Email style</button>
          </div>
          <div class="bld-stage"><div class="bld-host"></div><div class="bld-preview" hidden><iframe sandbox="allow-popups"></iframe></div></div>
        </section>
        <aside class="bld-panel bld-props"></aside>
      </div>`;

    this.host = this.root.querySelector('.bld-host');
    this.shadow = this.host.attachShadow({ mode: 'open' });
    this.props = this.root.querySelector('.bld-props');

    this.root.querySelectorAll('[data-new]').forEach((el) => {
      el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/vm-new', el.dataset.new); e.dataTransfer.effectAllowed = 'copy'; });
      el.addEventListener('click', () => this.addBlock(el.dataset.new));
    });
    this.root.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => this.setView(b.dataset.v)));
    this.root.querySelector('[data-b="undo"]').onclick = () => this.doUndo();
    this.root.querySelector('[data-b="redo"]').onclick = () => this.doRedo();
    this.root.querySelector('[data-b="settings"]').onclick = () => this.select(null);
    this.root.querySelector('[data-b="dark"]').onclick = (e) => {
      this.dark = !this.dark;
      e.currentTarget.classList.toggle('primary', this.dark); e.currentTarget.classList.toggle('ghost', !this.dark);
      if (this.view === 'edit') this.setView('desktop'); else this.setView(this.view);
    };
    this._keys = (e) => {
      if (!this.root.isConnected) return document.removeEventListener('keydown', this._keys);
      const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || this.shadow.activeElement?.isContentEditable;
      if (inField) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.doRedo() : this.doUndo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); this.doRedo(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel && this.view === 'edit') { e.preventDefault(); this.removeBlock(this.sel); }
    };
    document.addEventListener('keydown', this._keys);

    this.renderCanvas();
    this.renderProps();
    this.setView('edit');
    this.updateHistoryButtons();
  }

  setView(v) {
    this.view = v;
    this.root.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    const pv = this.root.querySelector('.bld-preview');
    this.host.hidden = v !== 'edit';
    pv.hidden = v === 'edit';
    pv.classList.toggle('mobile', v === 'mobile');
    pv.classList.toggle('dark', this.dark);
    if (v !== 'edit') pv.querySelector('iframe').srcdoc = renderTemplate(renderEmail(this.design), { unsubscribe: '#', ...this.previewVars }, { html: true });
  }

  // ---------- canvas ----------
  renderCanvas() {
    const s = this.design.settings;
    const W = +s.width || 600;
    this.shadow.innerHTML = `
      <style>
        :host { display:block; }
        .outer { background:${esc(s.bg)}; padding:32px 14px 72px; min-height:640px; box-sizing:border-box; }
        .email { width:${W}px; max-width:100%; margin:0 auto; background:${esc(s.contentBg)}; border-radius:${+s.radius}px; overflow:hidden; box-shadow:0 1px 3px rgba(16,24,40,.06), 0 12px 32px -8px rgba(16,24,40,.12); }
        .blk { position:relative; cursor:pointer; }
        .blk::after { content:''; position:absolute; inset:0; pointer-events:none; border:2px solid transparent; transition:border-color .1s; z-index:1; }
        .blk:hover::after { border-color:rgba(29,95,209,.45); border-style:dashed; }
        .blk.sel::after { border-color:#06703f; border-style:solid; }
        .blk.dragging { opacity:.35; }
        .tag { position:absolute; left:0; top:0; background:#06703f; color:#fff; font:600 11px/1 Inter,system-ui,sans-serif; padding:5px 8px; border-radius:0 0 7px 0; display:none; z-index:3; gap:5px; align-items:center; }
        .cond { position:absolute; left:6px; bottom:6px; background:#6941c6; color:#fff; font:600 10.5px/1 Inter,system-ui,sans-serif; padding:4px 7px; border-radius:20px; z-index:3; }
        .tools { position:absolute; right:6px; top:6px; display:none; gap:3px; z-index:4; background:#fff; border:1px solid #e6e8ec; border-radius:9px; padding:3px; box-shadow:0 4px 14px rgba(16,24,40,.12); }
        .blk.sel .tools, .blk.sel .tag { display:flex; }
        .tools button { all:unset; width:26px; height:26px; display:flex; align-items:center; justify-content:center; border-radius:6px; cursor:pointer; color:#475467; }
        .tools button:hover { background:#f2f4f7; color:#101828; }
        .tools button.del:hover { background:#fef3f2; color:#d92d20; }
        .tools .grip { cursor:grab; }
        .tools svg { width:15px; height:15px; stroke:currentColor; fill:none; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
        .line { height:4px; background:#06703f; border-radius:4px; margin:-2px 10px; position:relative; z-index:5; box-shadow:0 0 0 4px rgba(6,112,63,.15); }
        .empty { padding:80px 20px; text-align:center; color:#8b94a5; font:14px Inter,system-ui,sans-serif; border:2px dashed #d3d8df; margin:18px; border-radius:12px; }
        [contenteditable] { outline:2px solid #2e90fa !important; outline-offset:2px; border-radius:3px; cursor:text; white-space:pre-wrap; }
        a { pointer-events:none; }
      </style>
      <div class="outer"><div class="email">${this.design.blocks.length ? this.design.blocks.map((b) => this.blockHtml(b)).join('') : '<div class="empty">Drag blocks here from the left</div>'}</div></div>`;

    const email = this.shadow.querySelector('.email');
    email.addEventListener('click', (e) => {
      if (e.target.closest('[contenteditable]')) return;
      const tool = e.target.closest('[data-t]');
      const blk = e.target.closest('.blk');
      e.preventDefault();
      if (tool && blk) {
        const id = blk.dataset.id, t = tool.dataset.t;
        if (t === 'up') this.moveBlock(id, -1);
        if (t === 'down') this.moveBlock(id, 1);
        if (t === 'dup') this.duplicateBlock(id);
        if (t === 'del') this.removeBlock(id);
        return;
      }
      if (!blk || blk.dataset.id !== this.sel) this.select(blk ? blk.dataset.id : null);
    });
    email.addEventListener('dblclick', (e) => {
      const blk = e.target.closest('.blk');
      if (blk) this.startInlineEdit(blk.dataset.id);
    });
    email.addEventListener('dragstart', (e) => {
      const blk = e.target.closest('.blk');
      if (!blk) return;
      e.dataTransfer.setData('text/vm-move', blk.dataset.id);
      e.dataTransfer.effectAllowed = 'move';
      requestAnimationFrame(() => blk.classList.add('dragging'));
    });
    email.addEventListener('dragend', () => { this.shadow.querySelectorAll('.dragging').forEach((n) => n.classList.remove('dragging')); this.clearLine(); });
    const outer = this.shadow.querySelector('.outer');
    outer.addEventListener('dragover', (e) => {
      const types = [...e.dataTransfer.types];
      if (!types.includes('text/vm-new') && !types.includes('text/vm-move')) return;
      e.preventDefault();
      this.showLine(this.dropIndex(e.clientY));
    });
    outer.addEventListener('dragleave', (e) => { if (!outer.contains(e.relatedTarget)) this.clearLine(); });
    outer.addEventListener('drop', (e) => {
      e.preventDefault();
      const idx = this.dropIndex(e.clientY);
      this.clearLine();
      const t = e.dataTransfer.getData('text/vm-new'), mv = e.dataTransfer.getData('text/vm-move');
      if (t) this.addBlock(t, idx);
      else if (mv) this.moveBlockTo(mv, idx);
    });
  }

  blockHtml(b) {
    const def = BLOCKS[b.type] || {};
    return `<div class="blk${b.id === this.sel ? ' sel' : ''}" data-id="${b.id}" draggable="true">
      <div class="tag">${esc(def.label || b.type)}</div>
      ${hasCondition(b) ? `<div class="cond">Only if ${esc(b.ifVar)} ${esc((IF_OPS.find((o) => o[0] === b.ifOp) || [])[1] || '')} ${esc(b.ifVal || '')}</div>` : ''}
      <div class="tools">
        <button class="grip" title="Drag to move">${icon('grip')}</button>
        <button data-t="up" title="Move up">${icon('arrowUp')}</button>
        <button data-t="down" title="Move down">${icon('arrowDown')}</button>
        <button data-t="dup" title="Duplicate">${icon('copy')}</button>
        <button data-t="del" class="del" title="Delete">${icon('trash')}</button>
      </div>
      ${renderBlock(b, this.design.settings, { markers: false })}</div>`;
  }

  startInlineEdit(id) {
    const b = this.design.blocks.find((x) => x.id === id);
    const key = INLINE[b?.type];
    if (!key) return;
    const blk = this.shadow.querySelector(`.blk[data-id="${id}"]`);
    const target = b.type === 'button' ? blk.querySelector('a') : blk.querySelector('td > div') || blk.querySelector('td');
    if (!target) return;
    this.select(id);
    const el = this.shadow.querySelector(`.blk[data-id="${id}"]`);
    const t2 = b.type === 'button' ? el.querySelector('a') : el.querySelector('td > div') || el.querySelector('td');
    t2.style.pointerEvents = 'auto';
    t2.textContent = b[key];
    t2.contentEditable = 'plaintext-only';
    t2.focus();
    const range = document.createRange();
    range.selectNodeContents(t2);
    const sel = this.shadow.getSelection ? this.shadow.getSelection() : window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    this.snapshot();
    t2.addEventListener('input', () => {
      b[key] = t2.innerText.replace(/\n$/, '');
      const f = this.props.querySelector(`[data-k="${key}"][data-scope="blk"]`);
      if (f) f.value = b[key];
      this.onChange();
    });
    t2.addEventListener('keydown', (e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (b.type === 'button' || e.ctrlKey))) { e.preventDefault(); t2.blur(); } });
    t2.addEventListener('blur', () => this.refreshBlock(id), { once: true });
  }

  dropIndex(y) {
    const blks = [...this.shadow.querySelectorAll('.blk')];
    for (let i = 0; i < blks.length; i++) {
      const r = blks[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) return i;
    }
    return blks.length;
  }
  showLine(idx) {
    this.clearLine();
    const line = document.createElement('div');
    line.className = 'line';
    const email = this.shadow.querySelector('.email');
    const blks = email.querySelectorAll('.blk');
    if (blks[idx]) email.insertBefore(line, blks[idx]); else email.appendChild(line);
  }
  clearLine() { this.shadow.querySelectorAll('.line').forEach((n) => n.remove()); }

  refreshBlock(id) {
    const el = this.shadow.querySelector(`.blk[data-id="${id}"]`);
    const b = this.design.blocks.find((x) => x.id === id);
    if (!el || !b) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = this.blockHtml(b);
    el.replaceWith(tmp.firstElementChild);
  }

  // ---------- operations ----------
  indexOf(id) { return this.design.blocks.findIndex((b) => b.id === id); }
  addBlock(type, idx) {
    this.snapshot();
    const b = newBlock(type);
    if (idx === undefined) {
      const si = this.indexOf(this.sel);
      const footer = this.design.blocks.findIndex((x) => x.type === 'footer');
      idx = si >= 0 ? si + 1 : footer >= 0 ? footer : this.design.blocks.length;
    }
    this.design.blocks.splice(idx, 0, b);
    this.sel = b.id;
    this.afterStructureChange();
    this.shadow.querySelector(`.blk[data-id="${b.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  moveBlock(id, dir) {
    const i = this.indexOf(id), j = i + dir;
    if (i < 0 || j < 0 || j >= this.design.blocks.length) return;
    this.snapshot();
    const [b] = this.design.blocks.splice(i, 1);
    this.design.blocks.splice(j, 0, b);
    this.afterStructureChange();
  }
  moveBlockTo(id, idx) {
    const i = this.indexOf(id);
    if (i < 0) return;
    if (idx > i) idx--;
    if (idx === i) return;
    this.snapshot();
    const [b] = this.design.blocks.splice(i, 1);
    this.design.blocks.splice(idx, 0, b);
    this.afterStructureChange();
  }
  duplicateBlock(id) {
    const i = this.indexOf(id);
    if (i < 0) return;
    this.snapshot();
    const copy = { ...structuredClone(this.design.blocks[i]), id: newBlock('spacer').id };
    this.design.blocks.splice(i + 1, 0, copy);
    this.sel = copy.id;
    this.afterStructureChange();
  }
  removeBlock(id) {
    const i = this.indexOf(id);
    if (i < 0) return;
    this.snapshot();
    this.design.blocks.splice(i, 1);
    this.sel = this.design.blocks[i]?.id || this.design.blocks[i - 1]?.id || null;
    this.afterStructureChange();
  }
  select(id) {
    this.sel = id;
    this.shadow.querySelectorAll('.blk').forEach((n) => n.classList.toggle('sel', n.dataset.id === id));
    this.renderProps();
  }
  afterStructureChange() {
    if (this.sel && this.indexOf(this.sel) < 0) this.sel = null;
    this.renderCanvas();
    this.renderProps();
    this.updateHistoryButtons();
    if (this.view !== 'edit') this.setView(this.view);
    this.onChange();
  }

  // ---------- properties ----------
  renderProps() {
    const b = this.design.blocks.find((x) => x.id === this.sel);
    const s = this.design.settings;
    if (!b) {
      this.props.innerHTML = `<div class="bld-props-head"><div class="t">${icon('palette')}Email style</div></div>
        ${SETTINGS_FIELDS.map((f) => this.fieldHtml(f, s[f[0]], 'set')).join('')}
        <div class="bld-hint">Select a block in the email to edit its text, colours and links.</div>`;
    } else {
      const def = BLOCKS[b.type];
      this.props.innerHTML = `<div class="bld-props-head"><div class="t">${icon(def.icon)}${esc(def.label)}</div>
          <div class="row" style="gap:2px"><button class="icon-btn" data-p="dup" title="Duplicate">${icon('copy')}</button><button class="icon-btn danger" data-p="del" title="Delete">${icon('trash')}</button></div></div>
        ${def.fields.map((f) => this.fieldHtml(f, b[f[0]], 'blk')).join('')}
        ${['text', 'heading', 'callout', 'columns', 'footer', 'banner', 'coupon'].includes(b.type) ? '<div class="bld-tip"><code>{{name|বন্ধু}}</code> name with fallback · <code>**bold**</code> · <code>*italic*</code> · <code>[text](https://…)</code></div>' : ''}
        <details class="bld-section" ${hasCondition(b) ? 'open' : ''}><summary>${icon('chevR', 'sm')}Show only to some people</summary>
          <div class="bld-field"><label>Recipient column</label><input class="input" data-k="ifVar" data-scope="blk" value="${esc(b.ifVar || '')}" placeholder="e.g. plan"></div>
          <div class="bld-field"><label>Condition</label><select class="select" data-k="ifOp" data-scope="blk"><option value="">Always show</option>${IF_OPS.map(([v, l]) => `<option value="${v}" ${b.ifOp === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="bld-field"><label>Value</label><input class="input" data-k="ifVal" data-scope="blk" value="${esc(b.ifVal || '')}" placeholder="e.g. Free"></div>
          <div class="hint">Example: column <b>plan</b> is <b>Free</b> → only Free users see this block.</div>
        </details>
        <details class="bld-section"><summary>${icon('chevR', 'sm')}Spacing &amp; background</summary>
          ${COMMON_FIELDS.filter((f) => !(b.type === 'spacer' && f[0] !== 'bg')).map((f) => this.fieldHtml(f, b[f[0]] === '__accent__' ? s.accent : b[f[0]], 'blk')).join('')}
        </details>`;
      this.props.querySelector('[data-p="dup"]').onclick = () => this.duplicateBlock(b.id);
      this.props.querySelector('[data-p="del"]').onclick = () => this.removeBlock(b.id);
    }

    this.props.querySelectorAll('[data-k]').forEach((inp) => {
      inp.addEventListener(inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input', () => this.onField(inp));
    });
    this.props.querySelectorAll('[data-align]').forEach((btn) => btn.addEventListener('click', () => {
      const wrap = btn.closest('[data-alignfor]');
      wrap.querySelectorAll('[data-align]').forEach((x) => x.classList.toggle('on', x === btn));
      this.applyValue(wrap.dataset.scope, wrap.dataset.alignfor, btn.dataset.align);
    }));
    this.props.querySelectorAll('.color-pair').forEach((pair) => {
      const [picker, hex] = pair.querySelectorAll('input');
      picker.addEventListener('input', () => { hex.value = picker.value; });
      hex.addEventListener('input', () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) picker.value = hex.value; });
    });
    this.props.querySelectorAll('[data-upload]').forEach((btn) => btn.addEventListener('click', () => this.pickAndUpload(btn.dataset.upload)));
  }

  async pickAndUpload(key) {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp' });
    inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) return;
      const btn = this.props.querySelector(`[data-upload="${key}"]`);
      const old = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `${icon('refresh', 'spin sm')}`;
      try {
        const url = await this.uploadImage(f);
        const field = this.props.querySelector(`[data-k="${key}"][data-scope="blk"]`);
        field.value = url;
        this.applyValue('blk', key, url);
      } catch (e) {
        alert('Upload failed: ' + e.message);
      } finally {
        btn.disabled = false;
        btn.innerHTML = old;
      }
    };
    inp.click();
  }

  fieldHtml(field, value, scope) {
    return fieldHtml(field, value, scope, { canUpload: !!this.uploadImage });
  }

  onField(inp) {
    let v = inp.type === 'checkbox' ? inp.checked : inp.value;
    if (inp.type === 'number') v = inp.value === '' ? 0 : Number(inp.value);
    this.applyValue(inp.dataset.scope, inp.dataset.k, v);
  }

  applyValue(scope, key, v) {
    this.snapshotDebounced();
    if (scope === 'set') {
      this.design.settings[key] = v;
      this.renderCanvas();
    } else {
      const b = this.design.blocks.find((x) => x.id === this.sel);
      if (!b) return;
      b[key] = v;
      this.refreshBlock(b.id);
    }
    if (this.view !== 'edit') this.setView(this.view);
    this.onChange();
  }
}
