import { useCallback, useEffect, useRef, useState } from 'react';
import { accountRequest } from '../data/accountApi';

// Only remember guest mode. Account data always waits for server verification.
const guestKey = 'sutta-confirmed-guest';

function initialSession() {
  try {
    if (localStorage.getItem(guestKey) === '1' && !new URLSearchParams(location.search).has('login')) {
      return { enabled: false, account: null };
    }
  } catch { /* Storage can be disabled. */ }
  return null;
}

function rememberGuest(guest) {
  try {
    if (guest) localStorage.setItem(guestKey, '1');
    else localStorage.removeItem(guestKey);
  } catch { /* Fall back to checking the session on the next visit. */ }
}

export function useGoogleAccount() {
  const [session, setSession] = useState(initialSession);
  const [notice, setNotice] = useState(() =>
    new URLSearchParams(window.location.search).get('login') === 'failed'
      ? 'Đăng nhập Google chưa hoàn tất. Vui lòng thử lại.' : '');
  const requestId = useRef(0);
  const invalidate = useCallback(() => { ++requestId.current; }, []);

  const checkSession = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const next = await accountRequest('/api/auth/session');
      if (id !== requestId.current) return;
      rememberGuest(!next.account);
      setSession(current =>
        current?.account?.id === next.account?.id && current?.account?.email === next.account?.email &&
        current?.enabled === next.enabled ? current : next
      );
    } catch {
      if (id === requestId.current) setSession(current => current ?? { enabled: false, account: null });
    }
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('login')) {
      url.searchParams.delete('login');
      window.history.replaceState(null, '', url);
    }
    const onVisible = () => {
      if (!document.hidden) void checkSession();
    };
    const initial = setTimeout(checkSession, 0);
    const onPageShow = event => {
      if (event.persisted) onVisible();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      clearTimeout(initial);
      invalidate();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [checkSession, invalidate]);

  const signIn = useCallback(() => {
    invalidate();
    rememberGuest(false);
    const query = new URLSearchParams({ from: window.location.hash });
    window.location.assign('/api/auth/google?' + query);
  }, [invalidate]);

  const signOut = useCallback(async () => {
    if (!session?.account) return;
    try {
      const next = await accountRequest('/api/auth/logout', { account: session.account, method: 'POST' });
      ++requestId.current;
      rememberGuest(true);
      setNotice('');
      window.history.replaceState(null, '', '#/settings');
      setSession(next);
    } catch (error) {
      setNotice(error.message);
      if (error.status === 401) void checkSession();
    }
  }, [session, checkSession]);

  return { session, notice, signIn, signOut, checkSession };
}
