import * as store from '../lib/store.js';
import { uid, renderTemplate } from '../lib/util.js';
import { LAYOUTS, designFromLayout, renderEmail } from '../lib/builder.js';
import { state, nav } from '../ui/state.js';
import { $, esc, icon, toast, confirmModal, openModal, menu, pickFiles, pickFolder, readDropped, download, timeAgo, empty, slug } from '../ui/kit.js';
import { findImageRefs } from '../lib/assets.js';
import * as images from './images.js';
import { htmlToText } from '../ui/shared.js';
import { exportBackup, importBackup } from './settings.js';

export const newTemplate = (extra = {}) => ({
  id: uid(), name: 'Untitled template', subject: '', preheader: '', html: '', text: '', mode: 'code',
  createdAt: Date.now(), updatedAt: Date.now(), isNew: true, ...extra,
});

export async function render() {
  const all = await store.listTemplates();
  const q = (state.ui.tplQuery || '').toLowerCase();
  const tpls = q ? all.filter((t) => `${t.name} ${t.subject}`.toLowerCase().includes(q)) : all;
  return {
    crumbs: [{ label: 'Templates' }],
    title: 'Templates',
    sub: 'Design with the visual builder, or bring HTML from Canva.',
    actions: `<button class="icon-btn bordered" data-a="more" title="More">${icon('more')}</button>
      <button class="btn" data-a="import">${icon('fileUp')}Import HTML</button>
      <button class="btn primary" data-a="new">${icon('plus')}New template</button>`,
    watch: ['tpl:'],
    body: `
      <div class="row" style="margin-bottom:16px">
        <div class="input-icon" style="width:320px">${icon('search')}<input class="input" id="tpl-q" placeholder="Search templates" value="${esc(state.ui.tplQuery || '')}"></div>
        <span class="spacer"></span>
        <span class="muted small">${all.length} template${all.length === 1 ? '' : 's'}</span>
      </div>
      ${all.length ? `<div class="tpl-grid">${tpls.map(card).join('')}</div>${!tpls.length ? empty('search', 'No matches', 'Try a different search.') : ''}`
        : `<div class="card">${empty('templates', 'No templates yet', 'Start from a ready-made layout or import the HTML you exported from Canva.', `<button class="btn primary" data-a="new">${icon('plus')}New template</button>`)}</div>`}
      <div class="dropzone" id="dz" style="margin-top:20px">${icon('upload')}<span>Drop the email <b>folder</b> (HTML + images) or an <b>.html</b> file here — unzip Canva’s download first</span></div>`,
    mount() {
      const dz = $('#dz');
      dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
      dz.addEventListener('dragleave', () => dz.classList.remove('over'));
      dz.addEventListener('drop', async (e) => { e.preventDefault(); dz.classList.remove('over'); importEntries(await readDropped(e.dataTransfer)); });
      $('#tpl-q')?.addEventListener('input', (e) => {
        state.ui.tplQuery = e.target.value;
        clearTimeout(this._t);
        this._t = setTimeout(() => nav.refresh(), 200);
      });
      if (state.ui.tplQuery) { const el = $('#tpl-q'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    },
    async onClick(e) {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const id = b.dataset.id;
      switch (b.dataset.a) {
        case 'new': return openChooser();
        case 'import': {
          const k = await menu(b, [
            { key: 'folder', icon: 'folder', label: 'Choose folder (HTML + images)' },
            { key: 'file', icon: 'code', label: 'Choose HTML file' },
          ]);
          if (k === 'folder') return importEntries(await pickFolder());
          if (k === 'file') return importHtmlFiles(await pickFiles('.html,.htm', true));
          return;
        }
        case 'more': {
          const k = await menu(b, [{ key: 'backup', icon: 'download', label: 'Export backup (.json)' }, { key: 'restore', icon: 'upload', label: 'Restore backup' }]);
          if (k === 'backup') exportBackup();
          if (k === 'restore') importBackup();
          return;
        }
        case 'edit': return nav.go('editor', { template: await store.getTemplate(id) });
        case 'use': return nav.go('new-campaign', { templateId: id });
        case 'tmore': {
          const t = await store.getTemplate(id);
          const k = await menu(b, [
            { key: 'edit', icon: 'pencil', label: 'Edit' },
            { key: 'dup', icon: 'copy', label: 'Duplicate' },
            { key: 'dl', icon: 'download', label: 'Download HTML' },
            '-',
            { key: 'del', icon: 'trash', label: 'Delete', danger: true },
          ]);
          if (k === 'edit') return nav.go('editor', { template: t });
          if (k === 'dup') { await store.saveTemplate({ ...t, id: uid(), name: t.name + ' (copy)', createdAt: Date.now(), updatedAt: Date.now() }); toast('Template duplicated', 'ok'); }
          if (k === 'dl') download(`${slug(t.name)}.html`, t.html, 'text/html');
          if (k === 'del' && (await confirmModal('Delete this template?', `“${esc(t.name)}” will be deleted. Campaigns already sent are not affected.`, 'Delete', true))) {
            await store.deleteTemplate(id);
            toast('Template deleted');
          }
        }
      }
    },
  };
}

function card(t) {
  const preview = renderTemplate(t.html, { unsubscribe: '#' }, { html: true });
  return `<div class="tpl-card">
    <div class="thumb" data-a="edit" data-id="${t.id}"><iframe sandbox="" loading="lazy" srcdoc="${esc(preview)}"></iframe><div class="ov"><span class="btn sm">${icon('pencil')}Edit</span></div></div>
    <div class="meta"><div class="n" title="${esc(t.name)}">${esc(t.name)}</div><div class="s">${esc(t.subject || 'No subject yet')}</div></div>
    <div class="foot">
      <span class="chip ${t.mode === 'smart' ? 'smart' : ''}">${icon(t.mode === 'visual' ? 'palette' : t.mode === 'smart' ? 'wand' : 'code', 'sm')}${t.mode === 'visual' ? 'Visual' : t.mode === 'smart' ? 'Smart' : 'HTML'}</span>
      <span class="xs muted">${timeAgo(t.updatedAt)}</span>
      <span class="spacer"></span>
      <button class="icon-btn" data-a="tmore" data-id="${t.id}" title="More">${icon('more')}</button>
      <button class="btn sm primary" data-a="use" data-id="${t.id}">${icon('send', 'sm')}Use</button>
    </div></div>`;
}

export function layoutGridHtml(includeCode) {
  return `<div class="layout-grid">${Object.entries(LAYOUTS).map(([k, L]) => `
    <button class="layout-card" data-layout="${k}">
      <div class="lthumb"><iframe sandbox="" srcdoc="${esc(renderTemplate(renderEmail(designFromLayout(k)), { unsubscribe: '#' }, { html: true }))}"></iframe></div>
      <div class="lmeta"><b>${esc(L.name)}</b><span>${esc(L.desc)}</span></div></button>`).join('')}
    ${includeCode ? `<button class="layout-card code" data-layout="__code"><div class="lthumb">${icon('code')}</div><div class="lmeta"><b>Custom HTML</b><span>Paste or import HTML, e.g. from Canva</span></div></button>` : ''}
  </div>`;
}

export function openChooser() {
  openModal({
    title: 'Create a template',
    desc: 'Start from a ready-made layout and customise it visually — or bring your own HTML.',
    size: 'wide',
    body: layoutGridHtml(true),
    onClick: (e, close) => {
      const lay = e.target.closest('[data-layout]');
      if (!lay) return;
      close();
      const k = lay.dataset.layout;
      if (k === '__code') return nav.go('editor', { template: newTemplate({ mode: 'code' }) });
      const L = LAYOUTS[k];
      nav.go('editor', { template: newTemplate({ name: k === 'blank' ? 'Untitled template' : L.name, mode: 'visual', design: designFromLayout(k), subject: L.subject, preheader: L.preheader }) });
    },
  });
}

const titleOf = (html, fileName) => {
  const title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1]?.trim();
  return title && !/^(untitled|document)$/i.test(title) ? title : String(fileName || 'Imported email').replace(/\.html?$/i, '').replace(/[-_]+/g, ' ');
};
const needsFix = (html) => findImageRefs(html).some((r) => r.type !== 'online');

/** Files / folders from a drop or the folder picker: [{ file, path }] */
export async function importEntries(entries) {
  entries = (entries || []).filter((e) => e?.file);
  if (!entries.length) return;
  if (entries.some((e) => /\.zip$/i.test(e.path))) return toast('Unzip Canva’s download first, then drop the folder.', 'error');
  const isFolder = entries.some((e) => e.path.includes('/')) || entries.some((e) => !/\.html?$/i.test(e.path));
  if (!isFolder) return importHtmlFiles(entries.map((e) => e.file));
  const f = await images.readFolder(entries);
  if (f) startImport(f);
}

/** One email: open the image fixer if any image is not online yet, otherwise save straight away. */
async function startImport({ html, fileName, htmlDir, files }) {
  const name = titleOf(html, fileName);
  if (needsFix(html)) return images.open({ html, name, fileName, htmlDir, files });
  const t = newTemplate({ html, name, mode: 'smart', text: htmlToText(html) });
  delete t.isNew;
  await store.saveTemplate(t);
  store.addLog('info', `Imported template “${name}”`);
  toast('Imported — all images already use online links', 'ok');
  nav.go('editor', { template: t });
}

export async function importHtmlFiles(files) {
  files = (files || []).filter(Boolean);
  if (!files.length) return;
  if (files.some((f) => /\.zip$/i.test(f.name))) toast('Unzip Canva’s download first, then choose the folder.', 'error');
  const htmls = files.filter((f) => /\.html?$/i.test(f.name));
  if (htmls.length === 1) return startImport({ html: await htmls[0].text(), fileName: htmls[0].name });
  let fix = 0;
  for (const f of htmls) {
    const html = await f.text();
    const t = newTemplate({ html, name: titleOf(html, f.name), mode: 'smart', text: htmlToText(html) });
    delete t.isNew;
    await store.saveTemplate(t);
    if (needsFix(html)) fix++;
  }
  if (!htmls.length) return;
  store.addLog('info', `Imported ${htmls.length} HTML template(s)`);
  toast(`Imported ${htmls.length} templates${fix ? ` — ${fix} still use images from your computer: open each and click “Fix images”` : ''}`, fix ? '' : 'ok');
}
