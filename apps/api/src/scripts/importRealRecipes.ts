import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { DRINK_TAG, jainExclusionFor, parseIngredient, parseServings, type AmountProblem, type FoodNutritionSource, type FoodWeight, type MainSideId, type RecipeSeasoning } from '@eat2goal/shared';
import { readDataFile } from './checkRecipes.js';
import { dishSafety, fileAllergens, readSeasonings, type DishSafety } from './realRecipeSafety.js';
import { SIDE_BREADS, mealTypesFor, regionsFor, sideFor } from './realRecipeSides.js';

/**
 * Preview of the home recipes in data/real-recipes.json (only the ones marked "Ready to use" or "Only if the user picks it"): which are ready, which
 * wait for data or an answer, which foods we do not have, and which we may have already. It uses files only: no database, no
 * internet. It saves nothing, unless `--write` is added.
 *
 *   npm run import-real-recipes --workspace=@eat2goal/api
 *   npm run import-real-recipes --workspace=@eat2goal/api -- --grams   also the grams per person, allergens and Jain
 *   npm run import-real-recipes --workspace=@eat2goal/api -- --write   writes the ready dishes to data/realRecipes.json, and
 *                                                                     links our versions of the same dish in data/recipes.json
 */
const USE_TAG = 'Ready to use';
/** These dishes are planned only for a user who picked this food in "Foods I want". */
const PICK_TAG = 'Only if the user picks it';
export const PICKED_FOOD: Record<string, string> = {
  'Masala Oats': 'Oats', 'Oats Chilla': 'Oats', 'Overnight Oats': 'Oats', 'Homemade Muesli': 'Oats',
  'Avocado Toast': 'Avocado', 'Avocado Paratha': 'Avocado', 'Quinoa Upma': 'Quinoa', 'Tofu Bhurji': 'Tofu', 'Peanut Butter Banana Smoothie': 'Peanut Butter',
};
/** A starting amount. The planner may change the portion. */
export const PIECES_PER_PERSON = { bhakri: 2, roti: 2, ball: 1, pesarattu: 3, toast: 2 };
/** Decided by the owner: too many unclear or hard-to-buy items. */
export const LEFT_OUT = ['Avial', 'Labra', 'Machha Mahura', 'Sarson ka Saag', 'Poita Bhat with Aloo Pitika'];

export const realRecipeSchema = z.object({
  localName: z.string().min(1),
  englishName: z.string().min(1),
  state: z.string().min(1),
  region: z.string().min(1),
  meals: z.array(z.string()).min(1),
  sourceServings: z.string(),
  mainIngredients: z.array(z.string()),
  spices: z.array(z.string()),
  diet: z.enum(['veg', 'egg', 'non-veg']),
  allergyWords: z.array(z.string()),
  useTag: z.string(),
  sourceName: z.string().min(1),
  sourceUrl: z.url(),
});
export type RealRecipe = z.infer<typeof realRecipeSchema>;

export interface ConvertedDish {
  recipe: RealRecipe;
  /** null: the source does not say it in a way we can use. */
  people: number | null;
  /** Raw grams for one person. */
  ingredients: { food: string; rawGrams: number }[];
  /** Not in the numbers. Counted for allergens and Jain later. */
  optional: { text: string; food?: string }[];
  problems: AmountProblem[];
  /** Weights that are kitchen estimates. */
  estimates: string[];
  /** Portions that look too big or too small. Nothing is changed. */
  odd: string[];
}

/** Ginger, garlic or onion is sometimes listed with the spices, but it decides if a dish is Jain-safe. */
const isRootSpice = (text: string) => jainExclusionFor(text) !== null;

const FATS = /\b(oil|ghee|butter|cream)\b/i;
const GRAINS_AND_PULSES = /rice|poha|flour|dal\b|moong|masoor|urad|chana|chickpeas|rajma|chawli|bajra$|peas$|soya/i;
const MEAT_AND_FISH = /chicken|fish|rohu|surmai/i;
const NOT_DRY = /sprouts|green peas/i;

function oddPortions(ingredients: ConvertedDish['ingredients']): string[] {
  const sum = (match: RegExp, except?: RegExp) => ingredients.filter((i) => match.test(i.food) && !except?.test(i.food)).reduce((total, i) => total + i.rawGrams, 0);
  const odd: string[] = [];
  const over = (what: string, grams: number, limit: number) => {
    if (grams > limit) odd.push(`${Math.round(grams)} g ${what}`);
  };
  over('oil or ghee', sum(FATS, /coconut milk/i), 15);
  over('dry grain and dal', sum(GRAINS_AND_PULSES, NOT_DRY), 100);
  over('chicken or fish', sum(MEAT_AND_FISH), 200);
  over('potato', sum(/^potato$/i), 200);
  over('tomato', sum(/^tomato$/i), 200);
  const total = ingredients.reduce((all, i) => all + i.rawGrams, 0);
  over('in total', total, 500);
  if (total < 40) odd.push(`only ${Math.round(total)} g in total`);
  return odd;
}

export function convertDish(recipe: RealRecipe, weights: readonly FoodWeight[]): ConvertedDish {
  const people = parseServings(recipe.sourceServings, PIECES_PER_PERSON);
  const grams = new Map<string, number>();
  const optional: ConvertedDish['optional'] = [];
  const problems: AmountProblem[] = [];
  const estimates = new Set<string>();
  if (people === null) problems.push({ text: `serves ${recipe.sourceServings}`, reason: 'number of people is not clear' });
  for (const text of [...recipe.mainIngredients, ...recipe.spices.filter(isRootSpice)]) {
    const parsed = parseIngredient(text, weights);
    if (parsed.kind === 'optional') optional.push(parsed);
    else if (parsed.kind === 'problem') problems.push(parsed.problem);
    else if (parsed.kind === 'amount') {
      for (const { food, grams: more, estimate } of parsed.amounts) {
        grams.set(food, (grams.get(food) ?? 0) + more);
        if (estimate) estimates.add(estimate);
      }
    }
  }
  const ingredients = people === null ? [] : [...grams].map(([food, total]) => ({ food, rawGrams: Math.round((total / people) * 10) / 10 }));
  return { recipe, people, ingredients, optional, problems, estimates: [...estimates], odd: problems.length === 0 ? oddPortions(ingredients) : [] };
}

/** Words that say what is served with a dish, or nothing about it. */
const PLAIN_WORDS = new Set('with and the or ki ka ke er for roti poli chawal bhat rice dahi bhakri curry masala sabzi bhaji gravy jain mini moongphali style ghar chunks'.split(' '));
const SAME_WORD: Record<string, string> = { bhaat: 'bhat', bath: 'bhath', kakadi: 'kakdi', pohe: 'poha', chole: 'chana' };
/** The same dish, but one of the names has an extra word. */
const SAME_NAME: Record<string, string> = { kosambari: 'moong kosambari', 'masala oats': 'savoury oats' };

/** "Palak Paneer with Roti (Spinach...)" is palak, paneer. */
function keyWords(name: string): Set<string> {
  const plain = name.replace(/\([^)]*\)/g, ' ').toLowerCase().trim();
  const words = (SAME_NAME[plain] ?? plain).split(/[^a-z]+/).filter(Boolean).map((w) => SAME_WORD[w] ?? w);
  const key = words.filter((w) => !PLAIN_WORDS.has(w));
  return new Set(key.length > 0 ? key : words);
}

/** Our dishes with the same key words in the name. Dishes with an extra main food (soya, tofu) are other dishes. */
export function findDuplicates(name: string, ourNames: readonly string[]): string[] {
  const wanted = keyWords(name);
  return ourNames.filter((ours) => {
    const key = keyWords(ours);
    return key.size === wanted.size && [...wanted].every((word) => key.has(word));
  });
}

export interface Preview {
  ready: ConvertedDish[];
  needInput: ConvertedDish[];
  /** A food in the dish has no nutrition data yet. */
  waiting: ConvertedDish[];
  /** Foods we do not have, with the dishes that use them. */
  missingFoods: { food: string; dishes: string[]; fdcId?: number }[];
  duplicates: { dish: string; ours: string[] }[];
}

export function preview(recipes: RealRecipe[], weights: readonly (FoodWeight & { fdcId?: number })[], ourFoods: readonly string[], ourDishes: readonly string[]): Preview {
  const dishes = recipes.filter((r) => [USE_TAG, PICK_TAG].includes(r.useTag) && !LEFT_OUT.includes(r.localName)).map((r) => convertDish(r, weights));
  const missing = new Map<string, string[]>();
  for (const { recipe, ingredients, problems } of dishes) {
    for (const food of new Set([...ingredients.map((i) => i.food), ...problems.flatMap((p) => p.food ?? [])])) {
      if (!ourFoods.includes(food)) missing.set(food, [...(missing.get(food) ?? []), recipe.localName]);
    }
  }
  return {
    ready: dishes.filter((d) => d.problems.length === 0),
    needInput: dishes.filter((d) => d.problems.some((p) => !p.waiting)),
    waiting: dishes.filter((d) => d.problems.length > 0 && d.problems.every((p) => p.waiting)),
    missingFoods: [...missing]
      .map(([food, names]) => {
        const fdcId = weights.find((w) => w.food === food && w.fdcId)?.fdcId;
        return { food, dishes: names, ...(fdcId ? { fdcId } : {}) };
      })
      .sort((a, b) => b.dishes.length - a.dishes.length || a.food.localeCompare(b.food)),
    duplicates: dishes.flatMap(({ recipe }) => {
      const ours = findDuplicates(recipe.localName, ourDishes);
      return ours.length > 0 ? [{ dish: recipe.localName, ours }] : [];
    }),
  };
}

export interface RealRecipeRow {
  name: string;
  /** 0 grams: optional. It counts for allergies, diet and "I avoid", and it is not in the numbers. */
  ingredients: { foodName: string; rawGrams: number }[];
  mealTypes: string[];
  regions: string[];
  styles: string[];
  tags: string[];
  servingMeasure: { portionMeasureName: string; quantity: number };
  seasonings: RecipeSeasoning[];
  mainSide?: MainSideId;
  sameDish?: string;
  source: { name: string; url: string };
  optionalItems?: string[];
  plainOil?: boolean;
  onlyIfPicked?: string;
}

/** "cream 2-3 tbsp (optional)" is "Cream": the amount in the source is for the whole pot. */
const optionalName = (text: string) => {
  const name = text.replace(/\([^)]*\)/g, ' ').replace(/ to garnish\s*$/i, '').replace(/\s\d.*$/, '').trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
};
const wordKey = (name: string) => name.toLowerCase().replace(/\([^)]*\)/g, ' ').trim().replace(/[^a-z]+/g, '-');

function pickedFood({ localName }: RealRecipe): string {
  const food = PICKED_FOOD[localName];
  if (!food) throw new Error(`${localName}: say in PICKED_FOOD which food the user has to pick`);
  return food;
}

/** A ready dish as a row for the database, with its side, its source and what is optional. `ourFoods`: names of the Food table. */
export function toRow(dish: ConvertedDish, ourVersions: readonly string[], ourFoods: ReadonlySet<string>): RealRecipeRow {
  const { recipe, ingredients, optional } = dish;
  const mainSide = sideFor(recipe);
  const isDrinkName = /\bsmoothie\b/i.test(recipe.localName);
  const used = new Set(ingredients.map((i) => i.food));
  const maybe = [...new Set(optional.flatMap((o) => (o.food && ourFoods.has(o.food) && !used.has(o.food) ? [o.food] : [])))];
  const known = readSeasonings(recipe.spices);
  // Optional masala, such as sesame powder, may be in the dish.
  const extra = readSeasonings(optional.filter((o) => !o.food || !ourFoods.has(o.food)).map((o) => o.text)).filter((s) => !known.some((k) => k.id === s.id)).map((s) => ({ ...s, sure: false }));
  return {
    name: `${recipe.localName.replace(/\s*\([^)]*\)/g, '')} (${recipe.englishName})`,
    ingredients: [...ingredients.map((i) => ({ foodName: i.food, rawGrams: i.rawGrams })), ...maybe.map((foodName) => ({ foodName, rawGrams: 0 }))],
    mealTypes: mealTypesFor(recipe),
    regions: regionsFor(recipe),
    styles: ['home'],
    tags: ['home recipe', ...(isDrinkName ? [DRINK_TAG] : [])],
    servingMeasure: /\broti$/i.test(recipe.localName) ? { portionMeasureName: '1 roti', quantity: PIECES_PER_PERSON.roti } : { portionMeasureName: isDrinkName ? '1 glass' : mainSide ? '1 bowl' : '1 plate', quantity: 1 },
    seasonings: [...known, ...extra],
    ...(mainSide ? { mainSide } : {}),
    ...(ourVersions.length > 0 ? { sameDish: wordKey(recipe.localName) } : {}),
    source: { name: recipe.sourceName, url: recipe.sourceUrl },
    ...(optional.length > 0 ? { optionalItems: optional.map((o) => optionalName(o.text)) } : {}),
    ...(recipe.mainIngredients.some((text) => /mustard oil preferred/i.test(text)) && !used.has('Mustard Oil') ? { plainOil: true } : {}),
    ...(recipe.useTag === PICK_TAG ? { onlyIfPicked: pickedFood(recipe) } : {}),
  };
}

/** data/recipes.json as text with the links to the home recipes added, so its layout stays as it is. */
export function linkSameDish(text: string, links: ReadonlyMap<string, string>): string {
  let result = text;
  const nextLine = `${text.includes('\r\n') ? '\r\n' : '\n'}    `;
  for (const [name, key] of links) {
    const start = `"name": ${JSON.stringify(name)},`;
    if (result.split(start).length !== 2) throw new Error(`${name}: not found once in recipes.json`);
    if (!result.includes(`${start}${nextLine}"sameDish"`)) result = result.replace(start, () => `${start}${nextLine}"sameDish": ${JSON.stringify(key)},`);
  }
  return result;
}

const problemText = (p: AmountProblem) => `"${p.text}" (${p.reason})`;

async function main(): Promise<void> {
  const file = new URL('../../../../data/real-recipes.json', import.meta.url);
  const recipes = realRecipeSchema.array().parse(JSON.parse(await readFile(file, 'utf-8')));
  const { weights } = await readDataFile<{ weights: (FoodWeight & { fdcId?: number })[] }>('usdaWeights');
  const foods = await readDataFile<FoodNutritionSource[]>('foods');
  const ours = await readDataFile<{ name: string; hidden?: boolean }[]>('recipes');
  const result = preview(recipes, weights, foods.map((f) => f.name), ours.map((r) => r.name));
  const hidden = new Set(ours.filter((r) => r.hidden).map((r) => r.name));
  const list = (title: string, lines: string[]) => console.log(`\n${title}: ${lines.length}\n${lines.map((l) => `  ${l}`).join('\n')}`);
  const grams = process.argv.includes('--grams');
  const foodsByName = Object.fromEntries(foods.map((f) => [f.name, f]));
  const safety = new Map<ConvertedDish, DishSafety>(result.ready.map((d) => [d, dishSafety(d, foodsByName)]));
  const safetyText = (s: DishSafety) => `${s.dietType}, allergens: ${s.allergens.join(', ') || 'none'}, ${s.notJain.length === 0 ? 'Jain-safe' : `not Jain (${s.notJain.join(', ')})`}`;

  list('Ready', result.ready.map((d) => `${d.recipe.localName}${d.odd.length > 0 ? ` [odd portion: ${d.odd.join(', ')}]` : ''}${grams ? `: ${d.ingredients.map((i) => `${i.food} ${i.rawGrams}`).join(', ')} | ${safetyText(safety.get(d)!)}` : ''}`));
  list('Waiting for data', result.waiting.map((d) => `${d.recipe.localName}: ${d.problems.map(problemText).join('; ')}`));
  list('Needs my input', result.needInput.map((d) => `${d.recipe.localName}: ${d.problems.map(problemText).join('; ')}`));
  list('Missing foods', result.missingFoods.map((f) => `${f.food}: ${f.dishes.length} ${f.dishes.length === 1 ? 'dish' : 'dishes'}, ${f.fdcId ? `USDA ${f.fdcId}` : 'no USDA match'}`));
  list('Duplicates', result.duplicates.map((d) => `${d.dish} = ${d.ours.map((name) => `${name}${hidden.has(name) ? ' [already hidden]' : ''}`).join('; ')}`));
  list('Estimated weights for a dietitian to check', [...new Set(result.ready.flatMap((d) => d.estimates))].sort());
  list(
    'Allergens that differ from the file (ours are used)',
    [...safety].flatMap(([dish, { allergens }]) => {
      const file = fileAllergens(dish.recipe.allergyWords);
      const more = allergens.filter((a) => !file.includes(a));
      const less = file.filter((a) => !allergens.includes(a));
      return more.length + less.length === 0 ? [] : [`${dish.recipe.localName}:${more.map((a) => ` +${a}`).join('')}${less.map((a) => ` -${a}`).join('')}`];
    }),
  );
  const DIET = { veg: ['vegan', 'veg'], egg: ['egg'], 'non-veg': ['nonveg'] };
  list('Diet that differs from the file', [...safety].filter(([d, s]) => !DIET[d.recipe.diet].includes(s.dietType)).map(([d, s]) => `${d.recipe.localName}: ${s.dietType}, the file says ${d.recipe.diet}`));
  if (!process.argv.includes('--write')) {
    console.log('\nNothing was saved.');
    return;
  }
  const versions = new Map(result.duplicates.map((d) => [d.dish, d.ours]));
  const rows = result.ready.filter((d) => !SIDE_BREADS.includes(d.recipe.localName)).map((d) => toRow(d, versions.get(d.recipe.localName) ?? [], new Set(foods.map((f) => f.name))));
  const links = new Map(rows.length > 0 ? result.duplicates.flatMap((d) => d.ours.map((name) => [name, wordKey(d.dish)] as const)) : []);
  const ourFile = new URL('../../data/recipes.json', import.meta.url);
  const linked = linkSameDish(await readFile(ourFile, 'utf-8'), links);
  await writeFile(new URL('../../data/realRecipes.json', import.meta.url), `[\n${rows.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n]\n`);
  await writeFile(ourFile, linked);
  console.log(`\nSaved ${rows.length} dishes in data/realRecipes.json, and linked ${links.size} of our dishes in data/recipes.json.`);
}

const isMainModule = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMainModule) {
  main().catch((error: unknown) => {
    console.error('Preview failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
