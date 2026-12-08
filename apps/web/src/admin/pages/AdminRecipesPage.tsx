import { useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Recipe, RecipeInput, RecipeStatus } from '@eat2goal/shared';
import { Button } from '../../components/Button';
import {
  approveRecipe,
  createRecipe,
  fetchAdminFoods,
  fetchAdminPortionMeasures,
  fetchAdminRecipes,
  retireRecipe,
} from '../lib/adminApi';
import { RecipeBuilder } from '../components/RecipeBuilder';
import type { AdminOutletContext } from '../AdminLayout';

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
  const { adminKey } = useOutletContext<AdminOutletContext>();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const recipesQuery = useQuery({
    queryKey: ['admin', 'recipes', adminKey],
    queryFn: () => fetchAdminRecipes(adminKey),
    enabled: Boolean(adminKey),
  });

  const foodsQuery = useQuery({
    queryKey: ['admin', 'foods', adminKey],
    queryFn: () => fetchAdminFoods(adminKey),
    enabled: Boolean(adminKey),
  });

  const portionMeasuresQuery = useQuery({
    queryKey: ['admin', 'portionMeasures', adminKey],
    queryFn: () => fetchAdminPortionMeasures(adminKey),
    enabled: Boolean(adminKey),
  });

  const foodNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const food of foodsQuery.data ?? []) {
      map.set(food.id, food.name);
    }
    return map;
  }, [foodsQuery.data]);

  const createMutation = useMutation({
    mutationFn: (input: RecipeInput) => createRecipe(adminKey, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'recipes', adminKey] }),
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => approveRecipe(adminKey, id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'recipes', adminKey] }),
  });

  const retireMutation = useMutation({
    mutationFn: (id: string) => retireRecipe(adminKey, id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'recipes', adminKey] }),
  });

  if (!adminKey) {
    return <p className="text-sm text-ink-soft">Paste the admin key in the sidebar to continue.</p>;
  }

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
        <p className="text-sm text-danger">Could not load recipes. Check the admin key.</p>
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
                onClick={() => setSelectedId(recipe.id)}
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

            <div className="mt-4 flex gap-2">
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
