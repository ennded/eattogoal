import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Food } from '@eat2goal/shared';
import { RecipeBuilder } from './RecipeBuilder';

const rice: Food = {
  id: '507f1f77bcf86cd799439011',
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
    expect(preview).toHaveTextContent('130 kcal');
    expect(preview).toHaveTextContent('2.7g protein');

    fireEvent.change(gramsInput, { target: { value: '200' } });

    expect(preview).toHaveTextContent('260 kcal');
    expect(preview).toHaveTextContent('5.4g protein');
  });
});
