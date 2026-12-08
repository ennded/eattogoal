import { Router } from 'express';
import { adminFoodsRouter } from './foods.js';
import { adminRecipesRouter } from './recipes.js';
import { adminPortionMeasuresRouter } from './portionMeasures.js';
import { adminGroceryItemsRouter } from './groceryItems.js';

export const adminRouter = Router();

adminRouter.use(adminFoodsRouter);
adminRouter.use(adminRecipesRouter);
adminRouter.use(adminPortionMeasuresRouter);
adminRouter.use(adminGroceryItemsRouter);
