import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { foodHabitsSchema } from '@eat2goal/shared';
import type { FoodHabits } from '@eat2goal/shared';
import { Egg, Leaf, Sprout } from 'lucide-react';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { useProfileStore } from '../../stores/profileStore';
import { apiPut } from '../../lib/api';

interface Props {
  onNext: () => void;
}

/** Green (veg) or brown (non-veg) food mark from the design system. */
function FoodMark({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-3.5 w-3.5 items-center justify-center border-[1.5px]"
      style={{ borderColor: color }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
    </span>
  );
}

const VEG_GREEN = '#2e9e5b';
const NONVEG_BROWN = '#8b3a1e';

const DIET_OPTIONS: Array<{ value: string; label: string; mark: ReactNode }> = [
  { value: 'veg', label: 'Veg', mark: <FoodMark color={VEG_GREEN} /> },
  {
    value: 'egg',
    label: 'Veg + egg',
    mark: (
      <span className="flex gap-[3px]">
        <FoodMark color={VEG_GREEN} />
        <Egg size={15} aria-hidden="true" />
      </span>
    ),
  },
  { value: 'nonveg', label: 'Non-veg', mark: <FoodMark color={NONVEG_BROWN} /> },
  { value: 'jain', label: 'Jain', mark: <Sprout size={16} aria-hidden="true" /> },
  { value: 'vegan', label: 'Vegan', mark: <Leaf size={16} aria-hidden="true" /> },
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
  { value: 'home', label: 'Home-style' },
  { value: 'mixed', label: 'Mixed' },
  { value: 'modern', label: 'Modern' },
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

// The schema has defaults, so the form values (input) differ slightly from the saved data (output).
type FoodHabitsFormValues = (typeof foodHabitsSchema)['_input'];

export function Step3FoodHabits({ onNext }: Props) {
  const { foodHabits, setFoodHabits } = useProfileStore();
  const {
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FoodHabitsFormValues, unknown, FoodHabits>({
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
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4">
        <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">What do you eat?</h1>

        <div>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Diet type">
            {DIET_OPTIONS.map((opt) => {
              const on = selectedDiet === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setValue('dietType', opt.value as FoodHabits['dietType'], {
                      shouldValidate: true,
                    })
                  }
                  className={`flex h-16 flex-col items-center justify-center gap-1.5 rounded-[14px] text-[13px] ${
                    on
                      ? 'border-2 border-primary bg-primary-tint font-bold text-primary'
                      : 'border border-line bg-card font-semibold text-ink'
                  }`}
                >
                  {opt.mark}
                  {opt.label}
                </button>
              );
            })}
          </div>
          {errors.dietType && <p className="mt-1 text-xs text-danger">{errors.dietType.message}</p>}
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[15px] font-bold text-ink">Food style</span>
          <div className="flex flex-wrap gap-2">
            {REGION_OPTIONS.map((opt) => (
              <Chip
                key={opt.value}
                selected={selectedRegion === opt.value}
                onClick={() =>
                  setValue('region', opt.value as FoodHabits['region'], { shouldValidate: true })
                }
              >
                {opt.label}
              </Chip>
            ))}
          </div>
          {errors.region && <p className="text-xs text-danger">{errors.region.message}</p>}
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[15px] font-bold text-ink">Cooking style</span>
          <div className="flex flex-wrap gap-2">
            {STYLE_OPTIONS.map((opt) => (
              <Chip
                key={opt.value}
                selected={selectedStyle === opt.value}
                onClick={() =>
                  setValue('foodStyle', opt.value as FoodHabits['foodStyle'], {
                    shouldValidate: true,
                  })
                }
              >
                {opt.label}
              </Chip>
            ))}
          </div>
          {errors.foodStyle && <p className="text-xs text-danger">{errors.foodStyle.message}</p>}
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-bold text-ink">
            Allergies <span className="font-normal text-ink-soft">(optional)</span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {ALLERGEN_OPTIONS.map((opt) => (
              <Chip
                key={opt.value}
                selected={(selectedAllergens as string[]).includes(opt.value)}
                onClick={() => toggleAllergen(opt.value)}
              >
                {opt.label}
              </Chip>
            ))}
          </div>
        </div>
      </div>

      <div className="px-5 pb-6 pt-3">
        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Continue'}
        </Button>
      </div>
    </form>
  );
}
