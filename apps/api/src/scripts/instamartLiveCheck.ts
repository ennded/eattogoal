/**
 * Live check with your own Swiggy account. Run on your own computer:
 *   npm run instamart:live-check -w apps/api
 *   npm run instamart:live-check -w apps/api -- --items "paneer:400,curd:800,onion:1000"
 *   npm run instamart:live-check -w apps/api -- --sample --diet jain --allergy milk,peanut --preview-only
 *
 * Options:
 *   --items "name:grams,..."  your own list (raw grams to buy)
 *   --sample                  12 varied items from our grocery data (apps/api/data)
 *   --diet veg|jain|vegan|nonveg
 *   --allergy milk,peanut,... (the app's allergen names)
 *   --preview-only            search and show the preview only; the cart is never read or changed
 *   --debug                   print the raw Swiggy results for Curd and Egg (names, pack sizes, stock)
 *
 * 1. Opens Swiggy's login (you log in with your phone and OTP in the browser).
 * 2. Lists your addresses; you pick one.
 * 3. Searches each item (3 at a time, only the item name is sent) and prints the preview.
 * 4. Unless --preview-only: shows your cart, warns that filling REPLACES it, and fills only if you type yes.
 * It never places an order and never pays. Tokens stay in memory and are never printed or saved.
 */
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  allergenSchema,
  type Allergen,
  type FoodCategory,
  type UserDietType,
} from '@eat2goal/shared';
import type { PreviewLine, PreviewLineStatus } from '../models/Instamart.js';
import { InstamartError } from '../services/instamart/errors.js';
import {
  mapWithLimit,
  searchAndMatch,
  type MatchFood,
  type MatchUser,
} from '../services/instamart/match.js';
import { SwiggyInstamartClient } from '../services/instamart/swiggyClient.js';
import type { InstamartClient, InstamartProduct } from '../services/instamart/types.js';

const BASE_URL = process.env['SWIGGY_BASE_URL'] ?? 'https://mcp.swiggy.com';
const PORT = 8765;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;
const MAX_ITEMS = 30;
const MAX_GRAMS = 50_000;
const DIETS = ['veg', 'jain', 'vegan', 'nonveg'] as const;

export interface FoodRow {
  name: string;
  category: FoodCategory;
  localNames?: string[];
  densityGPerMl?: number;
  gramsPerPiece?: number;
  gramsPerBunch?: number;
}
export interface GroceryRow {
  foodIds: string[];
  packSizes: { label: string; grams: number }[];
}

export interface LiveCheckOptions {
  items: MatchFood[];
  user: MatchUser;
  previewOnly: boolean;
  /** Prints the raw Swiggy results for the debug foods (names, pack sizes, stock). */
  debug: boolean;
  /** Lines to print before the search, for example which sample items were swapped for the closest one. */
  notes: string[];
}

const DEFAULT_ITEMS: MatchFood[] = [
  {
    foodId: 'toor-dal',
    name: 'Toor Dal',
    localNames: ['Arhar Dal'],
    category: 'pulse',
    toBuyGrams: 1000,
  },
  { foodId: 'rice', name: 'Rice', localNames: [], category: 'grain', toBuyGrams: 1000 },
];

/**
 * The --sample list: what was asked for, and the food in our data used for it. When our data has no such food,
 * the closest one is used and the reason is printed.
 */
export const SAMPLE_PLAN: { want: string; food: string; closest?: string }[] = [
  { want: 'vegetable', food: 'Onion' },
  { want: 'fruit', food: 'Banana' },
  { want: 'paneer', food: 'Paneer' },
  { want: 'curd', food: 'Curd' },
  { want: 'milk', food: 'Milk' },
  { want: 'eggs', food: 'Egg' },
  { want: 'chicken', food: 'Chicken Breast' },
  { want: 'atta', food: 'Wheat Flour (Atta)' },
  { want: 'oats', food: 'Rice', closest: 'no oats in our food data; Rice is the closest grain' },
  { want: 'oil', food: 'Mustard Oil' },
  {
    want: 'spice',
    food: 'Sugar',
    closest: 'no spice in our food data; Sugar is the closest pantry item',
  },
  { want: 'dal', food: 'Toor Dal' },
];

const lower = (s: string) => s.trim().toLowerCase();

function toMatchFood(food: FoodRow, grams: number): MatchFood {
  return {
    foodId: lower(food.name).replace(/\W+/g, '-'),
    name: food.name,
    localNames: food.localNames ?? [],
    category: food.category,
    toBuyGrams: grams,
    densityGPerMl: food.densityGPerMl,
    gramsPerPiece: food.gramsPerPiece,
    gramsPerBunch: food.gramsPerBunch,
  };
}

/** The 12 sample items, with real names from foods.json and the smallest real pack size from groceryItems.json. */
export function sampleItems(
  foods: FoodRow[],
  groceries: GroceryRow[],
): { items: MatchFood[]; notes: string[] } {
  const notes: string[] = [];
  const items = SAMPLE_PLAN.map(({ want, food: name, closest }) => {
    const food = foods.find((f) => f.name === name);
    if (!food) throw new Error(`The sample food "${name}" is not in foods.json`);
    const packs = groceries.find((g) => g.foodIds.includes(name))?.packSizes ?? [];
    const grams = packs.length > 0 ? Math.min(...packs.map((p) => p.grams)) : 500;
    if (closest) notes.push(`Sample ${want}: ${closest}.`);
    return toMatchFood(food, grams);
  });
  return { items, notes };
}

/** --items "paneer:400,curd:800". A name in our food data uses that food's real name and category. */
export function parseItems(
  text: string,
  foods: FoodRow[],
): { items: MatchFood[]; notes: string[] } {
  const notes: string[] = [];
  const parts = text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0)
    throw new Error('--items is empty. Example: --items "paneer:400,curd:800"');
  if (parts.length > MAX_ITEMS) throw new Error(`--items takes at most ${MAX_ITEMS} items`);
  const items = parts.map((part) => {
    const match = /^(.+?):\s*(\d+)\s*g?$/i.exec(part);
    if (!match) throw new Error(`"${part}" is not name:grams. Example: paneer:400`);
    const name = match[1]!.trim();
    const grams = Number(match[2]);
    if (!(grams > 0 && grams <= MAX_GRAMS))
      throw new Error(`"${part}": grams must be 1 to ${MAX_GRAMS}`);
    const food = foods.find(
      (f) =>
        lower(f.name) === lower(name) || (f.localNames ?? []).some((l) => lower(l) === lower(name)),
    );
    if (!food)
      notes.push(`"${name}" is not in our food data: searched as typed, no category rules.`);
    return toMatchFood(food ?? { name, category: 'other' }, grams);
  });
  return { items, notes };
}

/** Reads the command line. Throws a plain message for bad input. */
export function parseOptions(
  argv: string[],
  foods: FoodRow[],
  groceries: GroceryRow[],
): LiveCheckOptions {
  const { values } = parseArgs({
    args: argv,
    options: {
      items: { type: 'string' },
      sample: { type: 'boolean', default: false },
      diet: { type: 'string' },
      allergy: { type: 'string' },
      'preview-only': { type: 'boolean', default: false },
      debug: { type: 'boolean', default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  if (values.items !== undefined && values.sample)
    throw new Error('Use --items or --sample, not both');
  const diet = values.diet === undefined ? undefined : lower(values.diet);
  if (diet !== undefined && !(DIETS as readonly string[]).includes(diet)) {
    throw new Error(`--diet must be one of: ${DIETS.join(', ')}`);
  }
  const allergens = (values.allergy ?? '').split(',').map(lower).filter(Boolean);
  const known = allergenSchema.options as readonly string[];
  const unknown = allergens.filter((a) => !known.includes(a));
  if (unknown.length > 0)
    throw new Error(`Unknown allergy: ${unknown.join(', ')}. Use: ${known.join(', ')}`);

  const picked =
    values.items !== undefined
      ? parseItems(values.items, foods)
      : values.sample
        ? sampleItems(foods, groceries)
        : { items: DEFAULT_ITEMS, notes: [] };
  return {
    items: picked.items,
    notes: picked.notes,
    user: {
      dietType: diet as UserDietType | undefined,
      allergens: [...new Set(allergens)] as Allergen[],
    },
    previewOnly: values['preview-only'],
    debug: values.debug,
  };
}

/** Foods whose raw search results --debug prints. */
export const DEBUG_FOODS = ['curd', 'egg'];

/** The raw search results: product names, pack sizes, stock, veg field and price. Never tokens or addresses. */
export function debugLines(food: string, query: string, products: InstamartProduct[]): string[] {
  const lines = [`   [debug] ${food}: search "${query}" returned ${products.length} product(s)`];
  for (const p of products) {
    lines.push(`   [debug]   ${p.displayName} | inStock=${p.inStock} isAvail=${p.isAvail}`);
    for (const v of p.variations) {
      lines.push(
        `   [debug]     - ${v.displayName} | "${v.quantityDescription}" | available=${v.isInStockAndAvailable} | veg=${v.vegClassifier ?? '(none)'} | Rs ${v.offerPrice}${v.maxQuantity ? ` | max ${v.maxQuantity}` : ''}`,
      );
    }
  }
  return lines;
}

const rupees = (n: number | null) => (n === null ? '-' : `Rs ${n.toFixed(2)}`);
const STATUS_TEXT: Record<PreviewLineStatus, string> = {
  matched: 'matched',
  check: 'please check',
  not_available: 'not available',
  could_not_check: 'could not check',
};

/** One preview line: what we need, the product, packs, price and the result with its reason. */
export function formatLine(line: PreviewLine): string[] {
  const c = line.choice;
  const product = c
    ? `${c.count} x ${c.productName}${c.packLabel ? ` (${c.packLabel})` : ''} @ ${rupees(c.unitPriceInr)} = ${rupees(c.totalInr)}`
    : 'no product';
  const why = [...(c?.shortGrams ? [`Short by ${c.shortGrams} g.`] : []), ...line.notes];
  const reasons = why.length > 0 ? `: ${why.join(' ')}` : '';
  return [
    `   ${line.name}, need ${line.toBuyGrams} g`,
    `      ${product}`,
    `      ${STATUS_TEXT[line.status]}${reasons}`,
  ];
}

/** "matched 8, please check 2, not found 1, could not check 1" */
export function formatCounts(lines: PreviewLine[]): string {
  return (Object.keys(STATUS_TEXT) as PreviewLineStatus[])
    .map((status) => `${STATUS_TEXT[status]} ${lines.filter((l) => l.status === status).length}`)
    .join(', ');
}

/** Waits for Swiggy to send the browser back with the code. Checks the state. */
function waitForCode(expectedState: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', REDIRECT_URI);
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }
      const code = url.searchParams.get('code');
      const ok = code && url.searchParams.get('state') === expectedState;
      res
        .writeHead(ok ? 200 : 400, { 'Content-Type': 'text/plain' })
        .end(
          ok
            ? 'Logged in. You can close this tab and go back to the terminal.'
            : 'Login failed. Go back to the terminal.',
        );
      server.close();
      if (ok) resolve(code);
      else
        reject(
          new Error(
            url.searchParams.get('error')
              ? 'Swiggy login was cancelled'
              : 'The login answer did not match (wrong state)',
          ),
        );
    });
    server.on('error', reject);
    server.listen(PORT, 'localhost');
    setTimeout(
      () => {
        server.close();
        reject(new Error('No login within 5 minutes'));
      },
      5 * 60 * 1000,
    ).unref();
  });
}

function readData<T>(name: string): T[] {
  return JSON.parse(
    readFileSync(fileURLToPath(new URL(`../../data/${name}.json`, import.meta.url)), 'utf-8'),
  ) as T[];
}

async function main() {
  const options = parseOptions(
    process.argv.slice(2),
    readData<FoodRow>('foods'),
    readData<GroceryRow>('groceryItems'),
  );
  const rl = createInterface({ input: stdin, output: stdout });
  const client = new SwiggyInstamartClient(BASE_URL);
  console.log(`Swiggy: ${BASE_URL}. This check never orders and never pays.`);
  console.log(
    `Items: ${options.items.length}. Diet: ${options.user.dietType ?? 'not set'}. Allergies: ${options.user.allergens.join(', ') || 'none'}.${options.previewOnly ? ' Preview only: the cart is not touched.' : ''}`,
  );
  options.notes.forEach((n) => console.log(`Note: ${n}`));
  console.log('');

  try {
    const clientId = await client.register(REDIRECT_URI);
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(32).toString('base64url');
    const authorizeUrl = client.authorizeUrl({
      clientId,
      redirectUri: REDIRECT_URI,
      state,
      codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    console.log('1. Open this link in your browser and log in to Swiggy:\n');
    console.log(`   ${authorizeUrl}\n`);
    const code = await waitForCode(state);
    const tokens = await client.exchangeCode({
      clientId,
      redirectUri: REDIRECT_URI,
      code,
      codeVerifier: verifier,
    });
    const token = tokens.accessToken;
    console.log('   Connected.\n');

    try {
      await runLiveCheck(options, client, token, {
        ask: (q) => rl.question(q),
        log: (line) => console.log(line),
      });
    } finally {
      // Ends this check's Swiggy session. Tokens were only in memory.
      await client.logout(token);
    }
  } finally {
    rl.close();
  }
}

export interface LiveCheckIo {
  ask: (question: string) => Promise<string>;
  log: (line: string) => void;
}

/** Everything after login: address, preview and, unless --preview-only, the confirmed cart fill. Never orders. */
export async function runLiveCheck(
  options: LiveCheckOptions,
  client: InstamartClient,
  token: string,
  io: LiveCheckIo,
): Promise<void> {
  const addresses = await client.getAddresses(token);
  if (addresses.length === 0)
    throw new Error('No saved address in your Swiggy account. Add one in the Swiggy app first.');
  io.log('2. Your addresses:');
  addresses.forEach((a, i) =>
    io.log(`   ${i + 1}. ${a.addressTag ?? a.addressCategory ?? 'Address'}: ${a.addressLine}`),
  );
  const address = addresses[Number(await io.ask(`   Pick one (1-${addresses.length}): `)) - 1];
  if (!address) throw new Error('No such address');

  io.log('\n3. Preview (only the item names are sent to Swiggy):');
  const lines = await mapWithLimit(options.items, 3, async (item): Promise<PreviewLine> => {
    try {
      return await searchAndMatch(item, options.user, async (query) => {
        const products = await client.searchProducts(token, { query, addressId: address.id });
        if (options.debug && DEBUG_FOODS.includes(item.name.toLowerCase()))
          debugLines(item.name, query, products).forEach((l) => io.log(l));
        return products;
      });
    } catch (err) {
      if (err instanceof InstamartError && (err.kind === 'auth' || err.kind === 'reconnect'))
        throw err;
      const why = err instanceof Error ? err.message : 'unknown error';
      return {
        foodId: item.foodId,
        name: item.name,
        toBuyGrams: item.toBuyGrams,
        status: 'could_not_check',
        notes: [`Search failed: ${why}`],
      };
    }
  });
  lines.forEach((line) => formatLine(line).forEach((l) => io.log(l)));
  const chosen = lines.filter((l) => l.status === 'matched' && l.choice).map((l) => l.choice!);
  const total = chosen.reduce((sum, c) => sum + c.totalInr, 0);
  io.log(`\n   ${formatCounts(lines)}`);
  io.log(
    `   Total of matched items: ${rupees(total)}${total < 99 ? ' (below the Rs 99 minimum order)' : ''}`,
  );

  if (options.previewOnly) {
    io.log('\nPreview only: your cart was not read or changed. Nothing was ordered.');
    return;
  }
  if (chosen.length === 0) {
    io.log('\nNothing sure to add. Stopping without changing your cart.');
    return;
  }

  const cart = await client.getCart(token);
  io.log(`\n4. Your Swiggy cart now has ${cart.items.length} item(s).`);
  cart.items.forEach((i) => io.log(`   - ${i.quantity} x ${i.itemName}`));
  io.log('   WARNING: filling REPLACES your whole Instamart cart with the matched items above.');
  io.log('   "Please check" items are not added.');
  const answer = lower(await io.ask('   Type yes to fill the cart (anything else stops): '));
  if (answer !== 'yes') {
    io.log('\nStopped. Your cart was not changed.');
    return;
  }

  const updated = await client.updateCart(token, {
    items: chosen.map((c) => ({ spinId: c.spinId, skuId: c.skuId, quantity: c.count })),
    addressId: address.id,
  });
  const after = await client.getCart(token);
  io.log('\n5. Swiggy cart after filling:');
  after.items.forEach((i) =>
    io.log(`   - ${i.quantity} x ${i.itemName} @ ${rupees(i.discountedFinalPrice)}`),
  );
  updated.removedOutOfStockItems.forEach((i) => io.log(`   Removed (out of stock): ${i.itemName}`));
  updated.reducedQuantityItems.forEach((r) =>
    io.log(`   Reduced: ${r.itemName} ${r.requestedQuantity} -> ${r.cappedQuantity}`),
  );
  const itemsTotal = after.items.reduce((sum, i) => sum + i.discountedFinalPrice * i.quantity, 0);
  io.log(`   Items: preview ${rupees(total)}, Swiggy ${rupees(itemsTotal)}`);
  after.fees.forEach((f) => io.log(`   Fee: ${f.label} ${rupees(f.amountInr)}`));
  io.log(`   To pay in the Swiggy app: ${rupees(after.toPayInr)}`);
  for (const w of [after.addressWarning, after.cartWarning]) if (w) io.log(`   Swiggy says: ${w}`);
  io.log('\nDone. Open the Swiggy app to check the cart. Nothing was ordered.');
}

// Runs only when started as a script, not when the tests import it.
const startedAsScript =
  process.argv[1] !== undefined &&
  lower(path.resolve(process.argv[1])) === lower(fileURLToPath(import.meta.url));
if (startedAsScript) {
  main().catch((err: unknown) => {
    // InstamartError messages never hold tokens or response bodies.
    console.error(`\nStopped: ${err instanceof Error ? err.message : 'unknown error'}`);
    process.exitCode = 1;
  });
}
