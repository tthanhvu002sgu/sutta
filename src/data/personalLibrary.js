import { isSuttaBackup } from './backupFormat.js';

const preferenceTypes = {
  annotationColor: 'string',
  fontFamily: 'string',
  fontSize: 'number',
  annotationDisplay: 'string',
  theme: 'string',
  lineHeight: 'number',
  letterSpacing: 'number',
  paddingX: 'number',
  readingMode: 'string',
  markdownEnabled: 'boolean',
  librarySortOrder: 'string',
  libraryTypeFilter: 'string',
};

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && equal(a[key], b[key]));
}

export const emptyLibrary = { documents: [], hiddenIds: [], positions: {}, preferences: {} };

export function readingPreferences(settings) {
  return Object.fromEntries(Object.entries(settings || {}).filter(([key, value]) =>
    Object.hasOwn(preferenceTypes, key) && typeof value === preferenceTypes[key] &&
    (key !== 'libraryTypeFilter' || ['all', 'docs', 'sutta'].includes(value)) &&
    (typeof value !== 'number' || Number.isFinite(value))
  ));
}

export function normalizeLibrary(value) {
  if (!isRecord(value) || !isSuttaBackup(value.documents) ||
      !Array.isArray(value.hiddenIds) || !value.hiddenIds.every(id => typeof id === 'string') ||
      !isRecord(value.positions) || !isRecord(value.preferences)) return null;

  const positions = Object.fromEntries(Object.entries(value.positions).filter(([, position]) =>
    typeof position === 'number' && Number.isFinite(position)
  ));
  return {
    documents: value.documents,
    hiddenIds: [...new Set(value.hiddenIds)],
    positions,
    preferences: readingPreferences(value.preferences),
  };
}

// Explicit imports preserve both copies of a document when its contents differ.
export function importLibrary(current, incoming, newId) {
  const documents = new Map(current.documents.map(doc => [doc.id, doc]));
  const positions = { ...current.positions };
  const hiddenIds = new Set([...current.hiddenIds, ...incoming.hiddenIds]);
  const incomingIds = new Set(incoming.documents.map(doc => doc.id));
  for (const { scrollPosition, apiRevision, ...doc } of incoming.documents) {
    const existing = documents.get(doc.id);
    // The public API can supply the current version of an unchanged public document.
    if (apiRevision !== undefined && !existing) {
      documents.set(doc.id, { ...doc, apiRevision });
    } else if (apiRevision === undefined && (!existing || existing.apiRevision !== undefined)) {
      documents.set(doc.id, doc);
    } else if (apiRevision === undefined && !equal(doc, withoutPosition(existing))) {
      const id = newId();
      documents.set(id, { ...doc, id, title: doc.title + ' (bản nhập)' });
      const position = incoming.positions[doc.id] ?? scrollPosition;
      if (Number.isFinite(position)) positions[id] = position;
      continue;
    }
    const position = incoming.positions[doc.id] ?? scrollPosition;
    if (Number.isFinite(position)) positions[doc.id] = position;
  }
  for (const [id, position] of Object.entries(incoming.positions)) {
    if (!incomingIds.has(id)) Object.defineProperty(positions, id, {
      value: position, enumerable: true, configurable: true, writable: true,
    });
  }
  for (const id of documents.keys()) hiddenIds.delete(id);
  return { documents: [...documents.values()], hiddenIds: [...hiddenIds], positions, preferences: {
    ...current.preferences, ...incoming.preferences,
  } };
}

function withoutPosition(doc) {
  if (!Object.hasOwn(doc, 'scrollPosition')) return doc;
  const copy = { ...doc };
  delete copy.scrollPosition;
  return copy;
}

export function sameLibrary(a, b) {
  return equal(a, b);
}

export function mergeLibraryChanges(base, local, remote, preference) {
  let conflict = false;
  const mergeMap = (previous, draft, latest) => {
    const entries = [];
    for (const key of new Set([...Object.keys(draft), ...Object.keys(latest), ...Object.keys(previous)])) {
      const before = Object.hasOwn(previous, key) ? previous[key] : undefined;
      const here = Object.hasOwn(draft, key) ? draft[key] : undefined;
      const there = Object.hasOwn(latest, key) ? latest[key] : undefined;
      let value = here;
      if (equal(here, before)) value = there;
      else if (!equal(there, before) && !equal(here, there)) {
        conflict = true;
        if (preference === 'remote') value = there;
      }
      if (value !== undefined) entries.push([key, value]);
    }
    return Object.fromEntries(entries);
  };
  const index = library => Object.fromEntries([
    ...library.hiddenIds.map(id => [id, null]),
    ...library.documents.map(doc => [doc.id, doc]),
  ]);
  const changes = Object.entries(mergeMap(index(base), index(local), index(remote)));
  const documents = changes.flatMap(([, doc]) => doc ? [doc] : []);
  const hiddenIds = changes.flatMap(([id, doc]) => doc ? [] : [id]);
  // Reading progress can change independently on each device. Keep the current device's
  // progress if both advanced the same document.
  const positions = { ...remote.positions };
  for (const id of new Set([...Object.keys(base.positions), ...Object.keys(local.positions)])) {
    if (local.positions[id] === base.positions[id]) continue;
    if (Object.hasOwn(local.positions, id)) Object.defineProperty(positions, id, {
      value: local.positions[id], enumerable: true, configurable: true, writable: true,
    });
    else delete positions[id];
  }
  const preferences = mergeMap(base.preferences, local.preferences, remote.preferences);
  return conflict && !preference ? null : { documents, hiddenIds, positions, preferences };
}
