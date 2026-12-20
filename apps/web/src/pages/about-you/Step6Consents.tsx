import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { consentsSchema } from '@eat2goal/shared';
import type { Consents } from '@eat2goal/shared';
import { Lock } from 'lucide-react';
import { Button } from '../../components/Button';
import { useProfileStore } from '../../stores/profileStore';
import { apiPut } from '../../lib/api';

interface Props {
  onNext: () => void;
}

export function Step6Consents({ onNext }: Props) {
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
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4">
        <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">One last thing</h1>

        <div className="rounded-2xl border border-line bg-card p-3.5">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              {...register('dataProcessing')}
              className="mt-0.5 h-5 w-5 shrink-0 rounded border-line accent-primary"
            />
            <span className="text-sm leading-normal text-ink">
              I agree that Eat2Goal may store and process my health and nutrition data to generate a
              personalised meal plan. I can delete my data at any time from Profile settings.
            </span>
          </label>
          {errors.dataProcessing && (
            <p className="mt-2 text-xs text-danger">{errors.dataProcessing.message}</p>
          )}
        </div>

        <div className="flex items-start gap-2 text-[13px] leading-normal text-ink-soft">
          <Lock size={18} className="shrink-0" aria-hidden="true" />
          <span>
            Your data is stored securely and never sold to third parties. Health answers are
            encrypted and not readable by our team.
          </span>
        </div>
      </div>

      <div className="px-5 pb-6 pt-3">
        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'See my targets'}
        </Button>
      </div>
    </form>
  );
}
