import { goalSelectionSchema, type AddOnCard, type MainGoalCard } from '@eat2goal/shared';

// The same rules as the web GoalsPage, kept as pure functions so they are easy to test.

export type AnyGoalCard = MainGoalCard | AddOnCard;

export const MAX_GOALS = 3;
export const MAIN_GOALS: readonly MainGoalCard[] = ['lose', 'gain', 'build_muscle', 'eat_healthy'];

export interface GoalPicks {
  mainGoal: MainGoalCard | null;
  addOns: AddOnCard[];
}

export function isMainGoal(id: AnyGoalCard): id is MainGoalCard {
  return (MAIN_GOALS as readonly string[]).includes(id);
}

export function countPicks(picks: GoalPicks): number {
  return (picks.mainGoal ? 1 : 0) + picks.addOns.length;
}

/** Lose and Gain pull in opposite directions (mockup 02b). */
export function oppositeOf(goal: MainGoalCard): MainGoalCard | null {
  if (goal === 'lose') return 'gain';
  if (goal === 'gain') return 'lose';
  return null;
}

/** True when this main-goal card is blocked by the main goal that is already picked. */
export function isBlockedByOpposite(id: AnyGoalCard, picks: GoalPicks): boolean {
  return picks.mainGoal !== null && isMainGoal(id) && oppositeOf(picks.mainGoal) === id;
}

export interface ToggleResult {
  picks: GoalPicks;
  /** Set when the tap was refused. */
  error?: string;
}

export const MAX_GOALS_MESSAGE = `You can pick at most ${MAX_GOALS} goals`;

export function toggleGoal(picks: GoalPicks, id: AnyGoalCard): ToggleResult {
  const selected = isMainGoal(id) ? picks.mainGoal === id : picks.addOns.includes(id);

  if (selected) {
    return {
      picks: isMainGoal(id)
        ? { mainGoal: null, addOns: picks.addOns }
        : { mainGoal: picks.mainGoal, addOns: picks.addOns.filter((a) => a !== id) },
    };
  }

  if (isBlockedByOpposite(id, picks)) return { picks }; // disabled card: nothing happens

  if (isMainGoal(id)) {
    // A new main goal replaces the old one (same as the web).
    if (picks.mainGoal === null && countPicks(picks) >= MAX_GOALS) {
      return { picks, error: MAX_GOALS_MESSAGE };
    }
    return { picks: { mainGoal: id, addOns: picks.addOns } };
  }

  if (countPicks(picks) >= MAX_GOALS) return { picks, error: MAX_GOALS_MESSAGE };
  return { picks: { mainGoal: picks.mainGoal, addOns: [...picks.addOns, id] } };
}

/** The body for PUT /profile/goals, or null when the picks are not valid yet (no main goal). */
export function toSelection(picks: GoalPicks) {
  if (!picks.mainGoal) return null;
  const parsed = goalSelectionSchema.safeParse({ mainGoal: picks.mainGoal, addOns: picks.addOns });
  return parsed.success ? parsed.data : null;
}
