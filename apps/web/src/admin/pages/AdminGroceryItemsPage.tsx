import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createGroceryItem, fetchAdminFoods, fetchAdminGroceryItems } from '../lib/adminApi';
import { Button } from '../../components/Button';
import type { AdminOutletContext } from '../AdminLayout';

export function AdminGroceryItemsPage() {
  const { adminKey } = useOutletContext<AdminOutletContext>();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [foodId, setFoodId] = useState('');
  const [packLabel, setPackLabel] = useState('');
  const [packGrams, setPackGrams] = useState(0);
  const [shelfLifeDays, setShelfLifeDays] = useState(30);
  const [pricePer100g, setPricePer100g] = useState(0);

  const groceryItemsQuery = useQuery({
    queryKey: ['admin', 'groceryItems', adminKey],
    queryFn: () => fetchAdminGroceryItems(adminKey),
    enabled: Boolean(adminKey),
  });

  const foodsQuery = useQuery({
    queryKey: ['admin', 'foods', adminKey],
    queryFn: () => fetchAdminFoods(adminKey),
    enabled: Boolean(adminKey),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createGroceryItem(adminKey, {
        name,
        foodIds: foodId ? [foodId] : [],
        packSizes: [{ label: packLabel, grams: packGrams }],
        shelfLifeDays,
        pricePer100g,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'groceryItems', adminKey] });
      setName('');
      setPackLabel('');
      setPackGrams(0);
    },
  });

  if (!adminKey) {
    return <p className="text-sm text-ink-soft">Paste the admin key in the sidebar to continue.</p>;
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="text-sm text-ink-soft">Grocery database</div>
        <h1 className="text-2xl font-extrabold text-ink">Grocery items</h1>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          createMutation.mutate();
        }}
        className="flex flex-col gap-4 rounded-card border border-line bg-card p-5"
      >
        <h2 className="text-lg font-bold text-ink">Add a grocery item</h2>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm text-ink-soft">
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              className="rounded-lg border border-line px-3 py-2 text-ink"
              placeholder="e.g. Rice 5kg Pack"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-ink-soft">
            Linked food
            <select
              value={foodId}
              onChange={(event) => setFoodId(event.target.value)}
              className="rounded-lg border border-line px-3 py-2 text-sm text-ink"
            >
              <option value="">None</option>
              {(foodsQuery.data ?? []).map((food) => (
                <option key={food.id} value={food.id}>
                  {food.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-ink-soft">
            Pack label
            <input
              value={packLabel}
              onChange={(event) => setPackLabel(event.target.value)}
              required
              className="rounded-lg border border-line px-3 py-2 text-ink"
              placeholder="e.g. 5kg"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-ink-soft">
            Pack grams
            <input
              type="number"
              min={1}
              value={packGrams}
              onChange={(event) => setPackGrams(Number(event.target.value))}
              className="rounded-lg border border-line px-3 py-2 text-ink"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-ink-soft">
            Shelf life (days)
            <input
              type="number"
              min={1}
              value={shelfLifeDays}
              onChange={(event) => setShelfLifeDays(Number(event.target.value))}
              className="rounded-lg border border-line px-3 py-2 text-ink"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-ink-soft">
            Price per 100g (Rs)
            <input
              type="number"
              min={0}
              step="any"
              value={pricePer100g}
              onChange={(event) => setPricePer100g(Number(event.target.value))}
              className="rounded-lg border border-line px-3 py-2 text-ink"
            />
          </label>
        </div>
        <Button type="submit" variant="primary" disabled={createMutation.isPending}>
          {createMutation.isPending ? 'Saving…' : 'Add grocery item'}
        </Button>
      </form>

      <div className="rounded-card border border-line bg-card p-5">
        {groceryItemsQuery.isError ? (
          <p className="text-sm text-danger">Could not load grocery items. Check the admin key.</p>
        ) : null}
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line text-ink-soft">
              <th className="py-2">Name</th>
              <th className="py-2">Pack sizes</th>
              <th className="py-2">Shelf life</th>
              <th className="py-2">Price/100g</th>
            </tr>
          </thead>
          <tbody>
            {(groceryItemsQuery.data ?? []).map((item) => (
              <tr key={item.id} className="border-b border-line">
                <td className="py-2 text-ink">{item.name}</td>
                <td className="py-2 text-ink-soft">
                  {item.packSizes.map((pack) => pack.label).join(', ')}
                </td>
                <td className="py-2 text-ink-soft">{item.shelfLifeDays} days</td>
                <td className="py-2 text-ink">Rs {item.pricePer100g}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
