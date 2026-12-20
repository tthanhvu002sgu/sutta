import assert from 'node:assert/strict';
import { test } from 'node:test';
import { removeDocumentKeepingImages, resolveSummaryImages, unusedPastedImages } from '../src/utils/summaryImages.js';

const id = 'sutta-image:cb966179-5ad7-4f1a-880d-2fd864e37e67';
const source = 'data:image/png;base64,AAAA';
const doc = { summaryContent: '![Ảnh dán](' + id + ')' };
const copy = { summaryImages: { [id]: source, 'local.png': source } };

test('only offer valid pasted images whose Markdown reference was removed', () => {
  const images = { ...copy.summaryImages, 'sutta-image:broken': 'invalid' };
  assert.deepEqual(unusedPastedImages('', images), [id]);
  assert.deepEqual(unusedPastedImages(doc.summaryContent, images), []);
  assert.deepEqual(unusedPastedImages('text'), []);
});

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

test('deleting the source copy keeps the referenced image after saving and reopening', () => {
  const selected = { ...doc, id: 'a', summaryImages: { 'own.png': source } };
  const donor = { ...copy, id: 'b' };
  const remaining = removeDocumentKeepingImages([selected, donor], 'b');
  const reopened = JSON.parse(JSON.stringify(remaining));
  assert.deepEqual(reopened, [{ ...selected, summaryImages: { 'own.png': source, [id]: source } }]);
  assert.equal(selected.summaryImages[id], undefined);
  assert.equal(resolveSummaryImages(reopened[0], reopened)[id], source);
});

test('deletion never copies by filename, overwrites own images, or crosses public boundaries', () => {
  const donor = { ...copy, id: 'b' };
  const others = [
    { ...doc, id: 'public', apiRevision: 1 },
    { ...doc, id: 'own', summaryImages: { [id]: source + 'AAAA' } },
    { id: 'file', summaryContent: '![x](local.png)' },
  ];
  const remaining = removeDocumentKeepingImages([donor, ...others], donor.id);
  others.forEach((item, index) => assert.equal(remaining[index], item));
  assert.equal(removeDocumentKeepingImages([doc, { ...donor, apiRevision: 1 }], donor.id)[0], doc);
});
