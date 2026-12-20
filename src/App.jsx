import { useState, useEffect, useCallback, useRef, useMemo, memo } from 'react';
import { createPortal } from 'react-dom';
import { AppProvider, useApp } from './context/AppContext';
import { useGoogleAccount } from './context/useGoogleAccount';
import PassageLibrary from './components/PassageLibrary';
import { contentType, typeLabels } from './data/contentType';
import Sidebar from './components/Sidebar';
import SuttaReader from './components/SuttaReader';
import Settings from './components/Settings';
import UploadModal from './components/UploadModal';
import PublishDialog from './components/PublishDialog';
import ResponsivePanel from './components/ResponsivePanel';
import { escapeHtml } from './utils/markdownHtml';
import {
  IconSettings,
  IconFocus,
  IconBookOpen,
  IconNotes,
  IconScroll,
  IconPaged,
  IconMarkdown,
  IconPlay,
  IconPause,
  IconSun,
  IconSepia,
  IconMoon,
  IconDownload,
  IconLink,
  IconClose,
  IconChevronLeft,
  IconPlus,
  IconEdit,
  IconTrash,
  IconDharma,
  IconFileText,
} from './components/Icons';

import { compactReaderQuery } from './utils/readerDefaults';

function AppShell() {
  const { setActiveSuttaId, setView, activeSutta, view, settings, updateSetting, showSummary, setShowSummary, autoScroll, setAutoScroll, autoScrollSpeed, setAutoScrollSpeed, isDeepMode, setIsDeepMode, showRightSidebar, setShowRightSidebar, copyShareUrl, toastMessage, removeAnnotation, updateSutta } = useApp();
  const { account, authEnabled, authNotice, signIn } = useApp();
  const [unlockedId, setUnlockedId] = useState(null);
  const readerLocked = !activeSutta || unlockedId !== activeSutta.id;
  if (unlockedId !== null && readerLocked) setUnlockedId(null);
  const [libraryMode, setLibraryMode] = useState(null);
  const [passageTarget, setPassageTarget] = useState(null);
  const finishJump = useCallback(() => setPassageTarget(null), []);
  function openPassage(suttaId, passage) {
    setLibraryMode(null);
    closeMobilePanel();
    setAutoScroll(false);
    setActiveSuttaId(suttaId);
    setShowSummary(false);
    setView('reader');
    setPassageTarget({ suttaId, passage });
  }
  const typeFilter = settings.libraryTypeFilter;
  function setTypeFilter(type) {
    updateSetting('libraryTypeFilter', type);
  }
  function followType(type) {
    if (typeFilter !== 'all') setTypeFilter(type);
  }
  const [showUpload, setShowUpload] = useState(false);
  const [publishing, setPublishing] = useState(null);
  const [rightSidebarWidth, setRightSidebarWidth] = useState(300);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [exportMenuPos, setExportMenuPos] = useState({ top: 0, left: 0 });
  const exportBtnRef = useRef(null);
  const [isCompact, setIsCompact] = useState(() => window.matchMedia(compactReaderQuery).matches);
  const [mobilePanel, setMobilePanel] = useState(null);
  const [noteTarget, setNoteTarget] = useState(null);
  const closeMobilePanel = useCallback(() => {
    setMobilePanel(null);
    setNoteTarget(null);
  }, [setMobilePanel, setNoteTarget]);

  useEffect(() => {
    const viewport = window.matchMedia(compactReaderQuery);
    function resize(event) {
      setIsCompact(event.matches);
      closeMobilePanel();
    }
    viewport.addEventListener('change', resize);
    return () => viewport.removeEventListener('change', resize);
  }, [closeMobilePanel]);

  function openAnnotations(annotationId = null) {
    setNoteTarget(annotationId);
    setMobilePanel('notes');
  }

  useEffect(() => {
    if (!isCompact || mobilePanel !== 'notes' || !noteTarget) return;
    const card = document.getElementById(`sidebar-anno-${noteTarget}`);
    card?.scrollIntoView({ block: 'nearest' });
    card?.querySelector('.anno-card-content')?.focus({ preventScroll: true });
  }, [isCompact, mobilePanel, noteTarget]);

  const toggleExportMenu = useCallback(() => {
    if (!showExportMenu && exportBtnRef.current) {
      const rect = exportBtnRef.current.getBoundingClientRect();
      const menuWidth = 195;
      let left = rect.right - menuWidth;
      if (left < 10) left = 10;
      if (left + menuWidth > window.innerWidth - 10) {
        left = Math.max(10, window.innerWidth - menuWidth - 10);
      }
      setExportMenuPos({
        top: rect.bottom + 6,
        left,
      });
      setShowExportMenu(true);
    } else {
      setShowExportMenu(false);
    }
  }, [showExportMenu, setShowExportMenu, setExportMenuPos]);

  useEffect(() => {
    if (!showExportMenu) return;

    const handleClose = () => setShowExportMenu(false);
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShowExportMenu(false);
    };

    window.addEventListener('resize', handleClose);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showExportMenu]);

  const startResizingRight = useCallback((e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = rightSidebarWidth;

    const doDrag = (e) => {
      setRightSidebarWidth(Math.max(200, Math.min(600, startWidth - (e.clientX - startX))));
    };

    const stopDrag = () => {
      window.removeEventListener('mousemove', doDrag);
      window.removeEventListener('mouseup', stopDrag);
    };

    window.addEventListener('mousemove', doDrag);
    window.addEventListener('mouseup', stopDrag);
  }, [rightSidebarWidth]);

  const readerId = view === 'reader' ? activeSutta?.id : null;
  const toggleReaderLock = useCallback(() => {
    if (!readerId) return;
    if (!readerLocked && document.activeElement?.closest('.reader-container')) {
      document.activeElement.blur();
    }
    setUnlockedId(readerLocked ? readerId : null);
  }, [readerId, readerLocked]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (document.querySelector('dialog:modal')) return;
      if (readerId && e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && e.code === 'KeyL') {
        e.preventDefault();
        if (!e.repeat && !e.isComposing) toggleReaderLock();
      } else if (e.key === 'F11' || e.code === 'F11') {
        e.preventDefault();
        setIsDeepMode(prev => !prev);
      } else if (e.key === 'Escape' && isDeepMode) {
        setIsDeepMode(false);
      } else if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('shortcut-annotate'));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDeepMode, setIsDeepMode, readerId, toggleReaderLock]);

  const annotationCount = activeSutta
    ? Object.keys(activeSutta.annotations || {}).length
    : 0;
  const hasReader = view === 'reader' && Boolean(activeSutta);
  function openLibrary(mode) {
    closeMobilePanel();
    setLibraryMode(mode);
  }

  function openUpload() {
    closeMobilePanel();
    setShowUpload(true);
  }

  const handleExportHtml = () => {
    if (!activeSutta) return;

    const editor = document.querySelector('.full-editor');
    const contentHtml = editor ? editor.innerHTML : (activeSutta.htmlContent || '');

    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = contentHtml;

    const marks = tempDiv.querySelectorAll('mark.annotated');
    marks.forEach(mark => {
      const id = mark.dataset.annotationId;
      const annotation = activeSutta.annotations?.[id];
      if (annotation && annotation.note) {
        const noteSpan = document.createElement('span');
        noteSpan.className = 'export-note';
        noteSpan.innerText = ` [Chú giải: ${annotation.note}] `;
        mark.after(noteSpan);
      }
    });

    const standaloneList = Object.entries(activeSutta.annotations || {}).filter(([id, anno]) => anno.standalone || (id && id.startsWith('anno-standalone-')));
    let standaloneHtml = '';
    if (standaloneList.length > 0) {
      standaloneHtml = `
      <div class="sutta-standalone-section" style="margin-top: 40px; padding-top: 20px; border-top: 2px dashed ${settings.annotationColor};">
        <h2 style="font-size: 1.3em; margin-bottom: 16px;">📌 Chú giải chung</h2>
        <ul style="list-style-type: none; padding-left: 0;">
          ${standaloneList.map(([, anno]) => `
            <li style="margin-bottom: 12px; padding: 10px 14px; background: #fdfdfd; border-left: 3px solid ${settings.annotationColor}; border-radius: 4px; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
              ${anno.word ? `<strong style="display: block; margin-bottom: 4px; color: ${settings.annotationColor};">${anno.word}</strong>` : ''}
              <div>${anno.note}</div>
            </li>
          `).join('')}
        </ul>
      </div>`;
    }

    const fontMap = {
      'Lora': "'Lora', serif",
      'Times New Roman': "'Times New Roman', serif",
      'Google Sans': "'Google Sans', sans-serif",
    };
    const fontFamily = fontMap[settings.fontFamily] || fontMap['Lora'];

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(activeSutta.title)}</title>
  <style>
    body {
      font-family: ${fontFamily};
      font-size: ${settings.fontSize}px;
      line-height: 1.6;
      max-width: 800px;
      margin: 40px auto;
      padding: 20px;
      color: #333;
    }
    h1 { text-align: center; }
    .sutta-subtitle { text-align: center; color: #666; font-style: italic; margin-bottom: 30px; }
    mark.annotated {
      background-color: color-mix(in srgb, ${settings.annotationColor} 30%, transparent);
      color: inherit;
      padding: 0 2px;
      border-radius: 2px;
    }
    .export-note {
      background-color: #f8f9fa;
      border: 1px solid #ddd;
      border-left: 3px solid ${settings.annotationColor};
      padding: 2px 8px;
      margin: 0 4px;
      border-radius: 4px;
      font-size: 0.9em;
      color: #444;
      display: inline-block;
    }
  </style>
</head>
<body>
  <h1>${escapeHtml(activeSutta.title || 'Không có tiêu đề')}</h1>
  ${activeSutta.subtitle ? `<div class="sutta-subtitle">${escapeHtml(activeSutta.subtitle)}</div>` : ''}
  ${tempDiv.innerHTML}
  ${standaloneHtml}
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSutta.title || 'kinh'}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setShowExportMenu(false);
  };

  const handleExportMd = () => {
    if (!activeSutta) return;

    const editor = document.querySelector('.full-editor');
    const contentHtml = editor ? editor.innerHTML : (activeSutta.htmlContent || '');

    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = contentHtml;

    const marks = tempDiv.querySelectorAll('mark.annotated');
    marks.forEach(mark => {
      const id = mark.dataset.annotationId;
      const annotation = activeSutta.annotations?.[id];
      const text = mark.textContent;
      if (annotation && annotation.note) {
        mark.replaceWith(document.createTextNode(`**${text}** [Chú giải: ${annotation.note}]`));
      } else {
        mark.replaceWith(document.createTextNode(`**${text}**`));
      }
    });

    tempDiv.querySelectorAll('pre > code.language-mermaid').forEach(code => {
      code.parentElement.replaceWith(document.createTextNode(`\n\n\`\`\`mermaid\n${code.textContent}\n\`\`\`\n\n`));
    });
    tempDiv.querySelectorAll('strong, b').forEach(el => {
      el.replaceWith(document.createTextNode(`**${el.textContent}**`));
    });
    tempDiv.querySelectorAll('em, i').forEach(el => {
      el.replaceWith(document.createTextNode(`*${el.textContent}*`));
    });
    tempDiv.querySelectorAll('code').forEach(el => {
      if (el.parentElement?.tagName !== 'PRE') {
        el.replaceWith(document.createTextNode(`\`${el.textContent}\``));
      }
    });
    tempDiv.querySelectorAll('hr').forEach(el => {
      el.replaceWith(document.createTextNode('\n---\n\n'));
    });
    tempDiv.querySelectorAll('blockquote').forEach(bq => {
      const lines = (bq.textContent || '').trim().split('\n').map(l => `> ${l.trim()}`).join('\n');
      bq.replaceWith(document.createTextNode(`\n${lines}\n\n`));
    });
    tempDiv.querySelectorAll('ul li').forEach(li => {
      li.replaceWith(document.createTextNode(`- ${li.textContent}\n`));
    });
    tempDiv.querySelectorAll('ol').forEach(ol => {
      let idx = 1;
      ol.querySelectorAll('li').forEach(li => {
        li.replaceWith(document.createTextNode(`${idx++}. ${li.textContent}\n`));
      });
    });
    tempDiv.querySelectorAll('h2').forEach(h2 => {
      h2.replaceWith(document.createTextNode(`\n## ${h2.textContent}\n\n`));
    });
    tempDiv.querySelectorAll('h3').forEach(h3 => {
      h3.replaceWith(document.createTextNode(`\n### ${h3.textContent}\n\n`));
    });
    tempDiv.querySelectorAll('h4').forEach(h4 => {
      h4.replaceWith(document.createTextNode(`\n#### ${h4.textContent}\n\n`));
    });
    tempDiv.querySelectorAll('p').forEach(p => {
      p.replaceWith(document.createTextNode(`\n${p.textContent}\n\n`));
    });
    tempDiv.querySelectorAll('div').forEach(div => {
      div.replaceWith(document.createTextNode(`\n${div.textContent}\n`));
    });

    let mdText = tempDiv.textContent;

    let md = `# ${activeSutta.title || 'Không có tiêu đề'}\n\n`;
    if (activeSutta.subtitle) {
      md += `*${activeSutta.subtitle}*\n\n`;
    }
    
    // Clean up extra newlines
    mdText = mdText.replace(/\n{3,}/g, '\n\n');
    md += mdText.trim();

    const standaloneList = Object.entries(activeSutta.annotations || {}).filter(([id, anno]) => anno.standalone || (id && id.startsWith('anno-standalone-')));
    if (standaloneList.length > 0) {
      md += '\n\n## 📌 Chú giải chung\n\n';
      standaloneList.forEach(([, anno]) => {
        if (anno.word) {
          md += `- **${anno.word}**: ${anno.note}\n\n`;
        } else {
          md += `- ${anno.note}\n\n`;
        }
      });
    }

    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSutta.title || 'kinh'}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setShowExportMenu(false);
  };

  const handleExportTxt = () => {
    if (!activeSutta) return;

    const editor = document.querySelector('.full-editor');
    const contentHtml = editor ? editor.innerHTML : (activeSutta.htmlContent || '');

    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = contentHtml;

    const marks = tempDiv.querySelectorAll('mark.annotated');
    marks.forEach(mark => {
      const id = mark.dataset.annotationId;
      const annotation = activeSutta.annotations?.[id];
      if (annotation && annotation.note) {
        const noteSpan = document.createElement('span');
        noteSpan.innerText = ` [Chú giải: ${annotation.note}]`;
        mark.after(noteSpan);
      }
    });

    let txt = `${activeSutta.title || 'Kinh'}\n`;
    if (activeSutta.subtitle) {
      txt += `${activeSutta.subtitle}\n`;
    }
    txt += '====================================\n\n';
    txt += (tempDiv.innerText || tempDiv.textContent || '').trim();

    const standaloneList = Object.entries(activeSutta.annotations || {}).filter(([id, anno]) => anno.standalone || (id && id.startsWith('anno-standalone-')));
    if (standaloneList.length > 0) {
      txt += '\n\n====================================\n';
      txt += '📌 CHÚ GIẢI CHUNG\n';
      txt += '====================================\n\n';
      standaloneList.forEach(([, anno]) => {
        if (anno.word) {
          txt += `• ${anno.word}: ${anno.note}\n\n`;
        } else {
          txt += `• ${anno.note}\n\n`;
        }
      });
    }

    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSutta.title || 'kinh'}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setShowExportMenu(false);
  };

  return (
    <div className={`app${isDeepMode ? ' deep-mode' : ''}`}>
      {isDeepMode && (
        <div className="deep-mode-floating-bar">
          {isCompact && autoScroll && (
            <button className="icon-btn mobile-pause-btn" onClick={() => setAutoScroll(false)} aria-label="Dừng tự cuộn">
              <IconPause size={16} />
            </button>
          )}
          {hasReader && (isCompact ? (
            <button className="btn btn-sm btn-ghost" onClick={() => openAnnotations()} aria-haspopup="dialog" aria-controls="reader-notes">
              <IconNotes size={16} />
              <span>Chú giải</span>
            </button>
          ) : (
            <button
              className={`btn btn-sm ${showRightSidebar ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setShowRightSidebar(!showRightSidebar)}
              title={showRightSidebar ? 'Ẩn khung chú giải' : 'Hiện khung chú giải'}
            >
              <IconNotes size={14} />
              <span>{showRightSidebar ? 'Chú giải: Bật' : 'Chú giải: Tắt'}</span>
            </button>
          ))}
          <button
            className="btn btn-sm btn-primary"
            onClick={() => setIsDeepMode(false)}
            title="Thoát chế độ tập trung (F11 hoặc ESC)"
          >
            <IconClose size={13} />
            <span>Thoát tập trung</span>
          </button>
        </div>
      )}

      {libraryMode && <PassageLibrary typeFilter={typeFilter} setTypeFilter={setTypeFilter} mode={libraryMode} close={() => setLibraryMode(null)} open={openPassage} />}
      <Sidebar typeFilter={typeFilter} setTypeFilter={setTypeFilter} onLibrary={openLibrary} onUpload={openUpload} compact={isCompact}
        mobileOpen={mobilePanel === 'library'} onCloseMobile={closeMobilePanel} />

      <div className="main">
        {/* Top bar */}
        <header className="topbar">
          {isCompact && (view === 'settings' ? (
            <button className="icon-btn mobile-menu-btn" onClick={() => setView('reader')} aria-label="Quay về bài đọc">
              <IconChevronLeft size={22} />
            </button>
          ) : (
            <button className="icon-btn mobile-menu-btn" onClick={() => setMobilePanel('library')}
              aria-label="Mở thư viện" aria-haspopup="dialog" aria-controls="sutta-library">
              <IconBookOpen size={21} />
            </button>
          ))}
          <div className="topbar-title">
            {view === 'settings' ? 'Cài đặt chung' : activeSutta?.title || 'Sutta Annotator'}
          </div>

          {!isCompact && authEnabled && (
            <button
              className="topbar-action-btn account-topbar"
              onClick={account ? () => setView('settings') : signIn}
              title={account?.email || 'Đăng nhập bằng Google'}
            >
              {account ? 'Tài khoản' : 'Đăng nhập Google'}
            </button>
          )}

          {isCompact && hasReader && (
            <button className="icon-btn mobile-tools-btn" onClick={() => setMobilePanel('tools')}
              aria-label="Tùy chọn đọc" aria-haspopup="dialog" aria-controls="reader-tools">
              <IconSettings size={20} />
            </button>
          )}

          {!isCompact && hasReader && (
            <div className="topbar-actions">
              {annotationCount > 0 && (
                <button
                  className="topbar-anno-count"
                  onClick={() => setShowRightSidebar(!showRightSidebar)}
                  title="Xem danh sách chú giải"
                >
                  {annotationCount} chú giải
                </button>
              )}
              <button
                ref={exportBtnRef}
                className={`topbar-action-btn${showExportMenu ? ' active' : ''}`}
                onClick={toggleExportMenu}
                title="Xuất file kèm chú thích"
                id="toolbar-export-btn"
              >
                <IconDownload size={14} />
                <span className="topbar-action-label">Xuất file</span>
              </button>
              <button
                className="topbar-action-btn topbar-action-primary"
                onClick={() => copyShareUrl(true)}
                title="Sao chép liên kết chia sẻ"
                id="toolbar-copy-share-url"
              >
                <IconLink size={14} />
                <span className="topbar-action-label">Chia sẻ</span>
              </button>
            </div>
          )}
        </header>

        {isCompact && hasReader && !isDeepMode && (
          <div className="mobile-reader-nav">
            <div className="segmented-control" role="group" aria-label="Nội dung bài đọc">
              <button className={`segmented-option${!showSummary ? ' active' : ''}`} aria-pressed={!showSummary}
                onClick={() => setShowSummary(false)}>{contentType(activeSutta) === 'docs' ? 'Tài liệu' : 'Bản kinh'}</button>
              <button className={`segmented-option${showSummary ? ' active' : ''}`} aria-pressed={showSummary}
                onClick={() => setShowSummary(true)}>Giải thích</button>
            </div>
            <button className="tbar-btn mobile-notes-btn" onClick={() => openAnnotations()}
              aria-haspopup="dialog" aria-controls="reader-notes">
              <IconNotes size={16} />
              <span>Chú giải</span>
              {annotationCount > 0 && <span className="mobile-note-count">{annotationCount}</span>}
            </button>
            {autoScroll && (
              <button className="icon-btn" onClick={() => setAutoScroll(false)} aria-label="Dừng tự cuộn">
                <IconPause size={16} />
              </button>
            )}
          </div>
        )}

        {hasReader && (
          <ResponsivePanel id="reader-tools" className="toolbar" label={isCompact ? 'Tùy chọn đọc' : 'Công cụ đọc'}
            compact={isCompact} open={mobilePanel === 'tools'} onClose={closeMobilePanel}>
            {isCompact && (
              <header className="mobile-tools-header">
                <h2>Tùy chọn đọc</h2>
                <button className="icon-btn" onClick={closeMobilePanel} aria-label="Đóng tùy chọn đọc"><IconClose size={18} /></button>
              </header>
            )}
            {/* View modes */}
            <div className="toolbar-cluster">
              <select className="tbar-select" aria-label="Loại nội dung" disabled={readerLocked}
                title={readerLocked ? 'Mở khóa để đổi loại nội dung' : 'Đổi loại nội dung'}
                value={contentType(activeSutta)}
                onChange={e => {
                  const type = e.target.value;
                  updateSutta(activeSutta.id, { type });
                  followType(type);
                }}>
                {Object.entries(typeLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
              </select>
              <button
                id="toolbar-lock"
                className={`tbar-btn ${readerLocked ? 'active' : ''}`}
                aria-pressed={readerLocked}
                aria-label="Khóa chỉnh sửa"
                aria-keyshortcuts="Control+Alt+L"
                title={readerLocked ? 'Mở khóa chỉnh sửa (Ctrl+Alt+L)' : 'Khóa chỉnh sửa và ẩn con trỏ (Ctrl+Alt+L)'}
                onClick={toggleReaderLock}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <rect x="4" y="10" width="16" height="12" rx="2" />
                  <path d={readerLocked ? 'M7 10V7a5 5 0 0 1 10 0v3' : 'M7 10V7a5 5 0 0 1 10 0'} />
                </svg>
                <span>{readerLocked ? 'Đã khóa' : 'Khóa'}</span>
              </button>
              <button
                className={`tbar-btn ${isDeepMode ? 'active' : ''}`}
                onClick={() => { closeMobilePanel(); setIsDeepMode(!isDeepMode); }}
                title="Chế độ đọc tập trung (F11)"
                id="toolbar-deep-mode"
              >
                <IconFocus size={14} />
                <span>Tập trung</span>
              </button>
              {!isCompact && (
                <>
                  <button
                    className={`tbar-btn ${showSummary ? 'active' : ''}`}
                    onClick={() => setShowSummary(!showSummary)}
                    title={showSummary ? 'Quay lại bản gốc' : 'Xem bản giải thích hoặc tóm tắt'}
                  >
                    <IconBookOpen size={14} />
                    <span>Giải thích</span>
                  </button>
                  <button
                    className={`tbar-btn ${showRightSidebar ? 'active' : ''}`}
                    onClick={() => setShowRightSidebar(!showRightSidebar)}
                    title={showRightSidebar ? 'Ẩn khung chú giải' : 'Hiện khung chú giải'}
                    id="toolbar-toggle-right-sidebar"
                  >
                    <IconNotes size={14} />
                    <span>Chú giải</span>
                  </button>
                </>
              )}
            </div>

            <div className="toolbar-sep" />

            {/* Reading mode segmented toggle */}
            <div className="segmented-control" role="group" aria-label="Chế độ đọc">
              <button
                className={`segmented-option ${settings.readingMode !== 'paged' ? 'active' : ''}`}
                aria-pressed={settings.readingMode !== 'paged'}
                onClick={() => updateSetting('readingMode', 'scroll')}
                title="Cuộn dọc liên tục"
                id="toolbar-mode-scroll"
              >
                <IconScroll size={13} />
                <span>Cuộn</span>
              </button>
              <button
                className={`segmented-option ${settings.readingMode === 'paged' ? 'active' : ''}`}
                aria-pressed={settings.readingMode === 'paged'}
                onClick={() => updateSetting('readingMode', 'paged')}
                title="Lật từng trang như đọc sách"
                id="toolbar-mode-paged"
              >
                <IconPaged size={13} />
                <span>Lật trang</span>
              </button>
            </div>

            <div className="toolbar-sep" />

            {/* Markdown toggle + Auto scroll */}
            <div className="toolbar-cluster">
              <button
                className={`tbar-btn ${settings.markdownEnabled !== false ? 'active' : ''}`}
                aria-pressed={settings.markdownEnabled !== false}
                aria-label="Định dạng Markdown"
                onClick={() => updateSetting('markdownEnabled', settings.markdownEnabled === false)}
                title={settings.markdownEnabled !== false ? 'Đang bật định dạng Markdown (nhấn để chuyển văn bản thuần)' : 'Đang xem văn bản thuần (nhấn để bật định dạng Markdown)'}
                id="toolbar-toggle-markdown"
              >
                <IconMarkdown size={14} />
                <span>{isCompact ? 'Markdown' : 'MD'}</span>
              </button>

              <button
                className={`tbar-btn ${autoScroll ? 'active' : ''}`}
                onClick={() => setAutoScroll(!autoScroll)}
                title="Tự động cuộn trang"
              >
                {autoScroll ? <IconPause size={13} /> : <IconPlay size={13} />}
                <span>{autoScroll ? 'Dừng' : 'Tự cuộn'}</span>
              </button>
              {autoScroll && (
                <input
                  type="number"
                  className="number-input"
                  min="0.5"
                  max="50"
                  step="0.5"
                  value={autoScrollSpeed}
                  onChange={(e) => setAutoScrollSpeed(Math.max(0.1, Number(e.target.value)))}
                  style={{ width: 52 }}
                  title="Tốc độ cuộn"
                  aria-label="Tốc độ cuộn"
                />
              )}
            </div>

            {!isCompact && <div style={{ flex: 1 }} />}

            {/* Appearance controls */}
            {isCompact && <h3 className="mobile-tools-section-title">Giao diện</h3>}
            <div className="toolbar-cluster toolbar-appearance">
              <div className="segmented-control" role="group" aria-label="Chủ đề màu">
                <button
                  className={`segmented-option segmented-icon ${settings.theme === 'light' || !settings.theme ? 'active' : ''}`}
                  aria-pressed={settings.theme === 'light' || !settings.theme}
                  onClick={() => updateSetting('theme', 'light')}
                  title="Giao diện sáng"
                  aria-label="Giao diện sáng"
                >
                  <IconSun size={14} />
                </button>
                <button
                  className={`segmented-option segmented-icon ${settings.theme === 'sepia' ? 'active' : ''}`}
                  aria-pressed={settings.theme === 'sepia'}
                  onClick={() => updateSetting('theme', 'sepia')}
                  title="Giao diện giấy ấm (Sepia)"
                  aria-label="Giao diện giấy ấm"
                >
                  <IconSepia size={14} />
                </button>
                <button
                  className={`segmented-option segmented-icon ${settings.theme === 'dark' ? 'active' : ''}`}
                  aria-pressed={settings.theme === 'dark'}
                  onClick={() => updateSetting('theme', 'dark')}
                  title="Giao diện tối"
                  aria-label="Giao diện tối"
                >
                  <IconMoon size={14} />
                </button>
              </div>

              <div className="tbar-divider" />

              <select
                className="tbar-select"
                value={settings.fontFamily}
                onChange={e => updateSetting('fontFamily', e.target.value)}
                id="toolbar-font"
                title="Font chữ nội dung"
                aria-label="Font chữ nội dung"
              >
                <option value="Lora">Lora</option>
                <option value="Times New Roman">Times</option>
                <option value="Google Sans">Sans</option>
              </select>

              <div className="tbar-divider" />

              <div className="tbar-size-control">
                <button
                  className="tbar-btn tbar-icon"
                  onClick={() => updateSetting('fontSize', Math.max(12, settings.fontSize - 1))}
                  title="Giảm cỡ chữ"
                  aria-label="Giảm cỡ chữ"
                >
                  A−
                </button>
                <span className="tbar-value" id="toolbar-fontsize">{settings.fontSize}</span>
                <button
                  className="tbar-btn tbar-icon"
                  onClick={() => updateSetting('fontSize', Math.min(28, settings.fontSize + 1))}
                  title="Tăng cỡ chữ"
                  aria-label="Tăng cỡ chữ"
                >
                  A+
                </button>
              </div>

              <div className="tbar-divider" />

              <button
                type="button"
                className="tbar-color-swatch"
                style={{ background: settings.annotationColor }}
                onClick={() => document.getElementById('toolbar-color-input')?.click()}
                title="Màu chữ chú thích"
                aria-label="Màu chữ chú thích"
              />
              <input
                id="toolbar-color-input"
                type="color"
                value={settings.annotationColor}
                onChange={e => updateSetting('annotationColor', e.target.value)}
                style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }}
              />
            </div>
            {isCompact && (
              <div className="mobile-tools-actions">
                <button className="btn btn-sm btn-ghost" onClick={() => { closeMobilePanel(); copyShareUrl(true); }}>
                  <IconLink size={16} /> Sao chép liên kết
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => { closeMobilePanel(); setPublishing(activeSutta); }}>
                  <IconBookOpen size={16} /> Công bố qua API
                </button>
                <h3 className="mobile-tools-section-title">Xuất file kèm chú thích</h3>
                <div className="mobile-export-options">
                  <button className="btn btn-sm" onClick={() => { closeMobilePanel(); handleExportHtml(); }}>HTML</button>
                  <button className="btn btn-sm" onClick={() => { closeMobilePanel(); handleExportMd(); }}>Markdown</button>
                  <button className="btn btn-sm" onClick={() => { closeMobilePanel(); handleExportTxt(); }}>Văn bản</button>
                </div>
              </div>
            )}
          </ResponsivePanel>
        )}

        {/* Export dropdown menu rendered via Portal to document.body so toolbar overflow never clips it */}
        {!isCompact && showExportMenu && createPortal(
          <>
            <div
              style={{ position: 'fixed', inset: 0, zIndex: 9998, background: 'transparent' }}
              onClick={() => setShowExportMenu(false)}
            />
            <div
              className="export-dropdown-menu"
              style={{
                position: 'fixed',
                top: exportMenuPos.top,
                left: exportMenuPos.left,
                zIndex: 9999,
              }}
            >
              <div className="export-dropdown-header">
                Xuất file kèm chú thích
              </div>
              <button className="tbar-menu-item" onClick={handleExportHtml} title="Xuất file HTML đầy đủ định dạng và chú giải">
                <IconFileText size={14} />
                <span>HTML (.html)</span>
              </button>
              <button className="tbar-menu-item" onClick={handleExportMd} title="Xuất file Markdown tương thích Obsidian, Notion">
                <IconMarkdown size={14} />
                <span>Markdown (.md)</span>
              </button>
              <button className="tbar-menu-item" onClick={handleExportTxt} title="Xuất file văn bản thuần">
                <IconNotes size={14} />
                <span>Văn bản (.txt)</span>
              </button>
              <button className="tbar-menu-item" onClick={() => { setShowExportMenu(false); setPublishing(activeSutta); }}>
                <IconBookOpen size={14} />
                <span>Công bố qua API</span>
              </button>
            </div>
          </>,
          document.body
        )}

        {publishing && createPortal(
          <PublishDialog sutta={publishing} onClose={() => setPublishing(null)} />,
          document.body
        )}
        {/* Content area */}
        {view === 'settings' ? (
          <Settings />
        ) : activeSutta ? (
          <SuttaReader locked={readerLocked} sutta={activeSutta} passageTarget={passageTarget} finishJump={finishJump}
            isMobile={isCompact} onOpenAnnotation={openAnnotations} />
        ) : (
          <div className="empty-state">
            <div className="empty-state-icon"><IconDharma size={44} /></div>
            <h1 className="empty-state-title">Sutta Annotator</h1>
            <p className="empty-state-desc">
              Mở thư viện để chọn bài đọc, hoặc thêm bài mới để bắt đầu đọc và chú giải.
            </p>
            <button className="btn btn-primary" onClick={openUpload}>
              <IconPlus size={15} />
              <span>Thêm bài đầu tiên</span>
            </button>
          </div>
        )}
      </div>

      {hasReader && (isCompact || settings.annotationDisplay === 'sidebar' || showRightSidebar) && (
        <>
          {!isCompact && <div
            className="resizer-right desktop-only"
            onMouseDown={startResizingRight}
          />}
          <ResponsivePanel as="aside" id="reader-notes" className="sidebar right-sidebar" label="Chú giải"
            compact={isCompact} open={mobilePanel === 'notes'} onClose={closeMobilePanel}
            style={isCompact ? undefined : { width: rightSidebarWidth, minWidth: rightSidebarWidth }}>
            <div className="sidebar-header right-sidebar-header">
              <button className="icon-btn mobile-close-btn right-sidebar-close" onClick={closeMobilePanel} aria-label="Đóng khung chú giải">
                <IconClose size={16} />
              </button>
              <div className="right-sidebar-title">Chú giải</div>
              <button
                className="btn btn-sm btn-primary"
                disabled={readerLocked}
                onClick={() => {
                  closeMobilePanel();
                  window.dispatchEvent(new CustomEvent('create-standalone-annotation'));
                }}
                title="Thêm chú giải tự do (không cần bôi đen văn bản)"
                style={{ marginLeft: 'auto' }}
              >
                <IconPlus size={13} />
                <span>Thêm</span>
              </button>
            </div>
            <div className="sidebar-list right-sidebar-list">
              <RightSidebarAnnotations
                locked={readerLocked}
                annotations={activeSutta.annotations}
                suttaId={activeSutta.id}
                onCloseMobile={closeMobilePanel}
                removeAnnotation={removeAnnotation}
                updateSutta={updateSutta}
              />
            </div>
          </ResponsivePanel>
        </>
      )}

      {showUpload && <UploadModal initialType={typeFilter} onAdded={followType} onClose={() => setShowUpload(false)} />}
      {toastMessage && <div className="toast-notification">{toastMessage}</div>}
      {authNotice && !toastMessage && view !== 'settings' && <div role="status" className="toast-notification">{authNotice}</div>}
    </div>
  );
}

const RightSidebarAnnotations = memo(function RightSidebarAnnotations({
  annotations,
  locked,
  suttaId,
  onCloseMobile,
  removeAnnotation,
  updateSutta,
}) {
  const entries = useMemo(() => Object.entries(annotations || {}), [annotations]);

  if (entries.length === 0) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: 13, textAlign: 'center', marginTop: 20, lineHeight: 1.6 }}>
        Chưa có chú giải nào.<br />
        {!locked && <>Bấm <strong>"+ Thêm chú giải"</strong> ở trên hoặc bôi đen văn bản để tạo chú thích.</>}
      </div>
    );
  }

  return (
    <>
      {entries.map(([id, anno]) => {
        const isStandalone = anno.standalone || (id && id.startsWith('anno-standalone-'));
        return (
          <div
            key={id}
            id={`sidebar-anno-${id}`}
            className="anno-card"
          >
            <button
              type="button"
              className="anno-card-content"
              disabled={locked && isStandalone}
              onClick={() => {
                if (isStandalone) {
                  onCloseMobile();
                  window.dispatchEvent(new CustomEvent('edit-annotation', { detail: { annotationId: id, initialWord: anno.word, isStandalone: true } }));
                  return;
                }

                const mark = document.querySelector(`mark[data-annotation-id="${CSS.escape(id)}"]`);
                if (!mark) return;
                onCloseMobile();
                mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
                const originalBg = mark.style.background;
                mark.style.background = 'color-mix(in srgb, var(--annotation-color) 25%, transparent)';
                setTimeout(() => mark.style.background = originalBg, 1500);
              }}
            >
              <span className="anno-card-word">
                {isStandalone ? (anno.word || 'Chú giải chung') : anno.word}
              </span>
              <span className="anno-card-note">{anno.note}</span>
            </button>
            {!locked && <div className="anno-card-actions">
              <button
                className="icon-btn"
                onClick={() => {
                  onCloseMobile();
                  window.dispatchEvent(new CustomEvent('edit-annotation', { detail: { annotationId: id, initialWord: anno.word, isStandalone } }));
                }}
                title="Sửa chú giải"
                aria-label="Sửa chú giải"
              >
                <IconEdit size={13} />
              </button>
              <button
                className="icon-btn anno-delete-btn"
                onClick={() => {
                  if (window.confirm('Xóa chú giải này?')) {
                    removeAnnotation(suttaId, id);
                    if (!isStandalone) {
                      const mark = document.querySelector(`mark[data-annotation-id="${CSS.escape(id)}"]`);
                      if (mark) {
                        const editor = mark.closest('.full-editor');
                        const parent = mark.parentNode;
                        while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
                        parent.removeChild(mark);
                        if (editor && updateSutta) {
                          updateSutta(suttaId, { htmlContent: editor.innerHTML });
                        }
                      }
                    }
                  }
                }}
                title="Xóa chú giải"
                aria-label="Xóa chú giải"
              >
                <IconTrash size={13} />
              </button>
            </div>}
          </div>
        );
      })}
    </>
  );
});


export default function App() {
  const auth = useGoogleAccount();
  if (!auth.session) return <div className="empty-state">Đang tải dữ liệu…</div>;
  return (
    <AppProvider key={auth.session.account?.id || 'guest'} auth={auth}>
      <AppShell />
    </AppProvider>
  );
}
