import { Router } from 'express';
import { adminFoodsRouter } from './foods.js';
import { adminRecipesRouter } from './recipes.js';
import { adminPortionMeasuresRouter } from './portionMeasures.js';
import { createAdminGroceryItemsRouter } from './groceryItems.js';
import { createAdminPricesRouter } from './prices.js';

export function createAdminRouter({ now = () => new Date() }: { now?: () => Date } = {}): Router {
  const adminRouter = Router();
  adminRouter.use(adminFoodsRouter);
  adminRouter.use(adminRecipesRouter);
  adminRouter.use(adminPortionMeasuresRouter);
  adminRouter.use(createAdminGroceryItemsRouter({ now }));
  adminRouter.use(createAdminPricesRouter({ now }));
  return adminRouter;
}
