import type { ReactNode } from 'react';
import { Check, Lock } from 'lucide-react';

export type GoalCardState = 'idle' | 'selected' | 'locked';

interface GoalCardProps {
  id: string;
  label: string;
  description: string;
  icon: ReactNode;
  state: GoalCardState;
  /** Tailwind classes for the tint, e.g. "bg-tint-lose text-tint-lose-ink" */
  tintClass?: string;
  /** Show the "Main" badge (selected main goal) */
  isMain?: boolean;
  onClick?: () => void;
}

export function GoalCard({
  label,
  description,
  icon,
  state,
  tintClass = 'bg-card text-ink',
  isMain = false,
  onClick,
}: GoalCardProps) {
  const isLocked = state === 'locked';
  const isSelected = state === 'selected';

  if (isLocked) {
    // Compact grey card for goals that are not available yet
    return (
      <button
        type="button"
        disabled
        className="flex min-h-[44px] w-full cursor-not-allowed flex-col items-start gap-1 rounded-[14px] bg-locked p-2.5 text-left text-ink-soft"
      >
        <Lock size={18} aria-hidden="true" />
        <span className="text-xs font-bold text-ink">{label}</span>
        <span className="text-xs">{description}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isSelected}
      className={[
        'flex h-[84px] w-full flex-col justify-between rounded-2xl border-2 p-3 text-left transition-all',
        tintClass,
        isSelected
          ? 'border-primary shadow-[0_8px_18px_rgba(20,32,26,0.12)] -translate-y-0.5'
          : 'border-transparent',
      ].join(' ')}
    >
      <span className="flex items-center justify-between">
        <span aria-hidden="true">{icon}</span>
        {isSelected && (
          <span className="flex items-center gap-1.5">
            {isMain && (
              <span className="rounded-full bg-card px-2 py-0.5 text-xs font-bold text-primary">
                Main
              </span>
            )}
            <span
              aria-hidden="true"
              className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-primary text-white"
            >
              <Check size={14} strokeWidth={3} />
            </span>
          </span>
        )}
      </span>
      <span className="block">
        <span className="block text-[15px] font-bold leading-tight">{label}</span>
        <span className="block text-xs font-medium leading-tight tracking-tight">{description}</span>
      </span>
    </button>
  );
}
