'use client';

import { createContext, useCallback, useContext, useMemo } from 'react';
import { apiFetch } from '@/lib/apiClient';

const AuthContext = createContext(null);

/** `user` comes from the server layout (already verified), so there is no loading flash. */
export default function AuthProvider({ user, children }) {
  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', skipRefresh: true });
    } finally {
      // Intentional full-page load: it clears all signed-in client state (router.push would not).
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/login');
    }
  }, []);

  const value = useMemo(() => ({ user, logout }), [user, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
