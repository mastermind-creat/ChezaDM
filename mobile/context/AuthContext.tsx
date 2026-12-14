import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import type { User } from '@shared/types';
import * as auth from '../services/auth';
import { clearRoomCache } from '../services/roomCache';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string, name: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUserLocal: (patch: Partial<User>) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Restore session from SecureStore on mount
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

  async function login(username: string, password: string) {
    const result = await auth.login(username, password);
    setUser(result.user);
    setToken(result.token);
  }

  async function register(username: string, password: string, name: string) {
    const result = await auth.register(username, password, name);
    setUser(result.user);
    setToken(result.token);
  }

  async function logout() {
    clearRoomCache();
    if (token) await auth.logout(token);
    setUser(null);
    setToken(null);
  }

  async function updateUserLocal(patch: Partial<User>) {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      SecureStore.setItemAsync('chezadm_user', JSON.stringify(next)).catch(() => {});
      return next;
    });
  }

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, register, logout, updateUserLocal }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
