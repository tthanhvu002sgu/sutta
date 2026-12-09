import { useState, useMemo, memo } from 'react';
import { useApp } from '../context/AppContext';
import {
  IconDharma,
  IconClose,
  IconChevronLeft,
  IconChevronRight,
  IconSearch,
  IconPlus,
  IconSettings,
} from './Icons';

const titleCollator = new Intl.Collator('vi', { sensitivity: 'base' });

function creationTime(sutta) {
  const time = Date.parse(sutta.createdAt);
  return Number.isNaN(time) ? -Infinity : time;
}

function Sidebar({ onLibrary, onUpload, mobileOpen, onCloseMobile }) {
  const { suttas, activeSuttaId, setActiveSuttaId, deleteSutta, setView, view, settings, updateSetting } = useApp();
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const sortOrder = settings.librarySortOrder;

  const visibleSuttas = useMemo(() => {
    const query = search.toLowerCase();
    const matches = suttas.filter(s =>
      s.title.toLowerCase().includes(query) ||
      s.subtitle?.toLowerCase().includes(query)
    );

    if (sortOrder === 'title') {
      return matches.sort((a, b) => titleCollator.compare(a.title, b.title));
    }

    return matches.sort((a, b) => creationTime(b) - creationTime(a));
  }, [suttas, search, sortOrder]);

  return (
    <>
      {mobileOpen && <div className="sidebar-overlay" onClick={onCloseMobile} />}
      <aside className={`sidebar${collapsed ? ' collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`}>
        <div className="sidebar-header">
          <div className="sidebar-logo">
            <span className="sidebar-logo-mark">
              <IconDharma size={18} />
            </span>
            <div className="sidebar-logo-text">
              <span className="sidebar-brand">Sutta</span>
              <span className="sidebar-brand-sub">Annotator</span>
            </div>
          </div>
          <button className="icon-btn mobile-close-btn" onClick={onCloseMobile} title="Đóng menu" aria-label="Đóng menu">
            <IconClose size={16} />
          </button>
          <button
            className="icon-btn desktop-collapse-btn"
            onClick={() => setCollapsed(!collapsed)}
            title={collapsed ? 'Mở rộng danh sách' : 'Thu gọn danh sách'}
            aria-label={collapsed ? 'Mở rộng danh sách' : 'Thu gọn danh sách'}
          >
            {collapsed ? <IconChevronRight size={15} /> : <IconChevronLeft size={15} />}
          </button>
        </div>

        <div className="sidebar-search">
          <div className="sidebar-search-wrap">
            <span className="sidebar-search-icon"><IconSearch size={14} /></span>
            <input
              type="text"
              placeholder="Tìm bài kinh..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="sidebar-actions">
          <button className="btn btn-sm btn-primary" onClick={onUpload} id="btn-new-sutta">
            <IconPlus size={14} />
            <span>Thêm kinh mới</span>
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => onLibrary('search')}>Tìm câu toàn thư viện</button>
          <button className="btn btn-sm btn-ghost" onClick={() => onLibrary('notebook')}>Sổ tay trích đoạn</button>
          <label className="sidebar-sort">
            <span>Sắp xếp</span>
            <select
              className="select-input"
              value={sortOrder}
              onChange={e => updateSetting('librarySortOrder', e.target.value)}
            >
              <option value="newest">Ngày tạo (mới nhất)</option>
              <option value="title">Tên bài kinh (A–Z)</option>
            </select>
          </label>
        </div>

        <nav className="sidebar-list" aria-label="Danh sách kinh điển">
          {visibleSuttas.length === 0 && (
            <div className="sidebar-empty">
              Không tìm thấy bài kinh phù hợp
            </div>
          )}
          {visibleSuttas.map(sutta => (
            <div
              key={sutta.id}
              className={`sidebar-item${activeSuttaId === sutta.id && view === 'reader' ? ' active' : ''}`}
              onClick={() => { setActiveSuttaId(sutta.id); setView('reader'); if (onCloseMobile) onCloseMobile(); }}
              id={`sidebar-item-${sutta.id}`}
            >
              <div className="sidebar-item-body">
                <div className="sidebar-item-title">{sutta.title}</div>
                {sutta.subtitle && <div className="sidebar-item-meta">{sutta.subtitle}</div>}
              </div>
              <div className="sidebar-item-actions">
                <button
                  className="icon-btn"
                  title="Xóa bài kinh"
                  aria-label="Xóa bài kinh"
                  onClick={e => { e.stopPropagation(); if (window.confirm('Xóa kinh này?')) deleteSutta(sutta.id); }}
                >
                  <IconClose size={13} />
                </button>
              </div>
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            className={`sidebar-footer-btn${view === 'settings' ? ' active' : ''}`}
            onClick={() => { setView(view === 'settings' ? 'reader' : 'settings'); if (onCloseMobile) onCloseMobile(); }}
            id="btn-settings"
          >
            <IconSettings size={15} />
            <span>Cài đặt</span>
          </button>
        </div>
      </aside>
      {collapsed && (
        <button
          className="sidebar-reopen-btn desktop-collapse-btn"
          onClick={() => setCollapsed(false)}
          title="Mở danh sách kinh"
          aria-label="Mở danh sách kinh"
        >
          <IconChevronRight size={15} />
        </button>
      )}
    </>
  );
}

export default memo(Sidebar);
