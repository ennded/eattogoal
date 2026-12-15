import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { budgetSchema } from '@eat2goal/shared';
import type { Budget } from '@eat2goal/shared';
import { Button } from '../../components/Button';
import { useProfileStore } from '../../stores/profileStore';
import { apiPut } from '../../lib/api';

interface Props {
  onNext: () => void;
  onBack: () => void;
}

export function Step4BudgetHousehold({ onNext, onBack }: Props) {
  const { budget, setBudget } = useProfileStore();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Budget>({
    resolver: zodResolver(budgetSchema),
    defaultValues: {
      weeklyBudgetInr: budget.weeklyBudgetInr ?? 2000,
      householdSize: budget.householdSize ?? 2,
      treatMealsPerWeek: budget.treatMealsPerWeek ?? 1,
    },
  });

  const treatMeals = watch('treatMealsPerWeek');

  async function onSubmit(data: Budget) {
    await apiPut('/profile/budget', data);
    setBudget(data);
    onNext();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
      <div>
        <label className="mb-1 block text-sm font-medium text-ink" htmlFor="budget">
          Weekly grocery budget (₹)
        </label>
        <input
          id="budget"
          type="number"
          inputMode="numeric"
          placeholder="2000"
          {...register('weeklyBudgetInr', { valueAsNumber: true })}
          className="w-full rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink placeholder:text-ink-soft focus:border-primary focus:outline-none"
        />
        {errors.weeklyBudgetInr && (
          <p className="mt-1 text-xs text-danger">{errors.weeklyBudgetInr.message}</p>
        )}
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium text-ink" htmlFor="household">
          Household size
        </label>
        <input
          id="household"
          type="number"
          inputMode="numeric"
          min={1}
          max={10}
          placeholder="2"
          {...register('householdSize', { valueAsNumber: true })}
          className="w-full rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink placeholder:text-ink-soft focus:border-primary focus:outline-none"
        />
        {errors.householdSize && (
          <p className="mt-1 text-xs text-danger">{errors.householdSize.message}</p>
        )}
      </div>

      <div>
        <p className="mb-2 text-sm font-medium text-ink">Treat meals per week</p>
        <p className="mb-3 text-xs text-ink-soft">
          Meals outside your plan — eating out, ordering in, etc.
        </p>
        <div className="flex gap-3">
          {[0, 1, 2].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setValue('treatMealsPerWeek', n, { shouldValidate: true })}
              className={`flex h-14 flex-1 items-center justify-center rounded-xl border text-lg font-bold transition-colors ${
                treatMeals === n
                  ? 'border-primary bg-primary-tint text-primary'
                  : 'border-line bg-card text-ink'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
        {errors.treatMealsPerWeek && (
          <p className="mt-1 text-xs text-danger">{errors.treatMealsPerWeek.message}</p>
        )}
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
