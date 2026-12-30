import type { AddOnCard, MainGoalCard } from '../goals/schema.js';
import { CHECK_PLAN_FAT_PERCENT_RANGE } from '../nutrition/constants.js';
import { regionChoiceSchema, type MealType, type Region, type RecipeStyle } from '../schemas/enums.js';
import { mainProteinSource } from './proteinSource.js';
import type { FoodLookup, PlannerRecipe, ProteinSource } from './types.js';

/**
 * All the numbers that steer the score, in one place, so they are easy to tune.
 * Points add up: a higher total means a better pick for this slot.
 */
export const SCORE_WEIGHTS = {
  /** Points for each gram of protein per 100 kcal, by main goal. */
  proteinPer100Kcal: { lose: 3, gain: 2.5, build_muscle: 4, eat_healthy: 2 } satisfies Record<MainGoalCard, number>,
  /** The "More protein" add-on lifts the protein weight to at least this. */
  proteinPer100KcalMoreProteinAddOn: 4,
  /** Fat: points for each percent of the calories from fat above the healthy range (30%). */
  fatOverPerPercent: -0.4,
  /** The fat penalty never goes below this. */
  fatOverCap: -10,
  /** The user liked this recipe. */
  liked: 15,
  /** Pantry: points for one ingredient the user has. Grows with the stock, up to `pantryFullStockGrams`. */
  pantryPerItemMax: 3,
  pantryFullStockGrams: 500,
  /** Pantry points never go above this in total. */
  pantryCap: 9,
  /** Cost per serving is below the average for this slot. */
  cheaperThanAverage: 2,
  /** "Make a cheaper plan": points for a dish that costs nothing, down to minus this for one that costs double the average. */
  lowCost: 40,
  /** A home recipe or a fruit dish, only while a week inside the budget is looked for (`preferRecipeIds`). As much as a like. */
  preferred: 15,
  /** Recipe style matches the user's food style. */
  styleMatch: 3,
  /** Recipe region matches the region the user picked (one of `regionChoiceSchema`). */
  regionMatch: 10,
  /** The same for a region saved before, which cannot be picked any more (such as Pan-Indian). */
  regionMatchOlder: 3,
  /** Eaten in the last 7 days (day 0 to 7). */
  eatenLast7Days: -12,
  /** Eaten 8 to 14 days ago. */
  eatenLast14Days: -5,
  /** Another meal today already has the same main protein source (not applied to 'other'). */
  sameProteinSourceToday: -6,
  /** The user skipped this recipe, or swapped it away, before. */
  skippedBefore: -20,
  /** For each earlier day this week with the same main protein source (not applied to 'other'). */
  sameProteinSourceThisWeekEach: -1.5,
  /** The week penalty never goes below this in total. */
  sameProteinSourceThisWeekCap: -6,
} as const;

export interface PantryStock {
  foodId: string;
  stockGrams: number;
}

export interface MealEaten {
  recipeId: string;
  /** How many days ago it was eaten (0 = today). */
  daysAgo: number;
}

/** What the scorer knows about the user and the day. Plain data, no database. */
export interface ScoreContext {
  slot: MealType;
  mainGoal: MainGoalCard;
  addOns: AddOnCard[];
  foodStyle?: RecipeStyle;
  region?: Region;
  likedRecipeIds: string[];
  /** Recipes the user skipped or swapped away before. */
  skippedRecipeIds: string[];
  /** Optional: what is in the pantry. No pantry means no pantry points. */
  pantry?: PantryStock[];
  /** Average costPerServing of the recipes that can fill this slot (see `averageCostPerServing`). */
  slotAverageCost?: number;
  /** "Make a cheaper plan": the average cost per kcal of the recipes for this slot. Turns on the low-cost points. */
  lowCostAverage?: number;
  /** Recipes that get the `preferred` points. */
  preferRecipeIds?: string[];
  /** What was eaten in the last 14 days. */
  recentMeals: MealEaten[];
  /** Main protein sources already used by the other meals of today. */
  proteinSourcesToday: ProteinSource[];
  /** Main protein sources of the meals on earlier days of this week (one entry per meal). Used to rotate sources. */
  proteinSourcesThisWeek?: ProteinSource[];
  /** Needed to find the main protein source. */
  foods: FoodLookup;
}

export interface ScoreReason {
  factor:
    | 'protein'
    | 'fat'
    | 'liked'
    | 'pantry'
    | 'cheap'
    | 'low_cost'
    | 'preferred'
    | 'style'
    | 'region'
    | 'eaten_7_days'
    | 'eaten_14_days'
    | 'same_protein_today'
    | 'same_protein_week'
    | 'skipped';
  points: number;
  note: string;
}

export interface ScoreResult {
  score: number;
  reasons: ScoreReason[];
}

/** Average costPerServing of a list of recipes (0 for an empty list). */
export function averageCostPerServing(recipes: PlannerRecipe[]): number {
  if (recipes.length === 0) return 0;
  return recipes.reduce((sum, r) => sum + r.costPerServing, 0) / recipes.length;
}

/** Average cost per kcal of a list of recipes (0 for an empty list). */
export function averageCostPerKcal(recipes: PlannerRecipe[]): number {
  const priced = recipes.filter((r) => r.nutrition.kcal > 0);
  if (priced.length === 0) return 0;
  return priced.reduce((sum, r) => sum + r.costPerServing / r.nutrition.kcal, 0) / priced.length;
}

/** Grams of protein per 100 kcal for one serving (0 when the recipe has no calories). */
export function proteinPer100Kcal(recipe: PlannerRecipe): number {
  return recipe.nutrition.kcal > 0 ? (recipe.nutrition.protein / recipe.nutrition.kcal) * 100 : 0;
}

function proteinWeight(context: ScoreContext): number {
  const byGoal = SCORE_WEIGHTS.proteinPer100Kcal[context.mainGoal];
  return context.addOns.includes('more_protein') ? Math.max(byGoal, SCORE_WEIGHTS.proteinPer100KcalMoreProteinAddOn) : byGoal;
}

/** Scores one recipe for one slot. Higher is better. Same input always gives the same answer. */
export function scoreRecipe(recipe: PlannerRecipe, context: ScoreContext): ScoreResult {
  const reasons: ScoreReason[] = [];
  const add = (factor: ScoreReason['factor'], points: number, note: string) => {
    if (points !== 0) reasons.push({ factor, points, note });
  };

  // Protein density
  const density = proteinPer100Kcal(recipe);
  add('protein', density * proteinWeight(context), `${density.toFixed(1)} g protein per 100 kcal`);

  // Fat above the healthy range
  const fatPercent = recipe.nutrition.kcal > 0 ? ((recipe.nutrition.fat * 9) / recipe.nutrition.kcal) * 100 : 0;
  const fatOver = Math.max(0, fatPercent - CHECK_PLAN_FAT_PERCENT_RANGE.max * 100);
  add('fat', Math.max(SCORE_WEIGHTS.fatOverCap, fatOver * SCORE_WEIGHTS.fatOverPerPercent) || 0, `${Math.round(fatPercent)}% of calories from fat`);

  // Liked
  if (context.likedRecipeIds.includes(recipe.id)) add('liked', SCORE_WEIGHTS.liked, 'you liked this');

  // Pantry
  if (context.pantry && context.pantry.length > 0) {
    let pantryPoints = 0;
    let matched = 0;
    for (const ingredient of recipe.ingredients) {
      const item = context.pantry.find((p) => p.foodId === ingredient.foodId);
      if (!item || item.stockGrams <= 0) continue;
      matched += 1;
      pantryPoints += SCORE_WEIGHTS.pantryPerItemMax * Math.min(1, item.stockGrams / SCORE_WEIGHTS.pantryFullStockGrams);
    }
    add('pantry', Math.min(pantryPoints, SCORE_WEIGHTS.pantryCap), `${matched} pantry item(s) used`);
  }

  // Cost
  if (context.slotAverageCost !== undefined && context.slotAverageCost > 0 && recipe.costPerServing < context.slotAverageCost) {
    add('cheap', SCORE_WEIGHTS.cheaperThanAverage, 'cheaper than the average for this slot');
  }

  // Cheaper plan: cost per kcal, because portions are fitted to the calories of the slot
  if (context.lowCostAverage !== undefined && context.lowCostAverage > 0 && recipe.nutrition.kcal > 0) {
    const relative = recipe.costPerServing / recipe.nutrition.kcal / context.lowCostAverage;
    add('low_cost', SCORE_WEIGHTS.lowCost * Math.max(-1, 1 - relative), 'cost compared with the average for this slot');
  }

  if (context.preferRecipeIds?.includes(recipe.id)) add('preferred', SCORE_WEIGHTS.preferred, 'home recipe or fruit, kept in a week inside the budget');

  // Style and region
  if (context.foodStyle && recipe.styles.includes(context.foodStyle)) add('style', SCORE_WEIGHTS.styleMatch, `style: ${context.foodStyle}`);
  if (context.region && recipe.regions.includes(context.region)) add('region', regionChoiceSchema.safeParse(context.region).success ? SCORE_WEIGHTS.regionMatch : SCORE_WEIGHTS.regionMatchOlder, `region: ${context.region}`);

  // Eaten recently: only the most recent time counts
  const lastEaten = context.recentMeals.filter((m) => m.recipeId === recipe.id).reduce<number | null>((min, m) => (min === null ? m.daysAgo : Math.min(min, m.daysAgo)), null);
  if (lastEaten !== null) {
    if (lastEaten <= 7) add('eaten_7_days', SCORE_WEIGHTS.eatenLast7Days, `eaten ${lastEaten} day(s) ago`);
    else if (lastEaten <= 14) add('eaten_14_days', SCORE_WEIGHTS.eatenLast14Days, `eaten ${lastEaten} days ago`);
  }

  // Same main protein source already today ('other' is a catch-all, so it is not counted as "the same")
  const source = mainProteinSource(recipe, context.foods);
  if (source !== 'other' && context.proteinSourcesToday.includes(source)) {
    add('same_protein_today', SCORE_WEIGHTS.sameProteinSourceToday, `${source} is already used today`);
  }

  // Same main protein source on earlier days this week: rotate the sources
  if (source !== 'other' && context.proteinSourcesThisWeek) {
    const uses = context.proteinSourcesThisWeek.filter((s) => s === source).length;
    const points = Math.max(SCORE_WEIGHTS.sameProteinSourceThisWeekCap, uses * SCORE_WEIGHTS.sameProteinSourceThisWeekEach);
    add('same_protein_week', points, `${source} was used ${uses} time(s) earlier this week`);
  }

  // Skipped or swapped away before
  if (context.skippedRecipeIds.includes(recipe.id)) add('skipped', SCORE_WEIGHTS.skippedBefore, 'skipped or swapped away before');

  return { score: reasons.reduce((sum, r) => sum + r.points, 0), reasons };
}
