import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, setCsrfToken } from '../services/api';

const AuthContext = createContext(null);

export const ROLE_HOME_ROUTES = {
  ADMIN: '/admin',
  ISSUER: '/issuer',
  HOLDER: '/holder',
  VERIFIER: '/verifier',
};

export function formatRoleLabel(role, { titleCase = false } = {}) {
  const upper = String(role || '').toUpperCase();
  const label = upper === 'HOLDER' ? 'STUDENT' : upper;
  if (!titleCase) return label;
  return label ? label.charAt(0) + label.slice(1).toLowerCase() : '';
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [integrationMode, setIntegrationMode] = useState('real');
  const [authIntegrationMode, setAuthIntegrationMode] = useState('real');
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const res = await api.get('/auth/session');
      setUser(res.data.user);
      setCsrfToken(res.data.csrfToken);
      if (res.data.integrationMode) {
        setIntegrationMode(res.data.integrationMode);
      }
      if (res.data.authIntegrationMode) {
        setAuthIntegrationMode(res.data.authIntegrationMode);
      }
    } catch {
      setUser(null);
      setCsrfToken('');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
    api
      .get('/health')
      .then((res) => {
        if (res?.data?.integrationMode) {
          setIntegrationMode(res.data.integrationMode);
        }
      })
      .catch(() => {});
  }, [refreshSession]);

  const establishSession = useCallback((authData) => {
    setUser(authData.user);
    setCsrfToken(authData.csrfToken);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout', {});
    } catch {
      // Ignore logout network errors while clearing client state
    } finally {
      setUser(null);
      setCsrfToken('');
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        integrationMode,
        authIntegrationMode,
        isAuthenticated: Boolean(user),
        establishSession,
        refreshSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
