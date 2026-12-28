import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api';

export interface User { id: string; email: string; name: string; role: 'admin' | 'analyst' | 'viewer' }
const Ctx = createContext<{ user: User | null; loading: boolean; refresh: () => Promise<void>; logout: () => Promise<void>; can: (min: 'analyst' | 'admin') => boolean }>({
  user: null, loading: true, refresh: async () => {}, logout: async () => {}, can: () => false,
});
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: User }>('/auth/me');
      setUser(r.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const h = () => setUser(null);
    window.addEventListener('umbra:unauthorized', h);
    return () => window.removeEventListener('umbra:unauthorized', h);
  }, [refresh]);
  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST', body: {} });
    setUser(null);
  }, []);
  const can = useCallback((min: 'analyst' | 'admin') => !!user && (min === 'analyst' ? user.role !== 'viewer' : user.role === 'admin'), [user]);
  return <Ctx.Provider value={{ user, loading, refresh, logout, can }}>{children}</Ctx.Provider>;
}
