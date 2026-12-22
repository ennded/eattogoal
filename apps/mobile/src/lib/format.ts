/** Whole number with commas: 2820 -> "2,820". */
export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('en-IN');
}
