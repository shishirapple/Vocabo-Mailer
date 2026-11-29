import * as store from '../lib/store.js';
import { toCsv } from '../lib/csv.js';
import { uid } from '../lib/util.js';
import { state, nav } from '../ui/state.js';
import { $, esc, icon, badge, progress, pct, num, shortTime, timeAgo, duration, toast, confirmModal, openModal, menu, download, withBusy, send, slug } from '../ui/kit.js';
import { engagement, inboxSignal } from '../ui/shared.js';
import { duplicateDraft, toText } from './campaigns.js';

let cur = null;

export async function render(params) {
  const c = await store.getCampaign(params.id);
  if (!c) { toast('Campaign not found', 'error'); return nav.go('campaigns'); }
  cur = c;
  const ts = await store.getStats(c.id);
  const e = engagement(c, ts);
  const s = store.campaignStats(c);
  const mine = !c.ownerDevice || c.ownerDevice === state.deviceId;
  const br = s.bounceRate * 100;
  const health = s.attempted < 10 ? ['blue', 'Not enough data yet'] : br < 2 ? ['green', 'Healthy'] : br <= 5 ? ['amber', 'Watch out'] : ['red', 'Too high'];
  const sig = inboxSignal(e);
  const recKey = `rec_${c.id}`;
  const recOpen = state.ui[recKey] ?? ['running', 'scheduled', 'paused'].includes(c.status);
  const filter = state.ui[`f_${c.id}`] || 'all';
  const q = (state.ui[`q_${c.id}`] || '').toLowerCase();
  const opened = (i) => ts?.opens?.[i], clicked = (i) => ts?.clicks?.[i], unsub = (i) => ts?.unsubs?.[i];
  const counts = { all: s.total, queued: s.queued + s.sending, sent: s.sent, failed: s.failed, bounced: s.bounced, skipped: s.skipped };
  if (e.tracked) Object.assign(counts, { opened: e.opened, 'not opened': Math.max(0, s.sent - e.opened), clicked: e.clicked });
  if (s.replied) counts.replied = s.replied;
  const match = (r) => {
    if (q && !`${r.email} ${r.vars?.name || ''}`.toLowerCase().includes(q)) return false;
    switch (filter) {
      case 'all': return true;
      case 'queued': return r.status === 'queued' || r.status === 'sending';
      case 'opened': return !!opened(r.i);
      case 'not opened': return r.status === 'sent' && !opened(r.i);
      case 'clicked': return !!clicked(r.i);
      case 'replied': return !!r.replied;
      default: return r.status === filter;
    }
  };
  const rows = c.recipients.map((r, i) => ({ ...r, i })).filter(match);
  const topLinks = Object.entries(ts?.links || {}).sort((a, b) => b[1].people - a[1].people).slice(0, 6);
  const nonOpeners = e.tracked ? c.recipients.filter((r, i) => r.status === 'sent' && !opened(i) && !unsub(i)).length : 0;

  let alert = '';
  if (!mine) alert = `<div class="alert info">${icon('info')}<div>This campaign is running on a teammate's computer — you are seeing a synced copy.</div></div>`;
  else if (c.status === 'running' && c.ab?.phase === 'waiting') alert = `<div class="alert info">${icon('split')}<div><div class="t">A/B test group sent — waiting for results</div>The winning subject goes to the remaining ${num(s.held)} people in <b id="ab-left">${duration(c.ab.testEndsAt - Date.now())}</b>.</div></div>`;
  else if (c.status === 'running') alert = `<div class="alert info">${icon('send')}<div><div class="t">Sending now</div>Next email in <b id="next-in">${Math.max(0, Math.ceil(((c.nextSendAt || 0) - Date.now()) / 1000))}s</b>. Keep Chrome open — you can close this tab.</div></div>`;
  else if (c.status === 'scheduled') alert = `<div class="alert info">${icon('calendar')}<div><div class="t">Scheduled for ${new Date(c.scheduledAt).toLocaleString([], { dateStyle: 'full', timeStyle: 'short' })}</div>Starts in <b id="starts-in">${duration(c.scheduledAt - Date.now())}</b>. Your computer must be on with Chrome open.</div></div>`;
  else if (c.status === 'paused') alert = `<div class="alert warn">${icon('pause')}<div><div class="t">Paused</div>${esc(c.pauseReason || 'Paused')}${c.resumeAt ? `<br>Resumes automatically ${new Date(c.resumeAt).toLocaleString()}.` : ''}</div></div>`;
  else if (c.status === 'completed') alert = `<div class="alert ok">${icon('checkCircle')}<div><div class="t">Finished ${timeAgo(c.finishedAt)}</div>Opens, clicks, bounces and replies keep updating automatically for the next days.</div>${nonOpeners ? `<div class="actions"><button class="btn sm primary" data-a="resend">${icon('retry', 'sm')}Resend to ${num(nonOpeners)} non-openers</button></div>` : ''}</div>`;
  else if (c.status === 'cancelled') alert = `<div class="alert error">${icon('ban')}<div>Cancelled — unsent recipients were skipped.</div></div>`;

  const kpi = (cls, ic, label, n, rate, sub) => `<div class="kpi ${cls}"><div class="l">${icon(ic)}${label}</div><div class="n">${n}${rate !== undefined ? `<span class="r">${rate}</span>` : ''}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
  const abCard = c.ab ? abHtml(c, ts) : '';

  return {
    crumbs: [{ label: 'Campaigns', to: 'campaigns' }, { label: c.name }],
    title: `${esc(c.name)} ${badge(c.status)}${c.topic ? `<span class="chip topic">${esc(c.topic)}</span>` : ''}`,
    sub: `${esc(c.templateName)} · ${esc(c.fromName)} &lt;${esc(c.fromEmail)}&gt; · “${esc(c.subject)}”${c.ab ? ` / “${esc(c.ab.subjectB)}”` : ''}`,
    actions: mine ? `
      ${c.status === 'running' ? `<button class="btn" data-a="pause">${icon('pause')}Pause</button>` : ''}
      ${['paused', 'draft'].includes(c.status) ? `<button class="btn primary" data-a="resume">${icon('play')}Resume</button>` : ''}
      ${c.status === 'scheduled' ? `<button class="btn" data-a="pause">${icon('pause')}Hold</button>` : ''}
      ${s.failed ? `<button class="btn" data-a="retry">${icon('retry')}Retry ${s.failed} failed</button>` : ''}
      ${c.tracking ? `<button class="btn" data-a="stats">${icon('refresh')}Refresh stats</button>` : ''}
      <button class="icon-btn bordered" data-a="more" title="More actions">${icon('more')}</button>` : `<button class="icon-btn bordered" data-a="more">${icon('more')}</button>`,
    watch: ['camp:' + c.id, 'stats:' + c.id],
    body: `
      ${alert}
      <div class="kpis">
        ${kpi('green', 'inbox', 'Delivered', num(s.sent), s.total ? pct(s.sent / s.total) : '', `of ${num(s.total)} recipients`)}
        ${e.tracked ? kpi('blue', 'mailOpen', 'Opened', num(e.opened), pct(e.openRate), sig ? `<span class="dot ${sig[0]}"></span> ${sig[1]}` : 'Updates every 10 minutes') : kpi('', 'mailOpen', 'Opened', '—', undefined, 'Tracking was off')}
        ${e.tracked ? kpi('blue', 'click', 'Clicked', num(e.clicked), pct(e.clickRate), `${pct(e.clickToOpen)} of openers`) : ''}
        ${kpi('violet', 'reply', 'Replied', num(e.replied), e.delivered ? pct(e.replyRate) : '', 'Hot leads')}
        ${e.tracked ? kpi('amber', 'userX', 'Unsubscribed', num(e.unsubs), e.delivered ? pct(e.unsubs / e.delivered) : '', '') : ''}
        ${kpi('red', 'alert', 'Bounced · failed', num(s.bounced + s.failed), s.attempted ? pct(s.bounceRate) : '', `<span class="badge ${health[0]}" style="height:18px">${health[1]}</span>`)}
      </div>
      ${abCard}
      <div class="card card-pad" style="margin-bottom:16px">
        <div class="row"><b>${num(s.done)} of ${num(s.total)} processed</b>
          <span class="muted small">${s.queued - s.held > 0 && c.status === 'running' ? `· about ${duration((s.queued - s.held) * c.delaySec * 1000)} left` : ''}</span>
          <span class="spacer"></span>
          <span class="row small" style="gap:14px">
            <span class="it"><span class="dot green"></span> Sent ${num(s.sent)}</span>
            <span class="it"><span class="dot red"></span> Failed/bounced ${num(s.failed + s.bounced)}</span>
            <span class="it"><span class="dot amber"></span> Skipped ${num(s.skipped)}</span>
          </span></div>
        <div style="margin-top:12px">${progress(s)}</div>
      </div>
      ${topLinks.length ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><div class="icon-tile blue">${icon('link')}</div><div><div class="t">Most clicked links</div><div class="d">Which part of the email people acted on</div></div></div>
        <div class="card-body" style="padding:12px 0 6px"><table class="table"><thead><tr><th>Link</th><th class="num">People</th><th class="num">Clicks</th></tr></thead><tbody>
        ${topLinks.map(([u, l]) => `<tr><td class="small mono" style="word-break:break-all">${esc(u)}</td><td class="num">${l.people}</td><td class="num">${l.n}</td></tr>`).join('')}</tbody></table></div></div>` : ''}

      <div class="card collapse ${recOpen ? 'open' : ''}" id="rec">
        <div class="collapse-head" data-a="toggle-rec">
          ${icon('chevR', 'chev')}
          <div><div class="b">Recipients <span class="muted">· ${num(s.total)}</span></div><div class="xs muted">Who got it, when, and what they did</div></div>
          <span class="spacer"></span>
          <span class="row small muted" style="gap:12px">${c.status === 'running' ? '<span class="badge blue live">Live</span>' : ''}<span>${num(s.sent)} sent</span>${s.queued ? `<span>${num(s.queued)} pending</span>` : ''}</span>
        </div>
        <div class="collapse-body">
          <div class="row" style="padding:14px 16px;gap:12px;border-bottom:1px solid var(--border)">
            <div class="filters">${Object.entries(counts).map(([k, n]) => `<button class="filter ${filter === k ? 'on' : ''}" data-f="${k}">${k}<span class="n">${n}</span></button>`).join('')}</div>
            <span class="spacer"></span>
            <div class="input-icon" style="width:220px">${icon('search')}<input class="input" id="rq" placeholder="Search email or name" value="${esc(state.ui[`q_${c.id}`] || '')}" style="min-height:32px"></div>
            <button class="btn sm" data-a="seg" title="Use these people in a new campaign or save as a list">${icon('users', 'sm')}Use ${num(rows.length)} …</button>
          </div>
          <div class="table-wrap" style="max-height:560px"><table class="table">
            <thead><tr><th style="width:52px">#</th><th>Email</th><th>Name</th><th>Status</th><th>Sent</th>${c.tracking ? '<th>Opened</th><th>Clicked</th>' : ''}<th>Replied</th><th>Details</th></tr></thead>
            <tbody>${rows.slice(0, 2500).map((r) => {
              const o = opened(r.i), k = clicked(r.i), u = unsub(r.i);
              const st = r.status === 'queued' && r.hold ? 'held' : r.status;
              return `<tr>
                <td class="muted xs">${r.i + 1}</td>
                <td>${esc(r.email)}${r.variant && c.ab ? ` <span class="chip" style="height:18px">${r.variant}</span>` : ''}</td>
                <td class="small text-2">${esc(r.vars?.name || '')}</td>
                <td>${badge(st)}${u ? ' <span class="badge amber plain">Unsubscribed</span>' : ''}</td>
                <td class="small muted nowrap">${r.sentAt ? shortTime(r.sentAt) : ''}</td>
                ${c.tracking ? `<td class="nowrap">${o ? `<span class="tick">${icon('check', 'sm')}${shortTime(o.first)}${o.n > 1 ? ` · ${o.n}×` : ''}</span>` : '<span class="muted">—</span>'}</td>
                <td class="nowrap">${k ? `<span class="tick">${icon('check', 'sm')}${shortTime(k.first)}</span>` : '<span class="muted">—</span>'}</td>` : ''}
                <td class="nowrap">${r.replied ? `<span class="tick" style="color:var(--violet)">${icon('reply', 'sm')}${shortTime(r.replied)}</span>` : '<span class="muted">—</span>'}</td>
                <td class="err-text">${esc(r.error || '')}</td></tr>`;
            }).join('') || `<tr><td colspan="9" class="muted" style="text-align:center;padding:36px">No one matches this filter</td></tr>`}</tbody>
          </table></div>
        </div>
      </div>`,
    mount() {
      $('#rq')?.addEventListener('input', (ev) => {
        state.ui[`q_${c.id}`] = ev.target.value;
        clearTimeout(this._t);
        this._t = setTimeout(() => { nav.refresh().then(() => { const el = $('#rq'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }); }, 250);
      });
    },
    tick() {
      if ($('#next-in')) $('#next-in').textContent = `${Math.max(0, Math.ceil(((cur.nextSendAt || 0) - Date.now()) / 1000))}s`;
      if ($('#ab-left')) $('#ab-left').textContent = duration(cur.ab.testEndsAt - Date.now());
      if ($('#starts-in')) $('#starts-in').textContent = duration(cur.scheduledAt - Date.now());
    },
    async onClick(ev) {
      const f = ev.target.closest('[data-f]');
      if (f) { state.ui[`f_${c.id}`] = f.dataset.f; return nav.refresh(); }
      const b = ev.target.closest('[data-a]');
      if (!b) return;
      const act = b.dataset.a;
      try {
        if (act === 'toggle-rec') { state.ui[recKey] = !$('#rec').classList.contains('open'); $('#rec').classList.toggle('open'); return; }
        if (act === 'pause') return send('campaign:pause', { id: c.id });
        if (act === 'resume') { if (!state.account) return toast('Connect Gmail first.', 'error'); return send('campaign:resume', { id: c.id }); }
        if (act === 'retry') { const r = await send('campaign:retryFailed', { id: c.id }); return toast(`Re-queued ${r.retried} recipient(s)`, 'ok'); }
        if (act === 'stats') return withBusy(b, async () => { await send('stats:refresh', { id: c.id }); await send('notices:check'); toast('Opens, clicks, bounces and replies updated', 'ok'); });
        if (act === 'resend') return resendNonOpeners(c, ts);
        if (act === 'seg') return segmentMenu(b, c, rows);
        if (act === 'more') {
          const k = await menu(b, [
            { key: 'dup', icon: 'copy', label: 'Duplicate campaign' },
            ...(nonOpeners ? [{ key: 'resend', icon: 'retry', label: `Resend to ${nonOpeners} non-openers` }] : []),
            { key: 'export', icon: 'download', label: 'Export report (CSV)' },
            { key: 'check', icon: 'inbox', label: 'Check bounces & replies now' },
            '-',
            ['running', 'paused', 'scheduled'].includes(c.status) ? { key: 'cancel', icon: 'ban', label: 'Cancel campaign', danger: true } : { key: 'del', icon: 'trash', label: 'Delete campaign', danger: true },
          ]);
          if (k === 'dup') return nav.go('new-campaign', { draft: duplicateDraft(c) });
          if (k === 'resend') return resendNonOpeners(c, ts);
          if (k === 'export') return exportReport(c, ts);
          if (k === 'check') { const r = await send('notices:check'); return toast(`${r.bounces} new bounce(s), ${r.replies} repl${r.replies === 1 ? 'y' : 'ies'}, ${r.unsubscribes} unsubscribe(s)`, 'ok'); }
          if (k === 'cancel' && (await confirmModal('Cancel this campaign?', 'Emails already sent stay sent. Everyone else is skipped.', 'Cancel campaign', true))) return send('campaign:cancel', { id: c.id });
          if (k === 'del' && (await confirmModal('Delete this campaign?', 'Removes the campaign and its report from this browser (and from team sync).', 'Delete', true))) { await send('campaign:delete', { id: c.id }); return nav.go('campaigns'); }
        }
      } catch (err) { toast(err.message, 'error'); }
    },
  };
}

function abHtml(c, ts) {
  const v = (key, subj) => {
    const idx = c.recipients.map((r, i) => (r.variant === key && r.status === 'sent' && !(c.ab.winner && c.ab.decidedAt && r.sentAt > c.ab.decidedAt) ? i : -1)).filter((i) => i >= 0);
    const o = idx.filter((i) => ts?.opens?.[i]).length, k = idx.filter((i) => ts?.clicks?.[i]).length;
    const res = c.ab.results?.[key];
    const d = res?.delivered ?? idx.length, or = res ? res.openRate : idx.length ? o / idx.length : 0, cr = res ? res.clickRate : idx.length ? k / idx.length : 0;
    const win = c.ab.winner === key;
    return `<div class="ab-v ${win ? 'win' : ''}">${win ? '<span class="tag">Winner</span>' : ''}
      <div class="xs muted b">SUBJECT ${key}</div><div class="b" style="margin:4px 0 12px">${esc(subj)}</div>
      <div class="row small" style="gap:18px"><span>Test group <b>${num(d)}</b></span><span>Opened <b>${pct(or)}</b></span><span>Clicked <b>${pct(cr)}</b></span></div></div>`;
  };
  const phase = { pending: 'Starts with the campaign', testing: 'Sending to the test group…', waiting: `Deciding ${shortTime(c.ab.testEndsAt)}`, done: c.ab.winner ? `decided ${shortTime(c.ab.decidedAt)}` : c.ab.note || "done" }[c.ab.phase] || '';
  return `<div class="card" style="margin-bottom:16px"><div class="card-head"><div class="icon-tile violet">${icon('split')}</div><div><div class="t">A/B subject test</div><div class="d">${c.ab.testPct}% test group · winner by ${c.ab.metric === 'clicks' ? 'click' : 'open'} rate · ${esc(phase)}</div></div></div>
    <div class="card-body"><div class="ab-card">${v('A', c.subject)}${v('B', c.ab.subjectB)}</div></div></div>`;
}

async function resendNonOpeners(c, ts) {
  const list = c.recipients.filter((r, i) => r.status === 'sent' && !ts?.opens?.[i] && !ts?.unsubs?.[i]).map((r) => ({ email: r.email, vars: r.vars || {} }));
  const m = openModal({
    title: `Resend to ${num(list.length)} people who didn't open`,
    desc: 'A new subject usually works best. The frequency cap is turned off for this follow-up.',
    body: `<div class="field"><label class="label">New subject</label><input class="input" id="rs-subj" value="${esc(c.subject)}"><span class="hint">Tip: try a question, add urgency (“last day”), or mention their name.</span></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>${icon('arrowR')}Continue</button>`,
    onClick: (e, close) => {
      if (!e.target.closest('[data-ok]')) return;
      const subject = m.el.querySelector('#rs-subj').value.trim() || c.subject;
      close();
      nav.go('new-campaign', { draft: { ...duplicateDraft(c, list), name: `${c.name} — reminder`, subject, abOn: false, freqCap: false, parentId: c.id } });
    },
  });
}

async function segmentMenu(btn, c, rows) {
  const list = rows.map((r) => ({ email: r.email, vars: r.vars || {} }));
  if (!list.length) return toast('No one in this filter.', 'error');
  const k = await menu(btn, [
    { key: 'new', icon: 'send', label: `New campaign to these ${list.length}` },
    { key: 'list', icon: 'save', label: 'Save as a list' },
    { key: 'csv', icon: 'download', label: 'Export as CSV' },
  ]);
  if (k === 'new') nav.go('new-campaign', { draft: { ...duplicateDraft(c, list), name: `${c.name} — follow-up`, freqCap: false } });
  if (k === 'csv') download(`${slug(c.name)}-segment.csv`, '﻿' + toText(list, c.columns), 'text/csv');
  if (k === 'list') {
    const m = openModal({
      title: 'Save as a list',
      desc: `${num(list.length)} people from “${esc(c.name)}”.`,
      body: `<div class="field"><label class="label">List name</label><input class="input" id="ln" value="${esc(c.name)} — ${esc(state.ui[`f_${c.id}`] || 'all')}"></div>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>${icon('save')}Save list</button>`,
      onClick: async (e, close) => {
        if (!e.target.closest('[data-ok]')) return;
        const name = m.el.querySelector('#ln').value.trim() || 'Untitled list';
        await store.saveList({ id: uid(), name, recipients: list, columns: c.columns, createdAt: Date.now(), source: `campaign:${c.id}` });
        close();
        toast(`Saved “${name}” — find it under Lists & suppression`, 'ok');
      },
    });
  }
}

function exportReport(c, ts) {
  const cols = c.columns.filter((x) => x !== 'email');
  const rows = [['email', ...cols, 'status', 'variant', 'sent_at', 'opened_at', 'opens', 'clicked_at', 'clicks', 'replied_at', 'unsubscribed', 'details']];
  c.recipients.forEach((r, i) => {
    const o = ts?.opens?.[i], k = ts?.clicks?.[i];
    const iso = (t) => (t ? new Date(t).toISOString() : '');
    rows.push([r.email, ...cols.map((x) => r.vars?.[x] ?? ''), r.status, r.variant || '', iso(r.sentAt), iso(o?.first), o?.n || 0, iso(k?.first), k?.n || 0, iso(r.replied), ts?.unsubs?.[i] ? 'yes' : '', r.error || '']);
  });
  download(`${slug(c.name)}-report.csv`, toCsv(rows), 'text/csv');
}
