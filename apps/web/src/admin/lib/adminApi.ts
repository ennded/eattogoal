import { z } from 'zod';
import {
  foodInputSchema,
  foodSchema,
  foodUpdateSchema,
  groceryItemInputSchema,
  groceryItemSchema,
  portionMeasureSchema,
  priceListResponseSchema,
  priceRowSchema,
  recipeInputSchema,
  recipeSchema,
  recipeUpdateSchema,
  savePriceRequestSchema,
  type Food,
  type FoodInput,
  type FoodUpdate,
  type GroceryItem,
  type GroceryItemInput,
  type PortionMeasure,
  type PriceListResponse,
  type PricePackInput,
  type PriceRow,
  type Recipe,
  type RecipeInput,
  type RecipeUpdate,
} from '@eat2goal/shared';
import { apiFetch } from '../../lib/api';

const foodsListResponseSchema = z.object({
  items: z.array(foodSchema),
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
});

const recipesListResponseSchema = z.object({
  items: z.array(recipeSchema),
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
});

const portionMeasuresListResponseSchema = z.object({
  items: z.array(portionMeasureSchema),
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
});

const groceryItemsListResponseSchema = z.object({
  items: z.array(groceryItemSchema),
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
});

async function adminFetch(path: string, init?: RequestInit): Promise<unknown> {
  return apiFetch(`/admin${path}`, init);
}

async function adminFetchJson(path: string, init: RequestInit): Promise<unknown> {
  return adminFetch(path, {
    ...init,
    headers: { ...(init.headers ?? {}), 'Content-Type': 'application/json' },
  });
}

export async function fetchAdminFoods(): Promise<Food[]> {
  const body = await adminFetch('/foods?pageSize=100');
  return foodsListResponseSchema.parse(body).items;
}

export async function createFood(input: FoodInput): Promise<Food> {
  const body = await adminFetchJson('/foods', {
    method: 'POST',
    body: JSON.stringify(foodInputSchema.parse(input)),
  });
  return foodSchema.parse(body);
}

export async function updateFood(id: string, update: FoodUpdate): Promise<Food> {
  const body = await adminFetchJson(`/foods/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(foodUpdateSchema.parse(update)),
  });
  return foodSchema.parse(body);
}

export async function deleteFood(id: string): Promise<void> {
  await adminFetch(`/foods/${id}`, { method: 'DELETE' });
}

export async function fetchAdminRecipes(): Promise<Recipe[]> {
  const body = await adminFetch('/recipes?pageSize=100');
  return recipesListResponseSchema.parse(body).items;
}

export async function createRecipe(input: RecipeInput): Promise<Recipe> {
  const body = await adminFetchJson('/recipes', {
    method: 'POST',
    body: JSON.stringify(recipeInputSchema.parse(input)),
  });
  return recipeSchema.parse(body);
}

/** Only the fields sent are changed. The API puts an edited recipe back to draft for review. */
export async function updateRecipe(id: string, update: RecipeUpdate): Promise<Recipe> {
  const body = await adminFetchJson(`/recipes/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(recipeUpdateSchema.parse(update)),
  });
  return recipeSchema.parse(body);
}

export async function approveRecipe(id: string): Promise<Recipe> {
  const body = await adminFetch(`/recipes/${id}/approve`, { method: 'POST' });
  return recipeSchema.parse(body);
}

export async function retireRecipe(id: string): Promise<Recipe> {
  const body = await adminFetch(`/recipes/${id}/retire`, { method: 'POST' });
  return recipeSchema.parse(body);
}

export async function fetchAdminPortionMeasures(): Promise<PortionMeasure[]> {
  const body = await adminFetch('/portion-measures?pageSize=100');
  return portionMeasuresListResponseSchema.parse(body).items;
}

export async function fetchAdminGroceryItems(): Promise<GroceryItem[]> {
  const body = await adminFetch('/grocery-items?pageSize=100');
  return groceryItemsListResponseSchema.parse(body).items;
}

export async function fetchPrices(): Promise<PriceListResponse> {
  return priceListResponseSchema.parse(await adminFetch('/prices'));
}

/** All packs of the item. The server works out the grams, marks the price as real and dates it today. */
export async function savePrice(id: string, packs: PricePackInput[]): Promise<PriceRow> {
  const body = await adminFetchJson(`/prices/${id}`, {
    method: 'PUT',
    body: JSON.stringify(savePriceRequestSchema.parse({ packs })),
  });
  return priceRowSchema.parse(body);
}

export async function confirmPrice(id: string): Promise<PriceRow> {
  return priceRowSchema.parse(await adminFetch(`/prices/${id}/still-correct`, { method: 'POST' }));
}

/** priceSource is optional here: the server saves 'manual' when it is left out. */
export async function createGroceryItem(
  input: Omit<GroceryItemInput, 'priceSource'> & Partial<Pick<GroceryItemInput, 'priceSource'>>,
): Promise<GroceryItem> {
  const body = await adminFetchJson('/grocery-items', {
    method: 'POST',
    body: JSON.stringify(groceryItemInputSchema.parse(input)),
  });
  return groceryItemSchema.parse(body);
}
