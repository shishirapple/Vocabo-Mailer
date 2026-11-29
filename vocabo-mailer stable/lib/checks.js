// Pre-send checks: things that break the design in Gmail or push mail toward spam.
// Pure string analysis so it runs anywhere.

const SPAM_WORDS = [
  'free!!', '100% free', 'act now', 'urgent', 'winner', 'you have won', 'cash bonus', 'risk-free', 'risk free',
  'guarantee', 'click here', 'buy now', 'order now', 'limited time only', 'no credit check', '$$$', 'earn money',
  'make money', 'double your', 'congratulations you',
];
const SHORTENERS = /https?:\/\/(bit\.ly|tinyurl\.com|goo\.gl|t\.co|ow\.ly|is\.gd|buff\.ly|cutt\.ly|rb\.gy|shorturl\.at)\//i;

export function stripTags(html) {
  return String(html || '')
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function runChecks({ html = '', subject = '', preheader = '' }) {
  const out = [];
  const add = (level, msg) => out.push({ level, msg });

  if (!html.trim()) {
    add('error', 'Email body is empty.');
    return finish(out);
  }

  const bytes = new TextEncoder().encode(html).length;
  if (bytes > 102 * 1024) add('warn', `HTML is ${(bytes / 1024).toFixed(0)} KB — Gmail clips emails over ~102 KB and hides the rest behind "View entire message".`);

  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const srcOf = (tag) => (tag.match(/\bsrc\s*=\s*["']?([^"'\s>]+)/i) || [])[1] || '';
  const local = imgs.filter((t) => {
    const s = srcOf(t);
    return s && !/^(https?:|cid:|data:)/i.test(s);
  });
  if (local.length)
    add('error', `${local.length} image(s) point to local files (e.g. "${srcOf(local[0]).slice(0, 60)}"). Recipients will see broken images — upload them and use https:// URLs.`);
  const dataImgs = imgs.filter((t) => /^data:/i.test(srcOf(t)));
  if (dataImgs.length) add('error', `${dataImgs.length} image(s) are embedded as base64 (data:). Gmail blocks these — host them and use https:// URLs.`);
  const httpImgs = imgs.filter((t) => /^http:/i.test(srcOf(t)));
  if (httpImgs.length) add('warn', `${httpImgs.length} image(s) use http:// — use https:// instead.`);
  const noAlt = imgs.filter((t) => !/\balt\s*=/i.test(t));
  if (noAlt.length) add('warn', `${noAlt.length} image(s) have no alt text — shown when images are blocked, and helps spam score.`);

  const bgLocal = [...html.matchAll(/url\(\s*['"]?(?!https?:|data:|cid:)([^'")]+)/gi)];
  if (bgLocal.length) add('error', `${bgLocal.length} CSS background image(s) use local paths.`);

  const text = stripTags(html);
  if (imgs.length && text.length < 120) add('warn', 'Mostly images, very little text — image-only emails often land in spam.');

  if (/<script\b/i.test(html)) add('warn', '<script> tags are removed by every email client.');
  if (/<(form|iframe|video|embed|object)\b/i.test(html)) add('warn', 'Forms / iframes / video are not supported in Gmail.');
  if (/<link[^>]+stylesheet/i.test(html)) add('warn', 'External stylesheets (<link rel="stylesheet">) are ignored by Gmail — use inline styles.');

  const links = [...html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  if (links.some((l) => SHORTENERS.test(l))) add('warn', 'Link shorteners (bit.ly etc.) are a strong spam signal — use your full domain link.');
  if (links.some((l) => /^http:\/\//i.test(l))) add('warn', 'Some links use http:// — use https://.');
  if (links.some((l) => /^#?$/.test(l.trim()))) add('warn', 'Some buttons/links have an empty href — set the real URL.');

  if (!/unsubscribe|\{\{\s*unsubscribe|আনসাবস্ক্রাইব|ইমেইল বন্ধ/i.test(html))
    add('warn', 'No unsubscribe link in the body. Add a link to {{unsubscribe}} in the footer (a List-Unsubscribe header is added automatically).');

  // Subject
  const s = subject.trim();
  if (!s) add('error', 'Subject is empty.');
  else {
    if (Array.from(s).length > 70) add('info', 'Subject is long — mobile shows ~40–50 characters.');
    if ((s.match(/!/g) || []).length > 1) add('warn', 'Multiple "!" in subject looks spammy.');
    const caps = s.match(/\b[A-Z]{4,}\b/g) || [];
    if (caps.length >= 2) add('warn', 'Several ALL-CAPS words in subject look spammy.');
    const lower = s.toLowerCase();
    const hit = SPAM_WORDS.filter((w) => lower.includes(w) || text.toLowerCase().includes(w));
    if (hit.length) add('warn', `Spam-trigger phrases: ${hit.slice(0, 4).join(', ')}.`);
    const emoji = s.match(/\p{Extended_Pictographic}/gu) || [];
    if (emoji.length > 2) add('info', 'More than 2 emoji in subject.');
  }
  if (!preheader) add('info', 'No preview text set — Gmail will show the first words of the body instead.');

  return finish(out);
}

function finish(list) {
  const n = (l) => list.filter((x) => x.level === l).length;
  const score = Math.max(0, 100 - n('error') * 25 - n('warn') * 8 - n('info') * 2);
  if (!list.length) list.push({ level: 'ok', msg: 'No problems found.' });
  return { score, items: list, errors: n('error'), warns: n('warn') };
}
