import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatInlineMarkdownInHtml as inline, textToHtml } from '../src/utils/markdownHtml.js';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { remarkBreakTags } from '../src/utils/remarkBreakTags.js';

test('reader and summary render escaped breaks in tables without changing code', () => {
  const source = '| Pāli |\n| --- |\n| \\<br>(11) *Ahaṃ nu khosmi?*\\<br>(12) *No nu khosmi?*<br />`<br>` |';
  const summary = renderToStaticMarkup(createElement(Markdown, {
    remarkPlugins: [remarkGfm, remarkBreakTags],
  }, source));
  for (const html of [textToHtml(source), summary]) {
    assert.equal(html.match(/<br\s*\/?>/g)?.length, 3, html);
    assert.match(html, /<em>Ahaṃ nu khosmi\?<\/em><br\s*\/?>\s*\(12\)/);
    assert.match(html, /<code>&lt;br&gt;<\/code>/);
  }
  assert.equal(inline('a&lt;br&gt;b'), 'a<br>b');
});

test('reader preserves math source over repeated formatting', () => {
  const tex = String.raw`$X_i \Longrightarrow Y_j$`;
  const html = inline('**Định lý** ' + tex);
  assert.equal(html, '<strong>Định lý</strong> <span class="sutta-math">' + tex + '</span>');
  assert.equal(inline(html), html);
  assert.equal(inline('`$x$`'), '<code>$x$</code>');
  assert.equal(inline('Giá $5 và $10'), 'Giá $5 và $10');
  assert.match(inline('[*Yathābhūta* $x$](#a)'), /<em>Yathābhūta<\/em> <span class="sutta-math">\$x\$<\/span><\/a>/);
});

test('display formulas work on one line and across paragraphs', () => {
  assert.equal(textToHtml('$$\nx < y\n$$'), textToHtml('$$x < y$$'));
  assert.match(textToHtml('$$\nx < y\n$$'), /sutta-math display/);
  assert.doesNotMatch(textToHtml('$$\nx < y'), /sutta-math/);
  assert.doesNotMatch(textToHtml('$$x$$', { enableMarkdown: false }), /sutta-math/);
});

test('pasted tables retain math, plain text and fenced code stay intact', () => {
  const source = 'Ký hiệu\tNghĩa\n$X$\tDuyên\n$Y$\tQuả\nSau bảng';
  assert.match(textToHtml(source), /<th>Ký hiệu<\/th>.*sutta-math.*<\/table>.*<p class="sutta-paragraph">Sau bảng/);
  assert.doesNotMatch(textToHtml(source, { enableMarkdown: false }), /<table/);
  assert.doesNotMatch(textToHtml('```\n' + source + '\n```'), /<table|sutta-math/);
});

test('long Vietnamese and Pāḷi chains wrap only between complete labels', async () => {
  const { mathChain } = await import('../src/utils/mathChain.js');
  const source = String.raw`\text{Giới } (\textit{Sīla}) \Longrightarrow \dots \Longrightarrow \mathbf{\text{Như thật tri kiến } (\textit{Yathābhūtañāṇadassana})} \Longrightarrow \text{Giải thoát } (\textit{Vimutti})`;
  const parts = mathChain(source);
  assert.deepEqual(parts.map(x => x.text), ['Giới', '…', 'Như thật tri kiến', 'Giải thoát']);
  assert.equal(parts[2].bold, true);
  assert.equal(parts[2].term, 'Yathābhūtañāṇadassana');
  assert.equal(mathChain(String.raw`\underbrace{\text{A} \Longrightarrow \text{B}}`), null);
  const single = '$$' + source + '$$';
  assert.equal(textToHtml(single.replace(' (', '\n(')), textToHtml(single));
  assert.equal(inline(single.replace(' (', '<br>(')), inline(single));
  assert.equal(inline('$$ ' + source + ' $$'), inline(single));
  assert.doesNotMatch(textToHtml('$$unfinished\n$X$\n$$'), /sutta-math display/);
});
