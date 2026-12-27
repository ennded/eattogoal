import type { Recipe, RecipeInput, RecipeUpdate } from '@eat2goal/shared';

const EDITABLE = ['name', 'ingredients', 'mealTypes', 'regions', 'styles', 'tags', 'servingMeasure', 'steps', 'cookMinutes', 'seasonings'] as const;

/**
 * Only the fields the admin changed. PATCH keeps every field it is not sent, so a field that was not
 * touched (for example the steps when only the name changed) can never be wiped by an edit.
 */
export function recipeChanges(saved: Recipe, next: RecipeInput): RecipeUpdate {
  const changes: Record<string, unknown> = {};
  for (const field of EDITABLE) {
    if (JSON.stringify(saved[field]) !== JSON.stringify(next[field])) changes[field] = next[field];
  }
  return changes as RecipeUpdate;
}
