interface SliderFieldProps {
  id: string;
  title: string;
  /** Accessible name, e.g. "Height (cm)" */
  ariaLabel: string;
  unit: string;
  value: number | undefined;
  min: number;
  max: number;
  step?: number;
  minLabel: string;
  maxLabel: string;
  formatValue?: (n: number) => string;
  onChange: (n: number) => void;
}

/** White card with a title, big value and a green range slider (mockup 08 / 11). */
export function SliderField({
  id,
  title,
  ariaLabel,
  unit,
  value,
  min,
  max,
  step = 1,
  minLabel,
  maxLabel,
  formatValue = (n) => String(n),
  onChange,
}: SliderFieldProps) {
  const hasValue = typeof value === 'number' && Number.isFinite(value);
  const shown = hasValue ? Math.min(Math.max(value, min), max) : Math.round((min + max) / 2);
  const fill = hasValue ? ((shown - min) / (max - min)) * 100 : 0;

  return (
    <div className="flex flex-col gap-3 rounded-[20px] border border-line bg-card p-4">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-[15px] font-bold text-ink">
          {title}
        </label>
        <span className={`text-[28px] font-extrabold ${hasValue ? 'text-ink' : 'text-muted'}`}>
          {hasValue ? formatValue(value) : '—'}
          <span className="text-[15px] font-semibold text-ink-soft"> {unit}</span>
        </span>
      </div>
      <input
        id={id}
        type="range"
        aria-label={ariaLabel}
        className="e2g-range"
        min={min}
        max={max}
        step={step}
        value={shown}
        style={{ ['--fill' as string]: `${fill}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="flex justify-between text-xs text-ink-soft">
        <span>{minLabel}</span>
        <span>{maxLabel}</span>
      </div>
    </div>
  );
}
