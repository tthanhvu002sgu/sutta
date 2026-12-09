const blocks = /^(P|DIV|H[1-6]|LI|TR|TD|TH|PRE|BLOCKQUOTE|SECTION|BR)$/;

export function createTextIndex(root) {
  let text = '';
  const spans = [];
  function visit(node) {
    if (node.nodeType === 3) {
      const start = text.length;
      text += node.data;
      if (node.length) spans.push({ node, start, end: text.length });
      return;
    }
    if (node.matches?.('script, style, [hidden], svg')) return;
    const block = blocks.test(node.tagName);
    if (block && text && !text.endsWith('\n')) text += '\n';
    node.childNodes.forEach(visit);
    if (block && text && !text.endsWith('\n')) text += '\n';
  }
  root.childNodes.forEach(visit);
  return { text, spans };
}

export function anchor(text, start, end) {
  return { start, quote: text.slice(start, end), before: text.slice(Math.max(0, start - 48), start), after: text.slice(end, end + 48) };
}

export function selectedPassage(root, range) {
  const { text, spans } = createTextIndex(root);
  const selected = spans.filter(({ node }) => range.intersectsNode(node));
  if (!selected.length) return null;
  const first = selected[0], last = selected.at(-1);
  const start = first.start + (range.startContainer === first.node ? range.startOffset : 0);
  const end = last.start + (range.endContainer === last.node ? range.endOffset : last.node.length);
  return text.slice(start, end).trim() ? anchor(text, start, end) : null;
}

export function locatePassage({ text, spans }, passage) {
  const { quote, before, after } = passage;
  if (!quote) return null;
  let start = passage.start;
  if (!text.startsWith(quote, start)) {
    const matches = [];
    for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) matches.push(i);
    if (matches.length === 1) start = matches[0];
    else {
      const nearby = matches.filter(i => (before && text.slice(0, i).endsWith(before)) ||
        (after && text.startsWith(after, i + quote.length)));
      if (nearby.length !== 1) return null;
      start = nearby[0];
    }
  }
  const end = start + quote.length;
  const first = spans.find(s => s.end > start);
  const last = spans.findLast(s => s.start < end);
  if (!first || !last) return null;
  const range = document.createRange();
  range.setStart(first.node, Math.max(0, start - first.start));
  range.setEnd(last.node, Math.min(last.node.length, end - last.start));
  return range;
}
