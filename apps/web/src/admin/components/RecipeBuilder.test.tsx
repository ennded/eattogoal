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

describe('RecipeBuilder: steps and cooking time', () => {
  const renderBuilder = (onSubmit = vi.fn()) => {
    render(<RecipeBuilder foods={[rice]} portionMeasures={[]} onSubmit={onSubmit} isSubmitting={false} />);
    return onSubmit;
  };
  const submit = () => fireEvent.submit(screen.getByRole('button', { name: /save recipe/i }).closest('form')!);

  it('a new recipe saves its steps in order, without empty boxes, and its cooking time', () => {
    const onSubmit = renderBuilder();
    for (let n = 0; n < 3; n++) fireEvent.click(screen.getByRole('button', { name: '+ Add step' }));
    fireEvent.change(screen.getByLabelText('Step 1'), { target: { value: '  Soak the dal.  ' } });
    fireEvent.change(screen.getByLabelText('Step 3'), { target: { value: 'Add the tadka.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move step 3 down' })); // the last step cannot go down
    fireEvent.change(screen.getByLabelText(/cooking time/i), { target: { value: '25' } });
    submit();
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ steps: ['Soak the dal.', 'Add the tadka.'], cookMinutes: 25 });
  });

  it('allows at most 20 steps of 500 characters', () => {
    renderBuilder();
    const add = screen.getByRole('button', { name: '+ Add step' });
    for (let n = 0; n < 20; n++) fireEvent.click(add);
    expect(screen.getByLabelText('Step 20')).toHaveAttribute('maxLength', '500');
    expect(screen.getByRole('button', { name: 'Most steps allowed: 20' })).toBeDisabled();
    expect(screen.queryByLabelText('Step 21')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move step 1 up' })).toBeDisabled();
  });

  it('cooking time must be a whole number from 1 to 600, or empty', () => {
    const onSubmit = renderBuilder();
    const time = screen.getByLabelText(/cooking time/i);
    for (const value of ['0', '601', '12.5']) {
      fireEvent.change(time, { target: { value } });
      submit();
      expect(screen.getByRole('alert')).toHaveTextContent(/whole number of minutes, from 1 to 600/);
    }
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(time, { target: { value: '' } });
    submit();
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ steps: [], cookMinutes: null });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('RecipeBuilder: masala', () => {
  it('counts as every hidden allergen until it is recorded, then only what is in the dish', () => {
    const onSubmit = vi.fn();
    render(<RecipeBuilder foods={[{ ...rice, displayName: 'Chawal (Rice)' }]} portionMeasures={[]} onSubmit={onSubmit} isSubmitting={false} />);
    expect(screen.getByRole('option', { name: 'Chawal (Rice)' })).toBeInTheDocument();
    fireEvent.change(screen.getAllByRole('combobox')[0]!, { target: { value: rice.id } });
    fireEvent.change(screen.getByLabelText(/raw grams for ingredient 1/i), { target: { value: '100' } });
    const allergens = screen.getByTestId('live-allergens');
    expect(allergens).toHaveTextContent('Allergens: gluten, mustard, sesame');

    const save = () => fireEvent.submit(screen.getByRole('button', { name: /save recipe/i }).closest('form')!);
    save();
    expect(onSubmit.mock.calls[0]![0].seasonings).toBeNull();

    fireEvent.click(screen.getByLabelText(/i checked the masala/i));
    expect(allergens).toHaveTextContent('Allergens: none');
    fireEvent.change(screen.getByLabelText('hing'), { target: { value: 'maybe' } });
    fireEvent.change(screen.getByLabelText('mustard seeds'), { target: { value: 'yes' } });
    expect(allergens).toHaveTextContent('Allergens: gluten, mustard');
    fireEvent.change(screen.getByLabelText('hing'), { target: { value: 'no' } });
    save();
    expect(onSubmit.mock.calls[1]![0].seasonings).toEqual([{ id: 'mustard_seeds', sure: true }]);
  });
});
