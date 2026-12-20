import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'idb-keyval') {
      const source = 'export const get = async k => globalThis.storage.get(k), setMany = async entries => entries.forEach(([k,v]) => globalThis.storage.set(k,v))';
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) };
    }
    return next(name, context);
  },
});
const { createLibrarySync } = await import('../src/data/librarySync.js');
hooks.deregister();

const library = { documents: [{ id: 'a', title: 'A' }], positions: {}, preferences: {}, hiddenIds: [] };
const record = { revision: 7, library };
function setup(t, snapshot = { record, draft: library }) {
  globalThis.storage = new Map([['sutta-cloud:user:tab', snapshot]]);
  globalThis.sessionStorage = { getItem: () => 'tab' };
  const requests = [];
  const updates = [];
  const statuses = [];
  const response = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', (path, options) => {
    requests.push({ path, ...options });
    return response.promise.then(value => value.clone());
  });
  function create(id = 'user') {
    const sync = createLibrarySync({ account: { id }, prepare: value => value,
      onStatus: status => statuses.push(status), onLibrary: value => updates.push(value) });
    t.after(() => sync.stop());
    return sync;
  }
  return { sync: create(), create, response, requests, updates, statuses };
}

test('cached library opens before network and 304 keeps the snapshot', async t => {
  const { sync, requests, response, updates } = setup(t);
  const opened = await Promise.race([sync.open({}), new Promise(resolve => setImmediate(() => resolve('blocked')))]);
  assert.deepEqual(opened, library);
  const checking = sync.start();
  assert.equal(requests[0].headers['If-None-Match'], '"7"');
  response.resolve(new Response(null, { status: 304 }));
  await checking;
  assert.equal(requests.length, 1);
  assert.deepEqual(updates, []);
});

test('paste sends the Markdown and image together immediately and a new tab can reopen them', async t => {
  const { sync, requests, create } = setup(t);
  const image = 'sutta-image:cb966179-5ad7-4f1a-880d-2fd864e37e67';
  const edited = { ...library.documents[0], summaryContent: '![Ảnh dán](' + image + ')',
    summaryImages: { [image]: 'data:image/png;base64,AAAA' } };
  const next = { ...library, documents: [edited] };
  globalThis.fetch.mock.mockImplementation(async (path, options) => {
    requests.push({ path, ...options });
    return options.method === 'GET' ? new Response(null, { status: 304 }) : Response.json({ revision: 8 });
  });
  await sync.open({});
  await sync.start();
  sync.change(next);
  assert.equal(requests[1].method, 'PUT');
  assert.deepEqual(JSON.parse(requests[1].body), next);
  await sync.sync();
  globalThis.sessionStorage.getItem = () => 'next-tab';
  assert.deepEqual(await create().open({}), next);
  sync.change({ ...next, documents: [{ ...edited, title: 'New title' }] });
  assert.equal(requests.length, 2);
});

test('background refresh preserves edits made while checking remote changes', async t => {
  const { sync, response, updates, statuses } = setup(t);
  await sync.open({});
  const checking = sync.start();
  sync.change({ ...library, documents: [{ id: 'a', title: 'Local' }] });
  response.resolve(Response.json({ revision: 8, library: { ...library, documents: [{ id: 'a', title: 'Remote' }] } }));
  await checking;
  assert.equal(statuses.at(-1), 'conflict');
  assert.deepEqual(updates, []);
});

test('cold open downloads once and new tab reuses only the confirmed account record', async t => {
  const { sync, create, requests, response } = setup(t, null);
  response.resolve(Response.json(record));
  await sync.open({});
  await sync.start();
  assert.equal(requests.length, 1);
  sync.change({ ...library, positions: { a: 12 } });
  globalThis.sessionStorage.getItem = () => 'new';
  assert.deepEqual(await create().open({}), library);
  assert.equal(requests.length, 1);
  await create('other').open({});
  assert.equal(requests.length, 2);
  assert.equal(requests[1].headers['If-None-Match'], undefined);
});

test('cold open fetches up to four parts concurrently and restores document order', async t => {
  const { sync } = setup(t, null);
  const parts = Array.from({ length: 5 }, () => Promise.withResolvers());
  const requested = [];
  globalThis.fetch.mock.mockImplementation(path => {
    if (path.endsWith('?paged=1')) return Promise.resolve(Response.json({ ...record, parts: 5 }));
    const index = Number(new URL(path, 'http://localhost').searchParams.get('part'));
    requested.push(index);
    return parts[index].promise;
  });
  const opening = sync.open({});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requested, [0, 1, 2, 3]);
  for (const id of [3, 2, 1, 0, 4]) parts[id].resolve(Response.json({ documents: [{ id }] }));
  assert.deepEqual((await opening).documents.map(doc => doc.id), [0, 1, 2, 3, 4]);
});

test('deep link missing from cache waits for the newer revision', async t => {
  const { sync, requests, response } = setup(t);
  const fresh = { ...library, documents: [{ id: 'b' }] };
  response.resolve(Response.json({ revision: 8, library: fresh }));
  assert.deepEqual(await sync.open({ canOpen: async value => value.documents.some(doc => doc.id === 'b') }), fresh);
  await sync.start();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers['If-None-Match'], '"7"');
});

test('refresh delivers remote changes to the reader and persists them', async t => {
  const { sync, response, updates } = setup(t);
  const fresh = { ...library, positions: { a: 20 } };
  await sync.open({});
  response.resolve(Response.json({ revision: 8, library: fresh }));
  await sync.start();
  assert.deepEqual(updates, [fresh]);
  assert.equal(globalThis.storage.get('sutta-cloud:user:tab').record.revision, 8);
});

test('offline startup keeps a pending draft and checks the base revision first', async t => {
  const draft = { ...library, positions: { a: 12 } };
  const { sync, requests, response, statuses } = setup(t, { record, draft });
  assert.deepEqual(await sync.open({}), draft);
  const checking = sync.start();
  response.reject(new TypeError('offline'));
  await checking;
  assert.equal(requests[0].headers['If-None-Match'], '"7"');
  assert.equal(statuses.at(-1), 'offline');
  assert.deepEqual(globalThis.storage.get('sutta-cloud:user:tab').draft, draft);
});

test('legacy ownership verification still uses POST even with a cache', async t => {
  const { sync, requests, response } = setup(t);
  response.resolve(Response.json(record));
  await sync.open({ backupKey: 'test', readLegacy: () => assert.fail('unverified import') });
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].headers['If-None-Match'], undefined);
});

test('trusted legacy data is loaded once, after ownership verification', async t => {
  const { sync, create, response } = setup(t);
  response.resolve(Response.json({ ...record, trustedLocal: true }));
  let reads = 0;
  const options = {
    backupKey: 'test',
    readLegacy: async () => {
      reads++;
      return { ...library, documents: [{ id: 'b', title: 'B' }] };
    },
    claim: async () => true,
  };
  const opened = await sync.open(options);
  assert.deepEqual(opened.documents.map(doc => doc.id), ['a', 'b']);
  assert.deepEqual(await create().open(options), opened);
  assert.equal(reads, 1);
});
