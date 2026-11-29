// Thin Gmail API client with error classification (why did it fail? should we retry?).

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailError extends Error {
  constructor(kind, message, status = 0) {
    super(message);
    this.kind = kind; // auth | config | quota | rate | invalid_recipient | bad_request | server | network | unknown
    this.status = status;
  }
  get retryable() {
    return ['rate', 'server', 'network'].includes(this.kind);
  }
}

export async function getToken(interactive = false) {
  try {
    const r = await chrome.identity.getAuthToken({ interactive });
    const token = typeof r === 'string' ? r : r?.token;
    if (!token) throw new Error('No token');
    return token;
  } catch (e) {
    const msg = String(e?.message || e);
    if (/client id|oauth2|invalid_client|bad client/i.test(msg) && !/not granted|revoked|user/i.test(msg)) {
      throw new GmailError('config', `OAuth setup problem: ${msg}. Check the client_id in manifest.json (see README).`);
    }
    throw new GmailError('auth', interactive ? `Gmail sign-in failed: ${msg}` : 'Gmail is not connected. Open Settings → Connect Gmail.');
  }
}

function classify(status, data) {
  const err = data?.error || {};
  const message = err.message || `HTTP ${status}`;
  const reason = err.errors?.[0]?.reason || err.status || '';
  const m = message.toLowerCase();

  if (status === 401) return new GmailError('auth', 'Gmail session expired — reconnect in Settings.', status);
  if (status === 403 && /insufficient|scope/i.test(message + reason))
    return new GmailError('auth', 'Missing Gmail permission — disconnect and reconnect, and tick every permission.', status);
  if (/daily|sending limit|limit exceeded for sending|quota exceeded/i.test(m) && !/rate/i.test(reason))
    return new GmailError('quota', 'Gmail daily sending limit reached. Sending will resume automatically later.', status);
  if (status === 429 || /ratelimit|rate limit|too many/i.test(reason + m))
    return new GmailError('rate', 'Gmail is rate-limiting — slowing down and retrying.', status);
  if (status === 403 && /has not been used|disabled|accessnotconfigured|not enabled/i.test(m + reason))
    return new GmailError('config', 'Gmail API is not enabled in your Google Cloud project (see README step 2).', status);
  if (status === 400 && /invalid to|recipient|address|invalid email/i.test(m))
    return new GmailError('invalid_recipient', `Gmail rejected the address: ${message}`, status);
  if (status === 400) return new GmailError('bad_request', `Gmail rejected the message: ${message}`, status);
  if (status >= 500) return new GmailError('server', `Gmail server error (${status}) — will retry.`, status);
  return new GmailError('unknown', message, status);
}

async function api(path, { method = 'GET', body, interactive = false, retried = false } = {}) {
  const token = await getToken(interactive);
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new GmailError('network', 'No internet connection / network error — will retry.');
  }
  if (res.status === 401 && !retried) {
    await chrome.identity.removeCachedAuthToken({ token });
    return api(path, { method, body, interactive, retried: true });
  }
  if (!res.ok) {
    let data = {};
    try {
      data = await res.json();
    } catch {}
    throw classify(res.status, data);
  }
  return res.status === 204 ? null : res.json();
}

export const connect = async () => {
  await getToken(true);
  return getProfile(true);
};
export const getProfile = (interactive = false) => api('/profile', { interactive });
export const sendRaw = (raw) => api('/messages/send', { method: 'POST', body: { raw } });
export const createDraft = (raw) => api('/drafts', { method: 'POST', body: { message: { raw } } });

export async function listMessages(q, maxResults = 50) {
  const r = await api(`/messages?q=${encodeURIComponent(q)}&maxResults=${maxResults}`);
  return r?.messages || [];
}

export async function getMetadata(id, headers = []) {
  const hs = headers.map((h) => `&metadataHeaders=${encodeURIComponent(h)}`).join('');
  const r = await api(`/messages/${id}?format=metadata${hs}`);
  const map = {};
  for (const h of r?.payload?.headers || []) map[h.name.toLowerCase()] = h.value;
  return { id, snippet: r?.snippet || '', headers: map };
}

export async function disconnect() {
  try {
    const token = await getToken(false);
    await fetch(`https://oauth2.googleapis.com/revoke?token=${token}`, { method: 'POST' }).catch(() => {});
    await chrome.identity.removeCachedAuthToken({ token });
  } catch {}
  try {
    await chrome.identity.clearAllCachedAuthTokens();
  } catch {}
}
