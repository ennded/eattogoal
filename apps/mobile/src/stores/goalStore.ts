import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { AddOnCard, MainGoalCard } from '@eat2goal/shared';

interface GoalState {
  mainGoal: MainGoalCard | null;
  addOns: AddOnCard[];
  setPicks: (mainGoal: MainGoalCard | null, addOns: AddOnCard[]) => void;
  clearGoals: () => void;
}

// Goal picks are not secret, so AsyncStorage is fine here (tokens stay in SecureStore).
// They are saved on the phone so the picks survive the login steps and an app restart,
// until the server has them.
export const useGoalStore = create<GoalState>()(
  persist(
    (set) => ({
      mainGoal: null,
      addOns: [],
      setPicks: (mainGoal, addOns) => set({ mainGoal, addOns }),
      clearGoals: () => set({ mainGoal: null, addOns: [] }),
    }),
    {
      name: 'eat2goal-goals',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ mainGoal: state.mainGoal, addOns: state.addOns }),
    },
  ),
);
