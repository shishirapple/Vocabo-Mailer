import * as store from '../lib/store.js';
import { state, nav } from '../ui/state.js';
import { $, esc, icon, badge, progress, pct, num, shortTime, meter, empty, withBusy, send, toast } from '../ui/kit.js';
import { engagement } from '../ui/shared.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export async function render() {
  const all = await store.listCampaigns();
  const data = await Promise.all(all.map(async (c) => { const ts = await store.getStats(c.id); return { c, ts, s: store.campaignStats(c), e: engagement(c, ts) }; }));
  const sent = data.filter((d) => d.s.sent || d.s.bounced);
  const tracked = sent.filter((d) => d.e.tracked && d.e.delivered);
  const live = data.filter((d) => ['running', 'scheduled'].includes(d.c.status) || (d.c.status === 'paused' && d.c.resumeAt));

  // totals
  const tot = tracked.reduce((a, d) => ({ del: a.del + d.e.delivered, op: a.op + d.e.opened, cl: a.cl + d.e.clicked }), { del: 0, op: 0, cl: 0 });
  const replies = sent.reduce((a, d) => a + d.e.replied, 0);

  // topics
  const groups = {};
  for (const d of tracked) {
    const g = (groups[d.c.topic || '(no topic)'] ||= { delivered: 0, opened: 0, clicked: 0, replied: 0, campaigns: 0 });
    g.delivered += d.e.delivered; g.opened += d.e.opened; g.clicked += d.e.clicked; g.replied += d.e.replied; g.campaigns++;
  }
  const topics = Object.entries(groups).map(([k, g]) => ({ k, ...g, openRate: g.opened / g.delivered, clickRate: g.clicked / g.delivered })).sort((a, b) => b.openRate - a.openRate);

  // best time (first opens by weekday x hour)
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  let opensTotal = 0;
  for (const d of tracked) for (const o of Object.values(d.ts?.opens || {})) { const t = new Date(o.first); heat[t.getDay()][t.getHours()]++; opensTotal++; }
  const maxHeat = Math.max(1, ...heat.flat());
  let best = null;
  heat.forEach((row, di) => row.forEach((v, h) => { if (!best || v > best.v) best = { v, di, h }; }));

  // campaign table
  const sortKey = state.ui.insSort || 'date';
  const sorters = { openRate: (d) => (d.e.tracked ? d.e.openRate : -1), clickRate: (d) => (d.e.tracked ? d.e.clickRate : -1), sent: (d) => d.s.sent, replies: (d) => d.e.replied, date: (d) => d.c.createdAt };
  sent.sort((a, b) => sorters[sortKey](b) - sorters[sortKey](a));
  const maxRate = Math.max(0.01, ...tracked.map((d) => d.e.openRate), ...topics.map((t) => t.openRate));
  const th = (k, label) => `<th class="th-sort num" data-sort="${k}">${label} ${sortKey === k ? icon('arrowDown', 'sm') : ''}</th>`;
  const liveOpen = state.ui.liveOpen ?? true;

  return {
    crumbs: [{ label: 'Insights' }],
    title: 'Insights',
    sub: 'Which topics, subjects and send times people actually open, click and reply to.',
    actions: `<button class="btn" data-a="refresh">${icon('refresh')}Refresh stats</button>`,
    watch: ['camp:', 'stats:'],
    body: `
      ${!state.settings.tracking.enabled ? `<div class="alert warn">${icon('alert')}<div><div class="t">Open & click tracking is off</div>Turn it on in Settings → Cloud connection. New campaigns will then show results here.</div><div class="actions"><button class="btn sm" data-go="settings">Open settings</button></div></div>` : ''}

      ${live.length ? `<div class="card collapse ${liveOpen ? 'open' : ''}" id="live" style="margin-bottom:18px">
        <div class="collapse-head" data-a="toggle-live">${icon('chevR', 'chev')}<div class="icon-tile blue" style="width:32px;height:32px">${icon('send', 'sm')}</div>
          <div><div class="b">Sending now</div><div class="xs muted">${live.length} active campaign${live.length > 1 ? 's' : ''} · live status per recipient</div></div><span class="spacer"></span><span class="badge blue live">Live</span></div>
        <div class="collapse-body">${live.map(({ c, s }) => liveBlock(c, s)).join('')}</div>
      </div>` : ''}

      <div class="kpis">
        <div class="kpi"><div class="l">${icon('send')}Campaigns sent</div><div class="n">${num(sent.length)}</div><div class="s">${tracked.length} with tracking</div></div>
        <div class="kpi green"><div class="l">${icon('inbox')}Delivered (tracked)</div><div class="n">${num(tot.del)}</div></div>
        <div class="kpi blue"><div class="l">${icon('mailOpen')}Average open rate</div><div class="n">${tot.del ? pct(tot.op / tot.del) : '—'}</div><div class="s">Typical for newsletters: 20–35%</div></div>
        <div class="kpi blue"><div class="l">${icon('click')}Average click rate</div><div class="n">${tot.del ? pct(tot.cl / tot.del) : '—'}</div><div class="s">Typical: 2–5%</div></div>
        <div class="kpi violet"><div class="l">${icon('reply')}Replies</div><div class="n">${num(replies)}</div></div>
      </div>

      <div class="grid g2" style="margin-bottom:18px;align-items:start">
        <div class="card">
          <div class="card-head"><div class="icon-tile violet">${icon('target')}</div><div><div class="t">By topic</div><div class="d">Set a topic when creating a campaign to compare interests</div></div></div>
          <div class="card-body" style="padding:10px 0 4px">${topics.length ? `<table class="table"><thead><tr><th>Topic</th><th class="num">Sent</th><th>Open rate</th><th>Click rate</th></tr></thead><tbody>
            ${topics.map((t) => `<tr><td><span class="chip topic">${esc(t.k)}</span><div class="xs muted" style="margin-top:3px">${t.campaigns} campaign${t.campaigns > 1 ? 's' : ''}</div></td><td class="num">${num(t.delivered)}</td><td>${meter(t.openRate, maxRate)}</td><td>${meter(t.clickRate, maxRate, 'blue')}</td></tr>`).join('')}
            </tbody></table>` : `<div style="padding:0 20px 16px" class="muted small">No tracked campaigns yet.</div>`}</div>
        </div>
        <div class="card">
          <div class="card-head"><div class="icon-tile amber">${icon('clock')}</div><div><div class="t">Best time to send</div><div class="d">${opensTotal >= 20 && best ? `Most opens on <b>${DAYS[best.di]}</b> around <b>${fmtHour(best.h)}</b>` : 'When people open your emails (needs ~20 opens)'}</div></div></div>
          <div class="card-body">${opensTotal ? `<div class="heat">
            <div></div>${Array.from({ length: 24 }, (_, h) => `<div class="h">${h % 3 === 0 ? h : ''}</div>`).join('')}
            ${heat.map((row, di) => `<div class="d">${DAYS[di]}</div>${row.map((v, h) => `<div class="c" title="${DAYS[di]} ${fmtHour(h)}: ${v} open${v === 1 ? '' : 's'}" style="${v ? `background:rgba(6,112,63,${0.15 + 0.85 * (v / maxHeat)})` : ''}"></div>`).join('')}`).join('')}
          </div><div class="xs muted" style="margin-top:10px">Based on ${num(opensTotal)} first opens · your local time</div>` : '<div class="muted small">No opens recorded yet.</div>'}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><div class="icon-tile">${icon('chart')}</div><div><div class="t">By campaign</div><div class="d">The subject decides the open rate · the content decides the click rate. Click a column to sort.</div></div></div>
        <div class="card-body" style="padding:10px 0 0">${sent.length ? `<div class="table-wrap"><table class="table"><thead><tr>
          <th>Campaign · subject</th><th>Topic</th>${th('sent', 'Delivered')}<th class="th-sort" data-sort="openRate">Open rate ${sortKey === 'openRate' ? icon('arrowDown', 'sm') : ''}</th><th class="th-sort" data-sort="clickRate">Click rate ${sortKey === 'clickRate' ? icon('arrowDown', 'sm') : ''}</th>${th('replies', 'Replies')}<th class="num">Bounce</th>${th('date', 'Date')}</tr></thead><tbody>
          ${sent.map(({ c, s, e }) => `<tr class="click" data-open="${c.id}">
            <td style="max-width:340px"><div class="t1 ellipsis">${esc(c.name)}</div><div class="t2 ellipsis">“${esc(c.subject)}”${c.ab?.winner ? ` · A/B winner ${c.ab.winner}` : ''}</div></td>
            <td>${c.topic ? `<span class="chip topic">${esc(c.topic)}</span>` : '<span class="muted">—</span>'}</td>
            <td class="num">${num(s.sent)}</td>
            <td>${e.tracked ? meter(e.openRate, maxRate) : '<span class="muted small">not tracked</span>'}</td>
            <td>${e.tracked ? meter(e.clickRate, maxRate, 'blue') : '<span class="muted small">—</span>'}</td>
            <td class="num">${e.replied || '<span class="muted">—</span>'}</td>
            <td class="num small">${pct(s.bounceRate)}</td>
            <td class="num small muted nowrap">${new Date(c.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</td></tr>`).join('')}
          </tbody></table></div>` : empty('chart', 'No sent campaigns yet', 'Results show up here as soon as your first campaign goes out.')}</div>
      </div>
      <div class="hint" style="margin-top:14px">${icon('info', 'sm')} Opens aren't exact: blocked images hide an open (a click still counts it); Apple Mail pre-loads images and inflates opens a little. Use them to compare campaigns, not as an absolute number.</div>`,
    async onClick(e) {
      const so = e.target.closest('[data-sort]');
      if (so) { state.ui.insSort = so.dataset.sort; return nav.refresh(); }
      const row = e.target.closest('[data-open]');
      if (row) return nav.go('campaign', { id: row.dataset.open });
      const b = e.target.closest('[data-a]');
      if (!b) return;
      if (b.dataset.a === 'toggle-live') { $('#live').classList.toggle('open'); state.ui.liveOpen = $('#live').classList.contains('open'); return; }
      if (b.dataset.a === 'toggle-camp') { const el = b.closest('.collapse'); el.classList.toggle('open'); state.ui['lv_' + el.dataset.id] = el.classList.contains('open'); return; }
      if (b.dataset.a === 'refresh') return withBusy(b, async () => { const r = await send('stats:refresh'); await send('notices:check'); toast(`Updated ${r.updated} campaign(s)`, 'ok'); });
    },
  };
}

function liveBlock(c, s) {
  const open = state.ui['lv_' + c.id] ?? true;
  const recent = c.recipients.map((r, i) => ({ ...r, i })).filter((r) => r.sentAt || r.status === 'sending' || r.failedAt).sort((a, b) => (b.sentAt || b.failedAt || 9e15) - (a.sentAt || a.failedAt || 9e15)).slice(0, 12);
  const next = c.recipients.filter((r) => r.status === 'queued' && !r.hold).slice(0, 3);
  return `<div class="collapse ${open ? 'open' : ''}" data-id="${c.id}" style="border-top:1px solid var(--border)">
    <div class="collapse-head" data-a="toggle-camp" style="padding:14px 20px">${icon('chevR', 'chev')}
      <div style="flex:1;min-width:0"><div class="row nowrap" style="gap:8px"><b class="ellipsis">${esc(c.name)}</b>${badge(c.status)}</div>
        <div style="margin-top:8px;max-width:520px">${progress(s)}</div></div>
      <div class="small muted" style="text-align:right">${num(s.done)} / ${num(s.total)}<div class="xs">${c.status === 'scheduled' ? `starts ${shortTime(c.scheduledAt)}` : `${num(s.queued)} pending`}</div></div>
      <button class="btn sm ghost" data-go="campaign" data-id="${c.id}">Open ${icon('arrowR', 'sm')}</button></div>
    <div class="collapse-body" style="border-top:0;padding:0 20px 16px 52px">
      <table class="table" style="border:1px solid var(--border);border-radius:10px;overflow:hidden">
        <thead><tr><th>Email</th><th>Status</th><th>Time</th></tr></thead><tbody>
        ${recent.map((r) => `<tr><td class="small">${esc(r.email)}</td><td>${badge(r.status)}</td><td class="small muted">${r.sentAt ? shortTime(r.sentAt) : r.failedAt ? shortTime(r.failedAt) : 'now'}</td></tr>`).join('')}
        ${next.map((r, k) => `<tr><td class="small muted">${esc(r.email)}</td><td>${badge('queued', k === 0 ? 'Next' : 'Queued')}</td><td class="small muted">${k === 0 && c.nextSendAt ? shortTime(Math.max(Date.now(), c.nextSendAt)) : ''}</td></tr>`).join('')}
        ${!recent.length && !next.length ? '<tr><td colspan="3" class="muted small">Waiting to start…</td></tr>' : ''}
      </tbody></table></div></div>`;
}

const fmtHour = (h) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;
