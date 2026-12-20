import type { ReactNode } from 'react';
import { Check } from 'lucide-react';

interface ChipProps {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}

/** Pill chip from the mockups: filled green + check when selected, white with line otherwise. */
export function Chip({ selected, onClick, children }: ChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={[
        'flex h-9 min-w-[44px] items-center justify-center gap-1 rounded-full px-3.5 text-sm font-semibold transition-colors',
        selected ? 'bg-primary text-white' : 'border border-line bg-card text-ink',
      ].join(' ')}
    >
      {selected && <Check size={16} aria-hidden="true" />}
      {children}
    </button>
  );
}
