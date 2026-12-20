import { get, getMany, setMany, update } from 'idb-keyval';
import { initialSuttas } from './initialData';
import { privateDocuments } from './apiLibrary';
import { isSuttaBackup } from './backupFormat';
import { readingPreferences } from './personalLibrary';

const LOCAL_OWNER_KEY = 'sutta-legacy-browser-owner';

// Most signed-in visits only need to know whether a legacy import is possible.
export async function readBrowserBackupKey(accountId) {
  const [owner, stored] = await getMany([LOCAL_OWNER_KEY, 'sutta-settings']);
  if (owner && owner !== accountId) return;
  const older = localStorage.getItem('sutta-settings');
  return (older ? JSON.parse(older) : stored)?.backupKey?.trim();
}

export async function readBrowserLibrary(accountId) {
  const owner = await get(LOCAL_OWNER_KEY);
  if (owner && accountId && owner !== accountId) return null;
  const prefix = owner && !accountId ? 'sutta-guest-' : 'sutta-';
  const olderDocuments = prefix === 'sutta-' && localStorage.getItem('sutta-suttas');
  const olderSettings = prefix === 'sutta-' && localStorage.getItem('sutta-settings');
  const [storedDocuments, storedSettings, storedPositions, storedHidden] = await getMany([
    prefix + 'suttas', prefix + 'settings', prefix + 'positions', prefix + 'hidden-api-ids',
  ]);
  const documents = olderDocuments ? JSON.parse(olderDocuments) : storedDocuments;
  const settings = olderSettings ? JSON.parse(olderSettings) : storedSettings;
  const positions = storedPositions || {};
  if (!isSuttaBackup(documents) && documents != null) throw new Error('Thư viện trên máy không đúng định dạng.');
  if (olderDocuments || olderSettings) {
    const entries = [];
    if (olderDocuments) entries.push(['sutta-suttas', documents]);
    if (olderSettings) entries.push(['sutta-settings', settings]);
    await setMany(entries);
    if (olderDocuments) localStorage.removeItem('sutta-suttas');
    if (olderSettings) localStorage.removeItem('sutta-settings');
  }
  const hiddenIds = storedHidden ?? (documents
    ? initialSuttas.filter(sample => !documents.some(doc => doc.id === sample.id)).map(sample => sample.id)
    : []);
  return { documents, settings, positions, hiddenIds, prefix };
}

export async function claimBrowserLibrary(accountId) {
  let claimed;
  await update(LOCAL_OWNER_KEY, owner => {
    claimed = !owner || owner === accountId;
    return owner || accountId;
  });
  return claimed;
}

export function importableBrowserLibrary({ documents, settings, positions, hiddenIds }) {
  const readingPositions = Object.fromEntries((documents || [])
    .filter(doc => Number.isFinite(doc.scrollPosition))
    .map(doc => [doc.id, doc.scrollPosition]));
  return {
    documents: privateDocuments(documents || []), hiddenIds,
    positions: { ...readingPositions, ...positions }, preferences: readingPreferences(settings),
  };
}

export async function readAccountSettings(id) {
  return await get('sutta-device-settings:' + id) || {};
}

export async function readBrowserAudio(key, accountId, suttaId) {
  const stored = await get(key);
  if (stored !== undefined || !accountId) return stored;
  if (await get(LOCAL_OWNER_KEY) === accountId) return get('sutta-audio-' + suttaId);
  return undefined;
}
