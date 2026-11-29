import * as store from '../lib/store.js';
import * as cloud from '../lib/cloud.js';
import { uid, isEmail } from '../lib/util.js';
import { PROVIDERS, presetHost } from '../lib/providers.js';
import { state, nav } from '../ui/state.js';
import { $, esc, icon, toast, confirmModal, openModal, menu, promptModal, withBusy, timeAgo, num, empty, send } from '../ui/kit.js';
import { composeRaw, sendRawVia } from '../ui/shared.js';

const SAMPLE = {
  name: 'Test',
  subject: 'Vocabo Mailer test — {{email}}',
  preheader: 'If you can read this, the account works.',
  html: `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f4f6f5;font-family:Arial,sans-serif"><table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px"><tr><td style="padding:28px">
    <div style="font-size:22px;font-weight:bold;color:#06703f">✓ It works</div>
    <p style="font-size:15px;color:#333;line-height:1.6">This test email was sent by Vocabo Mailer through this sending account. Check that it landed in the <b>inbox</b> (not Spam) and that the From name looks right.</p>
    </td></tr></table></td></tr></table></body></html>`,
};

export async function render() {
  const s = state.settings;
  const list = await store.getAccounts();
  const gm = await store.resolveAccount('gmail');
  const defId = s.defaultAccountId || 'gmail';
  const cloudOk = store.cloudOn(s);
  const usage = Object.fromEntries(await Promise.all(list.map(async (a) => [a.id, await store.accountUsage(a.id)])));
  const statusBadge = (a) => a.status === 'ok' ? '<span class="badge green">Working</span>' : a.status === 'error' ? '<span class="badge red">Problem</span>' : '<span class="badge">Not tested</span>';

  const card = (a) => {
    const p = PROVIDERS[a.provider] || PROVIDERS.custom;
    const u = usage[a.id];
    return `<div class="card">
      <div class="card-head">
        <div class="icon-tile ${a.status === 'error' ? 'red' : a.status === 'ok' ? '' : 'gray'}">${icon(p.icon)}</div>
        <div style="min-width:0;flex:1"><div class="t ellipsis">${esc(a.fromEmail)} ${a.id === defId ? `<span class="badge violet plain">${icon('star', 'sm')} Default</span>` : ''}</div>
          <div class="d">${esc(a.label || p.short)} · ${esc(a.host)}:${a.port} · ${a.secure === 'starttls' ? 'STARTTLS' : a.secure === 'none' ? 'no TLS' : 'SSL'}</div></div>
        <div class="actions">${statusBadge(a)}<button class="icon-btn" data-more="${a.id}">${icon('more')}</button></div>
      </div>
      <div class="card-body">
        <div class="row small" style="gap:22px">
          <span>From name <b>${esc(a.fromName || s.fromName)}</b></span>
          <span>Today <b>${num(u.day)}</b> / ${num(a.dailyLimit)}</span>
          <span>This hour <b>${num(u.hour)}</b> / ${num(a.hourlyLimit)}</span>
          ${a.lastTestAt ? `<span class="muted">Tested ${timeAgo(a.lastTestAt)}</span>` : ''}
        </div>
        ${a.status === 'error' && a.lastError ? `<div class="alert error" style="margin:12px 0 0">${icon('alertCircle')}<div>${esc(a.lastError)}</div></div>` : ''}
        <div class="progress thin" style="margin-top:12px"><span class="s" style="width:${Math.min(100, (u.day / (a.dailyLimit || 1)) * 100)}%"></span></div>
      </div>
      <div class="card-foot">
        <button class="btn sm" data-test="${a.id}">${icon('zap', 'sm')}Test login</button>
        <button class="btn sm" data-sendtest="${a.id}">${icon('send', 'sm')}Send test email</button>
        <span class="spacer"></span>
        <button class="btn sm ghost" data-edit="${a.id}">${icon('pencil', 'sm')}Edit</button>
      </div></div>`;
  };

  return {
    crumbs: [{ label: 'Sending accounts' }],
    title: 'Sending accounts',
    sub: 'Send from your Gmail, your own domain (cPanel, Hostinger, Zoho), Brevo, or more Gmail accounts — pick one per campaign.',
    actions: `<button class="btn primary" data-a="add">${icon('plus')}Add account</button>`,
    watch: ['accounts', 'acctUse:', 'account', 'settings'],
    body: `
      ${!cloudOk ? `<div class="alert warn">${icon('cloud')}<div><div class="t">Connect your cloud worker first</div>Accounts other than this Chrome profile's Gmail send through your Cloudflare worker (v3). Set it up in Settings → Cloud connection.</div><div class="actions"><button class="btn sm" data-go="settings">Open settings</button></div></div>` : ''}
      <div class="grid g2" style="align-items:start">
        <div class="card">
          <div class="card-head">
            <div class="icon-tile ${gm.connected ? '' : 'gray'}">${icon('mail')}</div>
            <div style="min-width:0;flex:1"><div class="t ellipsis">${esc(gm.fromEmail || 'Gmail not connected')} ${defId === 'gmail' ? `<span class="badge violet plain">${icon('star', 'sm')} Default</span>` : ''}</div>
              <div class="d">Gmail of this Chrome profile · official Gmail API</div></div>
            <div class="actions">${gm.connected ? '<span class="badge green">Connected</span>' : '<span class="badge">Not connected</span>'}${gm.connected && defId !== 'gmail' ? `<button class="icon-btn" title="Make default" data-default="gmail">${icon('star')}</button>` : ''}</div>
          </div>
          <div class="card-body small text-2">The only account where <b>bounces and replies</b> are detected automatically. Daily limit is set in Settings (${num(s.dailyLimit)}/day).</div>
          ${gm.connected ? '' : `<div class="card-foot"><button class="btn sm primary" data-a="connect">${icon('link', 'sm')}Connect Gmail</button></div>`}
        </div>
        ${list.map(card).join('')}
        ${!list.length ? `<div class="card">${empty('atSign', 'Add your domain email', 'cPanel, Hostinger, Zoho, Brevo or another Gmail with an App Password. Passwords are stored encrypted in your own cloud worker — never in the browser.', `<button class="btn primary" data-a="add">${icon('plus')}Add account</button>`)}</div>` : ''}
      </div>
      <div class="card card-pad" style="margin-top:18px">
        <div class="row nowrap" style="align-items:flex-start;gap:14px"><div class="icon-tile blue">${icon('shield')}</div>
        <div class="small text-2" style="line-height:1.7"><b style="color:var(--text)">Before sending from your own domain</b><br>
          Set up <b>SPF</b> and <b>DKIM</b> (cPanel → Email Deliverability → Repair · Hostinger/Brevo show the DNS records). Without them most emails land in Spam.
          Start slowly — 50–100 a day for the first week — and keep the hourly limit at or below what your host allows.</div></div>
      </div>`,
    async onClick(e) {
      const b = e.target.closest('[data-a],[data-test],[data-sendtest],[data-edit],[data-more],[data-default]');
      if (!b) return;
      try {
        if (b.dataset.a === 'add') return chooseProvider();
        if (b.dataset.a === 'connect') return nav.connectGmail();
        if (b.dataset.default) { await store.saveSettings({ defaultAccountId: b.dataset.default }); state.settings = await store.getSettings(); toast('Default account updated', 'ok'); return nav.refresh(); }
        if (b.dataset.test) return withBusy(b, () => testLogin(b.dataset.test));
        if (b.dataset.sendtest) return sendTest(b.dataset.sendtest);
        if (b.dataset.edit) return accountForm((await store.getAccounts()).find((a) => a.id === b.dataset.edit));
        if (b.dataset.more) {
          const a = (await store.getAccounts()).find((x) => x.id === b.dataset.more);
          const k = await menu(b, [
            ...(a.id !== defId ? [{ key: 'default', icon: 'star', label: 'Make default' }] : []),
            { key: 'edit', icon: 'pencil', label: 'Edit' },
            { key: 'limits', icon: 'clock', label: 'Change limits' },
            '-',
            { key: 'del', icon: 'trash', label: 'Remove account', danger: true },
          ]);
          if (k === 'default') { await store.saveSettings({ defaultAccountId: a.id }); state.settings = await store.getSettings(); toast(`${a.fromEmail} is now the default`, 'ok'); nav.refresh(); }
          if (k === 'edit' || k === 'limits') accountForm(a);
          if (k === 'del') return removeAccount(a);
        }
      } catch (err) { toast(err.message, 'error'); }
    },
  };
}

function chooseProvider() {
  openModal({
    title: 'Add a sending account',
    desc: 'Pick where the email address lives. Settings are filled in for you.',
    size: 'mid',
    body: `<div class="grid g2" style="gap:10px">${Object.entries(PROVIDERS).map(([k, p]) => `
      <button class="layout-card" data-p="${k}" style="padding:14px;display:flex;gap:12px;align-items:center">
        <span class="icon-tile ${k === 'brevo' ? 'violet' : k === 'gmail' ? 'red' : k === 'custom' ? 'gray' : ''}">${icon(p.icon)}</span>
        <span style="text-align:left"><b style="display:block;font-size:14px">${esc(p.name)}</b><span class="xs muted">${esc(typeof p.host === 'function' ? 'mail.yourdomain.com' : p.host || 'Any SMTP server')} · ${p.port}</span></span>
      </button>`).join('')}</div>`,
    onClick: (e, close) => {
      const b = e.target.closest('[data-p]');
      if (!b) return;
      close();
      accountForm(null, b.dataset.p);
    },
  });
}

function accountForm(existing, providerKey) {
  const pk = existing?.provider || providerKey || 'custom';
  const p = PROVIDERS[pk] || PROVIDERS.custom;
  const a = existing || { provider: pk, host: presetHost(pk, ''), port: p.port, secure: p.secure, dailyLimit: p.daily, hourlyLimit: p.hourly, fromName: state.settings.fromName };
  const m = openModal({
    title: existing ? `Edit ${existing.fromEmail}` : `Add ${p.name}`,
    desc: p.help,
    size: 'mid',
    body: `
      <div class="grid g2" style="gap:0 14px">
        <div class="field"><label class="label">Email address (From)</label><input class="input" id="a-email" value="${esc(a.fromEmail || '')}" placeholder="hello@yourdomain.com" ${existing ? 'readonly' : ''}></div>
        <div class="field"><label class="label">From name</label><input class="input" id="a-name" value="${esc(a.fromName || '')}" placeholder="Vocabo"></div>
        <div class="field"><label class="label">Username</label><input class="input" id="a-user" value="${esc(a.user || '')}" placeholder="${esc(p.userHint)}"></div>
        <div class="field"><label class="label">Password ${existing ? '<span class="opt">· leave empty to keep</span>' : ''}</label><input class="input" id="a-pass" type="password" autocomplete="new-password" placeholder="${pk === 'gmail' ? '16-letter app password' : pk === 'brevo' ? 'SMTP key' : 'Mailbox password'}"></div>
      </div>
      <details class="bld-section" ${pk === 'custom' || pk === 'cpanel' ? 'open' : ''} style="margin-bottom:14px"><summary>${icon('chevR', 'sm')}Server settings</summary>
        <div class="grid g3" style="gap:0 12px">
          <div class="field" style="grid-column:span 1"><label class="label">SMTP host</label><input class="input mono" id="a-host" value="${esc(a.host || '')}"></div>
          <div class="field"><label class="label">Port</label><select class="select" id="a-port">${[465, 587, 2525].map((x) => `<option ${+a.port === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          <div class="field"><label class="label">Security</label><select class="select" id="a-sec"><option value="ssl" ${a.secure === 'ssl' ? 'selected' : ''}>SSL/TLS</option><option value="starttls" ${a.secure === 'starttls' ? 'selected' : ''}>STARTTLS</option></select></div>
        </div>
        <div class="hint">465 → SSL/TLS · 587 → STARTTLS. Port 25 cannot be used.</div>
      </details>
      <div class="grid g3" style="gap:0 12px">
        <div class="field"><label class="label">Daily limit</label><input class="input" type="number" min="1" id="a-day" value="${a.dailyLimit}"></div>
        <div class="field"><label class="label">Hourly limit</label><input class="input" type="number" min="1" id="a-hour" value="${a.hourlyLimit}"></div>
        <div class="field"><label class="label">Reply-to <span class="opt">optional</span></label><input class="input" id="a-reply" value="${esc(a.replyTo || '')}"></div>
      </div>
      <div class="small" id="a-status"></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>${icon('zap')}Save &amp; test</button>`,
    onClick: async (e, close) => {
      const btn = e.target.closest('[data-save]');
      if (!btn) return;
      const v = (id) => m.el.querySelector(id).value.trim();
      const email = v('#a-email').toLowerCase();
      const pass = m.el.querySelector('#a-pass').value;
      if (!isEmail(email)) return status('error', 'Enter a valid email address.');
      if (!existing && !pass) return status('error', 'Enter the password.');
      if (!v('#a-host')) return status('error', 'Enter the SMTP host.');
      if (!store.cloudOn(state.settings)) return status('error', 'Connect your cloud worker first (Settings → Cloud connection).');
      const acc = {
        id: existing?.id || 'acct_' + uid(), type: 'smtp', provider: pk, label: p.short,
        fromEmail: email, fromName: v('#a-name'), user: v('#a-user') || email, host: v('#a-host'), port: +v('#a-port'), secure: v('#a-sec'),
        dailyLimit: Math.max(1, +v('#a-day') || p.daily), hourlyLimit: Math.max(1, +v('#a-hour') || p.hourly), replyTo: v('#a-reply'),
        createdAt: existing?.createdAt || Date.now(),
      };
      await withBusy(btn, async () => {
        status('', `${icon('refresh', 'spin sm')} Saving to your cloud and logging in to ${esc(acc.host)}…`);
        await cloud.smtpSave(state.settings.tracking, { id: acc.id, host: acc.host, port: acc.port, secure: acc.secure, user: acc.user, ...(pass ? { pass } : {}) });
        const r = await cloud.smtpTest(state.settings.tracking, acc.id);
        await store.upsertAccount({ ...acc, status: r.ok ? 'ok' : 'error', lastError: r.ok ? null : r.error, lastTestAt: Date.now() });
        if (!r.ok) return status('error', `Saved, but the login test failed: ${esc(r.error)}`);
        store.addLog('info', `${existing ? 'Updated' : 'Added'} sending account ${acc.fromEmail}`);
        if (!existing && !state.settings.defaultAccountId && !state.account) await store.saveSettings({ defaultAccountId: acc.id });
        state.settings = await store.getSettings();
        close();
        toast(`${acc.fromEmail} works — logged in successfully`, 'ok');
      });
    },
  });
  const status = (lvl, html) => { m.el.querySelector('#a-status').innerHTML = lvl ? `<div class="alert ${lvl}" style="margin:0">${icon(lvl === 'error' ? 'alertCircle' : 'info')}<div>${html}</div></div>` : `<span class="muted">${html}</span>`; };
  // cPanel: fill host from the email domain as you type
  const emailEl = m.el.querySelector('#a-email');
  emailEl.addEventListener('input', () => {
    const e = emailEl.value.trim();
    if (!existing && typeof p.host === 'function') m.el.querySelector('#a-host').value = presetHost(pk, e);
    const u = m.el.querySelector('#a-user');
    if (!existing && pk !== 'brevo' && (!u.value || u.dataset.auto)) { u.value = e; u.dataset.auto = '1'; }
  });
  m.el.querySelector('#a-port').addEventListener('change', (e) => { m.el.querySelector('#a-sec').value = e.target.value === '465' ? 'ssl' : 'starttls'; });
}

async function testLogin(id) {
  const a = (await store.getAccounts()).find((x) => x.id === id);
  const r = await cloud.smtpTest(state.settings.tracking, id);
  await store.upsertAccount({ id, status: r.ok ? 'ok' : 'error', lastError: r.ok ? null : r.error, lastTestAt: Date.now() });
  toast(r.ok ? `${a.fromEmail}: login works` : `${a.fromEmail}: ${r.error}`, r.ok ? 'ok' : 'error');
}

async function sendTest(id) {
  const a = (await store.getAccounts()).find((x) => x.id === id);
  const to = await promptModal(`Send a test from ${a.fromEmail}`, 'Send to', (state.settings.testEmails || '').split(/[,;\s]+/)[0] || state.account?.email || '', 'Send');
  if (!to) return;
  if (!isEmail(to)) return toast('Enter a valid email address', 'error');
  try {
    await sendRawVia(a, composeRaw(SAMPLE, to, a, { fromName: a.fromName || state.settings.fromName }), to);
    store.addLog('info', `Test email sent from ${a.fromEmail} to ${to}`);
    toast(`Sent from ${a.fromEmail} — check ${to} (inbox and Spam)`, 'ok');
  } catch (e) {
    await store.upsertAccount({ id, status: 'error', lastError: e.message });
    toast(e.message, 'error');
  }
}

async function removeAccount(a) {
  const busy = (await store.listCampaigns()).filter((c) => c.accountId === a.id && ['running', 'paused', 'scheduled'].includes(c.status));
  if (busy.length) return toast(`“${busy[0].name}” is still using ${a.fromEmail}. Finish or cancel it first.`, 'error');
  if (!(await confirmModal(`Remove ${a.fromEmail}?`, 'The saved password is deleted from your cloud worker. Past campaign reports stay.', 'Remove', true))) return;
  await cloud.smtpDelete(state.settings.tracking, a.id).catch(() => {});
  await store.removeAccount(a.id);
  if (state.settings.defaultAccountId === a.id) { await store.saveSettings({ defaultAccountId: 'gmail' }); state.settings = await store.getSettings(); }
  store.addLog('info', `Removed sending account ${a.fromEmail}`);
  toast('Account removed');
}
