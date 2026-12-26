import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { set, setMany } from 'idb-keyval';
import { initialSuttas } from '../data/initialData';
import { asLocalSutta, cachedPublicRecord, loadPublicLibrary, mergePublicLibrary, privateDocuments } from '../data/apiLibrary';
import { isSuttaBackup } from '../data/backupFormat';
import { claimBrowserLibrary, importableBrowserLibrary, readAccountSettings, readBrowserBackupKey, readBrowserLibrary } from '../data/browserLibrary';
import { readingPreferences } from '../data/personalLibrary';
import { createLibrarySync } from '../data/librarySync';
import { defaultFontSize } from '../utils/readerDefaults';
import { hasNewSummaryImages, removeDocumentKeepingImages } from '../utils/summaryImages';

const AppContext = createContext(null);

const DEFAULT_SETTINGS = {
  annotationColor: '#b53324',
  fontFamily: 'Lora',
  fontSize: defaultFontSize(),
  annotationDisplay: 'popup',
  githubToken: '',
  gistId: '',
  backupKey: '',
  theme: 'light',
  lineHeight: 1.6,
  letterSpacing: 0.01,
  paddingX: 15,
  readingMode: 'scroll',
  markdownEnabled: true,
  librarySortOrder: 'newest',
  libraryTypeFilter: 'all',
};

function prepareLibrary(library) {
  return {
    ...library,
    documents: privateDocuments(library.documents),
    preferences: readingPreferences({ ...DEFAULT_SETTINGS, ...library.preferences }),
  };
}

function withPublicLibrary(library, publicLibrary) {
  const ids = new Set([...library.documents.map(doc => doc.id), ...library.hiddenIds]);
  const samples = initialSuttas.filter(doc => !ids.has(doc.id));
  return mergePublicLibrary([...library.documents, ...samples], publicLibrary, library.hiddenIds);
}

// Helper: Parse URL parameters and hash
function parseUrlState() {
  const hash = window.location.hash || '';
  if (!hash || hash === '#/' || hash === '#') return null;

  const [hashPath, queryString] = hash.split('?');
  const path = hashPath.replace(/^#\/?/, '');
  const params = new URLSearchParams(queryString || '');

  const result = {
    view: null,
    suttaId: null,
    showSummary: null,
    settingsOverride: {},
  };

  if (path === 'settings') {
    result.view = 'settings';
  } else {
    const suttaId = path.replace(/^sutta\//, '').trim();
    if (suttaId) {
      result.view = 'reader';
      result.suttaId = suttaId;
    }
  }

  const tab = params.get('tab');
  if (tab === 'summary') {
    result.showSummary = true;
  } else if (tab === 'text') {
    result.showSummary = false;
  }

  const theme = params.get('theme');
  if (theme && ['light', 'dark', 'sepia', 'cyberpunk'].includes(theme)) {
    result.settingsOverride.theme = theme;
  }

  const font = params.get('font') || params.get('fontFamily');
  if (font && ['Lora', 'Times New Roman', 'Google Sans'].includes(font)) {
    result.settingsOverride.fontFamily = font;
  }

  const size = params.get('size') || params.get('fontSize');
  if (size && !isNaN(parseInt(size))) {
    result.settingsOverride.fontSize = Math.max(12, Math.min(28, parseInt(size)));
  }

  const mode = params.get('mode') || params.get('readingMode');
  if (mode && ['scroll', 'paged'].includes(mode)) {
    result.settingsOverride.readingMode = mode;
  }

  const lh = params.get('lh') || params.get('lineHeight');
  if (lh && !isNaN(parseFloat(lh))) {
    result.settingsOverride.lineHeight = Math.max(1.0, Math.min(3.0, parseFloat(lh)));
  }

  const px = params.get('px') || params.get('paddingX');
  if (px && !isNaN(parseInt(px))) {
    result.settingsOverride.paddingX = Math.max(0, Math.min(40, parseInt(px)));
  }

  const color = params.get('color');
  if (color && /^#[0-9a-fA-F]{3,8}$/.test(color)) {
    result.settingsOverride.annotationColor = color;
  }

  const md = params.get('md');
  if (md === '0' || md === 'false') {
    result.settingsOverride.markdownEnabled = false;
  } else if (md === '1' || md === 'true') {
    result.settingsOverride.markdownEnabled = true;
  }

  return result;
}

// Helper: Build hash string based on state
function buildUrlHash({ view, activeSuttaId, showSummary, settings }) {
  if (view === 'settings') {
    return '#/settings';
  }

  if (!activeSuttaId) return '#/';

  const params = new URLSearchParams();
  if (showSummary) {
    params.set('tab', 'summary');
  }

  if (settings) {
    if (settings.theme && settings.theme !== DEFAULT_SETTINGS.theme) {
      params.set('theme', settings.theme);
    }
    if (settings.fontFamily && settings.fontFamily !== DEFAULT_SETTINGS.fontFamily) {
      params.set('font', settings.fontFamily);
    }
    if (settings.fontSize && settings.fontSize !== DEFAULT_SETTINGS.fontSize) {
      params.set('size', settings.fontSize);
    }
    if (settings.readingMode && settings.readingMode !== DEFAULT_SETTINGS.readingMode) {
      params.set('mode', settings.readingMode);
    }
    if (settings.lineHeight && settings.lineHeight !== DEFAULT_SETTINGS.lineHeight) {
      params.set('lh', settings.lineHeight);
    }
    if (settings.paddingX !== undefined && settings.paddingX !== DEFAULT_SETTINGS.paddingX) {
      params.set('px', settings.paddingX);
    }
  }

  const queryString = params.toString();
  return `#/sutta/${activeSuttaId}${queryString ? '?' + queryString : ''}`;
}

export function AppProvider({ children, auth }) {
  const account = auth.session?.account;
  const { checkSession, signOut: endSession } = auth;
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [cloudStatus, setCloudStatus] = useState('loading');
  const [cloudDetail, setCloudDetail] = useState('');
  const syncRef = useRef(null);
  const publicRef = useRef([]);
  const [browserPrefix, setBrowserPrefix] = useState('sutta-');
  const [{ documents, hiddenApiIds }, setLibraryState] = useState({ documents: [], hiddenApiIds: [] });
  const setSuttas = useCallback(updateDocuments => {
    setLibraryState(current => ({ ...current, documents: updateDocuments(current.documents) }));
  }, []);
  const [positions, setPositions] = useState({});
  const suttas = useMemo(() => documents.map(sutta =>
    Object.hasOwn(positions, sutta.id)
      ? { ...sutta, scrollPosition: positions[sutta.id] }
      : sutta
  ), [documents, positions]);
  const [selectedSuttaId, setActiveSuttaId] = useState(null);
  const activeSuttaId = selectedSuttaId ?? documents[0]?.id ?? null;
  const [view, setView] = useState('reader'); // 'reader' | 'settings'
  const [annotationMode, setAnnotationMode] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [autoScroll, setAutoScroll] = useState(false);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState(1);
  const [isDeepMode, setIsDeepMode] = useState(false);
  const [showRightSidebar, setShowRightSidebar] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  }, []);

  // Initial load
  useEffect(() => {
    let cancelled = false;
    let sync;
    async function loadData() {
      try {
        const catalog = loadPublicLibrary();
        const parsed = parseUrlState();
        const target = parsed?.suttaId;
        let cachedTarget;
        const readTarget = () => cachedTarget ??= cachedPublicRecord(target);
        let loadedSettings;
        let loadedPositions;
        let hidden;
        let finalSuttas;
        if (account) {
          sync = createLibrarySync({
            account, prepare: prepareLibrary, checkSession,
            onStatus(status, detail) {
              setCloudStatus(status);
              setCloudDetail(detail);
            },
            onLibrary(library) {
              const next = withPublicLibrary(library, publicRef.current);
              setLibraryState({ documents: next, hiddenApiIds: library.hiddenIds });
              setPositions(library.positions);
              setSettings(current => ({ ...current, ...library.preferences }));
              setActiveSuttaId(current => next.some(doc => doc.id === current) ? current : next[0]?.id || null);
            },
          });
          syncRef.current = sync;
          const [backupKey, deviceSettings] = await Promise.all([
            readBrowserBackupKey(account.id).catch(() => null), readAccountSettings(account.id).catch(() => ({})),
          ]);
          if (cancelled) return;
          const library = await sync.open({
            canOpen: async cached => !target ||
              withPublicLibrary(cached, []).some(doc => doc.id === target) ||
              (!cached.hiddenIds.includes(target) && Boolean(await readTarget())),
            backupKey,
            readLegacy: async () => {
              const legacy = await readBrowserLibrary(account.id).catch(() => null);
              return legacy && importableBrowserLibrary(legacy);
            },
            claim: () => claimBrowserLibrary(account.id),
          });
          if (cancelled || !library) return;
          finalSuttas = withPublicLibrary(library, []);
          hidden = library.hiddenIds;
          loadedPositions = library.positions;
          loadedSettings = { ...deviceSettings, ...library.preferences };
        } else {
          const local = await readBrowserLibrary();
          if (cancelled) return;
          setBrowserPrefix(local.prefix);
          finalSuttas = local.documents || initialSuttas;
          hidden = local.hiddenIds;
          loadedPositions = local.positions;
          loadedSettings = local.settings;
        }
        const missing = target && !finalSuttas.some(doc => doc.id === target) && !hidden.includes(target);
        const cached = missing && await readTarget();
        if (cancelled) return;
        if (missing && !cached) {
          const records = await catalog;
          if (cancelled) return;
          publicRef.current = records;
          finalSuttas = mergePublicLibrary(finalSuttas, records, hidden);
        } else {
          if (cached) {
            publicRef.current = [cached];
            finalSuttas = mergePublicLibrary(finalSuttas, [cached], hidden);
          }
          void catalog.then(records => {
            if (cancelled || !records.length) return;
            publicRef.current = records;
            setLibraryState(current => ({
              ...current,
              documents: mergePublicLibrary(current.documents, records, current.hiddenApiIds),
            }));
          });
        }

        setPositions(loadedPositions);
        setLibraryState({ documents: finalSuttas, hiddenApiIds: hidden });

        let finalSettings = { ...DEFAULT_SETTINGS, ...loadedSettings };

        // Parse initial URL for sutta ID, view mode, tab, and settings
        if (parsed) {
          if (parsed.view) setView(parsed.view);
          if (finalSuttas.some(doc => doc.id === parsed.suttaId)) {
            setActiveSuttaId(parsed.suttaId);
          } else {
            setActiveSuttaId(finalSuttas[0]?.id || null);
          }
          if (parsed.showSummary !== null) {
            setShowSummary(parsed.showSummary);
          }
          if (!account && Object.keys(parsed.settingsOverride).length > 0) {
            finalSettings = { ...finalSettings, ...parsed.settingsOverride };
          }
        } else {
          setActiveSuttaId(finalSuttas[0]?.id || null);
        }

        setSettings(finalSettings);
        setIsLoaded(true);
      } catch (err) {
        if (cancelled) return;
        if (account) {
          setLoadError(err.status ? `${err.message} (HTTP ${err.status})${err.requestId ? ' · Mã tra cứu ' + err.requestId : ''}`
            : 'Chưa tải được thư viện Google. Kiểm tra kết nối và thử lại.');
          return;
        }
        console.error('Failed to load from IndexedDB', err);
        setLibraryState({ documents: initialSuttas, hiddenApiIds: [] });
        setActiveSuttaId(initialSuttas[0]?.id || null);
        setIsLoaded(true);
      }
    }
    loadData();
    return () => {
      cancelled = true;
      sync?.stop();
      if (syncRef.current === sync) syncRef.current = null;
    };
  }, [account, checkSession, loadAttempt]);

  // Sync state to URL hash
  useEffect(() => {
    if (!isLoaded) return;
    const newHash = buildUrlHash({ view, activeSuttaId, showSummary, settings });
    if (window.location.hash !== newHash) {
      window.history.replaceState(null, '', newHash);
    }
  }, [isLoaded, view, activeSuttaId, showSummary, settings]);

  // Handle browser back / forward navigation (hashchange)
  useEffect(() => {
    if (!isLoaded) return;

    const handleHashChange = () => {
      const parsed = parseUrlState();
      if (!parsed) return;

      if (parsed.view && parsed.view !== view) setView(parsed.view);
      if (parsed.suttaId !== activeSuttaId && suttas.some(doc => doc.id === parsed.suttaId)) {
        setActiveSuttaId(parsed.suttaId);
      }
      if (parsed.showSummary !== null && parsed.showSummary !== showSummary) setShowSummary(parsed.showSummary);
      if (!account && Object.keys(parsed.settingsOverride).length > 0) {
        setSettings(prev => ({ ...prev, ...parsed.settingsOverride }));
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [isLoaded, suttas, view, activeSuttaId, showSummary, account]);

  // Persist Suttas (Debounced 1200ms with Emergency Flush on beforeunload & visibilitychange)
  const suttasRef = useRef(suttas);
  useEffect(() => {
    suttasRef.current = suttas;
  }, [suttas]);

  const pendingSaveRef = useRef(null);
  const saveTypeImmediately = useRef(false);
  const lastDocumentsRef = useRef(null);
  const saveTimeoutRef = useRef(null);
  const isFirstLoadRef = useRef(true);

  const flushSuttas = useCallback(() => {
    if (pendingSaveRef.current) {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      const { documents, positions, hiddenApiIds } = pendingSaveRef.current;
      pendingSaveRef.current = null;
      const entries = [[browserPrefix + 'positions', positions]];
      if (documents !== lastDocumentsRef.current) {
        entries.push([browserPrefix + 'suttas', documents], [browserPrefix + 'hidden-api-ids', hiddenApiIds]);
      }
      lastDocumentsRef.current = documents;
      setMany(entries).catch(err => {
        lastDocumentsRef.current = null;
        console.error('Failed to save suttas', err);
        showToast('Chưa lưu được dữ liệu trên máy. Hãy kiểm tra dung lượng trống trước khi đóng trang.');
      });
    }
  }, [browserPrefix, showToast]);

  useEffect(() => {
    if (!isLoaded || account) return;
    if (isFirstLoadRef.current) {
      isFirstLoadRef.current = false;
      lastDocumentsRef.current = documents;
      return;
    }
    pendingSaveRef.current = { documents, positions, hiddenApiIds };
    if (saveTypeImmediately.current || hasNewSummaryImages(lastDocumentsRef.current, documents)) {
      saveTypeImmediately.current = false;
      flushSuttas();
      return;
    }
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      flushSuttas();
    }, 1200);
  }, [documents, positions, hiddenApiIds, isLoaded, flushSuttas, account]);

  useEffect(() => {
    if (!account || !isLoaded) return;
    syncRef.current?.change(prepareLibrary({
      documents, positions, hiddenIds: hiddenApiIds, preferences: readingPreferences(settings),
    }));
  }, [account, isLoaded, documents, positions, hiddenApiIds, settings]);

  useEffect(() => {
    if (!account || !isLoaded) return;
    const sync = syncRef.current;
    const refresh = () => {
      if (!document.hidden) void sync?.sync();
    };
    const flush = () => {
      if (document.hidden) void sync?.sync(false);
      else refresh();
    };
    void sync?.start();
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [account, isLoaded]);

  useEffect(() => {
    const handleEmergencyFlush = () => {
      flushSuttas();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushSuttas();
      }
    };

    window.addEventListener('beforeunload', handleEmergencyFlush);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('beforeunload', handleEmergencyFlush);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      flushSuttas();
    };
  }, [flushSuttas]);

  // Persist Settings & Apply CSS
  useEffect(() => {
    if (isLoaded) {
      const key = account ? 'sutta-device-settings:' + account.id : browserPrefix + 'settings';
      const value = account ? { githubToken: settings.githubToken, gistId: settings.gistId, backupKey: settings.backupKey } : settings;
      set(key, value).catch(err => console.error('Failed to save settings', err));
    }
    
    // Apply CSS vars
    document.documentElement.style.setProperty('--annotation-color', settings.annotationColor);
    document.documentElement.style.setProperty('--font-size', settings.fontSize + 'px');
    const fontMap = {
      'Lora': "'Lora', serif",
      'Times New Roman': "'Times New Roman', serif",
      'Google Sans': "'Google Sans', sans-serif",
    };
    document.documentElement.style.setProperty('--font-family', fontMap[settings.fontFamily] || "'Lora', serif");
    
    // Apply layout, typography, and theme CSS properties
    document.documentElement.style.setProperty('--line-height', settings.lineHeight || 1.5);
    document.documentElement.style.setProperty('--letter-spacing', (settings.letterSpacing !== undefined ? settings.letterSpacing : 0.01) + 'em');
    document.documentElement.style.setProperty('--editor-padding-x', (settings.paddingX !== undefined ? settings.paddingX : 15) + '%');
    document.documentElement.setAttribute('data-theme', settings.theme || 'light');
  }, [settings, isLoaded, account, browserPrefix]);

  // Copy shareable URL to clipboard
  const copyShareUrl = useCallback((includeSettings = true) => {
    const url = new URL(window.location.href);
    if (view === 'settings') {
      url.hash = '#/settings';
    } else if (activeSuttaId) {
      const params = new URLSearchParams();
      params.set('tab', showSummary ? 'summary' : 'text');
      if (includeSettings) {
        params.set('theme', settings.theme || 'light');
        params.set('font', settings.fontFamily || 'Lora');
        params.set('size', settings.fontSize || defaultFontSize());
        params.set('mode', settings.readingMode || 'scroll');
        if (settings.lineHeight) params.set('lh', settings.lineHeight);
        if (settings.paddingX !== undefined) params.set('px', settings.paddingX);
      }
      url.hash = `#/sutta/${activeSuttaId}?${params.toString()}`;
    }

    const shareUrl = url.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        showToast('Đã sao chép liên kết bài kinh và cài đặt.');
      }).catch(() => {
        prompt('Sao chép liên kết dưới đây:', shareUrl);
      });
    } else {
      prompt('Sao chép liên kết dưới đây:', shareUrl);
    }
  }, [view, activeSuttaId, showSummary, settings, showToast]);

  const activeSutta = useMemo(() => {
    return suttas.find(s => s.id === activeSuttaId) || null;
  }, [suttas, activeSuttaId]);

  const addSutta = useCallback((sutta) => {
    setSuttas(prev => [sutta, ...prev]);
    setActiveSuttaId(sutta.id);
  }, [setSuttas]);

  const addSuttas = useCallback((newSuttas) => {
    if (!Array.isArray(newSuttas) || newSuttas.length === 0) return;
    setSuttas(prev => [...newSuttas, ...prev]);
    setActiveSuttaId(newSuttas[0].id);
  }, [setSuttas]);

  const deleteSutta = useCallback((id) => {
    setLibraryState(current => ({
      documents: removeDocumentKeepingImages(current.documents, id),
      hiddenApiIds: current.hiddenApiIds.includes(id) ? current.hiddenApiIds : [...current.hiddenApiIds, id],
    }));
    setPositions(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setActiveSuttaId(currentActive => {
      if (currentActive !== id) return currentActive;
      const remaining = suttasRef.current.filter(s => s.id !== id);
      return remaining[0]?.id || null;
    });
  }, []);

  const savePosition = useCallback((id, position) => {
    setPositions(prev => prev[id] === position ? prev : { ...prev, [id]: position });
  }, []);

  const updateSutta = useCallback((id, updates) => {
    if (!account && Object.hasOwn(updates, 'type')) saveTypeImmediately.current = true;
    setSuttas(prev => prev.map(sutta => {
      if (sutta.id !== id) return sutta;
      const changes = typeof updates === 'function' ? updates(sutta) : updates;
      return Object.entries(changes).some(([key, value]) => sutta[key] !== value)
        ? { ...asLocalSutta(sutta), ...changes }
        : sutta;
    }));
  }, [account, setSuttas]);

  const addAnnotation = useCallback((suttaId, tokenKey, word, note, extraProps = {}) => {
    setSuttas(prev => prev.map(s => {
      if (s.id !== suttaId) return s;
      return {
        ...asLocalSutta(s),
        annotations: { ...s.annotations, [tokenKey]: { word, note, ...extraProps } }
      };
    }));
  }, [setSuttas]);

  const removeAnnotation = useCallback((suttaId, tokenKey) => {
    setSuttas(prev => prev.map(s => {
      if (s.id !== suttaId) return s;
      const annotations = { ...s.annotations };
      delete annotations[tokenKey];
      return { ...asLocalSutta(s), annotations };
    }));
  }, [setSuttas]);

  const updateSetting = useCallback((key, value) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  }, []);
  
  const restoreData = useCallback(async (importedSuttas) => {
    if (!isSuttaBackup(importedSuttas)) throw new Error('Bản sao lưu không đúng định dạng.');
    const restoredIds = new Set(importedSuttas.map(sutta => sutta.id));
    const previousIds = suttasRef.current.map(sutta => sutta.id);
    const hidden = [...new Set([...hiddenApiIds, ...previousIds])].filter(id => !restoredIds.has(id));
    const restoredPositions = {};
    if (!account) {
      flushSuttas();
      await setMany([
        [browserPrefix + 'suttas', importedSuttas],
        [browserPrefix + 'positions', restoredPositions],
        [browserPrefix + 'hidden-api-ids', hidden],
      ]);
    }
    lastDocumentsRef.current = importedSuttas;
    setPositions(restoredPositions);
    setLibraryState({ documents: importedSuttas, hiddenApiIds: hidden });
    setActiveSuttaId(importedSuttas[0]?.id || null);
  }, [flushSuttas, hiddenApiIds, account, browserPrefix]);

  const importFromDevice = useCallback(async () => {
    if (!account) return;
    try {
      const local = await readBrowserLibrary(account.id);
      if (!local) {
        showToast('Thư viện cũ trên trình duyệt này đã được nhập vào một tài khoản khác.');
        return;
      }
      const oldLibrary = importableBrowserLibrary(local);
      if (!oldLibrary.documents.length && !oldLibrary.hiddenIds.length &&
          !Object.keys(oldLibrary.positions).length && !Object.keys(oldLibrary.preferences).length) {
        showToast('Chưa có dữ liệu cũ trên trình duyệt này.');
        return;
      }
      if (!window.confirm(`Nhập thư viện trên trình duyệt này vào tài khoản ${account.email}?`)) return;
      if (!await claimBrowserLibrary(account.id)) {
        showToast('Thư viện cũ đã được nhập vào một tài khoản khác.');
        return;
      }
      syncRef.current?.importFromDevice(oldLibrary);
      showToast('Đã nhập dữ liệu trên máy.');
    } catch {
      showToast('Không đọc được thư viện cũ trên máy.');
    }
  }, [account, showToast]);

  const syncLibrary = useCallback(() => syncRef.current?.sync(), []);
  const resolveLibrary = useCallback(choice => syncRef.current?.resolve(choice), []);
  const signOut = useCallback(async () => {
    await syncRef.current?.sync(false);
    await endSession();
  }, [endSession]);

  const syncToGist = useCallback(async () => {
    const rawToken = settings.githubToken || '';
    const rawGistId = settings.gistId || '';
    const cleanToken = rawToken.replace(/[^\x20-\x7E]/g, '').replace(/^(token|bearer)\s+/i, '').trim();
    let cleanGistId = rawGistId.replace(/[^\x20-\x7E]/g, '').trim();
    if (cleanGistId.includes('/')) {
      cleanGistId = cleanGistId.split('/').filter(Boolean).pop();
    }

    if (!cleanToken || !cleanGistId) {
      throw new Error('Vui lòng cấu hình GitHub Token và Gist ID hợp lệ');
    }
    const dataStr = JSON.stringify(suttas, null, 2);
    const response = await fetch(`https://api.github.com/gists/${cleanGistId}`, {
      method: 'PATCH',
      signal: AbortSignal.timeout(30000),
      headers: {
        'Authorization': `Bearer ${cleanToken}`,
        'Accept': 'application/vnd.github.v3+json',
      },
      body: JSON.stringify({
        files: {
          'sutta-backup.json': {
            content: dataStr
          }
        }
      })
    });
    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      if (response.status === 401 || errJson.message === 'Bad credentials') {
        throw new Error('GitHub Token không hợp lệ hoặc đã hết hạn (Bad credentials). Vui lòng tạo Token mới trên GitHub và dán vào mục Cài đặt.');
      }
      throw new Error(errJson.message || `Lỗi khi lưu lên Gist (HTTP ${response.status})`);
    }
  }, [settings.githubToken, settings.gistId, suttas]);

  const syncFromGist = useCallback(async () => {
    const rawToken = settings.githubToken || '';
    const rawGistId = settings.gistId || '';
    const cleanToken = rawToken.replace(/[^\x20-\x7E]/g, '').replace(/^(token|bearer)\s+/i, '').trim();
    let cleanGistId = rawGistId.replace(/[^\x20-\x7E]/g, '').trim();
    if (cleanGistId.includes('/')) {
      cleanGistId = cleanGistId.split('/').filter(Boolean).pop();
    }

    if (!cleanToken || !cleanGistId) {
      throw new Error('Vui lòng cấu hình GitHub Token và Gist ID hợp lệ');
    }
    const response = await fetch(`https://api.github.com/gists/${cleanGistId}`, {
      signal: AbortSignal.timeout(30000),
      headers: {
        'Authorization': `Bearer ${cleanToken}`,
        'Accept': 'application/vnd.github.v3+json',
      }
    });
    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      if (response.status === 401 || errJson.message === 'Bad credentials') {
        throw new Error('GitHub Token không hợp lệ hoặc đã hết hạn (Bad credentials). Vui lòng tạo Token mới trên GitHub và dán vào mục Cài đặt.');
      }
      throw new Error(errJson.message || `Lỗi khi tải từ Gist (HTTP ${response.status})`);
    }
    const data = await response.json();
    const file = data.files['sutta-backup.json'];
    if (!file) throw new Error('Không tìm thấy file sutta-backup.json trong Gist');
    
    let content = file.content;
    if (file.truncated || !content) {
      const rawResponse = await fetch(file.raw_url, { signal: AbortSignal.timeout(30000) });
      if (!rawResponse.ok) throw new Error('Lỗi khi tải nội dung file thô từ Gist');
      content = await rawResponse.text();
    }
    
    const importedSuttas = JSON.parse(content);
    await restoreData(importedSuttas);
  }, [settings.githubToken, settings.gistId, restoreData]);

  const contextValue = {
    suttas, activeSutta, activeSuttaId, setActiveSuttaId,
    view, setView,
    annotationMode, setAnnotationMode,
    showSummary, setShowSummary,
    autoScroll, setAutoScroll,
    autoScrollSpeed, setAutoScrollSpeed,
    isDeepMode, setIsDeepMode,
    showRightSidebar, setShowRightSidebar,
    settings, updateSetting,
    account, authEnabled: auth.session?.enabled, authNotice: auth.notice, signIn: auth.signIn, signOut,
    cloudStatus, cloudDetail, syncLibrary, resolveLibrary, importFromDevice, browserPrefix,
    addSutta, addSuttas, deleteSutta, updateSutta, savePosition,
    addAnnotation, removeAnnotation,
    restoreData,
    syncToGist, syncFromGist,
    copyShareUrl,
    toastMessage,
    showToast,
  };

  if (!isLoaded) {
    if (loadError) return (
      <div className="empty-state">
        <p role="status">{loadError}</p>
        <button className="btn btn-primary" onClick={() => {
          setLoadError('');
          setLoadAttempt(current => current + 1);
        }}>Thử lại</button>
        <button className="btn" onClick={signOut}>Đăng xuất</button>
      </div>
    );
    return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: 'var(--bg)', color: 'var(--text)' }}>Đang tải dữ liệu...</div>;
  }

  return (
    <AppContext.Provider value={contextValue}>
      {children}
    </AppContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useApp() {
  return useContext(AppContext);
}
