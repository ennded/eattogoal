import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { foodHabitsSchema } from '@eat2goal/shared';
import type { FoodHabits } from '@eat2goal/shared';
import { Button } from '../../components/Button';
import { useProfileStore } from '../../stores/profileStore';
import { apiPut } from '../../lib/api';

interface Props {
  onNext: () => void;
  onBack: () => void;
}

const DIET_OPTIONS = [
  { value: 'vegan', label: 'Vegan' },
  { value: 'jain', label: 'Jain' },
  { value: 'veg', label: 'Vegetarian' },
  { value: 'egg', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-veg' },
];

const ALLERGEN_OPTIONS = [
  { value: 'milk', label: 'Milk' },
  { value: 'egg', label: 'Egg' },
  { value: 'peanut', label: 'Peanut' },
  { value: 'tree_nut', label: 'Tree nuts' },
  { value: 'soy', label: 'Soy' },
  { value: 'gluten', label: 'Gluten' },
  { value: 'sesame', label: 'Sesame' },
  { value: 'fish', label: 'Fish' },
  { value: 'shellfish', label: 'Shellfish' },
  { value: 'mustard', label: 'Mustard' },
];

const STYLE_OPTIONS = [
  { value: 'home', label: 'Home-style', desc: 'Simple, traditional cooking' },
  { value: 'mixed', label: 'Mixed', desc: 'Blend of home and café dishes' },
  { value: 'modern', label: 'Modern', desc: 'Contemporary, fusion-style' },
];

const REGION_OPTIONS = [
  { value: 'pan_indian', label: 'Pan-Indian' },
  { value: 'north_indian', label: 'North Indian' },
  { value: 'south_indian', label: 'South Indian' },
  { value: 'maharashtrian', label: 'Maharashtrian' },
  { value: 'gujarati', label: 'Gujarati' },
  { value: 'bengali', label: 'Bengali' },
  { value: 'punjabi', label: 'Punjabi' },
];

export function Step3FoodHabits({ onNext, onBack }: Props) {
  const { foodHabits, setFoodHabits } = useProfileStore();
  const {
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FoodHabits>({
    resolver: zodResolver(foodHabitsSchema),
    defaultValues: {
      dietType: foodHabits.dietType as FoodHabits['dietType'] | undefined,
      allergens: (foodHabits.allergens ?? []) as FoodHabits['allergens'],
      dislikes: (foodHabits.dislikes ?? []) as FoodHabits['dislikes'],
      foodStyle: foodHabits.foodStyle as FoodHabits['foodStyle'] | undefined,
      region: foodHabits.region as FoodHabits['region'] | undefined,
    },
  });

  const selectedDiet = watch('dietType');
  const selectedAllergens = watch('allergens') ?? [];
  const selectedStyle = watch('foodStyle');
  const selectedRegion = watch('region');

  function toggleAllergen(val: string) {
    const current = selectedAllergens as string[];
    const next = current.includes(val) ? current.filter((a) => a !== val) : [...current, val];
    setValue('allergens', next as FoodHabits['allergens'], { shouldValidate: true });
  }

  async function onSubmit(data: FoodHabits) {
    await apiPut('/profile/food-habits', data);
    setFoodHabits(data);
    onNext();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
      <div>
        <p className="mb-2 text-sm font-medium text-ink">Diet type</p>
        <div className="flex flex-wrap gap-2">
          {DIET_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setValue('dietType', opt.value as FoodHabits['dietType'], { shouldValidate: true })}
              className={`rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                selectedDiet === opt.value
                  ? 'border-primary bg-primary-tint text-primary'
                  : 'border-line bg-card text-ink'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {errors.dietType && <p className="mt-1 text-xs text-danger">{errors.dietType.message}</p>}
      </div>

      <div>
        <p className="mb-2 text-sm font-medium text-ink">Allergens <span className="font-normal text-ink-soft">(optional)</span></p>
        <div className="flex flex-wrap gap-2">
          {ALLERGEN_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => toggleAllergen(opt.value)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                (selectedAllergens as string[]).includes(opt.value)
                  ? 'border-danger bg-danger/10 text-danger'
                  : 'border-line bg-card text-ink'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium text-ink">Food style</p>
        <div className="flex flex-col gap-2">
          {STYLE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setValue('foodStyle', opt.value as FoodHabits['foodStyle'], { shouldValidate: true })}
              className={`flex items-start rounded-xl border p-3 text-left transition-colors ${
                selectedStyle === opt.value ? 'border-primary bg-primary-tint' : 'border-line bg-card'
              }`}
            >
              <div>
                <p className={`text-sm font-semibold ${selectedStyle === opt.value ? 'text-primary' : 'text-ink'}`}>
                  {opt.label}
                </p>
                <p className="text-xs text-ink-soft">{opt.desc}</p>
              </div>
            </button>
          ))}
        </div>
        {errors.foodStyle && <p className="mt-1 text-xs text-danger">{errors.foodStyle.message}</p>}
      </div>

      <div>
        <p className="mb-2 text-sm font-medium text-ink">Region</p>
        <div className="flex flex-wrap gap-2">
          {REGION_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setValue('region', opt.value as FoodHabits['region'], { shouldValidate: true })}
              className={`rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                selectedRegion === opt.value
                  ? 'border-primary bg-primary-tint text-primary'
                  : 'border-line bg-card text-ink'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {errors.region && <p className="mt-1 text-xs text-danger">{errors.region.message}</p>}
      </div>


      <div className="flex gap-3">
        <Button type="button" variant="secondary" className="flex-1" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" className="flex-1" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Next'}
        </Button>
      </div>
    </form>
  );
}
