import { useState } from 'react';
import { Check, Lock } from 'lucide-react';
import { Button } from '../../components/Button';
import { useProfileStore } from '../../stores/profileStore';
import { apiPost } from '../../lib/api';

interface Props {
  onEligible: () => void;
  onIneligible: () => void;
}

const QUESTIONS = [
  { key: 'isPregnant', label: 'Are you currently pregnant?' },
  { key: 'isBreastfeeding', label: 'Are you currently breastfeeding?' },
  { key: 'hasKidneyDisease', label: 'Do you have kidney disease?' },
  { key: 'hasLiverDisease', label: 'Do you have liver disease?' },
  { key: 'hasDiabetesType1', label: 'Do you have Type 1 diabetes?' },
  { key: 'hasDiabetesType2', label: 'Do you have Type 2 diabetes?' },
  { key: 'usesInsulin', label: 'Do you use insulin?' },
  { key: 'hasHighCholesterol', label: 'Have you been told you have high cholesterol?' },
  { key: 'hasPcos', label: 'Have you been diagnosed with PCOS?' },
  { key: 'hasEatingDisorder', label: 'Have you been treated for an eating disorder?' },
] as const;

type AnswerKey = (typeof QUESTIONS)[number]['key'];
type Answers = Record<AnswerKey, boolean | null>;

const initialAnswers: Answers = {
  isPregnant: null,
  isBreastfeeding: null,
  hasKidneyDisease: null,
  hasLiverDisease: null,
  hasDiabetesType1: null,
  hasDiabetesType2: null,
  usesInsulin: null,
  hasHighCholesterol: null,
  hasPcos: null,
  hasEatingDisorder: null,
};

export function Step5HealthCheck({ onEligible, onIneligible }: Props) {
  // Health-check answers are kept in component state only — never persisted to localStorage.
  const [answers, setAnswers] = useState<Answers>(initialAnswers);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { setEligible } = useProfileStore();

  const allAnswered = QUESTIONS.every((q) => answers[q.key] !== null);

  function setAnswer(key: AnswerKey, value: boolean) {
    setAnswers((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit() {
    if (!allAnswered) return;
    setLoading(true);
    setError('');
    try {
      const payload = Object.fromEntries(
        QUESTIONS.map((q) => [q.key, answers[q.key]]),
      ) as Record<AnswerKey, boolean>;

      const result = await apiPost('/profile/health-check', payload) as {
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
          <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">A quick health check</h1>
          <p className="text-sm leading-normal text-ink-soft">
            This keeps your plan safe. Answer what you are comfortable with.
          </p>
        </div>

        {QUESTIONS.map((q) => (
          <div
            key={q.key}
            role="group"
            aria-label={q.label}
            className="flex flex-col gap-2.5 rounded-2xl border border-line bg-card p-3.5"
          >
            <span className="text-[15px] font-semibold leading-[1.4] text-ink">{q.label}</span>
            <div className="grid grid-cols-2 gap-2">
              {[
                { value: true, label: 'Yes' },
                { value: false, label: 'No' },
              ].map((opt) => {
                const on = answers[q.key] === opt.value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setAnswer(q.key, opt.value)}
                    className={`flex h-11 items-center justify-center gap-1 rounded-full text-[15px] ${
                      on
                        ? 'bg-primary font-bold text-white'
                        : 'border border-line bg-card font-semibold text-ink'
                    }`}
                  >
                    {on && <Check size={16} aria-hidden="true" />}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        <div className="flex items-center gap-2 text-[13px] text-ink-soft">
          <Lock size={18} aria-hidden="true" />
          Used only to calculate your plan. Never shared.
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}
      </div>

      <div className="px-5 pb-5 pt-3">
        <Button
          type="button"
          size="lg"
          className="w-full"
          disabled={!allAnswered || loading}
          onClick={handleSubmit}
        >
          {loading ? 'Checking…' : 'Continue'}
        </Button>
      </div>
    </div>
  );
}
