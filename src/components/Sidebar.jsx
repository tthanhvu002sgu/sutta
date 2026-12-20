import { useState, useMemo, memo } from 'react';
import { useApp } from '../context/AppContext';
import TypeFilter from './TypeFilter';
import { contentType } from '../data/contentType';
import ResponsivePanel from './ResponsivePanel';
import {
  IconDharma,
  IconClose,
  IconChevronLeft,
  IconChevronRight,
  IconSearch,
  IconNotes,
  IconPlus,
  IconSettings,
} from './Icons';

const titleCollator = new Intl.Collator('vi', { sensitivity: 'base' });

function creationTime(sutta) {
  const time = Date.parse(sutta.createdAt);
  return Number.isNaN(time) ? -Infinity : time;
}

function Sidebar({ typeFilter, setTypeFilter, onLibrary, onUpload, compact, mobileOpen, onCloseMobile }) {
  const { suttas, activeSuttaId, setActiveSuttaId, deleteSutta, setView, view, settings, updateSetting } = useApp();
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const sortOrder = settings.librarySortOrder;

  const visibleSuttas = useMemo(() => {
    const query = search.toLowerCase();
    const matches = suttas.filter(s =>
      (typeFilter === 'all' || contentType(s) === typeFilter) &&
      (s.title.toLowerCase().includes(query) ||
      s.subtitle?.toLowerCase().includes(query))
    );

    if (sortOrder === 'title') {
      return matches.sort((a, b) => titleCollator.compare(a.title, b.title));
    }

    return matches.sort((a, b) => creationTime(b) - creationTime(a));
  }, [suttas, search, sortOrder, typeFilter]);

  return (
    <>
      <ResponsivePanel as="aside" id="sutta-library" className={`sidebar${collapsed && !compact ? ' collapsed' : ''}`}
        compact={compact} open={mobileOpen} onClose={onCloseMobile} label="Thư viện" inert={!compact && collapsed}>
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
          <button className="icon-btn mobile-close-btn" onClick={onCloseMobile} title="Đóng thư viện" aria-label="Đóng thư viện">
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
              placeholder="Tìm theo tiêu đề..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              aria-label="Tìm theo tiêu đề"
            />
            {search && (
              <button
                type="button"
                className="sidebar-search-clear"
                onClick={() => setSearch('')}
                title="Xóa tìm kiếm"
                aria-label="Xóa tìm kiếm"
              >
                <IconClose size={12} />
              </button>
            )}
          </div>
        </div>

        <div className="sidebar-actions">
          <button className="btn btn-sm btn-primary" onClick={onUpload} id="btn-new-sutta">
            <IconPlus size={14} />
            <span>Thêm bài mới</span>
          </button>
          <div className="sidebar-tools" role="group" aria-label="Công cụ thư viện">
            <button
              type="button"
              className="sidebar-tool-btn"
              onClick={() => onLibrary('search')}
              title="Tìm câu toàn thư viện"
            >
              <IconSearch size={13} />
              <span>Tìm câu</span>
            </button>
            <button
              type="button"
              className="sidebar-tool-btn"
              onClick={() => onLibrary('notebook')}
              title="Sổ tay trích đoạn"
            >
              <IconNotes size={13} />
              <span>Sổ tay</span>
            </button>
          </div>
        </div>

        <TypeFilter value={typeFilter} onChange={setTypeFilter} />
        <div className="sidebar-list-header">
          <span className="sidebar-list-count">
            Thư viện <span className="sidebar-list-num">({visibleSuttas.length})</span>
          </span>
          <select
            className="sidebar-sort-select"
            value={sortOrder}
            onChange={e => updateSetting('librarySortOrder', e.target.value)}
            aria-label="Sắp xếp danh sách"
            title="Sắp xếp danh sách"
          >
            <option value="newest">Mới nhất</option>
            <option value="title">Tên A–Z</option>
          </select>
        </div>

        <nav className="sidebar-list" aria-label="Danh sách bài đọc">
          {visibleSuttas.length === 0 && (
            <div className="sidebar-empty">
              Không tìm thấy bài phù hợp
            </div>
          )}
          {visibleSuttas.map(sutta => (
            <div
              key={sutta.id}
              className={`sidebar-item${activeSuttaId === sutta.id && view === 'reader' ? ' active' : ''}`}
              id={`sidebar-item-${sutta.id}`}
            >
              <button
                type="button"
                className="sidebar-item-body"
                aria-current={activeSuttaId === sutta.id && view === 'reader' ? 'page' : undefined}
                onClick={() => { setActiveSuttaId(sutta.id); setView('reader'); onCloseMobile(); }}
              >
                <span className="sidebar-item-title">{typeFilter === 'all' && contentType(sutta) === 'docs' && <span className="docs-tag">Tài liệu</span>}{sutta.title}</span>
                {sutta.subtitle && <span className="sidebar-item-meta">{sutta.subtitle}</span>}
              </button>
              <div className="sidebar-item-actions">
                <button
                  className="icon-btn"
                  title="Xóa bài"
                  aria-label="Xóa bài"
                  onClick={() => { if (window.confirm('Xóa bài này?')) deleteSutta(sutta.id); }}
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
            onClick={() => { setView(view === 'settings' ? 'reader' : 'settings'); onCloseMobile(); }}
            aria-current={view === 'settings' ? 'page' : undefined}
            id="btn-settings"
          >
            <IconSettings size={15} />
            <span>Cài đặt</span>
          </button>
        </div>
      </ResponsivePanel>
      {collapsed && (
        <button
          className="sidebar-reopen-btn desktop-collapse-btn"
          onClick={() => setCollapsed(false)}
          title="Mở danh sách"
          aria-label="Mở danh sách"
        >
          <IconChevronRight size={15} />
        </button>
      )}
    </>
  );
}

export default memo(Sidebar);
