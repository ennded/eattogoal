import { useState } from 'react';
import type { Food, FoodUpdate } from '@eat2goal/shared';

interface Props {
  food: Food;
  onSave: (update: FoodUpdate) => void;
  isSaving: boolean;
}

const FIELDS = [
  { key: 'gramsPerPiece', label: 'piece' },
  { key: 'gramsPerBunch', label: 'bunch' },
] as const;

/** Edits the estimated weight of one piece and one bunch. An empty box is not sent, so it changes nothing. */
export function PieceWeights({ food, onSave, isSaving }: Props) {
  const [values, setValues] = useState({
    gramsPerPiece: food.gramsPerPiece?.toString() ?? '',
    gramsPerBunch: food.gramsPerBunch?.toString() ?? '',
  });

  const update: FoodUpdate = {};
  let valid = true;
  for (const { key } of FIELDS) {
    if (values[key] === '') continue;
    const grams = Number(values[key]);
    if (!(grams > 0 && grams <= 5000)) valid = false;
    else if (grams !== food[key]) update[key] = grams;
  }
  const changed = Object.keys(update).length > 0;

  return (
    <div className="flex items-center gap-2">
      {FIELDS.map(({ key, label }) => (
        <label key={key} className="flex items-center gap-1 text-xs text-ink-soft">
          {label}
          <input
            type="number"
            aria-label={`Grams per ${label} for ${food.name}`}
            value={values[key]}
            onChange={(event) => setValues((prev) => ({ ...prev, [key]: event.target.value }))}
            className="w-16 rounded-lg border border-line px-2 py-1 text-ink"
          />
        </label>
      ))}
      <button
        type="button"
        aria-label={`Save weights for ${food.name}`}
        disabled={!changed || !valid || isSaving}
        onClick={() => onSave(update)}
        className="text-xs font-semibold text-primary disabled:opacity-40"
      >
        Save
      </button>
    </div>
  );
}
