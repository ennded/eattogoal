import { Router } from 'express';
import type { Types } from 'mongoose';
import {
  MAX_PACK_GRAMS,
  MAX_PRICE_PER_100G,
  gramsPerMl,
  gramsToPack,
  maxPriceAgeDays,
  packLabel,
  packToGrams,
  packUnitsFor,
  pricePer100g,
  priceStatus,
  savePriceRequestSchema,
  type PackUnit,
  type PriceListResponse,
  type PriceRow,
  type PricePackInput,
} from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { FoodModel, type FoodDocument } from '../../models/Food.js';
import { GroceryItemModel, type GroceryItemDocument } from '../../models/GroceryItem.js';
import { dayText, indiaToday } from '../../services/planner/planDates.js';
import { recomputeRecipeCosts } from './recipeComputation.js';
import { parseBody } from './validateBody.js';

type SavedItem = GroceryItemDocument & { _id: Types.ObjectId };
type SavedFood = Pick<FoodDocument, 'name' | 'displayName' | 'category'> & { _id: Types.ObjectId };

const WEIGHT_ONLY: PackUnit[] = ['g', 'kg'];

/** The units an item can be priced in. An item for several foods only has weight: one litre of each weighs something else. */
function unitsOf(foods: SavedFood[]): { units: PackUnit[]; perMl: number | null } {
  const [food] = foods;
  return foods.length === 1 && food ? { units: packUnitsFor(food), perMl: gramsPerMl(food) } : { units: WEIGHT_ONLY, perMl: null };
}

function toRow(item: SavedItem, foodById: Map<string, SavedFood>, today: string): PriceRow {
  const foods = item.foodIds.flatMap((id) => foodById.get(id.toString()) ?? []);
  const { units, perMl } = unitsOf(foods);
  const maxAgeDays = maxPriceAgeDays(foods.map((f) => f.category));
  const checkedOn = item.priceCheckedAt ? dayText(indiaToday(item.priceCheckedAt)) : null;
  return {
    id: item._id.toString(),
    itemName: item.name,
    foodNames: foods.map((f) => f.displayName ?? f.name),
    categories: foods.map((f) => f.category),
    packs: item.packSizes.map(({ label, grams, amount, unit, priceInr }) => ({
      label,
      grams,
      ...(amount && unit ? { amount, unit } : gramsToPack(grams, units)),
      priceInr: priceInr ?? Math.round(grams * item.pricePer100g) / 100,
    })),
    pricePer100g: item.pricePer100g,
    status: priceStatus({ priceSource: item.priceSource, priceCheckedOn: checkedOn }, maxAgeDays, today),
    checkedOn,
    maxAgeDays,
    units,
    gramsPerMl: perMl,
  };
}

/** The typed packs in grams, checked. Throws a 400 that says what is wrong. */
function toPacks(packs: PricePackInput[], item: SavedItem, foods: SavedFood[]) {
  const { units, perMl } = unitsOf(foods);
  const result = packs.map(({ amount, unit, priceInr }) => {
    const grams = packToGrams(amount, unit, units, perMl);
    if (grams === null) {
      throw new ApiError(400, 'INVALID_PACK', unit === 'piece' && units.includes('piece') ? 'Enter a whole number of eggs.' : `This food cannot be priced in this unit. Use: ${units.join(', ')}.`);
    }
    if (grams < 1 || grams > MAX_PACK_GRAMS) throw new ApiError(400, 'INVALID_PACK', `A pack must be between 1 g and ${MAX_PACK_GRAMS / 1000} kg.`);
    const price = Math.round(priceInr * 100) / 100;
    if (pricePer100g(price, grams) > MAX_PRICE_PER_100G) {
      throw new ApiError(400, 'PRICE_TOO_HIGH', `That is more than Rs ${MAX_PRICE_PER_100G} per 100 g. Check the pack size and the price.`);
    }
    // The same pack keeps its name, such as "1 piece" or "500g cut piece".
    const shown = (p: SavedItem['packSizes'][number]) => (p.amount && p.unit ? { amount: p.amount, unit: p.unit } : gramsToPack(p.grams, units));
    const same = item.packSizes.find((p) => p.grams === grams && shown(p).unit === unit);
    return { label: same?.label ?? packLabel(amount, unit), grams, amount, unit, priceInr: price };
  });
  if (new Set(result.map((p) => p.grams)).size !== result.length) throw new ApiError(400, 'INVALID_PACK', 'Two packs have the same size.');
  return result.sort((a, b) => a.grams - b.grams);
}

/** "Toor Dal 500 g Pack": "Find in shop" searches for this name. Nothing is linked by it, only by id. */
function nameFor(food: SavedFood, packs: { amount: number; unit: PackUnit; label: string }[]): string {
  const eggs = packs.every((p) => p.unit === 'piece');
  return `${eggs ? `${food.name}s` : food.name} ${packs.map((p) => (eggs ? p.amount : p.label)).join(' or ')} Pack`;
}

/** The "Prices" page of the web admin. Only for admins: see `requireAdmin` in app.ts. */
export function createAdminPricesRouter({ now }: { now: () => Date }): Router {
  const router = Router();
  router.param('id', validateObjectIdParam);

  async function load(id: string) {
    const item = await GroceryItemModel.findById(id);
    if (!item) throw new ApiError(404, 'NOT_FOUND', `Grocery item "${id}" was not found`);
    const foods: SavedFood[] = await FoodModel.find({ _id: { $in: item.foodIds } }, { name: 1, displayName: 1, category: 1 }).lean();
    return { item, foods, row: () => toRow(item.toObject(), new Map(foods.map((f) => [f._id.toString(), f])), dayText(indiaToday(now()))) };
  }

  // GET /admin/prices: every item at once. The list is short, so the page searches and filters it by itself.
  router.get('/prices', async (_req, res, next) => {
    try {
      const [items, foods] = await Promise.all([
        GroceryItemModel.find().sort({ name: 1 }).lean(),
        FoodModel.find({}, { name: 1, displayName: 1, category: 1 }).sort({ name: 1 }).lean(),
      ]);
      const foodById = new Map<string, SavedFood>(foods.map((f) => [f._id.toString(), f]));
      const sold = new Set(items.flatMap((i) => i.foodIds.map(String)));
      const today = dayText(indiaToday(now()));
      const body: PriceListResponse = {
        items: items.map((item) => toRow(item, foodById, today)),
        foodsWithoutPrice: foods.filter((f) => !sold.has(f._id.toString())).map((f) => f.displayName ?? f.name),
      };
      res.json(body);
    } catch (error) {
      next(error);
    }
  });

  // PUT /admin/prices/:id: the packs and prices a person saw in a shop. From now on the price is real.
  router.put('/prices/:id', async (req, res, next) => {
    try {
      const { packs: input } = parseBody(savePriceRequestSchema, req.body);
      const { item, foods, row } = await load(req.params.id);
      const packs = toPacks(input, item.toObject(), foods);
      const before = item.packSizes.map((p) => p.grams).sort((a, b) => a - b);
      const sizesChanged = before.join() !== packs.map((p) => p.grams).join();
      if (sizesChanged && foods.length === 1) item.name = nameFor(foods[0]!, packs);
      item.packSizes = packs;
      // Recipe costs use the price of the smallest pack.
      item.pricePer100g = pricePer100g(packs[0]!.priceInr, packs[0]!.grams);
      item.priceSource = 'manual';
      item.priceCheckedAt = now();
      await item.save();
      await recomputeRecipeCosts(item.foodIds);
      res.json(row());
    } catch (error) {
      next(error);
    }
  });

  // POST /admin/prices/:id/still-correct: only the date changes. Not for a sample: a date would make a guess look checked.
  router.post('/prices/:id/still-correct', async (req, res, next) => {
    try {
      const { item, row } = await load(req.params.id);
      if (row().status === 'sample') throw new ApiError(409, 'SAMPLE_PRICE', 'This is a sample price. Save a real price first.');
      item.priceCheckedAt = now();
      await item.save();
      res.json(row());
    } catch (error) {
      next(error);
    }
  });

  return router;
}
