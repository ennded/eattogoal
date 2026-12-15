import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { consentsSchema } from '@eat2goal/shared';
import type { Consents } from '@eat2goal/shared';
import { Button } from '../../components/Button';
import { useProfileStore } from '../../stores/profileStore';
import { apiPut } from '../../lib/api';

interface Props {
  onNext: () => void;
  onBack: () => void;
}

export function Step6Consents({ onNext, onBack }: Props) {
  const { setConsents } = useProfileStore();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Consents>({
    resolver: zodResolver(consentsSchema),
  });

  async function onSubmit(data: Consents) {
    await apiPut('/profile/consents', data);
    setConsents(data);
    onNext();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
      <div className="rounded-xl border border-line bg-card p-4">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            {...register('dataProcessing')}
            className="mt-0.5 h-5 w-5 rounded border-line accent-primary"
          />
          <span className="text-sm text-ink">
            I agree that Eat2Goal may store and process my health and nutrition data to generate a
            personalised meal plan. I can delete my data at any time from Profile settings.
          </span>
        </label>
        {errors.dataProcessing && (
          <p className="mt-2 text-xs text-danger">{errors.dataProcessing.message}</p>
        )}
      </div>

      <p className="text-xs text-ink-soft">
        Your data is stored securely and never sold to third parties.
        Health answers are encrypted and not readable by our team.
      </p>

      <div className="flex gap-3">
        <Button type="button" variant="secondary" className="flex-1" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" className="flex-1" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'See my targets'}
        </Button>
      </div>
    </form>
  );
}
