import { useEffect, useState, useRef } from 'react';
import { typeLabels } from '../data/contentType';
import { useApp } from '../context/AppContext';
import {
  buildImportedSutta,
  buildImportedSuttas,
  generateId,
  isSupportedImportFile,
  titleFromFileName,
} from '../utils/suttaImport';
import { IconUpload, IconClose } from './Icons';

function readFileAsText(file) {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => resolve(String(e.target?.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Không thể đọc tệp'));
    reader.readAsText(file, 'utf-8');
  });
}

export default function UploadModal({ onClose, initialType, onAdded }) {
  const [type, setType] = useState(initialType === 'docs' ? 'docs' : 'sutta');
  const isDocs = type === 'docs';
  const { addSutta, addSuttas, showToast } = useApp();
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [text, setText] = useState('');
  const [formatMode, setFormatMode] = useState('markdown'); // 'markdown' | 'plain'
  const [queuedFiles, setQueuedFiles] = useState([]);
  const [importNotice, setImportNotice] = useState('');
  const [isReadingFiles, setIsReadingFiles] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef();
  const mountedRef = useRef(true);

  const isBatchMode = queuedFiles.length > 0;
  const validBatchCount = queuedFiles.filter(item => item.title.trim() && item.text.trim()).length;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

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

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const supported = files.filter(isSupportedImportFile);
    const unsupportedCount = files.length - supported.length;

    if (supported.length === 0) {
      setImportNotice('Chỉ hỗ trợ tệp .md hoặc .txt.');
      return;
    }

    setIsReadingFiles(true);
    setImportNotice('');

    try {
      const results = await Promise.all(
        supported.map(async file => {
          try {
            const content = await readFileAsText(file);
            return { file, content, error: false };
          } catch {
            return { file, content: '', error: true };
          }
        })
      );

      if (!mountedRef.current) return;

      const loaded = [];
      let skippedEmpty = 0;
      let failedRead = 0;

      for (const result of results) {
        if (result.error) {
          failedRead += 1;
        } else if (!result.content.trim()) {
          skippedEmpty += 1;
        } else {
          loaded.push({
            id: generateId(),
            fileName: result.file.name,
            title: titleFromFileName(result.file.name),
            text: result.content,
          });
        }
      }

      const notices = [];
      if (unsupportedCount > 0) notices.push(`Bỏ qua ${unsupportedCount} tệp không hỗ trợ`);
      if (skippedEmpty > 0) notices.push(`Bỏ qua ${skippedEmpty} tệp trống`);
      if (failedRead > 0) notices.push(`Không thể đọc ${failedRead} tệp`);
      setImportNotice(notices.join(' · '));

      if (loaded.length === 0) return;

      if (loaded.some(item => /\.(md|markdown)$/i.test(item.fileName))) {
        setFormatMode('markdown');
      }

      if (!isBatchMode && loaded.length === 1) {
        const single = loaded[0];
        setText(single.text);
        if (!title.trim()) setTitle(single.title);
      } else {
        setQueuedFiles(prev => [...prev, ...loaded]);
      }
    } finally {
      if (mountedRef.current) setIsReadingFiles(false);
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragOver(false);
    handleFiles(e.dataTransfer.files);
  }

  function handleFileInputChange(e) {
    handleFiles(e.target.files);
    e.target.value = '';
  }

  function updateQueuedTitle(id, nextTitle) {
    setQueuedFiles(prev => prev.map(item => (
      item.id === id ? { ...item, title: nextTitle } : item
    )));
  }

  function removeQueuedFile(id) {
    setQueuedFiles(prev => prev.filter(item => item.id !== id));
  }

  function clearQueuedFiles() {
    setQueuedFiles([]);
    setImportNotice('');
  }

  function handleSubmit() {
    if (isReadingFiles) return;

    if (isBatchMode) {
      const imported = buildImportedSuttas(queuedFiles, { type, formatMode });
      if (imported.length === 0) {
        setImportNotice('Không có tệp hợp lệ để thêm.');
        return;
      }
      addSuttas(imported);
      showToast(`Đã thêm ${imported.length} ${isDocs ? 'tài liệu' : 'bài kinh'}.`);
      onAdded(type);
      onClose();
      return;
    }

    if (!title.trim() || !text.trim()) return;
    const sutta = buildImportedSutta({ title, subtitle, text, type, formatMode });
    if (!sutta) {
      alert('Nội dung không hợp lệ. Vui lòng nhập văn bản.');
      return;
    }
    addSutta(sutta);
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

        {!isBatchMode && (
          <>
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
          </>
        )}

        <div className="form-group">
          <div className="form-label-row">
            <label className="form-label" htmlFor={isBatchMode ? undefined : 'upload-text'} style={{ marginBottom: 0 }}>
              {isBatchMode ? 'Tệp đã chọn' : 'Nội dung'}
            </label>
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
              <strong>Kéo thả một hoặc nhiều file .md, .txt</strong> vào đây, hoặc nhấn để chọn file
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md,.markdown"
              multiple
              style={{ display: 'none' }}
              onChange={handleFileInputChange}
            />
          </div>

          {importNotice && (
            <div className="upload-notice" role="status">{importNotice}</div>
          )}

          {isBatchMode ? (
            <div className="upload-file-queue">
              <div className="upload-file-queue-header">
                <span>Đã chọn {queuedFiles.length} tệp</span>
                <button type="button" className="btn btn-sm" onClick={clearQueuedFiles}>
                  Xóa tất cả
                </button>
              </div>
              <ul className="upload-file-list">
                {queuedFiles.map(item => (
                  <li key={item.id} className="upload-file-item">
                    <div className="upload-file-item-fields">
                      <input
                        className="form-input upload-file-title-input"
                        value={item.title}
                        onChange={e => updateQueuedTitle(item.id, e.target.value)}
                        placeholder={isDocs ? 'Tên tài liệu' : 'Tên bài kinh'}
                        aria-label={`Tiêu đề cho ${item.fileName}`}
                      />
                      <span className="upload-file-name" title={item.fileName}>{item.fileName}</span>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => removeQueuedFile(item.id)}
                      title={`Xóa ${item.fileName}`}
                      aria-label={`Xóa ${item.fileName}`}
                    >
                      <IconClose size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <textarea
              className="form-textarea"
              placeholder={`Dán nội dung Markdown hoặc văn bản thuần vào đây...\n\nHỗ trợ tiêu đề (#, ##), **in đậm**, *in nghiêng*, > trích dẫn, danh sách, bảng và đường kẻ ---.`}
              value={text}
              onChange={e => setText(e.target.value)}
              style={{ minHeight: 180 }}
              id="upload-text"
            />
          )}
        </div>

        <div className="modal-actions">
          <button
            className="btn btn-sm btn-primary"
            onClick={handleSubmit}
            disabled={isReadingFiles || (isBatchMode ? validBatchCount === 0 : (!title.trim() || !text.trim()))}
            id="upload-submit"
          >
            {isReadingFiles
              ? 'Đang đọc tệp...'
              : isBatchMode
                ? `Thêm ${validBatchCount} ${isDocs ? 'tài liệu' : 'bài kinh'}`
                : (isDocs ? 'Thêm tài liệu' : 'Thêm bài kinh')}
          </button>
        </div>
      </div>
    </div>
  );
}
