import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { activitySchema } from '@eat2goal/shared';
import type { Activity } from '@eat2goal/shared';
import { Activity as ActivityIcon, Armchair, Check, Dumbbell, Footprints } from 'lucide-react';
import { Button } from '../../components/Button';
import { useProfileStore } from '../../stores/profileStore';
import { apiPut } from '../../lib/api';

interface Props {
  onNext: () => void;
}

const ACTIVITY_OPTIONS: Array<{ value: string; label: string; desc: string; icon: ReactNode }> = [
  { value: 'sitting', label: 'Mostly sitting', desc: 'Desk job, little walking', icon: <Armchair size={22} /> },
  { value: 'light', label: 'Lightly active', desc: 'Daily walks, housework', icon: <Footprints size={22} /> },
  { value: 'active', label: 'Active', desc: 'Gym or sport 3 to 5 days a week', icon: <Dumbbell size={22} /> },
  { value: 'very_active', label: 'Very active', desc: 'Daily training or physical work', icon: <ActivityIcon size={22} /> },
];

const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7];

export function Step2Activity({ onNext }: Props) {
  const { activity, setActivity } = useProfileStore();
  const {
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
  const selectedDays = watch('workoutDaysPerWeek');

  async function onSubmit(data: Activity) {
    await apiPut('/profile/activity', data);
    setActivity(data);
    onNext();
  }

  function setDays(n: number) {
    setValue('workoutDaysPerWeek', n, { shouldValidate: true });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4">
        <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">How active is your week?</h1>

        <div className="flex flex-col gap-2">
          {ACTIVITY_OPTIONS.map((opt) => {
            const on = selectedLevel === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setValue('activityLevel', opt.value as Activity['activityLevel'], {
                    shouldValidate: true,
                  })
                }
                className={`flex min-h-[64px] items-center gap-3 rounded-2xl text-left ${
                  on
                    ? 'border-2 border-primary bg-primary-tint px-[13px] py-[9px]'
                    : 'border border-line bg-card px-3.5 py-2.5'
                }`}
              >
                <span className={on ? 'text-primary' : 'text-ink-soft'} aria-hidden="true">
                  {opt.icon}
                </span>
                <span className="flex-1">
                  <span className="block text-[15px] font-bold text-ink">{opt.label}</span>
                  <span className={`block text-[13px] ${on ? 'text-ink' : 'text-ink-soft'}`}>
                    {opt.desc}
                  </span>
                </span>
                {on && (
                  <span
                    aria-hidden="true"
                    className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white"
                  >
                    <Check size={15} strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {errors.activityLevel && (
          <p className="text-xs text-danger">{errors.activityLevel.message}</p>
        )}

        <div className="flex flex-col gap-2">
          <span className="text-[15px] font-bold text-ink">Workout days a week</span>
          <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Workout days a week">
            {DAY_OPTIONS.map((n) => {
              const on = selectedDays === n;
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setDays(n)}
                  className={`h-11 rounded-xl text-[15px] ${
                    on
                      ? 'bg-primary font-extrabold text-white'
                      : 'border border-line bg-card font-semibold text-ink'
                  }`}
                >
                  {n}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            aria-pressed={selectedDays === 0}
            onClick={() => setDays(0)}
            className={`flex h-9 w-fit min-w-[44px] items-center rounded-full px-3.5 text-sm font-semibold ${
              selectedDays === 0
                ? 'bg-primary text-white'
                : 'border border-line bg-card text-ink'
            }`}
          >
            No workouts
          </button>
          {errors.workoutDaysPerWeek && (
            <p className="text-xs text-danger">{errors.workoutDaysPerWeek.message}</p>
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
