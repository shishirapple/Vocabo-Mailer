// App shell: router, sidebar, top bar, live refresh.
import * as store from './lib/store.js';
import * as gmail from './lib/gmail.js';
import { todayKey, effectiveDailyLimit, warmupLimit } from './lib/util.js';
import { state, nav } from './ui/state.js';
import { $, $$, esc, icon, toast, confirmModal, menu } from './ui/kit.js';

import * as home from './views/home.js';
import * as templates from './views/templates.js';
import * as editor from './views/editor.js';
import * as campaigns from './views/campaigns.js';
import * as newCampaign from './views/new-campaign.js';
import * as campaign from './views/campaign.js';
import * as insights from './views/insights.js';
import * as audience from './views/audience.js';
import * as logs from './views/logs.js';
import * as settings from './views/settings.js';
import * as accounts from './views/accounts.js';
import * as images from './views/images.js';

const VIEWS = { home, templates, editor, campaigns, 'new-campaign': newCampaign, campaign, insights, audience, logs, settings, accounts, images };
const NAV_OF = { editor: 'templates', images: 'templates', 'new-campaign': 'campaigns', campaign: 'campaigns' };
const NAV = [
  ['Overview', [['home', 'home', 'Home'], ['insights', 'chart', 'Insights']]],
  ['Create', [['templates', 'templates', 'Templates'], ['campaigns', 'send', 'Campaigns'], ['accounts', 'atSign', 'Sending accounts']]],
  ['Audience', [['audience', 'users', 'Lists & suppression']]],
  ['System', [['logs', 'logs', 'Activity log'], ['settings', 'settings', 'Settings']]],
];

let current = null;
const page = $('.main');

// ---------- boot ----------
init();
async function init() {
  state.settings = await store.getSettings();
  state.account = await store.get('account', null);
  state.deviceId = await store.deviceId();
  renderNav();
  await renderSidebarFoot();
  const [view, id] = location.hash.slice(1).split('/');
  if (VIEWS[view] && !['editor', 'new-campaign', 'images'].includes(view)) go(view, id ? { id } : {});
  else go('home');

  chrome.storage.onChanged.addListener(onStorage);
  window.addEventListener('scroll', () => $('.topbar').classList.toggle('scrolled', window.scrollY > 4), { passive: true });
  window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && current?.onSave) { e.preventDefault(); current.onSave(); }
  });
  setInterval(() => { if (current?.tick) current.tick(); }, 1000);
}

nav.go = go;
nav.refresh = () => render(true);
nav.refreshSidebar = renderSidebarFoot;
nav.connectGmail = connectGmail;

async function go(view, params = {}) {
  if (state.dirty && view !== state.view) {
    if (!(await confirmModal('Leave without saving?', 'You have unsaved changes on this page.', 'Leave', true))) return;
  }
  state.dirty = false;
  state.view = view;
  state.params = params;
  const navKey = NAV_OF[view] || view;
  $$('[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === navKey));
  history.replaceState(null, '', '#' + view + (params.id && ['campaign'].includes(view) ? '/' + params.id : ''));
  window.scrollTo(0, 0);
  await render(false);
}

async function render(live) {
  const v = VIEWS[state.view];
  const keepScroll = live ? $$('.table-wrap').map((el) => el.scrollTop) : [];
  let out;
  try {
    out = await v.render(state.params, live);
  } catch (err) {
    console.error(err);
    toast('Could not show this page: ' + err.message, 'error');
    return;
  }
  if (!out) return;
  current = out;
  $('#topbar').innerHTML = `<div class="topbar-inner">
    <div style="min-width:0">
      <div class="crumbs">${(out.crumbs || []).map((c, i) => `${i ? icon('chevR') : ''}${c.to ? `<a data-go="${c.to}">${esc(c.label)}</a>` : `<span>${esc(c.label)}</span>`}`).join('')}</div>
      <h1 class="page-title">${out.title || ''}</h1>
      ${out.sub ? `<div class="page-sub">${out.sub}</div>` : ''}
    </div>
    <div class="top-actions">${out.actions || ''}</div></div>`;
  $('#content').innerHTML = out.body || '';
  page.onclick = async (e) => {
    const g = e.target.closest('[data-go]');
    if (g) { e.preventDefault(); return go(g.dataset.go, g.dataset.id ? { id: g.dataset.id } : {}); }
    return out.onClick?.(e);
  };
  page.oninput = out.onInput || null;
  page.onchange = out.onChange || null;
  out.mount?.();
  if (live) $$('.table-wrap').forEach((el, i) => { if (keepScroll[i]) el.scrollTop = keepScroll[i]; });
}

let timer;
function onStorage(changes) {
  const keys = Object.keys(changes);
  if (keys.some((k) => ['daily', 'account', 'settings'].includes(k) || k.startsWith('camp:'))) renderSidebarFoot();
  const watch = current?.watch || [];
  if (watch.length && keys.some((k) => watch.some((w) => k === w || k.startsWith(w)))) {
    clearTimeout(timer);
    timer = setTimeout(() => render(true), 300);
  }
}

// ---------- sidebar ----------
function renderNav() {
  $('#nav').innerHTML = NAV.map(([g, items]) => `<div class="nav-group">${g}</div>` +
    items.map(([k, ic, label]) => `<button class="nav-item" data-nav="${k}">${icon(ic)}<span>${label}</span><span class="nav-extra" data-extra="${k}"></span></button>`).join('')).join('');
  $$('[data-nav]').forEach((b) => b.addEventListener('click', () => go(b.dataset.nav)));
}

async function renderSidebarFoot() {
  state.account = await store.get('account', null);
  state.settings = await store.getSettings();
  const d = await store.get('daily', { date: todayKey(), count: 0 });
  const count = d.date === todayKey() ? d.count : 0;
  const lim = effectiveDailyLimit(state.settings);
  const warm = state.settings.warmup?.enabled && state.settings.warmup.startedAt ? warmupLimit(state.settings.warmup.startedAt) : null;
  const camps = await store.listCampaigns();
  const running = camps.filter((c) => c.status === 'running').length;
  const extra = $('[data-extra="campaigns"]');
  if (extra) extra.outerHTML = `<span class="nav-extra" data-extra="campaigns">${running ? '<span class="live" title="Sending now"></span>' : ''}</span>`;

  $('#quota').innerHTML = `<div class="quota-card">
      <div class="row1"><span>Sent today</span><span><b>${count}</b> / ${lim}</span></div>
      <div class="progress thin"><span class="s" style="width:${Math.min(100, (count / lim) * 100)}%"></span></div>
      ${warm ? `<div class="note">${icon('flame', 'sm')} Warm-up day ${warm.day} · limit grows daily</div>` : ''}
    </div>`;
  const a = state.account;
  $('#account').innerHTML = a
    ? `<button class="account-chip" id="acct" style="background:none;cursor:pointer;text-align:left;width:100%">
        <span class="avatar">${esc(a.email[0].toUpperCase())}</span>
        <span class="who"><div class="e">${esc(a.email)}</div><div class="s"><span class="dot green"></span>Gmail connected</div></span>
        ${icon('chevD', 'sm')}</button>`
    : `<div class="account-chip"><span class="avatar off">${icon('mail', 'sm')}</span><span class="who"><div class="e">Gmail not connected</div><div class="s">Needed to send</div></span></div>
       <button class="btn primary" id="sb-connect" style="width:100%">${icon('link')}Connect Gmail</button>`;
  $('#sb-connect')?.addEventListener('click', connectGmail);
  $('#acct')?.addEventListener('click', async (e) => {
    const k = await menu(e.currentTarget, [
      { key: 'settings', icon: 'settings', label: 'Account settings' },
      { key: 'reconnect', icon: 'refresh', label: 'Reconnect Gmail' },
      '-',
      { key: 'disconnect', icon: 'logout', label: 'Disconnect', danger: true },
    ]);
    if (k === 'settings') go('settings');
    if (k === 'reconnect') { await gmail.disconnect(); connectGmail(); }
    if (k === 'disconnect' && (await confirmModal('Disconnect Gmail?', 'Running campaigns will pause until you connect again.', 'Disconnect', true))) {
      await gmail.disconnect();
      await store.remove('account');
      toast('Gmail disconnected');
      renderSidebarFoot();
      if (current?.watch?.includes('account')) render(true);
    }
  });
}

async function connectGmail() {
  if (/^PASTE_/.test(chrome.runtime.getManifest().oauth2?.client_id || '')) {
    go('settings');
    return toast('Finish the one-time Google setup first (see Settings → Gmail account).', 'error');
  }
  try {
    const p = await gmail.connect();
    await store.set('account', { email: p.emailAddress, connectedAt: Date.now() });
    store.addLog('info', `Connected Gmail ${p.emailAddress}`);
    toast(`Connected as ${p.emailAddress}`, 'ok');
    await renderSidebarFoot();
    render(true);
  } catch (e) {
    toast(e.message, 'error');
  }
}
