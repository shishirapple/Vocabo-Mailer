// Open/click tracking: per-recipient signed pixel + link rewriting, and stats fetching.

export async function sign(secret, data) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const base = (u) => String(u || '').trim().replace(/\/+$/, '');
const decodeAttr = (s) => s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');

/** Rewrite links + add the open pixel for one recipient. `html` is already personalised. */
export async function addTracking(html, tracking, campaignId, r) {
  if (!tracking?.url || !tracking?.secret) return html;
  const root = base(tracking.url);

  if (tracking.clicks) {
    const re = /(\bhref\s*=\s*)(["'])(https?:\/\/[^"']+)\2/gi;
    const found = new Map();
    for (const m of html.matchAll(re)) {
      const target = decodeAttr(m[3]);
      if (target.startsWith(root)) continue;
      if (!found.has(m[3])) found.set(m[3], `${root}/c/${campaignId}/${r}/${await sign(tracking.secret, `${campaignId}.${r}.${target}`)}?u=${encodeURIComponent(target)}`);
    }
    html = html.replace(re, (all, pre, q, href) => (found.has(href) ? `${pre}${q}${found.get(href)}${q}` : all));
  }

  if (tracking.opens) {
    const sig = await sign(tracking.secret, `${campaignId}.${r}.`);
    const pixel = `<img src="${root}/o/${campaignId}/${r}/${sig}.gif" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;margin:0;padding:0;" />`;
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, pixel + '</body>') : html + pixel;
  }
  return html;
}

export async function unsubLink(tracking, campaignId, r) {
  return `${base(tracking.url)}/u/${campaignId}/${r}/${await sign(tracking.secret, `${campaignId}.${r}.unsub`)}`;
}

/**
 * Turn raw rows into per-recipient stats.
 * Opens in the first few seconds after sending are ignored (security scanners / prefetch).
 */
export function summarize(campaign, rows) {
  const opens = {}, clicks = {}, links = {}, unsubs = {};
  for (const row of rows || []) {
    const rcp = campaign.recipients[row.r];
    if (!rcp) continue;
    const sentAt = rcp.sentAt || 0;
    if (row.type === 'unsub') {
      unsubs[row.r] = { at: row.first };
    } else if (row.type === 'open') {
      if (row.last < sentAt + 3000) continue;
      const o = (opens[row.r] ||= { first: row.first, n: 0 });
      o.first = Math.min(o.first, Math.max(row.first, sentAt));
      o.n += row.n;
    } else if (row.type === 'click') {
      const c = (clicks[row.r] ||= { first: row.first, n: 0, urls: {} });
      c.first = Math.min(c.first, row.first);
      c.n += row.n;
      c.urls[row.url] = (c.urls[row.url] || 0) + row.n;
      const l = (links[row.url] ||= { n: 0, people: 0 });
      l.n += row.n;
      l.people += 1;
    }
  }
  // a click proves the email was opened, even if images were blocked
  for (const r of Object.keys(clicks)) if (!opens[r]) opens[r] = { first: clicks[r].first, n: 1, inferred: true };
  return { opens, clicks, links, unsubs, fetchedAt: Date.now() };
}
