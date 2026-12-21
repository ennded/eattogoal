import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Food } from '@eat2goal/shared';
import { RecipeBuilder } from './RecipeBuilder';

const rice: Food = {
  id: '507f1f77bcf86cd799439011',
  name: 'Rice',
  localNames: [],
  category: 'grain',
  per100g: { kcal: 365, protein: 7.1, carbs: 80, fat: 0.7, fibre: 1.3 },
  yieldFactor: 2.8,
  dietType: 'vegan',
  jainSafe: true,
  allergens: [],
  source: 'Sample data',
  verified: false,
};

describe('RecipeBuilder', () => {
  it('shows updated nutrition totals when ingredient grams change', () => {
    render(
      <RecipeBuilder
        foods={[rice]}
        portionMeasures={[]}
        onSubmit={() => {}}
        isSubmitting={false}
      />,
    );

    expect(screen.getByText(/pick at least one food/i)).toBeInTheDocument();

    const foodSelect = screen.getAllByRole('combobox')[0];
    if (!foodSelect) throw new Error('expected a food select to render');
    fireEvent.change(foodSelect, { target: { value: rice.id } });

    const gramsInput = screen.getByLabelText(/raw grams for ingredient 1/i);
    fireEvent.change(gramsInput, { target: { value: '100' } });

    const preview = screen.getByTestId('live-nutrition-preview');
    expect(preview).toHaveTextContent('365 kcal');
    expect(preview).toHaveTextContent('7.1g protein');

    fireEvent.change(gramsInput, { target: { value: '200' } });

    expect(preview).toHaveTextContent('730 kcal');
    expect(preview).toHaveTextContent('14.2g protein');
  });

  it('takes cooked grams, shows both weights, and saves raw grams', () => {
    const onSubmit = vi.fn();
    render(<RecipeBuilder foods={[rice]} portionMeasures={[]} onSubmit={onSubmit} isSubmitting={false} />);
    fireEvent.change(screen.getAllByRole('combobox')[0]!, { target: { value: rice.id } });
    fireEvent.change(screen.getByLabelText(/raw grams for ingredient 1/i), { target: { value: '100' } });
    expect(screen.getByText('= 280 g cooked')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/raw or cooked for ingredient 1/i), { target: { value: 'cooked' } });
    fireEvent.change(screen.getByLabelText(/cooked grams for ingredient 1/i), { target: { value: '200' } });
    expect(screen.getByText('= 71.4 g raw')).toBeInTheDocument();
    expect(screen.getByTestId('live-nutrition-preview')).toHaveTextContent('261 kcal');

    fireEvent.submit(screen.getByRole('button', { name: /save recipe/i }).closest('form')!);
    expect(onSubmit.mock.calls[0]![0].ingredients).toEqual([{ foodId: rice.id, rawGrams: 71.4 }]);
  });

  it('a food without a yield factor is always raw', () => {
    const banana: Food = { ...rice, id: '507f1f77bcf86cd799439012', name: 'Banana', yieldFactor: undefined };
    render(<RecipeBuilder foods={[rice, banana]} portionMeasures={[]} onSubmit={() => {}} isSubmitting={false} />);
    const foodSelect = screen.getAllByRole('combobox')[0]!;
    fireEvent.change(foodSelect, { target: { value: rice.id } });
    fireEvent.change(screen.getByLabelText(/raw or cooked/i), { target: { value: 'cooked' } });
    fireEvent.change(foodSelect, { target: { value: banana.id } });
    expect(screen.queryByLabelText(/raw or cooked/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/raw grams for ingredient 1/i)).toBeInTheDocument();
  });
});
