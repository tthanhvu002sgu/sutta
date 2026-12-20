export function isSummaryImageSource(source) {
  return typeof source === 'string' && /^data:image\/[\w.+-]+;base64,/i.test(source);
}

export function getSummaryImageSource(images, url) {
  const source = Object.hasOwn(images || {}, url) ? images[url] : '';
  return isSummaryImageSource(source) ? source : '';
}

// An edit can remove the Markdown without removing its attachment. Offer
// these images only in the editor, since removal may have been intentional.
export function unusedPastedImages(content, images) {
  const urls = Object.keys(images || {}).filter(url => url.startsWith('sutta-image:') && getSummaryImageSource(images, url));
  if (!urls.length) return [];
  const used = new Set(content.match(/sutta-image:[a-z\d-]+/gi));
  return urls.filter(url => !used.has(url));
}

// Image maps are replaced immutably on paste and attachment. Reading
// positions and ordinary text edits keep the existing map.
export function hasNewSummaryImages(previous, documents) {
  if (documents === previous) return false;
  let byId;
  return documents.some((doc, index) => {
    if (!doc.summaryImages) return false;
    if (previous?.[index]?.id === doc.id) return previous[index].summaryImages !== doc.summaryImages;
    byId ??= new Map(previous?.map(item => [item.id, item.summaryImages]));
    return byId.get(doc.id) !== doc.summaryImages;
  });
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

// A preview can be borrowing a pasted image from the copy being deleted.
// Keep only the UUIDs still referenced by another private document.
export function removeDocumentKeepingImages(documents, id) {
  const removed = documents.find(doc => doc.id === id);
  const remaining = documents.filter(doc => doc.id !== id);
  if (!removed?.summaryImages || removed.apiRevision !== undefined) return remaining;
  return remaining.map(doc => {
    const summaryImages = resolveSummaryImages(doc, [removed]);
    return summaryImages === doc.summaryImages ? doc : { ...doc, summaryImages };
  });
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
