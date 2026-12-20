import { useEffect, useState, useRef } from 'react';
import { typeLabels } from '../data/contentType';
import { useApp } from '../context/AppContext';
import { textToHtml } from '../utils/markdownHtml';
import { IconUpload, IconClose } from './Icons';

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// Parse plain text into sutta content structure (kept for backward compatibility)
function parseText(text) {
  const lines = text.split('\n').filter(l => l.trim());
  const sections = [];
  let current = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) {
      if (current) sections.push(current);
      current = {
        id: 'section-' + generateId(),
        type: 'section',
        heading: trimmed.replace(/^#+\s*/, ''),
        blocks: []
      };
    } else {
      if (!current) {
        current = { id: 'section-' + generateId(), type: 'section', heading: '', blocks: [] };
      }
      current.blocks.push({
        id: 'block-' + generateId(),
        type: 'paragraph',
        text: trimmed
      });
    }
  }
  if (current && (current.blocks.length > 0 || current.heading)) sections.push(current);
  return sections;
}

export default function UploadModal({ onClose, initialType, onAdded }) {
  const [type, setType] = useState(initialType === 'docs' ? 'docs' : 'sutta');
  const isDocs = type === 'docs';
  const { addSutta } = useApp();
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [text, setText] = useState('');
  const [formatMode, setFormatMode] = useState('markdown'); // 'markdown' | 'plain'
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef();

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !event.isComposing) {
        event.stopPropagation();
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  function handleFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      setText(e.target.result);
      if (!title) setTitle(file.name.replace(/\.[^.]+$/, ''));
      if (file.name.toLowerCase().endsWith('.md')) {
        setFormatMode('markdown');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  function handleSubmit() {
    if (!title.trim() || !text.trim()) return;
    const content = parseText(text);
    if (content.length === 0) {
      alert('Nội dung không hợp lệ. Vui lòng nhập văn bản.');
      return;
    }
    // Store raw block HTML so toggling Markdown ON/OFF on the main reader
    // switches non-destructively between formatted Markdown and plain text.
    const htmlContent = textToHtml(text, { enableMarkdown: false });
    addSutta({
      id: 'sutta-' + generateId(),
      type,
      title: title.trim(),
      subtitle: subtitle.trim(),
      createdAt: new Date().toISOString(),
      content,
      htmlContent,
      markdownSource: formatMode === 'markdown' ? text : undefined,
      annotations: {}
    });
    onAdded(type);
    onClose();
  }

  return (
    <div className="modal-overlay">
      <div className="modal">
        <div className="modal-header">
          <h2 className="modal-title">Thêm bài mới</h2>
          <button className="icon-btn" onClick={onClose} title="Đóng" aria-label="Đóng">
            <IconClose size={16} />
          </button>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="upload-type">Loại nội dung</label>
          <select className="form-input" id="upload-type" value={type} onChange={e => setType(e.target.value)}>
            {Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="upload-title">{isDocs ? 'Tên tài liệu' : 'Tên bài kinh'}</label>
          <input
            className="form-input"
            placeholder={isDocs ? 'Ví dụ: Ghi chép học tập' : 'Ví dụ: Kinh Pháp Cú, Phẩm Song Yếu'}
            value={title}
            onChange={e => setTitle(e.target.value)}
            id="upload-title"
          />
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="upload-subtitle">{isDocs ? 'Phụ đề' : 'Phụ đề hoặc tên Pāli'}</label>
          <input
            className="form-input"
            placeholder={isDocs ? 'Ví dụ: Chương 1' : 'Ví dụ: Dhammapada, Yamaka Vagga'}
            value={subtitle}
            onChange={e => setSubtitle(e.target.value)}
            id="upload-subtitle"
          />
        </div>

        <div className="form-group">
          <div className="form-label-row">
            <label className="form-label" htmlFor="upload-text" style={{ marginBottom: 0 }}>Nội dung</label>
            <div className="segmented-control" role="radiogroup" aria-label="Định dạng nội dung">
              <button
                type="button"
                className={`segmented-option${formatMode === 'markdown' ? ' active' : ''}`}
                onClick={() => setFormatMode('markdown')}
              >
                Markdown &amp; thường
              </button>
              <button
                type="button"
                className={`segmented-option${formatMode === 'plain' ? ' active' : ''}`}
                onClick={() => setFormatMode('plain')}
              >
                Văn bản thuần
              </button>
            </div>
          </div>

          <div
            className={`upload-zone${dragOver ? ' drag-over' : ''}`}
            style={{ marginBottom: 10 }}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileRef.current?.click()}
          >
            <div className="upload-zone-icon"><IconUpload size={22} /></div>
            <div className="upload-zone-text">
              <strong>Kéo thả file .md hoặc .txt</strong> vào đây, hoặc nhấn để chọn file
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md"
              style={{ display: 'none' }}
              onChange={e => handleFile(e.target.files[0])}
            />
          </div>
          <textarea
            className="form-textarea"
            placeholder={`Dán nội dung Markdown hoặc văn bản thuần vào đây...\n\nHỗ trợ tiêu đề (#, ##), **in đậm**, *in nghiêng*, > trích dẫn, danh sách, bảng và đường kẻ ---.`}
            value={text}
            onChange={e => setText(e.target.value)}
            style={{ minHeight: 180 }}
            id="upload-text"
          />
        </div>

        <div className="modal-actions">
          <button
            className="btn btn-sm btn-primary"
            onClick={handleSubmit}
            disabled={!title.trim() || !text.trim()}
            id="upload-submit"
          >
            {isDocs ? 'Thêm tài liệu' : 'Thêm bài kinh'}
          </button>
        </div>
      </div>
    </div>
  );
}
