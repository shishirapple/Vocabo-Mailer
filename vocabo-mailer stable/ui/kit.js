// UI helpers shared by every view.
import { icon } from './icons.js';
import { escapeHtml } from '../lib/util.js';

export const esc = escapeHtml;
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export { icon };

// ---------- formatting ----------
export const pct = (x) => `${Math.round((x || 0) * 1000) / 10}%`;
export const num = (n) => Number(n || 0).toLocaleString('en-US');
export function timeAgo(ts) {
  if (!ts) return '—';
  const s = (Date.now() - ts) / 1000;
  if (s < 0) return 'in ' + duration(-s * 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}
export function shortTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${t}`;
}
export function duration(ms) {
  if (!isFinite(ms) || ms <= 0) return '—';
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m`;
  return `${s}s`;
}
export const slug = (s) => String(s).toLowerCase().replace(/[^\wঀ-৿]+/g, '-').replace(/^-|-$/g, '') || 'file';

// ---------- small components ----------
const STATUS = {
  draft: ['', 'Draft'], scheduled: ['violet', 'Scheduled'], running: ['blue live', 'Sending'], paused: ['amber', 'Paused'],
  completed: ['green', 'Completed'], cancelled: ['red', 'Cancelled'],
  queued: ['', 'Queued'], sending: ['blue live', 'Sending'], sent: ['green', 'Sent'], failed: ['red', 'Failed'],
  bounced: ['red', 'Bounced'], skipped: ['amber', 'Skipped'], held: ['violet', 'Waiting (A/B)'],
};
export function badge(status, label) {
  const [cls, l] = STATUS[status] || ['', status];
  return `<span class="badge ${cls}">${esc(label || l)}</span>`;
}

export function scoreRing(score) {
  const r = 20, c = 2 * Math.PI * r;
  const color = score >= 80 ? '#12b76a' : score >= 55 ? '#f79009' : '#f04438';
  return `<div class="score"><svg viewBox="0 0 48 48"><circle class="bg" cx="24" cy="24" r="${r}"/><circle class="fg" cx="24" cy="24" r="${r}" stroke="${color}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - score / 100)}"/></svg><div class="v">${score}</div></div>`;
}

export function checksHtml(items) {
  const ic = { error: 'alertCircle', warn: 'alert', info: 'info', ok: 'checkCircle' };
  return items.map((c) => `<div class="chk ${c.level}">${icon(ic[c.level])}<span>${esc(c.msg)}</span></div>`).join('');
}

export function empty(ic, title, desc, action = '') {
  return `<div class="empty"><div class="ic">${icon(ic)}</div><div class="t">${esc(title)}</div><div class="d">${desc}</div>${action}</div>`;
}

export function progress(s) {
  const p = (n) => (s.total ? (n / s.total) * 100 : 0);
  return `<div class="progress"><span class="s" style="width:${p(s.sent)}%"></span><span class="f" style="width:${p(s.failed + s.bounced)}%"></span><span class="k" style="width:${p(s.skipped)}%"></span></div>`;
}

export function meter(rate, max = 1, cls = '') {
  return `<span class="meter ${cls}"><span class="bar"><span style="width:${Math.min(100, ((rate || 0) / (max || 1)) * 100)}%"></span></span><b>${pct(rate)}</b></span>`;
}

export const sw = (id, checked, label = '', extra = '') =>
  `<label class="switch"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''} ${extra}><span class="track"></span>${label ? `<span>${label}</span>` : ''}</label>`;

// ---------- toasts ----------
export function toast(msg, kind = '') {
  const ic = kind === 'ok' ? 'check' : kind === 'error' ? 'x' : 'info';
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = `<span class="ti">${icon(ic)}</span><span>${esc(msg)}</span><button class="x" aria-label="Close">${icon('x', 'sm')}</button>`;
  el.querySelector('.x').onclick = () => el.remove();
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 8000 : 4200);
}

// ---------- modals ----------
export function openModal({ title, desc = '', body = '', foot = '', size = '', onClick, onClose } = {}) {
  const root = $('#modal-root');
  const wrap = document.createElement('div');
  wrap.className = 'modal-bg';
  wrap.innerHTML = `<div class="modal ${size}" role="dialog">
    <div class="modal-head"><div><div class="t">${esc(title)}</div>${desc ? `<div class="d">${desc}</div>` : ''}</div><button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
    ${body ? `<div class="modal-body">${body}</div>` : ''}
    ${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();
    onClick?.(e, close);
  });
  root.append(wrap);
  setTimeout(() => wrap.querySelector('input, textarea, select')?.focus(), 30);
  return { el: wrap, close };
}

export function confirmModal(title, bodyHtml, okText = 'Confirm', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal({
      title, desc: bodyHtml,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'danger-solid' : 'primary'}" data-ok>${esc(okText)}</button>`,
      onClick: (e, close) => { if (e.target.closest('[data-ok]')) { done = true; close(); resolve(true); } },
      onClose: () => { if (!done) resolve(false); },
    });
    setTimeout(() => m.el.querySelector('[data-ok]')?.focus(), 30);
  });
}

export function promptModal(title, label, value = '', okText = 'Save') {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal({
      title,
      body: `<div class="field"><label class="label">${esc(label)}</label><input class="input" id="pm-v" value="${esc(value)}"></div>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>${esc(okText)}</button>`,
      onClick: (e, close) => { if (e.target.closest('[data-ok]')) { done = true; const v = m.el.querySelector('#pm-v').value; close(); resolve(v); } },
      onClose: () => { if (!done) resolve(null); },
    });
    m.el.querySelector('#pm-v').addEventListener('keydown', (e) => { if (e.key === 'Enter') m.el.querySelector('[data-ok]').click(); });
  });
}

// ---------- dropdown menu ----------
export function menu(anchor, items) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const el = document.createElement('div');
  el.className = 'menu';
  el.innerHTML = items.map((it) => (it === '-' ? '<div class="sep"></div>' : `<button data-k="${it.key}" class="${it.danger ? 'danger' : ''}">${icon(it.icon || 'dot')}${esc(it.label)}</button>`)).join('');
  document.body.append(el);
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth;
  el.style.top = `${Math.min(window.innerHeight - el.offsetHeight - 8, r.bottom + 6)}px`;
  el.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
  return new Promise((resolve) => {
    const off = (e) => { if (!el.contains(e.target)) { cleanup(); resolve(null); } };
    const cleanup = () => { el.remove(); document.removeEventListener('mousedown', off, true); };
    el.onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { cleanup(); resolve(b.dataset.k); } };
    setTimeout(() => document.addEventListener('mousedown', off, true));
  });
}

// ---------- files ----------
export function pickFiles(accept, multiple = false) {
  return new Promise((resolve) => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept, multiple });
    inp.onchange = () => resolve([...inp.files]);
    inp.click();
  });
}
/** Let the user choose a whole folder. Resolves [{ file, path }] (path relative to the chosen folder's parent). */
export function pickFolder() {
  return new Promise((resolve) => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
    inp.webkitdirectory = true;
    inp.onchange = () => resolve([...inp.files].map((file) => ({ file, path: file.webkitRelativePath || file.name })));
    inp.click();
  });
}

/** Files and folders dropped on the page → [{ file, path }] (folders are read recursively). */
export async function readDropped(dt) {
  const entries = [...(dt.items || [])].map((it) => it.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...(dt.files || [])].map((file) => ({ file, path: file.name }));
  const out = [];
  const walk = async (entry) => {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file, path: entry.fullPath.replace(/^\//, '') });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const e of batch) await walk(e);
      } while (batch.length);
    }
  };
  for (const e of entries) await walk(e);
  return out;
}
export function download(name, content, type) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function setupDropzone(el, onFiles) {
  if (!el) return;
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('over'); onFiles([...e.dataTransfer.files]); });
}

/** Shrink an image file in the browser before uploading (keeps emails light). */
export async function compressImage(file, maxW = 1200) {
  if (file.type === 'image/gif') return file;
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxW / bmp.width);
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  let blob = await new Promise((r) => c.toBlob(r, type, 0.86));
  if (blob.size > 900000 && type === 'image/png') blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  return blob;
}

// ---------- misc ----------
export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
export async function withBusy(btn, fn) {
  const html = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `${icon('refresh', 'spin')} Working…`;
  try {
    return await fn();
  } catch (e) {
    if (e.message !== 'not connected') toast(e.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = html;
  }
}
export const send = async (type, extra = {}) => {
  const r = await chrome.runtime.sendMessage({ type, ...extra });
  if (!r?.ok) throw new Error(r?.error || 'Something went wrong');
  return r;
};
