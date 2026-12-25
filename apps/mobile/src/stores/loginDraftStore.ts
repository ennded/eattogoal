import { create } from 'zustand';
import { useAuthStore } from './authStore';

interface LoginDraftState {
  /** The 10 digits typed on the login screen. In memory only, so going back and forward keeps them. */
  digits: string;
  setDigits: (digits: string) => void;
}

export const useLoginDraftStore = create<LoginDraftState>()((set) => ({
  digits: '',
  setDigits: (digits) => set({ digits }),
}));

// Logged in: the number is not needed any more.
useAuthStore.subscribe((state) => {
  if (state.status === 'signedIn' && useLoginDraftStore.getState().digits) useLoginDraftStore.getState().setDigits('');
});
