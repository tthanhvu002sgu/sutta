import { get, setMany } from 'idb-keyval';
import { accountRequest } from './accountApi.js';
import { emptyLibrary, importLibrary, mergeLibraryChanges, sameLibrary } from './personalLibrary.js';
import { hasNewSummaryImages } from '../utils/summaryImages.js';

const PATH = '/api/me/library';
const TARGET_BATCH_BYTES = 3 * 1024 ** 2;

function separateDocuments(documents) {
  const batches = [];
  let size = 0;
  let batch = [];
  for (const doc of documents) {
    const bytes = new Blob([JSON.stringify(doc)]).size + 1;
    if (batch.length && size + bytes > TARGET_BATCH_BYTES) {
      batches.push(batch);
      batch = [];
      size = 0;
    }
    batch.push(doc);
    size += bytes;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

function cacheKey(account) {
  let tab = sessionStorage.getItem('sutta-sync-tab');
  if (!tab) {
    tab = crypto.randomUUID();
    sessionStorage.setItem('sutta-sync-tab', tab);
  }
  return `sutta-cloud:${account.id}:${tab}`;
}

function changedPositions(previous, next) {
  return Object.fromEntries(
    [...new Set([...Object.keys(previous), ...Object.keys(next)])]
      .filter(id => !Object.hasOwn(previous, id) || !Object.hasOwn(next, id) || previous[id] !== next[id])
      .map(id => [id, Object.hasOwn(next, id) ? next[id] : null])
  );
}

export function createLibrarySync({ account, prepare, onLibrary, onStatus, checkSession }) {
  const key = cacheKey(account);
  const latestKey = 'sutta-latest-tab:' + account.id;
  let needsRefresh = false;
  const legacyKey = 'sutta-local-migration:' + account.id;
  let record;
  let draft;
  let cachedRecord;
  let cachedDraft;
  let remoteConflict;
  let stopped = false;
  let working;
  let timeout;
  let transfer;

  const pending = () => !sameLibrary(record.library, draft);
  const report = (status, detail = '') => { if (!stopped) onStatus(status, detail); };
  const reportError = error => {
    if (error.status === 401) void checkSession();
    if (error.status === 413) return report('limit');
    if (!error.status && error.name === 'TimeoutError') return report('timeout');
    if (!error.status) return report('offline');
    const id = error.requestId ? ` · Mã tra cứu ${error.requestId}` : '';
    return report('server-error', `${error.message} (HTTP ${error.status})${id}`);
  };
  const cache = async (migrated = false) => {
    if (stopped || !record || (!migrated && record === cachedRecord && draft === cachedDraft)) return;
    const snapshot = { record, draft };
    try {
      const entries = [[key, snapshot], [latestKey, key]];
      if (migrated) entries.push([legacyKey, true]);
      await setMany(entries);
      cachedRecord = snapshot.record;
      cachedDraft = snapshot.draft;
    } catch {
      report('device-error');
    }
  };

  function processRemote(remote, preference) {
    if (record.revision === remote.revision && !preference) return true;
    const merged = pending()
      ? mergeLibraryChanges(record.library, draft, remote.library, preference)
      : remote.library;
    if (!merged) {
      remoteConflict = remote;
      report('conflict');
      return false;
    }
    remoteConflict = null;
    record = remote;
    const changed = !sameLibrary(draft, merged);
    draft = merged;
    if (changed && !stopped) onLibrary(draft);
    return true;
  }

  async function getRemote(backupKey, previousRevision) {
    const headers = {};
    if (backupKey) headers.Authorization = 'Bearer ' + backupKey;
    else if (previousRevision !== undefined) headers['If-None-Match'] = `"${previousRevision}"`;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await accountRequest(PATH + '?paged=1', { account, headers, method: backupKey ? 'POST' : 'GET' });
      if (!result) return null;
      if (!result.parts) return { ...result, library: prepare(result.library) };
      const batches = [];
      try {
        // Bound concurrency and preserve server order even when parts arrive out of order.
        for (let start = 0; start < result.parts; start += 4) {
          const count = Math.min(4, result.parts - start);
          batches.push(...await Promise.all(Array.from({ length: count }, (_, offset) =>
            accountRequest(`${PATH}?revision=${result.revision}&part=${start + offset}`, { account })
          )));
        }
        const documents = batches.flatMap(batch => batch.documents);
        return { ...result, library: prepare({ ...result.library, documents }) };
      } catch (error) {
        if (error.status !== 412 || attempt > 0) throw error;
      }
    }
  }

  async function saveRemote(library, revision) {
    const headers = { 'If-Match': `"${revision}"` };
    const previous = record.library;
    if (sameLibrary(previous.documents, library.documents) &&
        sameLibrary(previous.hiddenIds, library.hiddenIds) &&
        sameLibrary(previous.preferences, library.preferences)) {
      transfer = null;
      const positions = changedPositions(previous.positions, library.positions);
      return accountRequest(PATH + '?positions=1', { account, method: 'PUT', headers, body: { positions } });
    }
    if (transfer?.library !== library) {
      transfer = { library, batches: separateDocuments(library.documents), token: crypto.randomUUID(), uploaded: 0 };
    }
    const { batches, token } = transfer;
    if (batches.length <= 1) {
      const saved = await accountRequest(PATH, { account, method: 'PUT', body: library, headers });
      transfer = null;
      return saved;
    }
    const path = `${PATH}?upload=${token}`;
    for (let index = transfer.uploaded; index < batches.length; index += 1) {
      if (stopped) throw new DOMException('Phiên đồng bộ đã đóng.', 'AbortError');
      await accountRequest(path + '&part=' + index, {
        account, method: 'PUT', body: { documents: batches[index] },
      });
      transfer.uploaded = index + 1;
      report('saving', `Đã gửi ${transfer.uploaded}/${batches.length} phần thư viện…`);
    }
    try {
      const saved = await accountRequest(path, {
        account, method: 'POST', headers, body: { ...library, documents: [], parts: batches.length },
      });
      transfer = null;
      return saved;
    } catch (error) {
      if (error.status === 409) transfer = null;
      throw error;
    }
  }

  function schedule() {
    clearTimeout(timeout);
    if (!stopped && !remoteConflict) timeout = setTimeout(() => void sync(false), 1200);
  }

  function change(next) {
    if (stopped || !record || sameLibrary(draft, next)) return;
    const attached = hasNewSummaryImages(draft.documents, next.documents);
    draft = next;
    void cache();
    report(remoteConflict ? 'conflict' : 'pending');
    // A newly opened tab can only reuse the last confirmed revision.
    if (attached) void sync(false);
    else schedule();
  }

  async function sync(pull = true) {
    if (stopped || !record || remoteConflict) return;
    if (working) return working;
    clearTimeout(timeout);
    working = (async () => {
      try {
        if (pull && (needsRefresh || !pending())) {
          report('checking');
          const remote = await getRemote(undefined, record.revision);
          needsRefresh = false;
          if (remote && !processRemote(remote)) return;
          await cache();
        }
        for (let attempt = 0; attempt < 3 && pending() && !stopped; attempt += 1) {
          const sending = draft;
          report('saving');
          try {
            const saved = await saveRemote(sending, record.revision);
            record = { revision: saved.revision, library: sending };
          } catch (error) {
            if (error.status !== 412) throw error;
            if (!processRemote(await getRemote())) return;
          }
          await cache();
        }
        report(pending() ? 'pending' : 'synced');
        if (pending()) schedule();
      } catch (error) {
        reportError(error);
      }
    })().finally(() => { working = null; });
    return working;
  }

  return {
    async open({ readLegacy, backupKey, claim, canOpen = () => true }) {
      const [local, migrated, latest] = await Promise.all([
        get(key).catch(() => null), get(legacyKey).catch(() => false), get(latestKey).catch(() => null),
      ]);
      if (stopped) return null;
      // A new tab may reuse confirmed data, never another tab's unsent edits.
      let stored = local;
      if (!local && latest?.startsWith(`sutta-cloud:${account.id}:`) && latest !== key) {
        const other = await get(latest).catch(() => null);
        if (other?.record) stored = { record: other.record, draft: other.record.library };
      }
      if (stopped) return null;
      cachedRecord = stored?.record;
      cachedDraft = stored?.draft;
      if (local?.record && !latest) {
        // Index snapshots created before cross-tab reuse was introduced.
        void setMany([[latestKey, key]]).catch(() => {});
      }
      const migrationKey = migrated ? '' : backupKey;
      if (stored?.record && !migrationKey && await canOpen(stored.draft || stored.record.library)) {
        if (stopped) return null;
        record = stored.record;
        draft = stored.draft || record.library;
        needsRefresh = true;
        return draft;
      }
      let remote;
      let remoteError;
      try {
        remote = await getRemote(migrationKey, stored?.record?.revision);
      } catch (error) {
        if (error.status === 401) {
          void checkSession();
          throw error;
        }
        if (!stored) throw error;
        remoteError = error;
      }
      if (stopped) return null;
      record = stored?.record || remote || { revision: 0, library: prepare(emptyLibrary) };
      draft = stored?.draft || record.library;
      // Apply the initial draft only once through the provider after loading its public catalog.
      const initialRemote = remote && remote.revision !== record.revision;
      if (initialRemote) {
        const merged = pending() ? mergeLibraryChanges(record.library, draft, remote.library) : remote.library;
        if (merged) {
          record = remote;
          draft = merged;
        } else {
          remoteConflict = remote;
        }
      }
      const legacy = remote?.trustedLocal && migrationKey && !remoteConflict && await readLegacy?.();
      if (stopped) return null;
      const trustedImport = legacy && await claim().catch(() => false);
      if (trustedImport) draft = prepare(importLibrary(draft, legacy, () => crypto.randomUUID()));
      if (remoteError) reportError(remoteError);
      else report(remoteConflict ? 'conflict' : pending() ? 'pending' : 'synced');
      await cache(Boolean(trustedImport));
      return stopped ? null : draft;
    },
    // Start after the provider has applied the initial draft and selected the URL target.
    start() {
      if (record && (needsRefresh || pending())) return sync(needsRefresh);
    },
    change,
    importFromDevice(library) {
      if (stopped || !record) return;
      change(prepare(importLibrary(draft, library, () => crypto.randomUUID())));
      onLibrary(draft);
    },
    async resolve(preference) {
      if (!remoteConflict || stopped) return;
      processRemote(remoteConflict, preference);
      await cache();
      await sync(false);
    },
    sync,
    stop() {
      stopped = true;
      clearTimeout(timeout);
    },
  };
}
