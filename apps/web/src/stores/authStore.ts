import { create } from 'zustand';

export interface AuthUser {
  id: string;
  role: 'user' | 'admin';
  phone?: string;
  googleId?: string;
}

interface AuthState {
  accessToken: string | null;
  user: AuthUser | null;
  setAuth: (accessToken: string, user: AuthUser) => void;
  clearAuth: () => void;
}

// Access token is intentionally NOT persisted. On reload the app calls
// /api/v1/auth/refresh using the httpOnly cookie to get a fresh token.
export const useAuthStore = create<AuthState>()((set) => ({
  accessToken: null,
  user: null,
  setAuth: (accessToken, user) => set({ accessToken, user }),
  clearAuth: () => set({ accessToken: null, user: null }),
}));
