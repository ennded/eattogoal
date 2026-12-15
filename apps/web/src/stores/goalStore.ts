import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { MainGoalCard, AddOnCard } from '@eat2goal/shared';

interface GoalState {
  mainGoal: MainGoalCard | null;
  addOns: AddOnCard[];
  targetWeightKg: number | null;
  targetDate: string | null;
  setGoals: (mainGoal: MainGoalCard, addOns: AddOnCard[]) => void;
  setCustomGoal: (
    mainGoal: MainGoalCard,
    addOns: AddOnCard[],
    targetWeightKg?: number,
    targetDate?: string,
  ) => void;
  clearGoals: () => void;
}

export const useGoalStore = create<GoalState>()(
  persist(
    (set) => ({
      mainGoal: null,
      addOns: [],
      targetWeightKg: null,
      targetDate: null,
      setGoals: (mainGoal, addOns) => set({ mainGoal, addOns }),
      setCustomGoal: (mainGoal, addOns, targetWeightKg, targetDate) =>
        set({
          mainGoal,
          addOns,
          targetWeightKg: targetWeightKg ?? null,
          targetDate: targetDate ?? null,
        }),
      clearGoals: () =>
        set({ mainGoal: null, addOns: [], targetWeightKg: null, targetDate: null }),
    }),
    { name: 'eat2goal-goals' },
  ),
);
