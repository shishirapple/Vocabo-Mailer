import * as store from '../lib/store.js';
import * as gmail from '../lib/gmail.js';
import { parseRecipients } from '../lib/csv.js';
import { runChecks } from '../lib/checks.js';
import { uid, renderTemplate, withPreheader, findVariables, todayKey, effectiveDailyLimit, emailsSentSince, slugify, unsubscribeUrl } from '../lib/util.js';
import { buildMessage, toBase64Url } from '../lib/mime.js';
import { state, nav } from '../ui/state.js';
import { $, esc, icon, toast, confirmModal, openModal, pickFiles, setupDropzone, debounce, withBusy, checksHtml, scoreRing, duration, sw, send, num } from '../ui/kit.js';
import { htmlToText, requireAccount, accountOptions, composeRaw, sendRawVia } from '../ui/shared.js';

const BUILTIN = ['email', 'unsubscribe'];

function defaults() {
  const s = state.settings;
  return {
    name: `Campaign · ${new Date().toLocaleDateString([], { day: 'numeric', month: 'short' })}`,
    templateId: '', subject: '', subjectTouched: false, fromName: s.fromName, replyTo: s.replyTo, topic: '',
    abOn: false, subjectB: '', abPct: 20, abWait: 4, abMetric: 'opens',
    tab: 'paste', recipientsText: '', csvText: '', csvName: '', listId: '',
    freqCap: s.freqCapDays > 0, when: 'now', scheduleAt: '',
    delaySec: s.delaySec, jitter: s.jitter, utmOn: s.utm.enabled,
    accountId: s.defaultAccountId || 'gmail',
  };
}

export async function render(params) {
  if (params.draft || params.templateId || params.listId || !state.ui.draft) {
    state.ui.draft = { ...defaults(), ...(params.draft || {}) };
    if (params.templateId) state.ui.draft.templateId = params.templateId;
    if (params.listId) Object.assign(state.ui.draft, { tab: 'list', listId: params.listId });
    if (params.draft?.subject) state.ui.draft.subjectTouched = true;
    state.params = {};
  }
  const d = state.ui.draft;
  const [tpls, lists] = await Promise.all([store.listTemplates(), store.listLists()]);
  if (!d.templateId && tpls[0]) d.templateId = tpls[0].id;
  const tpl = tpls.find((x) => x.id === d.templateId);
  if (tpl && !d.subjectTouched) d.subject = tpl.subject;
  const s = state.settings;
  const tracking = s.tracking.enabled && store.cloudOn(s);
  const topics = [...new Set((await store.listCampaigns()).map((c) => c.topic).filter(Boolean))];
  if (!(await store.resolveAccount(d.accountId))) d.accountId = 'gmail';
  const acctOpts = await accountOptions(d.accountId);

  return {
    crumbs: [{ label: 'Campaigns', to: 'campaigns' }, { label: 'New campaign' }],
    title: 'New campaign',
    sub: 'Pick a template, add recipients, choose when — the app sends one email at a time.',
    actions: `<button class="btn" data-go="campaigns">Cancel</button>`,
    body: `
    <div class="two-col">
      <div class="stack">
        <div class="card">
          <div class="card-head bordered"><span class="step-n">1</span><div><div class="t">Message</div><div class="d">The template is copied into the campaign when it starts — later edits won't change it.</div></div></div>
          <div class="card-body">
            <div class="grid g2" style="gap:0 14px">
              <div class="field"><label class="label">Campaign name</label><input class="input" id="c-name" value="${esc(d.name)}"></div>
              <div class="field"><label class="label">Template</label><select class="select" id="c-tpl">${tpls.map((x) => `<option value="${x.id}" ${x.id === d.templateId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
            </div>
            <div class="field"><label class="label">${d.abOn ? 'Subject A' : 'Subject line'}</label><input class="input" id="c-subject" value="${esc(d.subject)}"></div>
            <div class="setting-row" style="padding:4px 0 14px;border:0">
              <div class="txt"><div class="t">${icon('split', 'sm')} A/B test the subject</div><div class="d">Send two subjects to a small test group, then send the winner to everyone else.</div></div>
              <div class="ctl">${sw('c-ab', d.abOn, '', tracking ? '' : 'disabled')}</div>
            </div>
            ${!tracking ? `<div class="hint" style="margin:-8px 0 14px">A/B testing needs open tracking — turn it on in Settings → Cloud connection.</div>` : ''}
            ${d.abOn && tracking ? `<div class="card card-pad" style="background:var(--surface-2);margin-bottom:16px">
              <div class="field"><label class="label">Subject B</label><input class="input" id="c-subB" value="${esc(d.subjectB)}" placeholder="Try a different angle, e.g. a question or urgency"></div>
              <div class="grid g3" style="gap:0 12px">
                <div class="field"><label class="label">Test group</label><select class="select" id="c-abpct">${[10, 20, 30, 40, 50].map((p) => `<option value="${p}" ${+d.abPct === p ? 'selected' : ''}>${p}% of list</option>`).join('')}</select></div>
                <div class="field"><label class="label">Wait before deciding</label><select class="select" id="c-abwait">${[1, 2, 4, 6, 12, 24].map((h) => `<option value="${h}" ${+d.abWait === h ? 'selected' : ''}>${h} hour${h > 1 ? 's' : ''}</option>`).join('')}</select></div>
                <div class="field"><label class="label">Winner by</label><select class="select" id="c-abmetric"><option value="opens" ${d.abMetric === 'opens' ? 'selected' : ''}>Open rate</option><option value="clicks" ${d.abMetric === 'clicks' ? 'selected' : ''}>Click rate</option></select></div>
              </div></div>` : ''}
            <div class="grid g2" style="gap:0 14px">
              <div class="field"><label class="label">From name</label><input class="input" id="c-from" value="${esc(d.fromName)}"></div>
              <div class="field"><label class="label">Reply-to <span class="opt">optional</span></label><input class="input" id="c-reply" value="${esc(d.replyTo)}" placeholder="support@yourdomain.com"></div>
            </div>
            <div class="field"><label class="label">Topic <span class="opt">· groups results in Insights</span></label><input class="input" id="c-topic" value="${esc(d.topic)}" placeholder="e.g. win-back, weekly words, new feature" list="topics"><datalist id="topics">${topics.map((t) => `<option value="${esc(t)}">`).join('')}</datalist></div>
            <div class="field"><label class="label">Send from</label>
              <div class="row nowrap" style="gap:8px"><select class="select" id="c-acct">${acctOpts}</select><button class="btn" data-go="accounts" title="Manage sending accounts">${icon('settings', 'sm')}Manage</button></div>
              <span class="hint" id="acct-hint"></span></div>
          </div>
        </div>

        <div class="card">
          <div class="card-head bordered"><span class="step-n">2</span><div><div class="t">Recipients</div><div class="d">Paste emails, upload a CSV with an <code class="k">email</code> column, or pick a saved list. Extra columns become variables.</div></div></div>
          <div class="card-body">
            <div class="tabs">
              <button data-tab="paste" class="${d.tab === 'paste' ? 'on' : ''}">${icon('pencil', 'sm')}Paste</button>
              <button data-tab="csv" class="${d.tab === 'csv' ? 'on' : ''}">${icon('fileUp', 'sm')}Upload CSV</button>
              <button data-tab="list" class="${d.tab === 'list' ? 'on' : ''}">${icon('users', 'sm')}Saved list<span class="n">${lists.length}</span></button>
            </div>
            ${d.tab === 'paste' ? `<textarea class="textarea code" id="c-list" rows="8" placeholder="email,name&#10;rahim@gmail.com,Rahim&#10;karim@gmail.com,Karim">${esc(d.recipientsText)}</textarea>` : ''}
            ${d.tab === 'csv' ? `<div class="dropzone" id="csv-dz" style="flex-direction:column;padding:28px">${icon('fileUp', 'lg')}<div>${d.csvName ? `Loaded <b>${esc(d.csvName)}</b> — drop another file to replace` : 'Drop a <b>.csv</b> file here'}</div><button class="btn sm" data-a="pick-csv">Choose file</button></div>` : ''}
            ${d.tab === 'list' ? (lists.length ? `<select class="select" id="c-listsel"><option value="">Choose a saved list…</option>${lists.map((l) => `<option value="${l.id}" ${l.id === d.listId ? 'selected' : ''}>${esc(l.name)} · ${num(l.recipients.length)} people</option>`).join('')}</select>`
              : `<div class="muted small">No saved lists yet. Create them under <a data-go="audience">Lists &amp; suppression</a>, or save the recipients of any campaign as a list.</div>`) : ''}
            <div id="rcpt-summary"></div>
            ${s.freqCapDays > 0 ? `<div style="margin-top:14px"><label class="check"><input type="checkbox" id="c-freq" ${d.freqCap ? 'checked' : ''}><span>Skip people emailed in the last ${s.freqCapDays} day${s.freqCapDays > 1 ? 's' : ''}<span class="sub">Too many emails make people hit “Report spam”. Turn off for reminders to non-openers.</span></span></label></div>` : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-head bordered"><span class="step-n">3</span><div><div class="t">Delivery</div><div class="d">When and how fast to send.</div></div></div>
          <div class="card-body">
            <div class="field"><label class="label">When</label>
              <div class="seg"><button data-when="now" class="${d.when === 'now' ? 'on' : ''}">${icon('zap', 'sm')}Send now</button><button data-when="later" class="${d.when === 'later' ? 'on' : ''}">${icon('calendar', 'sm')}Schedule</button></div></div>
            ${d.when === 'later' ? `<div class="field"><label class="label">Start at</label><input class="input" type="datetime-local" id="c-at" value="${esc(d.scheduleAt)}" style="max-width:260px"><span class="hint">Your computer must be on with Chrome open at that time.</span></div>` : ''}
            <div class="grid g2" style="gap:0 14px">
              <div class="field"><label class="label">Gap between emails</label><div class="input-group"><input class="input" type="number" min="5" id="c-delay" value="${d.delaySec}"><span class="btn" style="pointer-events:none;box-shadow:none">seconds</span></div><span class="hint">30s ≈ 120 emails per hour</span></div>
              <div class="field"><label class="label">&nbsp;</label><label class="check" style="margin-top:8px"><input type="checkbox" id="c-jitter" ${d.jitter ? 'checked' : ''}><span>Randomise the gap ±30%<span class="sub">Looks more natural to Gmail</span></span></label></div>
            </div>
            <label class="check"><input type="checkbox" id="c-utm" ${d.utmOn ? 'checked' : ''}><span>Add UTM tags to links<span class="sub">utm_source=${esc(s.utm.source)} · utm_medium=${esc(s.utm.medium)} · utm_campaign=<span id="utm-c">${esc(slugify(d.name))}</span> — see campaign results in your app analytics</span></span></label>
            <div class="hint" style="margin-top:12px">${tracking ? `${icon('checkCircle', 'sm')} Opens, clicks and the unsubscribe page are tracked through your cloud worker.` : `${icon('info', 'sm')} Open & click tracking is off — <a data-go="settings">turn it on</a> to see who opens.`}</div>
            <div class="hint" id="eta" style="margin-top:6px"></div>
          </div>
        </div>
      </div>

      <div class="stack sticky-col">
        <div class="card">
          <div class="card-head"><div id="c-score"></div><div><div class="t">Ready to send?</div><div class="d">Fix red items before starting</div></div></div>
          <div class="card-body"><div class="checks" id="c-checks"></div></div>
          <div class="card-foot"><button class="btn" data-a="test">${icon('send')}Test to me</button><span class="spacer"></span><button class="btn primary" data-a="start" id="c-start">Start</button></div>
        </div>
        <div class="card" style="overflow:hidden">
          <div class="card-head"><div><div class="t">Preview</div><div class="d" id="pv-who"></div></div>${tpl ? `<div class="actions"><button class="btn sm ghost" data-a="edit-tpl">${icon('pencil', 'sm')}Edit template</button></div>` : ''}</div>
          <div style="padding:14px 16px 16px">
            <div class="inbox-mock"><span class="avatar">${esc((d.fromName || 'V')[0])}</span><div style="min-width:0;flex:1"><div class="row nowrap"><b class="small" id="pv-from"></b><span class="spacer"></span><span class="xs muted">now</span></div><div class="subj ellipsis" id="pv-subj"></div><div class="pre ellipsis" id="pv-pre"></div></div></div>
            <div class="mini-preview">${tpl ? '<iframe sandbox="" id="c-pv"></iframe>' : ''}</div>
          </div>
        </div>
      </div>
    </div>`,
    mount() {
      if ($('#csv-dz')) setupDropzone($('#csv-dz'), (f) => loadCsv(f[0]));
      update();
    },
    onInput: debounce((e) => {
      if (e.target.id === 'c-subject') d.subjectTouched = true;
      sync();
      if (e.target.id === 'c-name' && $('#utm-c')) $('#utm-c').textContent = slugify(d.name);
      update();
    }, 220),
    async onChange(e) {
      if (e.target.id === 'c-tpl') { sync(); d.templateId = e.target.value; d.subjectTouched = false; return nav.refresh(); }
      if (e.target.id === 'c-ab') { sync(); d.abOn = e.target.checked; return nav.refresh(); }
      if (e.target.id === 'c-listsel') { d.listId = e.target.value; return update(); }
      sync();
      update();
    },
    async onClick(e) {
      const tab = e.target.closest('[data-tab]');
      if (tab) { sync(); d.tab = tab.dataset.tab; return nav.refresh(); }
      const w = e.target.closest('[data-when]');
      if (w) { sync(); d.when = w.dataset.when; if (d.when === 'later' && !d.scheduleAt) d.scheduleAt = defaultSchedule(); return nav.refresh(); }
      const b = e.target.closest('[data-a]');
      if (!b) return;
      sync();
      if (b.dataset.a === 'pick-csv') return loadCsv((await pickFiles('.csv,.txt'))[0]);
      if (b.dataset.a === 'edit-tpl') return nav.go('editor', { template: await store.getTemplate(d.templateId) });
      if (b.dataset.a === 'save-list') return saveAsList();
      if (b.dataset.a === 'test') return withBusy(b, testToMe);
      if (b.dataset.a === 'start') return start(b);
    },
  };

  async function loadCsv(f) {
    if (!f) return;
    d.csvText = await f.text();
    d.csvName = f.name;
    nav.refresh();
  }
}

function defaultSchedule() {
  const t = new Date(Date.now() + 3600e3);
  t.setMinutes(0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}T${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

function sync() {
  const d = state.ui.draft;
  const v = (id) => $(id)?.value;
  if ($('#c-name')) d.name = v('#c-name');
  if ($('#c-subject')) d.subject = v('#c-subject');
  if ($('#c-subB')) d.subjectB = v('#c-subB');
  if ($('#c-abpct')) d.abPct = +v('#c-abpct');
  if ($('#c-abwait')) d.abWait = +v('#c-abwait');
  if ($('#c-abmetric')) d.abMetric = v('#c-abmetric');
  if ($('#c-from')) d.fromName = v('#c-from');
  if ($('#c-reply')) d.replyTo = v('#c-reply').trim();
  if ($('#c-topic')) d.topic = v('#c-topic').trim();
  if ($('#c-list')) d.recipientsText = v('#c-list');
  if ($('#c-freq')) d.freqCap = $('#c-freq').checked;
  if ($('#c-at')) d.scheduleAt = v('#c-at');
  if ($('#c-delay')) d.delaySec = Math.max(5, Number(v('#c-delay')) || 30);
  if ($('#c-jitter')) d.jitter = $('#c-jitter').checked;
  if ($('#c-utm')) d.utmOn = $('#c-utm').checked;
  if ($('#c-acct')) d.accountId = $('#c-acct').value;
}

async function audience() {
  const d = state.ui.draft;
  const supp = await store.getSuppression();
  let p;
  if (d.tab === 'list') {
    const list = d.listId ? await store.getList(d.listId) : null;
    p = { recipients: [], invalid: [], duplicates: 0, suppressed: [], columns: list?.columns || ['email'] };
    for (const r of list?.recipients || []) { p.recipients.push(r); if (supp[r.email.toLowerCase()]) p.suppressed.push(r.email); }
  } else p = parseRecipients(d.tab === 'csv' ? d.csvText : d.recipientsText, supp);
  const days = state.settings.freqCapDays;
  const recent = d.freqCap && days > 0 ? emailsSentSince(await store.listCampaigns(), Date.now() - days * 864e5) : new Map();
  p.recent = p.recipients.filter((r) => !supp[r.email.toLowerCase()] && recent.has(r.email.toLowerCase())).map((r) => r.email);
  p.sendable = p.recipients.length - p.suppressed.length - p.recent.length;
  p.supp = supp;
  p.recentMap = recent;
  return p;
}

async function update() {
  const d = state.ui.draft;
  const s = state.settings;
  const tpl = d.templateId ? await store.getTemplate(d.templateId) : null;
  const p = await audience();
  d.parsed = p;
  const hasInput = d.tab === 'list' ? !!d.listId : !!(d.tab === 'csv' ? d.csvText : d.recipientsText).trim();

  $('#rcpt-summary').innerHTML = hasInput ? `
    <div class="summary-line">
      <span class="it"><span class="dot green"></span><b>${num(p.sendable)}</b> will be sent</span>
      ${p.duplicates ? `<span class="it muted">${p.duplicates} duplicate${p.duplicates > 1 ? 's' : ''} removed</span>` : ''}
      ${p.suppressed.length ? `<span class="it"><span class="dot amber"></span>${p.suppressed.length} unsubscribed/bounced</span>` : ''}
      ${p.recent.length ? `<span class="it"><span class="dot blue"></span>${p.recent.length} emailed recently</span>` : ''}
      ${p.invalid.length ? `<span class="it"><span class="dot red"></span>${p.invalid.length} invalid</span>` : ''}
      <span class="spacer"></span>
      ${d.tab !== 'list' && p.recipients.length ? `<button class="btn sm ghost" data-a="save-list">${icon('save', 'sm')}Save as list</button>` : ''}
    </div>
    <div class="row xs muted" style="margin-top:6px">Columns: ${p.columns.map((c) => `<span class="chip var">${esc(c)}</span>`).join(' ')}</div>
    ${p.invalid.length ? `<details class="small" style="margin-top:8px"><summary class="muted" style="cursor:pointer">Show invalid rows</summary><div class="mono xs" style="margin-top:6px;white-space:pre-wrap;color:var(--danger)">${esc(p.invalid.slice(0, 50).join('\n'))}</div></details>` : ''}
    ${p.recipients.length ? `<div class="card" style="margin-top:12px;box-shadow:none"><div class="table-wrap" style="max-height:220px"><table class="table"><thead><tr>${p.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${p.recipients.slice(0, 6).map((r) => `<tr>${p.columns.map((c) => `<td class="small">${esc(c === 'email' ? r.email : r.vars?.[c] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>
      ${p.recipients.length > 6 ? `<div class="xs muted" style="margin-top:6px">…and ${num(p.recipients.length - 6)} more</div>` : ''}` : ''}` : '';

  // preview (personalised with the first recipient)
  if (tpl && $('#c-pv')) {
    const first = p.recipients.find((r) => !p.supp[r.email.toLowerCase()]);
    const vars = { ...(first?.vars || {}), email: first?.email || '', unsubscribe: '#' };
    $('#c-pv').srcdoc = renderTemplate(withPreheader(tpl.html, tpl.preheader), vars, { html: true });
    $('#pv-from').textContent = d.fromName || '';
    $('#pv-subj').textContent = renderTemplate(d.subject, vars) || '(no subject)';
    $('#pv-pre').textContent = renderTemplate(tpl.preheader || '', vars);
    $('#pv-who').textContent = first ? `As ${first.email} will see it` : 'Add recipients to preview with real data';
  }

  // ETA
  const acct = await store.resolveAccount(d.accountId);
  let left;
  if (acct?.type === 'smtp') {
    const u = await store.accountUsage(acct.id);
    left = Math.max(0, (acct.dailyLimit || 0) - u.day);
    if ($('#acct-hint')) $('#acct-hint').innerHTML = `${esc(acct.label || acct.provider)} via your cloud worker · limit ${acct.dailyLimit}/day, ${acct.hourlyLimit}/hour · ${u.day} sent today`;
  } else {
    const daily = await store.get('daily', { date: todayKey(), count: 0 });
    left = Math.max(0, effectiveDailyLimit(s) - (daily.date === todayKey() ? daily.count : 0));
    if ($('#acct-hint')) $('#acct-hint').innerHTML = 'Gmail of this Chrome profile · bounces and replies are detected automatically';
  }
  const sendNow = d.abOn ? Math.min(p.sendable, Math.max(2, Math.round((p.sendable * d.abPct) / 100))) : p.sendable;
  $('#eta').innerHTML = p.sendable
    ? `${icon('clock', 'sm')} ≈ <b>${duration(sendNow * d.delaySec * 1000)}</b> to send ${d.abOn ? `the A/B test group (${num(sendNow)}), then the rest after ${d.abWait}h` : `${num(p.sendable)} emails`}. ${num(left)} left in today's limit${p.sendable > left ? ' — the rest continues automatically tomorrow' : ''}.`
    : '';

  // checks
  const items = [];
  if (!acct) items.push({ level: 'error', msg: 'Choose an account to send from.' });
  else if (acct.type === 'gmail' && !state.account) items.push({ level: 'error', msg: 'Gmail is not connected — connect it from the sidebar, or pick another account.' });
  else if (acct.type === 'smtp') {
    if (!store.cloudOn(s)) items.push({ level: 'error', msg: 'Sending through ' + acct.fromEmail + ' needs the cloud worker (Settings → Cloud connection).' });
    if (acct.status === 'error') items.push({ level: 'warn', msg: `Last test of ${acct.fromEmail} failed: ${acct.lastError || 'unknown error'}` });
    if (acct.status !== 'ok' && acct.status !== 'error') items.push({ level: 'info', msg: `${acct.fromEmail} has not been tested yet — use Test on the Sending accounts page.` });
    items.push({ level: 'info', msg: 'Bounces and replies are only detected automatically for Gmail accounts.' });
  }
  if (!tpl) items.push({ level: 'error', msg: 'Choose a template.' });
  if (!p.sendable) items.push({ level: 'error', msg: 'Add at least one recipient who can be emailed.' });
  if (d.abOn && !(s.tracking.enabled && store.cloudOn(s))) items.push({ level: 'error', msg: 'A/B testing needs open tracking (Settings → Cloud connection).' });
  if (d.abOn && !d.subjectB.trim()) items.push({ level: 'error', msg: 'Write Subject B for the A/B test.' });
  if (d.abOn && d.subjectB.trim() === d.subject.trim()) items.push({ level: 'warn', msg: 'Subject A and B are the same.' });
  if (d.abOn && p.sendable < 50) items.push({ level: 'warn', msg: 'A/B tests need at least ~50 recipients to be meaningful.' });
  if (d.when === 'later' && (!d.scheduleAt || new Date(d.scheduleAt).getTime() < Date.now() + 60000)) items.push({ level: 'error', msg: 'Pick a start time in the future.' });
  let res = { items: [], score: 100 };
  if (tpl) {
    res = runChecks({ html: tpl.html, subject: d.subject, preheader: tpl.preheader });
    const used = findVariables(tpl.html, d.subject, d.subjectB, tpl.preheader).filter((v) => !BUILTIN.includes(v));
    const fb = new Set([...`${tpl.html}${d.subject}${d.subjectB}${tpl.preheader}`.matchAll(/\{\{\s*([\w.-]+)\s*\|/g)].map((m) => m[1].toLowerCase()));
    const missing = used.filter((v) => !p.columns.includes(v) && !fb.has(v));
    if (missing.length) items.push({ level: 'warn', msg: `No column and no fallback for ${missing.map((v) => `{{${v}}}`).join(', ')} — will be blank.` });
    if (p.sendable > 50 && res.score < 70) items.push({ level: 'warn', msg: 'Low template score for a bulk send — fix the warnings first.' });
  }
  const all = [...items, ...res.items.filter((i) => i.level !== 'ok')];
  const errors = all.filter((i) => i.level === 'error').length;
  const score = Math.max(0, res.score - items.filter((i) => i.level === 'error').length * 25 - items.filter((i) => i.level === 'warn').length * 8);
  $('#c-checks').innerHTML = checksHtml(all.length ? all : [{ level: 'ok', msg: 'Everything looks good.' }]);
  $('#c-score').innerHTML = scoreRing(score);
  const btn = $('#c-start');
  btn.disabled = errors > 0;
  btn.innerHTML = d.when === 'later' ? `${icon('calendar')}Schedule ${p.sendable ? num(p.sendable) : ''}` : `${icon('send')}Send to ${num(p.sendable)}`;
}

async function testToMe() {
  const d = state.ui.draft;
  const t = await store.getTemplate(d.templateId);
  if (!t) throw new Error('Choose a template first.');
  const acct = await store.resolveAccount(d.accountId);
  if (!acct) throw new Error('Choose an account to send from.');
  if (acct.type === 'gmail') requireAccount();
  const to = (state.settings.testEmails || '').split(/[,;\s]+/).filter(Boolean)[0] || acct.fromEmail;
  const first = d.parsed?.recipients?.[0];
  const subjects = d.abOn && d.subjectB ? [['A', d.subject], ['B', d.subjectB]] : [['', d.subject]];
  for (const [label, subj] of subjects) {
    const raw = composeRaw(t, to, { ...acct, replyTo: d.replyTo || acct.replyTo }, { vars: first?.vars || {}, subject: `[TEST${label ? ' ' + label : ''}] ` + subj, fromName: d.fromName });
    await sendRawVia(acct, raw, to);
  }
  toast(`Test${subjects.length > 1 ? 's' : ''} sent from ${acct.fromEmail} to ${to}${first ? ` using ${first.email}'s data` : ''}`, 'ok');
}

async function saveAsList() {
  const d = state.ui.draft;
  const p = d.parsed;
  const m = openModal({
    title: 'Save recipients as a list',
    desc: `${num(p.recipients.length)} people with columns ${p.columns.join(', ')}.`,
    body: `<div class="field"><label class="label">List name</label><input class="input" id="ln" placeholder="e.g. Expired Premium — November"></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>${icon('save')}Save list</button>`,
    onClick: async (e, close) => {
      if (!e.target.closest('[data-ok]')) return;
      const name = m.el.querySelector('#ln').value.trim() || 'Untitled list';
      await store.saveList({ id: uid(), name, recipients: p.recipients, columns: p.columns, createdAt: Date.now(), source: d.tab === 'csv' ? d.csvName : 'pasted' });
      close();
      toast(`Saved list “${name}”`, 'ok');
    },
  });
}

async function start(btn) {
  const d = state.ui.draft;
  const s = state.settings;
  const acct = await store.resolveAccount(d.accountId);
  if (!acct) return toast('Choose an account to send from.', 'error');
  if (acct.type === 'gmail') requireAccount();
  const acc = { email: acct.fromEmail };
  const tpl = await store.getTemplate(d.templateId);
  const p = await audience();
  const scheduledAt = d.when === 'later' ? new Date(d.scheduleAt).getTime() : null;
  const tracking = s.tracking.enabled && store.cloudOn(s);
  const ok = await confirmModal(scheduledAt ? 'Schedule this campaign?' : 'Start sending?',
    `<b>${num(p.sendable)}</b> emails from <b>${esc(acc.email)}</b>, one every ~${d.delaySec}s${d.abOn ? `, starting with an A/B test on ${d.abPct}% of the list` : ''}.<br>
     ${scheduledAt ? `Starts <b>${new Date(scheduledAt).toLocaleString()}</b>.` : `Takes about <b>${duration(p.sendable * d.delaySec * 1000)}</b>.`}<br><br>Keep Chrome open. You can pause at any time.`,
    scheduledAt ? 'Schedule' : 'Start sending');
  if (!ok) return;

  const camp = {
    id: uid(),
    name: d.name.trim() || 'Untitled campaign',
    templateId: tpl.id,
    templateName: tpl.name,
    subject: d.subject,
    html: withPreheader(tpl.html, tpl.preheader),
    text: htmlToText(tpl.html),
    fromName: d.fromName,
    fromEmail: acct.fromEmail,
    accountId: acct.id,
    replyTo: d.replyTo || acct.replyTo || '',
    delaySec: d.delaySec,
    jitter: d.jitter,
    columns: p.columns,
    topic: d.topic,
    parentId: d.parentId || null,
    ownerDevice: state.deviceId,
    scheduledAt,
    utm: d.utmOn ? { source: s.utm.source, medium: s.utm.medium, campaign: slugify(d.name) } : null,
    ab: d.abOn && d.subjectB.trim() ? { subjectB: d.subjectB.trim(), testPct: d.abPct, waitHours: d.abWait, metric: d.abMetric, phase: 'pending' } : null,
    tracking: tracking ? { url: s.tracking.url, secret: s.tracking.secret, opens: s.tracking.opens, clicks: s.tracking.clicks, unsub: s.tracking.unsub } : null,
    createdAt: Date.now(),
    status: 'draft',
    recipients: p.recipients.map((r) => {
      const k = r.email.toLowerCase();
      if (p.supp[k]) return { email: r.email, vars: r.vars, status: 'skipped', error: `On suppression list (${p.supp[k].reason})`, attempts: 0 };
      if (p.recentMap.has(k)) return { email: r.email, vars: r.vars, status: 'skipped', error: `Emailed ${new Date(p.recentMap.get(k)).toLocaleDateString()} — frequency cap`, attempts: 0 };
      return { email: r.email, vars: r.vars, status: 'queued', attempts: 0 };
    }),
  };
  btn.disabled = true;
  await store.saveCampaign(camp);
  try { await send('campaign:start', { id: camp.id }); } catch (e) { toast(e.message, 'error'); }
  state.ui.draft = null;
  state.ui[`rec_${camp.id}`] = true;
  nav.go('campaign', { id: camp.id });
}
