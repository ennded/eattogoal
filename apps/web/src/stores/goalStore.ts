import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { MainGoalCard, AddOnCard } from '@eat2goal/shared';

interface GoalState {
  mainGoal: MainGoalCard | null;
  addOns: AddOnCard[];
  setGoals: (mainGoal: MainGoalCard, addOns: AddOnCard[]) => void;
  clearGoals: () => void;
}

export const useGoalStore = create<GoalState>()(
  persist(
    (set) => ({
      mainGoal: null,
      addOns: [],
      setGoals: (mainGoal, addOns) => set({ mainGoal, addOns }),
      clearGoals: () => set({ mainGoal: null, addOns: [] }),
    }),
    { name: 'eat2goal-goals' },
  ),
);
