import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PriceRow } from '@eat2goal/shared';
import { AdminPricesPage } from './AdminPricesPage';

// Made-up prices.
const EGG = '507f1f77bcf86cd799439011';
const RICE = '507f1f77bcf86cd799439012';
const MILK = '507f1f77bcf86cd799439013';
const row = (extra: Partial<PriceRow> & Pick<PriceRow, 'id' | 'itemName' | 'foodNames'>): PriceRow => ({
  categories: ['grain'], packs: [{ label: '1kg', grams: 1000, amount: 1, unit: 'kg', priceInr: 60 }], pricePer100g: 6, status: 'ok', checkedOn: '2027-01-01', maxAgeDays: 30, units: ['g', 'kg'], gramsPerMl: null, ...extra,
});
const ROWS: PriceRow[] = [
  row({ id: EGG, itemName: 'Eggs 12 Pack', foodNames: ['Anda (Egg)'], categories: ['egg'], packs: [{ label: '12 eggs', grams: 600, amount: 12, unit: 'piece', priceInr: 72 }], pricePer100g: 12, status: 'sample', checkedOn: null, maxAgeDays: 7, units: ['piece'] }),
  row({ id: RICE, itemName: 'Rice 1kg Pack', foodNames: ['Chawal (Rice)'] }),
  row({ id: MILK, itemName: 'Milk 1kg Pack', foodNames: ['Doodh (Milk)'], categories: ['dairy'], status: 'old', checkedOn: '2026-11-01', units: ['ml', 'l', 'g', 'kg'], gramsPerMl: 1.031 }),
];
let sent: { method: string; url: string; body: unknown }[] = [];
let failWith: string | null = null;

beforeEach(() => {
  sent = [];
  failWith = null;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!init?.method) return new Response(JSON.stringify({ items: ROWS, foodsWithoutPrice: ['Ragi'] }));
    sent.push({ method: init.method, url, body: init.body ? JSON.parse(init.body as string) : null });
    if (failWith) return new Response(JSON.stringify({ error: { message: failWith } }), { status: 400 });
    const old = ROWS.find((r) => url.includes(r.id))!;
    return new Response(JSON.stringify({ ...old, status: 'ok', checkedOn: '2027-01-02' }));
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminPricesPage /></QueryClientProvider>);
});
afterEach(() => vi.unstubAllGlobals());

const shown = () => screen.queryAllByTestId(/^price-/).map((li) => li.getAttribute('data-testid'));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('AdminPricesPage', () => {
  it('marks old and sample prices, and a sample has no "Still correct"', async () => {
    const egg = within(await screen.findByTestId(`price-${EGG}`));
    expect(egg.getByText('Sample')).toBeInTheDocument();
    expect(egg.queryByRole('button', { name: /Still correct/ })).toBeNull();
    expect(within(screen.getByTestId(`price-${MILK}`)).getByText('Old')).toBeInTheDocument();
    expect(screen.getByText(/No price at all.*Ragi/)).toBeInTheDocument();
  });

  it('searches and filters', async () => {
    await screen.findByTestId(`price-${EGG}`);
    type('Search prices', 'chawal');
    expect(shown()).toEqual([`price-${RICE}`]);
    type('Search prices', '');
    type('Show', 'check');
    expect(shown()).toEqual([`price-${EGG}`, `price-${MILK}`]);
    type('Show', 'sample');
    expect(shown()).toEqual([`price-${EGG}`]);
    type('Show', 'all');
    type('Category', 'dairy');
    expect(shown()).toEqual([`price-${MILK}`]);
  });

  it('shows the price per 100 g before saving, and sends what was typed', async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Anda (Egg)' }));
    type('Pack size 1', '30');
    type('Pack price 1', '210');
    expect(screen.getByTestId('rate-1')).toHaveTextContent('Rs 14.00 per 100 g (saved: Rs 12.00)');
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Save price' }));
    await waitFor(() => expect(within(screen.getByTestId(`price-${EGG}`)).getByText('Checked')).toBeInTheDocument());
    expect(sent).toEqual([{ method: 'PUT', url: `/api/v1/admin/prices/${EGG}`, body: { packs: [{ amount: 30, unit: 'piece', priceInr: 210 }] } }]);
    expect(screen.queryByRole('button', { name: 'Save price' })).toBeNull();
  });

  it('milk in ml uses its weight, and bad numbers cannot be saved', async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Doodh (Milk)' }));
    type('Unit 1', 'ml');
    type('Pack size 1', '500');
    type('Pack price 1', '30');
    expect(screen.getByTestId('rate-1')).toHaveTextContent('Rs 5.82 per 100 g');
    for (const price of ['0', '-1', '', '10001', '9000']) {
      type('Pack price 1', price);
      expect(screen.getByRole('button', { name: 'Save price' })).toBeDisabled();
    }
  });

  it('"Still correct" sends no price, and a refused save is shown', async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Still correct: Doodh (Milk)' }));
    await waitFor(() => expect(within(screen.getByTestId(`price-${MILK}`)).getByText('Checked')).toBeInTheDocument());
    expect(sent).toEqual([{ method: 'POST', url: `/api/v1/admin/prices/${MILK}/still-correct`, body: null }]);
    failWith = 'Two packs have the same size.';
    fireEvent.click(screen.getByRole('button', { name: 'Edit Chawal (Rice)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save price' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Two packs have the same size.');
  });
});
