import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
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

function MacroBar({
  label,
  grams,
  calories,
  color,
  totalCalories,
}: {
  label: string;
  grams: number;
  calories: number;
  color: string;
  totalCalories: number;
}) {
  const pct = Math.round((calories / totalCalories) * 100);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="font-medium text-ink">{label}</span>
        <span className="text-ink-soft">
          {grams}g · {pct}%
        </span>
      </div>
      <div className="h-3 w-full overflow-hidden rounded-full bg-line">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function MealRow({ label, share }: { label: string; share: MealShare }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className="text-sm text-ink">{label}</span>
      <span className="text-sm font-medium text-ink">
        {share.calories} kcal · {share.protein}g protein
      </span>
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

  useEffect(() => {
    apiGet('/profile/targets')
      .then((res) => setData(res as TargetsResponse))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load targets'))
      .finally(() => setLoading(false));
  }, []);

  function handleContinue() {
    reset();
    navigate('/');
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page">
        <p className="text-sm text-ink-soft">Calculating your targets…</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-page px-6">
        <p className="mb-4 text-sm text-danger">{error || 'Could not load targets'}</p>
        <Button variant="secondary" onClick={() => navigate(-1)}>
          Go back
        </Button>
      </div>
    );
  }

  const { targets, mealSplit } = data;
  const proteinCals = targets.protein * 4;
  const fatCals = targets.fat * 9;
  const carbsCals = targets.carbs * 4;

  return (
    <div className="min-h-screen bg-page px-6 pb-10 pt-8">
      {/* Header */}
      <div className="mb-6 text-center">
        <div className="mb-1 flex items-center justify-center gap-2">
          <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
            Dietitian-checked rules
          </span>
        </div>
        <h1 className="mb-1 text-3xl font-bold text-ink">{targets.calories}</h1>
        <p className="text-sm text-ink-soft">kcal / day</p>
      </div>

      {/* Macro bars */}
      <div className="mb-6 flex flex-col gap-4 rounded-2xl bg-card p-5">
        <MacroBar
          label="Protein"
          grams={targets.protein}
          calories={proteinCals}
          color="bg-protein"
          totalCalories={targets.calories}
        />
        <MacroBar
          label="Carbs"
          grams={targets.carbs}
          calories={carbsCals}
          color="bg-carbs"
          totalCalories={targets.calories}
        />
        <MacroBar
          label="Fat"
          grams={targets.fat}
          calories={fatCals}
          color="bg-fat"
          totalCalories={targets.calories}
        />
      </div>

      {/* Meal split */}
      <div className="mb-6 rounded-2xl bg-card p-5">
        <h2 className="mb-1 text-sm font-semibold text-ink">Meal split</h2>
        <div className="divide-y divide-line">
          <MealRow label="Breakfast" share={mealSplit.breakfast} />
          <MealRow label="Lunch" share={mealSplit.lunch} />
          <MealRow label="Snack" share={mealSplit.snack} />
          <MealRow label="Dinner" share={mealSplit.dinner} />
        </div>
      </div>

      {/* Why these numbers */}
      <button
        type="button"
        onClick={() => setShowWhy(true)}
        className="mb-6 w-full rounded-xl border border-line bg-card py-3 text-sm font-medium text-primary"
      >
        Why these numbers? →
      </button>

      {/* Wellness disclaimer */}
      <p className="mb-8 text-xs text-ink-soft">
        These targets are estimates based on established nutrition guidelines and are for
        general wellness only. They are not medical advice. If you have health concerns,
        consult a qualified healthcare professional.
      </p>

      <Button className="w-full" onClick={handleContinue}>
        Go to my Home
      </Button>

      {/* Why sheet */}
      {showWhy && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/40"
          onClick={() => setShowWhy(false)}
        >
          <div
            className="w-full rounded-t-2xl bg-card px-6 pb-10 pt-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 h-1 w-10 rounded-full bg-line mx-auto" />
            <h2 className="mb-4 text-lg font-bold text-ink">Why these numbers?</h2>
            <div className="flex flex-col gap-3 text-sm text-ink-soft">
              <p>
                <strong className="text-ink">Calorie target</strong> — derived from your BMR (
                {Math.round(targets.bmr)} kcal) using Mifflin-St Jeor, adjusted for Indian
                metabolic patterns, multiplied by your activity level (TDEE {Math.round(targets.tdee)} kcal),
                then adjusted for your goal.
              </p>
              <p>
                <strong className="text-ink">Protein</strong> — set at a goal-specific rate per kg
                body weight, capped at 2 g/kg, ensuring muscle preservation or growth.
              </p>
              <p>
                <strong className="text-ink">Fat</strong> — 25% of total calories, covering
                essential fatty acids and fat-soluble vitamins.
              </p>
              <p>
                <strong className="text-ink">Carbs</strong> — the remainder after protein and fat
                calories are subtracted.
              </p>
            </div>
            <Button className="mt-6 w-full" onClick={() => setShowWhy(false)}>
              Got it
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
