// Holds who is logged in. The access token stays in memory; a reload gets a new one from the
// refresh cookie, so the user stays logged in without the token ever touching localStorage.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, refreshSession, setAccessToken, setAuthFailureHandler } from '../lib/api.js';

const SessionContext = createContext(null);

const GUEST = { status: 'guest', user: null, profile: null };

// Only students need their profile up front: studentType decides their menu
async function loadProfile(user) {
  if (user.role !== 'student') return null;
  try {
    const { profile } = await api.get('/users/me/profile');
    return profile;
  } catch {
    return null;
  }
}

export function SessionProvider({ children }) {
  const navigate = useNavigate();
  const [session, setSession] = useState({ status: 'loading', user: null, profile: null });

  const startSession = useCallback(async ({ accessToken, user }) => {
    setAccessToken(accessToken);
    const profile = await loadProfile(user);
    setSession({ status: 'authed', user, profile });
    return user;
  }, []);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setSession(GUEST);
  }, []);

  // On load, try the refresh cookie. refreshSession() shares one request, so StrictMode's double
  // effect does not rotate the token twice.
  useEffect(() => {
    let cancelled = false;
    refreshSession()
      .then((data) => !cancelled && startSession(data))
      .catch(() => !cancelled && setSession(GUEST));
    return () => {
      cancelled = true;
    };
  }, [startSession]);

  // Back/Forward can restore an older page from the browser's back-forward cache with its old
  // in-memory session, even after logout. Reload it so the session is checked again (T11).
  useEffect(() => {
    const onPageShow = (event) => event.persisted && window.location.reload();
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  // A refresh that fails mid-session ends it
  useEffect(() => {
    setAuthFailureHandler(() => {
      clearSession();
      navigate('/login', { replace: true });
    });
  }, [clearSession, navigate]);

  const login = useCallback(
    async (email, password) => startSession(await api.post('/auth/login', { email, password })),
    [startSession]
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // The session is dropped locally either way
    }
    clearSession();
    // replace, so Back does not return to the protected page
    navigate('/login', { replace: true });
  }, [clearSession, navigate]);

  const value = useMemo(
    () => ({
      ...session,
      studentType: session.profile?.studentType ?? null,
      isAdvisingStudent: session.user?.role === 'student' && session.profile?.studentType === 'advising',
      login,
      logout,
    }),
    [session, login, logout]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
