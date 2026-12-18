import { useEffect, useRef, useState } from 'react';
import { checkPublication, publication, publish } from '../data/publish';
import { migrateSuttaToHtml } from '../utils/readerHtml';
import { textToHtml } from '../utils/markdownHtml';
import { useApp } from '../context/AppContext';

function preview(sutta) {
  if (sutta.markdownSource && textToHtml(sutta.markdownSource, { enableMarkdown: false }) === sutta.htmlContent) {
    return sutta.markdownSource;
  }
  const template = document.createElement('template');
  template.innerHTML = migrateSuttaToHtml(sutta);
  const root = template.content;
  root.querySelectorAll('style,script,[hidden]').forEach(node => node.remove());
  root.querySelectorAll('br').forEach(node => node.replaceWith('\n'));
  root.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,pre,tr').forEach(node => {
    node.before('\n');
    node.after('\n');
  });
  return root.textContent.trim();
}

export default function PublishDialog({ sutta, onClose }) {
  const { account, authEnabled } = useApp();
  const dialog = useRef(null);
  const [text] = useState(() => preview(sutta));
  const [current, setCurrent] = useState();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const url = location.origin + '/api/suttas/' + sutta.id;

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    const controller = new AbortController();
    async function check() {
      try {
        const { id } = publication(sutta, text);
        setCurrent(await checkPublication(id, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])));
      } catch {
        if (!controller.signal.aborted) setError('Không kiểm tra được bài này. Kiểm tra ID và kết nối API.');
      }
    }
    check();
    return () => { controller.abort(); element.close(); };
  }, [sutta, text]);

  async function submit(event) {
    event.preventDefault();
    if (busy || current === undefined) return;
    setBusy(true);
    setError('');
    try {
      await publish(publication(sutta, text), event.currentTarget.elements.key?.value, current, account);
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog className="modal publish-dialog" ref={dialog} aria-labelledby="publish-title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
      <h2 className="modal-header modal-title" id="publish-title">{done ? 'Đã công bố qua API' : 'Công bố qua API'}</h2>
      {(done || current) && <div className="form-group">
        {done ? 'Liên kết JSON' : 'Bản công khai hiện tại — ' + current.title}
        <br /><a href={url} target="_blank" rel="noreferrer">{url}</a>
      </div>}
      <form onSubmit={submit}>
        {!done && <>
          <p className="form-group">Ai truy cập được máy chủ đều có thể đọc tiêu đề, phụ đề và văn bản dưới đây. Chú giải và tóm tắt cá nhân sẽ không được gửi.</p>
          <strong>{sutta.title}</strong>
          <p>{sutta.subtitle}</p>
          <textarea className="form-textarea form-group" aria-label="Văn bản công khai" readOnly value={text} rows={7} />
          {current && <p className="form-group">Cập nhật sẽ thay thế tiêu đề, phụ đề và văn bản của bản công khai trên.</p>}
          {current === undefined && !error && <p>Đang kiểm tra API…</p>}
          {account && <p>Công bố bằng tài khoản chủ thư viện — {account.email}</p>}
          {!account && authEnabled && <p>Đăng nhập Google bằng tài khoản chủ thư viện để công bố không cần khóa API.</p>}
          {!account && current !== undefined && <label>Khóa API
            <input className="form-input" name="key" type="password" autoComplete="off" required disabled={busy} />
          </label>}
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="btn btn-sm" disabled={busy} onClick={onClose}>Đóng</button>
          {!done && <button className="btn btn-sm btn-primary" disabled={busy || current === undefined || !text.trim()}>
            {busy ? 'Đang gửi…' : current ? 'Cập nhật bản công khai' : 'Công bố'}
          </button>}
        </div>
      </form>
    </dialog>
  );
}
