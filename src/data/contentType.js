export const typeLabels = { sutta: 'Sutta', docs: 'Tài liệu' };

export function contentType(item) {
  return item.type === 'docs' ? 'docs' : 'sutta';
}
