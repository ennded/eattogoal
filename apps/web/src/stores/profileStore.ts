import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface BodyDraft {
  age?: number;
  sex?: string;
  heightCm?: number;
  weightKg?: number;
}

export interface ActivityDraft {
  activityLevel?: string;
  workoutDaysPerWeek?: number;
}

export interface FoodHabitsDraft {
  dietType?: string;
  allergens?: string[];
  dislikes?: string[];
  foodStyle?: string;
  region?: string;
}

export interface BudgetDraft {
  weeklyBudgetInr?: number;
  householdSize?: number;
  treatMealsPerWeek?: number;
}

// No health-check draft — kept in component memory only, never persisted.

export interface ConsentsDraft {
  dataProcessing?: boolean;
}

interface ProfileStoreState {
  body: BodyDraft;
  activity: ActivityDraft;
  foodHabits: FoodHabitsDraft;
  budget: BudgetDraft;
  consents: ConsentsDraft;
  currentStep: number;
  eligible: boolean | null;
  setBody: (v: BodyDraft) => void;
  setActivity: (v: ActivityDraft) => void;
  setFoodHabits: (v: FoodHabitsDraft) => void;
  setBudget: (v: BudgetDraft) => void;
  setConsents: (v: ConsentsDraft) => void;
  setCurrentStep: (s: number) => void;
  setEligible: (e: boolean) => void;
  reset: () => void;
}

const initialState = {
  body: {},
  activity: {},
  foodHabits: {},
  budget: {},
  consents: {},
  currentStep: 0,
  eligible: null,
};

export const useProfileStore = create<ProfileStoreState>()(
  persist(
    (set) => ({
      ...initialState,
      setBody: (v) => set({ body: v }),
      setActivity: (v) => set({ activity: v }),
      setFoodHabits: (v) => set({ foodHabits: v }),
      setBudget: (v) => set({ budget: v }),
      setConsents: (v) => set({ consents: v }),
      setCurrentStep: (s) => set({ currentStep: s }),
      setEligible: (e) => set({ eligible: e }),
      reset: () => set(initialState),
    }),
    { name: 'eat2goal-about-you' },
  ),
);
