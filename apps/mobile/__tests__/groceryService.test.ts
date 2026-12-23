import { budgetLine, formatGrams, parseAmount, setPantryAmount } from '../src/lib/groceryService';
import { useAuthStore } from '../src/stores/authStore';
import { DAL, GHEE, ONION, RICE, dalLine, groceryBody, pantryBody, riceLine, saltLine } from '../test-utils/groceryBody';
import { jsonResponse, testUser } from '../test-utils/helpers';

const originalFetch = globalThis.fetch;

/** A fake pantry server. Each GET and PUT answers after a short wait, so saves could overlap if not queued. */
function fakePantry(start: { foodId: string; grams: number }[]) {
  let pantry = start;
  const log: string[] = [];
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    log.push(`${init.method} ${url.split('/api/v1')[1]}`);
    if (init.method === 'PUT') pantry = (JSON.parse(String(init.body)) as { items: typeof pantry }).items;
    return jsonResponse(200, pantryBody(pantry));
  }) as unknown as typeof fetch;
  return { get: () => pantry, log };
}

beforeEach(() => {
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('setPantryAmount', () => {
  it('keeps the other pantry items', async () => {
    const server = fakePantry([{ foodId: GHEE, grams: 500 }, { foodId: ONION, grams: 300 }]);
    await setPantryAmount(DAL, 700);
    expect(server.get()).toEqual([{ foodId: GHEE, grams: 500 }, { foodId: ONION, grams: 300 }, { foodId: DAL, grams: 700 }]);
  });

  it('two fast saves run one after the other, so neither undoes the other', async () => {
    const server = fakePantry([{ foodId: ONION, grams: 300 }]);
    await Promise.all([setPantryAmount(DAL, 700), setPantryAmount(RICE, 1500)]);
    expect(server.get()).toEqual([{ foodId: ONION, grams: 300 }, { foodId: DAL, grams: 700 }, { foodId: RICE, grams: 1500 }]);
    expect(server.log).toEqual(['GET /pantry', 'PUT /pantry', 'GET /pantry', 'PUT /pantry']);
  });

  it('a failed save does not block the next one', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    await expect(setPantryAmount(DAL, 700)).rejects.toThrow('Cannot reach the server');
    const server = fakePantry([]);
    await setPantryAmount(DAL, 700);
    expect(server.get()).toEqual([{ foodId: DAL, grams: 700 }]);
  });

  it('0 takes the food off the pantry', async () => {
    const server = fakePantry([{ foodId: DAL, grams: 700 }, { foodId: ONION, grams: 300 }]);
    await setPantryAmount(DAL, 0);
    expect(server.get()).toEqual([{ foodId: ONION, grams: 300 }]);
  });
});

describe('amounts', () => {
  it('shows 1,000 g or more as kg', () => {
    expect(formatGrams(999)).toBe('999 g');
    expect(formatGrams(999.4)).toBe('999 g');
    expect(formatGrams(999.6)).toBe('1 kg');
    expect(formatGrams(1000)).toBe('1 kg');
    expect(formatGrams(1250)).toBe('1.25 kg');
    expect(formatGrams(12345)).toBe('12.35 kg');
  });

  it('parses only plain positive numbers or 0', () => {
    expect(parseAmount('250', 'g')).toEqual({ ok: true, grams: 250 });
    expect(parseAmount(' 1.5 ', 'kg')).toEqual({ ok: true, grams: 1500 });
    expect(parseAmount('.5', 'kg')).toEqual({ ok: true, grams: 500 });
    expect(parseAmount('0', 'g')).toEqual({ ok: true, grams: 0 });
    for (const bad of ['', 'abc', '-1', '1e3', '1,5', 'NaN', 'Infinity', '0x10', '2.']) expect(parseAmount(bad, 'g').ok).toBe(false);
    expect(parseAmount('0.01', 'g').ok).toBe(false);
    expect(parseAmount('101', 'kg').ok).toBe(false);
  });
});

describe('budgetLine', () => {
  it('no budget: no line', () => {
    expect(budgetLine(groceryBody(), null)).toBeNull();
    expect(budgetLine(groceryBody(), undefined)).toBeNull();
  });

  it('says "Within" only when every price is real and known', () => {
    expect(budgetLine(groceryBody([dalLine]), 3000)).toEqual({ text: 'Within your Rs 3,000 budget', over: false });
    expect(budgetLine(groceryBody([dalLine]), 100)).toEqual({ text: 'Rs 70 over your Rs 100 budget', over: true });
    expect(budgetLine(groceryBody([riceLine]), 3000)?.text).toBe('About Rs 180 of your Rs 3,000 budget');
    expect(budgetLine(groceryBody([dalLine, saltLine]), 3000)?.text).toBe('About Rs 170 of your Rs 3,000 budget. 1 item has no price yet');
  });
});
