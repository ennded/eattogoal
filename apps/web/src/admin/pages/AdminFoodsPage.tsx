import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FoodInput } from '@eat2goal/shared';
import { createFood, deleteFood, fetchAdminFoods } from '../lib/adminApi';
import { FoodForm } from '../components/FoodForm';
import type { AdminOutletContext } from '../AdminLayout';

export function AdminFoodsPage() {
  const { adminKey } = useOutletContext<AdminOutletContext>();
  const [search, setSearch] = useState('');
  const queryClient = useQueryClient();

  const foodsQuery = useQuery({
    queryKey: ['admin', 'foods', adminKey],
    queryFn: () => fetchAdminFoods(adminKey),
    enabled: Boolean(adminKey),
  });

  const createMutation = useMutation({
    mutationFn: (input: FoodInput) => createFood(adminKey, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'foods', adminKey] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteFood(adminKey, id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'foods', adminKey] }),
  });

  if (!adminKey) {
    return <p className="text-sm text-ink-soft">Paste the admin key in the sidebar to continue.</p>;
  }

  const foods = (foodsQuery.data ?? []).filter((food) =>
    food.name.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="text-sm text-ink-soft">Food database</div>
        <h1 className="text-2xl font-extrabold text-ink">Foods</h1>
      </div>

      <FoodForm
        onSubmit={(input) => createMutation.mutate(input)}
        isSubmitting={createMutation.isPending}
      />

      <div className="rounded-card border border-line bg-card p-5">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search foods by name"
          className="mb-4 w-full max-w-sm rounded-lg border border-line px-3 py-2 text-sm text-ink"
        />

        {foodsQuery.isError ? (
          <p className="text-sm text-danger">Could not load foods. Check the admin key.</p>
        ) : null}

        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line text-ink-soft">
              <th className="py-2">Name</th>
              <th className="py-2">Category</th>
              <th className="py-2">Diet</th>
              <th className="py-2">kcal/100g</th>
              <th className="py-2">Verified</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody>
            {foods.map((food) => (
              <tr key={food.id} className="border-b border-line">
                <td className="py-2 text-ink">{food.name}</td>
                <td className="py-2 text-ink-soft">{food.category}</td>
                <td className="py-2 text-ink-soft capitalize">{food.dietType}</td>
                <td className="py-2 text-ink">{food.per100g.kcal}</td>
                <td className="py-2">{food.verified ? 'Yes' : 'No'}</td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(food.id)}
                    className="text-xs font-semibold text-danger"
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
