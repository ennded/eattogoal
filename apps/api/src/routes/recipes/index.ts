import { Router } from 'express';
import { recipeFeedbackRequestSchema } from '@eat2goal/shared';
import { RecipeModel } from '../../models/Recipe.js';
import { RecipeFeedbackModel } from '../../models/RecipeFeedback.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { parseBody } from '../admin/validateBody.js';

export function createRecipesRouter({ jwtSecret }: { jwtSecret: string }): Router {
  const router = Router();
  router.use(requireAuth(jwtSecret));
  router.param('id', validateObjectIdParam);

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
