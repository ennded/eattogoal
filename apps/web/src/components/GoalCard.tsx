import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';

export type GoalCardState = 'idle' | 'selected' | 'locked';

interface GoalCardProps {
  id: string;
  label: string;
  description: string;
  icon: ReactNode;
  state: GoalCardState;
  onClick?: () => void;
}

export function GoalCard({ label, description, icon, state, onClick }: GoalCardProps) {
  const isLocked = state === 'locked';
  const isSelected = state === 'selected';

  return (
    <button
      type="button"
      disabled={isLocked}
      onClick={onClick}
      className={[
        'relative flex flex-col items-start gap-1 rounded-2xl border-2 p-4 text-left transition-all',
        'min-h-[44px] w-full',
        isLocked
          ? 'cursor-not-allowed border-line bg-page opacity-60'
          : isSelected
            ? 'border-primary bg-primary-tint shadow-sm'
            : 'border-line bg-card hover:border-primary/50',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-pressed={isSelected}
    >
      {isLocked && (
        <span className="absolute right-3 top-3 text-ink-soft">
          <Lock size={14} />
        </span>
      )}
      <span className="text-2xl">{icon}</span>
      <span className={`text-sm font-semibold ${isSelected ? 'text-primary' : 'text-ink'}`}>
        {label}
      </span>
      <span className="text-xs text-ink-soft">{description}</span>
      {isLocked && (
        <span className="mt-1 rounded-full bg-line px-2 py-0.5 text-xs text-ink-soft">
          Coming soon
        </span>
      )}
    </button>
  );
}
