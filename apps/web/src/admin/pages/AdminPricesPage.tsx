import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PriceListResponse, PricePackInput, PriceRow, PriceStatus } from '@eat2goal/shared';
import { Button } from '../../components/Button';
import { PriceEditor } from '../components/PriceEditor';
import { confirmPrice, fetchPrices, savePrice } from '../lib/adminApi';

const PRICES_KEY = ['admin', 'prices'];

const BADGES: Record<PriceStatus, { label: string; className: string }> = {
  ok: { label: 'Checked', className: 'bg-primary-tint text-primary' },
  old: { label: 'Old', className: 'bg-accent/15 text-accent-text' },
  sample: { label: 'Sample', className: 'bg-danger/10 text-danger' },
};

const FILTERS = {
  all: 'All prices',
  check: 'Needs a check',
  old: 'Old',
  sample: 'Sample',
} as const;
type Filter = keyof typeof FILTERS;

const matches = (row: PriceRow, filter: Filter) => filter === 'all' || (filter === 'check' ? row.status !== 'ok' : row.status === filter);
const titleOf = (row: PriceRow) => row.foodNames.join(', ') || row.itemName;

export function AdminPricesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const pricesQuery = useQuery({ queryKey: PRICES_KEY, queryFn: fetchPrices });

  const showSaved = (saved: PriceRow) => {
    queryClient.setQueryData<PriceListResponse>(PRICES_KEY, (now) => now && { ...now, items: now.items.map((row) => (row.id === saved.id ? saved : row)) });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'groceryItems'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'recipes'] });
  };
  const saveMutation = useMutation({
    mutationFn: ({ id, packs }: { id: string; packs: PricePackInput[] }) => savePrice(id, packs),
    onSuccess: (saved) => {
      showSaved(saved);
      setEditing(null);
    },
  });
  const confirmMutation = useMutation({ mutationFn: confirmPrice, onSuccess: showSaved });

  const all = pricesQuery.data?.items ?? [];
  const categories = [...new Set(all.flatMap((row) => row.categories))].sort();
  const term = search.trim().toLowerCase();
  const rows = all.filter(
    (row) =>
      matches(row, filter) &&
      (category === '' || row.categories.some((c) => c === category)) &&
      `${row.foodNames.join(' ')} ${row.itemName}`.toLowerCase().includes(term),
  );
  const error = saveMutation.error ?? confirmMutation.error;
  const withoutPrice = pricesQuery.data?.foodsWithoutPrice ?? [];

  const startEdit = (id: string | null) => {
    saveMutation.reset();
    confirmMutation.reset();
    setEditing(id);
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="text-sm text-ink-soft">Grocery database</div>
        <h1 className="text-2xl font-extrabold text-ink">Prices</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Vegetables, fruit, eggs, chicken and fish are old after 7 days, other foods after 30. A new price never changes the meals in a saved plan.
        </p>
      </div>

      <div className="rounded-card border border-line bg-card p-5">
        <div className="mb-4 flex flex-wrap gap-3">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search prices"
            placeholder="Search foods by name"
            className="h-11 w-full max-w-sm rounded-lg border border-line px-3 text-sm text-ink"
          />
          <select aria-label="Show" value={filter} onChange={(event) => setFilter(event.target.value as Filter)} className="h-11 rounded-lg border border-line px-3 text-sm text-ink">
            {(Object.keys(FILTERS) as Filter[]).map((key) => (
              <option key={key} value={key}>
                {`${FILTERS[key]} (${all.filter((row) => matches(row, key)).length})`}
              </option>
            ))}
          </select>
          <select aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)} className="h-11 rounded-lg border border-line px-3 text-sm text-ink">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c.replace('_', ' ')}
              </option>
            ))}
          </select>
        </div>

        {pricesQuery.isPending ? <p className="text-sm text-ink-soft">Loading prices…</p> : null}
        {pricesQuery.isError ? <p className="text-sm text-danger">Could not load prices.</p> : null}
        {error ? (
          <p role="alert" className="mb-3 text-sm text-danger">
            {error.message}
          </p>
        ) : null}
        {pricesQuery.data && rows.length === 0 ? <p className="text-sm text-ink-soft">No prices match.</p> : null}

        <ul>
          {rows.map((row) => (
            <li key={row.id} data-testid={`price-${row.id}`} className="border-b border-line py-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-ink">{titleOf(row)}</div>
                  <div className="text-sm text-ink-soft">
                    {row.packs.map((pack) => `${pack.label}: Rs ${pack.priceInr}`).join(' · ')} · Rs {row.pricePer100g.toFixed(2)} per 100 g
                  </div>
                </div>
                <div className="text-right text-sm text-ink-soft">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${BADGES[row.status].className}`}>{BADGES[row.status].label}</span>
                  <div className="mt-1">{row.status === 'sample' ? 'Not a real price yet' : `Checked ${row.checkedOn}`}</div>
                </div>
                {row.status !== 'sample' ? (
                  <Button
                    variant="secondary"
                    aria-label={`Still correct: ${titleOf(row)}`}
                    disabled={confirmMutation.isPending || editing === row.id}
                    onClick={() => {
                      saveMutation.reset();
                      confirmMutation.mutate(row.id);
                    }}
                  >
                    Still correct
                  </Button>
                ) : null}
                <Button variant="text" aria-label={`Edit ${titleOf(row)}`} disabled={saveMutation.isPending} onClick={() => startEdit(editing === row.id ? null : row.id)}>
                  Edit
                </Button>
              </div>
              {editing === row.id ? (
                <PriceEditor row={row} isSaving={saveMutation.isPending} onSave={(packs) => saveMutation.mutate({ id: row.id, packs })} onCancel={() => startEdit(null)} />
              ) : null}
            </li>
          ))}
        </ul>

        {withoutPrice.length > 0 ? (
          <p className="mt-4 text-sm text-ink-soft">No price at all (add them on the Grocery items page): {withoutPrice.join(', ')}</p>
        ) : null}
      </div>
    </div>
  );
}
