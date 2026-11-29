// Small shared helpers — no DOM, safe in the service worker.

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function todayKey(d = new Date(Date.now())) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function nextLocalMidnight(offsetMin = 5) {
  const d = new Date(Date.now());
  d.setHours(24, offsetMin, 0, 0);
  return d.getTime();
}

export const EMAIL_RE = /^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[a-z]{2,}$/i;
export const isEmail = (s) => EMAIL_RE.test(String(s || '').trim());

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const VAR_RE = /\{\{\s*([\w.-]+)\s*(?:\|([^}]*))?\}\}/g;

/** Variables used in a string, e.g. {{name}} {{name|বন্ধু}} → ['name'] */
export function findVariables(...strs) {
  const out = new Set();
  for (const s of strs) for (const m of String(s || '').matchAll(VAR_RE)) out.add(m[1].toLowerCase());
  return [...out];
}

// Conditional sections written by the visual builder:
//   <!--vm-if:plan:eq:Free--> … <!--vm-endif-->   ops: eq ne contains empty notempty
const IF_RE = /<!--vm-if:([\w.-]+):(eq|ne|contains|empty|notempty):([^>]*?)-->([\s\S]*?)<!--vm-endif-->/g;
export function conditionTrue(vars, key, op, value) {
  let v = '';
  for (const [k, x] of Object.entries(vars || {})) if (k.toLowerCase() === key.toLowerCase()) v = String(x ?? '').trim();
  const want = String(value ?? '').trim().toLowerCase();
  const got = v.toLowerCase();
  switch (op) {
    case 'eq': return got === want;
    case 'ne': return got !== want;
    case 'contains': return got.includes(want);
    case 'empty': return !got;
    case 'notempty': return !!got;
    default: return true;
  }
}
export function applyConditionals(html, vars) {
  return String(html || '').replace(IF_RE, (_, key, op, val, inner) => (conditionTrue(vars, key, op, decodeURIComponent(val)) ? inner : ''));
}

/** Replace {{var}} / {{var|fallback}}. Lookup is case-insensitive. Applies builder conditions first. */
export function renderTemplate(str, vars = {}, { html = false } = {}) {
  const lower = {};
  for (const [k, v] of Object.entries(vars)) lower[k.toLowerCase()] = v;
  if (html) str = applyConditionals(str, vars);
  return String(str || '').replace(VAR_RE, (_, key, fallback) => {
    let v = lower[key.toLowerCase()];
    if (v === undefined || v === null || String(v).trim() === '') v = fallback ?? '';
    v = String(v).trim();
    // URLs used in href must not be HTML-escaped beyond quotes
    return html ? escapeHtml(v) : v;
  });
}

/** Insert hidden preview text (preheader) right after <body>. */
export function withPreheader(html, preheader) {
  if (!preheader) return html;
  const filler = '&#847;&zwnj;&nbsp;'.repeat(60);
  const block = `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}${filler}</div>`;
  if (/<body[^>]*>/i.test(html)) return html.replace(/<body[^>]*>/i, (m) => m + block);
  return block + html;
}

export function unsubscribeUrl(fromEmail) {
  return `mailto:${fromEmail}?subject=unsubscribe`;
}

export function formatDuration(ms) {
  if (!isFinite(ms) || ms <= 0) return '—';
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m`;
  return `${s}s`;
}

export const slugify = (s) => String(s || '').toLowerCase().replace(/[^\w\u0980-\u09FF]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'email';

/** Add utm_* params to http(s) links that don't already have them. Works on personalised HTML. */
export function addUtm(html, { source = 'email', medium = 'email', campaign = '' } = {}) {
  return String(html || '').replace(/(\bhref\s*=\s*)(["'])(https?:\/\/[^"']+)\2/gi, (all, pre, q, href) => {
    if (/[?&]utm_source=/i.test(href)) return all;
    const [base, hash = ''] = href.split('#');
    const sep = base.includes('?') ? '&amp;' : '?';
    const params = `utm_source=${encodeURIComponent(source)}&amp;utm_medium=${encodeURIComponent(medium)}${campaign ? `&amp;utm_campaign=${encodeURIComponent(campaign)}` : ''}`;
    return `${pre}${q}${base}${sep}${params}${hash ? '#' + hash : ''}${q}`;
  });
}

export function emailsSentSince(campaigns, sinceMs) {
  const map = new Map();
  for (const c of campaigns)
    for (const r of c.recipients || [])
      if ((r.status === 'sent' || r.status === 'bounced') && (r.sentAt || 0) >= sinceMs) {
        const k = r.email.toLowerCase();
        map.set(k, Math.max(map.get(k) || 0, r.sentAt));
      }
  return map;
}

const WARMUP = [50, 75, 100, 150, 200, 250, 300, 350, 400, 450, 500, 750, 1000, 1500, 2000];
export function warmupLimit(startedAt, now = Date.now()) {
  const day = Math.max(0, Math.floor((now - startedAt) / 864e5));
  return { day: day + 1, limit: WARMUP[Math.min(day, WARMUP.length - 1)] };
}
export function effectiveDailyLimit(settings, now = Date.now()) {
  if (settings.warmup?.enabled && settings.warmup.startedAt) return Math.min(settings.dailyLimit, warmupLimit(settings.warmup.startedAt, now).limit);
  return settings.dailyLimit;
}
