import { oldestPriceText, rangeText, samplePriceText } from '../src/lib/priceText';

const prices = { lowInr: 1100, highInr: 1400, oldestOn: '2027-01-03', pricedCount: 20, sampleCount: 0, oldCount: 0 };

describe('price texts', () => {
  it('range', () => {
    expect(rangeText(prices)).toBe('Rs 1,100 to Rs 1,400');
    expect(rangeText({ lowInr: 0, highInr: 0 })).toBe('Rs 0');
  });
  it('samples', () => {
    expect(samplePriceText(prices)).toBeNull();
    expect(samplePriceText({ ...prices, sampleCount: 3 })).toMatch(/^3 of 20 prices are samples/);
    expect(samplePriceText({ ...prices, sampleCount: 20 })).toBe('All prices here are samples, not real shop prices.');
  });
  it('oldest date, with the year only when it is another year', () => {
    expect(oldestPriceText(prices, '2027-02-01')).toBe('Oldest price checked 3 Jan');
    expect(oldestPriceText(prices, '2028-02-01')).toBe('Oldest price checked 3 Jan 2027');
    expect(oldestPriceText({ ...prices, oldestOn: null })).toBeNull();
  });
});
