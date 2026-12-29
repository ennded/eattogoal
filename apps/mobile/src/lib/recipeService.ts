import { Linking } from 'react-native';
import { recipeDetailResponseSchema, type CurrentPlanResponse, type MealType, type PlanMealResponse, type PlanResponse, type RecipeDetailResponse } from '@eat2goal/shared';
import { ApiError, NetworkError, apiRequest } from './api';
import { formatGrams } from './groceryService';

/**
 * GET /recipes/:id: an approved recipe, or a retired one that is in the user's own plan. Per single serving.
 * `sides`: "bhakri,dal" when the meal of the plan has sides. Then all numbers and allergens count them too.
 */
export function fetchRecipe(id: string, sides?: string): Promise<RecipeDetailResponse> {
  return apiRequest(`/recipes/${id}${sides ? `?sides=${encodeURIComponent(sides)}` : ''}`, recipeDetailResponseSchema);
}

/** The page the recipe comes from, in the browser. False: it could not be opened. */
export async function openSource(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

/** The meal of the plan that the recipe screen was opened from. Its portion and macros match the Plan card. */
export function findPlanMeal(
  plan: Pick<PlanResponse, 'days'> | null | undefined,
  date: string | undefined,
  slot: string | undefined,
  recipeId: string,
): { meal: PlanMealResponse; weekday: number } | null {
  const day = plan?.days.find((d) => d.date === date);
  const meal = day?.meals.find((m) => m.slot === (slot as MealType) && m.kind === 'recipe' && m.recipeId === recipeId);
  return day && meal ? { meal, weekday: day.weekday } : null;
}

/** The same, in everything the Plan tab shows: the draft, the approved plan next to it, and today's meals from before. */
export function findShownMeal(current: CurrentPlanResponse | null | undefined, date: string | undefined, slot: string | undefined, recipeId: string) {
  for (const days of [current?.pendingDraft?.days, current?.days, current?.today && [current.today]]) {
    const found = days && findPlanMeal({ days }, date, slot, recipeId);
    if (found) return found;
  }
  return null;
}

/** A raw weight: the Grocery kg rule, with one decimal under 10 g so a pinch of salt is not "0 g". */
export function ingredientAmount(grams: number): string {
  if (grams < 10) return `${grams.toLocaleString('en-IN', { maximumFractionDigits: 1 })} g`;
  return formatGrams(grams);
}

/** 25 -> "25 min", 90 -> "1 hr 30 min", 120 -> "2 hr". */
export function cookTimeText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

export interface RecipeProblem {
  title: string;
  message: string;
  offline: boolean;
  /** retry: try again. back: the recipe is gone, so only Back helps. */
  fix: 'retry' | 'back';
}

/** A clear message and next step for a recipe that did not load. */
export function describeRecipeError(err: unknown): RecipeProblem {
  if (err instanceof NetworkError) return { title: "Can't reach Eat2Goal", message: err.message, offline: true, fix: 'retry' };
  if (err instanceof ApiError && err.code === 'NOT_FOUND') {
    return {
      title: 'Recipe not found',
      message: 'This dish is no longer on our list. Go back to your plan and pick another meal.',
      offline: false,
      fix: 'back',
    };
  }
  return { title: "We couldn't load this recipe", message: 'Something went wrong on our side. Please try again.', offline: false, fix: 'retry' };
}
