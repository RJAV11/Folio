const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { IDBFactory, IDBKeyRange } = require('fake-indexeddb');
const { webcrypto } = require('crypto');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/<script src="[^"]+"><\/script>/g, '');
const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8')
  .replace(/init\(\);\n\}\)\(\);\s*$/, 'window.__folio={state,sync,els,runSync,syncNow,queueSync,signIn,signOut,addFiles,touch,touchField,toggleFavorite,renameDoc,deleteDoc,openDoc,getFileBlob,fetchCovers,newCollection,deleteCollection,unsyncedCount,dbGet,dbGetAll,askName,askConfirm,reconnect};\n  init();\n})();');
if (!appSrc.includes('__folio')) throw new Error('could not instrument app.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cloud {
  constructor() { this.files = new Map(); this.n = 1; this.calls = []; }
  list() { return [...this.files.values()].filter((f) => !f.trashed); }
}

function makeDrive(cloud, who) {
  let token = false;
  const nf = () => { const e = new Error('not found'); e.status = 404; e.notFound = true; return e; };
  const need = () => { if (!token) { const e = new Error('auth'); e.needAuth = true; throw e; } };
  return {
    _setToken(v) { token = v; },
    configured: () => true,
    hasToken: () => token,
    async requestToken() { token = true; return 'tok'; },
    async fetchProfile() { need(); return { sub: 'user-1', name: 'Test User', email: 'test@example.com', picture: '' }; },
    revoke() { token = false; },
    async findFile(name, parent, mime) {
      need();
      const f = cloud.list().find((x) => x.name === name && (!parent || x.parent === parent) && (!mime || x.mime === mime));
      return f ? { id: f.id } : null;
    },
    async ensureFolder(name, parent) {
      need();
      const f = cloud.list().find((x) => x.name === name && x.mime === 'folder' && (x.parent || null) === (parent || null));
      if (f) return f.id;
      const id = 'f' + cloud.n++;
      cloud.files.set(id, { id, name, mime: 'folder', parent: parent || null, trashed: false });
      return id;
    },
    async getMeta(id) { need(); const f = cloud.files.get(id); if (!f) throw nf(); return { id, trashed: f.trashed }; },
    async uploadFile(o) {
      need();
      cloud.calls.push([who, 'upload', o.name]);
      const buf = Buffer.from(await o.blob.arrayBuffer());
      if (o.existingId && cloud.files.has(o.existingId)) {
        const f = cloud.files.get(o.existingId); f.buf = buf; f.mime = o.mimeType; return { id: f.id };
      }
      const id = 'f' + cloud.n++;
      cloud.files.set(id, { id, name: o.name, mime: o.mimeType, parent: o.parentId, buf, trashed: false, props: o.appProperties });
      return { id };
    },
    async downloadBlob(id) { need(); const f = cloud.files.get(id); if (!f) throw nf(); cloud.calls.push([who, 'download', f.name]); return new Blob([f.buf], { type: f.mime }); },
    async downloadText(id) { need(); const f = cloud.files.get(id); if (!f) throw nf(); return f.buf.toString('utf8'); },
    async trash(id) { need(); const f = cloud.files.get(id); if (f) f.trashed = true; cloud.calls.push([who, 'trash', f && f.name]); return true; },
    async about() { need(); return { usage: 123456, limit: 15e9 }; }
  };
}

async function boot(cloud, who, opts = {}) {
  const vc = new VirtualConsole();
  const errors = [];
  vc.on('jsdomError', (e) => errors.push(String(e.stack || e)));
  vc.on('error', (...a) => errors.push(a.join(' ')));
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.indexedDB = opts.idb || new IDBFactory();
  w.IDBKeyRange = IDBKeyRange;
  w.crypto = webcrypto;
  w.Blob = Blob; w.File = File;
  w.matchMedia = () => ({ matches: false });
  w.scrollTo = () => {};
  w.URL.createObjectURL = () => 'blob:test';
  w.URL.revokeObjectURL = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  w.FileReader = class {
    readAsDataURL(b) { b.arrayBuffer().then((ab) => { this.result = 'data:' + (b.type || 'image/jpeg') + ';base64,' + Buffer.from(ab).toString('base64'); this.onload && this.onload(); }); }
    readAsText(b) { b.text().then((t) => { this.result = t; this.onload && this.onload(); }); }
  };
  w.pdfjsLib = { GlobalWorkerOptions: {}, getDocument: () => ({ promise: Promise.reject(new Error('no canvas in test')) }) };
  w.FOLIO_CONFIG = { GOOGLE_CLIENT_ID: 'x.apps.googleusercontent.com' };
  w.FolioDrive = makeDrive(cloud, who);
  w.console.warn = () => {};
  if (opts.storage) for (const [k, v] of Object.entries(opts.storage)) w.localStorage.setItem(k, v);
  w.eval(appSrc);
  await sleep(80);
  const f = w.__folio;
  const dev = { who, w, f, ls: () => { const o = {}; for (let i = 0; i < w.localStorage.length; i++) { const k = w.localStorage.key(i); o[k] = w.localStorage.getItem(k); } return o; }, who2: who, drive: w.FolioDrive, errors, idb: w.indexedDB, cloud };
  dev.flush = async () => {
    for (let i = 0; i < 100 && f.sync.running; i++) await sleep(20);
    f.sync.again = false; clearTimeout(f.sync.timer);
    await f.runSync();
    for (let i = 0; i < 100 && f.sync.running; i++) await sleep(20);
  };
  dev.add = async (name, text, type) => {
    const file = new File([text], name, { type: type || 'text/plain' });
    await f.addFiles([file]);
    await sleep(60);
  };
  dev.titles = () => f.state.docs.map((d) => d.title).sort();
  return dev;
}
module.exports = { Cloud, boot, sleep };
