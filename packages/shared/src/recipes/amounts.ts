/**
 * Turns the amounts of a home recipe ("onion 1 medium", "oil 2-3 tbsp") into raw grams. The weights come from a table.
 * An amount that is not in the table is never guessed: it comes back as a problem for a person to answer.
 */
export interface FoodWeight {
  /** The name of the food in our Food table. */
  food: string;
  /** How recipes write it, in lower case. */
  names: string[];
  /** Grams in one cup, tbsp, tsp, piece, small, medium, large, clove... */
  grams: Record<string, number>;
  /** Accepted kitchen estimates, not from a source. Used when `grams` has no weight, and always reported. */
  estimates?: Record<string, number>;
  /** The weight is shared equally by these foods, for a paste or a mix. Missing: all of it is `food`. */
  splitInto?: string[];
  /** Decided: this is left out of the dish. */
  leaveOut?: boolean;
  /** We have no nutrition for this food yet, for the reason given here. Dishes with it wait. */
  waiting?: string;
  /** Use this size, whatever size the recipe says. */
  alwaysSize?: string;
}

export interface IngredientAmount {
  food: string;
  /** For the whole recipe. */
  grams: number;
  /** The weight is a kitchen estimate, such as "1 inch = 6 g". */
  estimate?: string;
}

export interface AmountProblem {
  /** The ingredient as the recipe has it. */
  text: string;
  /** The food, when the table knows it. */
  food?: string;
  unit?: string;
  reason: string;
  /** The food has no nutrition data yet. */
  waiting?: boolean;
}

export type ParsedIngredient =
  /** More than one for a paste or a mix. */
  | { kind: 'amount'; amounts: IngredientAmount[] }
  | { kind: 'leftOut'; text: string }
  /** Not in the numbers. `food` is missing when the table does not know it. */
  | { kind: 'optional'; text: string; food?: string }
  | { kind: 'problem'; problem: AmountProblem };

const ML_PER_CUP = 236.6;
const TBSP_PER_CUP = 16;
const TSP_PER_TBSP = 3;
const SIZES = ['small', 'medium', 'large'];

/** "3-4" is 3.5: the middle of a range. */
export function middle(low: number, high?: number): number {
  return high === undefined ? low : (low + high) / 2;
}

const UNIT_NAMES: Record<string, string> = {
  cups: 'cup',
  'cup heaped': 'cup',
  cloves: 'clove',
  florets: 'floret',
  sprigs: 'sprig',
  stalks: 'stalk',
  slice: 'piece',
  slices: 'piece',
  '': 'piece',
};

/** The grams of one unit, or undefined when the table has no weight for it. Spoons and cups follow from each other. */
function gramsPerUnit(table: Record<string, number>, unit: string): number | undefined {
  if (unit === 'g') return 1;
  if (unit === 'kg') return 1000;
  if (table[unit] !== undefined) return table[unit];
  const { cup, tbsp, tsp } = table;
  const spoon = tbsp ?? (cup !== undefined ? cup / TBSP_PER_CUP : tsp !== undefined ? tsp * TSP_PER_TBSP : undefined);
  if (unit === 'tbsp') return spoon;
  if (unit === 'tsp') return spoon === undefined ? undefined : spoon / TSP_PER_TBSP;
  const wholeCup = cup ?? (spoon === undefined ? undefined : spoon * TBSP_PER_CUP);
  if (unit === 'cup') return wholeCup;
  if (unit === 'ml') return wholeCup === undefined ? undefined : wholeCup / ML_PER_CUP;
  if (unit === 'piece') return table.medium; // "onion 1": no size is given
  const range = unit.split('-');
  if (range.length === 2 && range.every((size) => SIZES.includes(size) && table[size] !== undefined)) return middle(table[range[0]!]!, table[range[1]!]!);
  return undefined;
}

interface Option {
  name: string;
  amount?: string;
}

const isFat = (name: string) => /\b(oil|ghee|butter)\b/.test(name);

/** "oil or ghee 2 tbsp" is oil, so the dish has no milk. For any other choice, the first one named. */
function choose(options: Option[]): Option {
  const chosen = (options.every((o) => isFat(o.name)) ? options.find((o) => /\boil\b/.test(o.name)) : undefined) ?? options[0]!;
  // "oil or ghee 2 tbsp": the amount is only written once
  return { name: chosen.name, amount: chosen.amount ?? options.slice(options.indexOf(chosen)).find((o) => o.amount)?.amount };
}

export function parseIngredient(text: string, weights: readonly FoodWeight[]): ParsedIngredient {
  const lower = text.toLowerCase().trim();
  const inBrackets = /\((\d+(?:\.\d+)?) g\)/.exec(lower)?.[1];
  const plain = lower.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const options = plain.split(/, | or /).map((part): Option => {
    const match = /^(.*?) (\d.*)$/.exec(part.trim());
    return match ? { name: match[1]!, amount: match[2]! } : { name: part.trim() };
  });
  const chosen = choose(options);
  const size = /^(small|medium|large) /.exec(chosen.name)?.[1];
  let name = size ? chosen.name.slice(size.length + 1) : chosen.name;
  if (/\boil\b/.test(name) && /any oil works|other oil/.test(lower)) name = 'oil';
  const weight = weights.find((w) => w.names.includes(name));

  if (/\(optional\)/.test(lower) || / to garnish$/.test(plain)) {
    const garnish = weight ?? weights.find((w) => w.names.includes(name.replace(/ to garnish$/, '')));
    return { kind: 'optional', text, ...(garnish ? { food: garnish.food } : {}) };
  }
  const problem = (reason: string, unit?: string, waiting?: boolean): ParsedIngredient => ({
    kind: 'problem',
    problem: { text, reason, ...(weight ? { food: weight.food } : {}), ...(unit ? { unit } : {}), ...(waiting ? { waiting } : {}) },
  });
  if (!weight) return problem('food is not in the weight table');
  if (weight.leaveOut) return { kind: 'leftOut', text };
  if (weight.waiting) return problem(weight.waiting, undefined, true);
  const foods = weight.splitInto ?? [weight.food];
  const result = (total: number, estimate?: string): ParsedIngredient => ({
    kind: 'amount',
    amounts: foods.map((food) => ({ food, grams: total / foods.length, ...(estimate ? { estimate } : {}) })),
  });
  if (inBrackets) return result(Number(inBrackets));
  if (!chosen.amount) return problem('no amount');

  let grams = 0;
  let estimate: string | undefined;
  for (const part of chosen.amount.split(' + ')) {
    const match = /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?(?: (.*))?$/.exec(part.trim());
    if (!match) return problem('amount is not clear');
    const written = match[3] ?? '';
    let unit = UNIT_NAMES[written] ?? written;
    if (unit === 'piece' && size) unit = size;
    if (weight.alwaysSize && (unit === 'piece' || unit.split('-').every((u) => SIZES.includes(u)))) unit = weight.alwaysSize;
    let each = gramsPerUnit(weight.grams, unit);
    if (each === undefined && weight.estimates) {
      each = gramsPerUnit(weight.estimates, unit);
      if (each !== undefined) estimate = `1 ${unit} ${name} = ${Math.round(each * 10) / 10} g`;
    }
    if (each === undefined) return problem(`no weight for "${unit}"`, unit);
    grams += middle(Number(match[1]), match[2] === undefined ? undefined : Number(match[2])) * each;
  }
  return result(grams, estimate);
}

/**
 * How many people a recipe serves. "4-5" is 4.5. "14 pesarattu" needs to know how many pieces one person eats.
 * null: not known.
 */
export function parseServings(text: string, piecesPerPerson: Record<string, number>): number | null {
  const match = /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?(?: (.*))?$/.exec(text.toLowerCase().trim());
  if (!match) return null;
  const count = middle(Number(match[1]), match[2] === undefined ? undefined : Number(match[2]));
  if (count <= 0) return null;
  if (!match[3]) return count;
  const each = Object.entries(piecesPerPerson).find(([piece]) => match[3]!.includes(piece))?.[1];
  return each ? count / each : null;
}
