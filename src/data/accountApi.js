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
  const isJson = response.headers.get('Content-Type')?.includes('application/json');
  if (!isJson && path === '/api/auth/session') return { enabled: false, account: null };
  const data = isJson ? await response.json() : {};
  if (!response.ok || !isJson) {
    const error = new Error(data.error || 'Không kết nối được với máy chủ Sutta.');
    error.status = response.status;
    throw error;
  }
  return data;
}
