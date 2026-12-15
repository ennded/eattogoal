import { useState } from 'react';
import { Button } from '../../components/Button';
import { useProfileStore } from '../../stores/profileStore';
import { apiPost } from '../../lib/api';

interface Props {
  onEligible: () => void;
  onIneligible: () => void;
  onBack: () => void;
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

export function Step5HealthCheck({ onEligible, onIneligible, onBack }: Props) {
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
    <div className="flex flex-col gap-4">
      <div className="rounded-xl border border-line bg-card p-4">
        <p className="text-xs text-ink-soft">
          🔒 Your answers are encrypted and never shared with anyone or sent to AI.
          We use them only to check whether this plan is safe for you.
        </p>
      </div>

      {QUESTIONS.map((q) => (
        <div key={q.key} className="rounded-xl border border-line bg-card p-4">
          <p className="mb-3 text-sm font-medium text-ink">{q.label}</p>
          <div className="flex gap-3">
            {[
              { value: true, label: 'Yes' },
              { value: false, label: 'No' },
            ].map((opt) => (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => setAnswer(q.key, opt.value)}
                className={`flex-1 rounded-xl border py-2.5 text-sm font-medium transition-colors ${
                  answers[q.key] === opt.value
                    ? opt.value
                      ? 'border-warning bg-warning/10 text-warning'
                      : 'border-primary bg-primary-tint text-primary'
                    : 'border-line text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      ))}

      {error && <p className="text-sm text-danger">{error}</p>}

      <div className="flex gap-3">
        <Button type="button" variant="secondary" className="flex-1" onClick={onBack}>
          Back
        </Button>
        <Button
          type="button"
          className="flex-1"
          disabled={!allAnswered || loading}
          onClick={handleSubmit}
        >
          {loading ? 'Checking…' : 'Next'}
        </Button>
      </div>
    </div>
  );
}
