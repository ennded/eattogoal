import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { activitySchema } from '@eat2goal/shared';
import type { Activity } from '@eat2goal/shared';
import { Button } from '../../components/Button';
import { useProfileStore } from '../../stores/profileStore';
import { apiPut } from '../../lib/api';

interface Props {
  onNext: () => void;
  onBack: () => void;
}

const ACTIVITY_OPTIONS = [
  { value: 'sitting', label: 'Mostly sitting', desc: 'Desk job, little exercise' },
  { value: 'light', label: 'Lightly active', desc: '1–3 days/week exercise' },
  { value: 'active', label: 'Active', desc: '3–5 days/week exercise' },
  { value: 'very_active', label: 'Very active', desc: 'Hard exercise 6–7 days/week' },
];

export function Step2Activity({ onNext, onBack }: Props) {
  const { activity, setActivity } = useProfileStore();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Activity>({
    resolver: zodResolver(activitySchema),
    defaultValues: {
      activityLevel: activity.activityLevel as Activity['activityLevel'] | undefined,
      workoutDaysPerWeek: activity.workoutDaysPerWeek,
    },
  });

  const selectedLevel = watch('activityLevel');

  async function onSubmit(data: Activity) {
    await apiPut('/profile/activity', data);
    setActivity(data);
    onNext();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
      <div>
        <p className="mb-3 text-sm font-medium text-ink">How active are you day to day?</p>
        <div className="flex flex-col gap-2">
          {ACTIVITY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setValue('activityLevel', opt.value as Activity['activityLevel'], { shouldValidate: true })}
              className={`flex items-start rounded-xl border p-4 text-left transition-colors ${
                selectedLevel === opt.value
                  ? 'border-primary bg-primary-tint'
                  : 'border-line bg-card'
              }`}
            >
              <div>
                <p className={`text-sm font-semibold ${selectedLevel === opt.value ? 'text-primary' : 'text-ink'}`}>
                  {opt.label}
                </p>
                <p className="text-xs text-ink-soft">{opt.desc}</p>
              </div>
            </button>
          ))}
        </div>
        {errors.activityLevel && (
          <p className="mt-1 text-xs text-danger">{errors.activityLevel.message}</p>
        )}
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium text-ink" htmlFor="workoutDays">
          Workout days per week
        </label>
        <input
          id="workoutDays"
          type="number"
          inputMode="numeric"
          min={0}
          max={7}
          placeholder="4"
          {...register('workoutDaysPerWeek', { valueAsNumber: true })}
          className="w-full rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink placeholder:text-ink-soft focus:border-primary focus:outline-none"
        />
        {errors.workoutDaysPerWeek && (
          <p className="mt-1 text-xs text-danger">{errors.workoutDaysPerWeek.message}</p>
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
