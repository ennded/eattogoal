import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { parseIngredient, parseServings, type AmountProblem, type FoodWeight } from '@eat2goal/shared';
import { readDataFile } from './checkRecipes.js';

/**
 * Preview of the home recipes in data/real-recipes.json (only the ones marked "Ready to use"): which are ready, which
 * need an answer, which foods we do not have, and which we may have already. It reads files only: no database, no
 * internet, and it saves nothing.
 *
 *   npm run import-real-recipes --workspace=@eat2goal/api
 *   npm run import-real-recipes --workspace=@eat2goal/api -- --grams   also the grams per person of each ready dish
 */
const USE_TAG = 'Ready to use';
/** A starting amount. The planner may change the portion. */
export const PIECES_PER_PERSON = { bhakri: 2, roti: 2, ball: 1, pesarattu: 3 };

export const realRecipeSchema = z.object({
  localName: z.string().min(1),
  englishName: z.string().min(1),
  state: z.string().min(1),
  region: z.string().min(1),
  sourceServings: z.string(),
  mainIngredients: z.array(z.string()),
  spices: z.array(z.string()),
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
  /** Portions that look too big or too small. Nothing is changed. */
  odd: string[];
}

/** Ginger and garlic are sometimes listed with the spices, but they decide if a dish is Jain-safe. */
const isRootSpice = (text: string) => /ginger|garlic/i.test(text) && !/dry ginger/i.test(text);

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

export function convertDish(recipe: RealRecipe, weights: readonly FoodWeight[], useSuggestions = false): ConvertedDish {
  const people = parseServings(recipe.sourceServings, PIECES_PER_PERSON);
  const grams = new Map<string, number>();
  const optional: ConvertedDish['optional'] = [];
  const problems: AmountProblem[] = [];
  if (people === null) problems.push({ text: `serves ${recipe.sourceServings}`, reason: 'number of people is not clear' });
  for (const text of [...recipe.mainIngredients, ...recipe.spices.filter(isRootSpice)]) {
    const parsed = parseIngredient(text, weights, useSuggestions);
    if (parsed.kind === 'optional') optional.push(parsed);
    else if (parsed.kind === 'problem') problems.push(parsed.problem);
    else grams.set(parsed.amount.food, (grams.get(parsed.amount.food) ?? 0) + parsed.amount.grams);
  }
  const ingredients = people === null ? [] : [...grams].map(([food, total]) => ({ food, rawGrams: Math.round((total / people) * 10) / 10 }));
  return { recipe, people, ingredients, optional, problems, odd: problems.length === 0 ? oddPortions(ingredients) : [] };
}

/** Words that say what is served with a dish, or nothing about it. */
const PLAIN_WORDS = new Set('with and the or ki ka ke er for roti poli chawal bhat rice dahi bhakri curry masala sabzi bhaji gravy jain mini moongphali style ghar chunks'.split(' '));
const SAME_WORD: Record<string, string> = { bhaat: 'bhat', bath: 'bhath', kakadi: 'kakdi', pohe: 'poha', chole: 'chana' };
/** The same dish, but one of the names has an extra word. */
const SAME_NAME: Record<string, string> = { kosambari: 'moong kosambari' };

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
  /** Foods we do not have, with the dishes that use them. */
  missingFoods: { food: string; dishes: string[]; fdcId?: number }[];
  duplicates: { dish: string; ours: string[] }[];
}

export function preview(recipes: RealRecipe[], weights: readonly (FoodWeight & { fdcId?: number })[], ourFoods: readonly string[], ourDishes: readonly string[]): Preview {
  const dishes = recipes.filter((r) => r.useTag === USE_TAG).map((r) => convertDish(r, weights));
  const missing = new Map<string, string[]>();
  for (const { recipe, ingredients, problems } of dishes) {
    for (const food of new Set([...ingredients.map((i) => i.food), ...problems.flatMap((p) => p.food ?? [])])) {
      if (!ourFoods.includes(food)) missing.set(food, [...(missing.get(food) ?? []), recipe.localName]);
    }
  }
  return {
    ready: dishes.filter((d) => d.problems.length === 0),
    needInput: dishes.filter((d) => d.problems.length > 0),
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

const problemText = (p: AmountProblem) => `"${p.text}" (${p.reason}${p.suggestion === undefined ? '' : `, suggestion ${Math.round(p.suggestion * 10) / 10} g each`})`;

async function main(): Promise<void> {
  const file = new URL('../../../../data/real-recipes.json', import.meta.url);
  const recipes = realRecipeSchema.array().parse(JSON.parse(await readFile(file, 'utf-8')));
  const { weights } = await readDataFile<{ weights: (FoodWeight & { fdcId?: number })[] }>('usdaWeights');
  const foods = await readDataFile<{ name: string }[]>('foods');
  const ours = await readDataFile<{ name: string; hidden?: boolean }[]>('recipes');
  const result = preview(recipes, weights, foods.map((f) => f.name), ours.map((r) => r.name));
  const hidden = new Set(ours.filter((r) => r.hidden).map((r) => r.name));
  const list = (title: string, lines: string[]) => console.log(`\n${title}: ${lines.length}\n${lines.map((l) => `  ${l}`).join('\n')}`);
  const grams = process.argv.includes('--grams');

  list('Ready', result.ready.map((d) => `${d.recipe.localName}${d.odd.length > 0 ? ` [odd portion: ${d.odd.join(', ')}]` : ''}${grams ? `: ${d.ingredients.map((i) => `${i.food} ${i.rawGrams}`).join(', ')}` : ''}`));
  list('Needs my input', result.needInput.map((d) => `${d.recipe.localName}: ${d.problems.map(problemText).join('; ')}`));
  list('Missing foods', result.missingFoods.map((f) => `${f.food}: ${f.dishes.length} ${f.dishes.length === 1 ? 'dish' : 'dishes'}, ${f.fdcId ? `USDA ${f.fdcId}` : 'no USDA match'}`));
  list('Duplicates', result.duplicates.map((d) => `${d.dish} = ${d.ours.map((name) => `${name}${hidden.has(name) ? ' [already hidden]' : ''}`).join('; ')}`));
  const withSuggestions = result.needInput.map((d) => convertDish(d.recipe, weights, true));
  list('Still open if every suggestion is accepted', withSuggestions.filter((d) => d.problems.length > 0).map((d) => `${d.recipe.localName}: ${d.problems.map(problemText).join('; ')}`));
  list('Odd portions if every suggestion is accepted', withSuggestions.filter((d) => d.odd.length > 0).map((d) => `${d.recipe.localName}: ${d.odd.join(', ')}`));
  console.log('\nNothing was saved.');
}

const isMainModule = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMainModule) {
  main().catch((error: unknown) => {
    console.error('Preview failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
