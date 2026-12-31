import type { Allergen } from '../schemas/enums.js';
import { SEASONING_ALLERGENS, type RecipeSeasonings } from '../schemas/seasonings.js';

interface NameRule {
  allergen: Allergen;
  match: RegExp;
  /** Taken out of the name first: "peanut butter" is not milk, "buckwheat" is not wheat. */
  ignore?: RegExp;
}

/** Safety net: a food with one of these names has the allergen, even when nobody ticked it on the food. */
const NAME_RULES: readonly NameRule[] = [
  { allergen: 'mustard', match: /mustard|\bsarson\b/ },
  { allergen: 'soy', match: /\bsoya?\b|soya?beans?|\btofu\b|\bnutrela\b/ },
  { allergen: 'peanut', match: /peanut|groundnut/ },
  { allergen: 'sesame', match: /sesame|\btil\b|gingelly/ },
  { allergen: 'egg', match: /\beggs?\b/ },
  {
    allergen: 'milk',
    match: /\bmilk\b|\bcurd\b|\bdahi\b|yogh?urt|\bpaneer\b|\bghee\b|\bbutter\b|buttermilk|\bcheese\b|\bkhoa\b|\bmawa\b|\bcream\b|\bmalai\b|\bmakk?han\b|\blassi\b|\bchaas\b|\btaak\b|\brabdi\b|\bchh?ena\b|\bwhey\b/,
    ignore: /(coconut|soya?|almond|cashew|rice|oat|peanut|cocoa) (milk|butter|cream)|cream of (tartar|rice|wheat)|butter beans?/g,
  },
  // Coconut and nutmeg are not tree nuts. Charoli is from the cashew family.
  { allergen: 'tree_nut', match: /\bcashews?\b|\bkaju\b|\balmonds?\b|\bbadam\b|\bwalnuts?\b|\bakhrot\b|\bpistachios?\b|\bpista\b|\bhazelnuts?\b|\bpecans?\b|\bmacadamias?\b|\bbrazil nuts?\b|\bpine nuts?\b|\bchilgoza\b|\bcharoli\b|\bchironji\b|\bmixed nuts\b|\bdry fruits?\b/ },
  {
    allergen: 'fish',
    match: /\bfish\b|\bmach?hh?li\b|\bmaachh?\b|\brohu\b|\bk?catla\b|\bkatla\b|\bhilsa\b|\bilish\b|\bpomfret\b|\bpaplet\b|\bsurmai\b|\bmackerel\b|\bbangda\b|\brawas\b|\bsalmon\b|\btuna\b|\bsardines?\b|\bmathi\b|\banchov(y|ies)\b|\bnethili\b|\bbombil\b|\bbombay duck\b|\bbasa\b|\btilapia\b|\bcarp\b|\bcod\b|\btrout\b|\bbhetki\b|\bbarramundi\b|\bseer\b/,
    ignore: /(cray|cuttle|shell|jelly) fish/g,
  },
  {
    allergen: 'shellfish',
    match: /shell ?fish|\bprawns?\b|\bshrimps?\b|\bjhinga\b|\bkolambi\b|\bchingri\b|\bcrabs?\b|\bkekda\b|\blobsters?\b|\bcray ?fish\b|\bclams?\b|\btisrya\b|\bmussels?\b|\boysters?\b|\bscallops?\b|\bsquids?\b|\bcalamari\b|\bcuttle ?fish\b|\boctopus\b/,
    ignore: /oyster mushrooms?/g,
  },
  { allergen: 'gluten', match: /wheat|\batta\b|\bmaida\b|\brava\b|\bsuji\b|semolina|\boats?\b|barley|\bhing\b|asafoetida/, ignore: /buckwheat|oat milk/g },
];

/** The allergens that a food name gives away. */
export function allergensFromName(foodName: string): Allergen[] {
  const name = foodName.toLowerCase();
  return NAME_RULES.filter((rule) => rule.match.test(rule.ignore ? name.replace(rule.ignore, '') : name)).map((rule) => rule.allergen);
}

/**
 * The allergens of one food: the ticked ones and those its name gives away. Oats count as gluten, because they are almost
 * always milled with wheat, unless the food is marked as certified gluten-free. That mark works for oats only: it can
 * never make atta or rava safe.
 */
export function foodAllergens(food: { name: string; allergens: readonly Allergen[]; certifiedGlutenFree?: boolean }): Allergen[] {
  const all = [...new Set([...food.allergens, ...allergensFromName(food.name)])];
  const onlyOats = /\boats?\b/i.test(food.name) && !allergensFromName(food.name.replace(/\boats?\b/gi, '')).includes('gluten');
  return food.certifiedGlutenFree && onlyOats ? all.filter((a) => a !== 'gluten') : all;
}

/** Every allergen that masala and tempering can hide. */
export const HIDDEN_ALLERGENS: readonly Allergen[] = [...new Set(Object.values(SEASONING_ALLERGENS).flat())].sort();

const sorted = (allergens: Iterable<Allergen>) => [...new Set(allergens)].sort();

/**
 * The allergens from masala and tempering. `contains`: the dish has them. `mayContain`: nobody is sure, or nobody has
 * recorded the masala (null). The planner must treat both the same.
 */
export function seasoningAllergens(seasonings: RecipeSeasonings): { contains: Allergen[]; mayContain: Allergen[] } {
  if (seasonings === null) return { contains: [], mayContain: [...HIDDEN_ALLERGENS] };
  const of = (sure: boolean) => sorted(seasonings.filter((s) => s.sure === sure).flatMap((s) => SEASONING_ALLERGENS[s.id]));
  const contains = of(true);
  return { contains, mayContain: of(false).filter((a) => !contains.includes(a)) };
}
