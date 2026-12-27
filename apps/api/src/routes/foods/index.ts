import { Router } from 'express';
import { foodSearchQuerySchema, shownFoodName } from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { parseBody } from '../admin/validateBody.js';

const MAX_RESULTS = 20;
const escapeRegExp = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Food names for the "I avoid" list. Names only: the numbers of a food are for admins. */
export function createFoodsRouter({ jwtSecret }: { jwtSecret: string }): Router {
  const router = Router();
  router.use(requireAuth(jwtSecret));

  // GET /foods?search=palak or GET /foods?ids=a,b
  router.get('/', async (req, res, next) => {
    try {
      const query = parseBody(foodSearchQuerySchema, req.query);
      let filter: Record<string, unknown>;
      if ('ids' in query) filter = { _id: { $in: query.ids } };
      else {
        // The start of any word, in the English or a local name.
        const words = new RegExp(`(^|[^\\p{L}\\p{M}])${escapeRegExp(query.search)}`, 'iu');
        filter = { $or: [{ name: words }, { displayName: words }, { localNames: words }] };
      }
      const search = FoodModel.find(filter).select('name displayName certifiedGlutenFree').sort({ name: 1, _id: 1 });
      const foods = await ('ids' in query ? search : search.limit(MAX_RESULTS)).lean();
      res.json({ foods: foods.map((food) => ({ id: food._id.toString(), name: shownFoodName(food) })) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
