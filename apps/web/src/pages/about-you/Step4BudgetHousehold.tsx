import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { budgetSchema, minWeeklyBudget } from '@eat2goal/shared';
import type { Budget } from '@eat2goal/shared';
import { Minus, Plus } from 'lucide-react';
import { Button } from '../../components/Button';
import { SliderField } from '../../components/SliderField';
import { useProfileStore } from '../../stores/profileStore';
import { apiPut } from '../../lib/api';

interface Props {
  onNext: () => void;
}

const MIN_BUDGET = 1000;
const MAX_BUDGET = 8000;
const MIN_PEOPLE = 1;
const MAX_PEOPLE = 10;

const formatRs = (n: number) => `Rs ${n.toLocaleString('en-IN')}`;

export function Step4BudgetHousehold({ onNext }: Props) {
  const { budget, setBudget } = useProfileStore();
  const {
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
  const people = watch('householdSize');
  const weeklyBudget = watch('weeklyBudgetInr');

  const peopleNow = Number.isFinite(people) ? people : 2;
  // Keep the slider range wide enough for a budget saved earlier.
  const lowest = Math.max(MIN_BUDGET, minWeeklyBudget(peopleNow));
  const sliderMin = Math.min(lowest, Number.isFinite(weeklyBudget) ? weeklyBudget : lowest);
  const sliderMax = Math.max(MAX_BUDGET, Number.isFinite(weeklyBudget) ? weeklyBudget : MAX_BUDGET);

  async function onSubmit(data: Budget) {
    await apiPut('/profile/budget', data);
    setBudget(data);
    onNext();
  }

  function setPeople(n: number) {
    const next = Math.min(Math.max(n, MIN_PEOPLE), MAX_PEOPLE);
    setValue('householdSize', next, { shouldValidate: true });
    // More people need a higher budget: the API refuses less than Rs 500 for each person.
    if (weeklyBudget < minWeeklyBudget(next)) {
      setValue('weeklyBudgetInr', minWeeklyBudget(next), { shouldValidate: true });
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4">
        <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">Your home and budget</h1>

        <div className="flex items-center justify-between rounded-[20px] border border-line bg-card px-4 py-3.5">
          <div>
            <div className="text-[15px] font-bold text-ink">People eating at home</div>
            <div className="text-[13px] text-ink-soft">Including you</div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Fewer people"
              disabled={peopleNow <= MIN_PEOPLE}
              onClick={() => setPeople(peopleNow - 1)}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-line text-ink disabled:opacity-40"
            >
              <Minus size={20} aria-hidden="true" />
            </button>
            <span className="w-5 text-center text-2xl font-extrabold text-ink" aria-live="polite">
              {peopleNow}
            </span>
            <button
              type="button"
              aria-label="More people"
              disabled={peopleNow >= MAX_PEOPLE}
              onClick={() => setPeople(peopleNow + 1)}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-line text-ink disabled:opacity-40"
            >
              <Plus size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
        {errors.householdSize && (
          <p className="text-xs text-danger">{errors.householdSize.message}</p>
        )}

        <SliderField
          id="budget"
          title="Weekly grocery budget"
          ariaLabel="Weekly grocery budget"
          unit=""
          value={weeklyBudget}
          min={sliderMin}
          max={sliderMax}
          step={500}
          minLabel={formatRs(sliderMin)}
          maxLabel={formatRs(sliderMax)}
          formatValue={formatRs}
          onChange={(n) => setValue('weeklyBudgetInr', n, { shouldValidate: true })}
        />
        {errors.weeklyBudgetInr && (
          <p className="text-xs text-danger">{errors.weeklyBudgetInr.message}</p>
        )}

        <div className="flex flex-col gap-2">
          <span className="text-[15px] font-bold text-ink">Treat meals per week</span>
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((n) => {
              const on = treatMeals === n;
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setValue('treatMealsPerWeek', n, { shouldValidate: true })}
                  className={`flex h-16 items-center justify-center rounded-2xl text-xl ${
                    on
                      ? 'border-2 border-primary bg-primary-tint font-extrabold text-primary'
                      : 'border border-line bg-card font-semibold text-ink'
                  }`}
                >
                  {n}
                </button>
              );
            })}
          </div>
          <span className="text-[13px] text-ink-soft">
            Meals outside your plan, like eating out or ordering in.
          </span>
          {errors.treatMealsPerWeek && (
            <p className="text-xs text-danger">{errors.treatMealsPerWeek.message}</p>
          )}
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
