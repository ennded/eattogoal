import { Router } from 'express';
import { confirmPantryRequestSchema, savePantryRequestSchema, shownFoodName, type PantryEstimateResponse, type PantryStaplesResponse } from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { PantryModel, type PantryDocument } from '../../models/Pantry.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { boughtOnFor, estimateHome } from '../../services/grocery/homeEstimate.js';
import { parseBody } from '../admin/validateBody.js';

/** Foods many homes have, in the order of the "What do you have at home?" screen. Food name -> short name. */
const STAPLES = new Map([
  ['Wheat Flour (Atta)', 'Atta'],
  ['Rice', 'Rice'],
  ['Toor Dal', 'Toor dal'],
  ['Moong Dal', 'Moong dal'],
  ['Masoor Dal', 'Masoor dal'],
  ['Urad Dal', 'Urad dal'],
  ['Mustard Oil', 'Mustard oil'],
  ['Sunflower Oil', 'Sunflower oil'],
  ['Ghee', 'Ghee'],
  ['Sugar', 'Sugar'],
]);
/** When no shop sells the food yet. */
const DEFAULT_PACK_GRAMS = 1000;

async function toPantryDto(items: PantryDocument['items']) {
  const foods = await FoodModel.find({ _id: { $in: items.map((i) => i.foodId) } }).select('name displayName certifiedGlutenFree').lean();
  const names = new Map(foods.map((f) => [f._id.toString(), shownFoodName(f)]));
  // A food that was deleted later has no name any more: it is left out
  return {
    items: items.flatMap((i) => {
      const name = names.get(i.foodId.toString());
      return name === undefined ? [] : [{ foodId: i.foodId.toString(), name, grams: i.grams }];
    }),
  };
}

async function assertFoodsExist(items: { foodId: string }[]): Promise<void> {
  if ((await FoodModel.countDocuments({ _id: { $in: items.map((i) => i.foodId) } })) !== items.length) {
    throw new ApiError(400, 'UNKNOWN_FOOD', 'The pantry has a food that does not exist');
  }
}

const pantryChanged = () => new ApiError(409, 'PANTRY_CHANGED', 'Your food at home was checked again after this. Look at the amounts once more.');

export function createPantryRouter({ jwtSecret, now = () => new Date() }: { jwtSecret: string; now?: () => Date }): Router {
  const router = Router();
  router.use(requireAuth(jwtSecret));

  // GET /pantry
  router.get('/', async (req, res, next) => {
    try {
      const pantry = await PantryModel.findOne({ userId: req.user!.sub }).lean();
      res.json(await toPantryDto(pantry?.items ?? []));
    } catch (err) {
      next(err);
    }
  });

  // GET /pantry/staples: basic foods, with the size of one shop pack and what the user already saved
  router.get('/staples', async (req, res, next) => {
    try {
      const foods = await FoodModel.find({ name: { $in: [...STAPLES.keys()] } }).select('name').lean();
      const [items, pantry] = await Promise.all([
        GroceryItemModel.find({ foodIds: { $in: foods.map((f) => f._id) } }).lean(),
        PantryModel.findOne({ userId: req.user!.sub }).lean(),
      ]);
      const body: PantryStaplesResponse = {
        items: [...STAPLES].flatMap(([name, label]) => {
          const food = foods.find((f) => f.name === name);
          if (!food) return [];
          const packs = items.filter((i) => i.foodIds.some((id) => id.equals(food._id))).flatMap((i) => i.packSizes.map((p) => p.grams)).filter((grams) => grams > 0);
          return [{
            foodId: food._id.toString(),
            label,
            packGrams: packs.length > 0 ? Math.min(...packs) : DEFAULT_PACK_GRAMS,
            grams: pantry?.items.find((i) => i.foodId.equals(food._id))?.grams ?? 0,
          }];
        }),
      };
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // PUT /pantry: replaces the whole list
  router.put('/', async (req, res, next) => {
    try {
      const { items } = parseBody(savePantryRequestSchema, req.body);
      await assertFoodsExist(items);
      const before = await PantryModel.findOne({ userId: req.user!.sub }).lean();
      // Food that stays, or gets less, keeps the day it was bought. More of it: the day is not known any more.
      const dated = items.map((item) => {
        const old = before?.items.find((i) => i.foodId.toString() === item.foodId.toLowerCase());
        return old?.boughtOn && item.grams <= old.grams ? { ...item, boughtOn: old.boughtOn } : item;
      });
      const pantry = await PantryModel.findOneAndUpdate(
        { userId: req.user!.sub },
        { $set: { items: dated } },
        { upsert: true, returnDocument: 'after' },
      ).lean();
      res.json(await toPantryDto(pantry!.items));
    } catch (err) {
      next(err);
    }
  });

  // GET /pantry/estimate: what should be left at home now. Read only.
  router.get('/estimate', async (req, res, next) => {
    try {
      const body: PantryEstimateResponse = await estimateHome(req.user!.sub, now());
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // PUT /pantry/confirm: the amounts the user checked, and the time of the estimate. Sending it twice changes nothing.
  router.put('/confirm', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const body = parseBody(confirmPantryRequestSchema, req.body);
      const asOf = new Date(body.asOf);
      if (asOf > now()) throw new ApiError(400, 'INVALID_TIME', 'The time of the estimate is in the future');
      await assertFoodsExist(body.items);
      const items = await boughtOnFor(userId, body.items, asOf);
      // An older estimate never replaces a newer one.
      const save = (upsert: boolean) =>
        PantryModel.findOneAndUpdate(
          { userId, $or: [{ countedAt: { $exists: false } }, { countedAt: { $lte: asOf } }] },
          { $set: { items, countedAt: asOf } },
          { upsert, returnDocument: 'after' },
        ).lean();
      const pantry = await save(true).catch((err: { code?: number }) => {
        // There is a pantry already: a double tap made it a moment ago, or it was checked later.
        if (err.code === 11000) return save(false);
        throw err;
      });
      if (!pantry) throw pantryChanged();
      res.json(await toPantryDto(pantry.items));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
