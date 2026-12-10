/* Folio — a document library that syncs through your own Google Drive (or stays in this browser). */
(function () {
  'use strict';

  const GUEST_DB = 'folio';
  const DB_VERSION = 1;
  let dbName = GUEST_DB;
  const SETTINGS_KEY = 'folio:settings';
  const RECENT_DAYS = 14;

  const COVER_PALETTES = [
    { bg: '#17332c', ink: '#eadfc4', line: 'rgba(234,223,196,.34)', accent: '#d8a25d' },
    { bg: '#4a2222', ink: '#f0d8c6', line: 'rgba(240,216,198,.3)', accent: '#d9a66b' },
    { bg: '#1c2c47', ink: '#e4d6b6', line: 'rgba(228,214,182,.3)', accent: '#c9a15b' },
    { bg: '#38213a', ink: '#efd2d4', line: 'rgba(239,210,212,.3)', accent: '#d9a0a8' },
    { bg: '#242220', ink: '#ede5d1', line: 'rgba(237,229,209,.28)', accent: '#c6a97c' },
    { bg: '#12403d', ink: '#d3e6d9', line: 'rgba(211,230,217,.3)', accent: '#8fc7ae' },
    { bg: '#5a3a1b', ink: '#f3e3c8', line: 'rgba(243,227,200,.3)', accent: '#e0b06c' },
    { bg: '#1f2a22', ink: '#e5e2cf', line: 'rgba(229,226,207,.3)', accent: '#a9bc8e' }
  ];

  const COLLECTION_COLORS = ['#9a641f', '#5c7a52', '#a2543b', '#4c5e8a', '#7a4a6b', '#5d6b6b'];

  const EXT_KINDS = {
    pdf: 'pdf',
    png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', avif: 'image',
    bmp: 'image', ico: 'image', tif: 'image', tiff: 'image', svg: 'image', heic: 'image', heif: 'image',
    txt: 'text', md: 'text', markdown: 'text', mdx: 'text', json: 'text', jsonc: 'text',
    xml: 'text', yaml: 'text', yml: 'text', toml: 'text', ini: 'text', cfg: 'text', log: 'text',
    html: 'text', htm: 'text', xhtml: 'text', css: 'text', scss: 'text', less: 'text',
    js: 'text', mjs: 'text', cjs: 'text', jsx: 'text', ts: 'text', tsx: 'text',
    py: 'text', rb: 'text', php: 'text', java: 'text', kt: 'text', swift: 'text',
    go: 'text', rs: 'text', c: 'text', h: 'text', cpp: 'text', hpp: 'text', cs: 'text',
    sh: 'text', bash: 'text', zsh: 'text', ps1: 'text', sql: 'text', graphql: 'text',
    vue: 'text', svelte: 'text', r: 'text', lua: 'text', pl: 'text', dart: 'text',
    scala: 'text', env: 'text',
    doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc', pages: 'doc', wpd: 'doc',
    csv: 'sheet', tsv: 'sheet', xls: 'sheet', xlsx: 'sheet', ods: 'sheet', numbers: 'sheet',
    ppt: 'slides', pptx: 'slides', odp: 'slides', key: 'slides',
    epub: 'ebook', mobi: 'ebook', azw: 'ebook', azw3: 'ebook', fb2: 'ebook', cbz: 'ebook', cbr: 'ebook',
    mp3: 'audio', wav: 'audio', ogg: 'audio', oga: 'audio', m4a: 'audio', aac: 'audio',
    flac: 'audio', opus: 'audio', weba: 'audio', mid: 'audio', midi: 'audio',
    mp4: 'video', m4v: 'video', webm: 'video', ogv: 'video', mov: 'video',
    mkv: 'video', avi: 'video', wmv: 'video', flv: 'video',
    zip: 'archive', rar: 'archive', '7z': 'archive', tar: 'archive', gz: 'archive',
    tgz: 'archive', bz2: 'archive', xz: 'archive', zst: 'archive', iso: 'archive', dmg: 'archive'
  };

  const KIND_NAMES = {
    pdf: 'PDF document', image: 'Image', text: 'Text file', doc: 'Document',
    sheet: 'Spreadsheet', slides: 'Presentation', ebook: 'E-book', audio: 'Audio',
    video: 'Video', archive: 'Archive', other: 'File'
  };

  const KIND_NOUNS = {
    pdf: ['PDF', 'PDFs'],
    image: ['image', 'images'],
    text: ['text file', 'text files'],
    doc: ['document', 'documents'],
    sheet: ['spreadsheet', 'spreadsheets'],
    slides: ['presentation', 'presentations'],
    ebook: ['e-book', 'e-books'],
    audio: ['audio file', 'audio files'],
    video: ['video', 'videos'],
    archive: ['archive', 'archives'],
    other: ['file', 'files']
  };

  const PROSE_EXTS = new Set(['txt', 'md', 'markdown', 'mdx', 'log']);

  const state = {
    docs: [],
    collections: [],
    view: 'all',
    type: 'all',
    query: '',
    menuDocId: null,
    menuCollectionId: null,
    readerDocId: null,
    readerUrl: null,
    busy: false,
    color: COLLECTION_COLORS[0],
    expanded: new Set()
  };

  const settings = { theme: 'light', layout: 'grid', sort: 'recent' };
  const els = {};

  /* ------------------------------------------------------------
     Helpers
     ------------------------------------------------------------ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const esc = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const icon = (name) => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';

  function uid() {
    if (window.crypto && typeof crypto.randomUUID === 'function') {
      try { return crypto.randomUUID(); } catch (e) { /* fall through */ }
    }
    return 'd-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return '—';
    if (bytes < 1024) return bytes + ' B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let n = bytes / 1024;
    let i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return (n >= 10 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')) + ' ' + units[i];
  }

  const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const shortDateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
  const formatDate = (ts) => (ts ? dateFmt.format(new Date(ts)) : '—');
  const formatShortDate = (ts) => (ts ? shortDateFmt.format(new Date(ts)) : '—');

  function readBlobText(blob) {
    if (blob && typeof blob.text === 'function') return blob.text();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Could not read file'));
      reader.readAsText(blob);
    });
  }

  function snippetLines(text, ext) {
    let value = String(text || '').replace(/\r\n?/g, '\n');
    if (['html', 'htm', 'xhtml', 'xml', 'svg'].indexOf(ext) !== -1) {
      value = value.replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>');
    }
    if (['md', 'markdown', 'mdx'].indexOf(ext) !== -1) {
      value = value
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^\s{0,3}#{1,6}\s+/gm, '')
        .replace(/^\s{0,3}>\s?/gm, '')
        .replace(/^\s*[-*+]\s+/gm, '')
        .replace(/[*_~]/g, '');
    }
    value = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');

    const lines = [];
    const raw = value.split('\n');
    for (let i = 0; i < raw.length && lines.length < 12; i++) {
      let line = raw[i].replace(/\s+/g, ' ').trim();
      while (line.length > 68 && lines.length < 12) {
        let cut = line.lastIndexOf(' ', 68);
        if (cut < 24) cut = 68;
        lines.push(line.slice(0, cut).trim());
        line = line.slice(cut).trim();
      }
      if (line && lines.length < 12) lines.push(line.length > 68 ? line.slice(0, 67) + '…' : line);
    }
    return lines;
  }

  function titleFromName(name) {
    const raw = String(name || '').trim();
    const base = raw.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
    return base || raw || 'Untitled document';
  }

  function extFromName(name) {
    const match = String(name || '').toLowerCase().match(/\.([a-z0-9]{1,8})$/);
    return match ? match[1] : '';
  }

  function kindFromMime(mime) {
    const type = String(mime || '').toLowerCase();
    if (!type) return 'other';
    if (type === 'application/pdf') return 'pdf';
    if (type.indexOf('image/') === 0) return 'image';
    if (type.indexOf('audio/') === 0) return 'audio';
    if (type.indexOf('video/') === 0) return 'video';
    if (type.indexOf('text/') === 0) return type.indexOf('csv') !== -1 ? 'sheet' : 'text';
    if (/word|wordprocessingml|opendocument\.text|rtf/.test(type)) return 'doc';
    if (/sheet|excel|spreadsheetml|opendocument\.spreadsheet/.test(type)) return 'sheet';
    if (/presentation|powerpoint|opendocument\.presentation/.test(type)) return 'slides';
    if (/epub/.test(type)) return 'ebook';
    if (/json|xml|javascript|ecmascript|markdown|yaml|x-sh|sql/.test(type)) return 'text';
    if (/zip|rar|7z|tar|gzip|x-compressed/.test(type)) return 'archive';
    return 'other';
  }

  function kindFromFile(file, ext) {
    return EXT_KINDS[ext] || kindFromMime(file && file.type);
  }

  function extOf(doc) {
    return (doc && doc.ext) || extFromName(doc && doc.name);
  }

  function kindOf(doc) {
    if (!doc) return 'other';
    if (doc.kind) return doc.kind;
    return EXT_KINDS[extOf(doc)] || kindFromMime(doc.type) || 'other';
  }

  function typeLabel(doc) {
    const ext = extOf(doc);
    const kind = kindOf(doc);
    if (kind === 'pdf') return 'PDF';
    if (ext) return ext.toUpperCase();
    if (doc && doc.type) {
      const sub = String(doc.type).split('/')[1];
      if (sub) return sub.replace(/^x-/, '').split('+')[0].toUpperCase().slice(0, 7);
    }
    return (KIND_NAMES[kind] || 'File').split(' ')[0].toUpperCase();
  }

  function kindName(kind) {
    return KIND_NAMES[kind] || KIND_NAMES.other;
  }

  function kindNoun(kind, plural) {
    const pair = KIND_NOUNS[kind] || KIND_NOUNS.other;
    return plural ? pair[1] : pair[0];
  }

  function describeDoc(doc) {
    const kind = kindOf(doc);
    const ext = extOf(doc).toUpperCase();
    if (kind === 'pdf') {
      return 'PDF' + (doc.numPages ? ' · ' + doc.numPages + ' page' + (doc.numPages === 1 ? '' : 's') : '');
    }
    return (ext ? ext + ' ' : '') + (KIND_NAMES[kind] || 'File').toLowerCase();
  }

  function isTextPreviewable(doc) {
    const kind = kindOf(doc);
    if (kind === 'text') return true;
    if (kind === 'sheet') {
      const ext = extOf(doc);
      return ext === 'csv' || ext === 'tsv';
    }
    return false;
  }

  function canOpenInNewTab(doc) {
    const kind = kindOf(doc);
    if (kind === 'pdf') return true;
    if (kind === 'image') return extOf(doc) !== 'svg';
    return kind === 'audio' || kind === 'video';
  }

  const paletteFor = (doc) => COVER_PALETTES[(doc.colorSeed != null ? doc.colorSeed : hash(doc.title + doc.id)) % COVER_PALETTES.length];
  const collectionOf = (doc) => (doc.collectionId ? state.collections.find((c) => c.id === doc.collectionId) : null);
  const isRecent = (doc) => Date.now() - doc.addedAt < RECENT_DAYS * 864e5;
  const visibleDocs = () => filterAndSort();

  /* ------------------------------------------------------------
     Folder tree (folders can hold documents and other folders)
     ------------------------------------------------------------ */
  const MAX_DEPTH = 6;
  const EXPANDED_KEY = 'folio:expanded';

  const collectionById = (id) => (id ? state.collections.find((c) => c.id === id) || null : null);
  const parentOfCollection = (c) => collectionById(c && c.parentId);
  const byPinThenOrder = (a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || ((a.createdAt || 0) - (b.createdAt || 0));

  /** Direct subfolders. A folder whose parent is missing counts as top level. */
  function childrenOf(parentId) {
    const want = parentId || null;
    return state.collections
      .filter((c) => (parentOfCollection(c) ? c.parentId : null) === want)
      .sort(byPinThenOrder);
  }

  function descendantIds(id) {
    const out = [];
    const seen = new Set([id]);
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop();
      for (const c of state.collections) {
        if (c.parentId === cur && !seen.has(c.id)) { seen.add(c.id); out.push(c.id); stack.push(c.id); }
      }
    }
    return out;
  }

  /** Root → folder, guarded against cycles. */
  function pathTo(id) {
    const path = [];
    const seen = new Set();
    let c = collectionById(id);
    while (c && !seen.has(c.id)) { seen.add(c.id); path.unshift(c); c = parentOfCollection(c); }
    return path;
  }

  const depthOf = (id) => pathTo(id).length;

  function heightOf(id, seen) {
    seen = seen || new Set();
    if (seen.has(id)) return 0;
    seen.add(id);
    const kids = state.collections.filter((c) => c.parentId === id);
    return 1 + (kids.length ? Math.max.apply(null, kids.map((k) => heightOf(k.id, seen))) : 0);
  }

  function flattenTree(skip) {
    const out = [];
    const walk = (parentId, depth) => {
      for (const c of childrenOf(parentId)) {
        if (skip && skip.has(c.id)) continue;
        out.push({ c: c, depth: depth });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }

  function docsInFolder(id, deep) {
    const ids = new Set([id]);
    if (deep) descendantIds(id).forEach((x) => ids.add(x));
    return state.docs.filter((d) => ids.has(d.collectionId));
  }

  const docCountDeep = (id) => docsInFolder(id, true).length;

  function loadExpanded() {
    try { state.expanded = new Set(JSON.parse(localStorage.getItem(EXPANDED_KEY) || '[]')); } catch (e) { /* ignore */ }
  }

  function saveExpanded() {
    try { localStorage.setItem(EXPANDED_KEY, JSON.stringify(Array.from(state.expanded))); } catch (e) { /* ignore */ }
  }

  /**
   * Two devices can move folders into each other at once, which makes a loop.
   * Cut the loop at its member with the smallest id so every device makes the
   * same choice and they converge. Folders that merely hang off a loop keep
   * their place.
   */
  async function repairTree() {
    let fixed = 0;
    for (let guard = 0; guard <= state.collections.length; guard++) {
      let victim = null;
      for (const start of state.collections) {
        const path = [];
        const index = new Map();
        let cur = start;
        while (cur && !index.has(cur.id)) {
          index.set(cur.id, path.length);
          path.push(cur);
          cur = collectionById(cur.parentId);
        }
        if (cur) {
          const loop = path.slice(index.get(cur.id));
          victim = loop.reduce((a, b) => (a.id < b.id ? a : b));
          break;
        }
      }
      if (!victim) break;
      victim.parentId = null;
      touchField(victim, 'parentId');
      try { await dbPut('collections', victim); } catch (e) { /* ignore */ }
      fixed++;
    }
    return fixed;
  }

  /* ------------------------------------------------------------
     Settings
     ------------------------------------------------------------ */
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      if (saved.theme === 'dark' || saved.theme === 'light') settings.theme = saved.theme;
      if (saved.layout === 'grid' || saved.layout === 'list') settings.layout = saved.layout;
      if (['recent', 'title', 'size', 'pages'].includes(saved.sort)) settings.sort = saved.sort;
    } catch (e) { /* ignore */ }
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }

  function applyTheme() {
    document.documentElement.dataset.theme = settings.theme;
    els.themeIcon.innerHTML = icon(settings.theme === 'dark' ? 'sun' : 'moon');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', settings.theme === 'dark' ? '#0e1817' : '#edeee6');
  }

  function applyLayout() {
    els.grid.classList.toggle('is-list', settings.layout === 'list');
    $$('.seg').forEach((btn) => {
      const active = btn.dataset.layout === settings.layout;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  /* ------------------------------------------------------------
     IndexedDB
     ------------------------------------------------------------ */
  const dbCache = {};

  function openDB(name) {
    name = name || dbName;
    if (dbCache[name]) return dbCache[name];
    const p = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB is unavailable')); return; }
      let req;
      try { req = indexedDB.open(name, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('collections')) db.createObjectStore('collections', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Could not open storage'));
      req.onblocked = () => reject(new Error('Storage is blocked by another tab'));
    });
    p.catch(() => { if (dbCache[name] === p) delete dbCache[name]; });
    dbCache[name] = p;
    return p;
  }

  async function deleteDb(name) {
    const open = dbCache[name];
    delete dbCache[name];
    if (open) {
      try { (await open).close(); } catch (e) { /* ignore */ }
    }
    await new Promise((resolve) => {
      let req;
      try { req = indexedDB.deleteDatabase(name); } catch (e) { resolve(); return; }
      req.onsuccess = req.onerror = () => resolve();
      req.onblocked = () => setTimeout(resolve, 1500);
    });
  }

  function dbReqOn(name, storeName, mode, fn) {
    return openDB(name).then((db) => new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction(storeName, mode); } catch (e) { reject(e); return; }
      let req;
      try { req = fn(tx.objectStore(storeName)); } catch (e) { reject(e); return; }
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error || new Error('Storage error'));
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted'));
    }));
  }

  const dbReq = (storeName, mode, fn) => dbReqOn(dbName, storeName, mode, fn);

  const dbGetAll = (store) => dbReq(store, 'readonly', (s) => s.getAll());
  const dbGet = (store, key) => dbReq(store, 'readonly', (s) => s.get(key));
  const dbPut = (store, value) => dbReq(store, 'readwrite', (s) => s.put(value));
  const dbDelete = (store, key) => dbReq(store, 'readwrite', (s) => s.delete(key));

  /* ------------------------------------------------------------
     Boot
     ------------------------------------------------------------ */
  async function init() {
    cacheEls();
    loadSettings();
    loadExpanded();
    applyTheme();
    applyLayout();
    bindEvents();
    els.sortSelect.value = settings.sort;
    els.typeSelect.value = state.type;
    let hasSavedSettings = false;
    try { hasSavedSettings = !!localStorage.getItem(SETTINGS_KEY); } catch (e) { /* ignore */ }
    if (!hasSavedSettings && matchMedia('(prefers-color-scheme: dark)').matches) {
      settings.theme = 'dark';
      applyTheme();
    }

    // Returning signed-in visitors open their own cached library straight away.
    const saved = loadAccount();
    if (saved) {
      sync.account = saved;
      sync.meta = loadMeta(saved.sub);
      dbName = accountDb(saved.sub);
    }

    try {
      await openDB();
      await loadLibrary();
    } catch (err) {
      console.error(err);
      showFatal(err);
      return;
    }

    render();
    updateStorage();
    startSyncTimers();

    if (sync.account) {
      if (Drive() && Drive().hasToken()) runSync();
      else setStatus('paused');
    } else {
      renderAccount();
    }
  }

  function cacheEls() {
    const ids = [
      'sidebar', 'scrim', 'menuBtn', 'search', 'searchClear', 'searchWrap', 'themeBtn', 'themeIcon',
      'addBtn', 'addBtnTop', 'newCollectionBtn', 'collectionList', 'storageText', 'storageBar',
      'typeSelect', 'sortSelect', 'viewTitle', 'viewMeta', 'grid', 'empty', 'fileInput', 'dropOverlay',
      'reader', 'readerTitle', 'readerMeta', 'readerStar', 'readerDownload', 'readerNewTab',
      'readerClose', 'readerFrame', 'readerAlt', 'menu', 'nameDialog', 'nameForm', 'nameTitle', 'nameHelp',
      'nameInput', 'nameConfirm', 'nameCancel', 'colorRow', 'swatchRow', 'confirmDialog',
      'confirmTitle', 'confirmBody', 'confirmOk', 'confirmCancel', 'moveDialog', 'moveList',
      'moveCancel', 'toasts', 'syncChip', 'syncChipIcon', 'syncChipLabel', 'accountOut', 'accountIn',
      'signInBtn', 'signOutBtn', 'accountAvatar', 'accountName', 'accountEmail', 'syncDot', 'syncText',
      'syncAction', 'storageLabel', 'storageNote', 'crumbs', 'folders', 'newFolderBtn', 'newFolderLabel',
      'readerPin', 'moveTitle', 'moveHelp'
    ];
    ids.forEach((id) => { els[id] = document.getElementById(id); });
  }

  function showFatal(err) {
    els.grid.innerHTML = '';
    els.grid.hidden = true;
    els.empty.hidden = false;
    els.empty.className = 'empty';
    els.empty.innerHTML =
      '<h2>Storage is unavailable</h2>' +
      '<p>Folio needs IndexedDB to keep your documents. This usually happens in private windows or when site data is blocked. Open the app in a normal window and reload.</p>' +
      '<div class="empty-actions"><button class="btn btn-ghost" data-act="reload">Reload</button></div>';
    els.viewTitle.textContent = 'Library unavailable';
    els.viewMeta.textContent = err && err.message ? err.message : '';
  }

  /* ------------------------------------------------------------
     Filtering and sorting
     ------------------------------------------------------------ */
  function filterAndSort() {
    let list = state.docs.slice();

    if (state.view === 'favorites') list = list.filter((d) => d.favorite);
    else if (state.view === 'pinned') list = list.filter((d) => d.pinned);
    else if (state.view === 'recent') list = list.filter(isRecent);
    else if (state.view.indexOf('collection:') === 0) {
      // A folder shows its own documents; searching also looks inside its subfolders.
      list = docsInFolder(state.view.slice(11), !!state.query.trim());
    }

    if (state.type !== 'all') list = list.filter((d) => kindOf(d) === state.type);

    const q = state.query.trim().toLowerCase();
    if (q) {
      list = list.filter((d) => {
        const haystack = (d.title || '') + ' ' + (d.name || '') + ' ' + typeLabel(d) + ' ' + kindName(kindOf(d));
        return haystack.toLowerCase().indexOf(q) !== -1;
      });
    }

    switch (settings.sort) {
      case 'title': list.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })); break;
      case 'size': list.sort((a, b) => b.size - a.size); break;
      case 'pages': list.sort((a, b) => (b.numPages || 0) - (a.numPages || 0)); break;
      default: list.sort((a, b) => b.addedAt - a.addedAt);
    }
    // Pinned documents always rise to the top, whatever the sort order.
    return list.filter((d) => d.pinned).concat(list.filter((d) => !d.pinned));
  }

  /* ------------------------------------------------------------
     Rendering
     ------------------------------------------------------------ */
  function render() {
    renderSidebar();
    renderContent();
  }

  function renderSidebar() {
    const counts = {
      all: state.docs.length,
      recent: state.docs.filter(isRecent).length,
      favorites: state.docs.filter((d) => d.favorite).length,
      pinned: state.docs.filter((d) => d.pinned).length
    };

    $$('.nav-item[data-view]').forEach((btn) => {
      const v = btn.dataset.view;
      const active = state.view === v;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
      const count = btn.querySelector('[data-count]');
      if (count) count.textContent = counts[v] != null ? counts[v] : 0;
    });

    // Keep the path to the open folder expanded.
    if (state.view.indexOf('collection:') === 0) {
      pathTo(state.view.slice(11)).slice(0, -1).forEach((c) => state.expanded.add(c.id));
    }

    const rows = [];
    const walk = (parentId, depth) => {
      for (const c of childrenOf(parentId)) {
        const kids = childrenOf(c.id);
        const open = state.expanded.has(c.id);
        const active = state.view === 'collection:' + c.id;
        rows.push('<li class="collection-item" style="--depth:' + depth + '">' +
          (kids.length
            ? '<button class="tree-toggle' + (open ? ' is-open' : '') + '" type="button" data-act="toggle-folder" data-collection-id="' + esc(c.id) + '" aria-expanded="' + open + '" aria-label="' + (open ? 'Collapse ' : 'Expand ') + esc(c.name) + '">' + icon('chevron') + '</button>'
            : '<span class="tree-spacer"></span>') +
          '<button class="nav-item' + (active ? ' is-active' : '') + '" data-collection-id="' + esc(c.id) + '"' + (active ? ' aria-current="page"' : '') + '>' +
            '<span class="dot" style="--dot:' + esc(c.color) + '"></span>' +
            '<span class="nav-text">' + esc(c.name) + '</span>' +
            (c.pinned ? '<svg class="icon pin-mark" aria-label="Pinned" role="img"><use href="#i-pin"/></svg>' : '') +
            '<span class="nav-count">' + docCountDeep(c.id) + '</span>' +
          '</button>' +
          '<button class="icon-btn icon-btn-sm" data-act="collection-menu" data-collection-id="' + esc(c.id) + '" aria-label="Options for ' + esc(c.name) + '">' + icon('dots') + '</button>' +
        '</li>');
        if (kids.length && open) walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    els.collectionList.innerHTML = rows.join('') || '<li class="collections-empty">Group documents into folders, and folders inside folders.</li>';
  }

  function renderCrumbs(coll) {
    if (!coll) { els.crumbs.hidden = true; els.crumbs.innerHTML = ''; return; }
    const path = pathTo(coll.id);
    els.crumbs.hidden = false;
    els.crumbs.innerHTML = '<button class="crumb" type="button" data-view="all">All documents</button>' +
      path.map((c, i) => '<span class="crumb-sep" aria-hidden="true">›</span>' + (i === path.length - 1
        ? '<span class="crumb" aria-current="page">' + esc(c.name) + '</span>'
        : '<button class="crumb" type="button" data-view="collection:' + esc(c.id) + '">' + esc(c.name) + '</button>')).join('');
  }

  function folderTileHTML(c) {
    const docsN = docCountDeep(c.id);
    const subs = childrenOf(c.id).length;
    const bits = [docsN + (docsN === 1 ? ' document' : ' documents')];
    if (subs) bits.push(subs + (subs === 1 ? ' subfolder' : ' subfolders'));
    return '<div class="folder">' +
      '<button class="folder-open" type="button" data-act="open-folder" data-collection-id="' + esc(c.id) + '" aria-label="Open folder ' + esc(c.name) + '">' +
        '<span class="folder-icon" style="--dot:' + esc(c.color) + '">' + icon('folder') + '</span>' +
        '<span class="folder-text"><span class="folder-name">' + esc(c.name) + '</span><span class="folder-sub">' + bits.join(' · ') + '</span></span>' +
      '</button>' +
      '<span class="folder-actions">' +
        '<button class="mini-btn pin' + (c.pinned ? ' is-on' : '') + '" type="button" data-act="pin-folder" data-collection-id="' + esc(c.id) + '" aria-pressed="' + !!c.pinned + '" aria-label="' + (c.pinned ? 'Unpin ' : 'Pin ') + esc(c.name) + '" title="' + (c.pinned ? 'Unpin' : 'Pin to top') + '">' + icon('pin') + '</button>' +
        '<button class="mini-btn" type="button" data-act="collection-menu" data-collection-id="' + esc(c.id) + '" aria-label="Options for ' + esc(c.name) + '">' + icon('dots') + '</button>' +
      '</span>' +
    '</div>';
  }

  function renderFolders(folders) {
    if (!folders.length) { els.folders.hidden = true; els.folders.innerHTML = ''; return; }
    els.folders.hidden = false;
    els.folders.innerHTML = '<h2 class="grid-label">Folders</h2><div class="folder-grid">' + folders.map(folderTileHTML).join('') + '</div>';
  }

  function renderContent() {
    const list = visibleDocs();
    const view = state.view;
    const inFolder = view.indexOf('collection:') === 0;
    const coll = inFolder ? collectionById(view.slice(11)) : null;
    const filtering = !!state.query.trim() || state.type !== 'all';
    const folders = (!filtering && (view === 'all' || inFolder)) ? childrenOf(inFolder ? view.slice(11) : null) : [];
    const totalBytes = list.reduce((sum, d) => sum + (d.size || 0), 0);

    let title = 'All documents';
    let meta;
    if (view === 'recent') title = 'Recently added';
    else if (view === 'favorites') title = 'Favorites';
    else if (view === 'pinned') title = 'Pinned';
    else if (inFolder) title = coll ? coll.name : 'Folder';

    const folderNote = folders.length ? ' · ' + folders.length + (folders.length === 1 ? ' folder' : ' folders') : '';
    if (!list.length) {
      if (state.query) meta = 'No matches';
      else if (state.type !== 'all') meta = 'No ' + kindNoun(state.type, true);
      else meta = folders.length ? folders.length + (folders.length === 1 ? ' folder' : ' folders') : 'No documents';
    } else {
      const noun = state.type === 'all'
        ? (list.length === 1 ? 'document' : 'documents')
        : kindNoun(state.type, list.length !== 1);
      if (view === 'recent') meta = list.length + ' ' + noun + ' added in the last two weeks · ' + formatBytes(totalBytes);
      else if (view === 'favorites') meta = list.length + ' ' + noun + ' starred · ' + formatBytes(totalBytes);
      else if (view === 'pinned') meta = list.length + ' ' + noun + ' pinned · ' + formatBytes(totalBytes);
      else meta = list.length + ' ' + noun + folderNote + ' · ' + formatBytes(totalBytes);
    }

    els.viewTitle.textContent = title;
    els.viewMeta.textContent = meta;
    els.newFolderBtn.hidden = !(view === 'all' || inFolder);
    els.newFolderLabel.textContent = inFolder ? 'New subfolder' : 'New folder';
    renderCrumbs(coll);
    renderFolders(folders);

    if (!list.length) {
      els.grid.innerHTML = '';
      els.grid.hidden = true;
      els.empty.hidden = false;
      els.empty.className = 'empty' + (state.docs.length || folders.length ? ' empty--compact' : '');
      els.empty.innerHTML = emptyHTML();
      return;
    }

    els.empty.hidden = true;
    els.empty.innerHTML = '';
    els.grid.hidden = false;
    els.grid.classList.toggle('is-list', settings.layout === 'list');
    const one = settings.layout === 'list' ? listRowHTML : docCardHTML;
    const pinned = list.filter((d) => d.pinned);
    const rest = list.filter((d) => !d.pinned);
    const label = (text) => '<h2 class="grid-label">' + text + '</h2>';
    els.grid.innerHTML = (view !== 'pinned' && pinned.length && rest.length)
      ? label('Pinned') + pinned.map(one).join('') + label('Documents') + rest.map(one).join('')
      : list.map(one).join('');
  }

  function emptyHTML() {
    const q = state.query.trim();

    if (q) {
      return '<h2>Nothing matches “' + esc(q) + '”</h2>' +
        '<p>Try a different word, or search the file name instead of the title.</p>' +
        '<div class="empty-actions"><button class="btn btn-ghost" data-act="clear-search">Clear search</button></div>';
    }

    if (state.docs.length === 0) {
      return '<div class="empty-art" aria-hidden="true"><span></span><span></span><span></span></div>' +
        '<h2>A quiet home for every document.</h2>' +
        '<p>' + (sync.account
          ? 'Papers, photos, notes, decks, contracts — keep them together. Everything you add is saved to your Google Drive and waits for you on every device.'
          : 'Papers, photos, notes, decks, contracts — keep them together. Without an account they stay in this browser. Sign in with Google to keep them in your own Drive and open them anywhere.') + '</p>' +
        '<div class="dropcard" data-act="choose" role="button" tabindex="0">' +
          icon('upload') +
          '<p><strong>Drop files here</strong> or <span class="link">choose files</span></p>' +
          '<p class="dropcard-note">Any file type · add several at once</p>' +
        '</div>';
    }

    if (state.type !== 'all') {
      const plural = kindNoun(state.type, true);
      return '<h2>No ' + esc(plural) + ' here.</h2>' +
        '<p>Nothing of this type is in the current view. Show every type, or add something new.</p>' +
        '<div class="empty-actions">' +
          '<button class="btn btn-primary" data-act="choose">' + icon('plus') + 'Add files</button>' +
          '<button class="btn btn-ghost" data-act="clear-type">Show all types</button>' +
        '</div>';
    }

    if (state.view === 'pinned') {
      return '<h2>Nothing pinned yet.</h2>' +
        '<p>Pin a document and it stays at the top of every list it appears in.</p>' +
        '<div class="empty-actions"><button class="btn btn-ghost" data-act="show-all">Browse all documents</button></div>';
    }

    if (state.view === 'favorites') {
      return '<h2>No favorites yet.</h2>' +
        '<p>Star a document and it will wait for you here, above the rest.</p>' +
        '<div class="empty-actions"><button class="btn btn-ghost" data-act="show-all">Browse all documents</button></div>';
    }

    if (state.view === 'recent') {
      return '<h2>Nothing new in two weeks.</h2>' +
        '<p>Documents you add will appear here for a fortnight, newest first.</p>' +
        '<div class="empty-actions"><button class="btn btn-ghost" data-act="show-all">Browse all documents</button></div>';
    }

    if (state.view.indexOf('collection:') === 0) {
      const hasSubs = childrenOf(state.view.slice(11)).length > 0;
      return '<h2>' + (hasSubs ? 'No documents directly in this folder.' : 'This folder is empty.') + '</h2>' +
        '<p>' + (hasSubs
          ? 'Open a subfolder above, or add files straight into this one.'
          : 'Add a file here, or move an existing document into it from its menu.') + '</p>' +
        '<div class="empty-actions"><button class="btn btn-primary" data-act="choose">' + icon('plus') + 'Add files</button></div>';
    }

    return '<h2>No documents here.</h2><p>Add a file to get started.</p>' +
      '<div class="empty-actions"><button class="btn btn-primary" data-act="choose">' + icon('plus') + 'Add files</button></div>';
  }

  /* ------------------------------------------------------------
     Card markup
     ------------------------------------------------------------ */
  function coverHTML(doc) {
    const p = paletteFor(doc);
    const kind = kindOf(doc);
    const ext = extOf(doc);
    const coll = collectionOf(doc);

    if (doc.thumb) {
      return '<span class="cover cover--thumb" style="--caccent:' + p.accent + '">' +
        '<img src="' + doc.thumb + '" alt="" loading="lazy" decoding="async" />' +
        '<span class="cover-spine"></span>' +
        '<span class="cover-badge">' + esc(doc.numPages ? doc.numPages + ' pp' : typeLabel(doc)) + '</span>' +
      '</span>';
    }

    if (doc.snippet && doc.snippet.length) {
      return '<span class="cover cover--snippet" style="--caccent:' + p.accent + '">' +
        '<span class="cover-inner">' +
          '<span class="cover-top"><span class="cover-chip"></span><span>Excerpt · ' + esc(typeLabel(doc)) + '</span></span>' +
          '<span class="cover-snippet">' +
            doc.snippet.slice(0, 12).map((line) => '<span class="snip-line">' + esc(line) + '</span>').join('') +
            '<span class="snip-end"></span>' +
          '</span>' +
          '<span class="cover-foot">' +
            '<span>' + esc(coll ? coll.name : kindName(kind)) + '</span>' +
            '<span>' + esc(typeLabel(doc)) + '</span>' +
          '</span>' +
        '</span>' +
      '</span>';
    }

    const num = String(((doc.colorSeed != null ? doc.colorSeed : hash(doc.title)) % 900) + 100);
    return '<span class="cover" style="--cbg:' + p.bg + ';--cink:' + p.ink + ';--cline:' + p.line + ';--caccent:' + p.accent + '">' +
      '<span class="cover-inner">' +
        '<span class="cover-top"><span class="cover-chip"></span><span>No. ' + num + '</span></span>' +
        '<span class="cover-title">' + esc(doc.title) + '</span>' +
        '<span class="cover-foot">' +
          '<span>' + esc(coll ? coll.name : kindName(kind)) + '</span>' +
          '<span>' + esc(doc.numPages ? doc.numPages + ' pp' : typeLabel(doc)) + '</span>' +
        '</span>' +
      '</span>' +
    '</span>';
  }

  function miniCoverHTML(doc) {
    const p = paletteFor(doc);
    if (doc.thumb) {
      return '<span class="cover cover--thumb cover--mini" style="--caccent:' + p.accent + '">' +
        '<img src="' + doc.thumb + '" alt="" loading="lazy" decoding="async" />' +
        '<span class="cover-spine"></span>' +
      '</span>';
    }
    if (doc.snippet && doc.snippet.length) {
      let lines = '';
      const count = Math.min(5, Math.max(3, doc.snippet.length));
      for (let i = 0; i < count; i++) lines += '<i></i>';
      return '<span class="cover cover--mini cover--snippet" style="--caccent:' + p.accent + '">' +
        '<span class="cover-inner"><span class="mini-lines">' + lines + '</span></span>' +
      '</span>';
    }
    return '<span class="cover cover--mini" style="--cbg:' + p.bg + ';--cink:' + p.ink + ';--cline:' + p.line + ';--caccent:' + p.accent + '">' +
      '<span class="cover-inner"><span class="cover-chip"></span></span>' +
    '</span>';
  }

  function metaHTML(doc, withDate) {
    const coll = collectionOf(doc);
    const bits = [];
    if (coll) bits.push('<span class="dot" style="--dot:' + esc(coll.color) + '"></span><span>' + esc(coll.name) + '</span>');
    if (doc.numPages) bits.push('<span>' + doc.numPages + ' pp</span>');
    else bits.push('<span>' + esc(typeLabel(doc)) + '</span>');
    bits.push('<span>' + formatBytes(doc.size) + '</span>');
    if (withDate) bits.push('<span>' + formatShortDate(doc.addedAt) + '</span>');
    return bits.join('<span class="meta-sep">·</span>');
  }

  function actionsHTML(doc) {
    return '<div class="doc-actions">' +
      '<button class="mini-btn pin' + (doc.pinned ? ' is-on' : '') + '" data-act="pin" aria-pressed="' + !!doc.pinned + '" aria-label="' + (doc.pinned ? 'Unpin' : 'Pin to top') + '" title="' + (doc.pinned ? 'Unpin' : 'Pin to top') + '">' + icon('pin') + '</button>' +
      '<button class="mini-btn star' + (doc.favorite ? ' is-on' : '') + '" data-act="star" aria-pressed="' + !!doc.favorite + '" aria-label="' + (doc.favorite ? 'Remove from favorites' : 'Add to favorites') + '" title="Favorite">' + icon('star') + '</button>' +
      '<button class="mini-btn" data-act="menu" aria-label="More actions" title="More">' + icon('dots') + '</button>' +
    '</div>';
  }

  function docCardHTML(doc) {
    return '<article class="doc" data-doc-id="' + esc(doc.id) + '">' +
      '<button class="cover-btn" data-act="open" aria-label="Open ' + esc(doc.title) + '">' + coverHTML(doc) + '</button>' +
      '<div class="doc-row">' +
        '<div class="doc-text">' +
          '<h3 class="doc-title">' + esc(doc.title) + '</h3>' +
          '<p class="doc-meta">' + metaHTML(doc, false) + '</p>' +
        '</div>' +
        actionsHTML(doc) +
      '</div>' +
    '</article>';
  }

  function listRowHTML(doc) {
    return '<div class="list-row" data-doc-id="' + esc(doc.id) + '">' +
      '<button class="list-open" data-act="open" aria-label="Open ' + esc(doc.title) + '">' +
        '<span class="list-cover">' + miniCoverHTML(doc) + '</span>' +
        '<span class="list-main">' +
          '<span class="list-title">' + esc(doc.title) + '</span>' +
          '<span class="list-sub">' + metaHTML(doc, false) + '</span>' +
        '</span>' +
      '</button>' +
      '<span class="list-kind">' + esc(doc.numPages ? doc.numPages + ' pp' : typeLabel(doc)) + '</span>' +
      '<span class="list-date">' + formatShortDate(doc.addedAt) + '</span>' +
      '<span class="list-actions">' + actionsHTML(doc) + '</span>' +
    '</div>';
  }

  /* ------------------------------------------------------------
     Views
     ------------------------------------------------------------ */
  function setView(view) {
    state.view = view;
    render();
    window.scrollTo({ top: 0, behavior: 'auto' });
    closeSidebar();
  }

  function openSidebar() {
    els.sidebar.classList.add('is-open');
    els.scrim.hidden = false;
  }

  function closeSidebar() {
    els.sidebar.classList.remove('is-open');
    els.scrim.hidden = true;
  }

  /* ------------------------------------------------------------
     Reader
     ------------------------------------------------------------ */
  function metaText(doc) {
    return [describeDoc(doc), formatBytes(doc.size), 'Added ' + formatDate(doc.addedAt)].join(' · ');
  }

  function resetReaderBody() {
    els.readerFrame.src = 'about:blank';
    els.readerFrame.hidden = false;
    els.readerAlt.hidden = true;
    els.readerAlt.innerHTML = '';
  }

  function readerUnsupported(doc, message) {
    els.readerAlt.innerHTML = '<div class="reader-unsupported-wrap"><div class="reader-unsupported">' +
      '<span class="reader-unsupported-mark">' + esc(typeLabel(doc)) + '</span>' +
      '<h3>' + esc(kindName(kindOf(doc))) + '</h3>' +
      '<p>' + esc(message || 'This file type can’t be previewed in the browser. Download it to open it in its native app.') + '</p>' +
      '<button class="btn btn-primary" data-reader-download>' + icon('download') + 'Download file</button>' +
    '</div></div>';
    els.readerAlt.hidden = false;
    const btn = els.readerAlt.querySelector('[data-reader-download]');
    if (btn) btn.addEventListener('click', () => downloadDoc(doc.id));
  }

  async function readerText(doc, blob) {
    const limit = 200000;
    const slice = blob.size > limit ? blob.slice(0, limit) : blob;
    const text = await readBlobText(slice);
    const code = !PROSE_EXTS.has(extOf(doc));
    const note = blob.size > limit ? '<p class="reader-note">Preview limited to the first 200,000 characters.</p>' : '';
    els.readerAlt.innerHTML = '<div class="reader-paper' + (code ? ' reader-paper--code' : '') + '">' +
      '<div class="reader-paper-head"><span>Preview</span><span>' + esc(typeLabel(doc)) + '</span></div>' +
      '<pre>' + esc(text) + '</pre>' + note +
    '</div>';
    els.readerAlt.hidden = false;
  }

  function readerImage(doc, url) {
    els.readerAlt.innerHTML = '<div class="reader-image-wrap"><img class="reader-image" alt="' + esc(doc.title) + '" src="' + esc(url) + '" /></div>';
    els.readerAlt.hidden = false;
    const img = els.readerAlt.querySelector('img');
    if (img) {
      img.onerror = () => readerUnsupported(doc, 'This image could not be displayed in your browser. Download it to view it in another app.');
    }
  }

  function readerAudio(doc, url) {
    els.readerAlt.innerHTML = '<div class="reader-media-wrap"><div class="reader-media">' +
      '<span class="reader-media-mark">' + esc(typeLabel(doc)) + '</span>' +
      '<h3>' + esc(doc.title) + '</h3>' +
      '<p>' + esc(describeDoc(doc)) + ' · ' + formatBytes(doc.size) + '</p>' +
      '<audio controls preload="metadata" src="' + esc(url) + '"></audio>' +
    '</div></div>';
    els.readerAlt.hidden = false;
    const audio = els.readerAlt.querySelector('audio');
    if (audio) {
      audio.onerror = () => readerUnsupported(doc, 'This audio format could not be played in your browser. Download it to open it in another app.');
    }
  }

  function readerVideo(doc, url) {
    els.readerAlt.innerHTML = '<div class="reader-video-wrap"><video class="reader-video" controls playsinline preload="metadata" src="' + esc(url) + '"></video></div>';
    els.readerAlt.hidden = false;
    const video = els.readerAlt.querySelector('video');
    if (video) {
      video.onerror = () => readerUnsupported(doc, 'This video format could not be played in your browser. Download it to open it in another app.');
    }
  }

  async function openDoc(id) {
    const doc = state.docs.find((d) => d.id === id);
    if (!doc) return;

    const blob = await getFileBlob(doc);
    if (!blob) return;

    if (state.readerUrl) URL.revokeObjectURL(state.readerUrl);
    resetReaderBody();
    state.readerUrl = URL.createObjectURL(blob);
    state.readerDocId = id;

    const kind = kindOf(doc);
    els.readerTitle.textContent = doc.title;
    els.readerMeta.textContent = metaText(doc);
    els.readerNewTab.href = state.readerUrl;
    els.readerNewTab.hidden = !canOpenInNewTab(doc);
    els.readerStar.classList.toggle('is-on', !!doc.favorite);
    els.readerStar.setAttribute('aria-pressed', String(!!doc.favorite));
    els.readerStar.setAttribute('aria-label', doc.favorite ? 'Remove from favorites' : 'Add to favorites');
    setReaderPin(doc);

    if (kind === 'pdf') {
      els.readerFrame.src = state.readerUrl + '#view=FitH';
    } else if (kind === 'image') {
      els.readerFrame.hidden = true;
      readerImage(doc, state.readerUrl);
    } else if (isTextPreviewable(doc)) {
      els.readerFrame.hidden = true;
      try {
        await readerText(doc, blob);
      } catch (err) {
        console.warn('Could not read ' + doc.name, err);
        readerUnsupported(doc, 'This file could not be read as text. Download it to open it in its native app.');
      }
    } else if (kind === 'audio') {
      els.readerFrame.hidden = true;
      readerAudio(doc, state.readerUrl);
    } else if (kind === 'video') {
      els.readerFrame.hidden = true;
      readerVideo(doc, state.readerUrl);
    } else {
      els.readerFrame.hidden = true;
      readerUnsupported(doc);
    }

    els.reader.hidden = false;
    document.body.style.overflow = 'hidden';
    const app = document.querySelector('.app');
    if (app) app.inert = true;
    els.readerClose.focus();

    doc.lastOpenedAt = Date.now();
    dbPut('docs', doc).catch(() => {});
  }

  function closeReader() {
    if (!state.readerDocId && els.reader.hidden) return;
    els.reader.hidden = true;
    resetReaderBody();
    els.readerNewTab.hidden = false;
    if (state.readerUrl) {
      URL.revokeObjectURL(state.readerUrl);
      state.readerUrl = null;
    }
    state.readerDocId = null;
    document.body.style.overflow = '';
    const app = document.querySelector('.app');
    if (app) app.inert = false;
  }

  async function toggleFavorite(id) {
    const doc = state.docs.find((d) => d.id === id);
    if (!doc) return;
    doc.favorite = !doc.favorite;
    touchField(doc, 'favorite');
    try {
      await dbPut('docs', doc);
      queueSync();
    } catch (e) {
      toast('Could not save that change.', 'warn');
    }
    closeMenu();
    render();
    if (state.readerDocId === id) {
      els.readerStar.classList.toggle('is-on', !!doc.favorite);
      els.readerStar.setAttribute('aria-pressed', String(!!doc.favorite));
      els.readerStar.setAttribute('aria-label', doc.favorite ? 'Remove from favorites' : 'Add to favorites');
    }
    toast(doc.favorite ? 'Added to favorites' : 'Removed from favorites');
  }

  function setReaderPin(doc) {
    els.readerPin.classList.toggle('is-on', !!doc.pinned);
    els.readerPin.setAttribute('aria-pressed', String(!!doc.pinned));
    els.readerPin.setAttribute('aria-label', doc.pinned ? 'Unpin' : 'Pin to top');
    els.readerPin.title = doc.pinned ? 'Unpin' : 'Pin to top';
  }

  async function togglePin(id) {
    const doc = state.docs.find((d) => d.id === id);
    if (!doc) return;
    doc.pinned = !doc.pinned;
    touchField(doc, 'pinned');
    try {
      await dbPut('docs', doc);
      queueSync();
    } catch (e) {
      toast('Could not save that change.', 'warn');
    }
    closeMenu();
    render();
    if (state.readerDocId === id) setReaderPin(doc);
    toast(doc.pinned ? 'Pinned to the top' : 'Unpinned');
  }

  /* ------------------------------------------------------------
     Document actions
     ------------------------------------------------------------ */
  async function renameDoc(id) {
    const doc = state.docs.find((d) => d.id === id);
    if (!doc) return;
    const name = await askName({
      title: 'Rename document',
      help: 'This changes the title in your library. The file itself is untouched.',
      value: doc.title,
      confirmText: 'Save'
    });
    if (!name || name === doc.title) return;
    doc.title = name;
    touchField(doc, 'title');
    try {
      await dbPut('docs', doc);
    } catch (e) {
      toast('Could not rename that document.', 'warn');
      return;
    }
    queueSync();
    render();
    if (state.readerDocId === id) els.readerTitle.textContent = doc.title;
    toast('Document renamed');
  }

  async function moveDoc(id) {
    const doc = state.docs.find((d) => d.id === id);
    if (!doc) return;
    const choice = await chooseCollection(doc.collectionId || null);
    if (choice === undefined) return;
    doc.collectionId = choice;
    touchField(doc, 'collectionId');
    try {
      await dbPut('docs', doc);
    } catch (e) {
      toast('Could not move that document.', 'warn');
      return;
    }
    queueSync();
    render();
    const coll = choice ? state.collections.find((c) => c.id === choice) : null;
    toast(coll ? 'Moved to ' + coll.name : 'Removed from folder');
  }

  async function deleteDoc(id) {
    const doc = state.docs.find((d) => d.id === id);
    if (!doc) return;
    const ok = await askConfirm({
      title: 'Delete this document?',
      body: sync.account
        ? '“' + doc.title + '” will be removed from your library on every device. A copy stays in your Google Drive bin for a while.'
        : '“' + doc.title + '” will be removed from this browser for good. This cannot be undone.',
      confirmText: 'Delete'
    });
    if (!ok) return;
    try {
      await Promise.all([dbDelete('docs', id), dbDelete('files', id)]);
    } catch (e) {
      toast('Could not delete that document.', 'warn');
      return;
    }
    if (state.readerDocId === id) closeReader();
    state.docs = state.docs.filter((d) => d.id !== id);
    recordTombstone('d', doc);
    queueSync();
    render();
    updateStorage();
    toast('Document deleted');
  }

  async function downloadDoc(id) {
    const doc = state.docs.find((d) => d.id === id);
    if (!doc) return;
    const blob = await getFileBlob(doc);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.name || doc.title;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Download started');
  }

  /* ------------------------------------------------------------
     Menus
     ------------------------------------------------------------ */
  function menuItem(act, label, ic, danger) {
    return '<button class="menu-item' + (danger ? ' is-danger' : '') + '" role="menuitem" data-act="' + act + '">' +
      icon(ic) + '<span>' + esc(label) + '</span>' +
    '</button>';
  }

  function openDocMenu(id, anchor) {
    const doc = state.docs.find((d) => d.id === id);
    if (!doc) return;
    state.menuDocId = id;
    state.menuCollectionId = null;
    els.menu.innerHTML =
      menuItem('open', 'Open', 'file') +
      menuItem('rename', 'Rename', 'pencil') +
      menuItem('move', doc.collectionId ? 'Change folder' : 'Move to folder', 'folder') +
      '<div class="menu-sep"></div>' +
      menuItem('download', 'Download', 'download') +
      menuItem('pin', doc.pinned ? 'Unpin' : 'Pin to top', 'pin') +
      menuItem('favorite', doc.favorite ? 'Remove from favorites' : 'Add to favorites', 'star') +
      '<div class="menu-sep"></div>' +
      menuItem('delete', 'Delete', 'trash', true);
    showMenuAt(anchor);
  }

  function openCollectionMenu(id, anchor) {
    const coll = state.collections.find((c) => c.id === id);
    if (!coll) return;
    state.menuCollectionId = id;
    state.menuDocId = null;
    els.menu.innerHTML =
      menuItem('new-subfolder', 'New subfolder', 'folder-plus') +
      menuItem('rename-collection', 'Rename folder', 'pencil') +
      menuItem('move-collection', 'Move to…', 'folder') +
      menuItem('pin-collection', coll.pinned ? 'Unpin folder' : 'Pin folder to top', 'pin') +
      '<div class="menu-sep"></div>' +
      menuItem('delete-collection', 'Delete folder', 'trash', true);
    showMenuAt(anchor);
  }

  function showMenuAt(anchor) {
    els.menu.hidden = false;
    const r = anchor.getBoundingClientRect();
    const mw = els.menu.offsetWidth;
    const mh = els.menu.offsetHeight;
    let left = Math.min(r.right - mw, window.innerWidth - mw - 12);
    left = Math.max(12, left);
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - 12) top = Math.max(12, r.top - mh - 6);
    els.menu.style.left = left + 'px';
    els.menu.style.top = top + 'px';
    const first = els.menu.querySelector('button');
    if (first) first.focus();
  }

  function closeMenu() {
    els.menu.hidden = true;
    els.menu.innerHTML = '';
    state.menuDocId = null;
    state.menuCollectionId = null;
  }

  /* ------------------------------------------------------------
     Dialogs
     ------------------------------------------------------------ */
  function askName(opts) {
    return new Promise((resolve) => {
      state.color = COLLECTION_COLORS[0];
      els.nameTitle.textContent = opts.title;
      els.nameHelp.textContent = opts.help || '';
      els.nameHelp.hidden = !opts.help;
      els.nameInput.value = opts.value || '';
      els.nameConfirm.textContent = opts.confirmText || 'Save';
      els.colorRow.hidden = !opts.colors;

      if (opts.colors) {
        els.swatchRow.innerHTML = COLLECTION_COLORS.map((c) =>
          '<button type="button" class="swatch" style="--sw:' + c + '" data-color="' + c + '" aria-label="Use this color" aria-pressed="' + (c === state.color) + '"></button>'
        ).join('');
      }

      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        if (els.nameDialog.open) els.nameDialog.close();
        resolve(value);
      };

      els.nameForm.onsubmit = (e) => {
        e.preventDefault();
        const value = els.nameInput.value.trim();
        if (!value) { els.nameInput.focus(); return; }
        finish(value);
      };
      els.nameCancel.onclick = () => finish(null);
      els.nameDialog.oncancel = (e) => { e.preventDefault(); finish(null); };

      els.nameDialog.showModal();
      setTimeout(() => { els.nameInput.focus(); els.nameInput.select(); }, 40);
    });
  }

  function askConfirm(opts) {
    return new Promise((resolve) => {
      els.confirmTitle.textContent = opts.title;
      els.confirmBody.textContent = opts.body;
      els.confirmOk.textContent = opts.confirmText || 'Delete';

      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        if (els.confirmDialog.open) els.confirmDialog.close();
        resolve(value);
      };

      els.confirmOk.onclick = () => finish(true);
      els.confirmCancel.onclick = () => finish(false);
      els.confirmDialog.oncancel = (e) => { e.preventDefault(); finish(false); };

      els.confirmDialog.showModal();
      setTimeout(() => els.confirmCancel.focus(), 40);
    });
  }

  /**
   * Pick a folder from the tree. Resolves to a folder id, null (top level / none),
   * or undefined when cancelled.
   */
  function chooseCollection(currentId, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      els.moveTitle.textContent = opts.title || 'Move to folder';
      els.moveHelp.textContent = opts.help || 'Choose where this document belongs.';
      const rows = [{ c: { id: null, name: opts.noneLabel || 'No folder', color: '#8f9a93' }, depth: 0 }]
        .concat(flattenTree(opts.skip));
      els.moveList.innerHTML = rows.map((row) => {
        const c = row.c;
        const isCurrent = (c.id || null) === (currentId || null);
        const blocked = opts.maxDepth != null && c.id && row.depth + 1 > opts.maxDepth;
        return '<button type="button" class="move-item' + (isCurrent ? ' is-current' : '') + '" data-move="' + esc(c.id || '') + '"' +
          ' style="padding-left:' + (10 + row.depth * 16) + 'px"' + (blocked ? ' disabled title="Too deeply nested"' : '') + '>' +
          '<span class="dot" style="--dot:' + esc(c.color) + '"></span>' +
          '<span>' + esc(c.name) + '</span>' +
          (isCurrent ? '<span class="check">' + icon('check') + '</span>' : '') +
        '</button>';
      }).join('');

      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        if (els.moveDialog.open) els.moveDialog.close();
        resolve(value);
      };

      els.moveList.onclick = (e) => {
        const btn = e.target.closest('[data-move]');
        if (!btn || btn.disabled) return;
        finish(btn.dataset.move || null);
      };
      els.moveCancel.onclick = () => finish(undefined);
      els.moveDialog.oncancel = (e) => { e.preventDefault(); finish(undefined); };

      els.moveDialog.showModal();
      setTimeout(() => {
        const current = els.moveList.querySelector('.is-current') || els.moveList.querySelector('button:not([disabled])');
        if (current) current.focus();
      }, 40);
    });
  }

  /* ------------------------------------------------------------
     Folders
     ------------------------------------------------------------ */
  async function createCollection(name, color, parentId) {
    const coll = {
      id: uid(), name: name, color: color, parentId: parentId || null, pinned: false,
      createdAt: Date.now(), updatedAt: Date.now(), ft: {}
    };
    state.collections.push(coll);
    try {
      await dbPut('collections', coll);
    } catch (e) {
      state.collections.pop();
      return null;
    }
    if (parentId) { state.expanded.add(parentId); saveExpanded(); }
    queueSync();
    return coll;
  }

  async function newCollection(parentId) {
    parentId = typeof parentId === 'string' ? parentId : null; // click handlers pass an Event
    const parent = collectionById(parentId);
    if (parent && depthOf(parent.id) >= MAX_DEPTH) {
      toast('Folders can be nested up to ' + MAX_DEPTH + ' levels deep.', 'warn');
      return;
    }
    const name = await askName({
      title: parent ? 'New subfolder' : 'New folder',
      help: parent ? 'It will live inside “' + parent.name + '”.' : 'Group documents by course, project, or client.',
      value: '',
      confirmText: 'Create',
      colors: !parent
    });
    if (!name) return;
    const coll = await createCollection(name, parent ? parent.color : state.color, parentId);
    if (!coll) { toast('Could not create that folder.', 'warn'); return; }
    render();
    toast(parent ? 'Subfolder created' : 'Folder created');
  }

  async function renameCollection(id) {
    const coll = collectionById(id);
    if (!coll) return;
    const name = await askName({
      title: 'Rename folder',
      value: coll.name,
      confirmText: 'Save'
    });
    if (!name || name === coll.name) return;
    coll.name = name;
    touchField(coll, 'name');
    try {
      await dbPut('collections', coll);
    } catch (e) {
      toast('Could not rename that folder.', 'warn');
      return;
    }
    queueSync();
    render();
    toast('Folder renamed');
  }

  /** Move a folder (and everything in it) under another folder, or to the top level. */
  async function moveCollectionTo(id, parentId) {
    const coll = collectionById(id);
    if (!coll) return false;
    parentId = parentId || null;
    if ((coll.parentId || null) === parentId) return true;
    if (parentId && (parentId === id || descendantIds(id).indexOf(parentId) !== -1)) return false;
    if (parentId && depthOf(parentId) + heightOf(id) > MAX_DEPTH) return false;
    const before = coll.parentId;
    coll.parentId = parentId;
    touchField(coll, 'parentId');
    try {
      await dbPut('collections', coll);
    } catch (e) {
      coll.parentId = before;
      return false;
    }
    if (parentId) { state.expanded.add(parentId); saveExpanded(); }
    queueSync();
    return true;
  }

  async function moveCollection(id) {
    const coll = collectionById(id);
    if (!coll) return;
    const skip = new Set([id].concat(descendantIds(id)));
    const choice = await chooseCollection(coll.parentId || null, {
      title: 'Move “' + coll.name + '”',
      help: 'Choose the folder it should live in.',
      noneLabel: 'Top level',
      skip: skip,
      maxDepth: MAX_DEPTH - heightOf(id)
    });
    if (choice === undefined) return;
    if (!(await moveCollectionTo(id, choice))) {
      toast('That folder can’t be moved there.', 'warn');
      return;
    }
    render();
    const target = collectionById(choice);
    toast(target ? 'Moved into ' + target.name : 'Moved to the top level');
  }

  async function togglePinCollection(id) {
    const coll = collectionById(id);
    if (!coll) return;
    coll.pinned = !coll.pinned;
    touchField(coll, 'pinned');
    try {
      await dbPut('collections', coll);
      queueSync();
    } catch (e) {
      toast('Could not save that change.', 'warn');
    }
    closeMenu();
    render();
    toast(coll.pinned ? 'Folder pinned to the top' : 'Folder unpinned');
  }

  async function deleteCollection(id) {
    const coll = collectionById(id);
    if (!coll) return;
    const parent = parentOfCollection(coll);
    const target = parent ? parent.id : null;
    const subs = state.collections.filter((c) => c.parentId === id);
    const docs = state.docs.filter((d) => d.collectionId === id);
    const where = parent ? '“' + parent.name + '”' : 'the top level';
    const bits = [];
    if (docs.length) bits.push(docs.length + ' document' + (docs.length === 1 ? '' : 's'));
    if (subs.length) bits.push(subs.length + ' subfolder' + (subs.length === 1 ? '' : 's'));
    const ok = await askConfirm({
      title: 'Delete this folder?',
      body: bits.length
        ? 'The ' + bits.join(' and ') + ' inside will move to ' + where + '. Nothing else is deleted.'
        : 'The folder will be removed. Your documents are untouched.',
      confirmText: 'Delete folder'
    });
    if (!ok) return;
    try {
      await dbDelete('collections', id);
    } catch (e) {
      toast('Could not delete that folder.', 'warn');
      return;
    }
    state.collections = state.collections.filter((c) => c.id !== id);
    state.expanded.delete(id);
    recordTombstone('c', coll);
    for (const child of subs) {
      child.parentId = target;
      touchField(child, 'parentId');
      try { await dbPut('collections', child); } catch (e) { /* best effort */ }
    }
    for (const doc of docs) {
      doc.collectionId = target;
      touchField(doc, 'collectionId');
      try { await dbPut('docs', doc); } catch (e) { /* best effort */ }
    }
    queueSync();
    if (state.view === 'collection:' + id) state.view = target ? 'collection:' + target : 'all';
    render();
    toast('Folder deleted');
  }

  /* ------------------------------------------------------------
     Previews
     ------------------------------------------------------------ */
  let pdfjsPromise = null;

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfjsPromise) return pdfjsPromise;

    pdfjsPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };

      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      script.async = true;
      script.onload = async () => {
        const lib = window.pdfjsLib;
        const workerUrl = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        if (lib) {
          try {
            lib.GlobalWorkerOptions.workerSrc = workerUrl;
            const controller = new AbortController();
            const abort = setTimeout(() => controller.abort(), 5000);
            const response = await fetch(workerUrl, { signal: controller.signal, mode: 'cors' });
            clearTimeout(abort);
            if (!response.ok) throw new Error('Worker request failed');
            const code = await response.text();
            lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(
              new Blob([code], { type: 'application/javascript' })
            );
          } catch (e) {
            /* keep the CDN worker URL; the preview will simply time out if it is blocked */
          }
        }
        finish(lib || null);
      };
      script.onerror = () => finish(null);
      document.head.appendChild(script);
      setTimeout(() => finish(window.pdfjsLib || null), 9000);
    });

    return pdfjsPromise;
  }

  async function makePdfThumb(file) {
    const lib = await loadPdfJs();
    if (!lib) return {};
    let pdf = null;
    let timer = null;
    try {
      const work = (async () => {
        const buffer = await file.arrayBuffer();
        pdf = await lib.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false }).promise;
        const page = await pdf.getPage(1);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(2, 480 / base.width);
        const viewport = page.getViewport({ scale: scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: viewport }).promise;

        return { numPages: pdf.numPages, thumb: canvas.toDataURL('image/jpeg', 0.78) };
      })();

      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), 10000);
      });
      const result = await Promise.race([work, timeout]);
      if (!result) {
        work.catch(() => {});
        console.warn('Timed out rendering a preview for ' + file.name);
        return {};
      }
      return result;
    } catch (err) {
      console.warn('Could not render a preview for ' + file.name, err);
      return {};
    } finally {
      if (timer) clearTimeout(timer);
      if (pdf) {
        try {
          const destroying = pdf.destroy();
          if (destroying && destroying.catch) destroying.catch(() => {});
        } catch (e) { /* ignore */ }
      }
    }
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      let timer = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        URL.revokeObjectURL(url);
      };
      timer = setTimeout(() => {
        cleanup();
        reject(new Error('Timed out decoding image'));
      }, 10000);
      img.onload = () => { cleanup(); resolve(img); };
      img.onerror = () => { cleanup(); reject(new Error('Could not decode image')); };
      img.src = url;
    });
  }

  async function makeImageThumb(file) {
    let source = null;
    let fromBitmap = false;
    try {
      if (window.createImageBitmap) {
        try {
          source = await createImageBitmap(file, { imageOrientation: 'from-image' });
          fromBitmap = true;
        } catch (e) {
          source = null;
        }
      }
      if (!source) source = await loadImage(file);

      const sw = source.width || source.naturalWidth || 0;
      const sh = source.height || source.naturalHeight || 0;
      if (!sw || !sh) return {};

      const width = 420;
      const height = 560;
      const target = width / height;
      let cw = sw;
      let ch = sh;
      let cx = 0;
      let cy = 0;
      if (sw / sh > target) {
        cw = sh * target;
        cx = (sw - cw) / 2;
      } else {
        ch = sw / target;
        cy = 0;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, cx, cy, cw, ch, 0, 0, width, height);

      return { thumb: canvas.toDataURL('image/jpeg', 0.8) };
    } catch (err) {
      console.warn('Could not render a preview for ' + file.name, err);
      return {};
    } finally {
      if (fromBitmap && source && source.close) {
        try { source.close(); } catch (e) { /* ignore */ }
      }
    }
  }

  async function makeTextSnippet(file, doc) {
    try {
      const text = await readBlobText(file.slice(0, 24000));
      const lines = snippetLines(text, extOf(doc));
      return lines.length ? { snippet: lines } : {};
    } catch (err) {
      console.warn('Could not read ' + file.name, err);
      return {};
    }
  }

  async function makePreview(file, doc) {
    const kind = kindOf(doc);
    if (kind === 'pdf') return makePdfThumb(file);
    if (kind === 'image') return makeImageThumb(file);
    if (isTextPreviewable(doc)) return makeTextSnippet(file, doc);
    return {};
  }

  function queuePreview(file, doc) {
    makePreview(file, doc).then(async (info) => {
      if (!state.docs.some((d) => d.id === doc.id)) return;
      if (info.numPages) doc.numPages = info.numPages;
      if (info.thumb) doc.thumb = info.thumb;
      if (info.snippet) doc.snippet = info.snippet;
      if (info.numPages || info.thumb || info.snippet) {
        if (info.thumb) doc.coverDirty = true;
        touch(doc);
        try { await dbPut('docs', doc); } catch (e) { /* keep the document without a preview */ }
        render();
        queueSync(2000);
      }
    }).catch((err) => {
      console.warn('Could not build a preview for ' + file.name, err);
    });
  }

  /* ------------------------------------------------------------
     Adding files
     ------------------------------------------------------------ */
  async function addFiles(fileList) {
    if (state.busy) {
      toast('Still adding the previous files. One moment.', 'warn');
      return;
    }

    const incoming = Array.from(fileList || []);
    const empty = incoming.filter((f) => !f || !f.size).length;
    const files = incoming.filter((f) => f && f.size > 0);

    if (empty) toast(empty + ' empty file' + (empty === 1 ? '' : 's') + ' skipped', 'warn');
    if (!files.length) return;

    const duplicates = [];
    const fresh = files.filter((f) => {
      const exists = state.docs.some((d) => d.name === f.name && d.size === f.size);
      if (exists) duplicates.push(f.name);
      return !exists;
    });

    if (duplicates.length) {
      toast(
        duplicates.length === 1
          ? '“' + duplicates[0] + '” is already in your library'
          : duplicates.length + ' files are already in your library',
        'warn',
        5000
      );
    }
    if (!fresh.length) return;

    requestPersistence();

    const targetCollection = state.view.indexOf('collection:') === 0 ? state.view.slice(11) : null;
    state.busy = true;
    setBusy(0, fresh.length);
    let added = 0;

    try {
      for (let i = 0; i < fresh.length; i++) {
        const file = fresh[i];
        setBusy(i, fresh.length);

        const id = uid();
        const ext = extFromName(file.name);
        const doc = {
          id: id,
          name: file.name,
          title: titleFromName(file.name),
          size: file.size,
          type: file.type || '',
          ext: ext,
          kind: kindFromFile(file, ext),
          addedAt: Date.now(),
          updatedAt: Date.now(),
          driveId: null,
          coverId: null,
          coverDirty: false,
          lastOpenedAt: 0,
          collectionId: targetCollection,
          favorite: false,
          numPages: null,
          thumb: null,
          snippet: null,
          colorSeed: hash(file.name + file.size)
        };

        try {
          await dbPut('files', { id: id, blob: file });
          await dbPut('docs', doc);
        } catch (err) {
          console.error(err);
          toast('Could not save “' + file.name + '”. Storage may be full.', 'warn', 6000);
          continue;
        }

        state.docs.push(doc);
        added++;
        render();
        queuePreview(file, doc);
        queueSync(2500);
      }
    } finally {
      state.busy = false;
      setBusy(fresh.length, fresh.length);
    }

    updateStorage();

    if (added) {
      const coll = targetCollection ? state.collections.find((c) => c.id === targetCollection) : null;
      toast(
        added + ' ' + (added === 1 ? 'document' : 'documents') + ' added' +
        (coll ? ' to ' + coll.name : '')
      );
    }
  }

  function setBusy(done, total) {
    const busy = done < total;
    const sideLabel = els.addBtn.querySelector('span:last-child');
    const topLabel = els.addBtnTop.querySelector('.btn-label');
    if (sideLabel) sideLabel.textContent = busy ? 'Adding ' + (done + 1) + ' of ' + total + '…' : 'Add files';
    if (topLabel) topLabel.textContent = busy ? (done + 1) + '/' + total : 'Add files';
    els.addBtn.disabled = busy;
    els.addBtnTop.disabled = busy;
  }

  function requestPersistence() {
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (e) { /* ignore */ }
  }

  async function updateStorage(refreshDrive) {
    const signedIn = !!sync.account;
    els.storageLabel.textContent = signedIn ? 'Google Drive' : 'Browser storage';
    els.storageNote.textContent = signedIn ? 'Files are kept in your own Drive' : 'Files stay on this device';
    const localTotal = state.docs.reduce((sum, d) => sum + (d.size || 0), 0);

    if (signedIn) {
      const api = Drive();
      const stale = !sync.driveUsage || Date.now() - sync.driveUsage.at > 300000;
      if (api && api.hasToken() && (refreshDrive || stale)) {
        try {
          const a = await api.about();
          sync.driveUsage = { usage: a.usage, limit: a.limit, at: Date.now() };
        } catch (e) { /* keep the last known value */ }
      }
      const u = sync.driveUsage;
      if (u) {
        els.storageText.textContent = u.limit ? formatBytes(u.usage) + ' of ' + formatBytes(u.limit) : formatBytes(u.usage) + ' used';
        const pct = u.limit ? Math.min(100, Math.max(1.5, (u.usage / u.limit) * 100)) : 0;
        els.storageBar.style.width = pct + '%';
        els.storageBar.parentElement.title = 'Total Google account storage, shared with Gmail and Photos';
      } else {
        els.storageText.textContent = formatBytes(localTotal) + ' in Folio';
        els.storageBar.style.width = '0%';
        els.storageBar.parentElement.title = '';
      }
      return;
    }

    if (!(navigator.storage && navigator.storage.estimate)) {
      els.storageText.textContent = formatBytes(localTotal) + ' used';
      return;
    }
    try {
      const est = await navigator.storage.estimate();
      const usage = est.usage || 0;
      const quota = est.quota || 0;
      els.storageText.textContent = formatBytes(usage) + ' used';
      const pct = quota ? Math.min(100, Math.max(1.5, (usage / quota) * 100)) : 0;
      els.storageBar.style.width = pct + '%';
      els.storageBar.parentElement.title = quota
        ? formatBytes(usage) + ' of ' + formatBytes(quota) + ' available'
        : '';
    } catch (e) {
      els.storageText.textContent = formatBytes(localTotal) + ' used';
    }
  }

  /* ------------------------------------------------------------
     Account and sync (Google Drive)

     Each signed-in person's Drive is the source of truth:
       Folio/                    files, stored under their original names
       Folio/covers/             small cover images
       Folio/folio-index.json    titles, favorites, collections, deletions

     IndexedDB stays on as a per-account cache so the app opens instantly
     and works offline. Every sync pulls the index, merges it with local
     changes (newest edit per item wins, deletions are tombstoned), uploads
     what is new, and writes the index back.
     ------------------------------------------------------------ */
  const INDEX_NAME = 'folio-index.json';
  const FOLDER_NAME = 'Folio';
  const COVERS_NAME = 'covers';
  const TOMBSTONE_DAYS = 60;
  const ACCOUNT_KEY = 'folio:account';
  const SYNC_PREFIX = 'folio:sync:';

  const sync = {
    account: null,
    meta: null,
    status: 'off',
    detail: '',
    running: false,
    again: false,
    timer: null,
    covering: false,
    lastAuto: 0,
    driveUsage: null
  };
  const coverSkip = new Set();
  let renderTimer = null;

  const Drive = () => window.FolioDrive;
  const stamp = (o) => (o && (o.updatedAt || o.addedAt || o.createdAt)) || 0;
  const touch = (o) => { if (o) o.updatedAt = Date.now(); };

  // Fields a person edits by hand are timestamped one by one, so a rename on
  // one device and a favorite on another both survive a sync.
  const DOC_EDITABLE = ['title', 'favorite', 'pinned', 'collectionId'];
  const DOC_SYSTEM = ['name', 'size', 'type', 'ext', 'kind', 'addedAt', 'numPages', 'snippet', 'colorSeed', 'driveId'];
  const COLLECTION_EDITABLE = ['name', 'parentId', 'pinned'];
  const fieldStamp = (o, f) => (o && o.ft && o.ft[f]) || (o && (o.addedAt || o.createdAt)) || 0;
  function touchField(o, field) {
    if (!o) return;
    const now = Date.now();
    o.updatedAt = now;
    o.ft = o.ft || {};
    o.ft[field] = now;
  }
  function mergeEditable(local, remote, fields) {
    for (const f of fields) {
      if (fieldStamp(remote, f) > fieldStamp(local, f)) {
        local[f] = remote[f];
        local.ft = local.ft || {};
        local.ft[f] = fieldStamp(remote, f);
      }
    }
    local.updatedAt = Math.max(stamp(remote), stamp(local));
  }
  const accountDb = (sub) => 'folio-u-' + sub;
  const sortedKeys = (o) => Object.keys(o || {}).sort().reduce((acc, k) => { acc[k] = o[k]; return acc; }, {});
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 120);
  }

  /* ---------- persisted account + sync bookkeeping ---------- */
  function loadAccount() {
    try {
      const a = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || 'null');
      return a && a.sub ? a : null;
    } catch (e) { return null; }
  }

  function saveAccount(account) {
    try {
      if (account) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
      else localStorage.removeItem(ACCOUNT_KEY);
    } catch (e) { /* ignore */ }
  }

  function emptyMeta() {
    return { folderId: null, coversId: null, indexId: null, tombstones: {}, dirty: false, lastSync: 0 };
  }

  function loadMeta(sub) {
    try {
      const m = JSON.parse(localStorage.getItem(SYNC_PREFIX + sub) || 'null');
      if (m) return Object.assign(emptyMeta(), m, { tombstones: m.tombstones || {} });
    } catch (e) { /* ignore */ }
    return emptyMeta();
  }

  function saveMeta() {
    if (!sync.account) return;
    try { localStorage.setItem(SYNC_PREFIX + sync.account.sub, JSON.stringify(sync.meta)); } catch (e) { /* ignore */ }
  }

  function unsyncedCount() {
    if (!sync.account) return 0;
    const files = state.docs.filter((d) => !d.driveId || d.coverDirty).length;
    const deletes = Object.keys(sync.meta.tombstones).filter((id) => !sync.meta.tombstones[id].done).length;
    return files + deletes + (!files && !deletes && sync.meta.dirty ? 1 : 0);
  }

  /* ---------- small utilities ---------- */
  function dataUrlToBlob(url) {
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/.exec(url || '');
    if (!m) throw new Error('Bad image data');
    const bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m[1] || 'image/jpeg' });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error || new Error('Could not read image'));
      reader.readAsDataURL(blob);
    });
  }

  function mimeFor(doc) {
    if (doc.type) return doc.type;
    return kindOf(doc) === 'pdf' ? 'application/pdf' : 'application/octet-stream';
  }

  function timeAgo(ts) {
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return formatShortDate(ts);
  }

  function initials(name) {
    const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
    return parts.map((p) => p.charAt(0).toUpperCase()).join('') || '?';
  }

  function avatarHTML(account) {
    if (account.picture) return '<img src="' + esc(account.picture) + '" alt="" referrerpolicy="no-referrer" />';
    return esc(initials(account.name || account.email));
  }

  /* ---------- status UI ---------- */
  function setStatus(status, detail) {
    sync.status = status;
    sync.detail = detail || '';
    renderAccount();
  }

  function statusInfo() {
    switch (sync.status) {
      case 'syncing':
        return { cls: 'is-busy', text: sync.detail || 'Syncing…', action: '', chip: 'Syncing' };
      case 'idle':
        return {
          cls: 'is-ok',
          text: sync.meta && sync.meta.lastSync ? 'Synced ' + timeAgo(sync.meta.lastSync) : 'Up to date',
          action: 'Sync now',
          chip: 'Synced'
        };
      case 'paused':
        return { cls: 'is-warn', text: 'Sync paused', action: 'Reconnect', chip: 'Reconnect' };
      case 'offline':
        return { cls: '', text: 'Offline. Will sync later', action: 'Retry', chip: 'Offline' };
      case 'error':
        return { cls: 'is-warn', text: sync.detail || 'Sync problem', action: 'Retry', chip: 'Sync issue' };
      default:
        return { cls: '', text: '', action: '', chip: '' };
    }
  }

  function renderAccount() {
    const account = sync.account;
    els.accountOut.hidden = !!account;
    els.accountIn.hidden = !account;
    els.syncChip.hidden = false;

    if (!account) {
      els.syncChip.className = 'sync-chip';
      els.syncChip.setAttribute('aria-label', 'Sign in with Google to sync');
      els.syncChipIcon.innerHTML = icon('cloud');
      els.syncChipLabel.textContent = 'Sign in';
      return;
    }

    const info = statusInfo();
    els.accountAvatar.innerHTML = avatarHTML(account);
    els.accountName.textContent = account.name || account.email;
    els.accountEmail.textContent = account.email || '';
    els.syncDot.className = 'sync-dot ' + info.cls;
    els.syncText.textContent = info.text;
    els.syncText.title = info.text;
    els.syncAction.hidden = !info.action;
    els.syncAction.textContent = info.action;

    els.syncChip.className = 'sync-chip is-signed-in' + (info.cls === 'is-warn' ? ' is-warn' : '');
    els.syncChip.setAttribute('aria-label', 'Account: ' + (account.email || account.name) + '. ' + info.text);
    els.syncChipIcon.innerHTML = '<span class="avatar">' + avatarHTML(account) + '</span><span class="sync-dot ' + info.cls + '"></span>';
    els.syncChipLabel.textContent = info.chip;
  }

  /* ---------- sign in / out ---------- */
  function authErrorText(err) {
    const msg = err && err.message ? err.message : '';
    return msg || 'Could not sign in. Please try again.';
  }

  async function signIn() {
    const api = Drive();
    if (!api || !api.configured()) {
      toast('Google sign-in isn’t set up yet. Add your client ID to config.js (see the README).', 'warn', 7000);
      return;
    }
    els.signInBtn.disabled = true;
    try {
      await api.requestToken({ prompt: '' });
      const profile = await api.fetchProfile();
      await activateAccount({
        sub: profile.sub,
        name: profile.name || profile.email || 'Google account',
        email: profile.email || '',
        picture: profile.picture || ''
      });
    } catch (err) {
      console.warn(err);
      toast(authErrorText(err), 'warn', 6000);
    } finally {
      els.signInBtn.disabled = false;
    }
  }

  async function activateAccount(account) {
    saveAccount(account);
    sync.account = account;
    sync.meta = loadMeta(account.sub);
    sync.driveUsage = null;
    setStatus('syncing', 'Connecting to Drive…');

    await switchDb(accountDb(account.sub));
    const moved = await adoptGuestLibrary();
    render();
    updateStorage();

    await runSync();
    if (moved) toast(moved + ' document' + (moved === 1 ? '' : 's') + ' from this browser added to your Google Drive');
    else if (sync.status === 'idle') toast('Signed in as ' + (account.email || account.name));
  }

  async function reconnect() {
    const api = Drive();
    if (!sync.account || !api) return false;
    if (api.hasToken()) return true;
    try {
      setStatus('syncing', 'Reconnecting…');
      await api.requestToken({ prompt: '', hint: sync.account.email });
      const profile = await api.fetchProfile();
      if (profile.sub !== sync.account.sub) {
        api.revoke();
        setStatus('paused');
        toast('That is a different Google account (' + (profile.email || 'unknown') + '). Sign in as ' + sync.account.email + ', or sign out first.', 'warn', 8000);
        return false;
      }
      return true;
    } catch (err) {
      console.warn(err);
      setStatus('paused');
      if (err && !/cancel|superseded/i.test(err.message || '')) toast(authErrorText(err), 'warn', 6000);
      return false;
    }
  }

  async function signOut() {
    if (!sync.account) return;
    const n = unsyncedCount();
    const ok = await askConfirm({
      title: 'Sign out of Folio?',
      body: 'Your library stays safe in your Google Drive. Folio will remove its copy from this device.' +
        (n ? ' ' + n + ' change' + (n === 1 ? '' : 's') + ' haven’t synced yet and will be lost.' : ''),
      confirmText: 'Sign out'
    });
    if (!ok) return;

    const sub = sync.account.sub;
    clearTimeout(sync.timer);
    closeReader();
    try { Drive().revoke(); } catch (e) { /* ignore */ }
    saveAccount(null);
    try { localStorage.removeItem(SYNC_PREFIX + sub); } catch (e) { /* ignore */ }
    sync.account = null;
    sync.meta = null;
    sync.driveUsage = null;
    coverSkip.clear();
    setStatus('off');

    await deleteDb(accountDb(sub));
    await switchDb(GUEST_DB);
    state.view = 'all';
    render();
    updateStorage();
    toast('Signed out');
  }

  async function loadLibrary() {
    const [docs, collections] = await Promise.all([dbGetAll('docs'), dbGetAll('collections')]);
    state.docs = docs || [];
    state.collections = collections || [];
    await repairTree();
    if (state.view.indexOf('collection:') === 0 && !state.collections.some((c) => c.id === state.view.slice(11))) {
      state.view = 'all';
    }
  }

  async function switchDb(name) {
    dbName = name;
    await openDB(name);
    await loadLibrary();
  }

  /** Move a pre-sign-in (guest) library into the account's cache so it uploads. */
  async function adoptGuestLibrary() {
    if (dbName === GUEST_DB) return 0;
    let guestDocs = [];
    let guestCollections = [];
    try {
      const got = await Promise.all([
        dbReqOn(GUEST_DB, 'docs', 'readonly', (s) => s.getAll()),
        dbReqOn(GUEST_DB, 'collections', 'readonly', (s) => s.getAll())
      ]);
      guestDocs = got[0] || [];
      guestCollections = got[1] || [];
    } catch (e) {
      return 0;
    }
    if (!guestDocs.length && !guestCollections.length) return 0;

    let moved = 0;
    let failed = 0;
    const now = Date.now();

    for (const c of guestCollections) {
      if (state.collections.some((x) => x.id === c.id)) continue;
      c.updatedAt = now;
      try { await dbPut('collections', c); state.collections.push(c); } catch (e) { failed++; }
    }

    for (const d of guestDocs) {
      if (state.docs.some((x) => x.id === d.id || (x.name === d.name && x.size === d.size))) continue;
      let file = null;
      try { file = await dbReqOn(GUEST_DB, 'files', 'readonly', (s) => s.get(d.id)); } catch (e) { /* ignore */ }
      if (!file || !file.blob) { failed++; continue; }
      d.updatedAt = now;
      d.driveId = null;
      d.coverId = null;
      d.coverDirty = !!d.thumb;
      try {
        await dbPut('files', { id: d.id, blob: file.blob });
        await dbPut('docs', d);
        state.docs.push(d);
        moved++;
      } catch (e) { failed++; }
    }

    if (!failed) await deleteDb(GUEST_DB);
    return moved;
  }

  /* ---------- scheduling ---------- */
  function queueSync(delay) {
    if (!sync.account) return;
    sync.meta.dirty = true;
    saveMeta();
    if (sync.running) { sync.again = true; return; }
    clearTimeout(sync.timer);

    if (!Drive().hasToken()) {
      setStatus('paused');
      // A change was just made by hand, so the browser will allow a quick
      // re-authorisation. Try it at most once a minute.
      if (Date.now() - sync.lastAuto > 60000) {
        sync.lastAuto = Date.now();
        reconnect().then((ok) => { if (ok) runSync(); });
      }
      return;
    }
    sync.timer = setTimeout(runSync, delay == null ? 1500 : delay);
  }

  async function syncNow() {
    if (!sync.account) return;
    if (!Drive().hasToken() && !(await reconnect())) return;
    runSync();
  }

  function onChipClick() {
    if (!sync.account) signIn();
    else if (sync.status !== 'syncing') syncNow();
  }

  function startSyncTimers() {
    setInterval(() => {
      if (!sync.account || document.hidden) return;
      renderAccount();
    }, 30000);
    setInterval(() => {
      if (!sync.account || document.hidden || sync.running) return;
      if (Drive().hasToken()) runSync();
    }, 120000);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || !sync.account || sync.running || !Drive().hasToken()) return;
      if (Date.now() - (sync.meta.lastSync || 0) > 30000) runSync();
    });
    window.addEventListener('online', () => {
      if (sync.account && Drive().hasToken()) queueSync(500);
    });
  }

  /* ---------- the sync itself ---------- */
  class Cancelled extends Error {
    constructor() { super('cancelled'); this.cancelled = true; }
  }

  async function runSync() {
    const account = sync.account;
    if (!account) return;
    if (sync.running) { sync.again = true; return; }
    if (!Drive().hasToken()) { setStatus('paused'); return; }

    sync.running = true;
    clearTimeout(sync.timer);
    setStatus('syncing', 'Syncing…');
    try {
      do {
        sync.again = false;
        await syncOnce(account);
      } while (sync.again && sync.account === account);
      if (sync.account !== account) return;
      sync.meta.lastSync = Date.now();
      saveMeta();
      setStatus('idle');
      render();
      updateStorage(true);
      fetchCovers();
    } catch (err) {
      if (err && err.cancelled) return;
      if (err && err.needAuth) setStatus('paused');
      else if (err && err.offline) setStatus('offline');
      else {
        console.error(err);
        setStatus('error', (err && err.message) || 'Sync failed');
      }
      render();
    } finally {
      sync.running = false;
    }
  }

  async function syncOnce(account) {
    const alive = () => { if (sync.account !== account) throw new Cancelled(); };
    sync.meta.dirty = false;
    saveMeta();

    await ensureLayout();
    alive();
    const remote = await pullIndex();
    alive();
    await mergeRemote(remote);
    alive();
    render();
    await pushPending(alive);
    alive();
    await pushDeletes(alive);
    alive();
    await pushIndex(remote);
    alive();
  }

  async function ensureLayout() {
    const api = Drive();
    const meta = sync.meta;
    let reset = false;

    if (meta.folderId) {
      try {
        const info = await api.getMeta(meta.folderId, 'id,trashed');
        if (!info || info.trashed) reset = true;
      } catch (e) {
        if (e.notFound) reset = true;
        else throw e;
      }
    }

    if (!meta.folderId || reset) {
      meta.folderId = await api.ensureFolder(FOLDER_NAME);
      meta.coversId = null;
      meta.indexId = null;
      if (reset) {
        // The Folio folder was deleted in Drive: re-upload everything we still hold.
        for (const doc of state.docs) {
          doc.driveId = null;
          doc.coverId = null;
          doc.coverDirty = !!doc.thumb;
          touch(doc);
          try { await dbPut('docs', doc); } catch (e) { /* ignore */ }
        }
      }
    }
    if (!meta.coversId) meta.coversId = await api.ensureFolder(COVERS_NAME, meta.folderId);
    saveMeta();
  }

  async function pullIndex() {
    const api = Drive();
    const meta = sync.meta;
    if (!meta.indexId) {
      const found = await api.findFile(INDEX_NAME, meta.folderId);
      if (found) meta.indexId = found.id;
    }
    if (!meta.indexId) return null;

    let text;
    try {
      text = await api.downloadText(meta.indexId);
    } catch (e) {
      if (e.notFound) { meta.indexId = null; return null; }
      throw e;
    }
    let data;
    try { data = JSON.parse(text); } catch (e) {
      throw new Error('The library index in your Drive is unreadable.');
    }
    return {
      text: text,
      docs: Array.isArray(data.docs) ? data.docs : [],
      collections: Array.isArray(data.collections) ? data.collections : [],
      tombstones: data.tombstones && typeof data.tombstones === 'object' ? data.tombstones : {}
    };
  }

  async function removeLocalDoc(id) {
    try { await Promise.all([dbDelete('docs', id), dbDelete('files', id)]); } catch (e) { /* ignore */ }
    state.docs = state.docs.filter((d) => d.id !== id);
    if (state.readerDocId === id) closeReader();
  }

  async function mergeRemote(remote) {
    if (!remote) return;
    const meta = sync.meta;

    // 1. Learn about deletions made elsewhere.
    for (const id of Object.keys(remote.tombstones)) {
      const theirs = remote.tombstones[id] || {};
      const mine = meta.tombstones[id];
      if (!mine || mine.ts < theirs.ts) {
        meta.tombstones[id] = {
          ts: theirs.ts || Date.now(),
          kind: theirs.kind === 'c' ? 'c' : 'd',
          driveId: mine ? mine.driveId : null,
          coverId: mine ? mine.coverId : null,
          done: mine ? !!mine.done : true
        };
      }
    }

    // 2. Apply every deletion to what we hold locally (unless edited since).
    for (const id of Object.keys(meta.tombstones)) {
      const t = meta.tombstones[id];
      if (t.kind === 'c') {
        const c = state.collections.find((x) => x.id === id);
        if (!c) continue;
        if (stamp(c) > t.ts) { delete meta.tombstones[id]; continue; }
        try { await dbDelete('collections', id); } catch (e) { /* ignore */ }
        state.collections = state.collections.filter((x) => x.id !== id);
      } else {
        const d = state.docs.find((x) => x.id === id);
        if (!d) continue;
        if (stamp(d) > t.ts) {
          delete meta.tombstones[id];
          d.driveId = null;
          d.coverId = null;
          d.coverDirty = !!d.thumb;
          try { await dbPut('docs', d); } catch (e) { /* ignore */ }
          continue;
        }
        t.driveId = t.driveId || d.driveId || null;
        t.coverId = t.coverId || d.coverId || null;
        if (t.driveId || t.coverId) t.done = false;
        await removeLocalDoc(id);
      }
    }
    saveMeta();

    // 3. Collections from the index.
    for (const rc of remote.collections) {
      if (!rc || !rc.id) continue;
      const t = meta.tombstones[rc.id];
      if (t && t.ts >= stamp(rc)) continue;
      const local = state.collections.find((c) => c.id === rc.id);
      if (!local) {
        const created = { id: rc.id, name: rc.name, color: rc.color, parentId: rc.parentId || null, pinned: !!rc.pinned, createdAt: rc.createdAt, updatedAt: rc.updatedAt, ft: rc.ft || {} };
        try { await dbPut('collections', created); } catch (e) { continue; }
        state.collections.push(created);
      } else {
        if (stamp(rc) > stamp(local)) { local.color = rc.color; local.createdAt = rc.createdAt; }
        mergeEditable(local, rc, COLLECTION_EDITABLE);
        try { await dbPut('collections', local); } catch (e) { /* ignore */ }
      }
    }

    // 4. Documents from the index.
    for (const r of remote.docs) {
      if (!r || !r.id) continue;
      const t = meta.tombstones[r.id];
      if (t && t.kind !== 'c' && t.ts >= stamp(r)) continue;
      const local = state.docs.find((d) => d.id === r.id);

      if (!local) {
        const doc = Object.assign({ lastOpenedAt: 0, thumb: null, coverDirty: false }, r);
        try { await dbPut('docs', doc); } catch (e) { continue; }
        state.docs.push(doc);
        continue;
      }

      if (!local.driveId && r.driveId) {
        local.driveId = r.driveId;
        if (!local.coverId) local.coverId = r.coverId || null;
      }
      if (stamp(r) > stamp(local)) {
        for (const k of DOC_SYSTEM) if (k in r) local[k] = r[k];
        if (!local.coverDirty) {
          if ((r.coverId || null) !== (local.coverId || null)) local.thumb = null;
          local.coverId = r.coverId || null;
        }
      }
      mergeEditable(local, r, DOC_EDITABLE);
      try { await dbPut('docs', local); } catch (e) { /* ignore */ }
    }

    await repairTree();
    if (state.view.indexOf('collection:') === 0 && !state.collections.some((c) => c.id === state.view.slice(11))) {
      state.view = 'all';
    }
  }

  async function pushPending(alive) {
    const api = Drive();
    const meta = sync.meta;

    // The same file added on two devices (or migrated from a guest library)
    // should not be uploaded twice.
    const known = new Map();
    state.docs.filter((d) => d.driveId).forEach((d) => known.set(d.name + '|' + d.size, d));
    for (const d of state.docs.filter((x) => !x.driveId)) {
      if (known.has(d.name + '|' + d.size)) await removeLocalDoc(d.id);
    }

    const todo = state.docs.filter((d) => !d.driveId);
    let n = 0;
    for (const doc of todo) {
      alive();
      n++;
      let file = null;
      try { file = await dbGet('files', doc.id); } catch (e) { /* ignore */ }
      if (!file || !file.blob) continue;

      const label = 'Uploading ' + n + ' of ' + todo.length;
      setStatus('syncing', label + '…');
      const res = await api.uploadFile({
        name: doc.name || doc.title,
        mimeType: mimeFor(doc),
        parentId: meta.folderId,
        blob: file.blob,
        appProperties: { folioId: doc.id },
        onProgress: (p) => {
          if (p > 0 && p < 1) setStatus('syncing', label + ' · ' + Math.round(p * 100) + '%');
        }
      });

      if (!state.docs.some((d) => d.id === doc.id)) {
        // Deleted while it was uploading: don't leave an orphan in Drive.
        try { await api.trash(res.id); } catch (e) { /* ignore */ }
        continue;
      }
      doc.driveId = res.id;
      touch(doc);
      try { await dbPut('docs', doc); } catch (e) { /* ignore */ }
    }

    for (const doc of state.docs.filter((d) => d.coverDirty && d.thumb)) {
      alive();
      let blob;
      try { blob = dataUrlToBlob(doc.thumb); } catch (e) { doc.coverDirty = false; continue; }
      const res = await api.uploadFile({
        name: 'cover-' + doc.id + '.jpg',
        mimeType: 'image/jpeg',
        parentId: meta.coversId,
        blob: blob,
        existingId: doc.coverId || undefined
      });
      if (!state.docs.some((d) => d.id === doc.id)) {
        try { await api.trash(res.id); } catch (e) { /* ignore */ }
        continue;
      }
      doc.coverId = res.id;
      doc.coverDirty = false;
      touch(doc);
      try { await dbPut('docs', doc); } catch (e) { /* ignore */ }
    }
  }

  async function pushDeletes(alive) {
    const api = Drive();
    const meta = sync.meta;
    for (const id of Object.keys(meta.tombstones)) {
      const t = meta.tombstones[id];
      if (t.done) continue;
      alive();
      try {
        if (t.driveId) await api.trash(t.driveId);
        if (t.coverId) await api.trash(t.coverId);
        t.done = true;
      } catch (e) {
        if (e.needAuth || e.offline) throw e;
        console.warn('Could not remove ' + id + ' from Drive', e);
      }
    }
    const cutoff = Date.now() - TOMBSTONE_DAYS * 864e5;
    for (const id of Object.keys(meta.tombstones)) {
      const t = meta.tombstones[id];
      if (t.done && t.ts < cutoff) delete meta.tombstones[id];
    }
    saveMeta();
  }

  function indexBody() {
    const docs = state.docs.filter((d) => d.driveId).slice().sort(byId).map((d) => ({
      id: d.id,
      name: d.name,
      title: d.title,
      size: d.size,
      type: d.type || '',
      ext: d.ext || '',
      kind: d.kind || kindOf(d),
      addedAt: d.addedAt,
      collectionId: d.collectionId || null,
      favorite: !!d.favorite,
      pinned: !!d.pinned,
      numPages: d.numPages || null,
      snippet: d.snippet || null,
      colorSeed: d.colorSeed != null ? d.colorSeed : null,
      driveId: d.driveId,
      coverId: d.coverId || null,
      updatedAt: stamp(d),
      ft: sortedKeys(d.ft)
    }));
    const collections = state.collections.slice().sort(byId).map((c) => ({
      id: c.id, name: c.name, color: c.color, parentId: c.parentId || null, pinned: !!c.pinned, createdAt: c.createdAt || 0, updatedAt: stamp(c), ft: sortedKeys(c.ft)
    }));
    const tombstones = {};
    Object.keys(sync.meta.tombstones).sort().forEach((id) => {
      const t = sync.meta.tombstones[id];
      tombstones[id] = { ts: t.ts, kind: t.kind === 'c' ? 'c' : 'd' };
    });
    return JSON.stringify({ v: 1, docs: docs, collections: collections, tombstones: tombstones });
  }

  async function pushIndex(remote) {
    const meta = sync.meta;
    const body = indexBody();
    if (remote && remote.text === body) return;
    const res = await Drive().uploadFile({
      name: INDEX_NAME,
      mimeType: 'application/json',
      parentId: meta.folderId,
      blob: new Blob([body], { type: 'application/json' }),
      existingId: meta.indexId || undefined
    });
    meta.indexId = res.id;
    saveMeta();
  }

  /** Download cover images that other devices uploaded (a few at a time). */
  async function fetchCovers() {
    const api = Drive();
    if (sync.covering || !sync.account || !api.hasToken()) return;
    const account = sync.account;
    sync.covering = true;
    try {
      const need = state.docs.filter((d) => d.coverId && !d.thumb && !coverSkip.has(d.id));
      let next = 0;
      const worker = async () => {
        while (next < need.length && sync.account === account) {
          const d = need[next++];
          try {
            const blob = await api.downloadBlob(d.coverId);
            const url = await blobToDataUrl(blob);
            if (!state.docs.includes(d)) continue;
            d.thumb = url;
            await dbPut('docs', d);
            scheduleRender();
          } catch (e) {
            if (e.needAuth) return;
            coverSkip.add(d.id);
          }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    } finally {
      sync.covering = false;
    }
  }

  function recordTombstone(kind, obj) {
    if (!sync.account) return;
    const driveId = obj.driveId || null;
    const coverId = obj.coverId || null;
    sync.meta.tombstones[obj.id] = {
      ts: Date.now(),
      kind: kind,
      driveId: driveId,
      coverId: coverId,
      done: !(driveId || coverId)
    };
    saveMeta();
  }

  /** The file's bytes: from this device if cached, otherwise from Drive. */
  async function getFileBlob(doc) {
    let file = null;
    try { file = await dbGet('files', doc.id); } catch (e) { /* ignore */ }
    if (file && file.blob) return file.blob;

    if (!doc.driveId || !sync.account) {
      toast('That file is missing from storage. Try adding it again.', 'warn', 5000);
      return null;
    }
    if (!Drive().hasToken()) {
      if (!(await reconnect())) {
        toast('Reconnect to Google to download this file.', 'warn', 5000);
        return null;
      }
      runSync();
    }

    toast('Downloading “' + doc.title + '” from Google Drive…');
    try {
      let blob = await Drive().downloadBlob(doc.driveId);
      const type = mimeFor(doc);
      if (blob.type !== type) blob = new Blob([blob], { type: type });
      try { await dbPut('files', { id: doc.id, blob: blob }); } catch (e) { /* keep going without caching */ }
      updateStorage();
      return blob;
    } catch (err) {
      if (err.needAuth) { setStatus('paused'); toast('Reconnect to Google to download this file.', 'warn', 5000); }
      else if (err.notFound) toast('That file is no longer in your Google Drive.', 'warn', 6000);
      else toast(err.offline ? 'You’re offline, so that file can’t be downloaded yet.' : 'Could not download that file.', 'warn', 6000);
      return null;
    }
  }

  /* ------------------------------------------------------------
     Toasts
     ------------------------------------------------------------ */
  function toast(message, kind, ms) {
    const el = document.createElement('div');
    el.className = 'toast' + (kind === 'warn' ? ' is-warn' : '');
    el.innerHTML = icon(kind === 'warn' ? 'alert' : 'check') + '<span>' + esc(message) + '</span>';
    els.toasts.appendChild(el);

    const life = ms || 3400;
    setTimeout(() => {
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 240);
    }, life);
  }

  function clearSearch() {
    state.query = '';
    els.search.value = '';
    els.searchClear.hidden = true;
    renderContent();
    els.search.focus();
  }

  /* ------------------------------------------------------------
     Events
     ------------------------------------------------------------ */
  function isTyping(el) {
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' || el.isContentEditable);
  }

  function onGridClick(e) {
    const holder = e.target.closest('[data-doc-id]');
    if (!holder) return;
    const id = holder.dataset.docId;

    if (e.target.closest('[data-act="star"]')) { toggleFavorite(id); return; }
    if (e.target.closest('[data-act="pin"]')) { togglePin(id); return; }
    const menuBtn = e.target.closest('[data-act="menu"]');
    if (menuBtn) { openDocMenu(id, menuBtn); return; }
    if (e.target.closest('[data-act="open"]') || e.target.closest('.doc-text')) openDoc(id);
  }

  function onMenuClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const docId = state.menuDocId;
    const collId = state.menuCollectionId;
    closeMenu();

    if (docId) {
      if (act === 'open') openDoc(docId);
      else if (act === 'rename') renameDoc(docId);
      else if (act === 'move') moveDoc(docId);
      else if (act === 'download') downloadDoc(docId);
      else if (act === 'favorite') toggleFavorite(docId);
      else if (act === 'pin') togglePin(docId);
      else if (act === 'delete') deleteDoc(docId);
    } else if (collId) {
      if (act === 'rename-collection') renameCollection(collId);
      else if (act === 'new-subfolder') newCollection(collId);
      else if (act === 'move-collection') moveCollection(collId);
      else if (act === 'pin-collection') togglePinCollection(collId);
      else if (act === 'delete-collection') deleteCollection(collId);
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      if (document.querySelector('dialog[open]')) return;
      if (!els.menu.hidden) { closeMenu(); return; }
      if (!els.reader.hidden) { closeReader(); return; }
      if (els.sidebar.classList.contains('is-open')) { closeSidebar(); return; }
      if (state.query) { clearSearch(); return; }
      return;
    }
    if (e.key === '/' && !isTyping(e.target)) {
      e.preventDefault();
      els.search.focus();
      els.search.select();
    }
  }

  function bindEvents() {
    els.addBtn.addEventListener('click', () => els.fileInput.click());
    els.addBtnTop.addEventListener('click', () => els.fileInput.click());
    els.fileInput.addEventListener('change', () => {
      const files = Array.from(els.fileInput.files || []);
      els.fileInput.value = '';
      if (files.length) addFiles(files);
    });

    let searchTimer = null;
    els.search.addEventListener('input', () => {
      state.query = els.search.value;
      els.searchClear.hidden = !state.query;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderContent, 90);
    });
    els.searchClear.addEventListener('click', clearSearch);

    els.typeSelect.addEventListener('change', () => {
      state.type = els.typeSelect.value;
      renderContent();
    });

    els.sortSelect.addEventListener('change', () => {
      settings.sort = els.sortSelect.value;
      saveSettings();
      renderContent();
    });

    $$('.seg').forEach((btn) => btn.addEventListener('click', () => {
      if (settings.layout === btn.dataset.layout) return;
      settings.layout = btn.dataset.layout;
      saveSettings();
      applyLayout();
      renderContent();
    }));

    els.themeBtn.addEventListener('click', () => {
      settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
      saveSettings();
      applyTheme();
    });

    $$('.nav-item[data-view]').forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.view)));

    els.newCollectionBtn.addEventListener('click', newCollection);

    els.signInBtn.addEventListener('click', signIn);
    els.signOutBtn.addEventListener('click', signOut);
    els.syncChip.addEventListener('click', onChipClick);
    els.syncAction.addEventListener('click', syncNow);

    els.newFolderBtn.addEventListener('click', () => {
      newCollection(state.view.indexOf('collection:') === 0 ? state.view.slice(11) : null);
    });
    els.crumbs.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-view]');
      if (btn) setView(btn.dataset.view);
    });
    els.folders.addEventListener('click', (e) => {
      const more = e.target.closest('[data-act="collection-menu"]');
      if (more) { openCollectionMenu(more.dataset.collectionId, more); return; }
      const pin = e.target.closest('[data-act="pin-folder"]');
      if (pin) { togglePinCollection(pin.dataset.collectionId); return; }
      const open = e.target.closest('[data-act="open-folder"]');
      if (open) setView('collection:' + open.dataset.collectionId);
    });
    els.readerPin.addEventListener('click', () => { if (state.readerDocId) togglePin(state.readerDocId); });

    els.collectionList.addEventListener('click', (e) => {
      const toggle = e.target.closest('[data-act="toggle-folder"]');
      if (toggle) {
        const cid = toggle.dataset.collectionId;
        if (state.expanded.has(cid)) state.expanded.delete(cid); else state.expanded.add(cid);
        saveExpanded();
        renderSidebar();
        return;
      }
      const more = e.target.closest('[data-act="collection-menu"]');
      if (more) {
        e.stopPropagation();
        openCollectionMenu(more.dataset.collectionId, more);
        return;
      }
      const btn = e.target.closest('[data-collection-id]');
      if (btn) setView('collection:' + btn.dataset.collectionId);
    });

    els.grid.addEventListener('click', onGridClick);
    els.grid.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const opener = e.target.closest('[data-act="open"]');
      if (opener) { e.preventDefault(); opener.click(); }
    });

    els.empty.addEventListener('click', (e) => {
      const action = e.target.closest('[data-act]');
      if (!action) return;
      const act = action.dataset.act;
      if (act === 'choose') els.fileInput.click();
      else if (act === 'clear-search') clearSearch();
      else if (act === 'clear-type') {
        state.type = 'all';
        els.typeSelect.value = 'all';
        renderContent();
      }
      else if (act === 'show-all') setView('all');
      else if (act === 'reload') location.reload();
    });
    els.empty.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-act="choose"]')) {
        e.preventDefault();
        els.fileInput.click();
      }
    });

    els.menu.addEventListener('click', onMenuClick);

    els.menuBtn.addEventListener('click', openSidebar);
    els.scrim.addEventListener('click', closeSidebar);

    els.readerClose.addEventListener('click', closeReader);
    els.reader.addEventListener('click', (e) => { if (e.target === els.reader) closeReader(); });
    els.readerStar.addEventListener('click', () => { if (state.readerDocId) toggleFavorite(state.readerDocId); });
    els.readerDownload.addEventListener('click', () => { if (state.readerDocId) downloadDoc(state.readerDocId); });

    els.swatchRow.addEventListener('click', (e) => {
      const swatch = e.target.closest('[data-color]');
      if (!swatch) return;
      state.color = swatch.dataset.color;
      $$('.swatch', els.swatchRow).forEach((s) => s.setAttribute('aria-pressed', String(s === swatch)));
    });

    document.addEventListener('click', (e) => {
      if (els.menu.hidden) return;
      if (e.target.closest('#menu')) return;
      if (e.target.closest('[data-act="menu"], [data-act="collection-menu"]')) return;
      closeMenu();
    });
    window.addEventListener('resize', closeMenu);
    window.addEventListener('scroll', () => { if (!els.menu.hidden) closeMenu(); }, true);
    document.addEventListener('keydown', onKeyDown);

    let dragDepth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') !== -1;

    window.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth++;
      els.dropOverlay.hidden = false;
    });
    window.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) els.dropOverlay.hidden = true;
    });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      els.dropOverlay.hidden = true;
      if (e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
    });
  }

  init();
})();
