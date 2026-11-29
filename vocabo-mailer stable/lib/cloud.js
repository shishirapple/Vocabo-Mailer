// Client for the user's own Cloudflare worker (tracker/worker.js).

const base = (u) => String(u || '').trim().replace(/\/+$/, '');

async function call(conn, path, { method = 'GET', body, headers = {} } = {}) {
  if (!conn?.url || !conn?.secret) throw new Error('Cloud is not connected (Settings → Cloud connection).');
  let res;
  try {
    res = await fetch(base(conn.url) + path, {
      method,
      headers: { Authorization: `Bearer ${conn.secret}`, ...(body && !(body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Could not reach your cloud worker — check the URL and your internet.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `Cloud error ${res.status}`);
  return data;
}

export const health = (conn) => call(conn, '/health');
export const fetchStats = async (conn, campaignId) => (await call(conn, `/stats?c=${encodeURIComponent(campaignId)}`)).rows || [];
export const pushDocs = (conn, docs) => call(conn, '/sync/push', { method: 'POST', body: { docs } });
export const pullDocs = (conn, since) => call(conn, `/sync/pull?since=${since || 0}`);
export const notify = (conn, token, chat, text) => call(conn, '/notify', { method: 'POST', body: { token, chat, text } });
export async function uploadImage(conn, blob) {
  return (await call(conn, '/img', { method: 'POST', body: blob, headers: { 'Content-Type': blob.type } })).url;
}

// ---- SMTP accounts (credentials are stored encrypted inside the worker) ----
export const smtpSave = (conn, acc) => call(conn, '/smtp/save', { method: 'POST', body: acc });
export const smtpDelete = (conn, id) => call(conn, '/smtp/delete', { method: 'POST', body: { id } });

/** Never throws for SMTP problems — returns { ok, kind, error } so the runner can decide what to do. */
async function smtpCall(conn, path, body) {
  if (!conn?.url || !conn?.secret) return { ok: false, kind: 'config', error: 'Cloud worker is not connected (Settings → Cloud connection).' };
  try {
    const res = await fetch(base(conn.url) + path, { method: 'POST', headers: { Authorization: `Bearer ${conn.secret}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) return { ok: false, kind: 'config', error: 'Cloud worker rejected the secret key.' };
    if (res.status === 404 && !data.kind) return { ok: false, kind: 'config', error: 'Your cloud worker is older than v3 — paste the new tracker/worker.js into Cloudflare.' };
    return data.ok ? data : { ok: false, kind: data.kind || 'unknown', error: data.error || `Cloud error ${res.status}` };
  } catch {
    return { ok: false, kind: 'network', error: 'Could not reach your cloud worker — will retry.' };
  }
}
export const smtpTest = (conn, id) => smtpCall(conn, '/smtp/test', { id });
export const smtpSend = (conn, { id, from, to, raw }) => smtpCall(conn, '/smtp/send', { id, from, to, raw });
