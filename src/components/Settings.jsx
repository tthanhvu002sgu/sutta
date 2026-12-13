import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { defaultFontSize } from '../utils/readerDefaults';
import {
  IconLink,
  IconScroll,
  IconPaged,
  IconSun,
  IconMoon,
  IconSepia,
  IconUpload,
  IconDownload,
} from './Icons';

const FONTS = ['Lora', 'Times New Roman', 'Google Sans'];
const CLOUD_STATUS = {
  loading: 'Đang tải thư viện…',
  pending: 'Đang chờ đồng bộ…',
  checking: 'Đang kiểm tra thư viện trên máy chủ…',
  saving: 'Đang lưu thay đổi…',
  synced: 'Đã đồng bộ với tài khoản Google.',
  offline: 'Chưa kết nối được. Ứng dụng sẽ thử lại khi có mạng.',
  timeout: 'Máy chủ phản hồi quá chậm. Thay đổi vẫn được giữ trên máy này.',
  'server-error': 'Máy chủ chưa đồng bộ được thư viện.',
  conflict: 'Hai thiết bị đã sửa cùng dữ liệu. Chọn bản cần giữ ở những mục bị trùng.',
  limit: 'Một phần thư viện vượt giới hạn tải lên 24 MiB. Thay đổi vẫn được giữ trên máy này.',
  'device-error': 'Trình duyệt chưa ghi được bản lưu trên máy.',
};

async function requestUpstash(key, method, suttas) {
  if (!key?.trim()) throw new Error('Vui lòng nhập khóa sao lưu.');
  const response = await fetch('/api/backup', {
    method,
    headers: {
      Authorization: `Bearer ${key.trim()}`,
      ...(method === 'PUT' ? { 'Content-Type': 'application/json' } : {}),
    },
    body: method === 'PUT' ? JSON.stringify(suttas) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 413) throw new Error('Bản sao lưu vượt quá 4 MiB.');
  if (!response.headers.get('content-type')?.includes('application/json') && response.status !== 204) {
    throw new Error('API sao lưu Upstash không khả dụng trên trang này.');
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Upstash trả về HTTP ${response.status}.`);
  }
  if (method === 'GET') return response.json();
  if (response.status !== 204) throw new Error('API chưa xác nhận đã lưu bản sao.');
}

export default function Settings() {
  const { suttas, settings, updateSetting, restoreData, syncToGist, syncFromGist, copyShareUrl } = useApp();
  const { account, authEnabled, authNotice, signIn, signOut, cloudStatus, cloudDetail, syncLibrary, resolveLibrary, importFromDevice } = useApp();
  const [syncStatus, setSyncStatus] = useState([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const handleExportData = () => {
    const dataStr = JSON.stringify(suttas, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sutta-backup-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportData = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          const imported = JSON.parse(ev.target.result);
          if (Array.isArray(imported)) {
            if (window.confirm('Cảnh báo: Dữ liệu hiện tại sẽ bị ghi đè hoàn toàn bởi bản sao lưu này. Bạn có chắc chắn muốn tiếp tục?')) {
              await restoreData(imported);
              alert('Khôi phục dữ liệu thành công!');
            }
          } else {
            alert('File sao lưu không đúng định dạng!');
          }
        } catch (err) {
          alert('Lỗi khi đọc file sao lưu: ' + err.message);
        }
      };
      reader.readAsText(file);
    };
    input.click();
  };

  const saveToUpstash = () => requestUpstash(settings.backupKey, 'PUT', suttas);
  const restoreFromUpstash = async () => restoreData(await requestUpstash(settings.backupKey, 'GET'));

  const handleBackup = async (targets, restore = false) => {
    if (restore && !window.confirm(`Thay thế thư viện trên trình duyệt này bằng bản sao từ ${targets[0].name}?`)) return;
    setIsSyncing(true);
    const pending = targets.map(({ name }) => ({
      name, message: restore ? 'Đang khôi phục…' : 'Đang lưu…',
    }));
    setSyncStatus(pending);
    try {
      await Promise.all(targets.map(async ({ name, run }) => {
        let message;
        try {
          await run();
          message = restore ? 'Đã khôi phục.' : 'Đã lưu.';
        } catch (error) {
          message = error.name === 'TimeoutError' ? 'Hết thời gian chờ phản hồi.' : error.message;
        }
        setSyncStatus(current => current.map(status => status.name === name ? { name, message } : status));
      }));
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="settings-panel">
      <div className="settings-inner">
        <h1 className="sutta-title" style={{ marginBottom: 28 }}>Cài đặt</h1>

        {/* Share URL */}
        <div className="settings-section">
          <h2 className="settings-section-title">Chia sẻ liên kết</h2>
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Sao chép URL bài kinh và cài đặt</div>
              <div className="settings-row-desc">Tạo đường dẫn chứa toàn bộ tùy chỉnh giao diện (cỡ chữ, font, theme, chế độ đọc) để gửi cho người khác</div>
            </div>
            <button className="btn btn-primary btn-sm" onClick={() => copyShareUrl(true)} style={{ whiteSpace: 'nowrap' }}>
              <IconLink size={14} />
              <span>Sao chép liên kết</span>
            </button>
          </div>
        </div>

        {/* Typography */}
        <div className="settings-section">
          <div className="settings-section-title">Kiểu chữ</div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Font chữ</div>
              <div className="settings-row-desc">Chọn font hiển thị cho nội dung kinh</div>
            </div>
            <select
              className="select-input"
              value={settings.fontFamily}
              onChange={e => updateSetting('fontFamily', e.target.value)}
              id="setting-font-family"
            >
              {FONTS.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Cỡ chữ</div>
              <div className="settings-row-desc">Kích thước chữ cơ bản (px)</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                className="icon-btn"
                style={{ border: '1.5px solid var(--border)', borderRadius: 3, width: 28, height: 28 }}
                onClick={() => updateSetting('fontSize', Math.max(12, settings.fontSize - 1))}
              >−</button>
              <input
                type="number"
                className="number-input"
                value={settings.fontSize}
                min={12} max={28}
                onChange={e => updateSetting('fontSize', Math.max(12, Math.min(28, +e.target.value)))}
                id="setting-font-size"
              />
              <button
                className="icon-btn"
                style={{ border: '1.5px solid var(--border)', borderRadius: 3, width: 28, height: 28 }}
                onClick={() => updateSetting('fontSize', Math.min(28, settings.fontSize + 1))}
              >+</button>
            </div>
          </div>
        </div>

        {/* Giao diện & Bố cục */}
        <div className="settings-section">
          <div className="settings-section-title">Giao diện & Bố cục</div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Định dạng Markdown trên trang chính</div>
              <div className="settings-row-desc">Tự động hiển thị in đậm, in nghiêng, trích dẫn, danh sách, bảng và đường kẻ ngang; vẫn giữ nguyên văn bản thuần không có Markdown</div>
            </div>
            <div className="segmented-control">
              <button
                className={`segmented-option ${settings.markdownEnabled !== false ? 'active' : ''}`}
                onClick={() => updateSetting('markdownEnabled', true)}
                id="setting-md-on"
              >
                Bật
              </button>
              <button
                className={`segmented-option ${settings.markdownEnabled === false ? 'active' : ''}`}
                onClick={() => updateSetting('markdownEnabled', false)}
                id="setting-md-off"
              >
                Tắt
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Chế độ đọc</div>
              <div className="settings-row-desc">Chọn cuộn dọc liên tục hoặc lật từng trang như đọc sách</div>
            </div>
            <div className="segmented-control">
              <button
                className={`segmented-option ${settings.readingMode !== 'paged' ? 'active' : ''}`}
                onClick={() => updateSetting('readingMode', 'scroll')}
                id="setting-mode-scroll"
              >
                <IconScroll size={13} />
                <span>Cuộn</span>
              </button>
              <button
                className={`segmented-option ${settings.readingMode === 'paged' ? 'active' : ''}`}
                onClick={() => updateSetting('readingMode', 'paged')}
                id="setting-mode-paged"
              >
                <IconPaged size={13} />
                <span>Lật trang</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Chủ đề giao diện</div>
              <div className="settings-row-desc">Chọn màu nền và chữ tối ưu giảm mỏi mắt</div>
            </div>
            <div className="segmented-control">
              <button
                className={`segmented-option ${settings.theme === 'light' || !settings.theme ? 'active' : ''}`}
                onClick={() => updateSetting('theme', 'light')}
              >
                <IconSun size={13} />
                <span>Sáng</span>
              </button>
              <button
                className={`segmented-option ${settings.theme === 'sepia' ? 'active' : ''}`}
                onClick={() => updateSetting('theme', 'sepia')}
              >
                <IconSepia size={13} />
                <span>Sepia</span>
              </button>
              <button
                className={`segmented-option ${settings.theme === 'dark' ? 'active' : ''}`}
                onClick={() => updateSetting('theme', 'dark')}
              >
                <IconMoon size={13} />
                <span>Tối</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Khoảng cách dòng</div>
              <div className="settings-row-desc">Chiều cao giữa các dòng (Tỷ lệ vàng: 1.5x - 1.6x)</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="range"
                min="1.2"
                max="2.0"
                step="0.1"
                value={settings.lineHeight !== undefined ? settings.lineHeight : 1.5}
                onChange={e => updateSetting('lineHeight', parseFloat(e.target.value))}
                style={{ width: 120, accentColor: 'var(--text)' }}
                id="setting-line-height"
              />
              <span style={{ fontSize: 13, minWidth: 40, textAlign: 'right', fontWeight: 600 }}>
                {settings.lineHeight !== undefined ? settings.lineHeight : 1.5}x
              </span>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Khoảng cách chữ</div>
              <div className="settings-row-desc">Tăng nhẹ khoảng cách chữ giúp đọc lướt (skimming) dễ hơn</div>
            </div>
            <select
              className="select-input"
              value={settings.letterSpacing !== undefined ? settings.letterSpacing : 0.01}
              onChange={e => updateSetting('letterSpacing', parseFloat(e.target.value))}
              id="setting-letter-spacing"
            >
              <option value="0">Bình thường (0em)</option>
              <option value="0.01">Rộng nhẹ (+0.01em - Khuyên dùng)</option>
              <option value="0.02">Rộng vừa (+0.02em)</option>
              <option value="0.03">Rộng nhiều (+0.03em)</option>
            </select>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Độ rộng lề (Whitespace)</div>
              <div className="settings-row-desc">Lề hai bên văn bản (Khuyên dùng: 10% - 15%)</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="range"
                min="5"
                max="25"
                step="1"
                value={settings.paddingX !== undefined ? settings.paddingX : 15}
                onChange={e => updateSetting('paddingX', parseInt(e.target.value))}
                style={{ width: 120, accentColor: 'var(--text)' }}
                id="setting-padding-x"
              />
              <span style={{ fontSize: 13, minWidth: 40, textAlign: 'right', fontWeight: 600 }}>
                {settings.paddingX !== undefined ? settings.paddingX : 15}%
              </span>
            </div>
          </div>
        </div>

        {/* Annotations */}
        <div className="settings-section">
          <div className="settings-section-title">Chú thích</div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Màu chú thích</div>
              <div className="settings-row-desc">Màu hiển thị của từ có chú thích</div>
            </div>
            <ColorPicker
              value={settings.annotationColor}
              onChange={v => updateSetting('annotationColor', v)}
              id="setting-annotation-color"
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <label className="settings-row-label" htmlFor="settings-annotation-display">Kiểu hiển thị</label>
              <div className="settings-row-desc">Cách xem nội dung chú thích khi đọc</div>
            </div>
            <select
              className="select-input"
              id="settings-annotation-display"
              value={settings.annotationDisplay || 'popup'}
              onChange={e => updateSetting('annotationDisplay', e.target.value)}
            >
              <option value="popup">Nổi lên trên chữ (Popup)</option>
              <option value="sidebar">Khung chú giải</option>
            </select>
          </div>
        </div>

        {/* Preview */}
        <div className="settings-section">
          <div className="settings-section-title">Xem trước</div>
          <div style={{
            border: '1.5px solid var(--border)',
            borderRadius: 6,
            padding: '24px 32px',
            background: 'var(--bg)',
            color: 'var(--text)',
            lineHeight: settings.lineHeight !== undefined ? settings.lineHeight : 1.5,
            letterSpacing: `${settings.letterSpacing !== undefined ? settings.letterSpacing : 0.01}em`,
            transition: 'all 0.25s ease',
          }}>
            <div style={{ fontFamily: 'Lora, serif', fontSize: 11, letterSpacing: 2, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 12 }}>
              VÍ DỤ NỘI DUNG
            </div>
            <p style={{ fontFamily: getFontCSS(settings.fontFamily), fontSize: settings.fontSize, textAlign: 'justify', margin: 0 }}>
              Tâm dẫn đầu các pháp, tâm làm chủ,{' '}
              <span style={{ color: settings.annotationColor, borderBottom: `1.5px dotted ${settings.annotationColor}`, cursor: 'pointer' }}>
                tâm tạo tác
              </span>
              . Nếu nói hoặc làm với{' '}
              <span style={{ color: settings.annotationColor, borderBottom: `1.5px dotted ${settings.annotationColor}`, cursor: 'pointer' }}>
                tâm trong sạch
              </span>
              , an lạc sẽ theo sau.
            </p>
          </div>
        </div>



        {/* Data */}
        <div className="settings-section">
          <div className="settings-section-title">Dữ liệu & Đồng bộ</div>

          <div className="settings-row account-settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Tài khoản Google</div>
              {account && <div className="settings-row-desc account-email">{account.email}</div>}
              <div className="settings-row-desc" role="status">
                {authNotice || (account ? (cloudDetail || CLOUD_STATUS[cloudStatus]) : authEnabled
                  ? 'Đăng nhập để xem và đồng bộ thư viện của bạn trên các thiết bị.'
                  : 'Đăng nhập Google chưa được bật trên website này.')}
              </div>
            </div>
            {account ? (
              <div className="account-settings-actions">
                <button className="btn btn-sm" onClick={importFromDevice}>Nhập thư viện trên máy này</button>
                {cloudStatus === 'conflict' ? (
                  <>
                    <button className="btn btn-sm" onClick={() => resolveLibrary('local')}>Giữ bản trên máy này</button>
                    <button className="btn btn-sm" onClick={() => resolveLibrary('remote')}>Giữ bản trên đám mây</button>
                  </>
                ) : (
                  <button className="btn btn-sm" onClick={syncLibrary} disabled={['checking', 'saving'].includes(cloudStatus)}>Đồng bộ ngay</button>
                )}
                <button className="btn btn-sm" onClick={signOut}>Đăng xuất</button>
              </div>
            ) : authEnabled && <button className="btn btn-primary btn-sm" onClick={signIn}>Đăng nhập bằng Google</button>}
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">GitHub Token</div>
              <div className="settings-row-desc">Personal Access Token (có quyền gist)</div>
            </div>
            <input
              type="password"
              className="text-input"
              value={settings.githubToken || ''}
              onChange={e => {
                const clean = e.target.value.replace(/[^\x20-\x7E]/g, '').trim();
                updateSetting('githubToken', clean);
              }}
              placeholder="ghp_..."
              style={{ width: '200px' }}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Gist ID</div>
              <div className="settings-row-desc">ID của Gist lưu trữ dữ liệu</div>
            </div>
            <input
              type="text"
              className="text-input"
              value={settings.gistId || ''}
              onChange={e => {
                let clean = e.target.value.replace(/[^\x20-\x7E]/g, '').trim();
                if (clean.includes('/')) {
                  clean = clean.split('/').filter(Boolean).pop();
                }
                updateSetting('gistId', clean);
              }}
              placeholder="e.g. 1a2b3c..."
              style={{ width: '200px' }}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">GitHub Gist</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-sm" disabled={isSyncing} onClick={() => handleBackup([{ name: 'Gist', run: syncToGist }])}>
                <IconUpload size={13} />
                <span>Lưu lên Gist</span>
              </button>
              <button className="btn btn-sm btn-danger" disabled={isSyncing} onClick={() => handleBackup([{ name: 'Gist', run: syncFromGist }], true)}>
                <IconDownload size={13} />
                <span>Tải từ Gist</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <label className="settings-row-label" htmlFor="setting-backup-key">Khóa sao lưu Upstash</label>
              <div className="settings-row-desc">Giá trị SUTTA_BACKUP_KEY đã cấu hình trên máy chủ</div>
            </div>
            <input
              id="setting-backup-key"
              type="password"
              className="text-input"
              value={settings.backupKey}
              onChange={e => updateSetting('backupKey', e.target.value.trim())}
              autoComplete="off"
              style={{ width: '200px' }}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Upstash Redis</div>
              <div className="settings-row-desc">Lưu bản sao riêng tư mới nhất, tối đa 4 MiB</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-sm" disabled={isSyncing} onClick={() => handleBackup([{ name: 'Upstash', run: saveToUpstash }])}>
                <IconUpload size={13} />
                <span>Lưu lên Upstash</span>
              </button>
              <button className="btn btn-sm btn-danger" disabled={isSyncing} onClick={() => handleBackup([{ name: 'Upstash', run: restoreFromUpstash }], true)}>
                <IconDownload size={13} />
                <span>Tải từ Upstash</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Gist và Upstash</div>
              <div className="settings-row-desc">Gửi cùng một bản sao thư viện lên hai nguồn</div>
            </div>
            <button className="btn btn-primary btn-sm" disabled={isSyncing} onClick={() => handleBackup([
              { name: 'Gist', run: syncToGist }, { name: 'Upstash', run: saveToUpstash },
            ])}>
              <IconUpload size={13} />
              <span>Lưu lên cả hai</span>
            </button>
          </div>

          <div role="status">
            {syncStatus.map(({ name, message }) => (
              <div key={name} className="settings-row-desc" style={{ marginBottom: 8 }}>{name} · {message}</div>
            ))}
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">Sao lưu và khôi phục cục bộ</div>
              <div className="settings-row-desc">Tải dữ liệu về máy hoặc khôi phục từ file có sẵn</div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-sm" onClick={handleExportData}>
                <IconDownload size={13} />
                <span>Sao lưu file</span>
              </button>
              <button className="btn btn-sm btn-danger" disabled={isSyncing} onClick={handleImportData}>
                <IconUpload size={13} />
                <span>Khôi phục file</span>
              </button>
            </div>
          </div>
        </div>

        {/* Reset */}
        <div className="settings-section">
          <div className="settings-section-title">Đặt lại</div>
          <button
            className="btn btn-danger btn-sm"
            onClick={() => {
              if (window.confirm('Đặt lại tất cả cài đặt về mặc định?')) {
                updateSetting('annotationColor', '#b53324');
                updateSetting('fontFamily', 'Lora');
                updateSetting('fontSize', defaultFontSize());
                updateSetting('theme', 'light');
                updateSetting('lineHeight', 1.6);
                updateSetting('letterSpacing', 0.01);
                updateSetting('paddingX', 15);
                updateSetting('markdownEnabled', true);
              }
            }}
          >
            Đặt lại mặc định
          </button>
        </div>
      </div>
    </div>
  );
}

function getFontCSS(name) {
  const map = {
    'Lora': "'Lora', serif",
    'Times New Roman': "'Times New Roman', serif",
    'Google Sans': "'Google Sans', sans-serif",
  };
  return map[name] || "'Lora', serif";
}

function ColorPicker({ value, onChange, id }) {
  return (
    <div className="color-picker-wrap">
      <div
        className="color-swatch"
        style={{ background: value }}
        onClick={() => document.getElementById(id + '-input')?.click()}
        title="Chọn màu"
      />
      <span style={{ fontSize: 12, fontFamily: 'monospace', color: 'var(--text-muted)' }}>{value}</span>
      <input
        id={id + '-input'}
        type="color"
        value={value}
        onChange={e => onChange(e.target.value)}
        style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }}
      />
      <button
        className="btn btn-sm"
        onClick={() => document.getElementById(id + '-input')?.click()}
      >Chọn</button>
    </div>
  );
}
