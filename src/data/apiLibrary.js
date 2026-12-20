import { get, set } from 'idb-keyval';
import { contentType } from './contentType.js';
import { initialSuttas } from './initialData.js';
import { publicSamples } from './publicSuttas.js';
import { textToHtml } from '../utils/markdownHtml.js';

const samples = new Map(initialSuttas.map(sutta => [sutta.id, sutta]));
const sampleTexts = new Map(publicSamples.map(sutta => [sutta.id, sutta.text]));

const catalogKey = 'sutta-public-catalog';
let startupCatalog;

export function preloadPublicLibrary() {
  startupCatalog = fetchCatalog();
}

export function loadPublicLibrary() {
  const catalog = startupCatalog ?? fetchCatalog();
  // Share the startup request through React's development effect replay.
  queueMicrotask(() => { startupCatalog = undefined; });
  return catalog;
}

export async function cachedPublicRecord(id) {
  const records = await get(catalogKey).catch(() => null);
  return records?.find(record => record.id === id);
}

async function fetchCatalog() {
  try {
    const response = await fetch('/api/suttas?include=content', { signal: AbortSignal.timeout(2500) });
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      const { suttas } = await response.json();
      if (Array.isArray(suttas)) {
        void set(catalogKey, suttas).catch(() => {});
        return suttas;
      }
    }
  } catch {
    // Keep the local library available offline.
  }
  return [];
}

function isUnchangedSample(sutta, sample) {
  if (!sample) return false;
  return Object.keys(sutta).filter(key => key !== 'scrollPosition').length === Object.keys(sample).length &&
    Object.keys(sample).every(key => JSON.stringify(sutta[key]) === JSON.stringify(sample[key]));
}

export function privateDocuments(documents) {
  return documents.filter(doc => doc.apiRevision === undefined && !isUnchangedSample(doc, samples.get(doc.id)));
}

function toReaderSutta(record, sample) {
  const keepSections = sample && record.format === 'plain' && record.text === sampleTexts.get(record.id);
  return {
    id: record.id,
    type: contentType(record),
    title: record.title,
    subtitle: record.subtitle,
    createdAt: record.createdAt,
    summaryContent: record.summary,
    content: keepSections ? sample.content : [],
    annotations: keepSections ? sample.annotations : {},
    ...(keepSections ? {} : { htmlContent: textToHtml(record.text, { enableMarkdown: false }) }),
    apiFormat: record.format,
    apiRevision: record.revision,
  };
}

export function mergePublicLibrary(local, records, hiddenIds) {
  const library = new Map(local.map(sutta => [sutta.id, sutta]));
  const hidden = new Set(hiddenIds);
  for (const record of records) {
    if (hidden.has(record.id)) continue;
    const existing = library.get(record.id);
    if (existing?.apiRevision === record.revision) continue;
    const sample = samples.get(record.id);
    if (existing && existing.apiRevision === undefined && !isUnchangedSample(existing, sample)) continue;
    const sutta = toReaderSutta(record, sample);
    if (existing?.scrollPosition !== undefined) sutta.scrollPosition = existing.scrollPosition;
    library.set(record.id, sutta);
  }
  return [...library.values()];
}

export function asLocalSutta(sutta) {
  const copy = { ...sutta };
  delete copy.apiRevision;
  return copy;
}
