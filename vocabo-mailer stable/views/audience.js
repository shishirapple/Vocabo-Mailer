import * as store from '../lib/store.js';
import { parseRecipients, toCsv } from '../lib/csv.js';
import { uid, isEmail } from '../lib/util.js';
import { state, nav } from '../ui/state.js';
import { $, esc, icon, num, timeAgo, toast, confirmModal, openModal, promptModal, menu, pickFiles, download, empty, send, withBusy, slug, debounce } from '../ui/kit.js';
import { toText } from './campaigns.js';

export async function render() {
  const tab = state.ui.audTab || 'lists';
  const [lists, supp] = await Promise.all([store.listLists(), store.getSuppression()]);
  const suppList = Object.entries(supp).sort((a, b) => b[1].at - a[1].at);
  const q = (state.ui.suppQ || '').toLowerCase();
  const suppShown = q ? suppList.filter(([e]) => e.includes(q)) : suppList;
  const reasonBadge = (r) => `<span class="badge ${r === 'bounced' ? 'red' : r === 'unsubscribed' ? 'amber' : ''}">${esc(r)}</span>`;

  return {
    crumbs: [{ label: 'Lists & suppression' }],
    title: 'Lists & suppression',
    sub: 'Saved recipient lists you can reuse, and the people who must never be emailed again.',
    actions: tab === 'lists' ? `<button class="btn primary" data-a="new-list">${icon('plus')}New list</button>`
      : `<button class="btn" data-a="check">${icon('inbox')}Check inbox now</button><button class="btn" data-a="export-supp">${icon('download')}Export</button>`,
    watch: ['list:', 'suppression'],
    body: `
      <div class="tabs">
        <button data-tab="lists" class="${tab === 'lists' ? 'on' : ''}">${icon('users', 'sm')}Saved lists<span class="n">${lists.length}</span></button>
        <button data-tab="supp" class="${tab === 'supp' ? 'on' : ''}">${icon('ban', 'sm')}Suppression list<span class="n">${suppList.length}</span></button>
      </div>
      ${tab === 'lists' ? (lists.length ? `<div class="card"><div class="table-wrap"><table class="table">
        <thead><tr><th>List</th><th class="num">People</th><th>Columns</th><th>Updated</th><th></th></tr></thead>
        <tbody>${lists.map((l) => `<tr class="click" data-view="${l.id}">
          <td><div class="t1">${esc(l.name)}</div><div class="t2">${esc(l.source?.startsWith('campaign:') ? 'From a campaign' : l.source || 'Imported')}</div></td>
          <td class="num">${num(l.recipients.length)}</td>
          <td>${l.columns.slice(0, 5).map((c) => `<span class="chip var">${esc(c)}</span>`).join(' ')}${l.columns.length > 5 ? ` <span class="xs muted">+${l.columns.length - 5}</span>` : ''}</td>
          <td class="small muted">${timeAgo(l.updatedAt)}</td>
          <td style="text-align:right;white-space:nowrap"><button class="btn sm" data-use="${l.id}">${icon('send', 'sm')}Send campaign</button> <button class="icon-btn" data-lmore="${l.id}">${icon('more')}</button></td></tr>`).join('')}</tbody>
      </table></div></div>` : `<div class="card">${empty('users', 'No saved lists yet', 'Save groups like “Expired Premium” or “Free users” once and reuse them in any campaign. You can also save the openers or clickers of a campaign as a list.', `<button class="btn primary" data-a="new-list">${icon('plus')}New list</button>`)}</div>`)
      : `
      <div class="alert info">${icon('shield')}<div>Bounced addresses and people who unsubscribe are added automatically. Everyone here is skipped in every campaign — this protects your Gmail reputation.</div></div>
      <div class="grid g2" style="grid-template-columns:minmax(0,1fr) 340px;align-items:start">
        <div class="card">
          <div class="row" style="padding:14px 16px;border-bottom:1px solid var(--border)"><div class="input-icon" style="width:280px">${icon('search')}<input class="input" id="sq" placeholder="Search email" value="${esc(state.ui.suppQ || '')}" style="min-height:32px"></div><span class="spacer"></span><span class="small muted">${num(suppShown.length)} shown</span></div>
          ${suppShown.length ? `<div class="table-wrap" style="max-height:600px"><table class="table"><thead><tr><th>Email</th><th>Reason</th><th>Added</th><th></th></tr></thead>
          <tbody>${suppShown.slice(0, 2000).map(([e, v]) => `<tr><td>${esc(e)}</td><td>${reasonBadge(v.reason)}</td><td class="small muted">${timeAgo(v.at)}</td><td style="text-align:right"><button class="btn sm ghost" data-rm="${esc(e)}">Remove</button></td></tr>`).join('')}</tbody></table></div>`
          : empty('checkCircle', suppList.length ? 'No matches' : 'Nobody here — good', suppList.length ? 'Try another search.' : 'Bounces and unsubscribes will appear here automatically.')}
        </div>
        <div class="card">
          <div class="card-head"><div><div class="t">Add addresses</div><div class="d">People who asked not to be emailed, test accounts, competitors…</div></div></div>
          <div class="card-body"><textarea class="textarea code" id="s-add" rows="6" placeholder="one@example.com&#10;two@example.com"></textarea>
            <button class="btn primary" data-a="add" style="margin-top:10px;width:100%">${icon('ban')}Add to suppression list</button></div>
        </div>
      </div>`}`,
    mount() {
      $('#sq')?.addEventListener('input', debounce((e) => { state.ui.suppQ = e.target.value; nav.refresh().then(() => { const el = $('#sq'); el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); }); }, 250));
    },
    async onClick(e) {
      const t = e.target.closest('[data-tab]');
      if (t) { state.ui.audTab = t.dataset.tab; return nav.refresh(); }
      const rm = e.target.closest('[data-rm]');
      if (rm) { await store.removeSuppression(rm.dataset.rm); return toast(`${rm.dataset.rm} can be emailed again`); }
      const use = e.target.closest('[data-use]');
      if (use) { e.stopPropagation(); return nav.go('new-campaign', { listId: use.dataset.use }); }
      const lm = e.target.closest('[data-lmore]');
      if (lm) { e.stopPropagation(); return listMenu(lm); }
      const v = e.target.closest('[data-view]');
      if (v) return viewList(v.dataset.view);
      const b = e.target.closest('[data-a]');
      if (!b) return;
      if (b.dataset.a === 'new-list') return newList();
      if (b.dataset.a === 'add') {
        const emails = $('#s-add').value.split(/[\s,;]+/).filter(isEmail);
        if (!emails.length) return toast('No valid email addresses found', 'error');
        const n = await store.addSuppression(emails, 'manual');
        store.addLog('info', `Added ${n} address(es) to the suppression list manually`);
        return toast(`Added ${n} address${n === 1 ? '' : 'es'}`, 'ok');
      }
      if (b.dataset.a === 'export-supp') {
        const supp = await store.getSuppression();
        return download('suppression-list.csv', toCsv([['email', 'reason', 'added'], ...Object.entries(supp).map(([e2, x]) => [e2, x.reason, new Date(x.at).toISOString()])]), 'text/csv');
      }
      if (b.dataset.a === 'check') return withBusy(b, async () => { const r = await send('notices:check'); toast(`${r.bounces} new bounce(s), ${r.unsubscribes} unsubscribe(s), ${r.replies} repl${r.replies === 1 ? 'y' : 'ies'}`, 'ok'); });
    },
  };
}

async function listMenu(btn) {
  const l = await store.getList(btn.dataset.lmore);
  const k = await menu(btn, [
    { key: 'view', icon: 'eye', label: 'View people' },
    { key: 'add', icon: 'plus', label: 'Add more people' },
    { key: 'rename', icon: 'pencil', label: 'Rename' },
    { key: 'csv', icon: 'download', label: 'Export CSV' },
    '-',
    { key: 'del', icon: 'trash', label: 'Delete list', danger: true },
  ]);
  if (k === 'view') viewList(l.id);
  if (k === 'add') newList(l);
  if (k === 'rename') { const n = await promptModal('Rename list', 'List name', l.name); if (n) await store.saveList({ ...l, name: n.trim() || l.name }); }
  if (k === 'csv') download(`${slug(l.name)}.csv`, '﻿' + toText(l.recipients, l.columns), 'text/csv');
  if (k === 'del' && (await confirmModal('Delete this list?', `“${esc(l.name)}” (${num(l.recipients.length)} people) will be deleted. Campaigns are not affected.`, 'Delete', true))) { await store.deleteList(l.id); toast('List deleted'); }
}

function newList(existing = null) {
  let csvText = '';
  const m = openModal({
    title: existing ? `Add people to “${existing.name}”` : 'New list',
    desc: 'Paste emails (one per line, optionally <code class="k">email, name</code>) or upload a CSV with an <code class="k">email</code> column. Duplicates are removed.',
    size: 'mid',
    body: `${existing ? '' : '<div class="field"><label class="label">List name</label><input class="input" id="nl-name" placeholder="e.g. Expired Premium — November"></div>'}
      <div class="field"><div class="row"><label class="label">People</label><span class="spacer"></span><button class="btn sm" data-csv>${icon('fileUp', 'sm')}Upload CSV</button></div>
        <textarea class="textarea code" id="nl-text" rows="8" placeholder="email,name,plan&#10;rahim@gmail.com,Rahim,Free"></textarea><div class="hint" id="nl-sum"></div></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>${icon('save')}${existing ? 'Add people' : 'Create list'}</button>`,
    onClick: async (e, close) => {
      if (e.target.closest('[data-csv]')) {
        const [f] = await pickFiles('.csv,.txt');
        if (f) { csvText = await f.text(); m.el.querySelector('#nl-text').value = csvText; summarize(); }
        return;
      }
      if (!e.target.closest('[data-ok]')) return;
      const p = parseRecipients(m.el.querySelector('#nl-text').value);
      if (!p.recipients.length) return toast('No valid email addresses found', 'error');
      if (existing) {
        const seen = new Set(existing.recipients.map((r) => r.email.toLowerCase()));
        const add = p.recipients.filter((r) => !seen.has(r.email.toLowerCase()));
        await store.saveList({ ...existing, recipients: [...existing.recipients, ...add], columns: [...new Set([...existing.columns, ...p.columns])] });
        toast(`Added ${add.length} people`, 'ok');
      } else {
        const name = m.el.querySelector('#nl-name').value.trim() || 'Untitled list';
        await store.saveList({ id: uid(), name, recipients: p.recipients, columns: p.columns, createdAt: Date.now(), source: 'Imported' });
        toast(`Created “${name}” with ${p.recipients.length} people`, 'ok');
      }
      close();
    },
  });
  const summarize = () => {
    const p = parseRecipients(m.el.querySelector('#nl-text').value);
    m.el.querySelector('#nl-sum').textContent = p.recipients.length || p.invalid.length ? `${p.recipients.length} valid · ${p.duplicates} duplicate(s) · ${p.invalid.length} invalid · columns: ${p.columns.join(', ')}` : '';
  };
  m.el.querySelector('#nl-text').addEventListener('input', debounce(summarize, 200));
}

async function viewList(id) {
  const l = await store.getList(id);
  openModal({
    title: l.name,
    desc: `${num(l.recipients.length)} people · updated ${timeAgo(l.updatedAt)}`,
    size: 'wide',
    body: `<div class="card" style="box-shadow:none"><div class="table-wrap" style="max-height:60vh"><table class="table"><thead><tr>${l.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${l.recipients.slice(0, 500).map((r) => `<tr>${l.columns.map((c) => `<td class="small">${esc(c === 'email' ? r.email : r.vars?.[c] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>
      ${l.recipients.length > 500 ? `<div class="hint" style="margin-top:8px">Showing the first 500 — export to see everyone.</div>` : ''}`,
    foot: `<button class="btn" data-close>Close</button><button class="btn primary" data-use="${l.id}">${icon('send')}Send campaign to this list</button>`,
    onClick: (e, close) => { if (e.target.closest('[data-use]')) { close(); nav.go('new-campaign', { listId: l.id }); } },
  });
}
