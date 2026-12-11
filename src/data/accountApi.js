export async function accountRequest(path, { account, method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(path, {
    method, cache: 'no-store', signal: AbortSignal.timeout(method === 'PUT' ? 45000 : 12000),
    headers: {
      ...headers,
      ...(account ? { 'X-Sutta-Account': account.id } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 304) return null;
  const isJson = response.headers.get('Content-Type')?.includes('application/json');
  if (!isJson && path === '/api/auth/session') return { enabled: false, account: null };
  const data = isJson ? await response.json().catch(() => null) : null;
  if (!response.ok || !data) {
    const error = new Error(data?.error || 'Máy chủ Sutta trả về phản hồi không hợp lệ.');
    error.status = response.status;
    error.requestId = response.headers.get('X-Sutta-Request-Id');
    throw error;
  }
  return data;
}
