import { create } from 'zustand';
import type { User } from '@eat2goal/shared';

/**
 * loading        - app just started, silent refresh not finished (native splash stays up)
 * signedOut      - no valid session
 * signedIn       - access token in memory
 * bootstrapError - could not reach the API at startup; the saved session is NOT lost (retry)
 */
export type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'bootstrapError';

interface AuthState {
  status: AuthStatus;
  /** In memory only. Never persisted. */
  accessToken: string | null;
  /** In memory only. */
  user: User | null;
  setSession: (accessToken: string, user: User) => void;
  setStatus: (status: AuthStatus) => void;
  clearSession: () => void;
}

// The refresh token is NOT in this store: it lives in expo-secure-store (see lib/secureStore.ts).
export const useAuthStore = create<AuthState>()((set) => ({
  status: 'loading',
  accessToken: null,
  user: null,
  setSession: (accessToken, user) => set({ status: 'signedIn', accessToken, user }),
  setStatus: (status) => set({ status }),
  clearSession: () => set({ status: 'signedOut', accessToken: null, user: null }),
}));
