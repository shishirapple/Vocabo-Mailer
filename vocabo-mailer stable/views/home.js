import * as store from '../lib/store.js';
import { todayKey, effectiveDailyLimit } from '../lib/util.js';
import { state, nav } from '../ui/state.js';
import { esc, icon, badge, progress, pct, timeAgo, empty, num } from '../ui/kit.js';
import { engagement } from '../ui/shared.js';

export async function render() {
  const [camps, tpls, logs, daily] = await Promise.all([store.listCampaigns(), store.listTemplates(), store.get('logs', []), store.get('daily', { date: todayKey(), count: 0 })]);
  const s = state.settings;
  const sentToday = daily.date === todayKey() ? daily.count : 0;
  const limit = effectiveDailyLimit(s);
  const since30 = Date.now() - 30 * 864e5, since7 = Date.now() - 7 * 864e5;
  let sent7 = 0, del = 0, op = 0, cl = 0, rep = 0;
  for (const c of camps) {
    for (const r of c.recipients) if ((r.sentAt || 0) > since7 && (r.status === 'sent' || r.status === 'bounced')) sent7++;
    if (c.createdAt < since30) continue;
    const e = engagement(c, await store.getStats(c.id));
    rep += e.replied;
    if (e.tracked) { del += e.delivered; op += e.opened; cl += e.clicked; }
  }
  const active = camps.filter((c) => ['running', 'scheduled', 'paused'].includes(c.status));
  const recent = camps.filter((c) => ['completed', 'cancelled'].includes(c.status)).slice(0, 5);
  const accts = await store.getAccounts();
  const steps = [
    ['Connect Gmail or add a sending account', !!state.account || accts.length > 0, 'accounts'],
    ['Create your first template', tpls.length > 1 || tpls.some((t) => t.id !== 'sample-winback'), 'templates'],
    ['Connect your cloud worker (tracking, backup)', store.cloudOn(s), 'settings'],
    ['Turn on open & click tracking', s.tracking.enabled, 'settings'],
    ['Turn on backup & team sync', s.tracking.sync, 'settings'],
    ['Send your first campaign', camps.some((c) => c.startedAt), 'new-campaign'],
  ];
  const doneN = steps.filter((x) => x[1]).length;
  const h = new Date().getHours();
  const hello = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';

  const campRow = async (c) => {
    const st = store.campaignStats(c);
    const e = engagement(c, await store.getStats(c.id));
    return `<div class="camp-row">
      <div style="flex:1;min-width:0">
        <div class="row nowrap" style="gap:8px"><a data-go="campaign" data-id="${c.id}" class="b ellipsis" style="color:var(--text)">${esc(c.name)}</a>${badge(c.status)}</div>
        <div class="xs muted" style="margin-top:2px">${c.status === 'scheduled' ? `Starts ${new Date(c.scheduledAt).toLocaleString()}` : `${st.done} of ${st.total} processed`}${c.pauseReason && c.status === 'paused' ? ` · ${esc(c.pauseReason.slice(0, 70))}` : ''}</div>
        <div style="margin-top:8px;max-width:420px">${progress(st)}</div>
      </div>
      <div class="num small" style="text-align:right;min-width:90px">${e.tracked ? `<b>${pct(e.openRate)}</b><div class="xs muted">opened</div>` : `<b>${st.sent}</b><div class="xs muted">sent</div>`}</div>
    </div>`;
  };

  return {
    crumbs: [{ label: 'Home' }],
    title: `${hello} 👋`,
    sub: 'Here is what is happening with your email.',
    actions: `<button class="btn" data-go="templates">${icon('templates')}Templates</button><button class="btn primary" data-go="new-campaign">${icon('plus')}New campaign</button>`,
    watch: ['camp:', 'stats:', 'logs', 'account', 'settings', 'daily'],
    body: `
      ${doneN < steps.length ? `<div class="card" style="margin-bottom:18px">
        <div class="card-head"><div class="icon-tile">${icon('sparkles')}</div><div><div class="t">Finish setting up</div><div class="d">${doneN} of ${steps.length} done — each step unlocks more of the app.</div></div>
          <div class="actions" style="min-width:160px"><div class="progress thin" style="width:160px"><span class="s" style="width:${(doneN / steps.length) * 100}%"></span></div></div></div>
        <div class="card-body"><div class="check-list grid g2" style="gap:2px 16px">${steps.map(([t, ok, to]) => `<div class="check-item ${ok ? 'done' : ''}"><span class="ck">${ok ? icon('check') : ''}</span><span class="tx">${t}</span>${ok ? '' : `<a class="small" data-go="${to}" style="margin-left:auto">Set up ${icon('arrowR', 'sm')}</a>`}</div>`).join('')}</div></div>
      </div>` : ''}

      <div class="kpis">
        <div class="kpi"><div class="l">${icon('send')}Sent today</div><div class="n">${num(sentToday)}<span class="r">/ ${limit}</span></div><div class="s">${Math.max(0, limit - sentToday)} left today</div></div>
        <div class="kpi"><div class="l">${icon('mail')}Sent · last 7 days</div><div class="n">${num(sent7)}</div><div class="s">${camps.filter((c) => c.createdAt > since7).length} campaign(s)</div></div>
        <div class="kpi blue"><div class="l">${icon('mailOpen')}Open rate · 30 days</div><div class="n">${del ? pct(op / del) : '—'}</div><div class="s">${del ? `${num(op)} of ${num(del)} delivered` : 'Turn on tracking to see this'}</div></div>
        <div class="kpi blue"><div class="l">${icon('click')}Click rate · 30 days</div><div class="n">${del ? pct(cl / del) : '—'}</div><div class="s">${del ? `${num(cl)} people clicked` : '—'}</div></div>
        <div class="kpi violet"><div class="l">${icon('reply')}Replies · 30 days</div><div class="n">${num(rep)}</div><div class="s">Hot leads for your sales team</div></div>
      </div>

      <div class="two-col">
        <div class="stack">
          <div class="card">
            <div class="card-head"><div><div class="t">Active campaigns</div><div class="d">Sending, scheduled or paused</div></div><div class="actions"><button class="btn sm ghost" data-go="campaigns">View all ${icon('arrowR', 'sm')}</button></div></div>
            <div class="card-body">${active.length ? (await Promise.all(active.map(campRow))).join('') : empty('send', 'Nothing sending right now', 'Start a campaign and its live progress will show up here.', `<button class="btn primary sm" data-go="new-campaign">${icon('plus')}New campaign</button>`)}</div>
          </div>
          <div class="card">
            <div class="card-head"><div><div class="t">Recent campaigns</div><div class="d">Latest finished sends</div></div><div class="actions"><button class="btn sm ghost" data-go="insights">Compare in Insights ${icon('arrowR', 'sm')}</button></div></div>
            <div class="card-body">${recent.length ? (await Promise.all(recent.map(campRow))).join('') : '<div class="muted small">No finished campaigns yet.</div>'}</div>
          </div>
        </div>
        <div class="card sticky-col">
          <div class="card-head"><div><div class="t">Recent activity</div><div class="d">What the app did for you</div></div><div class="actions"><button class="btn sm ghost" data-go="logs">Full log ${icon('arrowR', 'sm')}</button></div></div>
          <div class="card-body"><div class="activity">${logs.slice(0, 9).map((l) => `<div class="a"><span class="lvl ${l.level}"></span><span>${esc(l.msg)}</span><span class="when">${timeAgo(l.t)}</span></div>`).join('') || '<div class="muted small">Nothing yet.</div>'}</div></div>
        </div>
      </div>`,
  };
}
