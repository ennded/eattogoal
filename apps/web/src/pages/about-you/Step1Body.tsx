import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { bodySchema } from '@eat2goal/shared';
import type { Body } from '@eat2goal/shared';
import { Button } from '../../components/Button';
import { useProfileStore } from '../../stores/profileStore';
import { apiPut } from '../../lib/api';

interface Props {
  onNext: () => void;
}

const SEX_OPTIONS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];

export function Step1Body({ onNext }: Props) {
  const { body, setBody } = useProfileStore();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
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

  async function onSubmit(data: Body) {
    await apiPut('/profile/body', data);
    setBody(data);
    onNext();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
      <div>
        <label className="mb-1 block text-sm font-medium text-ink" htmlFor="age">
          Age
        </label>
        <input
          id="age"
          type="number"
          inputMode="numeric"
          placeholder="27"
          {...register('age', { valueAsNumber: true })}
          className="w-full rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink placeholder:text-ink-soft focus:border-primary focus:outline-none"
        />
        {errors.age && <p className="mt-1 text-xs text-danger">{errors.age.message}</p>}
      </div>

      <div>
        <p className="mb-2 text-sm font-medium text-ink">Sex</p>
        <div className="flex gap-2">
          {SEX_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setValue('sex', opt.value as Body['sex'], { shouldValidate: true })}
              className={`flex-1 rounded-xl border py-3 text-sm font-medium transition-colors ${
                selectedSex === opt.value
                  ? 'border-primary bg-primary-tint text-primary'
                  : 'border-line bg-card text-ink'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {errors.sex && <p className="mt-1 text-xs text-danger">{errors.sex.message}</p>}
      </div>

      <div className="flex gap-3">
        <div className="flex-1">
          <label className="mb-1 block text-sm font-medium text-ink" htmlFor="heightCm">
            Height (cm)
          </label>
          <input
            id="heightCm"
            type="number"
            inputMode="numeric"
            placeholder="170"
            {...register('heightCm', { valueAsNumber: true })}
            className="w-full rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink placeholder:text-ink-soft focus:border-primary focus:outline-none"
          />
          {errors.heightCm && <p className="mt-1 text-xs text-danger">{errors.heightCm.message}</p>}
        </div>
        <div className="flex-1">
          <label className="mb-1 block text-sm font-medium text-ink" htmlFor="weightKg">
            Weight (kg)
          </label>
          <input
            id="weightKg"
            type="number"
            inputMode="decimal"
            placeholder="72"
            {...register('weightKg', { valueAsNumber: true })}
            className="w-full rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink placeholder:text-ink-soft focus:border-primary focus:outline-none"
          />
          {errors.weightKg && <p className="mt-1 text-xs text-danger">{errors.weightKg.message}</p>}
        </div>
      </div>

      <Button type="submit" className="mt-2 w-full" disabled={isSubmitting}>
        {isSubmitting ? 'Saving…' : 'Next'}
      </Button>
    </form>
  );
}
