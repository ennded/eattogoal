import {
  GRAMS_PER_EGG,
  gramsPerMl,
  isJainExcludedFood,
  mlToGrams,
  type Allergen,
  type FoodCategory,
  type UserDietType,
} from '@eat2goal/shared';
import type { PreviewChoice, PreviewLine } from '../../models/Instamart.js';
import type { InstamartProduct, InstamartVariation } from './types.js';

export interface MatchFood {
  foodId: string;
  /** The name to search for and to compare products with. */
  name: string;
  /** The name on the preview, when it is not `name`. It is never searched. */
  displayName?: string;
  /** Other names (Dahi for Curd). Accepted in product names, and searched when the name finds nothing. */
  localNames: string[];
  category: FoodCategory;
  /** Raw grams still to buy. */
  toBuyGrams: number;
  /** Grams in 1 ml, to compare packs sold by volume. */
  densityGPerMl?: number;
  /** Estimated grams of one piece or one bunch, for packs sold that way. */
  gramsPerPiece?: number;
  gramsPerBunch?: number;
}

export interface MatchUser {
  dietType: UserDietType | undefined;
  allergens: Allergen[];
}

/** Most packs of one product in one choice. */
export const MAX_PACKS = 6;
/** Covering choices within this much of the smallest covering amount compete on price. */
const PRICE_WINDOW = 0.15;
/** A choice that buys more than this much extra is used only when nothing better exists. */
const MAX_EXTRA = 0.5;
/** A choice this much short may be used (as "please check") when nothing covers the need without too much extra. */
const MAX_SHORT = 0.1;

/** A small variety (baby banana, small cauliflower) is taken as this part of a normal piece. An estimate. */
const SMALL_PIECE_FACTOR = 0.6;

export type PackUnit = 'g' | 'ml' | 'piece' | 'bunch';

const WEIGHT = '(kg|kgs|g|gm|gms|gram|grams|grm)';
const VOLUME = '(l|ltr|ltrs|litre|litres|liter|liters|ml)';
const UNIT = `(kg|kgs|g|gm|gms|gram|grams|grm|l|ltr|ltrs|litre|litres|liter|liters|ml)`;
const NUM = '(\\d+(?:\\.\\d+)?)';
const PIECES = '(pieces|piece|pcs|pc|eggs|egg|nos|units|unit|n)';

function toBase(value: number, unit: string): { amount: number; unit: PackUnit } {
  if (new RegExp(`^${WEIGHT}$`).test(unit))
    return { amount: unit.startsWith('k') ? value * 1000 : value, unit: 'g' };
  if (new RegExp(`^${VOLUME}$`).test(unit))
    return { amount: unit === 'ml' ? value : value * 1000, unit: 'ml' };
  return { amount: value, unit: 'piece' };
}

/**
 * The TOTAL size of one listed pack, from Swiggy's text. A multipack is one pack: "910 g x 2" is 1820 g, and its
 * price is for both. Handles "2 x 500 ml", "500 g (Pack of 2)", "12 pieces", "1 dozen" and "Pack of 6".
 * null when there is no size.
 */
export function parsePackSize(text: string): { amount: number; unit: PackUnit } | null {
  const t = text.toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ');
  const packOf = /pack of (\d+)/.exec(t);
  const times = packOf ? Number(packOf[1]) : 1;
  const sizeThenCount = new RegExp(`${NUM} ?${UNIT} ?[x×*] ?(\\d+)\\b`).exec(t);
  const countThenSize = new RegExp(`(\\d+) ?[x×*] ?${NUM} ?${UNIT}\\b`).exec(t);
  const single = new RegExp(`${NUM} ?${UNIT}\\b`).exec(t);
  const pieces = new RegExp(`(\\d+) ?${PIECES}\\b`).exec(t);
  let result: { amount: number; unit: PackUnit } | null = null;
  if (sizeThenCount) {
    const base = toBase(Number(sizeThenCount[1]), sizeThenCount[2]!);
    result = { ...base, amount: base.amount * Number(sizeThenCount[3]) };
  } else if (countThenSize) {
    const base = toBase(Number(countThenSize[2]), countThenSize[3]!);
    result = { ...base, amount: base.amount * Number(countThenSize[1]) };
  } else if (single) {
    const base = toBase(Number(single[1]), single[2]!);
    result = { ...base, amount: base.amount * times };
  } else if (pieces) {
    result = { amount: Number(pieces[1]), unit: 'piece' };
  } else if (/\bbunch(es)?\b/.test(t)) {
    const bunches = /(\d+) ?bunch/.exec(t);
    result = { amount: bunches ? Number(bunches[1]) : 1, unit: 'bunch' };
  } else if (/\bdozen\b/.test(t)) {
    const dozens = /(\d+(?:\.\d+)?) ?dozen/.exec(t);
    result = { amount: Math.round((dozens ? Number(dozens[1]) : 1) * 12), unit: 'piece' };
  } else if (packOf) {
    result = { amount: times, unit: 'piece' };
  }
  if (!result || !(result.amount > 0)) return null;
  return { ...result, amount: Math.round(result.amount * 100) / 100 };
}

/**
 * Grams in one pack for this food. `approx`: from an estimated piece or bunch weight. A note means the amount is
 * not good enough to add by itself. null grams: no weight is known, so the pack is "please check".
 */
export function packGramsFor(
  food: Pick<MatchFood, 'category' | 'densityGPerMl' | 'gramsPerPiece' | 'gramsPerBunch'> & { name?: string },
  quantityDescription: string,
  small = false,
): { grams: number | null; approx?: boolean; note?: string } {
  const size = parsePackSize(quantityDescription);
  const unreadable = 'Swiggy does not show the weight. Check that it is enough.';
  if (!size) return { grams: null, note: unreadable };
  if (size.unit === 'g') return { grams: size.amount };
  if (size.unit === 'ml') {
    // The USDA weight of the admin Prices page comes first, so both places use the same number.
    if (food.densityGPerMl) return { grams: mlToGrams(size.amount, gramsPerMl({ name: food.name ?? '', category: food.category }) ?? food.densityGPerMl) };
    return { grams: size.amount, note: 'Sold by volume, so the weight is a guess.' };
  }
  if (size.unit === 'bunch') {
    if (food.gramsPerBunch) return { grams: size.amount * food.gramsPerBunch, approx: true };
    return { grams: null, note: unreadable };
  }
  if (food.category === 'egg') return { grams: size.amount * GRAMS_PER_EGG };
  if (food.gramsPerPiece) {
    const grams = size.amount * food.gramsPerPiece * (small ? SMALL_PIECE_FACTOR : 1);
    return { grams: Math.round(grams), approx: true };
  }
  return { grams: null, note: unreadable };
}

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);

/** The product is this food: every word of the food's name (or of one local name) is in the product name. */
export function nameMatches(
  food: Pick<MatchFood, 'name' | 'localNames'>,
  productName: string,
): boolean {
  const have = new Set(words(productName));
  return [food.name, ...food.localNames].some((n) => {
    const need = words(n);
    return need.length > 0 && need.every((w) => have.has(w));
  });
}

// Words that make a product a specific type ("Ponni Boiled Rice" is not plain "Rice"). Used only when our item lacks the word.
const TYPE_WORDS = [
  'boiled',
  'parboiled',
  'brown',
  'basmati',
  'broken',
  'flavoured',
  'flavored',
  'instant',
  'baby',
];
const TYPE_PHRASES = ['ready to eat'];

/** Type words in the product name that the food's name and local names do not have. */
export function extraTypeWords(
  food: Pick<MatchFood, 'name' | 'localNames'>,
  productName: string,
): string[] {
  const own = [food.name, ...food.localNames].join(' ').toLowerCase();
  const ownWords = new Set(words(own));
  const product = words(productName).join(' ');
  return [
    ...TYPE_WORDS.filter((w) => product.split(' ').includes(w) && !ownWords.has(w)),
    ...TYPE_PHRASES.filter((p) => product.includes(p) && !own.includes(p)),
  ];
}

const SMALL_WORDS = ['small', 'baby', 'mini', 'chhota', 'chota'];

/** Fresh fruit or vegetable in a small size ("Baby Banana"), when our item is not the small kind itself. */
export function isSmallVariety(
  food: Pick<MatchFood, 'name' | 'localNames' | 'category'>,
  productName: string,
): boolean {
  if (!FRESH.includes(food.category)) return false;
  const own = new Set(words([food.name, ...food.localNames].join(' ')));
  return words(productName).some((w) => SMALL_WORDS.includes(w) && !own.has(w));
}

// A ready-made or flavoured product of the food ("toor dal khichdi mix") is not the plain raw food.
const PROCESSED_WORDS = [
  'mix',
  'ready',
  'instant',
  'flavoured',
  'flavored',
  'chips',
  'snack',
  'namkeen',
  'cookies',
  'biscuit',
  'biscuits',
  'masala',
  'pickle',
  'sauce',
  'cake',
  'noodles',
];

const ALLERGEN_WORDS: Record<Allergen, string[]> = {
  milk: [
    'milk',
    'paneer',
    'cheese',
    'butter',
    'ghee',
    'curd',
    'cream',
    'dahi',
    'whey',
    'khoa',
    'lassi',
    'yogurt',
    'yoghurt',
  ],
  egg: ['egg', 'eggs'],
  peanut: ['peanut', 'peanuts', 'groundnut', 'groundnuts', 'moongphali'],
  tree_nut: [
    'almond',
    'almonds',
    'cashew',
    'cashews',
    'walnut',
    'walnuts',
    'pista',
    'pistachio',
    'badam',
    'kaju',
    'hazelnut',
  ],
  soy: ['soy', 'soya'],
  gluten: [
    'wheat',
    'atta',
    'maida',
    'gluten',
    'barley',
    'rye',
    'semolina',
    'suji',
    'sooji',
    'rava',
    'dalia',
  ],
  sesame: ['sesame', 'til'],
  fish: ['fish'],
  shellfish: ['prawn', 'prawns', 'shrimp', 'crab', 'lobster'],
  mustard: ['mustard', 'sarson'],
};
const MEAT_WORDS = [
  'chicken',
  'mutton',
  'fish',
  'prawn',
  'prawns',
  'meat',
  'beef',
  'pork',
  'egg',
  'eggs',
];
const DAIRY_WORDS = ALLERGEN_WORDS.milk;
// Fresh fruit and vegetables have no ingredient list. Everything else is packaged or processed.
const FRESH: readonly FoodCategory[] = ['vegetable', 'fruit'];

/** Swiggy's veg field. Its values are not documented, so anything that is not clearly veg, egg or non-veg is unknown. */
export function vegKind(value: string | undefined): 'veg' | 'egg' | 'nonveg' | 'unknown' {
  const v = (value ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (v === 'veg' || v === 'vegetarian') return 'veg';
  if (v === 'egg' || v === 'eggetarian' || v === 'containsegg') return 'egg';
  if (v === 'nonveg' || v === 'nonvegetarian') return 'nonveg';
  return 'unknown';
}

/** Why a product can never be used for this user (diet or allergy), or null. */
function exclusion(name: string, v: InstamartVariation, user: MatchUser): string | null {
  const have = new Set(words(name));
  const has = (list: string[]) => list.some((w) => have.has(w));
  const kind = vegKind(v.vegClassifier);
  const diet = user.dietType;
  if (
    diet &&
    diet !== 'nonveg' &&
    (kind === 'nonveg' ||
      has(MEAT_WORDS.filter((w) => !(diet === 'egg' && (w === 'egg' || w === 'eggs')))))
  )
    return 'not for your diet';
  if ((diet === 'veg' || diet === 'jain' || diet === 'vegan') && kind === 'egg')
    return 'contains egg';
  if (diet === 'vegan' && has(DAIRY_WORDS)) return 'contains dairy';
  if (diet === 'jain' && isJainExcludedFood(name)) return 'not Jain';
  for (const allergen of user.allergens)
    if (has(ALLERGEN_WORDS[allergen] ?? [])) return `may contain ${allergen.replace('_', ' ')}`;
  return null;
}

/** One way to buy: `count` packs of one product variation. */
interface Choice {
  product: InstamartProduct;
  variation: InstamartVariation;
  /** Grams in one pack. 0: unknown (pieces we cannot convert). */
  packGrams: number;
  count: number;
  totalGrams: number;
  totalInr: number;
  /** The weight is an estimate (sold by the piece or bunch). */
  approx: boolean;
  /** The weight is only a guess (volume with no density): never shown as an amount. */
  guess: boolean;
  small: boolean;
  /** Product notes ("please check" reasons). Empty: sure. */
  notes: string[];
}

const byPrice = (a: Choice, b: Choice) =>
  a.totalInr - b.totalInr || a.totalGrams - b.totalGrams || a.count - b.count;

/**
 * The best choice from `choices` for `need` grams, by these rules, in order:
 * 1. Covering the need with at most 50% extra: among those within 15% of the smallest covering amount, the cheapest.
 * 2. Otherwise up to 10% short: the least short, then the cheapest (marked "please check").
 * 3. Otherwise covering with more than 50% extra: the smallest amount, then the cheapest.
 */
function pickByRules(choices: Choice[], need: number, tier: 1 | 2 | 3): Choice | undefined {
  const known = choices.filter((c) => c.packGrams > 0);
  if (tier === 1) {
    const covering = known.filter(
      (c) => c.totalGrams >= need && c.totalGrams <= need * (1 + MAX_EXTRA),
    );
    if (covering.length === 0) return undefined;
    const smallest = Math.min(...covering.map((c) => c.totalGrams));
    return covering.filter((c) => c.totalGrams <= smallest * (1 + PRICE_WINDOW)).sort(byPrice)[0];
  }
  if (tier === 2) {
    return known
      .filter((c) => c.totalGrams < need && c.totalGrams >= need * (1 - MAX_SHORT))
      .sort((a, b) => b.totalGrams - a.totalGrams || byPrice(a, b))[0];
  }
  return known
    .filter((c) => c.totalGrams >= need)
    .sort((a, b) => a.totalGrams - b.totalGrams || byPrice(a, b))[0];
}

/**
 * Picks how to buy this food: the product, how many packs, and the price. Only in-stock products that are this
 * food and fit the diet and allergies are used. A sure product is preferred to one that needs a check. Anything
 * unsure is returned as "check": it is never added to the cart unless the user says so.
 */
export function matchLine(
  food: MatchFood,
  products: InstamartProduct[],
  user: MatchUser,
): PreviewLine {
  const line = { foodId: food.foodId, name: food.displayName ?? food.name, toBuyGrams: food.toBuyGrams };
  const need = food.toBuyGrams;
  const choices: Choice[] = [];
  let excluded = 0;
  let outOfStock = 0;

  for (const product of products) {
    for (const variation of product.variations) {
      const name = variation.displayName || product.displayName;
      if (!nameMatches(food, name)) continue;
      if (!product.inStock || !product.isAvail || !variation.isInStockAndAvailable) {
        outOfStock += 1;
        continue;
      }
      if (exclusion(name, variation, user)) {
        excluded += 1;
        continue;
      }
      if (!(variation.offerPrice > 0)) continue;
      const notes: string[] = [];
      const small = isSmallVariety(food, name);
      const pack = packGramsFor(food, variation.quantityDescription, small);
      if (pack.note) notes.push(pack.note);
      // "Baby" on fresh food is only a small size, not a different product.
      const types = extraTypeWords(food, name).filter((w) => !(small && w === 'baby'));
      if (types.length > 0) {
        notes.push(`Different type: ${types.join(', ')}. Is this the kind you want?`);
      } else if (
        words(name).some((w) => PROCESSED_WORDS.includes(w)) &&
        !words(food.name).some((w) => PROCESSED_WORDS.includes(w))
      ) {
        notes.push(
          'It may be ready-made or flavoured, not the plain food.',
        );
      }
      const veg = vegKind(variation.vegClassifier);
      if (
        (user.dietType === 'veg' || user.dietType === 'jain' || user.dietType === 'vegan') &&
        veg === 'unknown'
      ) {
        notes.push('Swiggy does not say if this is veg. Check the pack.');
      }
      if (user.allergens.length > 0 && !FRESH.includes(food.category)) {
        notes.push('Check the ingredients for your allergies.');
      }

      const packGrams = pack.grams ?? 0;
      const maxPacks = Math.min(
        MAX_PACKS,
        variation.maxQuantity && variation.maxQuantity > 0 ? variation.maxQuantity : MAX_PACKS,
      );
      // Unknown size: only one pack is offered, and it needs a check.
      for (let count = 1; count <= (packGrams > 0 ? maxPacks : 1); count++) {
        choices.push({
          product,
          variation,
          packGrams,
          count,
          totalGrams: packGrams * count,
          totalInr: Math.round(count * variation.offerPrice * 100) / 100,
          approx: pack.approx ?? false,
          guess: pack.note !== undefined,
          small,
          notes,
        });
      }
    }
  }

  const sure = choices.filter((c) => c.notes.length === 0);
  const normal = sure.filter((c) => !c.small);
  // Sure products first, normal size before small ones (a plain match beats a typed or unclear one), each through
  // the size rules in order.
  const best =
    pickByRules(normal, need, 1) ??
    pickByRules(normal, need, 2) ??
    pickByRules(normal, need, 3) ??
    pickByRules(sure, need, 1) ??
    pickByRules(sure, need, 2) ??
    pickByRules(sure, need, 3) ??
    pickByRules(choices, need, 1) ??
    pickByRules(choices, need, 2) ??
    pickByRules(choices, need, 3) ??
    choices.filter((c) => c.packGrams === 0).sort(byPrice)[0];

  if (!best) {
    const notes =
      outOfStock > 0
        ? ['Out of stock right now.']
        : excluded > 0
          ? ['Only products that do not fit your diet or allergies were found.']
          : choices.length > 0
            ? [`No pack size covers ${need} g within ${MAX_PACKS} packs.`]
            : ['Not available on Instamart.'];
    return { ...line, status: 'not_available', notes };
  }

  const amount = amountOf(best, need);
  const choice: PreviewChoice = {
    productId: best.product.productId,
    spinId: best.variation.spinId,
    skuId: best.variation.skuId,
    productName: best.variation.displayName || best.product.displayName,
    brand: best.variation.brandName ?? best.product.brand,
    packLabel: best.variation.quantityDescription,
    packGrams: best.packGrams,
    count: best.count,
    unitPriceInr: best.variation.offerPrice,
    totalInr: best.totalInr,
    ...amount,
    smallVariety: best.small,
  };
  const sureEnough = best.notes.length === 0 && amount.shortGrams === undefined;
  return { ...line, status: sureEnough ? 'matched' : 'check', choice, notes: best.notes };
}

/** What the user gets against what they need. Estimated weights are rounded to 10 g, so they do not look exact. */
function amountOf(
  best: Choice,
  need: number,
): Pick<PreviewChoice, 'totalGrams' | 'approxWeight' | 'extraGrams' | 'shortGrams'> {
  if (best.packGrams === 0 || best.guess) return { approxWeight: false };
  const round = (g: number) => (best.approx ? Math.round(g / 10) * 10 : Math.round(g));
  const extra = round(best.totalGrams - need);
  return {
    totalGrams: round(best.totalGrams),
    approxWeight: best.approx,
    ...(extra > 0 ? { extraGrams: extra } : {}),
    // Never rounded away: even a small shortage is said.
    ...(best.totalGrams < need ? { shortGrams: Math.max(1, round(need - best.totalGrams)) } : {}),
  };
}

/**
 * Searches the food's name and picks a product. Only when that finds no valid match are its other names
 * (local names) searched too; every result still goes through the same diet, allergy and stock checks.
 * Only search words are sent. A failed first search throws (the caller shows "could not check"). A failed
 * other-name search throws only if nothing was found otherwise.
 */
export async function searchAndMatch(
  food: MatchFood,
  user: MatchUser,
  search: (query: string) => Promise<InstamartProduct[]>,
): Promise<PreviewLine> {
  const first = await search(food.name);
  const line = matchLine(food, first, user);
  if (line.status !== 'not_available') return line;

  const seen = new Set([food.name.trim().toLowerCase()]);
  const others = food.localNames.filter((n) => {
    const key = n.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (others.length === 0) return line;

  const products = [...first];
  let failure: unknown;
  for (const name of others) {
    try {
      products.push(...(await search(name)));
    } catch (err) {
      failure ??= err;
    }
  }
  const unique = [...new Map(products.map((p) => [p.productId || p.displayName, p])).values()];
  const again = matchLine(food, unique, user);
  if (again.status === 'not_available' && failure !== undefined) throw failure;
  return again;
}

/** Runs `work` on every item, at most `limit` at the same time. Keeps the order of the items. */
export async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!);
    }
  });
  await Promise.all(runners);
  return results;
}
