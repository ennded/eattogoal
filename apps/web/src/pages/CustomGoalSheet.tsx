import { useState } from 'react';
import type { CustomGoalResult } from '@eat2goal/shared';
import { Button } from '../components/Button';
import { useGoalStore } from '../stores/goalStore';
import { apiPost } from '../lib/api';

const GOAL_LABEL: Record<string, string> = {
  lose: 'Lose weight',
  gain: 'Gain weight',
  build_muscle: 'Build muscle',
  eat_healthy: 'Eat healthy',
  more_protein: 'More protein',
  budget: 'Budget meals',
  quick_meals: 'Quick meals',
  home_style: 'Home style',
};

interface Props {
  onClose: () => void;
  onConfirm: () => void;
}

export function CustomGoalSheet({ onClose, onConfirm }: Props) {
  const { setCustomGoal } = useGoalStore();
  const [text, setText] = useState('');
  const [result, setResult] = useState<CustomGoalResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleParse() {
    if (!text.trim()) return;
    setLoading(true);
    setError('');
    try {
      const data = (await apiPost('/profile/custom-goal', { text })) as CustomGoalResult;
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse goal');
    } finally {
      setLoading(false);
    }
  }

  function handleConfirm() {
    if (!result) return;
    setCustomGoal(result.mainGoal, result.addOns, result.targetWeightKg, result.targetDate);
    onConfirm();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
      <div
        className="w-full rounded-t-3xl bg-card px-5 pb-8 pt-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 h-1 w-10 rounded-full bg-line mx-auto" />
        <h2 className="mb-3 text-lg font-bold text-ink">Describe your goal</h2>

        {!result ? (
          <>
            <textarea
              className="w-full rounded-xl border border-line bg-page px-4 py-3 text-sm text-ink placeholder:text-ink-soft focus:border-primary focus:outline-none"
              rows={3}
              placeholder="e.g. I want to lose 10 kg in 3 months with home-cooked food"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {error && <p className="mt-2 text-xs text-danger">{error}</p>}
            <Button className="mt-4 w-full" onClick={handleParse} disabled={!text.trim() || loading}>
              {loading ? 'Parsing…' : 'Parse goal'}
            </Button>
          </>
        ) : result.safety === 'see_doctor' ? (
          <div className="rounded-xl bg-warning/10 px-4 py-4">
            <p className="mb-2 font-semibold text-ink">Please consult a doctor first 🩺</p>
            <p className="text-sm text-ink-soft">
              Your goal involves health conditions or targets that need medical guidance. Please
              speak with a doctor before starting a new diet plan.
            </p>
            <Button variant="secondary" className="mt-4 w-full" onClick={() => setResult(null)}>
              Try a different goal
            </Button>
          </div>
        ) : (
          <div>
            {result.safety === 'adjusted' && (
              <div className="mb-3 rounded-xl bg-warning/10 px-4 py-3 text-sm text-ink-soft">
                ⚠️ Your target pace was too fast. We adjusted it to a safe rate (≤1 kg/week).
              </div>
            )}
            <div className="rounded-xl border border-line bg-page px-4 py-3 text-sm space-y-1">
              <p>
                <span className="font-medium text-ink">Main goal:</span>{' '}
                {GOAL_LABEL[result.mainGoal] ?? result.mainGoal}
              </p>
              {result.addOns.length > 0 && (
                <p>
                  <span className="font-medium text-ink">Add-ons:</span>{' '}
                  {result.addOns.map((a) => GOAL_LABEL[a] ?? a).join(', ')}
                </p>
              )}
              {result.targetWeightKg && (
                <p>
                  <span className="font-medium text-ink">Target:</span> {result.targetWeightKg} kg
                </p>
              )}
            </div>
            <div className="mt-4 flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setResult(null)}>
                Edit
              </Button>
              <Button className="flex-1" onClick={handleConfirm}>
                Confirm
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
