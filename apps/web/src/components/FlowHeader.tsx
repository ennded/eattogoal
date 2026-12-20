import { ArrowLeft } from 'lucide-react';

interface FlowHeaderProps {
  /** e.g. "Step 2 of 3" */
  label?: string;
  /** 0–100. Leave out to hide the progress bar. */
  progress?: number;
  onBack?: () => void;
}

/** 44 px round back button, step label and 4 px progress bar (mockup header). */
export function FlowHeader({ label, progress, onBack }: FlowHeaderProps) {
  return (
    <div className="flex flex-col gap-3 px-5 pt-5">
      <div className="flex items-center justify-between">
        {onBack ? (
          <button
            type="button"
            aria-label="Back"
            onClick={onBack}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-card text-ink"
          >
            <ArrowLeft size={22} aria-hidden="true" />
          </button>
        ) : (
          <span className="w-11" />
        )}
        <span className="text-[13px] font-semibold text-ink-soft">{label}</span>
        <span className="w-11" />
      </div>
      {progress !== undefined && (
        <div className="h-1 rounded bg-line">
          <div
            className="h-full rounded bg-primary transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </div>
  );
}
