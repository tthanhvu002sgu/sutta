// Markdown parses \<br> as text and <br> as HTML. Allow only bare breaks.
export function remarkBreakTags() {
  function visit(node) {
    if (!node.children) return;
    node.children = node.children.flatMap(child => {
      if (child.type === 'html' && /^<br\s*\/?>$/i.test(child.value)) {
        return { type: 'break' };
      }
      if (child.type === 'text' && child.value.includes('<')) {
        const parts = child.value.split(/\\?<br\s*\/?>/i);
        if (parts.length > 1) {
          const result = [];
          parts.forEach((value, index) => {
            if (index) result.push({ type: 'break' });
            if (value) result.push({ type: 'text', value });
          });
          return result;
        }
      }
      visit(child);
      return child;
    });
  }
  return visit;
}
