/* Folio — Google sign-in and Drive storage.
 *
 * Browser-only. Uses Google Identity Services for sign-in and the Drive REST
 * API for files. Access is limited to the `drive.file` scope, so Folio can
 * only see files it created itself.
 *
 * The rest of the app talks to this module through window.FolioDrive, so the
 * storage backend can be swapped (or stubbed in tests) without touching it.
 */
(function () {
  'use strict';

  const CONFIG = window.FOLIO_CONFIG || {};
  const SCOPE = 'openid email profile https://www.googleapis.com/auth/drive.file';
  const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com/drive/v3';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  const RESUMABLE_FROM = 5 * 1024 * 1024;

  const SESSION_KEY = 'folio:gtoken';
  let token = null;
  let expiresAt = 0;

  // The token lasts about an hour. Keeping it for this tab's session means a
  // reload doesn't force a reconnect. It is never written to long-term storage.
  function restoreToken() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      if (saved && saved.token && saved.expiresAt > Date.now() + 60000) {
        token = saved.token;
        expiresAt = saved.expiresAt;
      }
    } catch (e) { /* ignore */ }
  }

  function persistToken() {
    try {
      if (token) sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token: token, expiresAt: expiresAt }));
      else sessionStorage.removeItem(SESSION_KEY);
    } catch (e) { /* ignore */ }
  }

  function dropToken() {
    token = null;
    expiresAt = 0;
    persistToken();
  }

  restoreToken();
  let tokenClient = null;
  let gsiPromise = null;
  let waiting = null; // { resolve, reject } for the token request in flight

  /* ---------- errors ---------- */
  function needAuth(message) {
    const err = new Error(message || 'Google access has expired. Reconnect to continue.');
    err.needAuth = true;
    return err;
  }

  async function toError(res) {
    let reason = '';
    let message = '';
    try {
      const data = await res.json();
      const e = data && data.error;
      if (e) {
        message = e.message || '';
        reason = (e.errors && e.errors[0] && e.errors[0].reason) || e.status || '';
      }
    } catch (e) { /* not JSON */ }
    const err = new Error(message || 'Google Drive request failed (' + res.status + ')');
    err.status = res.status;
    err.reason = reason;
    if (res.status === 404) err.notFound = true;
    if (reason === 'storageQuotaExceeded') err.message = 'Your Google Drive is full.';
    return err;
  }

  /* ---------- configuration and sign-in ---------- */
  function configured() {
    const id = CONFIG.GOOGLE_CLIENT_ID;
    return !!id && !/^YOUR_|^PASTE_/i.test(id) && /\.apps\.googleusercontent\.com$/.test(id);
  }

  function hasToken() {
    return !!token && Date.now() < expiresAt - 30000;
  }

  function loadGsi() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (gsiPromise) return gsiPromise;
    gsiPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        gsiPromise = null;
        reject(new Error('Could not load Google sign-in. Check your connection and try again.'));
      };
      document.head.appendChild(s);
    });
    return gsiPromise;
  }

  function settle(fn, value) {
    const w = waiting;
    waiting = null;
    if (w) w[fn](value);
  }

  function requestToken(opts) {
    opts = opts || {};
    if (!configured()) return Promise.reject(new Error('Google sign-in is not set up. Add your client ID to config.js.'));
    return loadGsi().then(() => new Promise((resolve, reject) => {
      if (waiting) waiting.reject(new Error('Superseded by a newer sign-in request'));
      waiting = { resolve: resolve, reject: reject };

      if (!tokenClient) {
        tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: CONFIG.GOOGLE_CLIENT_ID,
          scope: SCOPE,
          callback: (resp) => {
            if (!resp || resp.error) {
              settle('reject', new Error((resp && (resp.error_description || resp.error)) || 'Sign-in failed'));
              return;
            }
            if (!google.accounts.oauth2.hasGrantedAllScopes(resp, DRIVE_SCOPE)) {
              settle('reject', new Error('Folio needs permission to save files to your Google Drive. Sign in again and leave the Drive box ticked.'));
              return;
            }
            token = resp.access_token;
            expiresAt = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
            persistToken();
            settle('resolve', token);
          },
          error_callback: (err) => {
            const type = (err && err.type) || 'popup_closed';
            settle('reject', new Error(type === 'popup_failed_to_open'
              ? 'The sign-in window was blocked. Allow pop-ups for this site and try again.'
              : 'Sign-in was cancelled.'));
          }
        });
      }

      const req = { prompt: opts.prompt == null ? '' : opts.prompt };
      if (opts.hint) req.hint = opts.hint;
      try {
        tokenClient.requestAccessToken(req);
      } catch (e) {
        settle('reject', e);
      }
    }));
  }

  async function fetchProfile() {
    if (!hasToken()) throw needAuth();
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: 'Bearer ' + token }
    });
    if (res.status === 401) { dropToken(); throw needAuth(); }
    if (!res.ok) throw await toError(res);
    return res.json();
  }

  function revoke() {
    const t = token;
    dropToken();
    if (t && window.google && google.accounts && google.accounts.oauth2) {
      try { google.accounts.oauth2.revoke(t, () => {}); } catch (e) { /* ignore */ }
    }
  }

  /* ---------- low-level request ---------- */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function request(url, init, opts) {
    opts = opts || {};
    for (let attempt = 0; ; attempt++) {
      if (!hasToken()) throw needAuth();
      const headers = Object.assign({}, init && init.headers, { Authorization: 'Bearer ' + token });
      let res;
      try {
        res = await fetch(url, Object.assign({}, init, { headers: headers }));
      } catch (e) {
        if (attempt < 2) { await sleep(600 * (attempt + 1)); continue; }
        const err = new Error('You appear to be offline.');
        err.offline = true;
        throw err;
      }
      if (res.status === 401) { dropToken(); throw needAuth(); }
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await sleep(700 * Math.pow(2, attempt));
        continue;
      }
      if (res.status === 403 && attempt < 2) {
        // Rate-limit style 403s are retryable; permission ones are not.
        const clone = res.clone();
        const err = await toError(clone);
        if (/rateLimit|userRateLimit/i.test(err.reason)) { await sleep(900 * (attempt + 1)); continue; }
      }
      if (!res.ok && !opts.allow404) throw await toError(res);
      if (!res.ok && res.status !== 404) throw await toError(res);
      return res;
    }
  }

  const q = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  /* ---------- Drive operations ---------- */
  async function findFile(name, parentId, mimeType) {
    let query = "name = '" + q(name) + "' and trashed = false";
    if (parentId) query += " and '" + q(parentId) + "' in parents";
    if (mimeType) query += " and mimeType = '" + q(mimeType) + "'";
    const url = API + '/files?spaces=drive&orderBy=createdTime&pageSize=1&fields=files(id,name)&q=' + encodeURIComponent(query);
    const res = await request(url);
    const data = await res.json();
    return (data.files && data.files[0]) || null;
  }

  async function ensureFolder(name, parentId) {
    const FOLDER = 'application/vnd.google-apps.folder';
    const found = await findFile(name, parentId, FOLDER);
    if (found) return found.id;
    const body = { name: name, mimeType: FOLDER };
    if (parentId) body.parents = [parentId];
    const res = await request(API + '/files?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(body)
    });
    return (await res.json()).id;
  }

  async function getMeta(id, fields) {
    const res = await request(API + '/files/' + encodeURIComponent(id) + '?fields=' + encodeURIComponent(fields || 'id'));
    return res.json();
  }

  function multipartBody(meta, blob) {
    const boundary = 'folio' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    const head = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(meta) + '\r\n--' + boundary + '\r\nContent-Type: ' +
      (blob.type || 'application/octet-stream') + '\r\n\r\n';
    const tail = '\r\n--' + boundary + '--';
    return { body: new Blob([head, blob, tail]), type: 'multipart/related; boundary=' + boundary };
  }

  function putWithProgress(url, blob, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.upload.onprogress = (e) => {
        if (onProgress && e.lengthComputable) onProgress(e.loaded / e.total);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try { resolve(JSON.parse(xhr.responseText)); } catch (e) { reject(new Error('Unexpected reply from Google Drive')); }
        } else {
          const err = new Error('Upload failed (' + xhr.status + ')');
          err.status = xhr.status;
          try {
            const j = JSON.parse(xhr.responseText);
            const reason = j.error && j.error.errors && j.error.errors[0] && j.error.errors[0].reason;
            if (reason === 'storageQuotaExceeded') err.message = 'Your Google Drive is full.';
            err.reason = reason || '';
          } catch (e) { /* ignore */ }
          reject(err);
        }
      };
      xhr.onerror = () => { const err = new Error('You appear to be offline.'); err.offline = true; reject(err); };
      xhr.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
      xhr.send(blob);
    });
  }

  async function createResumable(meta, blob) {
    const res = await request(UPLOAD + '/files?uploadType=resumable&fields=id', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': blob.type || 'application/octet-stream',
        'X-Upload-Content-Length': String(blob.size)
      },
      body: JSON.stringify(meta)
    });
    return res.headers.get('Location');
  }

  /**
   * Create a file, or replace the content of `existingId`.
   * Returns { id }.
   */
  async function uploadFile(opts) {
    const blob = opts.blob;
    const mime = opts.mimeType || blob.type || 'application/octet-stream';
    const typed = blob.type === mime ? blob : new Blob([blob], { type: mime });
    const meta = { name: opts.name, mimeType: mime };
    if (opts.appProperties) meta.appProperties = opts.appProperties;

    if (opts.existingId) {
      try {
        const m = multipartBody(meta, typed);
        const res = await request(UPLOAD + '/files/' + encodeURIComponent(opts.existingId) + '?uploadType=multipart&fields=id', {
          method: 'PATCH',
          headers: { 'Content-Type': m.type },
          body: m.body
        });
        return res.json();
      } catch (e) {
        if (!e.notFound) throw e;
        /* the old file is gone — fall through and create a new one */
      }
    }

    if (opts.parentId) meta.parents = [opts.parentId];

    if (typed.size > RESUMABLE_FROM) {
      const session = await createResumable(meta, typed);
      if (session) {
        if (opts.onProgress) opts.onProgress(0);
        return putWithProgress(session, typed, opts.onProgress);
      }
    }

    const m = multipartBody(meta, typed);
    const res = await request(UPLOAD + '/files?uploadType=multipart&fields=id', {
      method: 'POST',
      headers: { 'Content-Type': m.type },
      body: m.body
    });
    if (opts.onProgress) opts.onProgress(1);
    return res.json();
  }

  async function downloadBlob(id) {
    const res = await request(API + '/files/' + encodeURIComponent(id) + '?alt=media');
    return res.blob();
  }

  async function downloadText(id) {
    const res = await request(API + '/files/' + encodeURIComponent(id) + '?alt=media');
    return res.text();
  }

  /** Move to the Drive bin (recoverable). Missing files are fine. */
  async function trash(id) {
    const res = await request(API + '/files/' + encodeURIComponent(id) + '?fields=id', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ trashed: true })
    }, { allow404: true });
    return res.ok;
  }

  /** Account-wide Drive usage, for the storage meter. */
  async function about() {
    const res = await request(API + '/about?fields=storageQuota');
    const data = await res.json();
    const sq = data.storageQuota || {};
    return {
      usage: Number(sq.usage) || 0,
      limit: sq.limit ? Number(sq.limit) : 0
    };
  }

  window.FolioDrive = {
    configured: configured,
    hasToken: hasToken,
    requestToken: requestToken,
    fetchProfile: fetchProfile,
    revoke: revoke,
    findFile: findFile,
    ensureFolder: ensureFolder,
    getMeta: getMeta,
    uploadFile: uploadFile,
    downloadBlob: downloadBlob,
    downloadText: downloadText,
    trash: trash,
    about: about
  };
})();
