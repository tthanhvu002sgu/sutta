export function isSummaryImageSource(source) {
  return typeof source === 'string' && /^data:image\/[\w.+-]+;base64,/i.test(source);
}

export function getSummaryImageSource(images, url) {
  const source = Object.hasOwn(images || {}, url) ? images[url] : '';
  return isSummaryImageSource(source) ? source : '';
}

export function readSummaryImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function insertSummaryImages(content, { from, to }, images) {
  const before = content.slice(0, from);
  const after = content.slice(to);
  const prefix = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
  const suffix = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const markdown = Object.keys(images).map(url => `![Ảnh dán](${url})`).join('\n\n');
  return `${prefix}${markdown}${suffix}`;
}
