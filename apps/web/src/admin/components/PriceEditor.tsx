import { useState } from 'react';
import {
  MAX_PACKS,
  MAX_PACK_GRAMS,
  MAX_PRICE_PER_100G,
  packToGrams,
  pricePackInputSchema,
  pricePer100g,
  type PackUnit,
  type PricePackInput,
  type PriceRow,
} from '@eat2goal/shared';
import { Button } from '../../components/Button';

interface Props {
  row: PriceRow;
  onSave: (packs: PricePackInput[]) => void;
  onCancel: () => void;
  isSaving: boolean;
}

interface Draft {
  amount: string;
  unit: PackUnit;
  priceInr: string;
}

const UNIT_LABELS: Record<PackUnit, string> = { g: 'g', kg: 'kg', ml: 'ml', l: 'litres', piece: 'eggs' };

/** The price per 100 g of a typed pack, or what is wrong with it. The server checks the same again. */
function check({ amount, unit, priceInr }: Draft, row: PriceRow): { input: PricePackInput; grams: number; rate: number } | { problem: string } {
  const parsed = pricePackInputSchema.safeParse({ amount: Number(amount), unit, priceInr: Number(priceInr) });
  if (!parsed.success) return { problem: 'Enter a pack size and a price above 0' };
  const grams = packToGrams(parsed.data.amount, unit, row.units, row.gramsPerMl);
  if (grams === null) return { problem: 'Enter a whole number' };
  if (grams < 1 || grams > MAX_PACK_GRAMS) return { problem: `A pack is at most ${MAX_PACK_GRAMS / 1000} kg` };
  const rate = pricePer100g(parsed.data.priceInr, grams);
  if (rate > MAX_PRICE_PER_100G) return { problem: `Rs ${rate.toFixed(2)} per 100 g is too high` };
  return { input: parsed.data, grams, rate };
}

/** Edits the packs and prices of one item, in the units shops use. */
export function PriceEditor({ row, onSave, onCancel, isSaving }: Props) {
  const [drafts, setDrafts] = useState<Draft[]>(
    row.packs.map(({ amount, unit, priceInr }) => ({ amount: String(amount), unit, priceInr: String(priceInr) })),
  );
  const change = (index: number, part: Partial<Draft>) => setDrafts((all) => all.map((d, i) => (i === index ? { ...d, ...part } : d)));

  const checks = drafts.map((draft) => check(draft, row));
  const valid = checks.flatMap((c) => ('input' in c ? [c] : []));
  const sameSize = new Set(valid.map((c) => c.grams)).size !== valid.length;
  const canSave = valid.length === drafts.length && !sameSize && !isSaving;

  return (
    <form
      aria-label={`Edit price of ${row.itemName}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) onSave(valid.map((c) => c.input));
      }}
      className="flex flex-col gap-3 py-2"
    >
      {drafts.map((draft, index) => {
        const result = checks[index]!;
        const n = index + 1;
        return (
          <div key={index} className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
            <input
              type="number"
              step="any"
              aria-label={`Pack size ${n}`}
              value={draft.amount}
              onChange={(event) => change(index, { amount: event.target.value })}
              className="h-11 w-24 rounded-lg border border-line px-3 text-ink"
            />
            <select
              aria-label={`Unit ${n}`}
              value={draft.unit}
              onChange={(event) => change(index, { unit: event.target.value as PackUnit })}
              className="h-11 rounded-lg border border-line px-2 text-ink"
            >
              {row.units.map((unit) => (
                <option key={unit} value={unit}>
                  {UNIT_LABELS[unit]}
                </option>
              ))}
            </select>
            <span>for Rs</span>
            <input
              type="number"
              step="any"
              aria-label={`Pack price ${n}`}
              value={draft.priceInr}
              onChange={(event) => change(index, { priceInr: event.target.value })}
              className="h-11 w-24 rounded-lg border border-line px-3 text-ink"
            />
            {'rate' in result ? (
              <span data-testid={`rate-${n}`} className="font-semibold text-ink">
                = Rs {result.rate.toFixed(2)} per 100 g <span className="font-normal text-ink-soft">(saved: Rs {row.pricePer100g.toFixed(2)})</span>
              </span>
            ) : (
              <span data-testid={`rate-${n}`} className="text-danger">
                {result.problem}
              </span>
            )}
            {drafts.length > 1 ? (
              <Button type="button" variant="text" aria-label={`Remove pack ${n}`} onClick={() => setDrafts((all) => all.filter((_, i) => i !== index))}>
                Remove
              </Button>
            ) : null}
          </div>
        );
      })}
      {sameSize ? <p className="text-sm text-danger">Two packs have the same size.</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={!canSave}>
          {isSaving ? 'Saving…' : 'Save price'}
        </Button>
        {drafts.length < MAX_PACKS ? (
          <Button type="button" variant="secondary" onClick={() => setDrafts((all) => [...all, { amount: '', unit: row.units[0]!, priceInr: '' }])}>
            Add a pack size
          </Button>
        ) : null}
        <Button type="button" variant="text" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
