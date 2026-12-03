const assert = require('assert');
const { Cloud, boot, sleep } = require('./harness');
let passed = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => { passed++; console.log('  ✓', name); }, (e) => { console.log('  ✗', name, '\n   ', e.message); process.exitCode = 1; });

(async () => {
  const cloud = new Cloud();
  const A = await boot(cloud, 'A');
  await A.f.signIn();
  await A.add('contract.txt', 'terms and conditions');
  await A.flush();

  console.log('Reload while signed in (token gone)');
  const R = await boot(cloud, 'A2', { idb: A.idb, storage: A.ls() });
  await ok('cached library shows immediately, before any network', () => {
    assert.deepStrictEqual(R.titles(), ['contract']);
    assert.strictEqual(R.w.document.getElementById('accountIn').hidden, false);
    assert.strictEqual(R.w.document.getElementById('accountName').textContent, 'Test User');
  });
  await ok('status shows paused with a Reconnect action', () => {
    assert.strictEqual(R.f.sync.status, 'paused');
    assert.strictEqual(R.w.document.getElementById('syncAction').textContent, 'Reconnect');
    assert(R.w.document.getElementById('syncText').textContent.includes('paused'));
  });
  await ok('storage label switches to Google Drive', () => {
    assert.strictEqual(R.w.document.getElementById('storageLabel').textContent, 'Google Drive');
  });
  await ok('offline edits are queued, not lost', async () => {
    const d = R.f.state.docs[0];
    d.favorite = true; R.f.touchField(d, 'favorite');
    R.f.queueSync(); // token missing: stays paused, marks dirty
    assert(R.f.sync.meta.dirty);
  });
  await R.f.syncNow();     // user clicks Reconnect
  await R.flush();
  await ok('Reconnect syncs the queued change to Drive', async () => {
    assert.strictEqual(R.f.sync.status, 'idle');
    const idx = JSON.parse(cloud.list().find((x) => x.name === 'folio-index.json').buf.toString());
    assert.strictEqual(idx.docs[0].favorite, true);
  });
  await ok('wrong Google account is refused', async () => {
    const R2 = await boot(cloud, 'A3', { idb: A.idb, storage: A.ls() });
    R2.drive.fetchProfile = async () => ({ sub: 'someone-else', email: 'other@example.com', name: 'Other' });
    const okk = await R2.f.reconnect();
    assert.strictEqual(okk, false);
    assert.strictEqual(R2.drive.hasToken(), false);
  });

  console.log('Guest library signing in to an account that already has the same file');
  const G = await boot(cloud, 'G');
  await G.add('contract.txt', 'terms and conditions');   // same name + size as on Drive
  await G.add('extra.txt', 'only on this browser');
  await G.f.signIn();
  await G.flush();
  await ok('duplicates are not uploaded twice, new files are', () => {
    assert.deepStrictEqual(G.titles(), ['contract', 'extra']);
    const files = cloud.list().filter((x) => /\.txt$/.test(x.name)).map((x) => x.name).sort();
    assert.deepStrictEqual(files, ['contract.txt', 'extra.txt']);
  });
  await A.flush();
  await ok('the original device receives the new file', () => assert.deepStrictEqual(A.titles(), ['contract', 'extra']));

  console.log('Not configured');
  const N = await boot(cloud, 'N');
  N.drive.configured = () => false;
  N.f.els.signInBtn.click();
  await sleep(30);
  await ok('sign-in explains setup instead of failing', () => {
    const toasts = N.w.document.getElementById('toasts').textContent;
    assert(/client ID/i.test(toasts), toasts);
    assert.strictEqual(N.f.sync.account, null);
  });

  console.log(`\n${passed} passed`);
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
