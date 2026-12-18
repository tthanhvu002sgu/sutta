export function isSummaryImageSource(source) {
  return typeof source === 'string' && /^data:image\/[\w.+-]+;base64,/i.test(source);
}

export function getSummaryImageSource(images, url) {
  const source = Object.hasOwn(images || {}, url) ? images[url] : '';
  return isSummaryImageSource(source) ? source : '';
}

// Imported copies can retain the attachment even when the selected copy
// contains only its Markdown reference. Never match by filename or alt text.
export function resolveSummaryImages(doc, documents) {
  let images = doc.summaryImages;
  if (doc.apiRevision !== undefined || !doc.summaryContent?.includes('sutta-image:')) return images;
  const references = doc.summaryContent.match(/sutta-image:[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/gi);
  for (const url of new Set(references)) {
    if (getSummaryImageSource(images, url)) continue;
    const copy = documents.find(other => other.apiRevision === undefined && getSummaryImageSource(other.summaryImages, url));
    if (!copy) continue;
    if (images === doc.summaryImages) images = { ...images };
    images[url] = copy.summaryImages[url];
  }
  return images;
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
