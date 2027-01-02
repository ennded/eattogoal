import { type ReactNode, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { NotAdminPage } from '../pages/NotAdminPage';
import { useAuthStore } from '../stores/authStore';

interface ProtectedRouteProps {
  children: ReactNode;
  requireAdmin?: boolean;
}

export function ProtectedRoute({ children, requireAdmin = false }: ProtectedRouteProps) {
  const { accessToken, user, setAuth, clearAuth } = useAuthStore();
  const [loading, setLoading] = useState(accessToken === null);

  useEffect(() => {
    if (accessToken !== null) return;

    fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) throw new Error('No session');
        const data = (await res.json()) as {
          accessToken: string;
          user: { id: string; role: 'user' | 'admin'; phone?: string };
        };
        setAuth(data.accessToken, data.user);
      })
      .catch(() => clearAuth())
      .finally(() => setLoading(false));
  }, [accessToken, setAuth, clearAuth]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page">
        <span className="text-ink-soft text-sm">Loading…</span>
      </div>
    );
  }

  if (!accessToken) {
    return <Navigate to="/login" replace state={requireAdmin ? { toAdmin: true } : undefined} />;
  }

  if (requireAdmin && user?.role !== 'admin') {
    return user ? <NotAdminPage accountId={user.id} /> : <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
