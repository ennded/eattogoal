import { Router } from 'express';
import { z } from 'zod';
import type { HydratedDocument } from 'mongoose';
import {
  foodInputSchema,
  foodUpdateSchema,
  dietTypeSchema,
  foodCategorySchema,
  type Food,
} from '@eat2goal/shared';
import { FoodModel, type FoodDocument } from '../../models/Food.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { paginationQuerySchema, parseQuery } from './pagination.js';
import { parseBody } from './validateBody.js';
import { recomputeRecipesUsingFood } from './recipeComputation.js';

export const adminFoodsRouter = Router();
adminFoodsRouter.param('id', validateObjectIdParam);

const listQuerySchema = paginationQuerySchema.extend({
  category: foodCategorySchema.optional(),
  dietType: dietTypeSchema.optional(),
  verified: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

function toFoodDto(doc: HydratedDocument<FoodDocument>): Food {
  return {
    id: doc._id.toString(),
    name: doc.name,
    displayName: doc.displayName,
    localNames: doc.localNames,
    category: doc.category,
    per100g: doc.per100g,
    yieldFactor: doc.yieldFactor,
    densityGPerMl: doc.densityGPerMl,
    gramsPerPiece: doc.gramsPerPiece,
    gramsPerBunch: doc.gramsPerBunch,
    ediblePart: doc.ediblePart,
    dietType: doc.dietType,
    jainSafe: doc.jainSafe,
    allergens: doc.allergens,
    certifiedGlutenFree: doc.certifiedGlutenFree,
    source: doc.source,
    verified: doc.verified,
  };
}

async function findFoodOrFail(id: string): Promise<HydratedDocument<FoodDocument>> {
  const doc = await FoodModel.findById(id);
  if (!doc) {
    throw new ApiError(404, 'NOT_FOUND', `Food "${id}" was not found`);
  }

  return doc;
}

adminFoodsRouter.get('/foods', async (req, res, next) => {
  try {
    const { page, pageSize, q, category, dietType, verified } = parseQuery(
      listQuerySchema,
      req.query,
    );
    const filter: Record<string, unknown> = {};
    if (q) filter.$text = { $search: q };
    if (category) filter.category = category;
    if (dietType) filter.dietType = dietType;
    if (verified !== undefined) filter.verified = verified;

    const [docs, total] = await Promise.all([
      FoodModel.find(filter)
        .sort({ name: 1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize),
      FoodModel.countDocuments(filter),
    ]);

    res.json({ items: docs.map(toFoodDto), page, pageSize, total });
  } catch (error) {
    next(error);
  }
});

adminFoodsRouter.post('/foods', async (req, res, next) => {
  try {
    const input = parseBody(foodInputSchema, req.body);
    const doc = await FoodModel.create(input);
    res.status(201).json(toFoodDto(doc));
  } catch (error) {
    next(error);
  }
});

adminFoodsRouter.get('/foods/:id', async (req, res, next) => {
  try {
    const doc = await findFoodOrFail(req.params.id);
    res.json(toFoodDto(doc));
  } catch (error) {
    next(error);
  }
});

adminFoodsRouter.patch('/foods/:id', async (req, res, next) => {
  try {
    const update = parseBody(foodUpdateSchema, req.body);
    const doc = await findFoodOrFail(req.params.id);
    doc.set(update);
    await doc.save();
    // Recipes store computed numbers and allergens: compute them again from the new food values.
    const { skipped } = await recomputeRecipesUsingFood(doc._id);
    if (skipped.length > 0) req.log.warn({ foodId: doc._id, skipped }, 'Recipes not recalculated: a food or measure is missing');
    res.json(toFoodDto(doc));
  } catch (error) {
    next(error);
  }
});

adminFoodsRouter.delete('/foods/:id', async (req, res, next) => {
  try {
    const doc = await findFoodOrFail(req.params.id);
    await doc.deleteOne();
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});
