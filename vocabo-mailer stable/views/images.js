// Fix image links: every image of an email in its own row —
//   left  = what the HTML uses now (preview from your computer)
//   right = the online URL that will replace it (preview loaded from the web)
// Each row only ever replaces its own positions in the HTML.
import * as store from '../lib/store.js';
import { uid, renderTemplate } from '../lib/util.js';
import { findImageRefs, defaultUrl, applyReplacements, fixCanvaTags, leftovers, urlProblem, resolveLocal, withSlash, cleanUrl, DEFAULT_ASSET_BASE } from '../lib/assets.js';
import { state, nav } from '../ui/state.js';
import { $, $$, esc, icon, toast, confirmModal, openModal, download, slug, pickFolder, readDropped } from '../ui/kit.js';
import { htmlToText } from '../ui/shared.js';

let S = null; // the current fixing session

const IMG_FILE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i;
const KIND_LABEL = { src: 'image', background: 'background', css: 'CSS background', preload: 'preload', srcset: 'retina (srcset)' };

/**
 * Start a session. src = { html, name, fileName?, files?: Map(path→File), htmlDir?, template? (from the editor), wasDirty? }
 */
export function open(src) {
  if (S) S.urls.forEach((u) => URL.revokeObjectURL(u));
  const base = withSlash(state.settings.assetBase || DEFAULT_ASSET_BASE);
  const rows = findImageRefs(src.html);
  S = {
    id: uid(), ...src, base, rows, stage: 'map', previewMode: 'desktop',
    url: Object.fromEntries(rows.map((r) => [r.id, defaultUrl(base, r)])),
    online: {}, local: {}, urls: [],
    showOnline: !rows.some((r) => r.type !== 'online'),
  };
  attachFiles();
  return nav.go('images', { session: S.id });
}

function attachFiles() {
  S.local = {};
  for (const r of S.rows) {
    if (r.type === 'data') S.local[r.id] = { src: r.value };
    else if (r.type === 'online') S.local[r.id] = { src: r.value };
    else if (S.files) {
      const f = resolveLocal(r.value, S.htmlDir || '', S.files);
      if (f) { const u = URL.createObjectURL(f); S.urls.push(u); S.local[r.id] = { src: u, name: f.name }; }
      else S.local[r.id] = { missing: true };
    }
  }
}

/** Build a files map from a chosen / dropped folder and pick its HTML. Returns { html, fileName, htmlDir, files } or null. */
export async function readFolder(entries) {
  const htmls = entries.filter((e) => /\.html?$/i.test(e.path) && !/(^|\/)__MACOSX\//.test(e.path));
  if (!htmls.length) { toast('No .html file in that folder.', 'error'); return null; }
  let pick = htmls[0];
  if (htmls.length > 1) {
    pick = await new Promise((resolve) => {
      let chosen = null;
      openModal({
        title: 'Which email?',
        desc: 'This folder has more than one HTML file.',
        body: `<div class="stack" style="gap:8px">${htmls.map((h, i) => `<button class="btn" style="justify-content:flex-start" data-pick="${i}">${icon('code', 'sm')}${esc(h.path)}</button>`).join('')}</div>`,
        onClick: (e, close) => { const b = e.target.closest('[data-pick]'); if (b) { chosen = htmls[+b.dataset.pick]; close(); } },
        onClose: () => resolve(chosen),
      });
    });
    if (!pick) return null;
  }
  const files = new Map();
  for (const e of entries) if (IMG_FILE.test(e.path)) files.set(e.path.toLowerCase(), e.file);
  const htmlDir = pick.path.includes('/') ? pick.path.slice(0, pick.path.lastIndexOf('/')) : '';
  return { html: await pick.file.text(), fileName: pick.file.name, htmlDir, files };
}

const needsLink = (r) => r.type !== 'online';
const crumbs = (last) => [{ label: 'Templates', to: 'templates' }, { label: S.template ? (S.template.isNew ? 'New template' : S.template.name) : (S.name || 'Import') }, { label: last }];
const rowNo = (r) => S.rows.indexOf(r) + 1;

export async function render(params) {
  if (!S || params.session !== S.id) return nav.go('templates');
  return S.stage === 'map' ? mapStage() : previewStage();
}

// ---------------- stage 1: link every image ----------------
function mapStage() {
  const todo = S.rows.filter(needsLink);
  const online = S.rows.filter((r) => !needsLink(r));
  return {
    crumbs: crumbs('Fix image links'),
    title: 'Fix image links',
    sub: `${esc(S.fileName || S.name || 'Email')} · ${S.rows.length} image${S.rows.length === 1 ? '' : 's'}${todo.length ? ` · <b>${todo.length}</b> need an online link` : ' · all already online'}`,
    actions: `<button class="btn ghost" data-a="cancel">Cancel</button>
      <button class="btn" data-a="recheck" title="Load every online preview again (after a new deploy)">${icon('refresh')}Check again</button>
      <button class="btn primary" data-a="replace">${icon('wand')}Replace & Preview</button>`,
    body: `
      <div class="card card-pad fx-top">
        <div class="field" style="margin:0;flex:1;min-width:280px">
          <label class="label">Base URL <span class="opt">· every online link starts with this</span></label>
          <input class="input mono" id="fx-base" value="${esc(S.base)}">
        </div>
        <div class="fx-src">
          ${S.files ? `<div class="small"><span style="color:var(--brand)">${icon('checkCircle', 'sm')}</span> Local previews from <b>${esc(S.htmlDir || 'your folder')}</b></div>`
            : `<div class="small muted">${icon('info', 'sm')} Choose the email’s folder to see the images from your computer.</div>`}
          <button class="btn sm" data-a="folder">${icon('folder', 'sm')}${S.files ? 'Choose another folder' : 'Choose folder'}</button>
        </div>
      </div>
      <div class="fx-help small muted">${icon('info', 'sm')} Upload the images to your GitHub repo, then type each file’s name at the end of its link. Compare the two previews in the same row — they must be the same picture.</div>
      ${todo.length ? `<div class="fx-list">${todo.map(rowHtml).join('')}</div>` : ''}
      ${online.length ? `<div class="card collapse ${S.showOnline ? 'open' : ''}" id="fx-online" style="margin-top:16px">
        <div class="collapse-head" data-a="toggle-online">${icon('chevR', 'chev')}<div><div class="b">Already online (${online.length})</div><div class="small muted">These already use https:// links. Change a link only if you want to swap the image.</div></div></div>
        <div class="collapse-body"><div class="fx-list" style="padding:14px">${online.map(rowHtml).join('')}</div></div></div>` : ''}
      <div class="fx-foot card">
        <div id="fx-count" class="small"></div><span class="spacer"></span>
        <button class="btn primary" data-a="replace">${icon('wand')}Replace & Preview</button>
      </div>`,
    mount() {
      for (const r of S.rows) { paintLocal(r); loadOnline(r); }
      const base = $('#fx-base');
      base.addEventListener('change', () => setBase(base.value));
      updateCount();
      dropOnPage();
    },
    onInput(e) {
      const inp = e.target.closest('[data-url]');
      if (!inp) return;
      S.url[inp.dataset.url] = inp.value;
      state.dirty = true;
      const r = S.rows.find((x) => x.id === inp.dataset.url);
      setRowState(r, 'typing');
      debouncedLoad(r);
      updateCount();
    },
    async onClick(e) {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      switch (b.dataset.a) {
        case 'cancel': return leave();
        case 'folder': return chooseFolder();
        case 'recheck': S.bust = Date.now(); S.rows.forEach((r) => loadOnline(r)); return toast('Checking every link again…');
        case 'replace': return replace();
        case 'toggle-online': S.showOnline = !S.showOnline; return $('#fx-online').classList.toggle('open', S.showOnline);
        case 'reset': { const r = S.rows.find((x) => x.id === b.dataset.id); S.url[r.id] = defaultUrl(S.base, r); const i = $(`[data-url="${r.id}"]`); i.value = S.url[r.id]; i.focus(); loadOnline(r); return updateCount(); }
        case 'dl-data': { const r = S.rows.find((x) => x.id === b.dataset.id); return download(r.dataName, await (await fetch(r.value)).blob()); }
      }
    },
  };
}

function rowHtml(r) {
  const n = rowNo(r);
  const label = r.type === 'data' ? `Embedded image (${esc(r.dataName)})` : esc(r.value);
  const meta = [r.where, r.size, r.alt ? `alt “${esc(r.alt)}”` : '', r.refs.length > 1 ? `used ${r.refs.length}×` : ''].filter(Boolean).join(' · ');
  return `<div class="fx-row" id="row-${r.id}" data-row="${r.id}">
    <div class="fx-n">${n}</div>
    <div class="fx-side">
      <div class="fx-cap">${r.type === 'online' ? 'Current link' : 'Now in the HTML'}</div>
      <div class="fx-pv" id="lp-${r.id}"></div>
      <div class="fx-path mono" title="${esc(r.value.slice(0, 300))}">${label}</div>
      <div class="xs muted">${meta}${r.kinds.length ? ` · ${r.kinds.map((k) => KIND_LABEL[k] || k).join(', ')}` : ''}</div>
      ${r.type === 'data' ? `<button class="btn sm" data-a="dl-data" data-id="${r.id}" style="margin-top:8px;align-self:flex-start">${icon('download', 'sm')}Download this image</button>` : ''}
    </div>
    <div class="fx-arrow">${icon('arrowR')}</div>
    <div class="fx-side">
      <div class="fx-cap">Online link (replaces row ${n} only)</div>
      <div class="fx-pv" id="op-${r.id}"></div>
      <div class="input-group"><input class="input mono" data-url="${r.id}" value="${esc(S.url[r.id])}" spellcheck="false" autocomplete="off">
        <button class="btn" data-a="reset" data-id="${r.id}" title="Start again from the base URL">${icon('undo', 'sm')}</button></div>
      <div class="fx-status xs" id="st-${r.id}"></div>
    </div>
  </div>`;
}

function paintLocal(r) {
  const el = $(`#lp-${r.id}`);
  if (!el) return;
  const l = S.local[r.id];
  if (!l) el.innerHTML = `<div class="fx-empty">${icon('folder')}<span>Choose the folder<br>to preview</span></div>`;
  else if (l.missing) el.innerHTML = `<div class="fx-empty warn">${icon('alert')}<span>Not found in the folder</span></div>`;
  else {
    el.innerHTML = `<img alt="" src="${esc(l.src)}"><span class="fx-dim"></span>`;
    const img = el.querySelector('img');
    img.onload = () => { el.querySelector('.fx-dim').textContent = `${img.naturalWidth}×${img.naturalHeight}`; };
    img.onerror = () => { el.innerHTML = `<div class="fx-empty warn">${icon('alert')}<span>Can’t show this file</span></div>`; };
  }
}

const loaders = {};
function debouncedLoad(r) {
  clearTimeout(loaders[r.id]);
  loaders[r.id] = setTimeout(() => loadOnline(r), 500);
}

function setRowState(r, st, extra = {}) {
  S.online[r.id] = { state: st, ...extra };
  const s = $(`#st-${r.id}`);
  const pv = $(`#op-${r.id}`);
  const row = $(`#row-${r.id}`);
  if (!s || !pv) return;
  row.classList.toggle('bad', st === 'error');
  row.classList.toggle('ok', st === 'ok');
  if (st === 'empty') { pv.innerHTML = `<div class="fx-empty">${icon('image')}<span>Type the file name<br>to see it here</span></div>`; s.innerHTML = `<span class="muted">${esc(extra.msg || 'Add the file name')}</span>`; }
  if (st === 'typing' || st === 'loading') s.innerHTML = `<span class="muted">${icon('refresh', 'sm spin')} Loading…</span>`;
  if (st === 'error') { pv.innerHTML = `<div class="fx-empty bad">${icon('x')}<span>Not loading</span></div>`; s.innerHTML = `<span style="color:var(--danger)">${icon('alertCircle', 'sm')} Can’t load this link — check the name (capital letters count) or wait for the deploy, then “Check again”.</span>`; }
  if (st === 'ok') s.innerHTML = `<span style="color:var(--brand)">${icon('checkCircle', 'sm')} Loads · ${extra.w}×${extra.h}</span> <span class="muted">— is it the same picture as on the left?</span>`;
}

function loadOnline(r) {
  const raw = (S.url[r.id] || '').trim();
  const problem = urlProblem(r, raw);
  if (problem) return setRowState(r, 'empty', { msg: problem });
  const url = cleanUrl(raw);
  setRowState(r, 'loading');
  const pv = $(`#op-${r.id}`);
  const img = new Image();
  const want = url;
  img.onload = () => {
    if (cleanUrl(S.url[r.id]) !== want) return;
    pv.innerHTML = '';
    pv.append(img);
    pv.insertAdjacentHTML('beforeend', `<span class="fx-dim">${img.naturalWidth}×${img.naturalHeight}</span>`);
    setRowState(r, 'ok', { w: img.naturalWidth, h: img.naturalHeight });
    updateCount();
  };
  img.onerror = () => { if (cleanUrl(S.url[r.id]) === want) { setRowState(r, 'error'); updateCount(); } };
  img.src = S.bust ? `${url}${url.includes('?') ? '&' : '?'}check=${S.bust}` : url;
}

function updateCount() {
  const todo = S.rows.filter(needsLink);
  const ok = todo.filter((r) => S.online[r.id]?.state === 'ok').length;
  const el = $('#fx-count');
  if (el) el.innerHTML = todo.length ? `<b>${ok}</b> of ${todo.length} images linked and loading` : 'All images already use online links.';
}

function setBase(v) {
  const nb = withSlash(v.trim() || DEFAULT_ASSET_BASE);
  for (const r of S.rows.filter(needsLink)) {
    if (S.url[r.id] === defaultUrl(S.base, r) || S.url[r.id].startsWith(S.base)) {
      S.url[r.id] = S.url[r.id] === defaultUrl(S.base, r) ? defaultUrl(nb, r) : nb + S.url[r.id].slice(S.base.length);
      const i = $(`[data-url="${r.id}"]`);
      if (i) i.value = S.url[r.id];
      loadOnline(r);
    }
  }
  S.base = nb;
  $('#fx-base').value = nb;
}

async function chooseFolder(entries) {
  entries ||= await pickFolder();
  if (!entries?.length) return;
  const f = await readFolder(entries);
  if (!f) return;
  S.files = f.files;
  S.htmlDir = f.htmlDir;
  attachFiles();
  S.rows.forEach(paintLocal);
  const found = S.rows.filter((r) => r.type === 'local' && S.local[r.id]?.src).length;
  toast(`Folder loaded — ${found} of ${S.rows.filter((r) => r.type === 'local').length} images found`, 'ok');
  nav.refresh();
}

function dropOnPage() {
  const el = $('#content');
  el.ondragover = (e) => { e.preventDefault(); };
  el.ondrop = async (e) => { e.preventDefault(); if (!S) return; const entries = await readDropped(e.dataTransfer); if (entries.some((x) => IMG_FILE.test(x.path))) chooseFolder(entries); };
}

async function replace() {
  const errors = [];
  const warns = [];
  const items = [];
  const seen = {};
  for (const r of S.rows) {
    const url = (S.url[r.id] || '').trim();
    if (r.type === 'online' && url === r.value) continue; // unchanged
    const p = urlProblem(r, url);
    if (p) { errors.push([r, p]); continue; }
    const st = S.online[r.id]?.state;
    if (st === 'error') warns.push(`Row ${rowNo(r)}: the online link does not load.`);
    else if (st !== 'ok') warns.push(`Row ${rowNo(r)}: the online preview has not loaded yet.`);
    const key = cleanUrl(url).toLowerCase();
    if (seen[key]) warns.push(`Rows ${rowNo(seen[key])} and ${rowNo(r)} use the same online link — usually a copy-paste mistake.`);
    else seen[key] = r;
    items.push({ refs: r.refs, url });
  }
  if (errors.length) {
    errors.forEach(([r]) => $(`#row-${r.id}`)?.classList.add('bad'));
    const [r, p] = errors[0];
    if (r.type === 'online' && !S.showOnline) { S.showOnline = true; $('#fx-online')?.classList.add('open'); }
    $(`#row-${r.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    $(`[data-url="${r.id}"]`)?.focus();
    return toast(`Row ${rowNo(r)}: ${p}${errors.length > 1 ? ` (and ${errors.length - 1} more row${errors.length > 2 ? 's' : ''})` : ''}`, 'error');
  }
  if (warns.length && !(await confirmModal('Replace anyway?', `<ul style="margin:6px 0 0;padding-left:18px;line-height:1.8">${warns.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`, 'Replace anyway'))) return;

  let html;
  try { html = applyReplacements(S.html, items); } catch (err) { return toast(err.message, 'error'); }
  const canva = fixCanvaTags(html);
  S.result = {
    html: canva.html, canva,
    replacedRows: items.length,
    replacedSpots: items.reduce((n, it) => n + it.refs.length, 0),
    left: leftovers(canva.html),
  };
  S.stage = 'preview';
  window.scrollTo(0, 0);
  nav.refresh();
}

// ---------------- stage 2: check the whole email, then save ----------------
function previewStage() {
  const R = S.result;
  const done = [
    `${R.replacedRows} image link${R.replacedRows === 1 ? '' : 's'} replaced in ${R.replacedSpots} place${R.replacedSpots === 1 ? '' : 's'}`,
    R.canva.prefs ? `“Update your preferences” now opens your unsubscribe page` : '',
    R.canva.viewIn ? `“View email in browser” link removed (it needs separate hosting)` : '',
  ].filter(Boolean);
  return {
    crumbs: crumbs('Check & save'),
    title: 'Check the email',
    sub: 'This is exactly what recipients will see — every image now loads from its online link.',
    actions: `<button class="btn ghost" data-a="back">${icon('chevL')}Back to links</button>
      <button class="btn" data-a="dl">${icon('download')}Download HTML</button>
      <button class="btn primary" data-a="save">${icon('save')}Save template</button>`,
    body: `
      <div class="fx-prev">
        <div class="preview-pane" style="position:static">
          <div class="row" style="margin-bottom:10px">
            <div class="seg">
              <button data-pm="desktop" class="${S.previewMode === 'desktop' ? 'on' : ''}">${icon('monitor', 'sm')}Desktop</button>
              <button data-pm="mobile" class="${S.previewMode === 'mobile' ? 'on' : ''}">${icon('phone', 'sm')}Mobile</button>
            </div>
          </div>
          <div class="preview-frame ${S.previewMode}" id="fx-pv"><iframe sandbox="allow-popups" id="fx-frame"></iframe></div>
        </div>
        <div class="stack" style="gap:16px">
          <div class="card card-pad">
            <div class="b" style="margin-bottom:10px">What changed</div>
            <div class="checks">${done.map((d) => `<div class="chk ok">${icon('checkCircle')}<span>${esc(d)}</span></div>`).join('')}
              ${R.left.length ? R.left.map((r) => `<div class="chk error">${icon('alertCircle')}<span>Still not online: ${esc(r.type === 'data' ? 'an embedded image' : r.value)}</span></div>`).join('')
                : `<div class="chk ok">${icon('checkCircle')}<span>No local image paths left</span></div>`}
            </div>
          </div>
          ${S.template ? '' : `<div class="card card-pad"><div class="field" style="margin:0"><label class="label">Template name</label><input class="input" id="fx-name" value="${esc(S.name || 'Untitled template')}"></div></div>`}
          <div class="small muted">${icon('info', 'sm')} Your original file on the computer is not changed.</div>
        </div>
      </div>`,
    mount() {
      $('#fx-frame').srcdoc = renderTemplate(S.result.html, { unsubscribe: '#' }, { html: true });
    },
    onSave: save,
    async onClick(e) {
      const pm = e.target.closest('[data-pm]');
      if (pm) { S.previewMode = pm.dataset.pm; $$('[data-pm]').forEach((x) => x.classList.toggle('on', x === pm)); $('#fx-pv').className = `preview-frame ${S.previewMode}`; return; }
      const b = e.target.closest('[data-a]');
      if (!b) return;
      if (b.dataset.a === 'back') { S.stage = 'map'; return nav.refresh(); }
      if (b.dataset.a === 'dl') return download(`${slug(S.template?.name || $('#fx-name')?.value || S.name || 'email')}.html`, S.result.html, 'text/html');
      if (b.dataset.a === 'save') return save();
    },
  };
}

async function save() {
  const html = S.result.html;
  let t;
  if (S.template) {
    t = { ...S.template, html, text: htmlToText(html), updatedAt: Date.now() };
    delete t.isNew;
  } else {
    t = {
      id: uid(), name: ($('#fx-name')?.value || '').trim() || S.name || 'Untitled template', subject: '', preheader: '',
      html, text: htmlToText(html), mode: 'smart', createdAt: Date.now(), updatedAt: Date.now(),
    };
  }
  await store.saveTemplate(t);
  await store.addVersion(t);
  store.addLog('info', `Fixed ${S.result.replacedRows} image link(s) in “${t.name}”`);
  toast('Template saved with online image links', 'ok');
  state.dirty = false;
  finish();
  nav.go('editor', { template: t });
}

async function leave() {
  if (state.dirty && !(await confirmModal('Leave without replacing?', 'The links you typed will be lost.', 'Leave', true))) return;
  state.dirty = false;
  const s = S;
  finish();
  if (s.template) {
    await nav.go('editor', { template: s.template });
    if (s.wasDirty) state.dirty = true;
  } else nav.go('templates');
}

function finish() {
  if (!S) return;
  S.urls.forEach((u) => URL.revokeObjectURL(u));
  $('#content').ondragover = null;
  $('#content').ondrop = null;
  S = null;
}
