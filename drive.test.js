const assert = require('assert');
const fs = require('fs');
const { JSDOM } = require('jsdom');
let passed = 0;
const ok = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n   ', e.message); process.exitCode = 1; } };

function load(fetchImpl, sessionToken) {
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only', url: 'http://localhost/' });
  const w = dom.window;
  w.Blob = Blob;
  if (sessionToken) w.sessionStorage.setItem('folio:gtoken', JSON.stringify(sessionToken));
  w.FOLIO_CONFIG = { GOOGLE_CLIENT_ID: '123-abc.apps.googleusercontent.com' };
  w.fetch = fetchImpl;
  w.google = { accounts: { oauth2: {
    initTokenClient(cfg) {
      const client = { cfg, requestAccessToken(req) { client.lastReq = req; setTimeout(() => {
        if (client.fail) cfg.error_callback({ type: client.fail });
        else cfg.callback({ access_token: 'AT1', expires_in: 3600, scope: 'x' });
      }, 0); } };
      w.__client = client; return client;
    },
    hasGrantedAllScopes: (resp) => resp.scope !== 'denied',
    revoke: (t, cb) => { w.__revoked = t; cb && cb(); }
  } } };
  w.eval(fs.readFileSync(require('path').join(__dirname, '..', 'drive.js'), 'utf8'));
  return w;
}
const json = (obj, status = 200) => ({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj), clone() { return this; }, blob: async () => new Blob([JSON.stringify(obj)]), headers: { get: () => null } });

(async () => {
  console.log('configuration');
  await ok('rejects placeholder client IDs', () => {
    const w = load(async () => json({}));
    assert(w.FolioDrive.configured());
    w.FOLIO_CONFIG.GOOGLE_CLIENT_ID = 'x';
  });
  const dom2 = new JSDOM('<body></body>', { runScripts: 'outside-only', url: 'http://localhost/' });
  dom2.window.FOLIO_CONFIG = { GOOGLE_CLIENT_ID: 'PASTE_YOUR_CLIENT_ID.apps.googleusercontent.com' };
  dom2.window.eval(fs.readFileSync(require('path').join(__dirname, '..', 'drive.js'), 'utf8'));
  await ok('placeholder ID counts as not configured', () => assert.strictEqual(dom2.window.FolioDrive.configured(), false));

  console.log('sign-in');
  let calls = [];
  const w = load(async (url, init) => { calls.push({ url, init }); return json({ files: [] }); });
  const D = w.FolioDrive;
  await ok('requests a token with the narrow Drive scope only', async () => {
    const t = await D.requestToken({ prompt: '' });
    assert.strictEqual(t, 'AT1');
    const scope = w.__client.cfg.scope;
    assert(scope.includes('https://www.googleapis.com/auth/drive.file'));
    assert(!/auth\/drive(\s|$)/.test(scope), 'must not request full Drive access: ' + scope);
    assert(D.hasToken());
  });
  await ok('token persists for the tab session only', () => {
    const saved = JSON.parse(w.sessionStorage.getItem('folio:gtoken'));
    assert.strictEqual(saved.token, 'AT1');
    assert.strictEqual(w.localStorage.getItem('folio:gtoken'), null);
  });
  await ok('a cancelled popup gives a friendly error', async () => {
    const w2 = load(async () => json({}));
    await w2.FolioDrive.requestToken().catch(() => {});
    w2.__client.fail = 'popup_closed';
    await assert.rejects(w2.FolioDrive.requestToken(), /cancelled/i);
    w2.__client.fail = 'popup_failed_to_open';
    await assert.rejects(w2.FolioDrive.requestToken(), /blocked/i);
  });
  await ok('declining the Drive checkbox is detected', async () => {
    const w2 = load(async () => json({}));
    w2.google.accounts.oauth2.hasGrantedAllScopes = () => false;
    await assert.rejects(w2.FolioDrive.requestToken(), /permission to save files/i);
  });
  await ok('a saved unexpired token is reused after reload', () => {
    const w2 = load(async () => json({}), { token: 'OLD', expiresAt: Date.now() + 600000 });
    assert(w2.FolioDrive.hasToken());
    const w3 = load(async () => json({}), { token: 'OLD', expiresAt: Date.now() + 1000 });
    assert(!w3.FolioDrive.hasToken(), 'near-expiry token must be ignored');
  });

  console.log('Drive requests');
  await ok('findFile escapes quotes and sends the bearer token', async () => {
    calls = [];
    await D.findFile("it's a name", 'PARENT');
    const u = decodeURIComponent(calls[0].url);
    assert(u.includes("name = 'it\\'s a name'"), u);
    assert(u.includes("'PARENT' in parents") && u.includes('trashed = false'));
    assert.strictEqual(calls[0].init.headers.Authorization, 'Bearer AT1');
  });
  await ok('multipart upload carries metadata, content type and bytes', async () => {
    calls = [];
    const f = w.fetch;
    w.fetch = async (url, init) => { calls.push({ url, init }); return json({ id: 'NEW' }); };
    const r = await D.uploadFile({ name: 'a.pdf', mimeType: 'application/pdf', parentId: 'P', blob: new Blob(['%PDF-1.4 hello']), appProperties: { folioId: 'x' } });
    assert.strictEqual(r.id, 'NEW');
    assert(calls[0].url.includes('uploadType=multipart') && calls[0].init.method === 'POST');
    assert(/^multipart\/related; boundary=/.test(calls[0].init.headers['Content-Type']));
    const body = await calls[0].init.body.text();
    assert(body.includes('"name":"a.pdf"') && body.includes('"parents":["P"]') && body.includes('"folioId":"x"'));
    assert(body.includes('Content-Type: application/pdf') && body.includes('%PDF-1.4 hello'));
    w.fetch = f;
  });
  await ok('updating an existing file uses PATCH; a vanished file falls back to create', async () => {
    const seen = [];
    w.fetch = async (url, init) => { seen.push(init.method + ' ' + url.split('?')[0].replace('https://www.googleapis.com/upload/drive/v3', '')); return seen.length === 1 ? json({ error: { message: 'nf' } }, 404) : json({ id: 'FRESH' }); };
    const r = await D.uploadFile({ name: 'cover.jpg', mimeType: 'image/jpeg', parentId: 'P', blob: new Blob(['x']), existingId: 'GONE' });
    assert.deepStrictEqual(seen, ['PATCH /files/GONE', 'POST /files']);
    assert.strictEqual(r.id, 'FRESH');
  });
  await ok('trash moves to the bin (PATCH trashed) and tolerates missing files', async () => {
    let seen;
    w.fetch = async (url, init) => { seen = { url, init }; return json({ error: { message: 'nf' } }, 404); };
    await D.trash('X');
    assert.strictEqual(seen.init.method, 'PATCH');
    assert.strictEqual(JSON.parse(seen.init.body).trashed, true);
    assert(!/method.*DELETE/.test(seen.init.method));
  });
  await ok('401 clears the token and asks to reconnect', async () => {
    w.fetch = async () => json({ error: { message: 'bad' } }, 401);
    await assert.rejects(D.downloadText('X'), (e) => e.needAuth === true);
    assert(!D.hasToken());
    assert.strictEqual(w.sessionStorage.getItem('folio:gtoken'), null);
  });
  await ok('without a token, requests fail fast with needAuth (no network)', async () => {
    let hit = false; w.fetch = async () => { hit = true; return json({}); };
    await assert.rejects(D.findFile('x'), (e) => e.needAuth);
    assert(!hit);
  });
  await ok('server errors are retried, then succeed', async () => {
    await D.requestToken();
    let n = 0;
    w.fetch = async () => (++n < 3 ? json({ error: { message: 'busy' } }, 503) : json({ files: [{ id: 'ok' }] }));
    const r = await D.findFile('x');
    assert.strictEqual(r.id, 'ok'); assert.strictEqual(n, 3);
  });
  await ok('a full Drive is reported in plain words', async () => {
    w.fetch = async () => json({ error: { message: 'quota', errors: [{ reason: 'storageQuotaExceeded' }] } }, 403);
    await assert.rejects(D.getMeta('x'), /Drive is full/);
  });
  await ok('revoke clears the token and tells Google', () => {
    D.revoke();
    assert(!D.hasToken());
    assert.strictEqual(w.__revoked, 'AT1');
  });

  console.log(`\n${passed} passed`);
})();
