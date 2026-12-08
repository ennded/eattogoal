import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { AdminRecipesPage } from './AdminRecipesPage';

const FOOD_ID = '507f1f77bcf86cd799439011';
const PORTION_MEASURE_ID = '507f1f77bcf86cd799439012';
const RECIPE_ID = '507f1f77bcf86cd799439013';

const draftRecipe = {
  id: RECIPE_ID,
  name: 'Draft Recipe',
  ingredients: [{ foodId: FOOD_ID, rawGrams: 150 }],
  mealTypes: ['lunch'],
  regions: ['pan_indian'],
  styles: ['home'],
  tags: ['sample'],
  servingMeasure: { portionMeasureId: PORTION_MEASURE_ID, quantity: 1 },
  status: 'draft',
  computed: {
    nutrition: { kcal: 195, protein: 4.1, carbs: 42, fat: 0.5, fibre: 0.6 },
    dietType: 'vegan',
    jainSafe: true,
    allergens: [],
    costPerServing: 0,
  },
};

const sampleFood = {
  id: FOOD_ID,
  name: 'Rice',
  localNames: [],
  category: 'grain',
  per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: 0.4 },
  dietType: 'vegan',
  jainSafe: true,
  allergens: [],
  source: 'Sample data',
  verified: false,
};

const samplePortionMeasure = {
  id: PORTION_MEASURE_ID,
  name: '1 katori',
  grams: 150,
  measured: true,
};

function StubLayout() {
  return <Outlet context={{ adminKey: 'test-admin-key' }} />;
}

function renderPage() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/admin/recipes']}>
        <Routes>
          <Route element={<StubLayout />}>
            <Route path="/admin/recipes" element={<AdminRecipesPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url.includes('/recipes')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ items: [draftRecipe], page: 1, pageSize: 100, total: 1 }),
        } as Response);
      }
      if (url.includes('/portion-measures')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ items: [samplePortionMeasure], page: 1, pageSize: 100, total: 1 }),
        } as Response);
      }
      if (url.includes('/foods')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ items: [sampleFood], page: 1, pageSize: 100, total: 1 }),
        } as Response);
      }
      return Promise.reject(new Error(`unexpected fetch url: ${url}`));
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AdminRecipesPage', () => {
  it('shows the Approve button for a selected draft recipe', async () => {
    renderPage();

    const row = await screen.findByText('Draft Recipe');
    fireEvent.click(row);

    expect(await screen.findByRole('button', { name: /approve/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /retire/i })).not.toBeInTheDocument();
  });
});
