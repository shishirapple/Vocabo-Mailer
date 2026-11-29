// CSV / pasted-list parsing into recipients.

import { isEmail } from './util.js';

export function parseCsv(text) {
  text = String(text || '').replace(/^﻿/, '');
  const delim = guessDelimiter(text);
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x !== ''));
}

function guessDelimiter(text) {
  const line = text.split(/\r?\n/)[0] || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of line) if (ch in counts) counts[ch]++;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ',';
}

const EMAIL_HEADERS = ['email', 'e-mail', 'email address', 'mail', 'emails', 'ইমেইল'];

/**
 * Accepts CSV with a header row (email,name,...) or a plain list
 * ("a@b.com", "a@b.com, Rahim", "Rahim <a@b.com>").
 */
export function parseRecipients(text, suppression = {}) {
  const rows = parseCsv(text);
  const result = { recipients: [], invalid: [], duplicates: 0, suppressed: [], columns: ['email'] };
  if (!rows.length) return result;

  const header = rows[0].map((h) => h.toLowerCase().replace(/^﻿/, ''));
  const emailCol = header.findIndex((h) => EMAIL_HEADERS.includes(h));
  const seen = new Set();

  const push = (email, vars, raw) => {
    email = email.trim().replace(/^mailto:/i, '');
    if (!isEmail(email)) { result.invalid.push(raw); return; }
    const k = email.toLowerCase();
    if (seen.has(k)) { result.duplicates++; return; }
    seen.add(k);
    if (suppression[k]) result.suppressed.push(email);
    result.recipients.push({ email, vars });
  };

  if (emailCol >= 0) {
    const cols = header.map((h, i) => (i === emailCol ? 'email' : h.replace(/\s+/g, '_')));
    result.columns = cols;
    for (const r of rows.slice(1)) {
      const vars = {};
      cols.forEach((c, i) => { if (c !== 'email') vars[c] = r[i] ?? ''; });
      push(r[emailCol] || '', vars, r.join(', '));
    }
  } else {
    let hasName = false;
    for (const r of rows) {
      const joined = r.join(' ');
      const angle = joined.match(/^(.*)<([^>]+)>\s*$/);
      if (angle) {
        const name = angle[1].replace(/["']/g, '').trim();
        if (name) hasName = true;
        push(angle[2], name ? { name } : {}, joined);
        continue;
      }
      const ei = r.findIndex((x) => isEmail(x));
      if (ei < 0) { result.invalid.push(joined); continue; }
      const name = r.find((x, i) => i !== ei && x) || '';
      if (name) hasName = true;
      push(r[ei], name ? { name } : {}, joined);
    }
    if (hasName) result.columns = ['email', 'name'];
  }
  return result;
}

export function toCsv(rows) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
}
