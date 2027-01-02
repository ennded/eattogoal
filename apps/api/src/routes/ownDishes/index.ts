import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  MAX_OWN_DISHES,
  MAX_OWN_DISH_NAME,
  foodSearchQuerySchema,
  mealSideSchema,
  previewOwnDishRequestSchema,
  saveOwnDishRequestSchema,
  seasoningsToMasala,
  type OwnDishCopy,
  type OwnDishList,
  type OwnDishResponse,
  type SaveOwnDishRequest,
} from '@eat2goal/shared';
import { OWN_DISH_PREVIEWS_PER_USER, OWN_DISH_SAVES_PER_USER } from '../../config/constants.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { createUserLimiter } from '../../middleware/rateLimiter.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { FoodModel } from '../../models/Food.js';
import { OwnDishModel } from '../../models/OwnDish.js';
import { loadFoods, ownDishNumbers, toIngredients, toOwnDishFood } from '../../services/ownDishes/ownDishNumbers.js';
import { findVisibleRecipe, removeUnusedDishes, type SavedOwnDish } from '../../services/ownDishes/ownDishStore.js';
import { MEAL_SIDE_FOOD_NAMES, loadMealSides } from '../../services/planner/mealSides.js';
import { plainSeasonings, toFoodSource } from '../admin/recipeComputation.js';
import { parseBody } from '../admin/validateBody.js';
import { findFoods } from '../foods/index.js';
import { assertNotOutOfScope } from '../plans/planHelpers.js';

const copyQuerySchema = z.object({ sides: z.string().transform((text) => text.split(',')).pipe(z.array(mealSideSchema).max(2)).optional() });
const REMOVED_FOOD = 'An ingredient we no longer list';

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Dish not found');
const plainIngredients = (dish: SavedOwnDish) => dish.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams }));

/** The user's own dishes. Private: every query has the user's id, so a dish of someone else is "not found". */
export function createOwnDishesRouter({ jwtSecret }: { jwtSecret: string }): Router {
  const router = Router();
  router.use(requireAuth(jwtSecret));
  router.param('id', validateObjectIdParam);
  const previewLimit = createUserLimiter(OWN_DISH_PREVIEWS_PER_USER);
  const saveLimit = createUserLimiter(OWN_DISH_SAVES_PER_USER);
  /** Someone who gets the doctor message sees no food numbers here either. */
  const inScope: RequestHandler = (req, _res, next) => void assertNotOutOfScope(req.user!.sub).then(() => next(), next);

  async function toBody(userId: string, dish: SavedOwnDish): Promise<OwnDishResponse> {
    const foods = await loadFoods(dish.items.map((i) => i.foodId.toString()));
    return {
      id: dish._id.toString(),
      name: dish.name,
      mealTypes: [...dish.mealTypes],
      servings: dish.servings,
      items: dish.items.flatMap(({ foodId, amount, unit }) => {
        const food = foods.get(foodId.toString());
        return food ? [{ ...toOwnDishFood(food), amount, unit }] : [];
      }),
      missing: dish.items.filter((i) => !foods.has(i.foodId.toString())).map(() => REMOVED_FOOD),
      masala: dish.masala,
      numbers: await ownDishNumbers(userId, plainIngredients(dish), dish.masala, foods),
    };
  }

  /** Saves a new dish. The same request again gives the dish it saved the first time. */
  async function create(userId: string, body: SaveOwnDishRequest): Promise<SavedOwnDish> {
    const { saveKey, name, mealTypes, servings, items, masala } = body;
    const foods = await loadFoods(items.map((i) => i.foodId));
    const ingredients = toIngredients(items, servings, foods);
    const { nutrition, costPerServing, dietType, jainSafe, allergens, mayContain } = await ownDishNumbers(userId, ingredients, masala, foods);
    try {
      const dish = await OwnDishModel.create({
        userId, saveKey, name, mealTypes, servings, items, masala, ingredients,
        computed: { nutrition, costPerServing, dietType, jainSafe, allergens: [...allergens, ...mayContain].sort() },
      });
      return dish.toObject() as SavedOwnDish;
    } catch (err) {
      const saved = (err as { code?: number }).code === 11000 ? await bySaveKey(userId, saveKey) : null;
      if (!saved) throw err;
      return saved;
    }
  }
  const bySaveKey = (userId: string, saveKey: string) => OwnDishModel.findOne({ userId, saveKey: { $eq: saveKey } }).lean<SavedOwnDish>();

  // GET /own-dishes: "My dishes", the newest first
  router.get('/', inScope, async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const dishes = await OwnDishModel.find({ userId, hidden: { $ne: true } }).sort({ _id: -1 }).lean<SavedOwnDish[]>();
      const foods = await loadFoods(dishes.flatMap((d) => d.ingredients.map((i) => i.foodId.toString())));
      const body: OwnDishList = {
        dishes: await Promise.all(
          dishes.map(async (dish) => ({
            id: dish._id.toString(),
            name: dish.name,
            mealTypes: [...dish.mealTypes],
            nutrition: dish.computed.nutrition,
            costPerServing: dish.computed.costPerServing,
            blocked: (await ownDishNumbers(userId, plainIngredients(dish), dish.masala, foods)).fit.blocked,
          })),
        ),
        max: MAX_OWN_DISHES,
      };
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // GET /own-dishes/foods?search=palak: foods on our list, with the home measures that have a checked weight
  router.get('/foods', async (req, res, next) => {
    try {
      const found = await findFoods(parseBody(foodSearchQuerySchema, req.query));
      res.json({ foods: found.map((food) => toOwnDishFood(food as Parameters<typeof toOwnDishFood>[0])) });
    } catch (err) {
      next(err);
    }
  });

  // GET /own-dishes/copy/:id?sides=: "Change this dish". One serving of a recipe as the start of an own dish. Saves nothing.
  router.get<{ id: string }>('/copy/:id', inScope, async (req, res, next) => {
    try {
      const wanted = [...new Set(parseBody(copyQuerySchema, req.query).sides ?? [])];
      const recipe = await findVisibleRecipe(req.params.id, req.user!.sub);
      if (!recipe) throw notFound();
      const sideFoods = wanted.length > 0 ? await FoodModel.find({ name: { $in: MEAL_SIDE_FOOD_NAMES } }).lean() : [];
      const sides = (await loadMealSides(sideFoods.map((f) => ({ id: f._id.toString(), ...toFoodSource(f) })))).filter((s) => wanted.includes(s.id));
      if (sides.length < wanted.length) throw notFound();

      const grams = new Map<string, number>();
      for (const { foodId, rawGrams } of [...recipe.ingredients, ...sides.flatMap((s) => s.ingredients)]) {
        // 0 g: optional. It is not in the numbers of the recipe, so it is not in the copy.
        if (rawGrams > 0) grams.set(foodId.toString(), (grams.get(foodId.toString()) ?? 0) + rawGrams);
      }
      const foods = await loadFoods([...grams.keys()]);
      const body: OwnDishCopy = {
        name: [recipe.name, ...(sides.length > 0 ? [`with ${sides.map((s) => s.name).join(' and ')}`] : [])].join(' ').slice(0, MAX_OWN_DISH_NAME).trim(),
        mealTypes: [...recipe.mealTypes],
        servings: 1,
        items: [...grams].flatMap(([id, rawGrams]) => {
          const food = foods.get(id);
          return food ? [{ ...toOwnDishFood(food), amount: Math.round(rawGrams * 100) / 100, unit: 'g' as const }] : [];
        }),
        missing: [...grams.keys()].filter((id) => !foods.has(id)).map(() => REMOVED_FOOD),
        masala: seasoningsToMasala(plainSeasonings(recipe.seasonings)),
        optionalItems: [...(recipe.optionalItems ?? [])],
      };
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // POST /own-dishes/preview: the numbers of one serving while the user types. Saves nothing.
  router.post('/preview', previewLimit, inScope, async (req, res, next) => {
    try {
      const { items, servings, masala } = parseBody(previewOwnDishRequestSchema, req.body);
      const foods = await loadFoods(items.map((i) => i.foodId));
      res.json(await ownDishNumbers(req.user!.sub, toIngredients(items, servings, foods), masala, foods));
    } catch (err) {
      next(err);
    }
  });

  // GET /own-dishes/:id
  router.get<{ id: string }>('/:id', inScope, async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const dish = await OwnDishModel.findOne({ _id: req.params.id, userId, hidden: { $ne: true } }).lean<SavedOwnDish>();
      if (!dish) throw notFound();
      res.json(await toBody(userId, dish));
    } catch (err) {
      next(err);
    }
  });

  // POST /own-dishes
  router.post('/', saveLimit, inScope, async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const body = parseBody(saveOwnDishRequestSchema, req.body);
      const before = await bySaveKey(userId, body.saveKey);
      if (!before && (await OwnDishModel.countDocuments({ userId, hidden: { $ne: true } })) >= MAX_OWN_DISHES) {
        throw new ApiError(409, 'TOO_MANY_DISHES', `You can save ${MAX_OWN_DISHES} dishes. Delete one first.`);
      }
      res.status(201).json(await toBody(userId, before ?? (await create(userId, body))));
    } catch (err) {
      next(err);
    }
  });

  // PUT /own-dishes/:id: saves a NEW dish and hides the old one, which stays in the plans that have it. So the id changes.
  router.put<{ id: string }>('/:id', saveLimit, inScope, async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const body = parseBody(saveOwnDishRequestSchema, req.body);
      const mine = { _id: req.params.id, userId, hidden: { $ne: true } };
      let dish = await bySaveKey(userId, body.saveKey);
      if (!dish) {
        if (!(await OwnDishModel.exists(mine))) throw notFound();
        dish = await create(userId, body);
      }
      // When two phones edit it at the same moment, both new dishes stay: nothing the user typed is lost.
      if (!dish._id.equals(req.params.id)) await OwnDishModel.updateOne(mine, { $set: { hidden: true } });
      await removeUnusedDishes(userId);
      res.json(await toBody(userId, dish));
    } catch (err) {
      next(err);
    }
  });

  // DELETE /own-dishes/:id: it goes from "My dishes". A plan that has it keeps it.
  router.delete<{ id: string }>('/:id', saveLimit, async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const { matchedCount } = await OwnDishModel.updateOne({ _id: req.params.id, userId, hidden: { $ne: true } }, { $set: { hidden: true } });
      if (matchedCount === 0) throw notFound();
      await removeUnusedDishes(userId);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
