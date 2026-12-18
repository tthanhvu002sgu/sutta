import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IconChevronRight } from './Icons';

function readContents(area, body, paged) {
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
    const top = rect.top - origin.top + area.scrollTop;
    items.push({ heading, text, depth: levels.length - 1, page, top });
  }
  return items;
}

function getTrail(items, current) {
  if (current < 0 || !items[current]) return [];
  const trail = [items[current]];
  let depth = items[current].depth;
  for (let i = current - 1; i >= 0 && depth > 0; i--) {
    if (items[i].depth < depth) {
      trail.unshift(items[i]);
      depth = items[i].depth;
    }
  }
  return trail;
}

export default function ReaderContents({ areaRef, paged, summary, editing, onJump }) {
  const nav = useRef(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [current, setCurrent] = useState(-1);

  useEffect(() => {
    const area = areaRef.current;
    if (!area || editing) return;
    let headings = [];
    let body;
    const track = () => {
      if (!body) return;
      if (paged) {
        const page = Math.round(body.scrollLeft / (body.clientWidth + 40)) + 1;
        setCurrent(headings.findLastIndex(item => item.page <= page));
      } else {
        // The final heading may never reach the top of the viewport.
        const atEnd = area.scrollTop > 0 && area.scrollTop + area.clientHeight >= area.scrollHeight - 1;
        const top = area.scrollTop + 32;
        setCurrent(atEnd ? headings.length - 1 : headings.findLastIndex(item => item.top <= top));
      }
    };
    const refresh = () => {
      const next = area.querySelector(summary ? '.markdown-body' : '.full-editor');
      if (next !== body) {
        if (body) resize.unobserve(body);
        body = next;
        if (body) resize.observe(body);
      }
      headings = readContents(area, body, paged);
      setItems(headings);
      track();
    };
    const resize = new ResizeObserver(refresh);
    const changes = new MutationObserver(refresh);
    resize.observe(area);
    changes.observe(area, { childList: true, subtree: true, characterData: true });
    area.addEventListener('scroll', track, true);
    refresh();
    return () => {
      area.removeEventListener('scroll', track, true);
      resize.disconnect();
      changes.disconnect();
    };
  }, [areaRef, editing, paged, summary]);

  useLayoutEffect(() => {
    if (!open) return;
    nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [open, current, items]);

  function jump(item) {
    onJump(item?.page ?? 1);
    if (!paged) {
      const area = areaRef.current;
      area.scrollTop = item
        ? area.scrollTop + item.heading.getBoundingClientRect().top - area.getBoundingClientRect().top - 16
        : 0;
    }
  }

  const trail = getTrail(items, current);
  const topLabel = summary ? 'Đầu bản giải thích' : 'Đầu bản kinh';

  return (
    <section className="reader-contents">
      <button className="contents-toggle" aria-expanded={open} aria-controls="reader-contents-list"
        onClick={() => setOpen(value => !value)}>
        <span className="contents-toggle-label">
          <IconChevronRight size={15} />
          <span>Mục lục</span>
        </span>
        {!open && !editing && (
          trail.length > 0 ? (
            <span className="contents-current" title={trail.map(t => t.text).join(' › ')}>
              {trail.length > 1 && (
                <span className="contents-current-parent">
                  {trail.slice(0, -1).map(t => t.text).join(' › ')}
                  <span className="contents-current-sep" aria-hidden="true">›</span>
                </span>
              )}
              <span className="contents-current-title">{trail.at(-1).text}</span>
            </span>
          ) : items.length > 0 ? (
            <span className="contents-current contents-current-top">{topLabel}</span>
          ) : null
        )}
        {open && !editing && items.length > 0 && (
          <span className="contents-count">{items.length} mục</span>
        )}
      </button>
      <div id="reader-contents-list" hidden={!open}>
        {editing ? <p>Chuyển sang chế độ xem để dùng mục lục của bản giải thích.</p> : (
          <nav ref={nav} aria-label={summary ? 'Bản giải thích' : 'Bản kinh'}>
            <button className="contents-top" aria-current={current === -1 ? 'location' : undefined} onClick={() => jump()}>
              <span className="contents-text">{topLabel}</span>
            </button>
            {items.map((item, i) => (
              <button key={i} aria-current={current === i ? 'location' : undefined}
                className="contents-item" data-depth={item.depth}
                style={{ '--depth': item.depth }} onClick={() => jump(item)}>
                <span className="contents-text">{item.text}</span>
                {paged && <span className="contents-page">Tr. {item.page}</span>}
              </button>
            ))}
            {items.length === 0 && <p>Bài này chưa có tiêu đề mục.</p>}
          </nav>
        )}
      </div>
    </section>
  );
}
