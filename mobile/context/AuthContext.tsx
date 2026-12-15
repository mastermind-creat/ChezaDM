import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@shared/types';
import * as auth from '../services/auth';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  register: (username: string, password: string, name: string, email?: string) => Promise<void>;
  setSession: (user: User, token: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [storedToken, storedUser] = await Promise.all([
          auth.getStoredToken(),
          auth.getStoredUser(),
        ]);
        if (storedToken && storedUser) {
          setToken(storedToken);
          setUser(storedUser);
        }
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const setSession = useCallback(async (nextUser: User, nextToken: string) => {
    await auth.saveSession(nextUser, nextToken);
    setUser(nextUser);
    setToken(nextToken);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!token) return;
    const fresh = await auth.fetchMe(token);
    if (fresh) setUser(fresh);
  }, [token]);

  async function login(identifier: string, password: string) {
    const result = await auth.login(identifier, password);
    setUser(result.user);
    setToken(result.token);
  }

  async function register(username: string, password: string, name: string, email?: string) {
    const result = await auth.register(username, password, name, email);
    setUser(result.user);
    setToken(result.token);
  }

  async function logout() {
    if (token) await auth.logout(token);
    setUser(null);
    setToken(null);
  }

  return (
    <AuthContext.Provider
      value={{ user, token, isLoading, login, register, setSession, refreshUser, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
