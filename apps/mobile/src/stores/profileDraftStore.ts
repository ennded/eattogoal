import { create } from 'zustand';
import type { Activity, Body, Budget, FoodHabits, GoalSelection } from '@eat2goal/shared';
import { useAuthStore } from './authStore';

interface Answers {
  /** The goals the server has. Only to show them again when the user goes back to Goals. */
  goals: GoalSelection | null;
  body: Partial<Body>;
  activity: Partial<Activity>;
  food: Partial<FoodHabits>;
  budget: Partial<Budget>;
  /** The last yes/no of the health check. Only to show it when the user goes back. */
  healthAnyApply: boolean | null;
  consentTicked: boolean;
}

interface ProfileDraftState extends Answers {
  setBody: (values: Partial<Body>) => void;
  setActivity: (values: Partial<Activity>) => void;
  setFood: (values: Partial<FoodHabits>) => void;
  setBudget: (values: Partial<Budget>) => void;
  setHealth: (anyApply: boolean) => void;
  setConsent: (ticked: boolean) => void;
  /** Fills what the user has not answered on this phone yet with what the server has saved. */
  fillFromServer: (saved: Pick<Answers, 'goals' | 'body' | 'activity' | 'food' | 'budget'>) => void;
  reset: () => void;
}

const EMPTY: Answers = { goals: null, body: {}, activity: {}, food: {}, budget: {}, healthAnyApply: null, consentTicked: false };

/** `typed` wins. Fields that are missing or undefined in it come from `saved`. */
function merge<T extends object>(saved: Partial<T>, typed: Partial<T>): Partial<T> {
  const answered = Object.entries(typed).filter(([, value]) => value !== undefined);
  return { ...saved, ...(Object.fromEntries(answered) as Partial<T>) };
}

// PRIVACY: answers (age, sex, height, weight, activity, food, budget, the health yes/no) live in memory only.
// This store deliberately has NO `persist` middleware, so nothing reaches AsyncStorage or SecureStore, and nothing
// here is ever logged. Each step is sent to the API as soon as it is finished; this copy only fills the screens
// when the user goes back. It belongs to one user: it is cleared when About you is finished, when the session
// ends, and when another user logs in.
export const useProfileDraftStore = create<ProfileDraftState>()((set) => ({
  ...EMPTY,
  setBody: (values) => set((s) => ({ body: { ...s.body, ...values } })),
  setActivity: (values) => set((s) => ({ activity: { ...s.activity, ...values } })),
  setFood: (values) => set((s) => ({ food: { ...s.food, ...values } })),
  setBudget: (values) => set((s) => ({ budget: { ...s.budget, ...values } })),
  setHealth: (healthAnyApply) => set({ healthAnyApply }),
  setConsent: (consentTicked) => set({ consentTicked }),
  fillFromServer: (saved) =>
    set((s) => ({
      goals: saved.goals,
      body: merge(saved.body, s.body),
      activity: merge(saved.activity, s.activity),
      food: merge(saved.food, s.food),
      budget: merge(saved.budget, s.budget),
    })),
  reset: () => set(EMPTY),
}));

useAuthStore.subscribe((state, previous) => {
  const otherUser = Boolean(previous.user && state.user && previous.user.id !== state.user.id);
  if (state.status === 'signedOut' || otherUser) useProfileDraftStore.getState().reset();
});
