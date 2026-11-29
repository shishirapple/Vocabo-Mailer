// Builds an RFC 5322 / MIME message that the Gmail API sends byte-for-byte.
// UTF-8 everywhere so Bangla subjects, names and bodies survive.

export function b64utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

const wrap76 = (s) => (s.match(/.{1,76}/g) || ['']).join('\r\n');
const isAscii = (s) => /^[\x20-\x7e]*$/.test(s);

/** RFC 2047 encoded-words, split so each stays short and never cuts a character. */
export function encodeHeader(str) {
  str = String(str || '').replace(/[\r\n]+/g, ' ');
  if (isAscii(str)) return str;
  const chars = Array.from(str);
  const words = [];
  for (let i = 0; i < chars.length; i += 12) {
    words.push(`=?UTF-8?B?${b64utf8(chars.slice(i, i + 12).join(''))}?=`);
  }
  return words.join('\r\n ');
}

export function formatAddress(name, email) {
  if (!name) return email;
  if (isAscii(name)) return `"${name.replace(/["\\]/g, '')}" <${email}>`;
  return `${encodeHeader(name)} <${email}>`;
}

export function buildMessage({ fromName, fromEmail, to, replyTo, subject, html, text, listUnsubscribe, listUnsubscribePost, smtp = false }) {
  const lu = [].concat(listUnsubscribe || []).filter(Boolean);
  const boundary = 'vm_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  const domain = String(fromEmail || '').split('@')[1] || 'localhost';
  const headers = [
    // SMTP servers don't add these the way the Gmail API does
    smtp ? `Date: ${new Date().toUTCString().replace('GMT', '+0000')}` : null,
    smtp ? `Message-ID: <${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 12)}@${domain}>` : null,
    `From: ${formatAddress(fromName, fromEmail)}`,
    to ? `To: ${to}` : null,
    replyTo ? `Reply-To: ${replyTo}` : null,
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    lu.length ? `List-Unsubscribe: ${lu.map((u) => `<${u}>`).join(', ')}` : null,
    listUnsubscribePost ? 'List-Unsubscribe-Post: List-Unsubscribe=One-Click' : null,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ].filter(Boolean);

  const part = (type, body) =>
    [
      `--${boundary}`,
      `Content-Type: ${type}; charset="UTF-8"`,
      'Content-Transfer-Encoding: base64',
      '',
      wrap76(b64utf8(body || '')),
    ].join('\r\n');

  return [headers.join('\r\n'), '', part('text/plain', text || ''), part('text/html', html), `--${boundary}--`, ''].join('\r\n');
}

/** Gmail API wants base64url of the whole message. */
export function toBase64Url(raw) {
  return b64utf8(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
