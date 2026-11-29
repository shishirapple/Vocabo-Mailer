import * as store from '../lib/store.js';
import * as cloud from '../lib/cloud.js';
import * as gmail from '../lib/gmail.js';
import { todayKey, warmupLimit } from '../lib/util.js';
import { state, nav } from '../ui/state.js';
import { $, esc, icon, toast, confirmModal, download, pickFiles, withBusy, sw, timeAgo, send } from '../ui/kit.js';

const SECTIONS = [['account', 'mail', 'Gmail account'], ['sending', 'send', 'Sending & safety'], ['images', 'image', 'Image links'], ['cloud', 'cloud', 'Cloud connection'], ['notify', 'bell', 'Notifications'], ['deliver', 'shield', 'Deliverability'], ['data', 'save', 'Backup & data']];

export async function render() {
  const s = state.settings;
  const tr = s.tracking;
  const missing = /^PASTE_/.test(chrome.runtime.getManifest().oauth2?.client_id || '');
  const syncLast = await store.get('syncLast');
  const warm = s.warmup.enabled && s.warmup.startedAt ? warmupLimit(s.warmup.startedAt) : null;
  const sec = (id, ic, title, desc, body, foot = '') => `<section class="card" id="sec-${id}" style="margin-bottom:18px">
    <div class="card-head bordered"><div class="icon-tile gray">${icon(ic)}</div><div><div class="t">${title}</div><div class="d">${desc}</div></div></div>
    <div class="card-body">${body}</div>${foot ? `<div class="card-foot">${foot}</div>` : ''}</section>`;
  const row = (t, d, ctl) => `<div class="setting-row"><div class="txt"><div class="t">${t}</div><div class="d">${d}</div></div><div class="ctl">${ctl}</div></div>`;

  return {
    crumbs: [{ label: 'Settings' }],
    title: 'Settings',
    sub: 'Account, sending rules, cloud features and notifications.',
    actions: `<button class="btn primary" data-a="save">${icon('save')}Save changes</button>`,
    watch: ['account'],
    onSave: save,
    onInput: () => { state.dirty = true; },
    onChange: () => { state.dirty = true; },
    body: `
    <div style="display:grid;grid-template-columns:200px minmax(0,1fr);gap:24px;align-items:start">
      <nav class="sticky-col" style="display:flex;flex-direction:column;gap:2px">${SECTIONS.map(([id, ic, l]) => `<button class="nav-item" data-jump="${id}">${icon(ic)}${l}</button>`).join('')}</nav>
      <div>
      ${sec('account', 'mail', 'Gmail account', 'Emails are sent through the official Gmail API — exactly the HTML you designed.', `
        ${missing ? `<div class="alert warn">${icon('alert')}<div><div class="t">One-time Google setup needed (≈10 min)</div>
          <ol style="margin:6px 0 0;padding-left:18px;line-height:1.9">
            <li>console.cloud.google.com → create a project → enable <b>Gmail API</b>.</li>
            <li>Google Auth Platform → Audience → External → add your Gmail as a <b>test user</b>.</li>
            <li>Clients → Create client → <b>Chrome Extension</b> → Item ID <code class="k">${chrome.runtime.id}</code></li>
            <li>Paste the Client ID into <code class="k">manifest.json</code> → <code class="k">oauth2.client_id</code> and reload the extension.</li></ol></div></div>` : ''}
        <div class="row" style="gap:14px">
          <span class="avatar ${state.account ? '' : 'off'}" style="width:42px;height:42px;font-size:16px">${state.account ? esc(state.account.email[0].toUpperCase()) : icon('mail')}</span>
          <div style="flex:1"><div class="b">${state.account ? esc(state.account.email) : 'Not connected'}</div><div class="small muted">${state.account ? `Connected ${timeAgo(state.account.connectedAt)}` : 'Connect to start sending'}</div></div>
          ${state.account ? `<button class="btn" data-a="reconnect">${icon('refresh')}Reconnect</button><button class="btn danger" data-a="disconnect">${icon('logout')}Disconnect</button>`
            : `<button class="btn primary" data-a="connect" ${missing ? 'disabled' : ''}>${icon('link')}Connect Gmail</button>`}
        </div>`)}

      ${sec('sending', 'send', 'Sending & safety', 'Defaults for new campaigns, plus guard rails that protect your Gmail account.', `
        <div class="grid g2" style="gap:0 16px">
          <div class="field"><label class="label">Default From name</label><input class="input" id="s-from" value="${esc(s.fromName)}"></div>
          <div class="field"><label class="label">Default Reply-to <span class="opt">optional</span></label><input class="input" id="s-reply" value="${esc(s.replyTo)}" placeholder="support@yourdomain.com"></div>
          <div class="field"><label class="label">Gap between emails</label><div class="input-group"><input class="input" type="number" min="5" id="s-delay" value="${s.delaySec}"><span class="btn" style="pointer-events:none;box-shadow:none">seconds</span></div></div>
          <div class="field"><label class="label">Gmail daily limit</label><input class="input" type="number" min="1" id="s-limit" value="${s.dailyLimit}"><span class="hint">Gmail allows ~500/day (@gmail.com) or ~2,000 (Workspace). Recommended: 400 / 1,500.</span></div>
          <div class="field"><label class="label">Default test recipients</label><input class="input" id="s-test" value="${esc(s.testEmails)}" placeholder="you@gmail.com, teammate@outlook.com"></div>
          <div class="field"><label class="label">Frequency cap</label><select class="select" id="s-freq">${[[0, 'Off'], [1, '1 day'], [2, '2 days'], [3, '3 days'], [5, '5 days'], [7, '7 days']].map(([v, l]) => `<option value="${v}" ${+s.freqCapDays === v ? 'selected' : ''}>${v ? `Skip people emailed in the last ${l}` : l}</option>`).join('')}</select></div>
        </div>
        <div style="margin-top:6px">
          ${row(`${icon('flame', 'sm')} Warm-up mode`, warm ? `Day ${warm.day} — today's limit is <b>${Math.min(warm.limit, s.dailyLimit)}</b>. Starts at 50/day and grows to your daily limit over ~2 weeks.` : 'For a new or rarely-used Gmail: start at 50/day and grow slowly so Gmail learns to trust you.', sw('s-warm', s.warmup.enabled))}
          ${row('Randomise the gap', 'Vary the gap by ±30% so sending looks natural.', sw('s-jitter', s.jitter))}
          ${row('Auto-pause on high bounces', 'Pause a campaign if more than 5% of emails bounce — usually an old or bought list.', sw('s-bounce', s.bounceAutoPause))}
          ${row('Auto-pause on low opens', 'Pause if fewer than 5% open within 2 hours (needs tracking) — usually means Spam.', sw('s-lowopen', s.lowOpenPause))}
          ${row('UTM tags on links', `Adds utm_source / utm_medium / utm_campaign so your analytics shows which email brought people.`, sw('s-utm', s.utm.enabled))}
        </div>
        <div class="grid g2" style="gap:0 16px;margin-top:8px">
          <div class="field"><label class="label">utm_source</label><input class="input mono" id="s-utm-src" value="${esc(s.utm.source)}"></div>
          <div class="field"><label class="label">utm_medium</label><input class="input mono" id="s-utm-med" value="${esc(s.utm.medium)}"></div>
        </div>`)}

      ${sec('images', 'image', 'Image links', 'Where your email images are hosted (your Cloudflare Pages site). When you import an email whose images point to files on your computer, each online link starts with this address.', `
        <div class="field" style="max-width:560px"><label class="label">Image base URL</label><input class="input mono" id="s-asset" value="${esc(s.assetBase)}" placeholder="https://email-template-assets.pages.dev/">
          <span class="hint">Example: a file in your repo at <code class="k">icons/envelope-icon.png</code> becomes <code class="k">${esc((s.assetBase || '').replace(/\/?$/, '/'))}icons/envelope-icon.png</code></span></div>`)}

      ${sec('cloud', 'cloud', 'Cloud connection', 'Your own free Cloudflare worker powers tracking, the unsubscribe page, image hosting and team sync. Setup guide: <code class="k">tracker/SETUP.md</code>.', `
        <div class="grid g2" style="gap:0 16px">
          <div class="field"><label class="label">Worker URL</label><input class="input" id="t-url" value="${esc(tr.url)}" placeholder="https://vocabo-email-tracker.yourname.workers.dev"></div>
          <div class="field"><label class="label">Secret key <span class="opt">· same as SECRET in the worker</span></label>
            <div class="input-group"><input class="input mono" id="t-secret" type="password" value="${esc(tr.secret)}" autocomplete="off"><button class="btn" data-a="show-secret" title="Show / hide">${icon('eye')}</button><button class="btn" data-a="gen-secret">${icon('key')}Generate</button></div></div>
        </div>
        <div class="row" style="margin-bottom:6px"><button class="btn sm" data-a="test-cloud">${icon('zap', 'sm')}Test connection</button><span class="small" id="t-status"></span></div>
        <div style="margin-top:10px">
          ${row(`${icon('mailOpen', 'sm')} Track opens & clicks`, 'Invisible 1×1 image + links through your worker. Needed for Insights, A/B tests and low-open protection.', sw('t-on', tr.enabled))}
          ${row('Count opens', 'Records when an email is opened.', sw('t-opens', tr.opens))}
          ${row('Count link clicks', 'Records clicks, then sends people on to the real page instantly.', sw('t-clicks', tr.clicks))}
          ${row(`${icon('userX', 'sm')} One-click unsubscribe page`, 'A real unsubscribe page plus Gmail’s “Unsubscribe” button. Strongly recommended for bulk mail.', sw('t-unsub', tr.unsub))}
          ${row(`${icon('image', 'sm')} Image hosting`, 'Upload images straight from the visual builder — no more broken Canva images.', sw('t-images', tr.images))}
          ${row(`${icon('cloud', 'sm')} Backup & team sync`, `Templates, campaigns, lists and the suppression list are backed up to your worker every 2 minutes. Teammates with the same URL + secret see the same data.${syncLast ? ` <br>Last sync ${timeAgo(syncLast.at)} · ${syncLast.pushed} up · ${syncLast.pulled} down.` : ''}`, `${sw('t-sync', tr.sync)}<button class="btn sm" data-a="sync-now" ${tr.sync ? '' : 'disabled'}>${icon('refresh', 'sm')}Sync now</button>`)}
        </div>`)}

      ${sec('notify', 'bell', 'Notifications', 'Get a Telegram message when a campaign finishes, pauses, or an A/B test is decided (sent through your worker).', `
        ${row('Telegram notifications', 'Create a bot with <b>@BotFather</b>, copy its token, then message the bot once and get your chat id from <b>@userinfobot</b>.', sw('n-on', s.telegram.enabled))}
        <div class="grid g2" style="gap:0 16px;margin-top:6px">
          <div class="field"><label class="label">Bot token</label><input class="input mono" id="n-token" type="password" value="${esc(s.telegram.botToken)}" placeholder="123456:ABC-DEF…"></div>
          <div class="field"><label class="label">Chat id</label><input class="input mono" id="n-chat" value="${esc(s.telegram.chatId)}" placeholder="e.g. 123456789"></div>
        </div>
        <button class="btn sm" data-a="test-notify">${icon('chat', 'sm')}Send test message</button>`)}

      ${sec('deliver', 'shield', 'Deliverability', 'What the numbers mean — and what really gets you into the inbox.', `
        <div class="grid g2" style="gap:12px">
          ${[['inbox', 'Delivered', 'Gmail accepted the email and it did not bounce. Exact.'], ['mailOpen', 'Opened', 'The tracking image loaded. Good for comparing campaigns; not exact.'],
            ['alert', 'Bounced', 'The recipient server rejected it (address doesn’t exist, mailbox full). Detected automatically and suppressed.'], ['reply', 'Replied', 'Someone answered in the same Gmail thread. Your hottest leads.'],
            ['userX', 'Unsubscribed', 'From the unsubscribe page, Gmail’s button, or an “unsubscribe” reply.'], ['ban', 'Inbox vs Spam', 'No sender can see this directly. Use open rate as the signal, and the Spam score test in the editor.']]
            .map(([ic, t, d]) => `<div class="row nowrap" style="align-items:flex-start;gap:12px"><div class="icon-tile gray" style="width:32px;height:32px">${icon(ic, 'sm')}</div><div><div class="b small">${t}</div><div class="small muted">${d}</div></div></div>`).join('')}
        </div>
        <div class="alert ok" style="margin:16px 0 0">${icon('sparkles')}<div><div class="t">Biggest wins</div>Only email people who signed up · keep the unsubscribe page on · text-rich designs (not one big image) · warm up new accounts · send slowly · same From name every time.</div></div>`)}

      ${sec('data', 'save', 'Backup & data', 'Download everything as a file, or move it to another computer.', `
        <div class="row"><button class="btn" data-a="backup">${icon('download')}Export backup</button><button class="btn" data-a="restore">${icon('upload')}Restore backup</button></div>
        <div class="hint" style="margin-top:12px">Device id <code class="k">${esc(state.deviceId)}</code> · Extension id <code class="k">${chrome.runtime.id}</code> · Version 2.0</div>`)}
      </div>
    </div>`,
    async onClick(e) {
      const j = e.target.closest('[data-jump]');
      if (j) return $(`#sec-${j.dataset.jump}`).scrollIntoView({ behavior: 'smooth', block: 'start' });
      const b = e.target.closest('[data-a]');
      if (!b) return;
      switch (b.dataset.a) {
        case 'save': return save();
        case 'connect': return nav.connectGmail();
        case 'reconnect': await gmail.disconnect(); return nav.connectGmail();
        case 'disconnect':
          if (!(await confirmModal('Disconnect Gmail?', 'Running campaigns pause until you connect again.', 'Disconnect', true))) return;
          await gmail.disconnect();
          await store.remove('account');
          toast('Gmail disconnected');
          return nav.refreshSidebar();
        case 'show-secret': { const i = $('#t-secret'); i.type = i.type === 'password' ? 'text' : 'password'; return; }
        case 'gen-secret':
          if (state.settings.tracking.secret && !(await confirmModal('Generate a new secret?', 'You must paste the new value into the worker (SECRET) too, or tracking and sync stop working. Old tracking links keep working only with the old secret.', 'Generate', true))) return;
          $('#t-secret').value = [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, '0')).join('');
          $('#t-secret').type = 'text';
          return toast('New secret generated — paste it into the worker as SECRET, then Save changes.', 'ok');
        case 'test-cloud': return withBusy(b, async () => {
          try {
            const h = await cloud.health({ url: $('#t-url').value.trim().replace(/\/+$/, ''), secret: $('#t-secret').value.trim() });
            $('#t-status').innerHTML = h.version >= 2 ? `<span style="color:var(--brand)">${icon('checkCircle', 'sm')} Connected · worker v${h.version}</span>`
              : `<span style="color:var(--warn)">${icon('alert', 'sm')} Connected, but the worker is v1 — paste the new tracker/worker.js into Cloudflare to enable unsubscribe, images and sync.</span>`;
          } catch (err) { $('#t-status').innerHTML = `<span style="color:var(--danger)">${icon('alertCircle', 'sm')} ${esc(err.message)}</span>`; }
        });
        case 'sync-now': return withBusy(b, async () => { await save(true); const r = await send('sync:now'); toast(`Synced — ${r.pushed} uploaded, ${r.pulled} downloaded`, 'ok'); nav.refresh(); });
        case 'test-notify': return withBusy(b, async () => { await save(true); await send('notify:test'); toast('Test message sent — check Telegram', 'ok'); });
        case 'backup': return exportBackup();
        case 'restore': return importBackup();
      }
    },
  };
}

async function save(silent = false) {
  const s = state.settings;
  const v = (id) => $(id)?.value?.trim() ?? '';
  const c = (id) => !!$(id)?.checked;
  const warmOn = c('#s-warm');
  const url = v('#t-url').replace(/\/+$/, '');
  const secret = v('#t-secret');
  if ((c('#t-on') || c('#t-sync')) && (!/^https:\/\//.test(url) || secret.length < 16)) {
    toast('Enter the https:// worker URL and a secret of at least 16 characters to use cloud features.', 'error');
    throw new Error('not connected');
  }
  await store.saveSettings({
    fromName: v('#s-from') || 'Vocabo',
    replyTo: v('#s-reply'),
    delaySec: Math.max(5, Number(v('#s-delay')) || 30),
    dailyLimit: Math.max(1, Number(v('#s-limit')) || 400),
    testEmails: v('#s-test'),
    assetBase: (v('#s-asset') || 'https://email-template-assets.pages.dev').replace(/\/?$/, '/'),
    freqCapDays: Number(v('#s-freq')) || 0,
    jitter: c('#s-jitter'),
    bounceAutoPause: c('#s-bounce'),
    lowOpenPause: c('#s-lowopen'),
    utm: { enabled: c('#s-utm'), source: v('#s-utm-src') || 'email', medium: v('#s-utm-med') || 'email' },
    warmup: { enabled: warmOn, startedAt: warmOn ? s.warmup.startedAt || Date.now() : null },
    tracking: { enabled: c('#t-on'), url, secret, opens: c('#t-opens'), clicks: c('#t-clicks'), unsub: c('#t-unsub'), images: c('#t-images'), sync: c('#t-sync') },
    telegram: { enabled: c('#n-on'), botToken: v('#n-token'), chatId: v('#n-chat') },
  });
  state.settings = await store.getSettings();
  state.dirty = false;
  await send('settings:changed').catch(() => {});
  store.addLog('info', 'Settings updated');
  nav.refreshSidebar();
  if (!silent) toast('Settings saved', 'ok');
}

export async function exportBackup() {
  const s = await store.getSettings();
  const data = {
    app: 'vocabo-mailer', version: 2, exportedAt: new Date().toISOString(),
    templates: await store.listTemplates(), lists: await store.listLists(), suppression: await store.getSuppression(),
    settings: { ...s, tracking: { ...s.tracking, secret: '' }, telegram: { ...s.telegram, botToken: '' } },
  };
  download(`vocabo-mailer-backup-${todayKey()}.json`, JSON.stringify(data, null, 2), 'application/json');
  toast('Backup downloaded (secrets are not included)', 'ok');
}

export async function importBackup() {
  const [f] = await pickFiles('.json');
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== 'vocabo-mailer') throw new Error('This is not a Vocabo Mailer backup file');
    for (const t of data.templates || []) await store.saveTemplate(t);
    for (const l of data.lists || []) await store.saveList(l);
    if (data.suppression) await store.set('suppression', { ...data.suppression, ...(await store.getSuppression()) });
    if (data.settings) {
      const cur = await store.getSettings();
      await store.saveSettings({ ...data.settings, tracking: { ...data.settings.tracking, secret: data.settings.tracking?.secret || cur.tracking.secret }, telegram: { ...data.settings.telegram, botToken: data.settings.telegram?.botToken || cur.telegram.botToken } });
    }
    state.settings = await store.getSettings();
    toast(`Restored ${data.templates?.length || 0} templates and ${data.lists?.length || 0} lists`, 'ok');
    nav.refresh();
  } catch (e) {
    toast('Restore failed: ' + e.message, 'error');
  }
}
