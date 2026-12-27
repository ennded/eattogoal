import { Router } from 'express';
import { dietFits, foodAllergens, recipeFeedbackRequestSchema, seasoningAllergens, shownFoodName, type Allergen, type RecipeDetailResponse, type UserDietType } from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { RecipeFeedbackModel } from '../../models/RecipeFeedback.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { notEligibleError } from '../../services/planner/plannerContext.js';
import { withCurrentSafety } from '../../services/planner/recipeSafety.js';
import { plainSeasonings, toFoodSource } from '../admin/recipeComputation.js';
import { parseBody } from '../admin/validateBody.js';

/** Shown for an ingredient whose food was deleted, so the list still has every line of the recipe. */
const REMOVED_FOOD = 'An ingredient we no longer list';

export function createRecipesRouter({ jwtSecret }: { jwtSecret: string }): Router {
  const router = Router();
  router.use(requireAuth(jwtSecret));
  router.param('id', validateObjectIdParam);

  // GET /recipes/:id: an approved recipe, or a retired one that is in one of this user's own plans.
  // Drafts are never shown: they are not reviewed yet.
  router.get('/:id', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const profile = await ProfileModel.findOne({ userId }, { healthEligible: 1, allergens: 1, dietType: 1 }).lean();
      if (profile?.healthEligible === false) throw notEligibleError();
      const recipe = await RecipeModel.findById(req.params.id).lean();
      const visible =
        recipe &&
        (recipe.status === 'approved' ||
          (recipe.status === 'retired' && (await MealPlanModel.exists({ userId, 'days.meals.recipeId': recipe._id }))));
      if (!recipe || !visible) throw new ApiError(404, 'NOT_FOUND', 'Recipe not found');

      const foods = await FoodModel.find({ _id: { $in: recipe.ingredients.map((i) => i.foodId) } }).lean();
      const names = new Map(foods.map((f) => [f._id.toString(), shownFoodName(f)]));
      // The same rules as the planner: what it treats as an allergen is always in one of the two lists.
      const allergies = (profile?.allergens ?? []) as Allergen[];
      const seasonings = plainSeasonings(recipe.seasonings);
      const safe = withCurrentSafety(
        {
          ingredients: recipe.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })),
          allergens: recipe.computed.allergens,
          jainSafe: recipe.computed.jainSafe,
          seasonings,
          steps: recipe.steps ?? [],
        },
        Object.fromEntries(foods.map((f) => [f._id.toString(), toFoodSource(f)])),
        allergies,
      );
      const leaveOut = safe.leaveOut ?? [];
      const allergyAlert = allergies.filter((a) => safe.allergens.includes(a));
      const dietType = profile?.dietType as UserDietType | undefined;
      const dietOk = !dietType || dietFits({ dietType: recipe.computed.dietType, jainSafe: safe.jainSafe }, { dietType });
      const hidden = seasoningAllergens(seasonings?.filter((s) => !leaveOut.some((id) => id === s.id)) ?? null);
      const certain = new Set<Allergen>([...foods.flatMap(foodAllergens), ...hidden.contains]);
      const mayContain = hidden.mayContain.filter((a) => !certain.has(a));
      for (const saved of safe.allergens) if (!mayContain.includes(saved)) certain.add(saved);
      const { kcal, protein, carbs, fat, fibre } = recipe.computed.nutrition;
      const body: RecipeDetailResponse = {
        id: recipe._id.toString(),
        name: recipe.name,
        cookMinutes: recipe.cookMinutes ?? null,
        steps: safe.steps,
        ingredients: recipe.ingredients.map((i) => ({
          foodId: i.foodId.toString(),
          name: names.get(i.foodId.toString()) ?? REMOVED_FOOD,
          rawGrams: i.rawGrams,
        })),
        allergens: [...certain].sort(),
        mayContain,
        ...(leaveOut.length > 0 ? { leaveOut } : {}),
        ...(allergyAlert.length > 0 ? { allergyAlert } : {}),
        ...(dietOk ? {} : { dietAlert: dietType }),
        nutrition: { kcal, protein, carbs, fat, fibre },
      };
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // POST /recipes/:id/feedback: always adds a row, the newest one counts
  router.post('/:id/feedback', async (req, res, next) => {
    try {
      const data = parseBody(recipeFeedbackRequestSchema, req.body);
      const recipe = await RecipeModel.findOne({ _id: req.params.id, status: 'approved' }).lean();
      if (!recipe) throw new ApiError(404, 'NOT_FOUND', 'Recipe not found');
      if (data.ingredientId && !recipe.ingredients.some((i) => i.foodId.equals(data.ingredientId!))) {
        throw new ApiError(400, 'UNKNOWN_INGREDIENT', 'This food is not in the recipe');
      }

      const feedback = await RecipeFeedbackModel.create({ userId: req.user!.sub, recipeId: recipe._id, ...data });
      res.status(201).json({
        id: feedback._id.toString(),
        recipeId: recipe._id.toString(),
        rating: feedback.rating,
        reason: feedback.reason ?? null,
        ingredientId: feedback.ingredientId?.toString() ?? null,
        createdAt: feedback.createdAt.toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
