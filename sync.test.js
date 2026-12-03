const assert = require('assert');
const { Cloud, boot, sleep } = require('./harness');

let passed = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => { passed++; console.log('  ✓', name); }, (e) => { console.log('  ✗', name, '\n   ', e.message); process.exitCode = 1; });

(async () => {
  const cloud = new Cloud();

  console.log('Device A: sign in, add files');
  const A = await boot(cloud, 'A');
  await ok('boots signed out without errors', () => { assert.deepStrictEqual(A.errors, []); assert.strictEqual(A.f.sync.account, null); assert.strictEqual(A.w.document.getElementById('accountOut').hidden, false); });

  await A.add('notes.txt', 'hello world from device A\nsecond line');
  await A.add('plan.md', '# Plan\n- one\n- two');
  await ok('guest mode keeps files local only', () => { assert.strictEqual(A.f.state.docs.length, 2); assert.strictEqual(cloud.list().length, 0); });

  await A.f.signIn();
  await A.flush();
  await ok('sign-in adopts guest library and uploads it', () => {
    assert.strictEqual(A.f.sync.account.email, 'test@example.com');
    assert.strictEqual(A.f.state.docs.length, 2);
    assert(A.f.state.docs.every((d) => d.driveId), 'every doc has a driveId');
    const names = cloud.list().map((x) => x.name).sort();
    assert(names.includes('notes.txt') && names.includes('plan.md') && names.includes('folio-index.json'), names.join());
    assert(cloud.list().some((x) => x.name === 'Folio' && x.mime === 'folder'));
  });
  await ok('guest DB is cleared after adoption', async () => {
    const dbs = await A.idb.databases();
    assert(!dbs.some((d) => d.name === 'folio'), JSON.stringify(dbs));
  });
  await ok('status is idle/synced', () => assert.strictEqual(A.f.sync.status, 'idle'));

  // collection + favorite + cover
  A.f.askName = null;
  const doc1 = A.f.state.docs.find((d) => d.title === 'notes');
  doc1.favorite = true; A.f.touch(doc1);
  doc1.thumb = 'data:image/jpeg;base64,' + Buffer.from('FAKEJPEG').toString('base64'); doc1.coverDirty = true;
  const coll = { id: 'coll-1', name: 'Course', color: '#9a641f', createdAt: Date.now(), updatedAt: Date.now() };
  A.f.state.collections.push(coll);
  const doc2 = A.f.state.docs.find((d) => d.title === 'plan');
  doc2.collectionId = 'coll-1'; A.f.touch(doc2);
  const { w } = A;
  await A.f.dbGetAll('docs');
  A.f.queueSync(10);
  await sleep(50);
  await A.flush();
  await ok('cover uploaded to covers folder', () => {
    assert(cloud.list().some((x) => x.name === 'cover-' + doc1.id + '.jpg'));
    assert(doc1.coverId && !doc1.coverDirty);
  });

  console.log('Device B: fresh browser, same Google account');
  const B = await boot(cloud, 'B');
  await B.f.signIn();
  await B.flush();
  await ok('library appears on the new device', () => {
    assert.deepStrictEqual(B.titles(), ['notes', 'plan']);
    assert.strictEqual(B.f.state.docs.find((d) => d.title === 'notes').favorite, true);
    assert.strictEqual(B.f.state.docs.find((d) => d.title === 'plan').collectionId, 'coll-1');
    assert.strictEqual(B.f.state.collections.length, 1);
    assert.strictEqual(B.f.state.collections[0].name, 'Course');
  });
  await ok('covers are fetched in the background', async () => {
    await B.f.fetchCovers(); await sleep(50);
    const d = B.f.state.docs.find((x) => x.title === 'notes');
    assert(d.thumb && d.thumb.startsWith('data:image/jpeg;base64,'), 'thumb missing');
  });
  await ok('file bytes are NOT downloaded until opened', async () => {
    const f = await B.f.dbGet('files', B.f.state.docs[0].id);
    assert(!f, 'blob should not be cached yet');
    assert(!cloud.calls.some((c) => c[0] === 'B' && c[1] === 'download' && /\.(txt|md)$/.test(c[2])));
  });
  await ok('opening downloads from Drive, then caches locally', async () => {
    const d = B.f.state.docs.find((x) => x.title === 'notes');
    const blob = await B.f.getFileBlob(d);
    assert.strictEqual(await blob.text(), 'hello world from device A\nsecond line');
    const cached = await B.f.dbGet('files', d.id);
    assert(cached && cached.blob);
  });
  await ok('B did not re-upload what it just downloaded', () => {
    const uploadsB = cloud.calls.filter((c) => c[0] === 'B' && c[1] === 'upload').map((c) => c[2]);
    assert.deepStrictEqual(uploadsB.filter((n) => n !== 'folio-index.json'), [], uploadsB.join());
  });

  console.log('Edits and deletes propagate');
  await B.f.toggleFavorite(B.f.state.docs.find((d) => d.title === 'plan').id);
  const delId = B.f.state.docs.find((d) => d.title === 'notes').id;
  const delDriveId = B.f.state.docs.find((d) => d.title === 'notes').driveId;
  // delete through the real flow: auto-confirm dialog
  const delPromise = B.f.deleteDoc(delId);
  await sleep(60);
  B.w.document.getElementById('confirmOk').click();
  await delPromise;
  await B.flush();
  await ok('deleting on B trashes the Drive file', () => {
    assert(cloud.files.get(delDriveId).trashed, 'file should be in the bin');
    assert.deepStrictEqual(B.titles(), ['plan']);
  });
  await A.flush();
  await ok('A sees the favorite and the deletion', () => {
    assert.deepStrictEqual(A.titles(), ['plan']);
    assert.strictEqual(A.f.state.docs[0].favorite, true);
  });

  console.log('Conflicts');
  // A renames; B (not yet synced) toggles the favorite. Both edits must survive.
  const aDoc = A.f.state.docs[0];
  aDoc.title = 'Plan (A edit)'; A.f.touchField(aDoc, 'title');
  await sleep(5);
  const bDoc = B.f.state.docs[0];
  bDoc.favorite = false; B.f.touchField(bDoc, 'favorite');
  await A.flush();
  await B.flush(); await A.flush(); await B.flush(); await A.flush();
  await ok('edits to different fields of one document both survive', () => {
    for (const d of [A, B]) {
      assert.strictEqual(d.f.state.docs[0].title, 'Plan (A edit)', d.who + ' title');
      assert.strictEqual(d.f.state.docs[0].favorite, false, d.who + ' favorite');
    }
  });
  // Same field edited on both: the later edit wins.
  A.f.state.docs[0].title = 'older'; A.f.touchField(A.f.state.docs[0], 'title');
  await sleep(8);
  B.f.state.docs[0].title = 'newer'; B.f.touchField(B.f.state.docs[0], 'title');
  await A.flush(); await B.flush(); await A.flush(); await B.flush();
  await ok('same field edited twice: the later edit wins everywhere', () => {
    assert.strictEqual(A.f.state.docs[0].title, 'newer');
    assert.strictEqual(B.f.state.docs[0].title, 'newer');
  });
  await ok('devices settle: another sync writes nothing new', async () => {
    const n0 = cloud.calls.filter((c) => c[2] === 'folio-index.json').length;
    await A.flush(); await B.flush(); await A.flush();
    const n1 = cloud.calls.filter((c) => c[2] === 'folio-index.json').length;
    assert.strictEqual(n1, n0, 'index rewritten ' + (n1 - n0) + ' extra times');
  });

  console.log('Offline / expired token');
  A.drive._setToken(false);
  A.f.sync.meta.dirty = false;
  const before = cloud.calls.length;
  await A.f.runSync();
  await ok('without a token sync pauses (no requests, no errors)', () => {
    assert.strictEqual(A.f.sync.status, 'paused');
    assert.strictEqual(cloud.calls.length, before);
    assert(A.w.document.getElementById('syncAction').textContent === 'Reconnect');
  });
  await A.f.reconnect(); await A.flush();
  await ok('reconnecting resumes sync', () => assert.strictEqual(A.f.sync.status, 'idle'));

  console.log('Deleting the Folio folder in Drive');
  const folder = cloud.list().find((x) => x.name === 'Folio');
  folder.trashed = true;
  await A.f.dbGetAll('docs');
  await A.f.dbGet('files', A.f.state.docs[0].id).then(() => {});
  await A.flush();
  await ok('library is re-created from the local copy', () => {
    assert(cloud.list().some((x) => x.name === 'Folio' && !x.trashed));
    assert(cloud.list().some((x) => x.name === 'plan.md'));
  });

  console.log('Sign out');
  const sub = A.f.sync.account.sub;
  const outP = A.f.signOut();
  await sleep(60);
  A.w.document.getElementById('confirmOk').click();
  await outP;
  await ok('sign out wipes the local copy and returns to guest mode', async () => {
    assert.strictEqual(A.f.sync.account, null);
    assert.strictEqual(A.f.state.docs.length, 0);
    const dbs = await A.idb.databases();
    assert(!dbs.some((d) => d.name === 'folio-u-' + sub), JSON.stringify(dbs));
    assert.strictEqual(A.w.document.getElementById('accountOut').hidden, false);
    assert(!A.drive.hasToken());
  });
  await ok('the Drive copy is untouched by signing out', () => assert(cloud.list().some((x) => x.name === 'plan.md')));

  console.log('Returning visitor');
  // B reloads: same IndexedDB + localStorage? new jsdom => new localStorage. Simulate by reusing B's idb and copying keys.
  await ok('no uncaught errors on any device', () => { assert.deepStrictEqual([A.errors, B.errors], [[], []]); });

  console.log(`\n${passed} passed`);
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
