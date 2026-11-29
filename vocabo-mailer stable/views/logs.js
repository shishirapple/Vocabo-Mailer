import * as store from '../lib/store.js';
import { toCsv } from '../lib/csv.js';
import { state, nav } from '../ui/state.js';
import { $, esc, icon, toast, confirmModal, download, empty, debounce } from '../ui/kit.js';

const LEVELS = [['all', 'All'], ['info', 'Info'], ['warn', 'Warnings'], ['error', 'Errors']];

export async function render() {
  const logs = await store.get('logs', []);
  const lv = state.ui.logLv || 'all';
  const q = (state.ui.logQ || '').toLowerCase();
  const camps = Object.fromEntries((await store.listCampaigns()).map((c) => [c.id, c.name]));
  const shown = logs.filter((l) => (lv === 'all' || l.level === lv) && (!q || l.msg.toLowerCase().includes(q)));
  return {
    crumbs: [{ label: 'Activity log' }],
    title: 'Activity log',
    sub: 'Everything the app did — sends, pauses, bounces, replies, sync. Export it if something looks wrong.',
    actions: `<button class="btn" data-a="export">${icon('download')}Export</button><button class="btn danger" data-a="clear">${icon('trash')}Clear</button>`,
    watch: ['logs'],
    body: `
      <div class="row" style="margin-bottom:14px">
        <div class="filters">${LEVELS.map(([k, l]) => `<button class="filter ${lv === k ? 'on' : ''}" data-lv="${k}">${l}<span class="n">${k === 'all' ? logs.length : logs.filter((x) => x.level === k).length}</span></button>`).join('')}</div>
        <span class="spacer"></span>
        <div class="input-icon" style="width:260px">${icon('search')}<input class="input" id="lq" placeholder="Search the log" value="${esc(state.ui.logQ || '')}" style="min-height:32px"></div>
      </div>
      <div class="card">${shown.length ? `<div class="table-wrap" style="max-height:calc(100vh - 260px)"><table class="table">
        <thead><tr><th style="width:170px">Time</th><th style="width:100px">Level</th><th>Message</th><th>Campaign</th></tr></thead>
        <tbody>${shown.map((l) => `<tr><td class="small muted nowrap">${new Date(l.t).toLocaleString()}</td>
          <td><span class="badge ${l.level === 'error' ? 'red' : l.level === 'warn' ? 'amber' : 'blue'}">${l.level}</span></td>
          <td class="small">${esc(l.msg)}</td>
          <td class="small">${l.cid && camps[l.cid] ? `<a data-go="campaign" data-id="${l.cid}">${esc(camps[l.cid])}</a>` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div>`
        : empty('logs', 'Nothing logged', q || lv !== 'all' ? 'Try another filter.' : 'Activity appears here as you send campaigns.')}</div>`,
    mount() {
      $('#lq')?.addEventListener('input', debounce((e) => { state.ui.logQ = e.target.value; nav.refresh().then(() => { const el = $('#lq'); el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); }); }, 250));
    },
    async onClick(e) {
      const f = e.target.closest('[data-lv]');
      if (f) { state.ui.logLv = f.dataset.lv; return nav.refresh(); }
      const b = e.target.closest('[data-a]');
      if (!b) return;
      if (b.dataset.a === 'export') {
        const all = await store.get('logs', []);
        download(`vocabo-mailer-log-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([['time', 'level', 'message', 'campaign'], ...all.map((l) => [new Date(l.t).toISOString(), l.level, l.msg, l.cid ? camps[l.cid] || l.cid : ''])]), 'text/csv');
      }
      if (b.dataset.a === 'clear' && (await confirmModal('Clear the activity log?', 'This only removes the log, not your campaigns.', 'Clear log', true))) { await store.set('logs', []); toast('Log cleared'); }
    },
  };
}
