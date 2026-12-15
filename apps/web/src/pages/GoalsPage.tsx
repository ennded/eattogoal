import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GoalCard } from '../components/GoalCard';
import { Button } from '../components/Button';
import { useGoalStore } from '../stores/goalStore';
import type { MainGoalCard, AddOnCard } from '@eat2goal/shared';

type AnyCard = MainGoalCard | AddOnCard;

const MAIN_GOALS: MainGoalCard[] = ['lose', 'gain', 'build_muscle', 'eat_healthy'];

const CARDS: Array<{
  id: AnyCard;
  label: string;
  description: string;
  icon: string;
}> = [
  { id: 'lose', label: 'Lose weight', description: 'Reach a healthier weight', icon: '⚖️' },
  { id: 'gain', label: 'Gain weight', description: 'Build mass safely', icon: '📈' },
  { id: 'build_muscle', label: 'Build muscle', description: 'Increase strength & size', icon: '💪' },
  { id: 'eat_healthy', label: 'Eat healthy', description: 'Balanced, nutritious meals', icon: '🥗' },
  { id: 'more_protein', label: 'More protein', description: 'Protein-rich Indian meals', icon: '🥩' },
  { id: 'budget', label: 'Budget meals', description: 'Affordable, wholesome food', icon: '💰' },
  { id: 'quick_meals', label: 'Quick meals', description: '30-minute recipes', icon: '⚡' },
  { id: 'home_style', label: 'Home style', description: 'Ghar ka khana vibes', icon: '🏠' },
];

const COMING_SOON = [
  { id: 'cs1', label: 'No added sugar', description: 'Cut sugar, not flavour', icon: '🚫🍬' },
  { id: 'cs2', label: 'Intermittent fasting', description: 'Time-restricted eating', icon: '⏰' },
  { id: 'cs3', label: 'Vegan', description: '100% plant-based', icon: '🌱' },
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
    <div className="flex min-h-screen flex-col bg-page px-4 pb-8 pt-6">
      <h1 className="mb-1 text-2xl font-bold text-ink">What&apos;s your goal?</h1>
      <p className="mb-6 text-sm text-ink-soft">
        Pick 1–3 cards. One main goal is required.
      </p>

      <div className="grid grid-cols-2 gap-3">
        {CARDS.map((card) => (
          <GoalCard
            key={card.id}
            id={card.id}
            label={card.label}
            description={card.description}
            icon={card.icon}
            state={selected.includes(card.id) ? 'selected' : 'idle'}
            onClick={() => toggle(card.id)}
          />
        ))}
        {COMING_SOON.map((card) => (
          <GoalCard
            key={card.id}
            id={card.id}
            label={card.label}
            description={card.description}
            icon={card.icon}
            state="locked"
          />
        ))}
      </div>

      {error && <p className="mt-4 text-sm text-danger">{error}</p>}

      <div className="mt-6">
        <Button
          className="w-full"
          disabled={!mainGoalSelected}
          onClick={handleContinue}
        >
          Continue
        </Button>
      </div>
    </div>
  );
}