import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { get, getMany, set, setMany } from 'idb-keyval';
import { initialSuttas } from '../data/initialData';
import { asLocalSutta, loadPublicLibrary, mergePublicLibrary } from '../data/apiLibrary';

const AppContext = createContext(null);

const DEFAULT_SETTINGS = {
  annotationColor: '#b53324',
  fontFamily: 'Lora',
  fontSize: 17,
  annotationDisplay: 'popup',
  githubToken: '',
  gistId: '',
  theme: 'light',
  lineHeight: 1.6,
  letterSpacing: 0.01,
  paddingX: 15,
  readingMode: 'scroll',
  markdownEnabled: true,
  librarySortOrder: 'newest',
};

// Helper: Parse URL parameters and hash
function parseUrlState(availableSuttas) {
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
      const exists = availableSuttas?.some(s => s.id === suttaId);
      if (exists) {
        result.suttaId = suttaId;
      }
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

export function AppProvider({ children }) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [documents, setSuttas] = useState([]);
  const [hiddenApiIds, setHiddenApiIds] = useState([]);
  const [positions, setPositions] = useState({});
  const suttas = useMemo(() => documents.map(sutta =>
    Object.hasOwn(positions, sutta.id)
      ? { ...sutta, scrollPosition: positions[sutta.id] }
      : sutta
  ), [documents, positions]);
  const [activeSuttaId, setActiveSuttaId] = useState(null);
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
    async function loadData() {
      const publicLibrary = loadPublicLibrary();
      try {
        // Migration from localStorage
        const oldSuttas = localStorage.getItem('sutta-suttas');
        const oldSettings = localStorage.getItem('sutta-settings');

        let loadedSuttas = null;
        let loadedSettings = null;

        if (oldSuttas) {
          loadedSuttas = JSON.parse(oldSuttas);
          await setMany([['sutta-suttas', loadedSuttas], ['sutta-positions', {}]]);
          localStorage.removeItem('sutta-suttas'); // Clean up after migration
        } else {
          const [library, bookmarks] = await getMany(['sutta-suttas', 'sutta-positions']);
          loadedSuttas = library;
          setPositions(bookmarks || {});
        }

        if (oldSettings) {
          loadedSettings = JSON.parse(oldSettings);
          await set('sutta-settings', loadedSettings);
          localStorage.removeItem('sutta-settings');
        } else {
          loadedSettings = await get('sutta-settings');
        }

        const hidden = await get('sutta-hidden-api-ids') ?? (loadedSuttas
          ? initialSuttas.filter(sample => !loadedSuttas.some(sutta => sutta.id === sample.id)).map(sample => sample.id)
          : []);
        const finalSuttas = mergePublicLibrary(loadedSuttas || initialSuttas, await publicLibrary, hidden);
        if (cancelled) return;
        setHiddenApiIds(hidden);
        setSuttas(finalSuttas);

        let finalSettings = { ...DEFAULT_SETTINGS, ...loadedSettings };

        // Parse initial URL for sutta ID, view mode, tab, and settings
        const parsed = parseUrlState(finalSuttas);
        if (parsed) {
          if (parsed.view) setView(parsed.view);
          if (parsed.suttaId) {
            setActiveSuttaId(parsed.suttaId);
          } else {
            setActiveSuttaId(finalSuttas[0]?.id || null);
          }
          if (parsed.showSummary !== null) {
            setShowSummary(parsed.showSummary);
          }
          if (Object.keys(parsed.settingsOverride).length > 0) {
            finalSettings = { ...finalSettings, ...parsed.settingsOverride };
          }
        } else {
          setActiveSuttaId(finalSuttas[0]?.id || null);
        }

        setSettings(finalSettings);
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load from IndexedDB', err);
        setSuttas(initialSuttas);
        setActiveSuttaId(initialSuttas[0]?.id || null);
      } finally {
        if (!cancelled) setIsLoaded(true);
      }
    }
    loadData();
    return () => { cancelled = true; };
  }, []);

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
      const parsed = parseUrlState(suttas);
      if (!parsed) return;

      if (parsed.view && parsed.view !== view) setView(parsed.view);
      if (parsed.suttaId && parsed.suttaId !== activeSuttaId) setActiveSuttaId(parsed.suttaId);
      if (parsed.showSummary !== null && parsed.showSummary !== showSummary) setShowSummary(parsed.showSummary);
      if (Object.keys(parsed.settingsOverride).length > 0) {
        setSettings(prev => ({ ...prev, ...parsed.settingsOverride }));
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [isLoaded, suttas, view, activeSuttaId, showSummary]);

  // Persist Suttas (Debounced 1200ms with Emergency Flush on beforeunload & visibilitychange)
  const suttasRef = useRef(suttas);
  useEffect(() => {
    suttasRef.current = suttas;
  }, [suttas]);

  const pendingSaveRef = useRef(null);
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
      const entries = [['sutta-positions', positions]];
      if (documents !== lastDocumentsRef.current) {
        entries.push(['sutta-suttas', documents], ['sutta-hidden-api-ids', hiddenApiIds]);
      }
      lastDocumentsRef.current = documents;
      setMany(entries).catch(err => {
        lastDocumentsRef.current = null;
        console.error('Failed to save suttas', err);
      });
    }
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    if (isFirstLoadRef.current) {
      isFirstLoadRef.current = false;
      lastDocumentsRef.current = documents;
      return;
    }
    pendingSaveRef.current = { documents, positions, hiddenApiIds };
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      flushSuttas();
    }, 1200);
  }, [documents, positions, hiddenApiIds, isLoaded, flushSuttas]);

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
      set('sutta-settings', settings).catch(err => console.error('Failed to save settings', err));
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
  }, [settings, isLoaded]);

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
        params.set('size', settings.fontSize || 17);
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
  }, []);

  const deleteSutta = useCallback((id) => {
    setHiddenApiIds(prev => prev.includes(id) ? prev : [...prev, id]);
    setPositions(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setSuttas(prev => prev.filter(s => s.id !== id));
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
    setSuttas(prev => prev.map(sutta => {
      if (sutta.id !== id) return sutta;
      const changes = typeof updates === 'function' ? updates(sutta) : updates;
      return Object.entries(changes).some(([key, value]) => sutta[key] !== value)
        ? { ...asLocalSutta(sutta), ...changes }
        : sutta;
    }));
  }, []);

  const addAnnotation = useCallback((suttaId, tokenKey, word, note, extraProps = {}) => {
    setSuttas(prev => prev.map(s => {
      if (s.id !== suttaId) return s;
      return {
        ...asLocalSutta(s),
        annotations: { ...s.annotations, [tokenKey]: { word, note, ...extraProps } }
      };
    }));
  }, []);

  const removeAnnotation = useCallback((suttaId, tokenKey) => {
    setSuttas(prev => prev.map(s => {
      if (s.id !== suttaId) return s;
      const annotations = { ...s.annotations };
      delete annotations[tokenKey];
      return { ...asLocalSutta(s), annotations };
    }));
  }, []);

  const updateSetting = useCallback((key, value) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  }, []);
  
  const restoreData = useCallback((importedSuttas) => {
    const restoredIds = new Set(importedSuttas.map(sutta => sutta.id));
    const previousIds = suttasRef.current.map(sutta => sutta.id);
    setHiddenApiIds(prev => [...new Set([...prev, ...previousIds])].filter(id => !restoredIds.has(id)));
    setPositions({});
    setSuttas(importedSuttas);
    setActiveSuttaId(importedSuttas[0]?.id || null);
  }, []);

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
      const rawResponse = await fetch(file.raw_url);
      if (!rawResponse.ok) throw new Error('Lỗi khi tải nội dung file thô từ Gist');
      content = await rawResponse.text();
    }
    
    const importedSuttas = JSON.parse(content);
    restoreData(importedSuttas);
  }, [settings.githubToken, settings.gistId, restoreData]);

  const contextValue = useMemo(() => ({
    suttas, activeSutta, activeSuttaId, setActiveSuttaId,
    view, setView,
    annotationMode, setAnnotationMode,
    showSummary, setShowSummary,
    autoScroll, setAutoScroll,
    autoScrollSpeed, setAutoScrollSpeed,
    isDeepMode, setIsDeepMode,
    showRightSidebar, setShowRightSidebar,
    settings, updateSetting,
    addSutta, deleteSutta, updateSutta, savePosition,
    addAnnotation, removeAnnotation,
    restoreData,
    syncToGist, syncFromGist,
    copyShareUrl,
    toastMessage,
    showToast,
  }), [
    suttas, activeSutta, activeSuttaId,
    view, annotationMode, showSummary,
    autoScroll, autoScrollSpeed, isDeepMode, showRightSidebar,
    settings, updateSetting,
    addSutta, deleteSutta, updateSutta, savePosition,
    addAnnotation, removeAnnotation,
    restoreData,
    syncToGist, syncFromGist,
    copyShareUrl,
    toastMessage,
    showToast,
  ]);

  if (!isLoaded) {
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
