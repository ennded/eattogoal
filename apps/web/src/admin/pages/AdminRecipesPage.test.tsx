import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  steps: ['Wash the rice.', 'Boil for 15 minutes.'],
  cookMinutes: 20,
  seasonings: [{ id: 'hing', sure: false }],
  computed: {
    nutrition: { kcal: 195, protein: 4.1, carbs: 42, fat: 0.5, fibre: 0.6 },
    dietType: 'vegan',
    jainSafe: true,
    allergens: ['gluten'],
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

/** Bodies of every PATCH /admin/recipes/:id sent in the test. */
let patches: Record<string, unknown>[] = [];

beforeEach(() => {
  patches = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH' && url.includes(`/recipes/${RECIPE_ID}`)) {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        patches.push(body);
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ...draftRecipe, ...body }) } as Response);
      }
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

  it('shows the saved steps and cooking time of the selected recipe', async () => {
    renderPage();
    fireEvent.click(await screen.findByText('Draft Recipe'));
    expect(await screen.findByTestId('saved-steps')).toHaveTextContent('Wash the rice.Boil for 15 minutes.');
    expect(screen.getByText(/How to make it · 20 min/)).toBeInTheDocument();
  });
});

describe('AdminRecipesPage: editing a recipe', () => {
  async function openEditor() {
    renderPage();
    fireEvent.click(await screen.findByText('Draft Recipe'));
    // The foods must be loaded before the form opens, so the ingredient rows can show their food.
    await screen.findAllByRole('option', { name: 'Rice' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('heading', { name: 'Edit Draft Recipe' }).closest('form')!;
    return within(form);
  }
  const save = (form: ReturnType<typeof within>) =>
    fireEvent.click(form.getByRole('button', { name: /save changes/i }));

  it('loads the saved steps and cooking time into the form', async () => {
    const form = await openEditor();
    expect(form.getByLabelText('Step 1')).toHaveValue('Wash the rice.');
    expect(form.getByLabelText('Step 2')).toHaveValue('Boil for 15 minutes.');
    expect(form.getByLabelText(/cooking time/i)).toHaveValue(20);
  });

  it('a dish can get the West and East & North-East regions', async () => {
    const form = await openEditor();
    fireEvent.click(form.getByRole('button', { name: 'West' }));
    fireEvent.click(form.getByRole('button', { name: 'East & North-East' }));
    save(form);
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ regions: ['pan_indian', 'west_indian', 'east_indian'] });
  });

  it('editing only the name sends only the name, so the steps and time are kept', async () => {
    const form = await openEditor();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Plain Rice' } });
    save(form);

    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({ name: 'Plain Rice', status: 'draft' });
    expect(patches[0]).not.toHaveProperty('steps');
    expect(patches[0]).not.toHaveProperty('cookMinutes');
    expect(await screen.findByRole('status')).toHaveTextContent('Saved. The recipe is back in draft for review.');
  });

  it('a changed step is saved, in its new order', async () => {
    const form = await openEditor();
    fireEvent.change(form.getByLabelText('Step 2'), { target: { value: 'Boil for 12 minutes.' } });
    fireEvent.click(form.getByRole('button', { name: 'Move step 2 up' }));
    save(form);

    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({ steps: ['Boil for 12 minutes.', 'Wash the rice.'], status: 'draft' });
  });

  it('clearing the steps and time on purpose saves them as empty', async () => {
    const form = await openEditor();
    fireEvent.click(form.getByRole('button', { name: 'Remove step 2' }));
    fireEvent.click(form.getByRole('button', { name: 'Remove step 1' }));
    fireEvent.change(form.getByLabelText(/cooking time/i), { target: { value: '' } });
    save(form);

    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({ steps: [], cookMinutes: null, status: 'draft' });
  });

  it('changing the masala saves it', async () => {
    const form = await openEditor();
    expect(form.getByLabelText('hing')).toHaveValue('maybe');
    fireEvent.change(form.getByLabelText('mustard seeds'), { target: { value: 'yes' } });
    save(form);
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({ seasonings: [{ id: 'hing', sure: false }, { id: 'mustard_seeds', sure: true }], status: 'draft' });
  });

  it('saving with no change sends nothing', async () => {
    const form = await openEditor();
    save(form);
    expect(await screen.findByRole('status')).toHaveTextContent('Nothing changed, so nothing was saved.');
    expect(patches).toHaveLength(0);
  });
});
