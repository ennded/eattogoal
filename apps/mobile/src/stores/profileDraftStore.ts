import { create } from 'zustand';
import type { Activity, Body } from '@eat2goal/shared';
import { useAuthStore } from './authStore';

interface ProfileDraftState {
  body: Partial<Body>;
  activity: Partial<Activity>;
  setBody: (values: Partial<Body>) => void;
  setActivity: (values: Partial<Activity>) => void;
  reset: () => void;
}

// PRIVACY: health answers (age, sex, height, weight, activity) live in memory only.
// This store deliberately has NO `persist` middleware, so nothing reaches AsyncStorage or SecureStore.
// Each step is sent to the API as soon as it is finished; this copy only fills the screens when the
// user goes back, and it is cleared when the session ends.
export const useProfileDraftStore = create<ProfileDraftState>()((set) => ({
  body: {},
  activity: {},
  setBody: (values) => set((s) => ({ body: { ...s.body, ...values } })),
  setActivity: (values) => set((s) => ({ activity: { ...s.activity, ...values } })),
  reset: () => set({ body: {}, activity: {} }),
}));

// Log out, or a session that ends by itself: forget the answers.
useAuthStore.subscribe((state) => {
  if (state.status === 'signedOut') useProfileDraftStore.getState().reset();
});
