import * as store from '../lib/store.js';
import * as cloud from '../lib/cloud.js';
import { renderTemplate, withPreheader, findVariables, isEmail } from '../lib/util.js';
import { LAYOUTS, designFromLayout, renderEmail, designWarnings } from '../lib/builder.js';
import { runChecks } from '../lib/checks.js';
import { Builder } from '../builder-ui.js';
import { SmartEditor } from '../smart-ui.js';
import { importSmart } from '../lib/smart/segment.js';
import { assemble } from '../lib/smart/assemble.js';
import { state, nav } from '../ui/state.js';
import { $, $$, esc, icon, toast, confirmModal, openModal, pickFiles, download, debounce, withBusy, checksHtml, scoreRing, timeAgo, slug, compressImage } from '../ui/kit.js';
import { htmlToText, sendTestEmails, openGmailDraft, accountOptions } from '../ui/shared.js';
import { layoutGridHtml } from './templates.js';
import { findImageRefs, fixCanvaTags } from '../lib/assets.js';
import * as images from './images.js';

let t = null;
let builder = null;
let smartEd = null;
let smartLevel = 1;
let previewMode = 'desktop';
let dark = false;

export async function render(params) {
  t = structuredClone(params.template || (params.id ? await store.getTemplate(params.id) : null));
  if (!t) return nav.go('templates');
  t.mode ||= t.design ? 'visual' : 'smart';
  // imported / code templates open in Smart edit until the user saves them from Custom HTML
  if (t.mode === 'code' && !t.design && !t.smart && t.html?.trim()) t.mode = 'smart';
  smartEd = null;
  const testTo = state.settings.testEmails || state.account?.email || '';

  return {
    crumbs: [{ label: 'Templates', to: 'templates' }, { label: t.isNew ? 'New template' : t.name }],
    title: `<span id="title-name">${esc(t.name)}</span>${t.isNew ? '<span class="badge plain">Not saved yet</span>' : ''}`,
    actions: `
      ${t.isNew ? '' : `<button class="btn" data-a="history">${icon('history')}History</button>`}
      <button class="btn" data-a="download">${icon('download')}Download</button>
      <button class="btn primary" data-a="save">${icon('save')}Save <span class="kbd" style="background:transparent;color:#d3eddf;border-color:rgba(255,255,255,.35)">Ctrl S</span></button>`,
    body: `
      <div class="card card-pad" style="margin-bottom:16px">
        <div class="meta-bar">
          <div class="field"><label class="label">Template name</label><input class="input" id="f-name" value="${esc(t.name)}"></div>
          <div class="field"><label class="label">Subject line</label><input class="input" id="f-subject" value="${esc(t.subject)}" placeholder="{{name|বন্ধু}}, Premium-এ ফিরে এসো — ৬০% ছাড়"></div>
          <div class="field"><label class="label">Preview text <span class="opt">· shown after the subject</span></label><input class="input" id="f-pre" value="${esc(t.preheader || '')}" placeholder="One short line that makes people open"></div>
        </div>
      </div>
      <div class="row" style="margin-bottom:14px">
        <div class="seg" id="mode-seg">
          ${t.design ? `<button data-mode="visual" class="${t.mode === 'visual' ? 'on' : ''}">${icon('palette', 'sm')}Visual builder</button>`
            : `<button data-mode="smart" class="${t.mode === 'smart' ? 'on' : ''}">${icon('wand', 'sm')}Smart edit</button>`}
          <button data-mode="code" class="${t.mode === 'code' ? 'on' : ''}">${icon('code', 'sm')}Custom HTML</button>
          ${t.design ? '' : `<button data-mode="visual" class="${t.mode === 'visual' ? 'on' : ''}" title="Start a new design from a builder layout">${icon('palette', 'sm')}New design</button>`}
        </div>
        <span class="spacer"></span>
        <span class="small muted">Variables: <span id="vars"></span></span>
      </div>
      <div id="mode-area"></div>
      <div class="below-grid">
        <div class="card">
          <div class="card-head"><div id="score"></div><div><div class="t">Pre-send check</div><div class="d">Things that break the design in Gmail or push mail to Spam</div></div></div>
          <div class="card-body"><div class="checks" id="checks"></div></div>
        </div>
        <div class="card">
          <div class="card-head"><div class="icon-tile blue">${icon('flask')}</div><div><div class="t">Test before you send</div><div class="d">Open the test in Gmail on your computer and phone.</div></div></div>
          <div class="card-body">
            <div class="grid g2" style="gap:0 12px">
              <div class="field"><label class="label">Send a test to</label><input class="input" id="f-test" value="${esc(testTo)}" placeholder="you@gmail.com, teammate@outlook.com"></div>
              <div class="field"><label class="label">From account</label><select class="select" id="f-acct"></select></div>
            </div>
            <div class="row">
              <button class="btn primary" data-a="test">${icon('send')}Send test</button>
              <button class="btn" data-a="draft">${icon('mail')}Open as Gmail draft</button>
              <button class="btn ghost" data-a="spam">${icon('shield')}Spam score test</button>
            </div>
          </div>
        </div>
      </div>`,
    mount() {
      const refresh = debounce(update, 250);
      ['#f-name', '#f-subject', '#f-pre'].forEach((s) => $(s).addEventListener('input', () => {
        state.dirty = true;
        if (s === '#f-name') $('#title-name').textContent = $('#f-name').value || 'Untitled template';
        refresh();
      }));
      renderModeArea();
      accountOptions(state.settings.defaultAccountId || 'gmail').then((o) => { if ($('#f-acct')) $('#f-acct').innerHTML = o; });
    },
    onSave: save,
    async onClick(e) {
      const lay = e.target.closest('[data-layout]');
      if (lay) return chooseLayout(lay.dataset.layout);
      const m = e.target.closest('[data-mode]');
      if (m) return switchMode(m.dataset.mode);
      const pm = e.target.closest('[data-pmode]');
      if (pm) {
        if (pm.dataset.pmode === 'dark') { dark = !dark; pm.classList.toggle('on', dark); }
        else { previewMode = pm.dataset.pmode; $$('[data-pmode]:not([data-pmode="dark"])').forEach((x) => x.classList.toggle('on', x === pm)); }
        $('#pv').className = `preview-frame ${previewMode}${dark ? ' dark' : ''}`;
        return;
      }
      const b = e.target.closest('[data-a]');
      if (!b) return;
      switch (b.dataset.a) {
        case 'save': return save();
        case 'download': { const r = read(); return download(`${slug(r.name)}.html`, r.html, 'text/html'); }
        case 'replace': {
          const [f] = await pickFiles('.html,.htm');
          if (f) { $('#f-html').value = await f.text(); state.dirty = true; update(); }
          return;
        }
        case 'test': return withBusy(b, async () => { const tos = await sendTestEmails(read(), $('#f-test').value, { account: await store.resolveAccount($('#f-acct').value) }); toast(`Test sent to ${tos.join(', ')} — check the inbox (and Spam).`, 'ok'); store.addLog('info', `Test email “${read().name}” sent to ${tos.join(', ')}`); });
        case 'draft': return withBusy(b, async () => { await openGmailDraft(read(), $('#f-test').value); toast('Draft opened in Gmail. Send it without editing the body — Gmail’s editor can change custom HTML.', 'ok'); });
        case 'spam': return spamTest();
        case 'fix-images': {
          const r = read();
          if (!findImageRefs(r.html).length) return toast('This email has no images.', 'error');
          const wasDirty = state.dirty;
          state.dirty = false;
          return images.open({ html: r.html, name: r.name, template: r, wasDirty });
        }
        case 'history': return history();
        case 'fix-canva': {
          const cur = read();
          const fixed = fixCanvaTags(cur.html);
          Object.assign(t, cur, { html: fixed.html, smart: null });
          state.dirty = true;
          renderModeArea();
          return toast(`Fixed: “Update preferences” now opens your unsubscribe page${fixed.viewIn ? ', “View in browser” removed' : ''}.`, 'ok');
        }
      }
    },
  };
}

function uploader() {
  const s = state.settings;
  if (!store.cloudOn(s) || !s.tracking.images) return null;
  return async (file) => {
    const blob = await compressImage(file);
    const url = await cloud.uploadImage(s.tracking, blob);
    store.addLog('info', `Uploaded image ${file.name}`);
    return url;
  };
}

/** The smart model for the current HTML (re-detected when the HTML changed elsewhere). */
function smartFor(html) {
  if (t.smart && assemble(t.smart) === html) { smartLevel = t.smartLevel || 1; return t.smart; }
  const r = importSmart(html || '');
  if (!r) return null;
  smartLevel = r.level;
  return r.smart;
}

function renderModeArea() {
  const area = $('#mode-area');
  builder = null;
  if (smartEd) { smartEd.destroy(); smartEd = null; }
  if (t.mode === 'smart') {
    const sm = smartFor(t.html);
    if (!sm) {
      t.mode = 'code';
      $$('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === 'code'));
      toast('This HTML could not be opened in Smart edit — showing Custom HTML instead.', 'error');
      return renderModeArea();
    }
    t.smart = sm;
    const canvaTags = /\{\{\s*(view_in_browser|update_preferences|manage_preferences|webversion)\s*\}\}/i.test(t.html || '');
    area.innerHTML = `${canvaTags ? `<div class="alert warn" style="margin-bottom:12px">${icon('alert')}<div style="flex:1"><div class="t">Canva footer links won’t work</div>“View in browser” and “Update preferences” use Canva tags that only work inside Canva.</div><button class="btn sm primary" data-a="fix-canva">${icon('wand', 'sm')}Fix footer links</button></div>` : ''}${smartLevel === 2 ? `<div class="alert info" style="margin-bottom:12px">${icon('info')}<div>This email has no clear sections, so it opens as one piece. You can still edit every text, image, button and colour.</div></div>` : ''}
      <div id="img-alert"></div>
      <div id="smart-root"></div>
      <div class="row" style="margin-top:10px;justify-content:flex-end"><button class="btn sm ghost" data-a="fix-images">${icon('image', 'sm')}Fix image links</button></div>`;
    smartEd = new SmartEditor($('#smart-root'), sm, {
      onChange: debounce(() => { state.dirty = true; update(); }, 250),
      uploadImage: uploader(),
      assetBase: state.settings.assetBase,
    });
    update();
    return;
  }
  if (t.mode === 'visual') {
    if (!t.design) {
      area.innerHTML = `<div class="card"><div class="card-head"><div class="icon-tile">${icon('palette')}</div><div><div class="t">Start the visual design from a layout</div>
        <div class="d">${t.html?.trim() ? 'Your current HTML will be replaced by the layout you pick — download it first if you need it.' : 'Every block can be edited, moved or removed afterwards.'}</div></div></div>
        <div class="card-body">${layoutGridHtml(false)}</div></div>`;
    } else {
      area.innerHTML = '<div id="bld-root"></div>';
      builder = new Builder($('#bld-root'), t.design, {
        onChange: debounce(() => { state.dirty = true; update(); }, 200),
        uploadImage: uploader(),
      });
    }
  } else {
    area.innerHTML = `
      <div class="editor-split">
        <div class="card">
          <div class="card-head"><div><div class="t">HTML</div><div class="d">${t.design ? 'Generated from the visual builder — edits here won’t update the visual design.' : 'Paste the HTML exported from Canva, or load the file.'}</div></div>
            <div class="actions"><button class="btn sm" data-a="fix-images" title="Replace image links with online URLs">${icon('image', 'sm')}Fix images</button><button class="btn sm" data-a="replace">${icon('fileUp', 'sm')}Load file</button></div></div>
          <div id="img-alert"></div>
          <div class="card-body"><textarea class="textarea code" id="f-html" spellcheck="false" style="min-height:560px" placeholder="<!DOCTYPE html>…">${esc(t.html)}</textarea></div>
        </div>
        <div class="preview-pane">
          <div class="row" style="margin-bottom:10px">
            <div class="seg">
              <button data-pmode="desktop" class="${previewMode === 'desktop' ? 'on' : ''}">${icon('monitor', 'sm')}Desktop</button>
              <button data-pmode="mobile" class="${previewMode === 'mobile' ? 'on' : ''}">${icon('phone', 'sm')}Mobile</button>
            </div>
            <div class="seg"><button data-pmode="dark" class="${dark ? 'on' : ''}" title="Approximate Gmail dark mode">${icon('moon', 'sm')}Dark</button></div>
          </div>
          <div class="inbox-mock"><span class="avatar">${esc((state.settings.fromName || 'V')[0])}</span><div style="min-width:0;flex:1"><div class="row nowrap" style="gap:8px"><b class="small">${esc(state.settings.fromName)}</b><span class="spacer"></span><span class="xs muted">now</span></div><div class="subj ellipsis" id="m-subj"></div><div class="pre ellipsis" id="m-pre"></div></div></div>
          <div class="preview-frame ${previewMode}${dark ? ' dark' : ''}" id="pv"><iframe sandbox="allow-popups" id="pv-frame"></iframe></div>
        </div>
      </div>`;
    const refresh = debounce(update, 200);
    $('#f-html').addEventListener('input', () => { state.dirty = true; refresh(); });
    $('#f-html').addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); } });
  }
  update();
}

function read() {
  const out = { ...t, name: $('#f-name').value.trim() || 'Untitled template', subject: $('#f-subject').value, preheader: $('#f-pre').value };
  if (t.mode === 'visual' && builder) {
    out.design = builder.getDesign();
    out.html = renderEmail(out.design, out.name);
  } else if (t.mode === 'smart' && smartEd) {
    out.smart = smartEd.getModel();
    out.html = assemble(out.smart);
  } else if (t.mode === 'code' && $('#f-html')) out.html = $('#f-html').value;
  return out;
}

function update() {
  const r = read();
  if ($('#pv-frame')) {
    $('#pv-frame').srcdoc = renderTemplate(withPreheader(r.html, r.preheader), { unsubscribe: '#' }, { html: true });
    $('#m-subj').textContent = renderTemplate(r.subject, {}) || '(no subject)';
    $('#m-pre').textContent = renderTemplate(r.preheader, {}) || '';
  }
  if ($('#img-alert')) {
    const bad = findImageRefs(r.html).filter((x) => x.type !== 'online').length;
    $('#img-alert').innerHTML = bad ? `<div class="alert warn" style="margin:0 20px 4px">${icon('alert')}<div style="flex:1"><div class="t">${bad} image${bad === 1 ? '' : 's'} still point to files on your computer</div>Recipients would see broken images. Give each one its online link.</div><button class="btn sm primary" data-a="fix-images">${icon('wand', 'sm')}Fix images</button></div>` : '';
  }
  const vars = findVariables(r.html, r.subject, r.preheader).filter((v) => v !== 'unsubscribe');
  $('#vars').innerHTML = vars.length ? vars.map((v) => `<span class="chip var">{{${esc(v)}}}</span>`).join(' ') : 'none';
  let res;
  if (r.mode === 'visual' && !r.design) res = { items: [{ level: 'info', msg: 'Pick a layout to start.' }], score: 0 };
  else {
    res = runChecks(r);
    if (r.mode === 'visual' && r.design) {
      const extra = designWarnings(r.design);
      res.items = [...extra, ...res.items.filter((i) => i.level !== 'ok')];
      res.score = Math.max(0, res.score - extra.filter((i) => i.level === 'error').length * 25 - extra.filter((i) => i.level === 'warn').length * 8);
      if (!res.items.length) res.items.push({ level: 'ok', msg: 'No problems found.' });
    }
  }
  $('#checks').innerHTML = checksHtml(res.items);
  $('#score').innerHTML = scoreRing(res.score);
}

async function switchMode(mode) {
  if (t.mode === mode) return;
  const cur = read();
  if (mode === 'smart') {
    Object.assign(t, cur, { mode: 'smart' });
    if (t.smart && assemble(t.smart) !== t.html) toast('The HTML changed, so the sections were detected again.', '');
    $$('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    return renderModeArea();
  }
  if (mode === 'code') {
    Object.assign(t, cur, { mode: 'code' });
    t.codeFromDesign = t.design ? t.html : null;
  } else {
    if (t.design && t.codeFromDesign && cur.html !== t.codeFromDesign &&
      !(await confirmModal('Switch to the visual builder?', 'Your HTML edits will be replaced by the visual design.', 'Switch', true))) return;
    Object.assign(t, { name: cur.name, subject: cur.subject, preheader: cur.preheader, mode: 'visual' });
    if (!t.design) t.html = cur.html;
  }
  $$('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  renderModeArea();
}

async function chooseLayout(key) {
  if (key === '__code') return;
  if (t.html?.trim() && !t.design && !(await confirmModal('Replace the HTML?', 'The current HTML will be replaced by this layout.', 'Use layout', true))) return;
  const L = LAYOUTS[key];
  t.design = designFromLayout(key);
  if (!$('#f-subject').value) $('#f-subject').value = L.subject;
  if (!$('#f-pre').value) $('#f-pre').value = L.preheader;
  state.dirty = true;
  renderModeArea();
}

async function save() {
  const r = read();
  if (r.mode === 'visual' && !r.design) return toast('Pick a layout first, or switch to Custom HTML.', 'error');
  const wasNew = r.isNew;
  delete r.isNew;
  r.text = htmlToText(r.html);
  r.updatedAt = Date.now();
  if (r.mode === 'code' && r.design && r.html !== r.codeFromDesign) { delete r.design; r.codeFromDesign = null; }
  await store.saveTemplate(r);
  await store.addVersion(r);
  t = r;
  state.dirty = false;
  toast('Template saved', 'ok');
  if (wasNew) { store.addLog('info', `Created template “${r.name}”`); nav.go('editor', { template: r }); }
}

async function history() {
  const versions = await store.getVersions(t.id);
  const m = openModal({
    title: 'Version history',
    desc: 'The last 15 saves of this template. Restoring loads it into the editor — save to keep it.',
    size: 'mid',
    body: versions.length ? `<div class="table-wrap" style="border:1px solid var(--border);border-radius:12px"><table class="table"><thead><tr><th>Saved</th><th>Subject</th><th></th></tr></thead><tbody>
      ${versions.map((v, i) => `<tr><td><div class="t1">${new Date(v.at).toLocaleString()}</div><div class="t2">${timeAgo(v.at)}${i === 0 ? ' · current' : ''}</div></td><td class="small">${esc(v.subject || '—')}</td>
        <td style="text-align:right"><button class="btn sm" data-restore="${i}">${icon('retry', 'sm')}Restore</button></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="muted">No saved versions yet.</div>',
    onClick: (e, close) => {
      const b = e.target.closest('[data-restore]');
      if (!b) return;
      const v = versions[+b.dataset.restore];
      close();
      state.dirty = false;
      nav.go('editor', { template: { ...t, name: v.name, subject: v.subject, preheader: v.preheader, html: v.html, design: v.design || undefined, mode: v.mode || (v.design ? 'visual' : 'code') } }).then(() => { state.dirty = true; toast('Version loaded — click Save to keep it.', 'ok'); });
    },
  });
  return m;
}

function spamTest() {
  const m = openModal({
    title: 'Spam score test',
    desc: 'mail-tester.com checks your email against real spam filters and gives a score out of 10. Free, 3 tests a day.',
    size: 'mid',
    body: `<ol class="text-2" style="margin:0 0 16px;padding-left:18px;line-height:1.9">
        <li>Open <a href="https://www.mail-tester.com" target="_blank">mail-tester.com ${icon('external', 'sm')}</a> and copy the address it shows.</li>
        <li>Paste it below and click <b>Send</b>.</li>
        <li>Go back to mail-tester and click <b>Then check your score</b>. Aim for 8/10 or more.</li></ol>
      <div class="field"><label class="label">mail-tester address</label><input class="input mono" id="mt-addr" placeholder="test-abc123@srv1.mail-tester.com"></div>`,
    foot: `<button class="btn" data-close>Close</button><button class="btn primary" data-mt>${icon('send')}Send</button>`,
    onClick: (e) => {
      const b = e.target.closest('[data-mt]');
      if (!b) return;
      const addr = m.el.querySelector('#mt-addr').value.trim();
      if (!isEmail(addr)) return toast('Paste the address from mail-tester.com', 'error');
      withBusy(b, async () => { await sendTestEmails(read(), addr, { account: await store.resolveAccount($('#f-acct')?.value || 'gmail') }); toast('Sent — now check your score on mail-tester.com', 'ok'); });
    },
  });
}
