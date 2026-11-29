// chrome.storage.local wrapper. Each template / campaign / list has its own key
// (tpl:<id>, camp:<id>, list:<id>) so a save never rewrites everything.

import { uid } from './util.js';

export const DEFAULT_SETTINGS = {
  fromName: 'Vocabo',
  replyTo: '',
  delaySec: 30,
  jitter: true,
  dailyLimit: 400, // gmail.com hard cap is ~500/day, Workspace ~2000/day — stay below
  bounceAutoPause: true,
  lowOpenPause: true,
  freqCapDays: 3,
  testEmails: '',
  assetBase: 'https://email-template-assets.pages.dev/', // where your email images live (Cloudflare Pages)
  utm: { enabled: true, source: 'email', medium: 'email' },
  warmup: { enabled: false, startedAt: null },
  telegram: { enabled: false, botToken: '', chatId: '' },
  // "tracking" is the cloud connection (your Cloudflare worker) + which cloud features are on
  tracking: { enabled: false, url: '', secret: '', opens: true, clicks: true, unsub: true, images: true, sync: false },
};

export async function get(key, dflt) {
  const r = await chrome.storage.local.get(key);
  return r[key] ?? dflt;
}
export const set = (key, value) => chrome.storage.local.set({ [key]: value });
export const remove = (key) => chrome.storage.local.remove(key);

export async function listByPrefix(prefix) {
  const all = await chrome.storage.local.get(null);
  return Object.entries(all)
    .filter(([k]) => k.startsWith(prefix))
    .map(([, v]) => v);
}

// ---------- settings ----------
export async function getSettings() {
  const s = await get('settings', {});
  const out = { ...DEFAULT_SETTINGS, ...s };
  for (const k of ['utm', 'warmup', 'telegram', 'tracking']) out[k] = { ...DEFAULT_SETTINGS[k], ...(s[k] || {}) };
  return out;
}
export const saveSettings = async (patch) => set('settings', { ...(await getSettings()), ...patch });
export const cloudOn = (s) => !!(s.tracking?.url && s.tracking?.secret);

export async function deviceId() {
  let id = await get('deviceId');
  if (!id) { id = 'dev_' + uid(); await set('deviceId', id); }
  return id;
}

// ---------- templates ----------
export const getTemplate = (id) => get('tpl:' + id);
export const saveTemplate = (t) => set('tpl:' + t.id, { ...t, updatedAt: t.updatedAt || Date.now() });
export const deleteTemplate = async (id) => { await remove('tpl:' + id); await remove('tplv:' + id); await tombstone('tpl:' + id); };
export const listTemplates = async () => (await listByPrefix('tpl:')).sort((a, b) => b.updatedAt - a.updatedAt);

export const getVersions = (id) => get('tplv:' + id, []);
export async function addVersion(t) {
  const list = await getVersions(t.id);
  const snap = { at: Date.now(), name: t.name, subject: t.subject, preheader: t.preheader, html: t.html, design: t.design || null, mode: t.mode };
  if (list[0] && list[0].html === snap.html && list[0].subject === snap.subject) return;
  await set('tplv:' + t.id, [snap, ...list].slice(0, 15));
}

// ---------- campaigns ----------
export const getCampaign = (id) => get('camp:' + id);
export const saveCampaign = (c) => set('camp:' + c.id, { ...c, updatedAt: Date.now() });
export const deleteCampaign = async (id) => { await remove('camp:' + id); await remove('stats:' + id); await tombstone('camp:' + id); };
export const listCampaigns = async () => (await listByPrefix('camp:')).sort((a, b) => b.createdAt - a.createdAt);
export const getStats = (id) => get('stats:' + id, null);

// ---------- saved lists ----------
export const getList = (id) => get('list:' + id);
export const saveList = (l) => set('list:' + l.id, { ...l, updatedAt: Date.now() });
export const deleteList = async (id) => { await remove('list:' + id); await tombstone('list:' + id); };
export const listLists = async () => (await listByPrefix('list:')).sort((a, b) => b.updatedAt - a.updatedAt);

// deletions must reach teammates too
async function tombstone(key) {
  const t = await get('syncTombstones', {});
  t[key] = Date.now();
  await set('syncTombstones', t);
}

// ---------- suppression ----------
export const getSuppression = () => get('suppression', {});
export async function addSuppression(emails, reason) {
  const s = await getSuppression();
  let n = 0;
  for (const e of [].concat(emails)) {
    const k = String(e).trim().toLowerCase();
    if (k && !s[k]) { s[k] = { reason, at: Date.now() }; n++; }
  }
  if (n) await set('suppression', s);
  return n;
}
export async function removeSuppression(email) {
  const s = await getSuppression();
  delete s[String(email).toLowerCase()];
  await set('suppression', s);
}

// ---------- sending accounts ----------
// Gmail of this Chrome profile is the built-in account "gmail"; SMTP accounts are stored here
// (passwords live encrypted in the cloud worker, never in the browser).
export const getAccounts = () => get('accounts', []);
export const saveAccounts = (list) => set('accounts', list);
export async function upsertAccount(a) {
  const list = await getAccounts();
  const i = list.findIndex((x) => x.id === a.id);
  const next = { ...(i >= 0 ? list[i] : {}), ...a, updatedAt: Date.now() };
  if (i >= 0) list[i] = next; else list.push(next);
  await saveAccounts(list);
  return next;
}
export async function removeAccount(id) {
  await saveAccounts((await getAccounts()).filter((a) => a.id !== id));
  await remove('acctUse:' + id);
}
export async function resolveAccount(id) {
  if (!id || id === 'gmail') {
    const acc = await get('account', null);
    const s = await getSettings();
    return { id: 'gmail', type: 'gmail', label: 'Gmail (this Chrome profile)', fromEmail: acc?.email || '', connected: !!acc, dailyLimit: s.dailyLimit };
  }
  return (await getAccounts()).find((a) => a.id === id) || null;
}
const hourKey = (d = new Date(Date.now())) => `${d.toDateString()} ${d.getHours()}`;
export async function accountUsage(id) {
  const u = await get('acctUse:' + id, {});
  const today = new Date(Date.now()).toDateString();
  return { day: u.date === today ? u.day || 0 : 0, hour: u.hourKey === hourKey() ? u.hour || 0 : 0 };
}
export async function bumpAccountUsage(id) {
  const u = await accountUsage(id);
  await set('acctUse:' + id, { date: new Date(Date.now()).toDateString(), day: u.day + 1, hourKey: hourKey(), hour: u.hour + 1 });
}

// ---------- activity log ----------
export async function addLog(level, msg, meta = {}) {
  try {
    const logs = await get('logs', []);
    logs.unshift({ t: Date.now(), level, msg: String(msg).slice(0, 400), ...meta });
    await set('logs', logs.slice(0, 600));
  } catch {}
}

// ---------- stats helpers ----------
export function campaignStats(c) {
  const st = { total: c.recipients.length, queued: 0, sending: 0, sent: 0, failed: 0, bounced: 0, skipped: 0, held: 0, replied: 0 };
  for (const r of c.recipients) {
    st[r.status] = (st[r.status] || 0) + 1;
    if (r.status === 'queued' && r.hold) st.held++;
    if (r.replied) st.replied++;
  }
  st.attempted = st.sent + st.bounced;
  st.bounceRate = st.attempted ? st.bounced / st.attempted : 0;
  st.done = st.total - st.queued - st.sending;
  st.lastSent = Math.max(0, ...c.recipients.map((r) => r.sentAt || 0));
  return st;
}
