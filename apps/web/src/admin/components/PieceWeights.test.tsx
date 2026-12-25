import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Food } from '@eat2goal/shared';
import { PieceWeights } from './PieceWeights';

const banana: Food = {
  id: '507f1f77bcf86cd799439011',
  name: 'Banana',
  localNames: [],
  category: 'fruit',
  per100g: { kcal: 89, protein: 1.1, carbs: 23, fat: 0.3, fibre: 2.6 },
  gramsPerPiece: 100,
  dietType: 'vegan',
  jainSafe: true,
  allergens: [],
  source: 'Sample data',
  verified: false,
};

describe('PieceWeights', () => {
  it('sends only the weight that changed', () => {
    const onSave = vi.fn();
    render(<PieceWeights food={banana} onSave={onSave} isSaving={false} />);
    const save = screen.getByRole('button', { name: 'Save weights for Banana' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Grams per piece for Banana'), { target: { value: '120' } });
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith({ gramsPerPiece: 120 });
  });

  it('refuses 0 and very large weights', () => {
    render(<PieceWeights food={banana} onSave={vi.fn()} isSaving={false} />);
    for (const value of ['0', '5001']) {
      fireEvent.change(screen.getByLabelText('Grams per piece for Banana'), { target: { value } });
      expect(screen.getByRole('button', { name: 'Save weights for Banana' })).toBeDisabled();
    }
  });
});
