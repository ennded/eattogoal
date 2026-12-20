import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import {
  Clock,
  Dumbbell,
  Egg,
  IndianRupee,
  Salad,
  TrendingDown,
  TrendingUp,
  UtensilsCrossed,
} from 'lucide-react';
import { GoalCard } from '../components/GoalCard';
import { Button } from '../components/Button';
import { FlowHeader } from '../components/FlowHeader';
import { PhoneShell } from '../components/PhoneShell';
import { useGoalStore } from '../stores/goalStore';
import type { MainGoalCard, AddOnCard } from '@eat2goal/shared';

type AnyCard = MainGoalCard | AddOnCard;

const MAIN_GOALS: MainGoalCard[] = ['lose', 'gain', 'build_muscle', 'eat_healthy'];

const ICON_SIZE = 22;

const CARDS: Array<{
  id: AnyCard;
  label: string;
  description: string;
  icon: ReactNode;
  tint: string;
}> = [
  { id: 'lose', label: 'Lose weight', description: 'Slow, steady fat loss', icon: <TrendingDown size={ICON_SIZE} />, tint: 'bg-tint-lose text-tint-lose-ink' },
  { id: 'gain', label: 'Gain weight', description: 'Healthy weight gain', icon: <TrendingUp size={ICON_SIZE} />, tint: 'bg-tint-gain text-tint-gain-ink' },
  { id: 'build_muscle', label: 'Build muscle', description: 'More strength from food', icon: <Dumbbell size={ICON_SIZE} />, tint: 'bg-tint-muscle text-tint-muscle-ink' },
  { id: 'eat_healthy', label: 'Eat healthy', description: 'Balanced everyday meals', icon: <Salad size={ICON_SIZE} />, tint: 'bg-tint-healthy text-tint-healthy-ink' },
  { id: 'more_protein', label: 'More protein', description: 'Hit your protein daily', icon: <Egg size={ICON_SIZE} />, tint: 'bg-tint-protein text-tint-protein-ink' },
  { id: 'budget', label: 'Eat on a budget', description: 'Good food, less spend', icon: <IndianRupee size={ICON_SIZE} />, tint: 'bg-tint-budget text-tint-budget-ink' },
  { id: 'quick_meals', label: 'Quick meals', description: 'Ready in 20 minutes', icon: <Clock size={ICON_SIZE} />, tint: 'bg-tint-quick text-tint-quick-ink' },
  { id: 'home_style', label: 'Home-style food', description: 'Like ghar ka khana', icon: <UtensilsCrossed size={ICON_SIZE} />, tint: 'bg-tint-home text-tint-home-ink' },
];

const COMING_SOON = [
  { id: 'cs1', label: 'Diabetes-friendly', description: 'Coming soon' },
  { id: 'cs2', label: 'Cholesterol care', description: 'Coming soon' },
  { id: 'cs3', label: 'PCOS care', description: 'Coming soon' },
];

function isMainGoal(id: AnyCard): id is MainGoalCard {
  return (MAIN_GOALS as string[]).includes(id);
}

export function GoalsPage() {
  const navigate = useNavigate();
  const { setGoals } = useGoalStore();
  const [selected, setSelected] = useState<AnyCard[]>([]);
  const [error, setError] = useState('');

  const mainGoalSelected = selected.find((id) => isMainGoal(id)) ?? null;

  function toggle(id: AnyCard) {
    setError('');
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);

      if (isMainGoal(id) && mainGoalSelected !== null && mainGoalSelected !== id) {
        // Replace existing main goal
        return [...prev.filter((x) => !isMainGoal(x)), id];
      }

      if (prev.length >= 3) {
        setError('You can pick at most 3 goals');
        return prev;
      }

      return [...prev, id];
    });
  }

  function handleContinue() {
    if (!mainGoalSelected) {
      setError('Pick at least one main goal (Lose weight, Gain weight, Build muscle, or Eat healthy)');
      return;
    }
    const addOns = selected.filter((id): id is AddOnCard => !isMainGoal(id));
    setGoals(mainGoalSelected, addOns);
    navigate('/login');
  }

  return (
    <PhoneShell>
      <FlowHeader label="Step 1 of 3" progress={15} />

      <div className="flex flex-1 flex-col gap-3 px-5 pt-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">
            What do you want to work on?
          </h1>
          <p className="text-sm text-ink-soft">Pick up to 3. Choose at least one main goal.</p>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {CARDS.map((card) => (
            <GoalCard
              key={card.id}
              id={card.id}
              label={card.label}
              description={card.description}
              icon={card.icon}
              tintClass={card.tint}
              isMain={card.id === mainGoalSelected}
              state={selected.includes(card.id) ? 'selected' : 'idle'}
              onClick={() => toggle(card.id)}
            />
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {COMING_SOON.map((card) => (
            <GoalCard
              key={card.id}
              id={card.id}
              label={card.label}
              description={card.description}
              icon={null}
              state="locked"
            />
          ))}
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}
      </div>

      <div className="flex flex-col items-center gap-2.5 px-5 pb-6 pt-3">
        <span className="text-[13px] font-semibold text-ink-soft">
          {selected.length} of 3 selected
        </span>
        <Button size="lg" className="w-full" disabled={!mainGoalSelected} onClick={handleContinue}>
          Continue
        </Button>
      </div>
    </PhoneShell>
  );
}
