import {
  allergensFromName,
  computeRecipeNutrition,
  isJainExcludedFood,
  jainExclusionFor,
  mixesCurdAndPulse,
  SEASONINGS_WITH_ONION_OR_GARLIC,
  type Allergen,
  type DietType,
  type FoodNutritionSource,
  type RecipeSeasoning,
  type SeasoningId,
} from '@eat2goal/shared';

/** How the recipes write the masala that can hide an allergen. */
const SEASONING_WORDS: Record<SeasoningId, RegExp> = {
  mustard_seeds: /\bmustard\b|\brai\b|\bmohri\b/i,
  hing: /\bhing\b|asafoetida/i,
  sesame_seeds: /\bsesame\b|\btil\b/i,
  sambar_powder: /sambh?ar (powder|masala)/i,
  chaat_masala: /cha+t masala/i,
  goda_masala: /goda masala/i,
  panch_phoron: /panch ?ph?oron/i,
  bisi_bele_bath_powder: /bisi bele bath (powder|masala)/i,
  jeeravan_masala: /jeeravan/i,
  kashmiri_masala: /kashmiri masala|\bver masala\b/i,
};

/** The masala from the spice list. "Optional" and "garam or goda masala" are not sure, which still counts as an allergen. */
export function readSeasonings(spices: readonly string[]): RecipeSeasoning[] {
  return (Object.keys(SEASONING_WORDS) as SeasoningId[]).flatMap((id) => {
    const found = spices.filter((text) => SEASONING_WORDS[id].test(text));
    return found.length === 0 ? [] : [{ id, sure: found.some((text) => !/\boptional\b| or /i.test(text)) }];
  });
}

export interface DishSafety {
  dietType: DietType;
  allergens: Allergen[];
  /** Why the dish is not Jain-safe. Empty: it is. */
  notJain: string[];
}

interface Dish {
  recipe: { spices: readonly string[] };
  ingredients: { food: string; rawGrams: number }[];
  optional: { text: string; food?: string }[];
}

/**
 * Diet, allergens and Jain from OUR foods and rules, never from the words in the file. Optional food counts too, because
 * the recipe screen shows it. Throws when a food is not in the Food table: then nothing can be promised.
 */
export function dishSafety({ recipe, ingredients, optional }: Dish, foods: Record<string, FoodNutritionSource>): DishSafety {
  const known = optional.flatMap((o) => (o.food && foods[o.food] ? [o.food] : []));
  const names = [...ingredients.map((i) => i.food), ...known];
  const seasonings = readSeasonings(recipe.spices);
  const computed = computeRecipeNutrition({ ingredients: names.map((foodId) => ({ foodId, rawGrams: 0 })), seasonings }, foods);
  // Words with no food behind them: every spice, and optional food that we do not have.
  const words = [...recipe.spices, ...optional.filter((o) => !o.food || !foods[o.food]).map((o) => o.text)];
  const used = names.map((name) => foods[name]!);
  const notJain = [
    ...used.filter((f) => !f.jainSafe || isJainExcludedFood(f.name)).map((f) => f.name),
    ...words.flatMap((text) => jainExclusionFor(text) ?? []),
    ...seasonings.filter((s) => SEASONINGS_WITH_ONION_OR_GARLIC.includes(s.id)).map((s) => s.id.replaceAll('_', ' ')),
    ...(mixesCurdAndPulse(used) ? ['curd with dal, besan or soya'] : []),
  ];
  return {
    dietType: computed.dietType,
    allergens: [...new Set([...computed.allergens, ...words.flatMap(allergensFromName)])].sort(),
    notJain: [...new Set(notJain.map((reason) => reason.charAt(0).toUpperCase() + reason.slice(1)))],
  };
}

const FILE_WORDS: Record<string, Allergen> = { hing: 'gluten', 'tree nuts': 'tree_nut' };
/** The words in the file as our allergens. Only to compare with ours. */
export const fileAllergens = (words: readonly string[]): Allergen[] => [...new Set(words.map((w) => FILE_WORDS[w] ?? (w as Allergen)))];
