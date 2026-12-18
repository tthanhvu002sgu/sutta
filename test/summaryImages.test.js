import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSummaryImages } from '../src/utils/summaryImages.js';

const id = 'sutta-image:cb966179-5ad7-4f1a-880d-2fd864e37e67';
const source = 'data:image/png;base64,AAAA';
const doc = { summaryContent: '![Ảnh dán](' + id + ')' };
const copy = { summaryImages: { [id]: source, 'local.png': source } };

test('recover a pasted image from a synced copy without modifying either document', () => {
  const images = resolveSummaryImages(doc, [doc, copy]);
  assert.deepEqual(images, { [id]: source });
  assert.equal(doc.summaryImages, undefined);
  assert.equal(resolveSummaryImages(doc, [doc])?.[id], undefined);
});

test('keep the current attachment and isolate public documents and local filenames', () => {
  const own = { ...doc, summaryImages: { [id]: source + 'AAAA' } };
  assert.equal(resolveSummaryImages(own, [copy, own]), own.summaryImages);
  assert.equal(resolveSummaryImages({ ...doc, apiRevision: 1 }, [copy])?.[id], undefined);
  assert.equal(resolveSummaryImages({ summaryContent: '![x](local.png)' }, [copy])?.['local.png'], undefined);
});
