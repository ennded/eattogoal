import { budgetState, type BudgetState, type PriceCheck } from '@eat2goal/shared';
import { formatRs } from './budgetRules';
import { dateLabel, indiaToday } from './planDates';

// How the grocery estimate is put into words. The numbers come from the API.

/** "Rs 1,100 to Rs 1,400". */
export const rangeText = ({ lowInr, highInr }: Pick<PriceCheck, 'lowInr' | 'highInr'>): string =>
  lowInr === highInr ? formatRs(highInr) : `${formatRs(lowInr)} to ${formatRs(highInr)}`;

const VERDICT: Record<BudgetState, string> = {
  within: 'Within your budget',
  close: 'Close to your budget, may go a little over',
  over: 'Over your budget',
};

export function budgetVerdict(totalInr: number, prices: PriceCheck, budgetInr: number): { state: BudgetState; text: string } {
  const state = budgetState(totalInr, prices.highInr, budgetInr);
  return { state, text: VERDICT[state] };
}

/** Said whenever a sample price is in the total. Null: every price is real. */
export function samplePriceText({ sampleCount, pricedCount }: PriceCheck): string | null {
  if (sampleCount === 0) return null;
  if (sampleCount === pricedCount) return 'All prices here are samples, not real shop prices.';
  return `${sampleCount} of ${pricedCount} prices are samples, not real shop prices. They are marked Estimate.`;
}

/** "Oldest price checked 3 Jan", with the year when it is not this year. Null: no price was ever checked. */
export function oldestPriceText({ oldestOn }: PriceCheck, today = indiaToday()): string | null {
  if (!oldestOn) return null;
  const year = oldestOn.slice(0, 4);
  return `Oldest price checked ${dateLabel(oldestOn)}${year === today.slice(0, 4) ? '' : ` ${year}`}`;
}
