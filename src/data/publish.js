import { contentType } from './contentType.js';

export function publication(sutta, text) {
  const { id, title, subtitle = '' } = sutta;
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) {
    throw new Error('ID bài này không hợp lệ cho API.');
  }
  return { id, title, subtitle, type: contentType(sutta), text, format: 'plain' };
}

export async function checkPublication(id, signal) {
  const response = await fetch('/api/suttas/' + id, { signal, redirect: 'error' });
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error();
  if (response.status === 404) return null;
  const etag = response.headers.get('etag');
  if (!response.ok || !etag) throw new Error();
  const record = await response.json();
  if (record.id !== id) throw new Error();
  return { title: record.title, etag };
}

export async function publish({ id, title, subtitle, type, text, format }, key, current, account) {
  const headers = { 'Content-Type': 'application/json' };
  if (account) headers['X-Sutta-Account'] = account.id;
  else headers.Authorization = 'Bearer ' + key.trim();
  const body = { title, subtitle, type, text, format };
  if (current) headers['If-Match'] = current.etag;
  else body.id = id;
  const path = account
    ? '/api/me/publish' + (current ? '?id=' + encodeURIComponent(id) : '')
    : '/api/suttas' + (current ? '/' + id : '');
  const response = await fetch(path, {
    method: current ? 'PATCH' : 'POST', headers, body: JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => null);
  if (response.ok && result?.id === id) return;
  if (response.status === 401) throw new Error(account ? 'Vui lòng đăng nhập lại.' : 'Khóa API không đúng.');
  if ([409, 412].includes(response.status)) throw new Error('Bản công khai đã thay đổi. Đóng và mở lại để kiểm tra.');
  if (response.status === 503) throw new Error('Máy chủ chưa cấu hình khóa API hoặc kho lưu trữ chưa sẵn sàng.');
  throw new Error(result?.error || 'Không xác nhận được kết quả. Kiểm tra lại API.');
}
