import { Component, Suspense, lazy, useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { set as setStore, del as delStore } from 'idb-keyval';
import { readBrowserAudio } from '../data/browserLibrary';
import { useApp } from '../context/AppContext';
import { textToHtml } from '../utils/markdownHtml';
import { useMermaidReader } from '../utils/mermaidReader';
import { useMathReader } from '../utils/mathReader';
import { migrateSuttaToHtml, readerHtml } from '../utils/readerHtml';
import { createTextIndex, locatePassage } from '../utils/passages';
import { insertSummaryImages, isSummaryImageSource, readSummaryImage, resolveSummaryImages } from '../utils/summaryImages';
import { SavePassage } from './PassageLibrary';
import PodcastPlayer from './PodcastPlayer';
import ReaderContents from './ReaderContents';
import {
  IconHeadphones,
  IconUpload,
  IconLink,
  IconClose,
  IconEdit,
  IconTrash,
  IconChevronLeft,
  IconChevronRight,
} from './Icons';

const SummaryEditor = lazy(() => import('./SummaryEditor'));
const MarkdownSummary = lazy(() => import('./MarkdownSummary'));

class SummaryBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="summary-load-status" role="alert">
          <p>Không tải được bản giải thích.</p>
          <button className="btn btn-sm" onClick={() => window.location.reload()}>Tải lại trang</button>
        </div>
      );
    }
    return (
      <Suspense fallback={<div className="summary-load-status" role="status">Đang tải bản giải thích…</div>}>
        {this.props.children}
      </Suspense>
    );
  }
}

function AnnotationPopup({ annotationId, initialWord, isStandalone, suttaId, onClose, onRemoveMark }) {
  const { addAnnotation, removeAnnotation, activeSutta } = useApp();
  const existing = activeSutta?.annotations?.[annotationId];
  const standaloneMode = isStandalone || existing?.standalone || (annotationId && annotationId.startsWith('anno-standalone-'));
  const [word, setWord] = useState(existing?.word || initialWord || '');
  const [note, setNote] = useState(existing?.note || '');
  const ref = useRef();

  useEffect(() => {
    ref.current?.focus();
  }, []);

  function handleSave() {
    if (!note.trim()) return;
    addAnnotation(
      suttaId,
      annotationId,
      word.trim(),
      note.trim(),
      standaloneMode ? { standalone: true } : {}
    );
    onClose();
  }

  function handleDelete() {
    removeAnnotation(suttaId, annotationId);
    if (!standaloneMode && onRemoveMark) onRemoveMark(annotationId);
    onClose();
  }

  return (
    <div className="modal-overlay">
      <div className="modal" style={{ width: 440 }}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ fontSize: 16 }}>
            {standaloneMode ? 'Chú giải tự do' : 'Chú thích từ ngữ'}
          </h2>
          <button
            className="icon-btn"
            onClick={() => { if (!existing && !standaloneMode && onRemoveMark) onRemoveMark(annotationId); onClose(); }}
            aria-label="Đóng"
          >
            <IconClose size={15} />
          </button>
        </div>

        {standaloneMode && (
          <div className="form-group" style={{ marginBottom: 12 }}>
            <label className="form-label">Tiêu đề hoặc từ khóa (tùy chọn)</label>
            <input
              className="form-input"
              value={word}
              onChange={e => setWord(e.target.value)}
              placeholder="Ví dụ: Ý nghĩa đoạn kinh, Khái niệm Nghiệp..."
              style={{ padding: '8px 10px' }}
            />
          </div>
        )}

        <div className="form-group">
          <label className="form-label">Nội dung chú giải</label>
          <textarea
            ref={ref}
            className="form-textarea"
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="Nhập nội dung giải thích, chú giải..."
            style={{ minHeight: 110 }}
            onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) handleSave(); }}
          />
          <div className="desktop-only" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>Nhấn Ctrl + Enter để lưu nhanh</div>
        </div>
        <div className="modal-actions">
          {existing && (
            <button className="btn btn-danger btn-sm" onClick={handleDelete}>Xóa chú thích</button>
          )}
          <button className="btn btn-sm btn-ghost" onClick={() => { if(!existing && !standaloneMode && onRemoveMark) onRemoveMark(annotationId); onClose(); }}>Hủy</button>
          <button className="btn btn-sm btn-primary" onClick={handleSave} disabled={!note.trim()}>
            {existing ? 'Cập nhật' : 'Lưu chú thích'}
          </button>
        </div>
      </div>
    </div>
  );
}

function AnnotationTooltip({ locked, annotation, x, y, pinned, onClose, onEdit, annotationId, suttaId, onRemoveMark }) {
  const { removeAnnotation } = useApp();
  const ref = useRef();

  const style = {
    position: 'fixed',
    left: Math.max(8, Math.min(x, window.innerWidth - 348)),
    top: y,
    zIndex: 1000,
  };

  useEffect(() => {
    if (!pinned) return;
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [pinned, onClose]);

  return (
    <div ref={ref} className="annotation-tooltip visible" style={style}>
      <div>{annotation.note}</div>
      {pinned && (
        <div className="annotation-tooltip-actions">
          <button className="tooltip-btn" disabled={locked} onClick={onEdit}>
            <IconEdit size={12} />
            <span>Sửa</span>
          </button>
          <button className="tooltip-btn danger" disabled={locked} onClick={() => { removeAnnotation(suttaId, annotationId); if(onRemoveMark) onRemoveMark(annotationId); onClose(); }}>
            <IconTrash size={12} />
            <span>Xóa</span>
          </button>
          <button className="tooltip-btn" onClick={onClose}>Đóng</button>
        </div>
      )}
    </div>
  );
}

function FindReplaceBar({
  findText,
  setFindText,
  onClose,
  updateSuttaContent,
  focusReplace,
  isEditingSummary,
  showSummary,
  summaryContent,
  suttaId,
  updateSutta,
  onUpdateSummary,
}) {
  const [replaceText, setReplaceText] = useState('');
  const [debouncedFind, setDebouncedFind] = useState(findText);
  const replaceInputRef = useRef();
  const findInputRef = useRef();

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedFind(findText);
    }, 250);
    return () => clearTimeout(timer);
  }, [findText]);

  useEffect(() => {
    if (focusReplace && replaceInputRef.current) {
      replaceInputRef.current.focus();
    } else if (findInputRef.current) {
      findInputRef.current.focus();
    }
  }, [focusReplace]);

  useEffect(() => {
    if (!window.CSS || !CSS.highlights || isEditingSummary) {
      if (window.CSS && CSS.highlights) CSS.highlights.clear();
      return;
    }
    const container = document.querySelector('.full-editor') || document.querySelector('.markdown-body');
    const query = debouncedFind ? debouncedFind.trim() : '';
    if (!query || query.length < 2 || !container) {
      CSS.highlights.clear();
      return;
    }

    try {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null, false);
      const ranges = [];
      let node;
      const searchLen = query.length;
      const searchLower = query.toLowerCase();

      while ((node = walker.nextNode())) {
        let text = node.nodeValue.toLowerCase();
        let startIndex = 0;
        while ((startIndex = text.indexOf(searchLower, startIndex)) !== -1) {
          const range = new Range();
          range.setStart(node, startIndex);
          range.setEnd(node, startIndex + searchLen);
          ranges.push(range);
          if (ranges.length >= 500) break;
          startIndex += searchLen;
        }
        if (ranges.length >= 500) break;
      }

      const highlight = new Highlight(...ranges);
      CSS.highlights.set('search-results', highlight);
    } catch (e) {
      console.error(e);
    }

    return () => {
      if (CSS.highlights) CSS.highlights.clear();
    };
  }, [debouncedFind, isEditingSummary]);

  const doReplaceAll = () => {
    const query = findText ? findText.trim() : '';
    if (!query || query.length < 2) return;

    if (showSummary || isEditingSummary) {
      if (!summaryContent) return;
      const escapedFind = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escapedFind, 'gi');
      const newContent = summaryContent.replace(regex, () => replaceText);
      if (onUpdateSummary) {
        onUpdateSummary(newContent);
      } else {
        updateSutta(suttaId, { summaryContent: newContent });
      }
      return;
    }

    const editorEl = document.querySelector('.full-editor');
    if (!editorEl) return;

    const walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT, null, false);
    const nodes = [];
    let node;
    while ((node = walker.nextNode())) {
      nodes.push(node);
    }
    
    let count = 0;
    const searchLower = query.toLowerCase();

    nodes.forEach(n => {
      let text = n.nodeValue;
      let lowerText = text.toLowerCase();
      if (lowerText.includes(searchLower)) {
        const escapedFind = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escapedFind, 'gi');
        n.nodeValue = text.replace(regex, () => replaceText);
        count++;
      }
    });

    if (count > 0) {
      updateSuttaContent(editorEl.innerHTML);
    }
  };

  return (
    <div style={{
      position: 'absolute', top: 16, right: 16, background: 'var(--bg)', border: '1px solid var(--border)',
      padding: '8px 12px', borderRadius: 8, display: 'flex', gap: 8, alignItems: 'center', zIndex: 1000,
      boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
    }}>
      <style>{`
        ::highlight(search-results) {
          background-color: rgba(255, 193, 7, 0.4);
          color: inherit;
        }
      `}</style>
      <input 
        ref={findInputRef}
        value={findText} 
        onChange={e=>setFindText(e.target.value)} 
        placeholder="Tìm kiếm..." 
        className="form-input" 
        style={{ width: 140, padding: '6px 10px', fontSize: 13 }} 
      />
      <input 
        ref={replaceInputRef}
        value={replaceText} 
        onChange={e=>setReplaceText(e.target.value)} 
        placeholder="Thay thế bằng..." 
        className="form-input" 
        style={{ width: 140, padding: '6px 10px', fontSize: 13 }} 
        onKeyDown={e => { if(e.key === 'Enter') doReplaceAll() }}
      />
      <button className="btn btn-sm btn-primary" onClick={doReplaceAll}>Thay thế tất cả</button>
      <button className="btn btn-sm btn-ghost" onClick={onClose} style={{ padding: '4px 8px' }}>✕</button>
    </div>
  );
}

function FullEditor({ locked, sutta, annotationMode, onShowPopup, onShowTooltip, updateSuttaContent, isMobile, onOpenFindReplace, isPagedMode, markdownEnabled }) {
  const ref = useRef();
  const lastRenderKeyRef = useRef(null);
  const lastRenderedHtmlRef = useRef('');
  const pastedDocument = useRef(null);
  const [resizingMark, setResizingMark] = useState(null);
  if (locked && resizingMark) setResizingMark(null);

  useEffect(() => {
    if (!ref.current) return;
    const renderKey = `${sutta.id}::${markdownEnabled ? 'md' : 'raw'}`;
    if (lastRenderKeyRef.current !== renderKey) {
      lastRenderKeyRef.current = renderKey;
      pastedDocument.current = null;
      ref.current.dataset.suttaId = sutta.id;
      ref.current.innerHTML = readerHtml(sutta, markdownEnabled);
      lastRenderedHtmlRef.current = ref.current.innerHTML;
    }
  }, [sutta, markdownEnabled]);
  useMermaidReader(ref, markdownEnabled);
  useMathReader(ref, markdownEnabled);

  const handlePaste = (event) => {
    const editor = event.currentTarget;
    if (!markdownEnabled || !editor.isContentEditable) return;
    const text = event.clipboardData.getData('text/plain');
    const selection = window.getSelection();
    if (!text || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return;

    event.preventDefault();
    const replaceAll = (!editor.textContent.trim() && !editor.querySelector('img, hr, table, mark')) ||
      (!range.collapsed && range.toString() === editor.textContent);
    if (!replaceAll) {
      // Ignore clipboard fonts and wrappers, keeping native caret and undo behavior.
      document.execCommand('insertText', false, text);
      return;
    }

    const raw = textToHtml(text, { enableMarkdown: false });
    const rendered = readerHtml({ ...sutta, htmlContent: raw }, true);
    const template = document.createElement('template');
    template.innerHTML = rendered;
    const preview = template.innerHTML;
    selection.selectAllChildren(editor);
    // Chrome can keep a heading or bold wrapper even after Select All + Delete.
    if (!document.execCommand('insertHTML', false, preview) || editor.innerHTML !== preview) {
      editor.replaceChildren(template.content);
      selection.selectAllChildren(editor);
      selection.collapseToEnd();
    }
    pastedDocument.current = { raw, preview };
  };

  const handleBlur = () => {
    if (!ref.current) return;
    const currentHtml = ref.current.innerHTML;
    const pasted = pastedDocument.current;
    pastedDocument.current = null;
    if (currentHtml !== lastRenderedHtmlRef.current) {
      if (pasted?.preview === currentHtml) {
        updateSuttaContent(pasted.raw);
        lastRenderedHtmlRef.current = ref.current.innerHTML;
        return;
      }
      const nextHtml = currentHtml ? readerHtml({ ...sutta, htmlContent: currentHtml }, markdownEnabled) : '';
      if (nextHtml !== currentHtml) {
        ref.current.innerHTML = nextHtml;
      }
      updateSuttaContent(ref.current.innerHTML);
      lastRenderedHtmlRef.current = ref.current.innerHTML;
    }
  };

  const createAnnotation = useCallback((range) => {
    if (!ref.current.contains(range.commonAncestorContainer)) return;

    const id = 'anno-' + Date.now();
    const mark = document.createElement('mark');
    mark.className = 'annotated';
    mark.dataset.annotationId = id;

    if (range.collapsed) {
      mark.innerHTML = '&nbsp;';
      mark.classList.add('space-annotation');
      range.insertNode(mark);
    } else {
      try {
        const content = range.extractContents();
        mark.appendChild(content);
        range.insertNode(mark);
      } catch {
        return; // ignore complex overlapping selections for now
      }
    }

    const sel = window.getSelection();
    sel.removeAllRanges();
    lastRenderedHtmlRef.current = ref.current.innerHTML;
    updateSuttaContent(ref.current.innerHTML);

    onShowPopup({
      annotationId: id,
      initialWord: mark.textContent.trim() || 'khoảng trống',
      target: mark
    });
  }, [updateSuttaContent, onShowPopup]);

  useEffect(() => {
    if (locked) return;
    const handleShortcutAnnotate = () => {
      if (resizingMark) return;
      const sel = window.getSelection();
      if (!sel.rangeCount) return;
      createAnnotation(sel.getRangeAt(0));
    };

    window.addEventListener('shortcut-annotate', handleShortcutAnnotate);
    return () => window.removeEventListener('shortcut-annotate', handleShortcutAnnotate);
  }, [createAnnotation, resizingMark, locked]);

  const handleMouseUp = (e) => {
    if (resizingMark) return;

    let target = e.target;
    while (target && target !== ref.current) {
      if (target.tagName === 'MARK') {
        const rect = target.getBoundingClientRect();
        onShowTooltip({
          annotationId: target.dataset.annotationId,
          x: rect.left,
          y: rect.bottom + 6,
          pinned: true,
          word: target.textContent,
          target
        });
        return;
      }
      target = target.parentNode;
    }

    if (!annotationMode) return;

    const sel = window.getSelection();
    if (!sel.rangeCount) return;
    createAnnotation(sel.getRangeAt(0));
  };

  const handleDoubleClick = (e) => {
    let target = e.target;
    while (target && target !== ref.current) {
      if (target.tagName === 'MARK') {
        const id = target.dataset.annotationId;
        
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(target);
        sel.removeAllRanges();
        sel.addRange(range);
        
        setResizingMark(id);
        onShowTooltip(null);
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      target = target.parentNode;
    }
  };

  const saveResize = () => {
    if (!resizingMark) return;
    const sel = window.getSelection();
    if (!sel.rangeCount) return;
    
    const range = sel.getRangeAt(0);
    const id = resizingMark;
    
    const newMark = document.createElement('mark');
    newMark.className = 'annotated';
    newMark.dataset.annotationId = id;
    
    try {
      const content = range.extractContents();
      
      const tempDiv = document.createElement('div');
      tempDiv.appendChild(content);
      const innerMarks = tempDiv.querySelectorAll('mark');
      innerMarks.forEach(m => {
        const parent = m.parentNode;
        while (m.firstChild) {
          parent.insertBefore(m.firstChild, m);
        }
        parent.removeChild(m);
      });
      
      while(tempDiv.firstChild) {
          newMark.appendChild(tempDiv.firstChild);
      }
      
      range.insertNode(newMark);
    } catch(err) {
      console.error(err);
    }
    
    const allMarks = ref.current.querySelectorAll(`mark[data-annotation-id="${id}"]`);
    allMarks.forEach(m => {
      if (m !== newMark) {
        const parent = m.parentNode;
        while (m.firstChild) {
          parent.insertBefore(m.firstChild, m);
        }
        parent.removeChild(m);
      }
    });
    
    ref.current.normalize();
    
    sel.removeAllRanges();
    setResizingMark(null);
    lastRenderedHtmlRef.current = ref.current.innerHTML;
    updateSuttaContent(ref.current.innerHTML);
  };

  const cancelResize = () => {
    setResizingMark(null);
    window.getSelection().removeAllRanges();
  };

  return (
    <>
      <div
        ref={ref}
        className="full-editor"
        spellCheck={false}
        contentEditable={!locked && !isPagedMode && !isMobile && !annotationMode && !resizingMark}
        suppressContentEditableWarning
        onPaste={handlePaste}
        onBlur={locked ? undefined : handleBlur}
        onMouseUp={handleMouseUp}
        onDoubleClick={locked ? undefined : handleDoubleClick}
        onKeyDown={(e) => {
          if (e.ctrlKey && e.key === 'h') {
            e.preventDefault();
            const sel = window.getSelection().toString();
            if (onOpenFindReplace) onOpenFindReplace(sel, false);
          }
          if (e.ctrlKey && e.key === 'd') {
            e.preventDefault();
            const sel = window.getSelection().toString();
            if (onOpenFindReplace) onOpenFindReplace(sel, true);
          }
        }}
        onMouseOver={(e) => {
          if (resizingMark) return;
          if (annotationMode) return;
          let target = e.target;
          if (target.tagName === 'MARK') {
            const rect = target.getBoundingClientRect();
            onShowTooltip({
              annotationId: target.dataset.annotationId,
              x: rect.left,
              y: rect.bottom + 6,
              pinned: false,
              word: target.textContent,
              target
            });
          }
        }}
        onMouseOut={(e) => {
          if (resizingMark) return;
          if (!annotationMode && e.target.tagName === 'MARK') {
            onShowTooltip(null);
          }
        }}
        style={{ cursor: annotationMode ? 'crosshair' : 'text', minHeight: '300px', outline: 'none' }}
      />
      {!locked && !annotationMode && !resizingMark && <SavePassage editorRef={ref} sutta={sutta} />}
      {resizingMark && (
        <div style={{
          position: 'fixed',
          bottom: 24,
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'var(--bg)',
          border: '1px solid var(--border)',
          boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
          padding: '10px 20px',
          borderRadius: 30,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          zIndex: 1000
        }}>
          <span style={{ fontSize: 14, fontWeight: 500 }}>Kéo thả vùng chọn để sửa giới hạn đoạn chú thích</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-sm btn-ghost" onClick={cancelResize}>Hủy</button>
            <button className="btn btn-sm btn-primary" onClick={saveResize}>Lưu</button>
          </div>
        </div>
      )}
    </>
  );
}

function countWordsFastFromHtml(html) {
  if (!html) return 0;
  let count = 0;
  let inTag = false;
  let inWord = false;
  const len = html.length;

  for (let i = 0; i < len; i++) {
    const ch = html.charCodeAt(i);
    if (ch === 60 /* '<' */) {
      inTag = true;
      if (inWord) inWord = false;
    } else if (ch === 62 /* '>' */) {
      inTag = false;
    } else if (!inTag) {
      if (ch === 38 /* '&' */ && html.slice(i, i + 6) === '&nbsp;') {
        inWord = false;
        i += 5;
      } else if (ch <= 32 || ch === 160) {
        inWord = false;
      } else {
        if (!inWord) {
          count++;
          inWord = true;
        }
      }
    }
  }
  return count;
}

function calculateReadingTime(sutta) {
  const html = sutta.htmlContent || migrateSuttaToHtml(sutta);
  if (!html) return { minutes: 0, words: 0 };
  const words = countWordsFastFromHtml(html);
  const minutes = Math.max(1, Math.round(words / 400));
  return { minutes, words };
}

function ReadingProgressBar({ targetRef, isPagedMode, currentPage, totalPages, suttaId }) {
  const barRef = useRef(null);

  useEffect(() => {
    if (isPagedMode) return;
    const el = targetRef.current;
    if (!el) return;

    let frameId = null;
    const updateBar = () => {
      const maxScroll = el.scrollHeight - el.clientHeight;
      const progress = maxScroll > 0 ? el.scrollTop / maxScroll : 0;
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, progress))})`;
      }
      frameId = null;
    };

    const onScroll = () => {
      if (frameId === null) {
        frameId = requestAnimationFrame(updateBar);
      }
    };

    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);

    let resizeObserver;
    if (window.ResizeObserver) {
      resizeObserver = new ResizeObserver(onScroll);
      resizeObserver.observe(el);
      const content = el.querySelector('.editor-inner');
      if (content) resizeObserver.observe(content);
    }

    updateBar();

    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (resizeObserver) resizeObserver.disconnect();
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [targetRef, isPagedMode, suttaId]);

  useEffect(() => {
    if (!isPagedMode) return;
    const progress = totalPages > 1 ? (currentPage - 1) / (totalPages - 1) : (currentPage > 0 ? 1 : 0);
    if (barRef.current) {
      barRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, progress))})`;
    }
  }, [isPagedMode, currentPage, totalPages]);

  return (
    <div id="reading-progress-bar-container" className="reading-progress-container">
      <div
        ref={barRef}
        id="reading-progress-bar"
        className={`reading-progress-fill${isPagedMode ? ' paged-transition' : ''}`}
      />
    </div>
  );
}


export default function SuttaReader({ locked = true, sutta, passageTarget, finishJump, isMobile, onOpenAnnotation }) {
  const { showToast, annotationMode, updateSutta, savePosition, settings, removeAnnotation, showSummary, setShowSummary, autoScroll, setAutoScroll, autoScrollSpeed, copyShareUrl } = useApp();
  const { account, browserPrefix, suttas } = useApp();
  const summaryImages = useMemo(() => showSummary ? resolveSummaryImages(sutta, suttas) : undefined,
    [showSummary, sutta, suttas]);
  const audioCacheKey = account ? `sutta-account-audio:${account.id}:${sutta.id}` : `${browserPrefix}audio-${sutta.id}`;
  const [tooltip, setTooltip] = useState(null);
  const [popup, setPopup] = useState(null);
  const [isEditingSummary, setIsEditingSummary] = useState(false);
  const [findReplace, setFindReplace] = useState({ visible: false, findText: '', focusReplace: false });
  if (locked) {
    if (isEditingSummary) setIsEditingSummary(false);
    if (findReplace.visible) setFindReplace({ ...findReplace, visible: false });
    if (popup) setPopup(null);
  }
  const scrollAreaRef = useRef();
  
  // Paged mode state & refs
  const isPagedMode = settings.readingMode === 'paged';
  const pagedWrapperRef = useRef(null);
  const touchStartXRef = useRef(0);
  const touchStartYRef = useRef(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [sliderPage, setSliderPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const currentPageRef = useRef(1);

  const [localSummary, setLocalSummary] = useState(sutta.summaryContent || '');
  const [prevSuttaId, setPrevSuttaId] = useState(sutta.id);
  const [prevSummaryProp, setPrevSummaryProp] = useState(sutta.summaryContent);
  const [isTypingSummary, setIsTypingSummary] = useState(false);
  const summaryDebounceRef = useRef(null);

  if (prevSuttaId !== sutta.id) {
    setPrevSuttaId(sutta.id);
    setLocalSummary(sutta.summaryContent || '');
    setIsTypingSummary(false);
    setPrevSummaryProp(sutta.summaryContent);
  } else if (prevSummaryProp !== sutta.summaryContent) {
    setPrevSummaryProp(sutta.summaryContent);
    if (!isTypingSummary) {
      setLocalSummary(sutta.summaryContent || '');
    }
  }

  useEffect(() => {
    return () => {
      if (summaryDebounceRef.current) clearTimeout(summaryDebounceRef.current);
    };
  }, []);

  const handleSummaryChange = (value, addedImages) => {
    setIsTypingSummary(true);
    setLocalSummary(value);
    if (summaryDebounceRef.current) clearTimeout(summaryDebounceRef.current);
    if (addedImages) {
      updateSutta(sutta.id, current => ({
        summaryContent: value,
        summaryImages: { ...current.summaryImages, ...addedImages },
      }));
    } else {
      summaryDebounceRef.current = setTimeout(() => updateSutta(sutta.id, { summaryContent: value }), 800);
    }
  };

  const handleSummaryBlur = (value) => {
    setIsTypingSummary(false);
    if (summaryDebounceRef.current) clearTimeout(summaryDebounceRef.current);
    updateSutta(sutta.id, { summaryContent: value });
  };

  const handleDetachedSummaryPaste = (editedText, location, images) => {
    updateSutta(sutta.id, current => {
      const text = current.summaryContent || '';
      const { from, to } = text === editedText ? location : { from: text.length, to: text.length };
      const insert = insertSummaryImages(text, { from, to }, images);
      return {
        summaryContent: `${text.slice(0, from)}${insert}${text.slice(to)}`,
        summaryImages: { ...current.summaryImages, ...images },
      };
    });
  };

  const handleAttachSummaryImage = useCallback(async (url, file) => {
    try {
      const source = await readSummaryImage(file);
      if (!isSummaryImageSource(source)) throw new Error('Invalid image type');
      updateSutta(sutta.id, current => ({ summaryImages: { ...current.summaryImages, [url]: source } }));
    } catch {
      showToast('Không thể đính kèm tệp ảnh này.');
    }
  }, [sutta.id, updateSutta, showToast]);

  const handleUpdateSummaryFromReplace = useCallback((newSummary) => {
    setIsTypingSummary(false);
    setLocalSummary(newSummary);
    if (summaryDebounceRef.current) clearTimeout(summaryDebounceRef.current);
    updateSutta(sutta.id, { summaryContent: newSummary });
  }, [sutta.id, updateSutta]);

  const [prevCurrentPage, setPrevCurrentPage] = useState(currentPage);
  if (prevCurrentPage !== currentPage) {
    setPrevCurrentPage(currentPage);
    setSliderPage(currentPage);
  }

  const totalPagesRef = useRef(totalPages);
  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);
  useEffect(() => {
    totalPagesRef.current = totalPages;
  }, [totalPages]);

  // Podcast Voice State
  const [podcastState, setPodcastState] = useState({
    open: false,
    loading: false,
    audioUrl: null,
    title: '',
    statusMessage: '',
    usedModel: '',
    isFallbackUsed: false,
    isCached: false,
    error: null,
  });

  const [hasCachedAudio, setHasCachedAudio] = useState(false);
  
  // Check if audio exists in IndexedDB for current Sutta
  useEffect(() => {
    let isMounted = true;
    async function checkAudioCache() {
      try {
        const cachedBlob = await readBrowserAudio(audioCacheKey, account?.id, sutta.id);
        if (isMounted) {
          setHasCachedAudio(!!cachedBlob);
        }
      } catch {
        if (isMounted) setHasCachedAudio(false);
      }
    }
    checkAudioCache();
    return () => { isMounted = false; };
  }, [audioCacheKey, account?.id, sutta.id]);
  
  const audioFileInputRef = useRef(null);

  const handleUploadAudioFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      await setStore(audioCacheKey, file);
      const audioUrl = URL.createObjectURL(file);
      setHasCachedAudio(true);
      setPodcastState({
        open: true,
        loading: false,
        audioUrl,
        title: sutta.title,
        statusMessage: '',
        usedModel: 'File tải lên',
        isFallbackUsed: false,
        isCached: true,
        error: null,
      });
      // Reset input value so same file can be re-selected if needed
      e.target.value = '';
    } catch (err) {
      alert('Lỗi khi lưu file audio: ' + err.message);
    }
  };
  
  const scrollSaveTimeoutRef = useRef(null);

  const handleStartPodcast = async () => {
    try {
      const cachedBlob = await readBrowserAudio(audioCacheKey, account?.id, sutta.id);
      if (cachedBlob) {
        const audioUrl = URL.createObjectURL(cachedBlob);
        setPodcastState({
          open: true,
          loading: false,
          audioUrl,
          title: sutta.title,
          statusMessage: '',
          usedModel: 'File tải lên',
          isFallbackUsed: false,
          isCached: true,
          error: null,
        });
        setHasCachedAudio(true);
      } else {
        audioFileInputRef.current?.click();
      }
    } catch (err) {
      console.warn('Lỗi đọc file audio:', err);
      audioFileInputRef.current?.click();
    }
  };

  const handleDeletePodcastCache = async () => {
    if (!window.confirm('Bạn có chắc muốn xóa file audio đã lưu cho bài đọc này?')) return;
    try {
      if (account) await setStore(audioCacheKey, null);
      else await delStore(audioCacheKey);
      setHasCachedAudio(false);
      setPodcastState((prev) => ({ ...prev, open: false, audioUrl: null, isCached: false }));
      alert('Đã xóa bản lưu audio thành công.');
    } catch (err) {
      alert('Lỗi khi xóa bản lưu: ' + err.message);
    }
  };

  const readingTime = useMemo(
    () => calculateReadingTime(sutta),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sutta.id, sutta.htmlContent, sutta.content]
  );

  const getActiveColumnContainer = useCallback(() => {
    return document.querySelector('.paged-mode .full-editor') || document.querySelector('.paged-body > .markdown-body');
  }, []);

  // Calculate pagination in Paged mode (layout-thrashing free)
  const calculatePagination = useCallback(() => {
    if (!isPagedMode) return;
    const el = getActiveColumnContainer();
    if (!el) return;
    const width = el.clientWidth;
    const gap = 40;
    const columnSpan = width + gap;
    if (width <= 0) return;

    const scrollWidth = el.scrollWidth;
    const calculatedPages = Math.max(1, Math.ceil((scrollWidth - 10) / columnSpan));
    setTotalPages(calculatedPages);

    const page = Math.min(calculatedPages, Math.max(1, Math.round(el.scrollLeft / columnSpan) + 1));
    setCurrentPage(page);
  }, [isPagedMode, getActiveColumnContainer]);

  const goToPage = useCallback((targetPage, instant = false) => {
    const el = getActiveColumnContainer();
    if (!el) return;
    const width = el.clientWidth;
    const gap = 40;
    const columnSpan = width + gap;

    const validPage = Math.min(totalPages, Math.max(1, targetPage));
    const targetScrollLeft = (validPage - 1) * columnSpan;

    el.scrollTo({ left: targetScrollLeft, behavior: instant ? 'instant' : 'smooth' });
    setCurrentPage(validPage);

    if (scrollSaveTimeoutRef.current) clearTimeout(scrollSaveTimeoutRef.current);
    scrollSaveTimeoutRef.current = setTimeout(() => {
      savePosition(sutta.id, targetScrollLeft);
    }, 800);
  }, [totalPages, sutta.id, savePosition, getActiveColumnContainer]);

  useEffect(() => {
    if (!isPagedMode) return;

    const updateCalculations = () => {
      calculatePagination();
    };

    updateCalculations();
    window.addEventListener('resize', updateCalculations);

    const el = getActiveColumnContainer();
    el?.addEventListener('diagram-layout', updateCalculations);
    el?.addEventListener('load', updateCalculations, true);
    let observer;
    if (el && window.ResizeObserver) {
      observer = new ResizeObserver(updateCalculations);
      observer.observe(el);
    }

    const rafId = requestAnimationFrame(updateCalculations);
    const timer = setTimeout(updateCalculations, 250);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(updateCalculations);
    }

    return () => {
      window.removeEventListener('resize', updateCalculations);
      el?.removeEventListener('diagram-layout', updateCalculations);
      el?.removeEventListener('load', updateCalculations, true);
      if (observer) observer.disconnect();
      cancelAnimationFrame(rafId);
      clearTimeout(timer);
    };
  }, [isPagedMode, calculatePagination, getActiveColumnContainer, sutta.id, sutta.htmlContent, sutta.summaryContent, settings.fontSize, settings.fontFamily, settings.lineHeight, settings.paddingX, settings.markdownEnabled, showSummary, isEditingSummary]);


  // Wheel events in Paged mode (ref-based to avoid recreation on every page)
  useEffect(() => {
    if (!isPagedMode || !pagedWrapperRef.current || (showSummary && isEditingSummary)) return;
    const wrapper = pagedWrapperRef.current;

    let wheelTimeout = null;
    const handleWheel = (e) => {
      if (Math.abs(e.deltaY) > 10 || Math.abs(e.deltaX) > 10) {
        e.preventDefault();
        if (wheelTimeout) return;

        if (e.deltaY > 0 || e.deltaX > 0) {
          goToPage(currentPageRef.current + 1);
        } else if (e.deltaY < 0 || e.deltaX < 0) {
          goToPage(currentPageRef.current - 1);
        }

        wheelTimeout = setTimeout(() => {
          wheelTimeout = null;
        }, 250);
      }
    };

    wrapper.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      wrapper.removeEventListener('wheel', handleWheel);
      if (wheelTimeout) clearTimeout(wheelTimeout);
    };
  }, [isPagedMode, goToPage, showSummary, isEditingSummary]);

  // Keyboard navigation in Paged mode
  useEffect(() => {
    if (!isPagedMode || (showSummary && isEditingSummary)) return;

    const handleKeyDown = (e) => {
      if (document.querySelector('dialog:modal')) return;
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
        return;
      }
      if (e.key === ' ' && active?.closest('button, a[href]')) return;

      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        goToPage(currentPageRef.current + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToPage(currentPageRef.current - 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        goToPage(1);
      } else if (e.key === 'End') {
        e.preventDefault();
        goToPage(totalPagesRef.current);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPagedMode, goToPage, showSummary, isEditingSummary]);

  // Touch events in Paged mode
  const handleTouchStart = (e) => {
    if (!isPagedMode) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e) => {
    if (!isPagedMode) return;
    const diffX = e.changedTouches[0].clientX - touchStartXRef.current;
    const diffY = e.changedTouches[0].clientY - touchStartYRef.current;

    if (Math.abs(diffX) > 40 && Math.abs(diffX) > Math.abs(diffY)) {
      if (diffX < 0) {
        goToPage(currentPageRef.current + 1);
      } else {
        goToPage(currentPageRef.current - 1);
      }
    }
  };

  // Auto-scroll effect
  useEffect(() => {
    if (!autoScroll) return;

    if (isPagedMode) {
      const intervalMs = Math.max(1500, (15 / autoScrollSpeed) * 1000);
      const intervalId = setInterval(() => {
        if (currentPageRef.current >= totalPagesRef.current) {
          setAutoScroll(false);
          return;
        }
        goToPage(currentPageRef.current + 1);
      }, intervalMs);

      return () => clearInterval(intervalId);
    } else {
      let animationFrameId;
      let lastTime = performance.now();
      let fractionalScroll = 0;

      const scrollLoop = (time) => {
        const el = scrollAreaRef.current;
        if (el) {
          const delta = Math.min(time - lastTime, 100);
          const scrollAmount = (autoScrollSpeed * 20 * delta) / 1000;
          
          fractionalScroll += scrollAmount;
          if (fractionalScroll >= 1) {
            const pixelsToScroll = Math.floor(fractionalScroll);
            const top = el.scrollTop;
            if (top >= el.scrollHeight - el.clientHeight - 1) {
              setAutoScroll(false);
              return;
            }
            el.scrollTop = top + pixelsToScroll;
            fractionalScroll -= pixelsToScroll;
          }
        }
        lastTime = time;
        animationFrameId = requestAnimationFrame(scrollLoop);
      };

      lastTime = performance.now();
      animationFrameId = requestAnimationFrame(scrollLoop);

      return () => cancelAnimationFrame(animationFrameId);
    }
  }, [autoScroll, autoScrollSpeed, isPagedMode, totalPages, setAutoScroll, getActiveColumnContainer, goToPage]);

  const restoreTimer = useRef(null);
  // Restore scroll position when loading/switching sutta
  useEffect(() => {
    const savedScroll = sutta.scrollPosition || 0;

    restoreTimer.current = setTimeout(() => {
      const el = getActiveColumnContainer();
      if (isPagedMode && el) {
        el.scrollLeft = savedScroll;
        calculatePagination();
      } else if (!isPagedMode && scrollAreaRef.current) {
        scrollAreaRef.current.scrollTop = savedScroll;
      }
    }, 150);

    return () => clearTimeout(restoreTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sutta.id, isPagedMode, calculatePagination, getActiveColumnContainer]);

  useEffect(() => {
    if (passageTarget?.suttaId !== sutta.id || showSummary) return;
    clearTimeout(restoreTimer.current);
    const editor = (isPagedMode ? pagedWrapperRef : scrollAreaRef).current?.querySelector('.full-editor');
    const range = editor && locatePassage(createTextIndex(editor), passageTarget.passage);
    if (!range) {
      showToast('Nội dung bài đã thay đổi. Không tìm thấy vị trí trích đoạn.');
      finishJump();
      return;
    }

    function alignPassage() {
      const rect = range.getClientRects()[0];
      if (!rect) return;
      if (isPagedMode) {
        const width = editor.clientWidth + 40;
        const targetLeft = Math.floor((rect.left - editor.getBoundingClientRect().left + editor.scrollLeft) / width) * width;
        editor.scrollTo({ left: targetLeft, behavior: 'instant' });
        calculatePagination();
        savePosition(sutta.id, editor.scrollLeft);
      } else {
        const area = scrollAreaRef.current;
        area.scrollTop += rect.top - area.getBoundingClientRect().top - area.clientHeight / 3;
      }
    }

    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    // Keep the selected passage visible while fonts load and the reader resizes.
    const observer = new ResizeObserver(alignPassage);
    observer.observe(editor);
    const frame = requestAnimationFrame(alignPassage);
    document.fonts?.addEventListener('loadingdone', alignPassage);
    const events = ['pointerdown', 'wheel', 'keydown'];
    events.forEach(type => window.addEventListener(type, finishJump, { capture: true, once: true }));
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.fonts?.removeEventListener('loadingdone', alignPassage);
      events.forEach(type => window.removeEventListener(type, finishJump, true));
    };
  }, [passageTarget, sutta.id, showSummary, isPagedMode, calculatePagination, finishJump, savePosition, showToast]);

  // Scroll handler for auto-bookmarking in Scroll Mode
  const handleScroll = useCallback(() => {
    if (!scrollAreaRef.current || isPagedMode) return;

    const scrollTop = scrollAreaRef.current.scrollTop;

    if (scrollSaveTimeoutRef.current) clearTimeout(scrollSaveTimeoutRef.current);
    scrollSaveTimeoutRef.current = setTimeout(() => {
      savePosition(sutta.id, scrollTop);
    }, 800);
  }, [sutta.id, savePosition, isPagedMode]);

  useEffect(() => {
    return () => {
      if (scrollSaveTimeoutRef.current) clearTimeout(scrollSaveTimeoutRef.current);
    };
  }, []);

  const handleOpenFindReplace = useCallback((text, focusReplace) => {
    setFindReplace(prev => ({
      visible: true,
      findText: text || prev.findText,
      focusReplace
    }));
  }, []);

  const isPopupMode = settings.annotationDisplay !== 'sidebar';

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape' && showSummary && !document.querySelector('dialog:modal')) {
        setShowSummary(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [showSummary, setShowSummary]);

  const updateSuttaContent = useCallback((newHtml, skipOrphanCheck = false) => {
    if (!skipOrphanCheck) {
      const editorEl = document.querySelector('.full-editor');
      let existingIds;
      if (editorEl) {
        const marks = editorEl.querySelectorAll('mark.annotated');
        existingIds = new Set(Array.from(marks).map(m => m.dataset.annotationId));
      } else {
        const doc = new DOMParser().parseFromString(newHtml, 'text/html');
        const marks = doc.querySelectorAll('mark.annotated');
        existingIds = new Set(Array.from(marks).map(m => m.dataset.annotationId));
      }
      
      const orphanedIds = Object.keys(sutta.annotations || {}).filter(id => {
        const anno = sutta.annotations[id];
        if (anno?.standalone || (id && id.startsWith('anno-standalone-'))) return false;
        return !existingIds.has(id);
      });
      
      if (orphanedIds.length > 0) {
        if (window.confirm('Đoạn kinh chứa chú thích đã bị xóa. Xóa luôn chú thích đính kèm?')) {
          orphanedIds.forEach(id => removeAnnotation(sutta.id, id));
          updateSutta(sutta.id, { htmlContent: newHtml });
        } else {
          if (editorEl) {
            editorEl.innerHTML = readerHtml(sutta, settings.markdownEnabled !== false && sutta.apiFormat !== 'plain');
          }
        }
        return;
      }
    }
    updateSutta(sutta.id, { htmlContent: newHtml });
  }, [sutta, updateSutta, removeAnnotation, settings.markdownEnabled]);


  const handleRemoveMark = useCallback((annotationId) => {
    const mark = document.querySelector(`mark[data-annotation-id="${annotationId}"]`);
    if (mark) {
      const parent = mark.parentNode;
      const editor = mark.closest('.full-editor');
      while (mark.firstChild) {
        parent.insertBefore(mark.firstChild, mark);
      }
      parent.removeChild(mark);
      
      if (editor) {
         updateSuttaContent(editor.innerHTML, true);
      }
    }
  }, [updateSuttaContent]);

  useEffect(() => {
    if (locked) return;
    const handleEdit = (e) => {
      setPopup({
        annotationId: e.detail.annotationId,
        initialWord: e.detail.initialWord,
        isStandalone: e.detail.isStandalone || false,
      });
    };
    const handleCreateStandalone = () => {
      const newId = 'anno-standalone-' + Date.now();
      setPopup({
        annotationId: newId,
        initialWord: '',
        isStandalone: true,
      });
    };
    window.addEventListener('edit-annotation', handleEdit);
    window.addEventListener('create-standalone-annotation', handleCreateStandalone);
    return () => {
      window.removeEventListener('edit-annotation', handleEdit);
      window.removeEventListener('create-standalone-annotation', handleCreateStandalone);
    };
  }, [locked]);

  const renderHeaderAndMetadata = () => (
    <>
      <h1 className="sutta-title" contentEditable={!locked && !isMobile} suppressContentEditableWarning onBlur={e => updateSutta(sutta.id, {title: e.target.innerText})}>{sutta.title}</h1>
      {sutta.subtitle && <div className="sutta-subtitle" contentEditable={!locked && !isMobile} suppressContentEditableWarning onBlur={e => updateSutta(sutta.id, {subtitle: e.target.innerText})}>{sutta.subtitle}</div>}

      <div className="sutta-metadata" id="sutta-metadata-bar">
        <span className="sutta-meta-stat">~{readingTime.minutes} phút đọc</span>
        <span className="sutta-meta-dot" aria-hidden="true">·</span>
        <span className="sutta-meta-stat">{readingTime.words.toLocaleString()} từ</span>
        {sutta.scrollPosition > 10 && (
          <>
            <span className="sutta-meta-dot" aria-hidden="true">·</span>
            <span className="sutta-meta-resume">Đang đọc tiếp</span>
          </>
        )}

        <input
          type="file"
          ref={audioFileInputRef}
          disabled={locked}
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
          style={{ display: 'none' }}
          onChange={handleUploadAudioFile}
        />

        <div className="sutta-meta-audio">
          {hasCachedAudio ? (
            <>
              <button
                className="meta-audio-btn active"
                onClick={() => handleStartPodcast(false)}
                title="Phát file audio đã lưu"
              >
                <IconHeadphones size={14} />
                <span>Nghe audio</span>
              </button>
              <button
                className="meta-audio-btn"
                disabled={locked}
                onClick={() => audioFileInputRef.current?.click()}
                title="Đổi file audio mới"
              >
                <IconUpload size={13} />
                <span>Đổi file</span>
              </button>
            </>
          ) : (
            <button
              className="meta-audio-btn"
              disabled={locked}
              onClick={() => audioFileInputRef.current?.click()}
              title="Tải file audio từ máy tính (MP3, WAV, M4A...)"
            >
              <IconHeadphones size={14} />
              <span>Tải audio lên</span>
            </button>
          )}
        </div>
      </div>

      {showSummary && (
        <div className="summary-toolbar">
          <div className="summary-toolbar-left">
            <span className="summary-toolbar-title">Bản giải thích</span>
            <div className="segmented-control">
              <button
                className={`segmented-option ${!isEditingSummary ? 'active' : ''}`}
                onClick={() => setIsEditingSummary(false)}
              >
                Xem
              </button>
              <button
                className={`segmented-option ${isEditingSummary ? 'active' : ''}`}
                disabled={locked}
                onClick={() => setIsEditingSummary(true)}
              >
                Sửa
              </button>
            </div>
          </div>
          <div className="summary-toolbar-right">
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => copyShareUrl(true)}
              title="Sao chép liên kết tới bản giải thích"
            >
              <IconLink size={13} />
              <span>Chia sẻ</span>
            </button>
            <button className="btn btn-sm btn-ghost summary-close-btn" onClick={() => setShowSummary(false)}>
              Đóng
            </button>
          </div>
        </div>
      )}
    </>
  );

  const renderTextOrSummary = () => (
    showSummary ? (
      isEditingSummary ? (
        <SummaryBoundary key={sutta.id}>
          <SummaryEditor
            value={localSummary}
            images={summaryImages}
            onChange={handleSummaryChange}
            onBlur={handleSummaryBlur}
            onDetachedPaste={handleDetachedSummaryPaste}
            onPasteError={() => showToast('Không thể dán ảnh từ bộ nhớ tạm.')}
          />
        </SummaryBoundary>
      ) : (
        <div className="markdown-body" style={{ fontSize: 'var(--font-size)', fontFamily: 'var(--font-family)', lineHeight: 1.6 }}>
          {sutta.summaryContent ? (
            <SummaryBoundary key={sutta.id}>
              <MarkdownSummary content={sutta.summaryContent} images={summaryImages} onAttach={locked ? undefined : handleAttachSummaryImage}
                onLayout={calculatePagination} />
            </SummaryBoundary>
          ) : (
            <div style={{ color: 'var(--text-muted)', textAlign: 'center', marginTop: 40 }}>
              Chưa có nội dung.{!locked && ' Bấm "Sửa" để dán bản giải thích vào đây.'}
            </div>
          )}
        </div>
      )
    ) : (
      <FullEditor
        locked={locked}
        sutta={sutta}
        isMobile={isMobile}
        isPagedMode={isPagedMode}
        markdownEnabled={settings.markdownEnabled !== false && sutta.apiFormat !== 'plain'}
        annotationMode={!locked && annotationMode}
        onShowPopup={setPopup}
        onOpenFindReplace={locked ? undefined : handleOpenFindReplace}
        onShowTooltip={(data) => {
          if (!isPopupMode) {
            if (data && data.pinned) {
              if (isMobile) {
                onOpenAnnotation(data.annotationId);
                return;
              }
              const sidebarItem = document.getElementById(`sidebar-anno-${data.annotationId}`);
              if (sidebarItem) {
                sidebarItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                const originalBg = sidebarItem.style.background;
                sidebarItem.style.background = 'var(--bg3)';
                setTimeout(() => sidebarItem.style.background = originalBg, 1500);
              }
            }
            return;
          }
          if (!data && tooltip && tooltip.pinned) return;
          setTooltip(data);
        }}
        updateSuttaContent={updateSuttaContent}
      />
    )
  );

  return (
    <div className="reader-container" data-locked={locked} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden', position: 'relative', background: 'var(--bg)', color: 'var(--text)' }}>
      <ReaderContents areaRef={isPagedMode ? pagedWrapperRef : scrollAreaRef}
        paged={isPagedMode} summary={showSummary} editing={showSummary && isEditingSummary}
        onJump={(page) => {
          clearTimeout(restoreTimer.current);
          if (isPagedMode) goToPage(page, true);
        }} />
      {/* Sleek Reading Progress Bar */}
      <ReadingProgressBar
        targetRef={scrollAreaRef}
        isPagedMode={isPagedMode}
        currentPage={currentPage}
        totalPages={totalPages}
        suttaId={sutta.id}
      />

      {isPagedMode ? (
        <div className="editor-area paged-mode" style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {findReplace.visible && (
            <FindReplaceBar
              findText={findReplace.findText}
              setFindText={(text) => setFindReplace(prev => ({ ...prev, findText: text }))}
              focusReplace={findReplace.focusReplace}
              onClose={() => setFindReplace(prev => ({ ...prev, visible: false }))}
              updateSuttaContent={updateSuttaContent}
              isEditingSummary={isEditingSummary}
              showSummary={showSummary}
              summaryContent={localSummary}
              suttaId={sutta.id}
              updateSutta={updateSutta}
              onUpdateSummary={handleUpdateSummaryFromReplace}
            />
          )}

          <div className="paged-header">
            {renderHeaderAndMetadata()}
          </div>

          <div 
            className="paged-wrapper" 
            ref={pagedWrapperRef}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            {/* Left Page Click Zone */}
            <div 
              className="page-click-zone left" 
              onClick={() => goToPage(currentPage - 1)}
              title="Trang trước (Phím ←)"
              style={{ display: currentPage > 1 ? 'flex' : 'none' }}
            >
              <span className="zone-arrow">‹</span>
            </div>

            {/* Right Page Click Zone */}
            <div 
              className="page-click-zone right" 
              onClick={() => goToPage(currentPage + 1)}
              title="Trang sau (Phím →)"
              style={{ display: currentPage < totalPages ? 'flex' : 'none' }}
            >
              <span className="zone-arrow">›</span>
            </div>

            <div className="paged-body">
              {renderTextOrSummary()}
            </div>
          </div>

          {/* Paged Navigation Bar */}
          <div className="paged-nav-bar">
            <button 
              className="btn btn-sm btn-ghost paged-nav-btn" 
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              aria-label="Trang trước"
            >
              <IconChevronLeft size={14} />
              <span>Trang trước</span>
            </button>

            <div className="paged-nav-info">
              <span>Trang {sliderPage} / {totalPages}</span>
              {totalPages > 1 && (
                <input 
                  type="range" 
                  min="1" 
                  max={totalPages} 
                  value={sliderPage} 
                  onChange={(e) => {
                    setSliderPage(Number(e.target.value));
                  }}
                  onPointerUp={(e) => {
                    goToPage(Number(e.target.value), true);
                  }}
                  onKeyUp={(e) => {
                    goToPage(Number(e.target.value), true);
                  }}
                  className="paged-slider"
                  aria-label="Đến trang"
                  title={`Kéo để đến trang 1 - ${totalPages}`}
                />
              )}
            </div>

            <button 
              className="btn btn-sm btn-ghost paged-nav-btn" 
              onClick={() => goToPage(currentPage + 1)}
              disabled={currentPage >= totalPages}
              aria-label="Trang sau"
            >
              <span>Trang sau</span>
              <IconChevronRight size={14} />
            </button>
          </div>

          {tooltip && sutta.annotations && sutta.annotations[tooltip.annotationId] && (
            <AnnotationTooltip
              locked={locked}
              annotation={sutta.annotations[tooltip.annotationId]}
              x={tooltip.x}
              y={tooltip.y}
              pinned={tooltip.pinned}
              onClose={() => setTooltip(null)}
              onEdit={() => { 
                setPopup({ annotationId: tooltip.annotationId, initialWord: tooltip.word, target: tooltip.target }); 
                setTooltip(null); 
              }}
              annotationId={tooltip.annotationId}
              suttaId={sutta.id}
              onRemoveMark={handleRemoveMark}
            />
          )}

          {popup && (
            <AnnotationPopup
              annotationId={popup.annotationId}
              initialWord={popup.initialWord}
              isStandalone={popup.isStandalone}
              suttaId={sutta.id}
              onClose={() => setPopup(null)}
              onRemoveMark={handleRemoveMark}
            />
          )}

          {podcastState.open && (
            <PodcastPlayer
              title={podcastState.title}
              audioUrl={podcastState.audioUrl}
              isLoading={podcastState.loading}
              statusMessage={podcastState.statusMessage}
              progressPercent={podcastState.progressPercent}
              usedModel={podcastState.usedModel}
              isFallbackUsed={podcastState.isFallbackUsed}
              isCached={podcastState.isCached}
              error={podcastState.error}
              onClose={() => setPodcastState((prev) => ({ ...prev, open: false }))}
              onRetry={() => handleStartPodcast(false)}
              onRegenerate={() => handleStartPodcast(true)}
              onDeleteCache={handleDeletePodcastCache}
            />
          )}
        </div>
      ) : (
        <div className="editor-area" onClick={() => {}} onScroll={handleScroll} style={{ position: 'relative', flex: 1, overflowY: 'auto' }} ref={scrollAreaRef}>
          {findReplace.visible && (
            <FindReplaceBar
              findText={findReplace.findText}
              setFindText={(text) => setFindReplace(prev => ({ ...prev, findText: text }))}
              focusReplace={findReplace.focusReplace}
              onClose={() => setFindReplace(prev => ({ ...prev, visible: false }))}
              updateSuttaContent={updateSuttaContent}
              isEditingSummary={isEditingSummary}
              showSummary={showSummary}
              summaryContent={localSummary}
              suttaId={sutta.id}
              updateSutta={updateSutta}
              onUpdateSummary={handleUpdateSummaryFromReplace}
            />
          )}

          <div className="editor-inner">
            {renderHeaderAndMetadata()}
            {renderTextOrSummary()}
          </div>

          {tooltip && sutta.annotations && sutta.annotations[tooltip.annotationId] && (
            <AnnotationTooltip
              locked={locked}
              annotation={sutta.annotations[tooltip.annotationId]}
              x={tooltip.x}
              y={tooltip.y}
              pinned={tooltip.pinned}
              onClose={() => setTooltip(null)}
              onEdit={() => { 
                setPopup({ annotationId: tooltip.annotationId, initialWord: tooltip.word, target: tooltip.target }); 
                setTooltip(null); 
              }}
              annotationId={tooltip.annotationId}
              suttaId={sutta.id}
              onRemoveMark={handleRemoveMark}
            />
          )}

          {popup && (
            <AnnotationPopup
              annotationId={popup.annotationId}
              initialWord={popup.initialWord}
              isStandalone={popup.isStandalone}
              suttaId={sutta.id}
              onClose={() => setPopup(null)}
              onRemoveMark={handleRemoveMark}
            />
          )}

          {podcastState.open && (
            <PodcastPlayer
              title={podcastState.title}
              audioUrl={podcastState.audioUrl}
              isLoading={podcastState.loading}
              statusMessage={podcastState.statusMessage}
              progressPercent={podcastState.progressPercent}
              usedModel={podcastState.usedModel}
              isFallbackUsed={podcastState.isFallbackUsed}
              isCached={podcastState.isCached}
              error={podcastState.error}
              onClose={() => setPodcastState((prev) => ({ ...prev, open: false }))}
              onRetry={() => handleStartPodcast(false)}
              onRegenerate={() => handleStartPodcast(true)}
              onDeleteCache={handleDeletePodcastCache}
            />
          )}
        </div>
      )}
    </div>
  );
}
