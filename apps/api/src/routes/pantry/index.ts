import { Router } from 'express';
import { savePantryRequestSchema, shownFoodName } from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { PantryModel, type PantryDocument } from '../../models/Pantry.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { parseBody } from '../admin/validateBody.js';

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

export function createPantryRouter({ jwtSecret }: { jwtSecret: string }): Router {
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

  // PUT /pantry: replaces the whole list
  router.put('/', async (req, res, next) => {
    try {
      const { items } = parseBody(savePantryRequestSchema, req.body);
      if ((await FoodModel.countDocuments({ _id: { $in: items.map((i) => i.foodId) } })) !== items.length) {
        throw new ApiError(400, 'UNKNOWN_FOOD', 'The pantry has a food that does not exist');
      }
      const pantry = await PantryModel.findOneAndUpdate(
        { userId: req.user!.sub },
        { $set: { items } },
        { upsert: true, returnDocument: 'after' },
      ).lean();
      res.json(await toPantryDto(pantry!.items));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
