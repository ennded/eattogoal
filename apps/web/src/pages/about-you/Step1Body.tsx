import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { bodySchema } from '@eat2goal/shared';
import type { Body } from '@eat2goal/shared';
import { Check, Lock } from 'lucide-react';
import { Button } from '../../components/Button';
import { SliderField } from '../../components/SliderField';
import { useProfileStore } from '../../stores/profileStore';
import { apiPut } from '../../lib/api';

interface Props {
  part: 0 | 1;
  onPartChange: (part: 0 | 1) => void;
  onNext: () => void;
}

const SEX_OPTIONS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];

const MIN_AGE = 18;
const MAX_AGE = 120;
const FALLBACK_AGE = 27;

export function Step1Body({ part, onPartChange, onNext }: Props) {
  const { body, setBody } = useProfileStore();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    getValues,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<Body>({
    resolver: zodResolver(bodySchema),
    defaultValues: {
      age: body.age,
      sex: body.sex as Body['sex'] | undefined,
      heightCm: body.heightCm,
      weightKg: body.weightKg,
    },
  });

  const selectedSex = watch('sex');
  const age = watch('age');
  const heightCm = watch('heightCm');
  const weightKg = watch('weightKg');

  const centerAge =
    typeof age === 'number' && Number.isFinite(age)
      ? Math.min(Math.max(age, MIN_AGE), MAX_AGE)
      : FALLBACK_AGE;

  async function onSubmit(data: Body) {
    await apiPut('/profile/body', data);
    setBody(data);
    onNext();
  }

  // Check only age and gender with the same rules as bodySchema. (Validating the whole
  // form here would also complain about height and weight, which are on the next screen.)
  function goToHeightWeight() {
    const result = bodySchema
      .pick({ age: true, sex: true })
      .safeParse({ age: getValues('age'), sex: getValues('sex') });
    if (result.success) {
      clearErrors(['age', 'sex']);
      onPartChange(1);
      return;
    }
    for (const issue of result.error.issues) {
      const field = issue.path[0];
      if (field === 'age' || field === 'sex') {
        setError(field, { type: 'validate', message: issue.message });
      }
    }
  }

  function pickAge(n: number) {
    setValue('age', n, { shouldValidate: true });
  }

  function neighbour(offset: number, className: string) {
    const n = centerAge + offset;
    if (n < MIN_AGE || n > MAX_AGE) {
      return <span className={className}>&nbsp;</span>;
    }
    return (
      <button
        type="button"
        aria-label={`Set age to ${n}`}
        onClick={() => pickAge(n)}
        className={`relative flex min-h-[28px] min-w-[44px] items-center justify-center ${className}`}
      >
        {n}
      </button>
    );
  }

  function handleFormSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (part === 0) {
      // Enter key on the first screen moves on to height and weight instead of saving.
      e.preventDefault();
      goToHeightWeight();
      return;
    }
    void handleSubmit(onSubmit)(e);
  }

  return (
    <form onSubmit={handleFormSubmit} className="flex flex-1 flex-col" noValidate>
      {part === 0 ? (
        <div className="flex flex-1 flex-col gap-5 px-5 pt-5">
          <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">
            Tell us a little about you
          </h1>

          <div className="flex flex-col gap-2.5">
            <span className="text-[15px] font-bold text-ink">Gender</span>
            <div className="grid grid-cols-3 gap-2">
              {SEX_OPTIONS.map((opt) => {
                const on = selectedSex === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setValue('sex', opt.value as Body['sex'], { shouldValidate: true })
                    }
                    className={`flex h-[72px] flex-col items-center justify-center gap-1 rounded-2xl px-1.5 text-center text-[15px] ${
                      on
                        ? 'border-2 border-primary bg-primary-tint font-bold text-primary'
                        : 'border border-line bg-card font-semibold text-ink'
                    }`}
                  >
                    {on && <Check size={20} aria-hidden="true" />}
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {errors.sex && <p className="text-xs text-danger">{errors.sex.message}</p>}
          </div>

          <div className="flex flex-col gap-2.5">
            <label htmlFor="age" className="text-[15px] font-bold text-ink">
              Age
            </label>
            <div className="relative flex h-[196px] flex-col items-center justify-center gap-1.5 rounded-[20px] border border-line bg-card">
              <div className="absolute inset-x-4 top-1/2 -mt-6 h-12 rounded-xl bg-primary-tint" />
              {neighbour(-2, 'text-base text-muted')}
              {neighbour(-1, 'text-xl text-ink-soft')}
              <div className="relative flex h-11 items-center gap-2">
                <input
                  id="age"
                  type="number"
                  inputMode="numeric"
                  placeholder={String(FALLBACK_AGE)}
                  {...register('age', { valueAsNumber: true })}
                  className="w-20 bg-transparent text-center text-[32px] font-extrabold text-ink placeholder:text-muted focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <span className="text-[15px] font-semibold text-ink-soft">years</span>
              </div>
              {neighbour(1, 'text-xl text-ink-soft')}
              {neighbour(2, 'text-base text-muted')}
            </div>
            {errors.age && <p className="text-xs text-danger">{errors.age.message}</p>}
          </div>

          <div className="flex items-center gap-2 text-[13px] text-ink-soft">
            <Lock size={18} aria-hidden="true" />
            Used only to calculate your plan. Never shared.
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-4 px-5 pt-5">
          <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">Height and weight</h1>

          <SliderField
            id="heightCm"
            title="Height"
            ariaLabel="Height (cm)"
            unit="cm"
            value={heightCm}
            min={100}
            max={250}
            minLabel="100 cm"
            maxLabel="250 cm"
            onChange={(n) => setValue('heightCm', n, { shouldValidate: true })}
          />
          {errors.heightCm && <p className="text-xs text-danger">{errors.heightCm.message}</p>}

          <SliderField
            id="weightKg"
            title="Weight"
            ariaLabel="Weight (kg)"
            unit="kg"
            value={weightKg}
            min={20}
            max={300}
            minLabel="20 kg"
            maxLabel="300 kg"
            onChange={(n) => setValue('weightKg', n, { shouldValidate: true })}
          />
          {errors.weightKg && <p className="text-xs text-danger">{errors.weightKg.message}</p>}

          <div className="flex items-center gap-2 text-[13px] text-ink-soft">
            <Lock size={18} aria-hidden="true" />
            Used only to calculate your plan. Never shared.
          </div>
        </div>
      )}

      <div className="px-5 pb-6 pt-3">
        {part === 0 ? (
          <Button type="button" size="lg" className="w-full" onClick={goToHeightWeight}>
            Continue
          </Button>
        ) : (
          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : 'Continue'}
          </Button>
        )}
      </div>
    </form>
  );
}
