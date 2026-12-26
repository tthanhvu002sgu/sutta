import test from 'node:test';
import assert from 'node:assert/strict';
import {
  titleFromFileName,
  isSupportedImportFile,
  buildImportedSutta,
  buildImportedSuttas,
} from '../src/utils/suttaImport.js';

test('titleFromFileName strips only the last extension', () => {
  assert.equal(titleFromFileName('Kinh-Phap-Cu.md'), 'Kinh-Phap-Cu');
  assert.equal(titleFromFileName('MN.01.Mulapariyaya.txt'), 'MN.01.Mulapariyaya');
  assert.equal(titleFromFileName('plain-name'), 'plain-name');
  assert.equal(titleFromFileName('.hidden'), '.hidden');
});

test('isSupportedImportFile accepts .md, .txt, .markdown, and text/* MIME types', () => {
  assert.equal(isSupportedImportFile({ name: 'a.md', type: '' }), true);
  assert.equal(isSupportedImportFile({ name: 'b.TXT', type: '' }), true);
  assert.equal(isSupportedImportFile({ name: 'c.markdown', type: '' }), true);
  assert.equal(isSupportedImportFile({ name: 'notes', type: 'text/plain' }), true);
  assert.equal(isSupportedImportFile({ name: 'photo.png', type: 'image/png' }), false);
  assert.equal(isSupportedImportFile({ name: 'book.pdf', type: 'application/pdf' }), false);
});

test('buildImportedSuttas creates unique IDs, preserves order, and skips empty entries', () => {
  const suttas = buildImportedSuttas(
    [
      { title: 'Bai 1', text: '# Chuong 1\nNoi dung 1' },
      { title: 'Empty', text: '   \n\t  ' },
      { title: '   ', text: 'Missing title' },
      { title: 'Bai 2', text: 'Noi dung 2' },
      { title: 'Bai 3', text: 'Noi dung 3' },
    ],
    { type: 'docs', formatMode: 'markdown', createdAt: '2026-01-01T00:00:00.000Z' }
  );

  assert.equal(suttas.length, 3);
  assert.deepEqual(
    suttas.map(s => s.title),
    ['Bai 1', 'Bai 2', 'Bai 3']
  );
  assert.equal(new Set(suttas.map(s => s.id)).size, 3);
  assert.ok(suttas.every(s => s.type === 'docs'));
  assert.equal(suttas[0].markdownSource, '# Chuong 1\nNoi dung 1');
  assert.equal(suttas[0].content[0].heading, 'Chuong 1');
});

test('buildImportedSutta omits markdownSource in plain mode', () => {
  const sutta = buildImportedSutta({
    title: 'Plain',
    subtitle: 'Sub',
    text: 'Dong 1\nDong 2',
    type: 'sutta',
    formatMode: 'plain',
  });

  assert.ok(sutta);
  assert.equal(sutta.type, 'sutta');
  assert.equal(sutta.subtitle, 'Sub');
  assert.equal(sutta.markdownSource, undefined);
  assert.equal(sutta.content[0].blocks.length, 2);
});
