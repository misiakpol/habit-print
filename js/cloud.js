// Połączenie z Supabase: logowanie Google (PKCE), sesja i zapytania o karty.
(function () {
  'use strict';
  const { supabaseUrl, supabaseKey } = window.HP.config;
  const SESSION = 'habit-print-session';
  const VERIFIER = 'habit-print-verifier';
  const enabled = !!(supabaseUrl && supabaseKey) && location.protocol !== 'file:';

  class CloudError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }

  const readSession = () => {
    try { return JSON.parse(localStorage.getItem(SESSION)); } catch (e) { return null; }
  };
  const clearSession = () => localStorage.removeItem(SESSION);
  function storeSession(s) {
    localStorage.setItem(SESSION, JSON.stringify({
      access: s.access_token,
      refresh: s.refresh_token,
      expires: Date.now() + s.expires_in * 1000,
      user: { id: s.user.id, email: s.user.email },
    }));
  }
  const user = () => { const s = readSession(); return s ? s.user : null; };

  async function call(path, { method = 'GET', body, token, headers } = {}) {
    const res = await fetch(supabaseUrl + path, {
      method,
      headers: Object.assign({ apikey: supabaseKey }, body && { 'Content-Type': 'application/json' }, token && { Authorization: `Bearer ${token}` }, headers),
      body: body && JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { /* odpowiedź bez JSON */ }
    if (!res.ok) throw new CloudError(res.status, (data && (data.message || data.msg || data.error_description)) || `HTTP ${res.status}`);
    return data;
  }

  // --- Logowanie ---

  const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  async function signIn() {
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    sessionStorage.setItem(VERIFIER, verifier);
    location.assign(`${supabaseUrl}/auth/v1/authorize?` + new URLSearchParams({
      provider: 'google',
      redirect_to: location.origin + location.pathname,
      code_challenge: base64url(new Uint8Array(hash)),
      code_challenge_method: 's256',
    }));
  }

  /** Kończy logowanie po powrocie z Google. Zwraca true, gdy właśnie zalogowano. */
  async function finishSignIn() {
    const query = new URLSearchParams(location.search);
    const hash = new URLSearchParams(location.hash.slice(1));
    const error = query.get('error') || hash.get('error');
    const code = query.get('code');
    if (!error && !code) return false;
    history.replaceState(null, '', location.pathname);
    const verifier = sessionStorage.getItem(VERIFIER);
    sessionStorage.removeItem(VERIFIER);
    if (error) throw new CloudError(400, query.get('error_description') || hash.get('error_description') || error);
    if (!verifier) return false; // logowanie nie zaczęło się w tej karcie
    storeSession(await call('/auth/v1/token?grant_type=pkce', { method: 'POST', body: { auth_code: code, code_verifier: verifier } }));
    return true;
  }

  /** Ważny token; odświeża go tylko jedna karta przeglądarki naraz. */
  async function accessToken() {
    const fresh = () => { const s = readSession(); return s && s.expires > Date.now() + 60000 ? s.access : null; };
    if (fresh()) return fresh();
    return navigator.locks.request('habit-print-refresh', async () => {
      if (fresh()) return fresh();
      const s = readSession();
      if (!s) throw new CloudError(401, 'Brak sesji');
      try {
        storeSession(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh } }));
      } catch (e) {
        if ([400, 401, 403].includes(e.status)) clearSession();
        throw e;
      }
      return fresh();
    });
  }

  async function signOut() {
    try {
      await call('/auth/v1/logout?scope=local', { method: 'POST', token: await accessToken() });
    } catch (e) { /* sesję w tej przeglądarce i tak usuwamy */ }
    clearSession();
  }

  // --- Karty ---

  const rest = async (path, options) => call('/rest/v1/' + path, Object.assign({ token: await accessToken() }, options));
  const RETURN = { Prefer: 'return=representation' };
  const id = encodeURIComponent;

  window.HP.cloud = {
    enabled, user, signIn, finishSignIn, signOut,
    list: () => rest('cards?select=id,name,rev&order=name.asc'),
    get: async (card) => (await rest(`cards?select=id,name,rev,data&id=eq.${id(card)}`))[0] || null,
    insert: async (row) => (await rest('cards?select=id,name,rev', { method: 'POST', body: row, headers: RETURN }))[0],
    /** Zapis tylko wtedy, gdy nikt nie zmienił karty od wersji rev; w przeciwnym razie null. */
    update: async (card, rev, row) => (await rest(`cards?select=id,name,rev&id=eq.${id(card)}&rev=eq.${rev}`, { method: 'PATCH', body: row, headers: RETURN }))[0] || null,
    remove: (card) => rest(`cards?id=eq.${id(card)}`, { method: 'DELETE' }),
    deleteAccount: async () => { await rest('rpc/delete_account', { method: 'POST', body: {} }); clearSession(); },
  };
})();
