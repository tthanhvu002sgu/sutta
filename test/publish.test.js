import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createSuttaApi } from '../server/suttaApi.js';
import { checkPublication, publication, publish } from '../src/data/publish.js';

test('publish a local document and update only the reviewed revision', async t => {
  const records = new Map();
  const handle = createSuttaApi({
    key: 'test-key',
    store: {
      get: id => records.get(id),
      list: () => [...records.values()],
      save: record => records.set(record.id, record),
    },
  });
  const server = createServer((req, res) => handle(req, res, req.url.split('/')[3]));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const request = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, options) => request(origin + url, options));

  const doc = publication({
    id: 'sutta-test', title: 'Bài kinh', annotations: { note: 'private' },
    summaryContent: 'private', htmlContent: 'private', scrollPosition: 42,
  }, 'Văn bản');
  assert.deepEqual(doc, { id: 'sutta-test', title: 'Bài kinh', subtitle: '', type: 'sutta', text: 'Văn bản', format: 'plain' });
  assert.equal(await checkPublication(doc.id), null);
  await assert.rejects(publish(doc, 'wrong', null), /không đúng/);
  assert.equal(records.size, 0);
  await assert.rejects(publish({ ...doc, type: 'other' }, 'test-key', null), /type must be/);
  await publish(doc, 'test-key', null);
  const list = await (await fetch('/api/suttas')).json();
  assert.ok(list.suttas.some(item => item.id === doc.id && item.type === 'sutta' && !('text' in item)));
  const current = await checkPublication(doc.id);
  assert.equal(current.etag, '"1"');
  records.get(doc.id).summary = 'existing public summary';
  await publish({ ...doc, type: 'docs', text: 'Updated' }, 'test-key', current);
  await assert.rejects(publish(doc, 'test-key', current), /đã thay đổi/);
  const result = await (await fetch('/api/suttas/sutta-test')).json();
  assert.equal(result.type, 'docs');
  assert.equal(result.text, 'Updated');
  assert.equal(result.summary, 'existing public summary');
  assert.equal(result.revision, 2);
});
