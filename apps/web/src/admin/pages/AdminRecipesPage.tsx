import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Recipe, RecipeInput, RecipeStatus, RecipeUpdate } from '@eat2goal/shared';
import { Button } from '../../components/Button';
import {
  approveRecipe,
  createRecipe,
  fetchAdminFoods,
  fetchAdminPortionMeasures,
  fetchAdminRecipes,
  retireRecipe,
  updateRecipe,
} from '../lib/adminApi';
import { recipeChanges } from '../lib/recipeChanges';
import { RecipeBuilder } from '../components/RecipeBuilder';

const STATUS_BADGE_CLASSES: Record<RecipeStatus, string> = {
  draft: 'bg-warning/10 text-warning',
  approved: 'bg-success/10 text-success',
  retired: 'bg-line text-ink-soft',
};

function StatusBadge({ status }: { status: RecipeStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium capitalize ${STATUS_BADGE_CLASSES[status]}`}
    >
      {status}
    </span>
  );
}

export function AdminRecipesPage() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const recipesQuery = useQuery({
    queryKey: ['admin', 'recipes'],
    queryFn: () => fetchAdminRecipes(),
  });

  const foodsQuery = useQuery({
    queryKey: ['admin', 'foods'],
    queryFn: () => fetchAdminFoods(),
  });

  const portionMeasuresQuery = useQuery({
    queryKey: ['admin', 'portionMeasures'],
    queryFn: () => fetchAdminPortionMeasures(),
  });

  const foodNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const food of foodsQuery.data ?? []) {
      map.set(food.id, food.displayName ?? food.name);
    }
    return map;
  }, [foodsQuery.data]);

  const createMutation = useMutation({
    mutationFn: (input: RecipeInput) => createRecipe(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'recipes'] }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, update }: { id: string; update: RecipeUpdate }) => updateRecipe(id, update),
    onSuccess: () => {
      setEditing(false);
      setNotice('Saved. The recipe is back in draft for review.');
      return queryClient.invalidateQueries({ queryKey: ['admin', 'recipes'] });
    },
  });

  /** Sends only what changed, so a field that was not touched keeps its saved value. */
  function saveEdit(saved: Recipe, input: RecipeInput) {
    const update = recipeChanges(saved, input);
    if (Object.keys(update).length === 0) {
      setNotice('Nothing changed, so nothing was saved.');
      setEditing(false);
      return;
    }
    updateMutation.mutate({ id: saved.id, update });
  }

  const approveMutation = useMutation({
    mutationFn: (id: string) => approveRecipe(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'recipes'] }),
  });

  const retireMutation = useMutation({
    mutationFn: (id: string) => retireRecipe(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'recipes'] }),
  });

  const recipes = recipesQuery.data ?? [];
  const selectedRecipe: Recipe | undefined = recipes.find((recipe) => recipe.id === selectedId);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="text-sm text-ink-soft">Recipe database</div>
        <h1 className="text-2xl font-extrabold text-ink">Recipes</h1>
      </div>

      <RecipeBuilder
        foods={foodsQuery.data ?? []}
        portionMeasures={portionMeasuresQuery.data ?? []}
        onSubmit={(input) => createMutation.mutate(input)}
        isSubmitting={createMutation.isPending}
      />

      {recipesQuery.isError ? (
        <p className="text-sm text-danger">Could not load recipes.</p>
      ) : null}

      <div className="rounded-card border border-line bg-card p-5">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line text-ink-soft">
              <th className="py-2">Name</th>
              <th className="py-2">Status</th>
              <th className="py-2">Meal types</th>
            </tr>
          </thead>
          <tbody>
            {recipes.map((recipe) => (
              <tr
                key={recipe.id}
                onClick={() => {
                  setSelectedId(recipe.id);
                  setEditing(false);
                  setNotice(null);
                }}
                className={`cursor-pointer border-b border-line ${
                  selectedId === recipe.id ? 'bg-primary-tint' : ''
                }`}
              >
                <td className="py-2 text-ink">{recipe.name}</td>
                <td className="py-2">
                  <StatusBadge status={recipe.status} />
                </td>
                <td className="py-2 text-ink-soft">{recipe.mealTypes.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {selectedRecipe ? (
          <div className="mt-6 rounded-card border border-line bg-page p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-ink">{selectedRecipe.name}</h2>
              <StatusBadge status={selectedRecipe.status} />
            </div>

            <h3 className="mt-4 text-sm font-semibold text-ink-soft">Ingredients</h3>
            <ul className="mt-1 text-sm text-ink">
              {selectedRecipe.ingredients.map((ingredient, index) => (
                <li key={index}>
                  {foodNameById.get(ingredient.foodId) ?? ingredient.foodId} — {ingredient.rawGrams}{' '}
                  g
                </li>
              ))}
            </ul>

            <h3 className="mt-4 text-sm font-semibold text-ink-soft">Nutrition (per serving)</h3>
            <p className="mt-1 text-sm text-ink">
              {selectedRecipe.computed.nutrition.kcal} kcal ·{' '}
              {selectedRecipe.computed.nutrition.protein}g protein ·{' '}
              {selectedRecipe.computed.nutrition.carbs}g carbs ·{' '}
              {selectedRecipe.computed.nutrition.fat}g fat ·{' '}
              {selectedRecipe.computed.nutrition.fibre}g fibre · Rs{' '}
              {selectedRecipe.computed.costPerServing}/serving
            </p>

            <h3 className="mt-4 text-sm font-semibold text-ink-soft">Allergens, also from masala</h3>
            <p className="mt-1 text-sm text-ink" data-testid="saved-allergens">
              {selectedRecipe.computed.allergens.map((a) => a.replace('_', ' ')).join(', ') || 'None'}
              {selectedRecipe.seasonings === null ? '. The masala is not recorded: please edit and record it.' : ''}
            </p>

            <h3 className="mt-4 text-sm font-semibold text-ink-soft">
              How to make it{selectedRecipe.cookMinutes !== null ? ` · ${selectedRecipe.cookMinutes} min` : ''}
            </h3>
            {selectedRecipe.steps.length > 0 ? (
              <ol className="mt-1 list-decimal pl-5 text-sm text-ink" data-testid="saved-steps">
                {selectedRecipe.steps.map((step, index) => (
                  <li key={index}>{step}</li>
                ))}
              </ol>
            ) : (
              <p className="mt-1 text-sm text-ink-soft">No steps yet.</p>
            )}

            {notice ? (
              <p role="status" className="mt-4 text-sm text-success">
                {notice}
              </p>
            ) : null}
            {updateMutation.isError ? (
              <p role="alert" className="mt-4 text-sm text-danger">
                Could not save the changes. Your edits are still in the form.
              </p>
            ) : null}

            {editing ? (
              <div className="mt-4">
                <RecipeBuilder
                  key={selectedRecipe.id}
                  initial={selectedRecipe}
                  foods={foodsQuery.data ?? []}
                  portionMeasures={portionMeasuresQuery.data ?? []}
                  onSubmit={(input) => saveEdit(selectedRecipe, input)}
                  onCancel={() => setEditing(false)}
                  isSubmitting={updateMutation.isPending}
                />
              </div>
            ) : null}

            <div className="mt-4 flex gap-2">
              {!editing ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    updateMutation.reset();
                    setNotice(null);
                    setEditing(true);
                  }}
                >
                  Edit
                </Button>
              ) : null}
              {selectedRecipe.status === 'draft' ? (
                <Button
                  variant="primary"
                  onClick={() => approveMutation.mutate(selectedRecipe.id)}
                  disabled={approveMutation.isPending}
                >
                  Approve
                </Button>
              ) : null}
              {selectedRecipe.status === 'approved' ? (
                <Button
                  variant="secondary"
                  onClick={() => retireMutation.mutate(selectedRecipe.id)}
                  disabled={retireMutation.isPending}
                >
                  Retire
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
