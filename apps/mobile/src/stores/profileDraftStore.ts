import { create } from 'zustand';
import type { Activity, Body, Budget, FoodHabits } from '@eat2goal/shared';
import { useAuthStore } from './authStore';

interface ProfileDraftState {
  body: Partial<Body>;
  activity: Partial<Activity>;
  food: Partial<FoodHabits>;
  budget: Partial<Budget>;
  setBody: (values: Partial<Body>) => void;
  setActivity: (values: Partial<Activity>) => void;
  setFood: (values: Partial<FoodHabits>) => void;
  setBudget: (values: Partial<Budget>) => void;
  reset: () => void;
}

// PRIVACY: answers (age, sex, height, weight, activity, food, budget) live in memory only.
// This store deliberately has NO `persist` middleware, so nothing reaches AsyncStorage or SecureStore.
// Each step is sent to the API as soon as it is finished; this copy only fills the screens when the
// user goes back, and it is cleared when the session ends.
// The health check answers are NOT kept here at all: they stay in that screen's own state and are gone when it closes.
export const useProfileDraftStore = create<ProfileDraftState>()((set) => ({
  body: {},
  activity: {},
  food: {},
  budget: {},
  setBody: (values) => set((s) => ({ body: { ...s.body, ...values } })),
  setActivity: (values) => set((s) => ({ activity: { ...s.activity, ...values } })),
  setFood: (values) => set((s) => ({ food: { ...s.food, ...values } })),
  setBudget: (values) => set((s) => ({ budget: { ...s.budget, ...values } })),
  reset: () => set({ body: {}, activity: {}, food: {}, budget: {} }),
}));

// Log out, or a session that ends by itself: forget the answers.
useAuthStore.subscribe((state) => {
  if (state.status === 'signedOut') useProfileDraftStore.getState().reset();
});
