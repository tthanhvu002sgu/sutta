import { get, setMany } from 'idb-keyval';
import { accountRequest } from './accountApi';
import { emptyLibrary, importLibrary, mergeLibraryChanges, sameLibrary } from './personalLibrary';

const PATH = '/api/me/library';

function cacheKey(account) {
  let tab = sessionStorage.getItem('sutta-sync-tab');
  if (!tab) {
    tab = crypto.randomUUID();
    sessionStorage.setItem('sutta-sync-tab', tab);
  }
  return `sutta-cloud:${account.id}:${tab}`;
}

export function createLibrarySync({ account, prepare, onLibrary, onStatus, checkSession }) {
  const key = cacheKey(account);
  const legacyKey = 'sutta-local-migration:' + account.id;
  let record;
  let draft;
  let remoteConflict;
  let stopped = false;
  let working;
  let timeout;

  const pending = () => !sameLibrary(record.library, draft);
  const report = status => { if (!stopped) onStatus(status); };
  const cache = async (migrated = false) => {
    if (stopped || !record) return;
    try {
      const entries = [[key, { record, draft }]];
      if (migrated) entries.push([legacyKey, true]);
      await setMany(entries);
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

  function getRemote(backupKey) {
    return accountRequest(PATH, {
      account, ...(backupKey ? { method: 'POST', headers: { Authorization: 'Bearer ' + backupKey } } : {}),
    }).then(result => ({ ...result, library: prepare(result.library) }));
  }

  function schedule() {
    clearTimeout(timeout);
    if (!stopped && !remoteConflict) timeout = setTimeout(() => void sync(false), 1200);
  }

  function change(next) {
    if (stopped || !record || sameLibrary(draft, next)) return;
    draft = next;
    void cache();
    report(remoteConflict ? 'conflict' : 'pending');
    schedule();
  }

  async function sync(pull = true) {
    if (stopped || !record || remoteConflict) return;
    if (working) return working;
    clearTimeout(timeout);
    working = (async () => {
      try {
        if (pull && !pending()) {
          report('checking');
          if (!processRemote(await getRemote())) return;
          await cache();
        }
        for (let attempt = 0; attempt < 3 && pending() && !stopped; attempt += 1) {
          const sending = draft;
          report('saving');
          try {
            const saved = await accountRequest(PATH, {
              account, method: 'PUT', body: sending, headers: { 'If-Match': `"${record.revision}"` },
            });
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
        if (error.status === 401) void checkSession();
        report(error.status === 413 ? 'limit' : 'offline');
      }
    })().finally(() => { working = null; });
    return working;
  }

  return {
    async open({ legacy, backupKey, claim }) {
      const [stored, migrated] = await Promise.all([
        get(key).catch(() => null), get(legacyKey).catch(() => false),
      ]);
      let remote;
      try {
        remote = await getRemote(migrated ? '' : backupKey);
      } catch (error) {
        if (error.status === 401) {
          void checkSession();
          throw error;
        }
        if (!stored) throw error;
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
      const trustedImport = remote?.trustedLocal && !migrated && legacy && !remoteConflict &&
        await claim().catch(() => false);
      if (trustedImport) draft = prepare(importLibrary(draft, legacy, () => crypto.randomUUID()));
      report(remoteConflict ? 'conflict' : !remote ? 'offline' : pending() ? 'pending' : 'synced');
      await cache(Boolean(trustedImport));
      return stopped ? null : draft;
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
