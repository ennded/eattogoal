import { Router } from 'express';
import type { z } from 'zod';
import { foodSearchQuerySchema, shownFoodName, wantedFoodsRequestSchema } from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { readProfile } from '../../services/profile/profileStore.js';
import { whyNotWanted } from '../../services/profile/wantedFoods.js';
import { parseBody } from '../admin/validateBody.js';

const MAX_RESULTS = 20;
const escapeRegExp = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** GET ?search=palak finds foods by the start of a word, GET ?ids=a,b by id. */
export async function findFoods(query: z.infer<typeof foodSearchQuerySchema>) {
  let filter: Record<string, unknown>;
  if ('ids' in query) filter = { _id: { $in: query.ids } };
  else {
    // The start of any word, in the English or a local name.
    const words = new RegExp(`(^|[^\\p{L}\\p{M}])${escapeRegExp(query.search)}`, 'iu');
    filter = { $or: [{ name: words }, { displayName: words }, { localNames: words }] };
  }
  const search = FoodModel.find(filter).select('name displayName certifiedGlutenFree').sort({ name: 1, _id: 1 });
  return 'ids' in query ? search.lean() : search.limit(MAX_RESULTS).lean();
}

/** Food names for the "I avoid" list. Names only: the numbers of a food are for admins. */
export function createFoodsRouter({ jwtSecret }: { jwtSecret: string }): Router {
  const router = Router();
  router.use(requireAuth(jwtSecret));

  // GET /foods?search=palak or GET /foods?ids=a,b
  router.get('/', async (req, res, next) => {
    try {
      const foods = await findFoods(parseBody(foodSearchQuerySchema, req.query));
      res.json({ foods: foods.map((food) => ({ id: food._id.toString(), name: shownFoodName(food) })) });
    } catch (err) {
      next(err);
    }
  });

  // POST /foods/wanted: foods for "Foods I want", with why one cannot be picked. Reads only. The body is never logged.
  router.post('/wanted', async (req, res, next) => {
    try {
      const { search, ids, ...answers } = parseBody(wantedFoodsRequestSchema, req.body);
      if (ids?.length === 0) return void res.json({ foods: [] });
      const found = await findFoods(ids ? { ids } : { search: search! });
      const { dislikes = [] } = (await readProfile(req.user!.sub, ['dislikes'])) ?? {};
      const blocked = await whyNotWanted(found.map((f) => f._id.toString()), { ...answers, dislikes });
      res.json({ foods: found.map((food) => ({ id: food._id.toString(), name: shownFoodName(food), blocked: blocked.get(food._id.toString()) ?? null })) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
