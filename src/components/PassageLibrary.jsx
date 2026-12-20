import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import TypeFilter from './TypeFilter';
import { contentType } from '../data/contentType';
import { readerHtml } from '../utils/readerHtml';
import { anchor, createTextIndex, selectedPassage } from '../utils/passages';

function Dialog({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(<dialog ref={ref} className="passage-dialog" aria-label={title}
    onCancel={e => { e.preventDefault(); close(); }}>
    <header><h2>{title}</h2><button className="icon-btn" onClick={close} aria-label="Đóng">✕</button></header>
    {children}
  </dialog>, document.body);
}

export function SavePassage({ editorRef, sutta }) {
  const { updateSutta, showToast } = useApp();
  const [available, setAvailable] = useState(false);
  const [draft, setDraft] = useState(null);
  const [topic, setTopic] = useState('');
  const rangeRef = useRef(null);
  useEffect(() => {
    function selectionChanged() {
      const sel = window.getSelection();
      const range = sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
      const valid = range && editorRef.current?.contains(range.commonAncestorContainer);
      rangeRef.current = valid ? range.cloneRange() : null;
      setAvailable(Boolean(valid));
    }
    document.addEventListener('selectionchange', selectionChanged);
    return () => document.removeEventListener('selectionchange', selectionChanged);
  }, [editorRef]);
  function prepare() {
    if (!rangeRef.current) return;
    const passage = selectedPassage(editorRef.current, rangeRef.current);
    if (passage) { setTopic(''); setDraft(passage); }
  }
  function save(e) {
    e.preventDefault();
    const entry = { ...draft, id: crypto.randomUUID(), topic: topic.trim(), savedAt: Date.now() };
    updateSutta(sutta.id, { excerpts: [entry, ...(sutta.excerpts || [])] });
    setDraft(null);
    window.getSelection().removeAllRanges();
    showToast('Đã lưu vào sổ tay');
  }
  return <>
    {available && !draft && createPortal(<button className="btn btn-primary save-passage"
      onMouseDown={e => e.preventDefault()} onClick={prepare}>Lưu vào sổ tay</button>, document.body)}
    {draft && <Dialog title="Lưu trích đoạn" close={() => setDraft(null)}>
      <blockquote>{draft.quote}</blockquote>
      <form onSubmit={save}><label>Chủ đề (tùy chọn)<input className="form-input" autoFocus value={topic} onChange={e => setTopic(e.target.value)} /></label>
      <button className="btn btn-primary">Lưu trích đoạn</button></form>
    </Dialog>}
  </>;
}

export default function PassageLibrary({ mode, close, open, typeFilter, setTypeFilter }) {
  const { suttas: library, settings, updateSutta } = useApp();
  const suttas = useMemo(() => typeFilter === 'all' ? library :
    library.filter(item => contentType(item) === typeFilter), [library, typeFilter]);
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState('');
  const [limit, setLimit] = useState(40);
  const searching = mode === 'search';
  const index = useMemo(() => searching ? suttas.map(sutta => {
    const template = document.createElement('template');
    template.innerHTML = readerHtml(sutta, settings.markdownEnabled !== false && sutta.apiFormat !== 'plain');
    return { sutta, text: createTextIndex(template.content).text };
  }) : [], [searching, suttas, settings.markdownEnabled]);
  const entries = useMemo(() => suttas.flatMap(sutta => (sutta.excerpts || []).map(p => ({ sutta, p })))
    .sort((a, b) => b.p.savedAt - a.p.savedAt), [suttas]);
  const results = useMemo(() => {
    if (!searching) return entries.filter(({ p }) => !topic || p.topic === topic);
    if (!query.trim()) return [];
    const pattern = query.trim().split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    const hits = [];
    for (const { sutta, text } of index) {
      for (const match of text.matchAll(new RegExp(pattern, 'giu'))) {
        hits.push({ sutta, p: anchor(text, match.index, match.index + match[0].length) });
        if (hits.length > limit) return hits;
      }
    }
    return hits;
  }, [entries, searching, query, topic, index, limit]);
  return <Dialog title={searching ? 'Tìm câu trong thư viện' : 'Sổ tay trích đoạn'} close={close}>
    <TypeFilter value={typeFilter} onChange={type => {
      setTypeFilter(type);
      setTopic('');
      setLimit(40);
    }} />
    {searching ? <input autoFocus className="form-input" aria-label="Câu cần tìm" placeholder="Nhập từ hoặc cụm từ trong bài đọc…" value={query}
      onChange={e => { setQuery(e.target.value); setLimit(40); }} /> :
      <label>Chủ đề<select aria-label="Chủ đề" className="select-input" value={topic} onChange={e => { setTopic(e.target.value); setLimit(40); }}>
        <option value="">Tất cả chủ đề</option>{[...new Set(entries.map(({ p }) => p.topic).filter(Boolean))].sort().map(t => <option key={t}>{t}</option>)}
      </select></label>}
    {!results.length && <p role="status">{searching ? (query.trim() ? 'Không tìm thấy câu phù hợp.' : 'Nhập cụm từ để tìm trong nội dung các bài đọc.') :
      (entries.length ? 'Không có trích đoạn thuộc chủ đề này.' : 'Bôi đen một đoạn trong bài đọc rồi chọn “Lưu vào sổ tay”.')}</p>}
    {results.slice(0, limit).map(({ sutta, p }) => <article key={JSON.stringify([sutta.id, p.id ?? p.start])}>
      <strong>{sutta.title}</strong>
      <p>{searching ? <>{p.before}<mark>{p.quote}</mark>{p.after}</> : p.quote}</p>
      {p.topic && <small>{p.topic}</small>}
      <footer><button className="btn btn-sm btn-ghost" onClick={() => open(sutta.id, p)}>Mở đoạn trích</button>
      {!searching && <button className="btn btn-sm btn-ghost" onClick={() => updateSutta(sutta.id, { excerpts: sutta.excerpts.filter(item => item.id !== p.id) })}>Bỏ lưu</button>}</footer>
    </article>)}
    {results.length > limit && <button className="btn btn-ghost" onClick={() => setLimit(limit + 40)}>Xem thêm</button>}
  </Dialog>;
}
