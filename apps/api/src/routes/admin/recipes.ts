import { Router } from 'express';
import type { HydratedDocument } from 'mongoose';
import {
  recipeInputSchema,
  recipeStatusSchema,
  recipeUpdateSchema,
  type Recipe,
} from '@eat2goal/shared';
import { RecipeModel, type RecipeDocument } from '../../models/Recipe.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { paginationQuerySchema, parseQuery } from './pagination.js';
import { parseBody } from './validateBody.js';
import { computeRecipeComputedFields, plainSeasonings } from './recipeComputation.js';

export const adminRecipesRouter = Router();
adminRecipesRouter.param('id', validateObjectIdParam);

const listQuerySchema = paginationQuerySchema.extend({
  status: recipeStatusSchema.optional(),
});

function toRecipeDto(doc: HydratedDocument<RecipeDocument>): Recipe {
  return {
    id: doc._id.toString(),
    name: doc.name,
    ingredients: doc.ingredients.map((ingredient) => ({
      foodId: ingredient.foodId.toString(),
      rawGrams: ingredient.rawGrams,
    })),
    mealTypes: doc.mealTypes,
    regions: doc.regions,
    styles: doc.styles,
    tags: doc.tags,
    servingMeasure: {
      portionMeasureId: doc.servingMeasure.portionMeasureId.toString(),
      quantity: doc.servingMeasure.quantity,
    },
    status: doc.status,
    steps: [...doc.steps],
    cookMinutes: doc.cookMinutes ?? null,
    seasonings: plainSeasonings(doc.seasonings),
    hidden: doc.hidden ?? false,
    ...(doc.mainSide ? { mainSide: doc.mainSide } : {}),
    ...(doc.sameDish ? { sameDish: doc.sameDish } : {}),
    ...(doc.source ? { source: { name: doc.source.name, url: doc.source.url } } : {}),
    ...(doc.optionalItems?.length ? { optionalItems: [...doc.optionalItems] } : {}),
    ...(doc.plainOil ? { plainOil: true } : {}),
    ...(doc.onlyIfPicked ? { onlyIfPicked: doc.onlyIfPicked } : {}),
    computed: doc.computed,
  };
}

async function findRecipeOrFail(id: string): Promise<HydratedDocument<RecipeDocument>> {
  const doc = await RecipeModel.findById(id);
  if (!doc) {
    throw new ApiError(404, 'NOT_FOUND', `Recipe "${id}" was not found`);
  }

  return doc;
}

adminRecipesRouter.get('/recipes', async (req, res, next) => {
  try {
    const { page, pageSize, q, status } = parseQuery(listQuerySchema, req.query);
    const filter: Record<string, unknown> = {};
    if (status) {
      filter.status = status;
    }
    if (q) {
      filter.$text = { $search: q };
    }

    const [docs, total] = await Promise.all([
      RecipeModel.find(filter)
        .sort({ name: 1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize),
      RecipeModel.countDocuments(filter),
    ]);

    res.json({ items: docs.map(toRecipeDto), page, pageSize, total });
  } catch (error) {
    next(error);
  }
});

adminRecipesRouter.post('/recipes', async (req, res, next) => {
  try {
    const input = parseBody(recipeInputSchema, req.body);
    const computed = await computeRecipeComputedFields(
      input.ingredients,
      input.servingMeasure.portionMeasureId,
      input.seasonings,
    );
    const doc = await RecipeModel.create({ ...input, computed });
    res.status(201).json(toRecipeDto(doc));
  } catch (error) {
    next(error);
  }
});

adminRecipesRouter.get('/recipes/:id', async (req, res, next) => {
  try {
    const doc = await findRecipeOrFail(req.params.id);
    res.json(toRecipeDto(doc));
  } catch (error) {
    next(error);
  }
});

adminRecipesRouter.patch('/recipes/:id', async (req, res, next) => {
  try {
    const update = parseBody(recipeUpdateSchema, req.body);
    const doc = await findRecipeOrFail(req.params.id);
    doc.set(update);

    const ingredients = doc.ingredients.map((ingredient) => ({
      foodId: ingredient.foodId.toString(),
      rawGrams: ingredient.rawGrams,
    }));
    doc.computed = await computeRecipeComputedFields(
      ingredients,
      doc.servingMeasure.portionMeasureId.toString(),
      plainSeasonings(doc.seasonings),
    );

    await doc.save();
    res.json(toRecipeDto(doc));
  } catch (error) {
    next(error);
  }
});

adminRecipesRouter.delete('/recipes/:id', async (req, res, next) => {
  try {
    const doc = await findRecipeOrFail(req.params.id);
    await doc.deleteOne();
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

adminRecipesRouter.post('/recipes/:id/approve', async (req, res, next) => {
  try {
    const doc = await findRecipeOrFail(req.params.id);
    doc.status = 'approved';
    await doc.save();
    res.json(toRecipeDto(doc));
  } catch (error) {
    next(error);
  }
});

adminRecipesRouter.post('/recipes/:id/retire', async (req, res, next) => {
  try {
    const doc = await findRecipeOrFail(req.params.id);
    doc.status = 'retired';
    await doc.save();
    res.json(toRecipeDto(doc));
  } catch (error) {
    next(error);
  }
});
