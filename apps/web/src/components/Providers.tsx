'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiFetch, getStoredAuth, setStoredAuth, type AuthSessionUser } from '@/lib/api';

interface AuthContextValue {
  user: AuthSessionUser | null;
  loading: boolean;
  mfaRequired: boolean;
  setSession: (data: {
    accessToken: string;
    refreshToken: string;
    user: AuthSessionUser;
    mfaRequired?: boolean;
  } | null) => void;
  logout: () => Promise<void>;
  markMfaVerified: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, staleTime: 5000 },
        },
      })
  );
  const [user, setUser] = useState<AuthSessionUser | null>(null);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const stored = getStoredAuth();
    if (stored) {
      setUser(stored.user);
      setMfaRequired(Boolean(stored.mfaRequired));
    }
    setLoading(false);
  }, []);

  const setSession = (
    data: { accessToken: string; refreshToken: string; user: AuthSessionUser; mfaRequired?: boolean } | null
  ) => {
    setStoredAuth(data);
    setUser(data?.user ?? null);
    setMfaRequired(Boolean(data?.mfaRequired));
    queryClient.clear();
  };

  const markMfaVerified = () => {
    const stored = getStoredAuth();
    if (stored) {
      setStoredAuth({ ...stored, mfaRequired: false });
    }
    setMfaRequired(false);
  };

  const logout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout error if token already expired
    }
    setSession(null);
  };

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ user, loading, mfaRequired, setSession, logout, markMfaVerified }}>
        {children}
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within Providers');
  return ctx;
}
