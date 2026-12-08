import { z } from 'zod';
import {
  foodInputSchema,
  foodSchema,
  foodUpdateSchema,
  groceryItemInputSchema,
  groceryItemSchema,
  portionMeasureSchema,
  recipeInputSchema,
  recipeSchema,
  type Food,
  type FoodInput,
  type FoodUpdate,
  type GroceryItem,
  type GroceryItemInput,
  type PortionMeasure,
  type Recipe,
  type RecipeInput,
} from '@eat2goal/shared';

const ADMIN_KEY_STORAGE_KEY = 'eat2goal.adminApiKey';

export function getAdminKey(): string {
  try {
    return sessionStorage.getItem(ADMIN_KEY_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setAdminKey(key: string): void {
  try {
    sessionStorage.setItem(ADMIN_KEY_STORAGE_KEY, key);
  } catch {
    // sessionStorage unavailable (e.g. privacy mode) - admin key just won't persist across reloads
  }
}

/** TODO Feature 4: remove this stand-in once real admin login replaces the pasted-in key. */
export function clearAdminKey(): void {
  try {
    sessionStorage.removeItem(ADMIN_KEY_STORAGE_KEY);
  } catch {
    // sessionStorage unavailable - nothing to clear
  }
}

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

async function adminFetch(path: string, adminKey: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`/api/v1/admin${path}`, {
    ...init,
    headers: {
      ...init?.headers,
      'x-admin-api-key': adminKey,
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(
      body?.error?.message ?? `Admin request to ${path} failed with status ${response.status}`,
    );
  }

  if (response.status === 204) {
    return undefined;
  }

  return response.json();
}

async function adminFetchJson(path: string, adminKey: string, init: RequestInit): Promise<unknown> {
  return adminFetch(path, adminKey, {
    ...init,
    headers: { ...init.headers, 'Content-Type': 'application/json' },
  });
}

export async function fetchAdminFoods(adminKey: string): Promise<Food[]> {
  const body = await adminFetch('/foods?pageSize=100', adminKey);
  return foodsListResponseSchema.parse(body).items;
}

export async function createFood(adminKey: string, input: FoodInput): Promise<Food> {
  const body = await adminFetchJson('/foods', adminKey, {
    method: 'POST',
    body: JSON.stringify(foodInputSchema.parse(input)),
  });
  return foodSchema.parse(body);
}

export async function updateFood(adminKey: string, id: string, update: FoodUpdate): Promise<Food> {
  const body = await adminFetchJson(`/foods/${id}`, adminKey, {
    method: 'PATCH',
    body: JSON.stringify(foodUpdateSchema.parse(update)),
  });
  return foodSchema.parse(body);
}

export async function deleteFood(adminKey: string, id: string): Promise<void> {
  await adminFetch(`/foods/${id}`, adminKey, { method: 'DELETE' });
}

export async function fetchAdminRecipes(adminKey: string): Promise<Recipe[]> {
  const body = await adminFetch('/recipes?pageSize=100', adminKey);
  return recipesListResponseSchema.parse(body).items;
}

export async function createRecipe(adminKey: string, input: RecipeInput): Promise<Recipe> {
  const body = await adminFetchJson('/recipes', adminKey, {
    method: 'POST',
    body: JSON.stringify(recipeInputSchema.parse(input)),
  });
  return recipeSchema.parse(body);
}

export async function approveRecipe(adminKey: string, id: string): Promise<Recipe> {
  const body = await adminFetch(`/recipes/${id}/approve`, adminKey, { method: 'POST' });
  return recipeSchema.parse(body);
}

export async function retireRecipe(adminKey: string, id: string): Promise<Recipe> {
  const body = await adminFetch(`/recipes/${id}/retire`, adminKey, { method: 'POST' });
  return recipeSchema.parse(body);
}

export async function fetchAdminPortionMeasures(adminKey: string): Promise<PortionMeasure[]> {
  const body = await adminFetch('/portion-measures?pageSize=100', adminKey);
  return portionMeasuresListResponseSchema.parse(body).items;
}

export async function fetchAdminGroceryItems(adminKey: string): Promise<GroceryItem[]> {
  const body = await adminFetch('/grocery-items?pageSize=100', adminKey);
  return groceryItemsListResponseSchema.parse(body).items;
}

export async function createGroceryItem(
  adminKey: string,
  input: GroceryItemInput,
): Promise<GroceryItem> {
  const body = await adminFetchJson('/grocery-items', adminKey, {
    method: 'POST',
    body: JSON.stringify(groceryItemInputSchema.parse(input)),
  });
  return groceryItemSchema.parse(body);
}
