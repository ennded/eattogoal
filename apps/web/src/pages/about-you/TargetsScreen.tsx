import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Info, ShieldCheck, X } from 'lucide-react';
import { Button } from '../../components/Button';
import { FlowHeader } from '../../components/FlowHeader';
import { PhoneShell } from '../../components/PhoneShell';
import { apiGet } from '../../lib/api';
import { useProfileStore } from '../../stores/profileStore';

interface MealShare {
  calories: number;
  protein: number;
}

interface TargetsData {
  calcVersion: string;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  bmr: number;
  tdee: number;
}

interface TargetsResponse {
  targets: TargetsData;
  mealSplit: {
    breakfast: MealShare;
    lunch: MealShare;
    snack: MealShare;
    dinner: MealShare;
  };
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');

function LegendItem({ label, grams, color }: { label: string; grams: number; color: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 rounded-[3px] ${color}`} aria-hidden="true" />
      <span>{label}</span>
      <span>{grams} g</span>
    </span>
  );
}

function MealRow({ label, share }: { label: string; share: MealShare }) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <span className="text-sm text-ink">{label}</span>
      <span className="text-sm font-semibold text-ink">
        {share.calories} kcal · {share.protein}g protein
      </span>
    </div>
  );
}

function WhyStep({ n, title, text }: { n: number; title: string; text: string }) {
  return (
    <div className="flex gap-3">
      <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-primary-tint text-sm font-extrabold text-primary">
        {n}
      </span>
      <div>
        <div className="text-[15px] font-bold text-ink">{title}</div>
        <div className="text-sm leading-[1.45] text-ink-soft">{text}</div>
      </div>
    </div>
  );
}

export function TargetsScreen() {
  const navigate = useNavigate();
  const { reset } = useProfileStore();
  const [data, setData] = useState<TargetsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showWhy, setShowWhy] = useState(false);

  // One more with every "Try again".
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    apiGet('/profile/targets')
      .then((res) => setData(res as TargetsResponse))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load targets'))
      .finally(() => setLoading(false));
  }, [attempt]);

  function tryAgain() {
    setLoading(true);
    setError('');
    setAttempt((n) => n + 1);
  }

  function handleContinue() {
    reset();
    navigate('/');
  }

  if (loading) {
    return (
      <PhoneShell>
        <div className="flex flex-1 items-center justify-center">
          <p className="text-sm text-ink-soft">Calculating your targets…</p>
        </div>
      </PhoneShell>
    );
  }

  if (error || !data) {
    return (
      <PhoneShell>
        <div className="flex flex-1 flex-col items-center justify-center px-5">
          <p role="alert" className="mb-4 text-sm text-danger">
            {error || 'Could not load targets'}
          </p>
          <Button className="mb-3" onClick={tryAgain}>
            Try again
          </Button>
          <Button variant="secondary" onClick={() => navigate(-1)}>
            Go back
          </Button>
        </div>
      </PhoneShell>
    );
  }

  const { targets, mealSplit } = data;
  const proteinCals = targets.protein * 4;
  const fatCals = targets.fat * 9;
  const carbsCals = targets.carbs * 4;
  const pct = (cals: number) => Math.round((cals / targets.calories) * 100);
  const goalShift = Math.round(targets.calories - targets.tdee);
  const activityFactor = targets.bmr > 0 ? (targets.tdee / targets.bmr).toFixed(2) : null;

  return (
    <PhoneShell>
      <FlowHeader label="All done" onBack={() => navigate(-1)} />

      <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4">
        <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">Your daily targets</h1>

        {/* Dark targets card */}
        <div className="flex flex-col gap-4 rounded-[20px] bg-ink p-5 text-white">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[#c9d3cd]">Every day</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-4xl font-extrabold leading-none">{fmt(targets.calories)}</div>
              <div className="mt-1 text-sm text-[#c9d3cd]">kcal</div>
            </div>
            <div>
              <div className="text-4xl font-extrabold leading-none">{targets.protein} g</div>
              <div className="mt-1 text-sm text-[#c9d3cd]">protein</div>
            </div>
          </div>
          <div
            className="flex h-2.5 gap-[3px]"
            role="img"
            aria-label="Share of calories from protein, carbs and fat"
          >
            <span
              className="rounded-l-md bg-protein"
              style={{ width: `${pct(proteinCals)}%` }}
            />
            <span className="bg-carbs" style={{ width: `${pct(carbsCals)}%` }} />
            <span className="rounded-r-md bg-fat" style={{ width: `${pct(fatCals)}%` }} />
          </div>
          <div className="flex justify-between text-[13px]">
            <LegendItem label="Protein" grams={targets.protein} color="bg-protein" />
            <LegendItem label="Carbs" grams={targets.carbs} color="bg-carbs" />
            <LegendItem label="Fat" grams={targets.fat} color="bg-fat" />
          </div>
        </div>

        {/* Meal split */}
        <div className="rounded-2xl border border-line bg-card px-4 py-3.5">
          <h2 className="mb-1 text-[15px] font-bold text-ink">Meal split</h2>
          <div className="divide-y divide-line">
            <MealRow label="Breakfast" share={mealSplit.breakfast} />
            <MealRow label="Lunch" share={mealSplit.lunch} />
            <MealRow label="Snack" share={mealSplit.snack} />
            <MealRow label="Dinner" share={mealSplit.dinner} />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowWhy(true)}
          className="flex min-h-[44px] items-center gap-1.5 self-start text-[15px] font-bold text-ink"
        >
          <Info size={20} aria-hidden="true" />
          Why these numbers?
        </button>

        <p className="text-center text-xs text-ink-soft">
          General wellness guidance, not medical advice.
        </p>
      </div>

      <div className="px-5 pb-7 pt-3">
        <Button size="lg" className="w-full" onClick={handleContinue}>
          Build my plan
        </Button>
      </div>

      {/* Why sheet */}
      {showWhy && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45"
          onClick={() => setShowWhy(false)}
        >
          <div
            role="dialog"
            aria-label="How we worked it out"
            className="flex max-h-[90dvh] w-full max-w-[390px] flex-col gap-4 overflow-y-auto rounded-t-3xl bg-card px-5 pb-6 pt-2.5 shadow-[0_-8px_24px_rgba(20,32,26,0.12)]"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="h-1 w-10 self-center rounded bg-line" />
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-ink">How we worked it out</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowWhy(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-line text-ink"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-col gap-3.5">
              <WhyStep
                n={1}
                title={`Energy at rest: ${fmt(targets.bmr)} kcal`}
                text="What your body uses just to keep going, from your age, height and weight (Mifflin-St Jeor formula)."
              />
              <WhyStep
                n={2}
                title={`Your active day: ${fmt(targets.tdee)} kcal`}
                text={
                  activityFactor
                    ? `We multiply by ${activityFactor} for your activity level.`
                    : 'We adjust for your activity level.'
                }
              />
              <WhyStep
                n={3}
                title={`Your goal: ${fmt(targets.calories)} kcal`}
                text={
                  goalShift === 0
                    ? 'Your goal keeps you at your active-day energy.'
                    : `We ${goalShift > 0 ? 'add' : 'take off'} ${fmt(Math.abs(goalShift))} kcal for your goal.`
                }
              />
              <WhyStep
                n={4}
                title={`Protein: ${targets.protein} g`}
                text="Set at a goal-specific rate per kg of body weight, capped at 2 g per kg. Fat is 25% of calories and carbs are the rest."
              />
            </div>

            <div className="flex items-start gap-2.5 rounded-2xl bg-page p-3.5">
              <ShieldCheck size={22} className="shrink-0 text-primary" aria-hidden="true" />
              <span className="text-[13px] leading-normal text-ink">
                These targets are estimates for general wellness only. They are not medical advice.
                If you have health concerns, talk to a qualified healthcare professional.
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowWhy(false)}
              className="flex h-[52px] items-center justify-center rounded-full border border-line bg-card text-base font-bold text-ink"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </PhoneShell>
  );
}
