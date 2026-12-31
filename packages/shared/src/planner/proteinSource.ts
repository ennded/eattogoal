import type { FoodLookup, PlannerRecipe, ProteinSource } from './types.js';

// Keyword rules, checked in this order. "Chana dal" counts as chana, "soya chunks" as soya.
// The words are matched against the Food name (lower case).
const SOURCE_KEYWORDS: Array<[Exclude<ProteinSource, 'other'>, RegExp]> = [
  ['paneer', /paneer|cottage cheese/],
  ['soya', /soya|soy\b|soybean|tofu|nutrela/],
  ['egg', /\begg/],
  ['chana', /chana|chickpea|chole|besan|gram flour/],
  ['dal', /\bdal\b|dhal|lentil|moong|masoor|toor|tur\b|arhar|urad/],
  ['curd', /curd|dahi|yogurt|yoghurt/],
];

/** Which protein group a single food belongs to, from its name. */
export function proteinSourceOfFood(name: string): ProteinSource {
  const lower = name.toLowerCase();
  for (const [source, pattern] of SOURCE_KEYWORDS) {
    if (pattern.test(lower)) return source;
  }
  return 'other';
}

/**
 * The main protein source of a recipe: the ingredient that gives the most protein grams
 * (raw grams x protein per 100 g). Foods missing from the lookup are ignored.
 * A recipe with no known protein gives 'other'.
 */
export function mainProteinSource(recipe: PlannerRecipe, foods: FoodLookup): ProteinSource {
  let ofRecipe = knownSources.get(foods);
  if (!ofRecipe) knownSources.set(foods, (ofRecipe = new WeakMap()));
  let source = ofRecipe.get(recipe);
  if (!source) ofRecipe.set(recipe, (source = findMainSource(recipe, foods)));
  return source;
}

/** Asked for every dish of every day. Recipes and foods do not change after they are loaded. */
const knownSources = new WeakMap<FoodLookup, WeakMap<PlannerRecipe, ProteinSource>>();

function findMainSource(recipe: PlannerRecipe, foods: FoodLookup): ProteinSource {
  let best: ProteinSource = 'other';
  let bestGrams = 0;
  // The dish decides, not the rice or roti next to it.
  for (const ingredient of (recipe.plain ?? recipe).ingredients) {
    const food = foods[ingredient.foodId];
    if (!food) continue;
    const proteinGrams = (ingredient.rawGrams * food.proteinPer100g) / 100;
    if (proteinGrams > bestGrams) {
      bestGrams = proteinGrams;
      best = proteinSourceOfFood(food.name);
    }
  }
  return best;
}
