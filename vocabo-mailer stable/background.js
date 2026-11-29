// Service worker: queue runner (A/B, schedule, warm-up), bounce/unsubscribe/reply watcher,
// open/click stats, team sync and notifications. All campaign mutations go through one lock.

import * as gmail from './lib/gmail.js';
import * as cloud from './lib/cloud.js';
import { buildMessage, toBase64Url } from './lib/mime.js';
import { renderTemplate, sleep, todayKey, nextLocalMidnight, unsubscribeUrl, addUtm, effectiveDailyLimit, slugify } from './lib/util.js';
import { addTracking, unsubLink, summarize } from './lib/tracking.js';
import * as store from './lib/store.js';

const TICK_MS = 25000;
const MAX_ATTEMPTS = 3;
const SYNC_PREFIXES = ['tpl:', 'camp:', 'list:'];

// ---------- lock ----------
let chain = Promise.resolve();
function withLock(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}
const log = (level, msg, meta) => store.addLog(level, msg, meta);

// ---------- lifecycle ----------
chrome.action.onClicked.addListener(openDashboard);
chrome.runtime.onInstalled.addListener(async () => {
  await store.deviceId();
  await seedSample();
  await recoverStuck();
  await ensureAlarms();
});
chrome.runtime.onStartup.addListener(async () => {
  await recoverStuck();
  await ensureAlarms();
  syncNow().catch(() => {});
});
chrome.notifications?.onClicked.addListener(openDashboard);

async function openDashboard() {
  const url = chrome.runtime.getURL('dashboard.html');
  const tabs = await chrome.tabs.query({ url: url + '*' });
  if (tabs[0]) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else chrome.tabs.create({ url });
}

async function ensureAlarms() {
  const me = await store.deviceId();
  const active = (await store.listCampaigns()).some(
    (c) => (!c.ownerDevice || c.ownerDevice === me) && (c.status === 'running' || c.status === 'scheduled' || (c.status === 'paused' && c.resumeAt))
  );
  if (active) chrome.alarms.create('runner', { periodInMinutes: 0.5 });
  else chrome.alarms.clear('runner');
  chrome.alarms.create('notices', { periodInMinutes: 15 });
  chrome.alarms.create('stats', { periodInMinutes: 10 });
  const s = await store.getSettings();
  if (s.tracking.sync && store.cloudOn(s)) chrome.alarms.create('sync', { periodInMinutes: 2 });
  else chrome.alarms.clear('sync');
}

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'runner') runTick();
  if (a.name === 'notices') checkNotices().catch((e) => log('warn', 'Inbox check failed: ' + e.message));
  if (a.name === 'stats') syncStats().catch((e) => log('warn', 'Stats update failed: ' + e.message));
  if (a.name === 'sync') syncNow().catch((e) => log('warn', 'Team sync failed: ' + e.message));
});

// ---------- messages from the dashboard ----------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handle(msg)
    .then((r) => sendResponse({ ok: true, ...(r || {}) }))
    .catch((e) => sendResponse({ ok: false, error: e.message || String(e) }));
  return true;
});

async function handle(msg) {
  switch (msg.type) {
    case 'campaign:start':
      return withLock(async () => {
        const c = await store.getCampaign(msg.id);
        c.ownerDevice ||= await store.deviceId();
        c.pauseReason = null;
        c.resumeAt = null;
        if (c.scheduledAt && c.scheduledAt > Date.now() && !c.startedAt) {
          c.status = 'scheduled';
          await store.saveCampaign(c);
          log('info', `Scheduled “${c.name}” for ${new Date(c.scheduledAt).toLocaleString()}`, { cid: c.id });
          return;
        }
        c.status = 'running';
        if (!c.startedAt) {
          c.startedAt = Date.now();
          prepareAb(c);
          log('info', `Started “${c.name}” — ${c.recipients.filter((r) => r.status === 'queued').length} to send`, { cid: c.id });
        } else log('info', `Resumed “${c.name}”`, { cid: c.id });
        c.nextSendAt = Math.max(Date.now(), c.ab?.phase === 'waiting' ? c.ab.testEndsAt : 0);
        await store.saveCampaign(c);
      }).then(kick);
    case 'campaign:pause':
      return withLock(async () => {
        const c = await store.getCampaign(msg.id);
        if (!['running', 'scheduled'].includes(c.status) && !(c.status === 'paused' && c.resumeAt)) return;
        c.status = 'paused';
        c.pauseReason = 'Paused by you';
        c.resumeAt = null;
        await store.saveCampaign(c);
        log('info', `Paused “${c.name}”`, { cid: c.id });
      }).then(ensureAlarms);
    case 'campaign:resume':
      return handle({ type: 'campaign:start', id: msg.id });
    case 'campaign:cancel':
      return withLock(async () => {
        const c = await store.getCampaign(msg.id);
        c.status = 'cancelled';
        c.finishedAt = Date.now();
        c.resumeAt = null;
        for (const r of c.recipients) if (r.status === 'queued') { r.status = 'skipped'; r.error = 'Campaign cancelled'; r.hold = false; }
        await store.saveCampaign(c);
        log('info', `Cancelled “${c.name}”`, { cid: c.id });
      }).then(ensureAlarms);
    case 'campaign:retryFailed':
      return withLock(async () => {
        const c = await store.getCampaign(msg.id);
        let n = 0;
        for (const r of c.recipients) if (r.status === 'failed') { r.status = 'queued'; r.error = null; r.attempts = 0; n++; }
        if (n) { c.status = 'running'; c.finishedAt = null; c.pauseReason = null; c.nextSendAt = Date.now(); c.ownerDevice ||= await store.deviceId(); }
        await store.saveCampaign(c);
        if (n) log('info', `Retrying ${n} failed in “${c.name}”`, { cid: c.id });
        return { retried: n };
      }).then(async (r) => { await kick(); return r; });
    case 'campaign:delete':
      return withLock(() => store.deleteCampaign(msg.id)).then(ensureAlarms);
    case 'notices:check':
      return checkNotices();
    case 'stats:refresh':
      return syncStats(msg.id);
    case 'sync:now':
      return syncNow({ force: true });
    case 'settings:changed':
      return ensureAlarms();
    case 'notify:test':
      await telegram('✅ Vocabo Mailer: Telegram notifications are working.', true);
      return {};
    default:
      throw new Error('Unknown message ' + msg.type);
  }
}

async function kick() {
  await ensureAlarms();
  runTick();
}

// ---------- A/B ----------
function prepareAb(c) {
  if (!c.ab?.subjectB) return;
  const idx = c.recipients.map((r, i) => (r.status === 'queued' ? i : -1)).filter((i) => i >= 0);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const testN = Math.max(2, Math.round((idx.length * (c.ab.testPct || 20)) / 100));
  const half = Math.ceil(testN / 2);
  idx.forEach((ri, k) => {
    const r = c.recipients[ri];
    if (k < half) r.variant = 'A';
    else if (k < testN) r.variant = 'B';
    else r.hold = true;
  });
  c.ab.phase = idx.length > testN ? 'testing' : 'done';
  if (c.ab.phase === 'done') c.ab.note = 'List too small for a split — sent both subjects to half each.';
}

async function decideAbWinner(id) {
  try { await syncStats(id); } catch (e) { log('warn', 'A/B: could not fetch stats, deciding with what we have: ' + e.message, { cid: id }); }
  const ts = await store.getStats(id);
  return withLock(async () => {
    const c = await store.getCampaign(id);
    if (!c?.ab || c.ab.phase !== 'waiting') return;
    const res = {};
    for (const v of ['A', 'B']) {
      const idxs = c.recipients.map((r, i) => (r.variant === v && r.status === 'sent' ? i : -1)).filter((i) => i >= 0);
      const opened = idxs.filter((i) => ts?.opens?.[i]).length;
      const clicked = idxs.filter((i) => ts?.clicks?.[i]).length;
      res[v] = { delivered: idxs.length, opened, clicked, openRate: idxs.length ? opened / idxs.length : 0, clickRate: idxs.length ? clicked / idxs.length : 0 };
    }
    const key = c.ab.metric === 'clicks' ? 'clickRate' : 'openRate';
    const winner = res.B[key] > res.A[key] ? 'B' : 'A';
    c.ab.results = res;
    c.ab.winner = winner;
    c.ab.phase = 'done';
    c.ab.decidedAt = Date.now();
    for (const r of c.recipients) if (r.hold) { r.hold = false; r.variant = winner; }
    c.nextSendAt = Date.now();
    await store.saveCampaign(c);
    const subj = winner === 'B' ? c.ab.subjectB : c.subject;
    log('info', `A/B winner for “${c.name}”: ${winner} (${(res[winner][key] * 100).toFixed(1)}% vs ${(res[winner === 'A' ? 'B' : 'A'][key] * 100).toFixed(1)}%) — sending “${subj}” to the rest`, { cid: c.id });
    notify(`A/B test decided: ${winner}`, `“${subj}” wins — sending to the remaining recipients.`);
  });
}

// ---------- runner ----------
let ticking = false;

async function runTick() {
  if (ticking) return;
  ticking = true;
  try {
    const start = Date.now();
    while (Date.now() - start < TICK_MS) {
      const camp = await pickCampaign();
      if (!camp) { await ensureAlarms(); break; }

      const settings = await store.getSettings();
      if (!camp.accountId || camp.accountId === 'gmail') {
        const daily = await getDaily();
        const limit = effectiveDailyLimit(settings);
        if (daily.count >= limit) { await pauseAllForDailyLimit(limit, settings.warmup?.enabled); continue; }
      } else if (await smtpLimitHit(camp)) continue;

      const wait = (camp.nextSendAt || 0) - Date.now();
      if (wait > 0) {
        if (wait > TICK_MS - (Date.now() - start)) break;
        await sleep(wait);
        continue;
      }
      if (camp.ab?.phase === 'waiting') { await decideAbWinner(camp.id); continue; }
      await sendNext(camp.id);
    }
  } catch (e) {
    console.error('runTick', e);
    log('error', 'Runner error: ' + e.message);
  } finally {
    ticking = false;
  }
}

async function pickCampaign() {
  const me = await store.deviceId();
  return withLock(async () => {
    const all = (await store.listCampaigns()).filter((c) => !c.ownerDevice || c.ownerDevice === me);
    for (const c of all) {
      if (c.status === 'scheduled' && c.scheduledAt <= Date.now()) {
        c.status = 'running';
        c.startedAt = Date.now();
        c.nextSendAt = Date.now();
        prepareAb(c);
        await store.saveCampaign(c);
        log('info', `Scheduled campaign “${c.name}” started`, { cid: c.id });
        notify(`“${c.name}” started`, 'Your scheduled campaign is sending now.');
      } else if (c.status === 'paused' && c.resumeAt && c.resumeAt <= Date.now()) {
        c.status = 'running';
        c.pauseReason = null;
        c.resumeAt = null;
        c.nextSendAt = Date.now();
        await store.saveCampaign(c);
        log('info', `Auto-resumed “${c.name}”`, { cid: c.id });
      }
    }
    return all.filter((c) => c.status === 'running').sort((a, b) => (a.nextSendAt || 0) - (b.nextSendAt || 0))[0] || null;
  });
}

async function sendNext(id) {
  const job = await withLock(async () => {
    const c = await store.getCampaign(id);
    if (!c || c.status !== 'running') return null;
    const i = c.recipients.findIndex((r) => r.status === 'queued' && !r.hold);
    if (i < 0) {
      if (c.ab?.phase === 'testing' && c.recipients.some((r) => r.hold)) {
        c.ab.phase = 'waiting';
        c.ab.testEndsAt = Date.now() + (Number(c.ab.waitHours) || 4) * 3600e3;
        c.nextSendAt = c.ab.testEndsAt;
        await store.saveCampaign(c);
        log('info', `A/B test group sent for “${c.name}”. Picking the winner at ${new Date(c.ab.testEndsAt).toLocaleString()}`, { cid: c.id });
        return null;
      }
      c.status = 'completed';
      c.finishedAt = Date.now();
      await store.saveCampaign(c);
      const st = store.campaignStats(c);
      log('info', `Finished “${c.name}”: ${st.sent} sent, ${st.failed} failed, ${st.skipped} skipped`, { cid: c.id });
      notify(`“${c.name}” finished`, `${st.sent} sent · ${st.failed} failed · ${st.skipped} skipped`);
      return null;
    }
    const r = c.recipients[i];
    const supp = await store.getSuppression();
    const s = supp[r.email.toLowerCase()];
    if (s) {
      r.status = 'skipped';
      r.error = `On suppression list (${s.reason})`;
      await store.saveCampaign(c);
      return null;
    }
    r.status = 'sending';
    r.attempts = (r.attempts || 0) + 1;
    r.startedAt = Date.now();
    await store.saveCampaign(c);
    return { c, i };
  });
  if (!job) return;

  const { c, i } = job;
  const r = c.recipients[i];
  let result;
  try {
    const tr = c.tracking;
    const httpsUnsub = tr?.unsub && tr.url ? await unsubLink(tr, c.id, i) : null;
    const mailtoUnsub = unsubscribeUrl(c.fromEmail);
    const vars = { ...r.vars, email: r.email, unsubscribe: httpsUnsub || mailtoUnsub };
    const subject = r.variant === 'B' && c.ab?.subjectB ? c.ab.subjectB : c.subject;
    let html = renderTemplate(c.html, vars, { html: true });
    if (c.utm) html = addUtm(html, { source: c.utm.source, medium: c.utm.medium, campaign: c.utm.campaign || slugify(c.name) });
    html = await addTracking(html, tr, c.id, i);
    const viaSmtp = c.accountId && c.accountId !== 'gmail';
    const raw = buildMessage({
      fromName: c.fromName,
      fromEmail: c.fromEmail,
      to: r.email,
      replyTo: c.replyTo,
      subject: renderTemplate(subject, vars),
      html,
      text: renderTemplate(c.text, vars),
      listUnsubscribe: httpsUnsub ? [httpsUnsub, mailtoUnsub] : [mailtoUnsub],
      listUnsubscribePost: !!httpsUnsub,
      smtp: viaSmtp,
    });
    if (viaSmtp) {
      const conn = (await store.getSettings()).tracking;
      const res = await cloud.smtpSend(conn, { id: c.accountId, from: c.fromEmail, to: [r.email], raw });
      if (!res.ok) throw smtpError(res);
      result = { ok: true, id: res.id || '' };
    } else {
      const res = await gmail.sendRaw(toBase64Url(raw));
      result = { ok: true, id: res.id, threadId: res.threadId };
    }
  } catch (e) {
    result = { ok: false, err: e };
  }

  await withLock(async () => {
    const c2 = await store.getCampaign(id);
    if (!c2) return;
    const r2 = c2.recipients[i];
    const delay = nextDelay(c2);
    if (result.ok) {
      r2.status = 'sent';
      r2.sentAt = Date.now();
      r2.messageId = result.id;
      r2.threadId = result.threadId;
      r2.error = null;
      if (c2.accountId && c2.accountId !== 'gmail') await store.bumpAccountUsage(c2.accountId);
      else await incDaily();
      c2.nextSendAt = Date.now() + delay;
    } else {
      const e = result.err;
      const kind = e.kind || 'unknown';
      if (e.retryable && r2.attempts < MAX_ATTEMPTS) {
        r2.status = 'queued';
        r2.error = `Retry ${r2.attempts}/${MAX_ATTEMPTS - 1}: ${e.message}`;
        c2.nextSendAt = Date.now() + Math.min(300000, 15000 * 2 ** r2.attempts);
      } else if (kind === 'quota') {
        r2.status = 'queued';
        r2.attempts = 0;
        r2.error = null;
        if (c2.status === 'running') {
          c2.status = 'paused';
          c2.pauseReason = e.message;
          c2.resumeAt = Date.now() + 60 * 60 * 1000;
        }
        log('warn', `Gmail daily limit reached while sending “${c2.name}” — retrying hourly`, { cid: c2.id });
        notify('Gmail daily limit reached', `“${c2.name}” will resume automatically.`);
      } else if (kind === 'auth' || kind === 'config') {
        r2.status = 'queued';
        r2.attempts = 0;
        if (c2.status === 'running') {
          c2.status = 'paused';
          c2.pauseReason = e.message;
          c2.resumeAt = null;
        }
        log('error', `Sending paused for “${c2.name}”: ${e.message}`, { cid: c2.id });
        if (c2.accountId && c2.accountId !== 'gmail') store.upsertAccount({ id: c2.accountId, status: 'error', lastError: e.message }).catch(() => {});
        notify('Sending paused', e.message);
      } else {
        r2.status = 'failed';
        r2.error = e.message;
        r2.errorKind = kind;
        r2.failedAt = Date.now();
        c2.nextSendAt = Date.now() + delay;
        log('warn', `Failed to send to ${r2.email}: ${e.message}`, { cid: c2.id });
      }
    }
    await store.saveCampaign(c2);
  });
}

// ---------- SMTP accounts ----------
function smtpError(res) {
  const kind = res.kind === 'rejected' ? 'bad_request' : res.kind || 'unknown';
  const e = new Error(res.error || 'SMTP error');
  e.kind = kind;
  e.retryable = ['rate', 'network'].includes(kind);
  return e;
}

async function smtpLimitHit(camp) {
  const acct = await store.resolveAccount(camp.accountId);
  if (!acct) {
    await pauseCampaign(camp.id, 'The sending account of this campaign was deleted. Duplicate the campaign and pick another account.', null);
    return true;
  }
  const u = await store.accountUsage(acct.id);
  if (acct.dailyLimit && u.day >= acct.dailyLimit) {
    await pauseCampaign(camp.id, `${acct.fromEmail} reached its daily limit (${acct.dailyLimit}) — continues after midnight.`, nextLocalMidnight());
    return true;
  }
  if (acct.hourlyLimit && u.hour >= acct.hourlyLimit) {
    const d = new Date(Date.now()); d.setHours(d.getHours() + 1, 2, 0, 0);
    await pauseCampaign(camp.id, `${acct.fromEmail} reached its hourly limit (${acct.hourlyLimit}) — continues at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`, d.getTime());
    return true;
  }
  return false;
}

async function pauseCampaign(id, reason, resumeAt) {
  await withLock(async () => {
    const c = await store.getCampaign(id);
    if (!c || c.status !== 'running') return;
    c.status = 'paused';
    c.pauseReason = reason;
    c.resumeAt = resumeAt;
    await store.saveCampaign(c);
  });
  log('info', `“${(await store.getCampaign(id))?.name}” paused: ${reason}`, { cid: id });
}

function nextDelay(c) {
  const base = Math.max(5, Number(c.delaySec) || 30) * 1000;
  if (!c.jitter) return base;
  return Math.round(base * (0.7 + Math.random() * 0.6));
}

async function getDaily() {
  const d = await store.get('daily', { date: todayKey(), count: 0 });
  return d.date === todayKey() ? d : { date: todayKey(), count: 0 };
}
async function incDaily() {
  const d = await getDaily();
  d.count++;
  await store.set('daily', d);
}

async function pauseAllForDailyLimit(limit, warm) {
  let n = 0;
  await withLock(async () => {
    for (const c of await store.listCampaigns()) {
      if (c.status !== 'running' || (c.accountId && c.accountId !== 'gmail')) continue;
      c.status = 'paused';
      c.pauseReason = `${warm ? 'Warm-up' : 'Daily'} limit (${limit}/day) reached — continues automatically after midnight.`;
      c.resumeAt = nextLocalMidnight();
      await store.saveCampaign(c);
      n++;
    }
  });
  if (n) {
    log('info', `Daily limit (${limit}) reached — ${n} campaign(s) continue after midnight`);
    notify('Daily limit reached', 'Campaigns will continue automatically after midnight.');
  }
}

async function recoverStuck() {
  await withLock(async () => {
    for (const c of await store.listCampaigns()) {
      let changed = false;
      for (const r of c.recipients) {
        if (r.status === 'sending' && Date.now() - (r.startedAt || 0) > 120000) {
          r.status = 'failed';
          r.error = 'Interrupted (browser closed?) — may or may not have been sent. Check Gmail “Sent” before retrying.';
          r.errorKind = 'interrupted';
          changed = true;
        }
      }
      if (changed) await store.saveCampaign(c);
    }
  });
}

// ---------- bounces, unsubscribe replies, replies ----------
async function checkNotices() {
  const account = await store.get('account');
  if (!account?.email) return { bounces: 0, unsubscribes: 0, replies: 0 };
  const processed = new Set(await store.get('processedNotices', []));
  let bounces = 0, unsubs = 0, replies = 0;

  const campaigns = await store.listCampaigns();
  const recentSent = new Set();
  const threads = new Map(); // threadId -> [campaignId, index]
  for (const c of campaigns)
    c.recipients.forEach((r, i) => {
      if (r.status === 'sent' && Date.now() - (r.sentAt || 0) < 14 * 864e5) {
        recentSent.add(r.email.toLowerCase());
        if (r.threadId && !r.replied) threads.set(r.threadId, [c.id, i]);
      }
    });

  // 1) bounces
  for (const m of await gmail.listMessages('from:(mailer-daemon OR postmaster) newer_than:4d', 50)) {
    if (processed.has(m.id)) continue;
    const meta = await gmail.getMetadata(m.id, ['X-Failed-Recipients', 'Subject']);
    processed.add(m.id);
    if (/delay|delayed|warning/i.test(meta.headers.subject || '')) continue;
    let addrs = (meta.headers['x-failed-recipients'] || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!addrs.length) addrs = (meta.snippet.match(/[^\s<>()"']+@[^\s<>()"']+\.[a-z]{2,}/gi) || []).map((s) => s.toLowerCase()).filter((a) => recentSent.has(a));
    const reason = cleanReason(meta.snippet);
    for (const a of addrs) if (await markBounced(a, reason)) bounces++;
  }

  // 2) "unsubscribe" replies (mailto fallback)
  for (const m of await gmail.listMessages(`to:${account.email} subject:unsubscribe newer_than:10d -from:me`, 50)) {
    if (processed.has(m.id)) continue;
    const meta = await gmail.getMetadata(m.id, ['From']);
    processed.add(m.id);
    const from = (meta.headers.from || '').match(/[^\s<>()"']+@[^\s<>()"']+\.[a-z]{2,}/i);
    if (from) unsubs += await store.addSuppression(from[0], 'unsubscribed');
  }

  // 3) real replies in the same thread
  if (threads.size) {
    const list = await gmail.listMessages('in:inbox newer_than:14d -from:me -from:mailer-daemon -from:postmaster -subject:unsubscribe', 100);
    const hits = list.filter((m) => threads.has(m.threadId) && !processed.has(m.id));
    if (hits.length) {
      await withLock(async () => {
        const byCamp = {};
        for (const m of hits) {
          processed.add(m.id);
          const [cid, i] = threads.get(m.threadId);
          (byCamp[cid] ||= []).push(i);
        }
        for (const [cid, idxs] of Object.entries(byCamp)) {
          const c = await store.getCampaign(cid);
          if (!c) continue;
          for (const i of idxs) if (c.recipients[i] && !c.recipients[i].replied) { c.recipients[i].replied = Date.now(); replies++; }
          await store.saveCampaign(c);
        }
      });
      if (replies) log('info', `${replies} new repl${replies > 1 ? 'ies' : 'y'} to your campaigns`);
    }
  }

  await store.set('processedNotices', [...processed].slice(-2000));
  if (bounces) { log('warn', `${bounces} bounce(s) detected and suppressed`); await autoPauseOnBounces(); }
  if (unsubs) log('info', `${unsubs} unsubscribe request(s) added to suppression list`);
  return { bounces, unsubscribes: unsubs, replies };
}

function cleanReason(snippet) {
  const s = snippet.replace(/\s+/g, ' ');
  if (/address not found|does not exist|no such user|user unknown|couldn.t be found/i.test(s)) return 'Address does not exist';
  if (/mailbox (is )?full|over quota|quota exceeded/i.test(s)) return 'Recipient mailbox full';
  if (/blocked|spam|policy|rejected/i.test(s)) return 'Rejected by recipient server (policy/spam)';
  if (/domain.*(not found|couldn.t be found)|dns/i.test(s)) return 'Domain does not exist';
  return s.slice(0, 160) || 'Bounced';
}

async function markBounced(email, reason) {
  return withLock(async () => {
    let hit = false;
    for (const c of await store.listCampaigns()) {
      let changed = false;
      for (const r of c.recipients) {
        if (r.email.toLowerCase() === email && r.status === 'sent') {
          r.status = 'bounced';
          r.error = reason;
          r.bouncedAt = Date.now();
          changed = hit = true;
        }
      }
      if (changed) await store.saveCampaign(c);
    }
    await store.addSuppression(email, 'bounced');
    return hit;
  });
}

async function autoPauseOnBounces() {
  const settings = await store.getSettings();
  if (!settings.bounceAutoPause) return;
  await withLock(async () => {
    for (const c of await store.listCampaigns()) {
      if (c.status !== 'running') continue;
      const st = store.campaignStats(c);
      if (st.attempted >= 20 && st.bounceRate > 0.05) {
        c.status = 'paused';
        c.resumeAt = null;
        c.pauseReason = `Auto-paused: bounce rate ${(st.bounceRate * 100).toFixed(1)}% (>5%). Clean your list before resuming — high bounces hurt your Gmail reputation.`;
        await store.saveCampaign(c);
        log('warn', c.pauseReason, { cid: c.id });
        notify('Campaign auto-paused', c.pauseReason);
      }
    }
  });
}

// ---------- open / click / unsubscribe stats ----------
async function syncStats(onlyId) {
  const settings = await store.getSettings();
  const camps = (await store.listCampaigns()).filter(
    (c) => c.tracking?.url && (onlyId ? c.id === onlyId : Date.now() - c.createdAt < 30 * 864e5)
  );
  let updated = 0, newUnsubs = 0;
  for (const c of camps) {
    const rows = await cloud.fetchStats(c.tracking, c.id);
    const sum = summarize(c, rows);
    await store.set('stats:' + c.id, sum);
    const emails = Object.keys(sum.unsubs || {}).map((i) => c.recipients[i]?.email).filter(Boolean);
    if (emails.length) newUnsubs += await store.addSuppression(emails, 'unsubscribed');
    updated++;
    if (settings.lowOpenPause && c.status === 'running' && c.tracking.opens) await lowOpenCheck(c.id, sum);
  }
  if (newUnsubs) log('info', `${newUnsubs} people unsubscribed via the unsubscribe page`);
  return { updated };
}

async function lowOpenCheck(id, sum) {
  await withLock(async () => {
    const c = await store.getCampaign(id);
    if (!c || c.status !== 'running') return;
    const old = c.recipients.map((r, i) => [r, i]).filter(([r]) => r.status === 'sent' && Date.now() - r.sentAt > 2 * 3600e3);
    if (old.length < 50) return;
    const opened = old.filter(([, i]) => sum.opens[i]).length;
    if (opened / old.length < 0.05) {
      c.status = 'paused';
      c.resumeAt = null;
      c.pauseReason = `Auto-paused: only ${((opened / old.length) * 100).toFixed(1)}% opened after 2 hours — emails are probably landing in Spam. Run a spam test and check the content before resuming.`;
      await store.saveCampaign(c);
      log('warn', c.pauseReason, { cid: c.id });
      notify('Campaign auto-paused (low opens)', c.pauseReason);
    }
  });
}

// ---------- team sync (backup) ----------
const remoteApplied = new Set();
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  const keys = Object.keys(changes).filter((k) => SYNC_PREFIXES.some((p) => k.startsWith(p)) || k === 'suppression' || k === 'syncTombstones');
  const dirty = keys.filter((k) => !remoteApplied.delete(k) && k !== 'syncTombstones');
  if (!dirty.length) return;
  const d = await store.get('syncDirty', {});
  for (const k of dirty) d[k] = Date.now();
  await store.set('syncDirty', d);
});

let syncing = false;
async function syncNow({ force = false } = {}) {
  const s = await store.getSettings();
  if (!s.tracking.sync || !store.cloudOn(s)) {
    if (force) throw new Error('Turn on “Backup & team sync” in Settings first.');
    return { pushed: 0, pulled: 0 };
  }
  if (syncing) return { pushed: 0, pulled: 0, busy: true };
  syncing = true;
  try {
    const conn = s.tracking;
    // push
    const dirty = await store.get('syncDirty', {});
    const tombs = await store.get('syncTombstones', {});
    const docs = [];
    for (const key of Object.keys(dirty)) {
      const value = await store.get(key);
      if (value === undefined || value === null) continue;
      docs.push({ key, value, updated: key === 'suppression' ? Date.now() : value.updatedAt || Date.now() });
    }
    for (const [key, at] of Object.entries(tombs)) docs.push({ key, deleted: true, updated: at });
    for (let i = 0; i < docs.length; i += 25) await cloud.pushDocs(conn, docs.slice(i, i + 25));
    await store.set('syncDirty', {});
    await store.set('syncTombstones', {});

    // pull
    let cursor = await store.get('syncCursor', 0);
    let pulled = 0;
    const me = await store.deviceId();
    for (let round = 0; round < 20; round++) {
      const res = await cloud.pullDocs(conn, cursor);
      for (const d of res.docs) {
        const local = await store.get(d.key);
        if (d.deleted) {
          if (local && (local.updatedAt || 0) <= d.updated) { remoteApplied.add(d.key); await store.remove(d.key); pulled++; }
          continue;
        }
        if (d.key === 'suppression') {
          const merged = { ...(d.value || {}), ...(local || {}) };
          if (Object.keys(merged).length !== Object.keys(local || {}).length) { remoteApplied.add(d.key); await store.set('suppression', merged); pulled++; }
          continue;
        }
        if (d.key.startsWith('camp:') && local?.ownerDevice === me && ['running', 'scheduled', 'paused'].includes(local.status)) continue;
        if (!local || (local.updatedAt || 0) < d.updated) { remoteApplied.add(d.key); await store.set(d.key, d.value); pulled++; }
      }
      cursor = res.cursor || cursor;
      if (!res.more) break;
    }
    await store.set('syncCursor', cursor);
    await store.set('syncLast', { at: Date.now(), pushed: docs.length, pulled });
    if (force || docs.length || pulled) log('info', `Team sync: ${docs.length} uploaded, ${pulled} downloaded`);
    return { pushed: docs.length, pulled };
  } finally {
    syncing = false;
  }
}

// ---------- notifications ----------
function notify(title, message) {
  try { chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon128.png', title, message, priority: 1 }); } catch {}
  telegram(`📬 ${title}\n${message}`).catch(() => {});
}

async function telegram(text, throwErrors = false) {
  const s = await store.getSettings();
  if (!s.telegram.enabled || !s.telegram.botToken || !s.telegram.chatId || !store.cloudOn(s)) {
    if (throwErrors) throw new Error('Fill in the Telegram bot token + chat id and connect the cloud worker first.');
    return;
  }
  try {
    await cloud.notify(s.tracking, s.telegram.botToken, s.telegram.chatId, text);
  } catch (e) {
    if (throwErrors) throw e;
    log('warn', 'Telegram notification failed: ' + e.message);
  }
}

async function seedSample() {
  if ((await store.listTemplates()).length) return;
  const res = await fetch(chrome.runtime.getURL('samples/winback.html'));
  await store.saveTemplate({
    id: 'sample-winback',
    name: 'Sample — Premium win-back (60% off)',
    subject: '{{name|বন্ধু}}, Premium-এ ফিরে এসো — আজ ৬০% ছাড়',
    preheader: 'তুমি চলে যাওয়ার পর Vocabo-তে অনেক নতুন কিছু যোগ হয়েছে।',
    html: await res.text(),
    text: '',
    mode: 'code',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
}
