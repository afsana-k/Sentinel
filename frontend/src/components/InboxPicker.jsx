import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { SmallButton } from './ScanUI';

/*
 * "From my inbox": the signed-in user connects THEIR OWN Outlook / Microsoft 365 or Gmail mailbox
 * (read-only), picks one email, and it is handed to the phishing scanner as a full .eml file
 * (real sender, Reply-To, link targets and attachment names kept).
 *
 * - Sign-in happens on Microsoft's / Google's own page, pre-filled with the user's Sentinel email.
 * - Read-only scopes only (Mail.Read / gmail.readonly): nothing can be sent, changed or deleted.
 * - The access token lives only in this page's memory: never stored, never sent to the Sentinel server.
 * - Needs the site's free app IDs in frontend/.env: VITE_MS_CLIENT_ID and/or VITE_GOOGLE_CLIENT_ID.
 */

const MS_CLIENT_ID = import.meta.env.VITE_MS_CLIENT_ID || '';
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const REDIRECT_URI = `${window.location.origin}/oauth-callback.html`;

const GOOGLE_DOMAINS = ['gmail.com', 'googlemail.com'];
const MS_DOMAINS = ['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'outlook.ae', 'hotmail.co.uk', 'live.co.uk'];

const PROVIDERS = {
  microsoft: { name: 'Outlook / Microsoft 365', short: 'Outlook', ready: !!MS_CLIENT_ID },
  google: { name: 'Gmail', short: 'Gmail', ready: !!GOOGLE_CLIENT_ID },
};

export function providerForEmail(email) {
  const domain = String(email || '').split('@')[1]?.toLowerCase() || '';
  if (GOOGLE_DOMAINS.includes(domain)) return 'google';
  if (MS_DOMAINS.includes(domain)) return 'microsoft';
  return null; // a company address: could be either, so the user chooses
}

/* ---------- sign-in (popup) ---------- */

const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomString = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

function waitForPopup(popup, state) {
  return new Promise((resolve, reject) => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.data?.type !== 'sentinel-oauth') return;
      const params = new URLSearchParams((e.data.hash || '').replace(/^#/, '') || (e.data.search || '').replace(/^\?/, ''));
      if (params.get('state') !== state) return;
      cleanup();
      if (params.get('error')) reject(new Error(params.get('error_description') || 'Sign-in was cancelled.'));
      else resolve(params);
    };
    const timer = setInterval(() => {
      if (popup.closed) {
        cleanup();
        reject(new Error('Sign-in window was closed.'));
      }
    }, 500);
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearInterval(timer);
    };
    window.addEventListener('message', onMessage);
  });
}

function openPopup() {
  const w = 480, h = 640;
  const left = window.screenX + (window.outerWidth - w) / 2;
  const top = window.screenY + (window.outerHeight - h) / 2;
  return window.open('about:blank', 'sentinel-mail-login', `width=${w},height=${h},left=${left},top=${top}`);
}

async function signInMicrosoft(popup, loginHint) {
  const verifier = randomString(48);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = randomString(16);
  const scope = 'openid profile User.Read Mail.Read';
  const q = new URLSearchParams({
    client_id: MS_CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    response_mode: 'query',
    scope,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  if (loginHint) q.set('login_hint', loginHint);
  popup.location.href = `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${q}`;
  const params = await waitForPopup(popup, state);
  const res = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: MS_CLIENT_ID,
      grant_type: 'authorization_code',
      code: params.get('code'),
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
      scope,
    }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(data.error_description?.split('\r\n')[0] || 'Microsoft sign-in failed.');
  return data.access_token;
}

async function signInGoogle(popup, loginHint) {
  const state = randomString(16);
  const q = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    response_type: 'token',
    redirect_uri: REDIRECT_URI,
    scope: 'https://www.googleapis.com/auth/gmail.readonly',
    state,
    prompt: 'select_account',
  });
  if (loginHint) q.set('login_hint', loginHint);
  popup.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  const params = await waitForPopup(popup, state);
  const token = params.get('access_token');
  if (!token) throw new Error('Google sign-in failed.');
  return token;
}

/* ---------- reading mail (read-only) ---------- */

async function api(url, token, as = 'json') {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw Object.assign(new Error('Your mailbox session expired. Please connect again.'), { expired: true });
  if (!res.ok) throw new Error('The mailbox could not be read right now.');
  return as === 'json' ? res.json() : res.arrayBuffer();
}

const FOLDERS = {
  microsoft: { inbox: 'inbox', junk: 'junkemail' },
  google: { inbox: 'INBOX', junk: 'SPAM' },
};

async function listMessages(provider, token, folder) {
  if (provider === 'microsoft') {
    const [me, list] = await Promise.all([
      api('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', token),
      api(
        `https://graph.microsoft.com/v1.0/me/mailFolders/${FOLDERS.microsoft[folder]}/messages` +
          '?$top=25&$select=id,subject,from,receivedDateTime,bodyPreview&$orderby=receivedDateTime desc',
        token
      ),
    ]);
    return {
      account: me.mail || me.userPrincipalName,
      messages: (list.value || []).map((m) => ({
        id: m.id,
        subject: m.subject || '(no subject)',
        from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || '',
        fromAddr: m.from?.emailAddress?.address || '',
        date: m.receivedDateTime,
        preview: m.bodyPreview || '',
      })),
    };
  }
  const base = 'https://gmail.googleapis.com/gmail/v1/users/me';
  const [profile, list] = await Promise.all([
    api(`${base}/profile`, token),
    api(`${base}/messages?maxResults=25&labelIds=${FOLDERS.google[folder]}${folder === 'junk' ? '&includeSpamTrash=true' : ''}`, token),
  ]);
  const metas = await Promise.all(
    (list.messages || []).map((m) =>
      api(`${base}/messages/${m.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`, token)
    )
  );
  return {
    account: profile.emailAddress,
    messages: metas.map((m) => {
      const h = Object.fromEntries((m.payload?.headers || []).map((x) => [x.name.toLowerCase(), x.value]));
      const from = h.from || '';
      return {
        id: m.id,
        subject: h.subject || '(no subject)',
        from: from.replace(/<.*>/, '').replace(/"/g, '').trim() || from,
        fromAddr: (from.match(/<([^>]+)>/) || [])[1] || from,
        date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : h.date,
        preview: m.snippet ? new DOMParser().parseFromString(m.snippet, 'text/html').body.textContent : '',
      };
    }),
  };
}

async function fetchRawEmail(provider, token, id) {
  if (provider === 'microsoft') {
    return new Uint8Array(await api(`https://graph.microsoft.com/v1.0/me/messages/${id}/$value`, token, 'raw'));
  }
  const m = await api(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=raw`, token);
  const bin = atob(m.raw.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/* ---------- UI ---------- */

const fmtDate = (d) => {
  if (!d) return '';
  const dt = new Date(d);
  const today = new Date();
  return dt.toDateString() === today.toDateString()
    ? dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : dt.toLocaleDateString([], { day: 'numeric', month: 'short' });
};

export default function InboxPicker({ userEmail, onPick, disabled }) {
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState(null);
  const [tokens, setTokens] = useState({}); // memory only
  const [folder, setFolder] = useState('inbox');
  const [account, setAccount] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = async (p, token, f) => {
    setBusy('Loading emails…');
    setError('');
    try {
      const r = await listMessages(p, token, f);
      setAccount(r.account);
      setMessages(r.messages);
    } catch (e) {
      if (e.expired) setTokens((t) => ({ ...t, [p]: null }));
      setError(e.message);
      setMessages([]);
    } finally {
      setBusy('');
    }
  };

  // must run straight from the click so the browser allows the sign-in window
  const connect = async (p) => {
    setProvider(p);
    setFolder('inbox');
    setError('');
    setMessages([]);
    // the email must never travel over an unencrypted connection: on a real server, https only
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
    if (window.location.protocol !== 'https:' && !local) {
      setError('For your security, a mailbox can only be connected when Sentinel is opened over a secure https:// address.');
      return;
    }
    if (!PROVIDERS[p].ready) {
      setError(`${PROVIDERS[p].name} connection is not set up on this site yet.`);
      return;
    }
    if (tokens[p]) return load(p, tokens[p], 'inbox');
    const popup = openPopup();
    if (!popup) {
      setError('Your browser blocked the sign-in window. Allow pop-ups for this site and try again.');
      return;
    }
    setBusy(`Waiting for ${PROVIDERS[p].short} sign-in…`);
    try {
      const token = p === 'microsoft' ? await signInMicrosoft(popup, userEmail) : await signInGoogle(popup, userEmail);
      setTokens((t) => ({ ...t, [p]: token }));
      await load(p, token, 'inbox');
    } catch (e) {
      if (!popup.closed) popup.close();
      setError(e.message);
      setBusy('');
    }
  };

  const openPicker = () => {
    setOpen(true);
    setError('');
    const p = providerForEmail(userEmail);
    if (p) connect(p);
    else setProvider(null);
  };

  const pick = async (m) => {
    setBusy('Fetching the email…');
    try {
      const bytes = await fetchRawEmail(provider, tokens[provider], m.id);
      const safe = (m.subject || 'email').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'email';
      onPick(new File([bytes], `${safe}.eml`, { type: 'message/rfc822' }));
      setOpen(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const disconnect = () => {
    setTokens((t) => ({ ...t, [provider]: null }));
    setMessages([]);
    setAccount('');
    setProvider(null);
  };

  return (
    <>
      <SmallButton onClick={openPicker} disabled={disabled} title="Pick an email straight from your Outlook or Gmail (read-only)">
        <InboxIcon /> From my inbox
      </SmallButton>

      {open && createPortal(
        <div className="ibx-overlay" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="ibx-modal" role="dialog" aria-label="Pick an email from your mailbox">
            <div className="ibx-head">
              <div>
                <div className="ibx-title">Pick an email to check</div>
                <div className="ibx-sub">
                  {account ? <>Connected as <b>{account}</b> · read-only</> : 'Read-only access · your mailbox login is never stored'}
                </div>
              </div>
              <button type="button" className="ibx-x" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            </div>

            {!provider && (
              <div className="ibx-choose">
                <p>Which mailbox is {userEmail ? <b>{userEmail}</b> : 'your email'} on?</p>
                <div className="ibx-choices">
                  {Object.entries(PROVIDERS).map(([key, p]) => (
                    <button key={key} type="button" className="ibx-choice" onClick={() => connect(key)}>
                      <b>{p.name}</b>
                      <span>{key === 'microsoft' ? 'Outlook.com, Hotmail, work / school Microsoft 365' : 'Gmail and Google Workspace'}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {provider && (
              <div className="ibx-bar">
                <div className="ibx-tabs">
                  {['inbox', 'junk'].map((f) => (
                    <button
                      key={f}
                      type="button"
                      className={`ibx-tab${folder === f ? ' on' : ''}`}
                      disabled={!tokens[provider] || !!busy}
                      onClick={() => { setFolder(f); load(provider, tokens[provider], f); }}
                    >
                      {f === 'inbox' ? 'Inbox' : 'Junk / Spam'}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 12 }}>
                  <button type="button" className="ibx-link" onClick={() => setProvider(null)}>Other mailbox</button>
                  {tokens[provider] && <button type="button" className="ibx-link" onClick={disconnect}>Disconnect</button>}
                </div>
              </div>
            )}

            {error && <div className="ibx-error">{error}</div>}
            {busy && <div className="ibx-busy">{busy}</div>}

            {provider && !busy && messages.length > 0 && (
              <div className="ibx-list">
                {messages.map((m) => (
                  <button key={m.id} type="button" className="ibx-row" onClick={() => pick(m)} title={m.fromAddr}>
                    <div className="ibx-row1">
                      <span className="ibx-from">{m.from}</span>
                      <span className="ibx-date">{fmtDate(m.date)}</span>
                    </div>
                    <div className="ibx-subj">{m.subject}</div>
                    <div className="ibx-prev">{m.preview}</div>
                  </button>
                ))}
              </div>
            )}
            {provider && !busy && !error && tokens[provider] && messages.length === 0 && (
              <div className="ibx-busy">No emails in this folder.</div>
            )}
          </div>
        </div>,
        document.body
      )}

      <style>{`
        .ibx-overlay { position: fixed; inset: 0; z-index: 2000; background: rgba(0,0,0,0.45); display: flex; align-items: center; justify-content: center; padding: 20px; }
        .ibx-modal { width: min(620px, 100%); max-height: 80vh; display: flex; flex-direction: column; background: var(--bg-card, var(--bg-elevated, #111827)); color: var(--text-primary); border: 1px solid var(--border); border-radius: 16px; box-shadow: 0 20px 60px rgba(0,0,0,0.35); overflow: hidden; }
        .ibx-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 18px 20px 12px; }
        .ibx-title { font-weight: 700; font-size: 17px; }
        .ibx-sub { font-size: 13px; color: var(--text-muted); margin-top: 3px; }
        .ibx-x { background: none; border: none; color: var(--text-muted); font-size: 16px; cursor: pointer; padding: 4px; }
        .ibx-choose { padding: 4px 20px 20px; font-size: 14px; }
        .ibx-choices { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
        .ibx-choice { text-align: left; padding: 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--bg-elevated, transparent); color: var(--text-primary); cursor: pointer; display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
        .ibx-choice span { font-size: 12px; color: var(--text-muted); }
        .ibx-choice:hover { border-color: var(--accent); }
        .ibx-bar { display: flex; justify-content: space-between; align-items: center; padding: 0 20px 10px; border-bottom: 1px solid var(--border); }
        .ibx-tabs { display: flex; gap: 6px; }
        .ibx-tab { padding: 6px 12px; border-radius: 999px; border: 1px solid var(--border); background: none; color: var(--text-secondary, var(--text-primary)); cursor: pointer; font-size: 13px; }
        .ibx-tab.on { border-color: var(--accent); color: var(--accent); font-weight: 600; }
        .ibx-link { background: none; border: none; color: var(--accent); cursor: pointer; font-size: 13px; padding: 0; }
        .ibx-error { margin: 12px 20px; padding: 10px 12px; border-radius: 10px; background: rgba(239,68,68,0.1); color: #ef4444; font-size: 13px; }
        .ibx-busy { padding: 26px 20px; text-align: center; color: var(--text-muted); font-size: 14px; }
        .ibx-list { overflow-y: auto; padding: 6px 10px 12px; }
        .ibx-row { width: 100%; text-align: left; background: none; border: none; border-radius: 10px; padding: 10px 12px; cursor: pointer; color: var(--text-primary); display: block; }
        .ibx-row:hover { background: rgba(127,127,127,0.12); }
        .ibx-row1 { display: flex; justify-content: space-between; gap: 10px; font-size: 13px; }
        .ibx-from { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .ibx-date { color: var(--text-muted); flex-shrink: 0; }
        .ibx-subj { font-size: 14px; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .ibx-prev { font-size: 12px; color: var(--text-muted); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        @media (max-width: 560px) { .ibx-choices { grid-template-columns: 1fr; } }
      `}</style>
    </>
  );
}

function InboxIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </svg>
  );
}
