// Logic shared by several views (needs the DOM, so not in lib/).
import * as gmail from '../lib/gmail.js';
import * as cloud from '../lib/cloud.js';
import * as store from '../lib/store.js';
import { buildMessage, toBase64Url } from '../lib/mime.js';
import { renderTemplate, withPreheader, unsubscribeUrl, isEmail } from '../lib/util.js';
import { state } from './state.js';
import { toast } from './kit.js';

export function htmlToText(html) {
  const doc = new DOMParser().parseFromString(applyAllConditionsVisible(html || ''), 'text/html');
  doc.querySelectorAll('style,script,head,title').forEach((n) => n.remove());
  doc.querySelectorAll('[style*="display:none"],[style*="display: none"]').forEach((n) => n.remove());
  doc.querySelectorAll('img').forEach((n) => n.remove());
  doc.querySelectorAll('a').forEach((a) => {
    const h = (a.getAttribute('href') || '').trim();
    const t = a.textContent.trim();
    if ((/^https?:/i.test(h) || /\{\{/.test(h)) && t && t !== h) a.textContent = `${t} (${h})`;
  });
  doc.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  doc.querySelectorAll('p,div,tr,h1,h2,h3,h4,h5,h6,li,table').forEach((el) => el.append('\n'));
  return (doc.body?.textContent || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
// keep conditional markers (they are comments) — text version shows every section's text minus markers
const applyAllConditionsVisible = (h) => h.replace(/<!--vm-(if:[^>]*|endif)-->/g, (m) => m);

export function requireAccount() {
  if (!state.account) {
    toast('Connect your Gmail first (bottom-left of the sidebar).', 'error');
    throw new Error('not connected');
  }
  return state.account;
}

/** The account used when nothing else is chosen. */
export async function defaultAccount() {
  const id = state.settings.defaultAccountId || 'gmail';
  return (await store.resolveAccount(id)) || (await store.resolveAccount('gmail'));
}

/** Build a raw message for an account. Returns the plain RFC 5322 string. */
export function composeRaw(t, to, acct, { test = false, vars: extra = {}, subject, fromName } = {}) {
  const from = acct.fromEmail;
  const vars = { ...extra, email: to || extra.email || '', unsubscribe: unsubscribeUrl(from) };
  return buildMessage({
    fromName: fromName ?? acct.fromName ?? state.settings.fromName,
    fromEmail: from,
    to,
    replyTo: acct.replyTo || state.settings.replyTo,
    subject: (test ? '[TEST] ' : '') + renderTemplate(subject ?? t.subject, vars),
    html: renderTemplate(withPreheader(t.html, t.preheader), vars, { html: true }),
    text: renderTemplate(htmlToText(t.html), vars),
    listUnsubscribe: unsubscribeUrl(from),
    smtp: acct.type === 'smtp',
  });
}

/** Send one raw message through any account (Gmail API or SMTP via the cloud worker). */
export async function sendRawVia(acct, raw, to) {
  if (acct.type === 'smtp') {
    const r = await cloud.smtpSend(state.settings.tracking, { id: acct.id, from: acct.fromEmail, to: [].concat(to), raw });
    if (!r.ok) throw new Error(r.error);
    return r;
  }
  requireAccount();
  return gmail.sendRaw(toBase64Url(raw));
}

export async function sendTestEmails(t, toField, opts = {}) {
  const tos = String(toField || '').split(/[,;\s]+/).filter(Boolean);
  if (!tos.length || !tos.every(isEmail)) throw new Error('Enter valid test email address(es).');
  if (!t.html?.trim()) throw new Error('The template is empty.');
  const acct = opts.account || (await defaultAccount());
  if (acct.type === 'gmail') requireAccount();
  for (const to of tos) await sendRawVia(acct, composeRaw(t, to, acct, { test: true, ...opts }), to);
  return tos;
}

export async function openGmailDraft(t, toField) {
  const acc = requireAccount();
  const to = String(toField || '').split(/[,;\s]+/).filter(isEmail).join(', ');
  const d = await gmail.createDraft(toBase64Url(composeRaw(t, to, { type: 'gmail', fromEmail: acc.email })));
  window.open(`https://mail.google.com/mail/u/${encodeURIComponent(acc.email)}/#drafts?compose=${d.message.id}`, '_blank');
}

/** Options for a "Send from" <select>. */
export async function accountOptions(selected) {
  const gm = await store.resolveAccount('gmail');
  const list = [gm, ...(await store.getAccounts())];
  const rows = await Promise.all(list.map(async (a) => {
    const u = a.type === 'gmail' ? null : await store.accountUsage(a.id);
    const left = a.type === 'gmail' ? '' : ` · ${Math.max(0, (a.dailyLimit || 0) - u.day)} left today`;
    const label = a.type === 'gmail' ? `${a.fromEmail || 'Gmail (not connected)'} · Gmail` : `${a.fromEmail} · ${a.label || a.provider}${a.status === 'error' ? ' ⚠' : ''}`;
    return `<option value="${a.id}" ${a.id === selected ? 'selected' : ''} ${a.type === 'gmail' && !a.connected ? 'disabled' : ''}>${label}${left}</option>`;
  }));
  return rows.join('');
}

/** Opens / clicks / replies for one campaign (null when it wasn't tracked). */
export function engagement(c, ts) {
  const delivered = c.recipients.filter((r) => r.status === 'sent').length;
  const replied = c.recipients.filter((r) => r.replied).length;
  if (!c.tracking) return { tracked: false, delivered, replied, replyRate: delivered ? replied / delivered : 0 };
  const isDel = (i) => c.recipients[i]?.status === 'sent';
  const opened = Object.keys(ts?.opens || {}).filter(isDel).length;
  const clicked = Object.keys(ts?.clicks || {}).filter(isDel).length;
  const unsubs = Object.keys(ts?.unsubs || {}).length;
  return {
    tracked: true, delivered, opened, clicked, replied, unsubs,
    openRate: delivered ? opened / delivered : 0,
    clickRate: delivered ? clicked / delivered : 0,
    clickToOpen: opened ? clicked / opened : 0,
    replyRate: delivered ? replied / delivered : 0,
  };
}

export function inboxSignal(e) {
  if (!e?.tracked || e.delivered < 20) return null;
  if (e.openRate >= 0.2) return ['green', 'Good — most mail reaches the inbox'];
  if (e.openRate >= 0.08) return ['amber', 'OK — some may be in Promotions/Spam'];
  return ['red', 'Low — likely landing in Spam'];
}
