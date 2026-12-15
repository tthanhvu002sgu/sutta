import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { IconClose } from './Icons';

function readContents(area, summary, paged) {
  const body = area.querySelector(summary ? '.markdown-body' : '.full-editor');
  if (!body) return [];
  const origin = (paged ? body : area).getBoundingClientRect();
  const stride = body.clientWidth + 40; // Same column gap as goToPage.
  const items = [];
  const levels = [];
  for (const heading of body.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    const rect = heading.getClientRects()[0];
    const text = heading.innerText.trim().replace(/\s+/g, ' ');
    if (!rect || !text) continue;
    const level = Number(heading.tagName[1]);
    while (levels.at(-1) >= level) levels.pop();
    levels.push(level);
    const page = 1 + Math.floor((rect.left - origin.left + body.scrollLeft) / stride);
    const reached = paged ? page <= Math.round(body.scrollLeft / stride) + 1 : rect.top <= origin.top + 32;
    items.push({ heading, text, depth: levels.length - 1, page, reached });
  }
  return items;
}

export default function ReaderContents({ ref, onOpenChange, areaRef, paged, summary, editing, onJump }) {
  const dialog = useRef(null);
  const [items, setItems] = useState(null);
  const open = items !== null;
  useImperativeHandle(ref, () => ({
    open() {
      setItems(readContents(areaRef.current, summary, paged));
      dialog.current.showModal();
      onOpenChange(true);
    },
  }));

  useLayoutEffect(() => {
    if (!open || editing) return;
    const area = areaRef.current;
    const refresh = () => setItems(readContents(area, summary, paged));
    const resize = new ResizeObserver(refresh);
    const changes = new MutationObserver(refresh);
    resize.observe(area);
    changes.observe(area, { childList: true, subtree: true, characterData: true });
    return () => {
      resize.disconnect();
      changes.disconnect();
    };
  }, [open, areaRef, editing, paged, summary]);

  useLayoutEffect(() => {
    if (open) dialog.current.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  function jump(item) {
    dialog.current.close();
    onJump(item?.page ?? 1);
    if (!paged) {
      const area = areaRef.current;
      area.scrollTop = item
        ? area.scrollTop + item.heading.getBoundingClientRect().top - area.getBoundingClientRect().top - 16
        : 0;
    }
  }

  const current = items?.findLastIndex(item => item.reached);
  return (
    <dialog ref={dialog} className="passage-dialog reader-contents" aria-labelledby="contents-title"
      onClose={() => { setItems(null); onOpenChange(false); }} onClick={e => {
        if (e.target !== e.currentTarget) return;
        const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect();
        if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) dialog.current.close();
      }}>
      <header>
        <h2 id="contents-title">Mục lục</h2>
        <button className="icon-btn" aria-label="Đóng mục lục" onClick={() => dialog.current.close()}>
          <IconClose size={18} />
        </button>
      </header>
      {editing ? <p>Chuyển sang chế độ xem để dùng mục lục của bản giải thích.</p> : (
        <nav aria-label={summary ? 'Bản giải thích' : 'Bản kinh'}>
          <button aria-current={current === -1 ? 'location' : undefined} onClick={() => jump()}>
            {summary ? 'Đầu bản giải thích' : 'Đầu bản kinh'}
          </button>
          {items?.map((item, i) => (
            <button key={i} aria-current={current === i ? 'location' : undefined}
              style={{ paddingInlineStart: 12 + item.depth * 16 }} onClick={() => jump(item)}>
              {item.text}
              {paged && <span>Tr. {item.page}</span>}
            </button>
          ))}
          {items?.length === 0 && <p>Bài này chưa có tiêu đề mục.</p>}
        </nav>
      )}
    </dialog>
  );
}
