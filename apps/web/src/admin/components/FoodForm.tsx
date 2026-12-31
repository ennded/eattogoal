import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  allergenSchema,
  dietTypeSchema,
  foodCategorySchema,
  foodInputSchema,
  type FoodInput,
} from '@eat2goal/shared';
import { Button } from '../../components/Button';

const CATEGORIES = foodCategorySchema.options;
const DIET_TYPES = dietTypeSchema.options;
const ALLERGENS = allergenSchema.options;

const DEFAULT_VALUES: FoodInput = {
  name: '',
  localNames: [],
  category: 'other',
  per100g: { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 },
  dietType: 'veg',
  jainSafe: false,
  allergens: [],
  source: 'ICMR-NIN IFCT 2017',
  verified: false,
};

export interface FoodFormProps {
  onSubmit: (input: FoodInput) => void;
  isSubmitting: boolean;
}

// The schema has defaults, so the form values (input) differ slightly from the saved data (output).
type FoodFormValues = (typeof foodInputSchema)['_input'];

export function FoodForm({ onSubmit, isSubmitting }: FoodFormProps) {
  const {
    register,
    handleSubmit,
    control,
    setValue,
    reset,
    formState: { errors },
  } = useForm<FoodFormValues, unknown, FoodInput>({
    resolver: zodResolver(foodInputSchema),
    defaultValues: DEFAULT_VALUES,
  });

  const selectedAllergens = useWatch({ control, name: 'allergens' }) ?? [];

  function toggleAllergen(allergen: (typeof ALLERGENS)[number]) {
    const next = selectedAllergens.includes(allergen)
      ? selectedAllergens.filter((value) => value !== allergen)
      : [...selectedAllergens, allergen];
    setValue('allergens', next, { shouldValidate: true });
  }

  function submit(values: FoodInput) {
    onSubmit(values);
    // Clear it first: reset() alone keeps a field whose default is empty, so the next food would get this factor.
    setValue('displayName', undefined);
    setValue('yieldFactor', undefined);
    setValue('gramsPerPiece', undefined);
    setValue('gramsPerBunch', undefined);
    setValue('ediblePart', undefined);
    reset(DEFAULT_VALUES);
  }

  return (
    <form
      onSubmit={handleSubmit(submit)}
      className="flex flex-col gap-4 rounded-card border border-line bg-card p-5"
    >
      <h2 className="text-lg font-bold text-ink">Add a food</h2>

      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm text-ink-soft">
          Name
          <input
            {...register('name')}
            className="rounded-lg border border-line px-3 py-2 text-ink"
            placeholder="e.g. Paneer"
          />
          {errors.name ? <span className="text-xs text-danger">{errors.name.message}</span> : null}
        </label>

        <label className="flex flex-col gap-1 text-sm text-ink-soft">
          Display name, shown to users (optional)
          <input
            {...register('displayName', { setValueAs: (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined) })}
            className="rounded-lg border border-line px-3 py-2 text-ink"
            placeholder="e.g. Palak (Spinach)"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm text-ink-soft">
          Category
          <select
            {...register('category')}
            className="rounded-lg border border-line px-3 py-2 text-ink"
          >
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm text-ink-soft">
          Diet type
          <select
            {...register('dietType')}
            className="rounded-lg border border-line px-3 py-2 text-ink"
          >
            {DIET_TYPES.map((dietType) => (
              <option key={dietType} value={dietType}>
                {dietType}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm text-ink-soft">
          Source
          <input
            {...register('source')}
            className="rounded-lg border border-line px-3 py-2 text-ink"
          />
        </label>
      </div>

      <div>
        <span className="text-sm font-semibold text-ink-soft">Per 100 g (raw, before cooking)</span>
        <div className="mt-1.5 grid grid-cols-5 gap-2">
          {(['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const).map((field) => (
            <label key={field} className="flex flex-col gap-1 text-xs text-ink-soft">
              {field}
              <input
                type="number"
                step="any"
                {...register(`per100g.${field}`, { valueAsNumber: true })}
                className="rounded-lg border border-line px-2 py-1.5 text-ink"
              />
            </label>
          ))}
        </div>
      </div>

      <label className="flex flex-col gap-1 text-sm text-ink-soft">
        Yield factor (optional): cooked grams from 1 g raw, e.g. 2.8 for rice
        <input
          type="number"
          step="any"
          {...register('yieldFactor', {
            setValueAs: (value: unknown) =>
              value === '' || value === undefined || value === null ? undefined : Number(value),
          })}
          className="w-32 rounded-lg border border-line px-3 py-2 text-ink"
        />
        {errors.yieldFactor ? (
          <span className="text-xs text-danger">{errors.yieldFactor.message}</span>
        ) : null}
      </label>

      <div className="flex flex-wrap gap-4">
        {(
          [
            ['gramsPerPiece', 'Grams per piece (optional, estimate)'],
            ['gramsPerBunch', 'Grams per bunch (optional, estimate)'],
            ['ediblePart', 'Part you can eat (optional, 0.72 for an orange)'],
          ] as const
        ).map(([field, label]) => (
          <label key={field} className="flex flex-col gap-1 text-sm text-ink-soft">
            {label}
            <input
              type="number"
              step="any"
              {...register(field, {
                setValueAs: (value: unknown) =>
                  value === '' || value === undefined || value === null ? undefined : Number(value),
              })}
              className="w-32 rounded-lg border border-line px-3 py-2 text-ink"
            />
            {errors[field] ? (
              <span className="text-xs text-danger">{errors[field]?.message}</span>
            ) : null}
          </label>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {ALLERGENS.map((allergen) => {
          const active = selectedAllergens.includes(allergen);
          return (
            <button
              key={allergen}
              type="button"
              onClick={() => toggleAllergen(allergen)}
              className={`h-9 rounded-full px-3.5 text-sm font-semibold ${
                active ? 'bg-primary text-white' : 'border border-line bg-card text-ink'
              }`}
            >
              {allergen}
            </button>
          );
        })}
      </div>

      <div className="flex gap-5 text-sm text-ink">
        <label className="flex items-center gap-2">
          <input type="checkbox" {...register('jainSafe')} />
          Jain safe
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" {...register('certifiedGlutenFree')} />
          Oats: certified gluten-free
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" {...register('verified')} />
          Verified
        </label>
      </div>

      <Button type="submit" variant="primary" disabled={isSubmitting}>
        {isSubmitting ? 'Savingâ€¦' : 'Add food'}
      </Button>
    </form>
  );
}


