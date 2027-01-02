import { useState } from 'react';
import { healthConditionsFor } from '@eat2goal/shared';
import type { Body } from '@eat2goal/shared';
import { useProfileStore } from '../../stores/profileStore';
import { apiPost } from '../../lib/api';

interface Props {
  onEligible: () => void;
  onIneligible: () => void;
}

/** One list and one yes/no. The answer is sent once and never says which condition it is. */
export function Step5HealthCheck({ onEligible, onIneligible }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { body, setEligible } = useProfileStore();
  // Gender comes from the body step. If it is missing, the full list is shown.
  const conditions = healthConditionsFor(body.sex as Body['sex'] | undefined);

  async function answer(anyApply: boolean) {
    setLoading(true);
    setError('');
    try {
      const result = (await apiPost('/profile/health-check', { anyApply })) as {
        eligible: boolean;
        doctorMessage: boolean;
      };

      setEligible(result.eligible);

      if (result.eligible) {
        onEligible();
      } else {
        onIneligible();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">
            Do any of these apply to you?
          </h1>
          <p className="text-sm leading-normal text-ink-soft">
            With these, a doctor should set your calories. This helps us know if a plan is right for you.
          </p>
        </div>

        <ul className="flex flex-col gap-3.5 rounded-2xl border border-line bg-card p-4">
          {conditions.map((condition) => (
            <li key={condition.key} className="flex items-center gap-3 text-base font-semibold text-ink">
              <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
              {condition.label}
            </li>
          ))}
        </ul>

        <p className="text-[13px] text-ink-soft">
          You don&apos;t need to say which one. We only save yes or no.
        </p>

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>

      {/* Two equal buttons on purpose: a highlighted "No" would push people past a safety question. */}
      <div className="flex flex-col gap-2.5 px-5 pb-5 pt-3">
        {[
          { anyApply: true, label: 'Yes, one or more' },
          { anyApply: false, label: 'No, none of these' },
        ].map((option) => (
          <button
            key={option.label}
            type="button"
            disabled={loading}
            onClick={() => void answer(option.anyApply)}
            className="h-[52px] w-full rounded-full border border-line bg-card text-base font-bold text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
