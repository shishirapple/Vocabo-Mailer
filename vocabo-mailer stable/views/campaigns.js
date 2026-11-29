import * as store from '../lib/store.js';
import { state, nav } from '../ui/state.js';
import { esc, icon, badge, progress, pct, timeAgo, empty, menu, confirmModal, toast, send } from '../ui/kit.js';
import { engagement } from '../ui/shared.js';

const GROUPS = [['all', 'All'], ['active', 'Active'], ['scheduled', 'Scheduled'], ['completed', 'Completed'], ['other', 'Paused & cancelled']];
const inGroup = (c, g) => g === 'all' || (g === 'active' && c.status === 'running') || (g === 'scheduled' && c.status === 'scheduled') ||
  (g === 'completed' && c.status === 'completed') || (g === 'other' && ['paused', 'cancelled', 'draft'].includes(c.status));

export async function render() {
  const camps = await store.listCampaigns();
  const g = state.ui.campGroup || 'all';
  const rows = await Promise.all(camps.filter((c) => inGroup(c, g)).map(async (c) => ({ c, s: store.campaignStats(c), e: engagement(c, await store.getStats(c.id)) })));
  return {
    crumbs: [{ label: 'Campaigns' }],
    title: 'Campaigns',
    sub: 'Every send from your Gmail — live status, opens, clicks and replies.',
    actions: `<button class="btn primary" data-go="new-campaign">${icon('plus')}New campaign</button>`,
    watch: ['camp:', 'stats:'],
    body: camps.length ? `
      <div class="filters" style="margin-bottom:14px">${GROUPS.map(([k, l]) => `<button class="filter ${g === k ? 'on' : ''}" data-g="${k}">${l}<span class="n">${camps.filter((c) => inGroup(c, k)).length}</span></button>`).join('')}</div>
      <div class="card"><div class="table-wrap"><table class="table">
        <thead><tr><th>Campaign</th><th>Status</th><th style="width:190px">Progress</th><th class="num">Delivered</th><th class="num">Opened</th><th class="num">Clicked</th><th class="num">Replies</th><th>Created</th><th></th></tr></thead>
        <tbody>${rows.map(({ c, s, e }) => `<tr class="click" data-open="${c.id}">
          <td style="max-width:320px"><div class="t1 ellipsis">${esc(c.name)}</div><div class="t2 ellipsis">${esc(c.templateName || '')}${c.topic ? ` · <span class="chip topic" style="height:18px">${esc(c.topic)}</span>` : ''}${c.ab?.subjectB ? ' · A/B' : ''}</div></td>
          <td>${badge(c.status)}</td>
          <td>${progress(s)}<div class="xs muted" style="margin-top:5px">${c.status === 'scheduled' ? `Starts ${new Date(c.scheduledAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : `${s.done} of ${s.total}`}</div></td>
          <td class="num">${s.sent}</td>
          <td class="num">${e.tracked ? `${e.opened} <span class="muted xs">${pct(e.openRate)}</span>` : '<span class="muted">—</span>'}</td>
          <td class="num">${e.tracked ? `${e.clicked} <span class="muted xs">${pct(e.clickRate)}</span>` : '<span class="muted">—</span>'}</td>
          <td class="num">${e.replied || '<span class="muted">—</span>'}</td>
          <td class="small muted nowrap">${timeAgo(c.createdAt)}</td>
          <td style="width:40px"><button class="icon-btn" data-more="${c.id}">${icon('more')}</button></td></tr>`).join('') || `<tr><td colspan="9">${empty('filter', 'Nothing in this group', 'Pick another filter above.')}</td></tr>`}</tbody>
      </table></div></div>`
      : `<div class="card">${empty('send', 'No campaigns yet', 'Pick a template, paste your list and send — one email at a time, with live status for each person.', `<button class="btn primary" data-go="new-campaign">${icon('plus')}Create your first campaign</button>`)}</div>`,
    async onClick(e) {
      const gb = e.target.closest('[data-g]');
      if (gb) { state.ui.campGroup = gb.dataset.g; return nav.refresh(); }
      const more = e.target.closest('[data-more]');
      if (more) {
        e.stopPropagation();
        const c = await store.getCampaign(more.dataset.more);
        const k = await menu(more, [
          { key: 'open', icon: 'eye', label: 'Open' },
          { key: 'dup', icon: 'copy', label: 'Duplicate' },
          '-',
          ['running', 'paused', 'scheduled'].includes(c.status) ? { key: 'cancel', icon: 'ban', label: 'Cancel campaign', danger: true } : { key: 'del', icon: 'trash', label: 'Delete', danger: true },
        ]);
        if (k === 'open') nav.go('campaign', { id: c.id });
        if (k === 'dup') nav.go('new-campaign', { draft: duplicateDraft(c) });
        if (k === 'cancel' && (await confirmModal('Cancel this campaign?', 'Emails already sent stay sent. Everyone else is skipped.', 'Cancel campaign', true))) await send('campaign:cancel', { id: c.id });
        if (k === 'del' && (await confirmModal('Delete this campaign?', 'Removes the campaign and its report from this browser (and from team sync).', 'Delete', true))) { await send('campaign:delete', { id: c.id }); toast('Campaign deleted'); }
        return;
      }
      const row = e.target.closest('[data-open]');
      if (row) nav.go('campaign', { id: row.dataset.open });
    },
  };
}

export function duplicateDraft(c, recipients = null) {
  const list = recipients || c.recipients.map((r) => ({ email: r.email, vars: r.vars || {} }));
  return {
    name: `${c.name} (copy)`, templateId: c.templateId, subject: c.subject, fromName: c.fromName, replyTo: c.replyTo || '', topic: c.topic || '',
    delaySec: c.delaySec, jitter: c.jitter, abOn: !!c.ab?.subjectB, subjectB: c.ab?.subjectB || '', abPct: c.ab?.testPct || 20, abWait: c.ab?.waitHours || 4, abMetric: c.ab?.metric || 'opens',
    tab: 'paste', recipientsText: toText(list, c.columns), utmOn: !!c.utm,
  };
}

export function toText(list, columns = ['email']) {
  const cols = [...new Set(['email', ...columns.filter((x) => x !== 'email'), ...list.flatMap((r) => Object.keys(r.vars || {}))])];
  const esc2 = (v) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
  return [cols.join(','), ...list.map((r) => cols.map((k) => esc2(k === 'email' ? r.email : r.vars?.[k] ?? '')).join(','))].join('\n');
}
