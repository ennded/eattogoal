import type { MealSideId, MealType } from '../schemas/enums.js';
import type { PriceSource } from '../schemas/groceryItem.js';
import { isSamplePrice } from './priceCheck.js';

/** Raw grams of one food. */
export interface FoodGrams {
  foodId: string;
  grams: number;
}

export interface GroceryNeed extends FoodGrams {
  name: string;
}

/** A shop item that sells one or more foods. */
export interface ShopItem {
  id: string;
  name: string;
  foodIds: string[];
  /** `priceInr`: the price of this pack. Missing: `pricePer100g` is used. */
  packSizes: { label: string; grams: number; priceInr?: number }[];
  shelfLifeDays: number;
  pricePer100g: number;
  priceSource: PriceSource;
  /** The day in India a person last checked the price. Missing: never, so the price counts as a sample. */
  priceCheckedOn?: string;
}

export interface PackCount {
  label: string;
  grams: number;
  count: number;
}

export interface GroceryLine {
  foodId: string;
  name: string;
  neededGrams: number;
  pantryGrams: number;
  /** What is still missing, before rounding to packs. */
  toBuyGrams: number;
  /** null: no shop item sells this food yet. */
  itemName: string | null;
  packs: PackCount[];
  packGrams: number;
  leftoverGrams: number;
  /** Price of the full packs. null: no price is known. */
  costInr: number | null;
  shelfLifeDays: number | null;
  /** The price is a sample, not a real one. */
  isEstimate: boolean;
  /** The day a real price was checked. */
  priceCheckedOn?: string;
  /** A real price, but checked too long ago (see `withPriceCheck`). */
  isOldPrice?: boolean;
}

export interface GroceryList {
  items: GroceryLine[];
  /** Full packs: what the user pays. Foods without a price are not in here, see `unpricedCount`. */
  totalCostInr: number;
  /** Only the grams the plan still needs, at the same prices. */
  usedCostInr: number;
  hasEstimates: boolean;
  /** Foods to buy that have no price, so the total is too low by these. */
  unpricedCount: number;
}

const NO_PRICE_INR = 1_000_000;

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The parts of a planned day that decide what to buy. */
interface NeedDay {
  meals: { slot: MealType; kind: 'recipe' | 'side' | 'treat'; recipeId: string | null; portion: number; sides?: MealSideId[] }[];
}

type Ingredient = { foodId: string; rawGrams: number };

interface NeedSources {
  /** A dish that comes with its sides has the dish alone in `plain`. */
  recipes: { id: string; ingredients: Ingredient[]; plain?: { ingredients: Ingredient[] } }[];
  sides: { id: string; rawGrams: number }[];
  /** What is eaten with a dish: bhakri, rice, dal. */
  mealSides?: readonly { id: MealSideId; ingredients: Ingredient[] }[];
  /** For food with a peel (`ediblePart`). A food that is not here is eaten whole. */
  foods?: Record<string, { ediblePart?: number }>;
}

/** The grams to buy, with peel, for these grams to eat. */
export const gramsToBuy = (eatenGrams: number, food: { ediblePart?: number } | undefined): number => eatenGrams / (food?.ediblePart ?? 1);

/**
 * rawGrams x portion x household size for some meals, added up per food, as they are bought: with peel (see `ediblePart`). Treat meals need nothing. Not rounded, so parts of
 * a week can be added up later (`totalNeeds`) without losing grams.
 * Throws when a recipe or side of the plan is missing: a list that is silently too short is worse than an error.
 */
export function mealNeeds(meals: NeedDay['meals'], sources: NeedSources, householdSize: number): FoodGrams[] {
  const recipes = new Map(sources.recipes.map((r) => [r.id, (r.plain ?? r).ingredients]));
  const mealSides = new Map(sources.mealSides?.map((s) => [s.id, s.ingredients]));
  const sides = new Map(sources.sides.map((s) => [s.id, [{ foodId: s.id, rawGrams: s.rawGrams }]]));
  const totals = new Map<string, number>();
  for (const meal of meals) {
    if (meal.kind === 'treat') continue;
    const ingredients = (meal.kind === 'side' ? sides : recipes).get(meal.recipeId ?? '');
    if (!ingredients) throw new RangeError(`The ${meal.kind} ${meal.recipeId} of this plan is not in the list`);
    const withSides = (meal.sides ?? []).flatMap((id) => {
      const side = mealSides.get(id);
      if (!side) throw new RangeError(`The side ${id} of this plan is not in the list`);
      return side;
    });
    for (const { foodId, rawGrams } of [...ingredients, ...withSides]) {
      if (rawGrams === 0) continue; // optional: it is there for the allergy and diet checks only
      totals.set(foodId, (totals.get(foodId) ?? 0) + gramsToBuy(rawGrams, sources.foods?.[foodId]) * meal.portion * householdSize);
    }
  }
  return [...totals].map(([foodId, grams]) => ({ foodId, grams }));
}

/** Adds up the needs of several meals or days, per food, in tenths of a gram. */
export function totalNeeds(parts: FoodGrams[][]): FoodGrams[] {
  const totals = new Map<string, number>();
  for (const { foodId, grams } of parts.flat()) totals.set(foodId, (totals.get(foodId) ?? 0) + grams);
  return [...totals].map(([foodId, grams]) => ({ foodId, grams: round1(grams) })).filter((need) => need.grams > 0);
}

/** The needs of whole days together. */
export function sumNeeds(days: NeedDay[], sources: NeedSources, householdSize: number): FoodGrams[] {
  return totalNeeds(days.map((day) => mealNeeds(day.meals, sources, householdSize)));
}

type BoughtLine = Pick<GroceryLine, 'foodId' | 'toBuyGrams' | 'packGrams'>;

/**
 * What a user who already shopped still has to buy after a change. `shopped`: the lists they may have shopped from (the one
 * before the change, and the one from the approval). The full packs of those lists count, and what is at home is already
 * taken off `after`.
 */
export function alsoBuy(after: GroceryLine[], ...shopped: BoughtLine[][]): GroceryNeed[] {
  const bought = new Map<string, number>();
  for (const line of shopped.flat()) bought.set(line.foodId, Math.max(bought.get(line.foodId) ?? 0, line.toBuyGrams, line.packGrams));
  return after
    .map(({ foodId, name, toBuyGrams }) => ({ foodId, name, grams: round1(toBuyGrams - (bought.get(foodId) ?? 0)) }))
    .filter((need) => need.grams > 0);
}

/** What is still missing after the pantry is used. Never below 0. */
export function subtractPantry(neededGrams: number, pantryGrams: number): number {
  return round1(Math.max(0, neededGrams - Math.max(0, pantryGrams)));
}

/**
 * The packs that cover `grams` with the fewest extra grams, then with the fewest packs.
 * Counts in whole grams, or in tenths of a gram when a pack size has decimals. null: there is no usable pack.
 */
export function choosePacks(grams: number, packSizes: ShopItem['packSizes']): PackCount[] | null {
  if (grams <= 0) return [];
  const unit = packSizes.every((pack) => Number.isInteger(pack.grams)) ? 1 : 10;
  // Sizes are rounded down and the need is rounded up, so the packs are never short. round1 removes float noise.
  const sizes = packSizes.map((pack) => ({ pack, whole: Math.floor(round1(pack.grams * unit)) })).filter((s) => s.whole >= 1);
  if (sizes.length === 0) return null;
  const need = Math.ceil(round1(grams * unit));
  const limit = need + Math.min(...sizes.map((s) => s.whole));
  // fewest[g]: the fewest packs that make exactly g units. last[g]: the size added last.
  const fewest = new Array<number>(limit + 1).fill(Infinity);
  const last = new Array<number>(limit + 1).fill(-1);
  fewest[0] = 0;
  for (let g = 1; g <= limit; g++) {
    sizes.forEach(({ whole }, i) => {
      if (g >= whole && fewest[g - whole]! + 1 < fewest[g]!) {
        fewest[g] = fewest[g - whole]! + 1;
        last[g] = i;
      }
    });
  }
  let g = need;
  while (fewest[g] === Infinity) g++; // always ends: the smallest pack alone lands between need and limit
  const counts = new Map<number, number>();
  for (; g > 0; g -= sizes[last[g]!]!.whole) counts.set(last[g]!, (counts.get(last[g]!) ?? 0) + 1);
  return [...counts]
    .map(([i, count]) => ({ label: sizes[i]!.pack.label, grams: sizes[i]!.pack.grams, count }))
    .sort((a, b) => b.grams - a.grams);
}

const gramsOf = (packs: PackCount[]) => round1(packs.reduce((sum, p) => sum + p.grams * p.count, 0));

type Offer = { item: ShopItem; packs: PackCount[]; packGrams: number; cost: number };
/**
 * Making a plan prices hundreds of nearly equal lists with the same shop items, so each answer is kept for as long as that
 * list of items is in use. Do not change the items of a list after it was used: make a new list.
 */
const knownOffers = new WeakMap<readonly ShopItem[], Map<string, Offer | undefined>>();

function cheapestOffer(foodId: string, toBuyGrams: number, items: ShopItem[]): Offer | undefined {
  const known = knownOffers.get(items) ?? new Map<string, Offer | undefined>();
  knownOffers.set(items, known);
  const key = `${foodId}|${toBuyGrams}`;
  if (!known.has(key)) known.set(key, findOffer(foodId, toBuyGrams, items));
  return known.get(key);
}

/** What the packs cost: their own prices when all are saved, else by weight. */
function packsInr(item: ShopItem, packs: PackCount[], packGrams: number): number {
  let sum = 0;
  for (const pack of packs) {
    const price = item.packSizes.find((p) => p.grams === pack.grams && p.label === pack.label)?.priceInr;
    if (price === undefined) return round2((packGrams / 100) * item.pricePer100g);
    sum += price * pack.count;
  }
  return round2(sum);
}

/** The shop item that covers the grams for the lowest total. Equal totals: fewer grams, then by id. */
function findOffer(foodId: string, toBuyGrams: number, items: ShopItem[]): Offer | undefined {
  return items
    .filter((item) => item.foodIds.includes(foodId))
    .flatMap((item) => {
      const packs = choosePacks(toBuyGrams, item.packSizes);
      if (!packs) return [];
      const packGrams = gramsOf(packs);
      return [{ item, packs, packGrams, cost: packsInr(item, packs, packGrams) }];
    })
    .sort((a, b) => a.cost - b.cost || a.packGrams - b.packGrams || a.item.id.localeCompare(b.item.id))[0];
}

/**
 * What it costs to have a food in the week at all: its cheapest pack, less the part of it that is at home. For comparing
 * foods only, never shown. A food without a price counts as very expensive.
 */
export function smallestPackInr(foodId: string, pantry: FoodGrams[], items: ShopItem[]): number {
  const atHome = pantry.find((p) => p.foodId === foodId)?.grams ?? 0;
  const packs = items
    .filter((item) => item.foodIds.includes(foodId))
    .flatMap((item) => item.packSizes.filter((p) => p.grams > 0).map((p) => ({ grams: p.grams, inr: (p.grams / 100) * item.pricePer100g })))
    .sort((a, b) => a.inr - b.inr || a.grams - b.grams);
  if (!packs[0]) return NO_PRICE_INR;
  return packs[0].inr * Math.max(0, 1 - atHome / packs[0].grams);
}

/** Needs minus pantry, rounded up to packs, with prices. Sorted by food name. */
export function buildGroceryList(needs: GroceryNeed[], pantry: FoodGrams[], items: ShopItem[]): GroceryList {
  const stock = new Map(pantry.map((p) => [p.foodId, p.grams]));
  let used = 0;
  const lines = needs.map((need): GroceryLine => {
    const pantryGrams = stock.get(need.foodId) ?? 0;
    const toBuyGrams = subtractPantry(need.grams, pantryGrams);
    const base = { foodId: need.foodId, name: need.name, neededGrams: need.grams, pantryGrams, toBuyGrams };
    const offer = cheapestOffer(need.foodId, toBuyGrams, items);
    if (!offer) {
      return {
        ...base,
        itemName: null,
        packs: [],
        packGrams: 0,
        leftoverGrams: 0,
        costInr: toBuyGrams > 0 ? null : 0,
        shelfLifeDays: null,
        isEstimate: false,
      };
    }
    used += (toBuyGrams / 100) * offer.item.pricePer100g;
    return {
      ...base,
      itemName: offer.item.name,
      packs: offer.packs.map((pack) => ({ ...pack })),
      packGrams: offer.packGrams,
      leftoverGrams: round1(offer.packGrams - toBuyGrams),
      costInr: offer.cost,
      shelfLifeDays: offer.item.shelfLifeDays,
      isEstimate: toBuyGrams > 0 && isSamplePrice(offer.item),
      ...(toBuyGrams > 0 && !isSamplePrice(offer.item) ? { priceCheckedOn: offer.item.priceCheckedOn } : {}),
    };
  });
  return {
    items: lines.sort((a, b) => a.name.localeCompare(b.name) || a.foodId.localeCompare(b.foodId)),
    totalCostInr: round2(lines.reduce((sum, line) => sum + (line.costInr ?? 0), 0)),
    usedCostInr: round2(used),
    hasEstimates: lines.some((line) => line.isEstimate),
    unpricedCount: lines.filter((line) => line.costInr === null).length,
  };
}
