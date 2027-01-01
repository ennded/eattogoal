import { Router } from 'express';
import type { HydratedDocument } from 'mongoose';
import {
  groceryItemInputSchema,
  groceryItemUpdateSchema,
  type GroceryItem,
} from '@eat2goal/shared';
import { GroceryItemModel, type GroceryItemDocument } from '../../models/GroceryItem.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { paginationQuerySchema, parseQuery } from './pagination.js';
import { recomputeRecipeCosts } from './recipeComputation.js';
import { parseBody } from './validateBody.js';

function toGroceryItemDto(doc: HydratedDocument<GroceryItemDocument>): GroceryItem {
  return {
    id: doc._id.toString(),
    name: doc.name,
    foodIds: doc.foodIds.map((id) => id.toString()),
    packSizes: doc.packSizes.map(({ label, grams }) => ({ label, grams })),
    shelfLifeDays: doc.shelfLifeDays,
    pricePer100g: doc.pricePer100g,
    priceSource: doc.priceSource,
  };
}

async function findGroceryItemOrFail(id: string): Promise<HydratedDocument<GroceryItemDocument>> {
  const doc = await GroceryItemModel.findById(id);
  if (!doc) {
    throw new ApiError(404, 'NOT_FOUND', `Grocery item "${id}" was not found`);
  }

  return doc;
}

/** The items themselves. Prices are kept up to date on the Prices page (prices.ts). */
export function createAdminGroceryItemsRouter({ now }: { now: () => Date }): Router {
  const adminGroceryItemsRouter = Router();
  adminGroceryItemsRouter.param('id', validateObjectIdParam);

  adminGroceryItemsRouter.get('/grocery-items', async (req, res, next) => {
    try {
      const { page, pageSize, q } = parseQuery(paginationQuerySchema, req.query);
      const filter = q ? { $text: { $search: q } } : {};

      const [docs, total] = await Promise.all([
        GroceryItemModel.find(filter)
          .sort({ name: 1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize),
        GroceryItemModel.countDocuments(filter),
      ]);

      res.json({ items: docs.map(toGroceryItemDto), page, pageSize, total });
    } catch (error) {
      next(error);
    }
  });

  adminGroceryItemsRouter.post('/grocery-items', async (req, res, next) => {
    try {
      const input = parseBody(groceryItemInputSchema, req.body);
      const doc = await GroceryItemModel.create({ ...input, ...(input.priceSource === 'manual' ? { priceCheckedAt: now() } : {}) });
      res.status(201).json(toGroceryItemDto(doc));
    } catch (error) {
      next(error);
    }
  });

  adminGroceryItemsRouter.get('/grocery-items/:id', async (req, res, next) => {
    try {
      const doc = await findGroceryItemOrFail(req.params.id);
      res.json(toGroceryItemDto(doc));
    } catch (error) {
      next(error);
    }
  });

  adminGroceryItemsRouter.patch('/grocery-items/:id', async (req, res, next) => {
    try {
      const update = parseBody(groceryItemUpdateSchema, req.body);
      const doc = await findGroceryItemOrFail(req.params.id);
      const foodIdsBefore = [...doc.foodIds];
      doc.set(update);
      if (update.pricePer100g !== undefined || update.packSizes) {
        // The saved pack prices belong to the old packs and the old price.
        doc.packSizes = doc.packSizes.map(({ label, grams }) => ({ label, grams }));
      }
      if (update.pricePer100g !== undefined || update.priceSource) {
        doc.priceCheckedAt = doc.priceSource === 'manual' ? now() : undefined;
      }
      await doc.save();
      // Recipes store their cost. Foods that were just unlinked from this item count too: their price changed as well.
      await recomputeRecipeCosts([...foodIdsBefore, ...doc.foodIds]);
      res.json(toGroceryItemDto(doc));
    } catch (error) {
      next(error);
    }
  });

  adminGroceryItemsRouter.delete('/grocery-items/:id', async (req, res, next) => {
    try {
      const doc = await findGroceryItemOrFail(req.params.id);
      await doc.deleteOne();
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  return adminGroceryItemsRouter;
}
