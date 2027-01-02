import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FoodModel } from '../models/Food.js';
import { GroceryItemModel } from '../models/GroceryItem.js';
import { RecipeModel } from '../models/Recipe.js';
import { importSampleData } from '../seed.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../test/mongoMemory.js';
import { approveRecipes, readList } from './approveRecipes.js';
import { readDataFile } from './checkRecipes.js';
import { LEFT_OUT } from './measurePlans.js';
import { restoreBackup } from './restoreBackup.js';
import { safeMessage } from './safeApply.js';
import { previewAndUpdate, type UpdateData } from './updateRecipes.js';

const food = (name: string) => ({ name, category: 'pulse', per100g: { kcal: 340, protein: 20, carbs: 60, fat: 2, fibre: 10 }, dietType: 'vegan', jainSafe: true, allergens: [] });
const source = { name: 'Mock kitchen', url: 'https://example.com/dal' };
const recipe = (name: string, foodName: string, extra: object = {}) => ({
  name, ingredients: [{ foodName, rawGrams: 50 }], mealTypes: ['lunch'], regions: ['pan_indian'], styles: ['home'], servingMeasure: { portionMeasureName: '1 katori', quantity: 1 }, seasonings: [], ...extra,
});
const NEW_DISHES = ['Home Dal (Dal)', 'Home Rajma (Rajma)', 'Home Usal (Usal)'];
const DATA = {
  foods: [food('Toor Dal'), food('Rajma')],
  groceryItems: [{ name: 'Rajma', foodIds: ['Rajma'], packSizes: [{ label: '500 g', grams: 500 }], shelfLifeDays: 180, pricePer100g: 15, priceSource: 'mock' }],
  recipes: [recipe('Our Dal', 'Toor Dal'), ...NEW_DISHES.map((name) => recipe(name, 'Rajma', { source, regions: ['west_indian'] }))],
} as unknown as UpdateData;

let backupRoot: string;
let lines: string[];
let questions: string[];
const log = (line: string) => void lines.push(line);
const answer = (text: string) => async (question: string) => {
  questions.push(question);
  return text;
};
const options = (text: string) => ({ ask: answer(text), log, backupRoot });
const everything = async () => JSON.stringify([await FoodModel.find().sort({ _id: 1 }).lean(), await RecipeModel.find().sort({ _id: 1 }).lean(), await GroceryItemModel.find().sort({ _id: 1 }).lean()]);
const approved = async () => (await RecipeModel.find({ status: 'approved' }).sort({ name: 1 }).lean()).map((r) => r.name);

beforeAll(startMongoMemory, 300_000);
afterAll(stopMongoMemory);
beforeEach(async () => {
  backupRoot = await mkdtemp(path.join(os.tmpdir(), 'eat2goal-backup-'));
  [lines, questions] = [[], []];
  await importSampleData({ foods: [food('Toor Dal')], portionMeasures: [{ name: '1 katori', grams: 150, measured: true }], groceryItems: [], recipes: [recipe('Our Dal', 'Toor Dal')] }, { approveRecipes: true });
});
afterEach(async () => {
  await clearMongoCollections();
  await rm(backupRoot, { recursive: true, force: true });
});

describe('update-recipes', () => {
  it('a preview asks nothing, writes nothing and makes no backup', async () => {
    const before = await everything();
    expect(await previewAndUpdate(DATA, false, options('yes'))).toBe(false);
    expect(await everything()).toBe(before);
    expect(questions).toEqual([]);
    expect(await readdir(backupRoot)).toEqual([]);
    expect(lines.join('\n')).toContain('Recipe Home Dal (Dal): would be added as draft');
  });

  it('shows the database name and the number of changes before it asks', async () => {
    let shown = '';
    await previewAndUpdate(DATA, true, { log, backupRoot, ask: async () => { shown = lines.join('\n'); return 'no'; } });
    expect(shown).toContain('Database: test');
    expect(shown).toContain('Changes: 5'); // 3 dishes, 1 food, 1 grocery item
    expect(shown).not.toMatch(/mongodb|127\.0\.0\.1/);
  });

  it.each(['', 'no', 'y', 'Yes please', 'YES'])('the answer "%s" writes nothing and makes no backup', async (text) => {
    const before = await everything();
    expect(await previewAndUpdate(DATA, true, options(text))).toBe(false);
    expect(await everything()).toBe(before);
    expect(await readdir(backupRoot)).toEqual([]);
    expect(lines.at(-1)).toBe('Nothing was saved.');
  });

  it('after "yes" the backup has the old data, and the new dishes are draft', async () => {
    const old = (await RecipeModel.find().lean()).map((r) => r._id.toString());
    expect(await previewAndUpdate(DATA, true, options('yes'))).toBe(true);
    const [folder] = await readdir(backupRoot);
    expect(folder).toMatch(/^test-.*-before-update-recipes$/);
    const manifest = JSON.parse(await readFile(path.join(backupRoot, folder!, 'manifest.json'), 'utf-8'));
    expect(manifest).toMatchObject({ database: 'test', counts: { foods: 1, recipes: 1, groceryitems: 0 } });
    const saved = JSON.parse(await readFile(path.join(backupRoot, folder!, 'recipes.json'), 'utf-8')) as { _id: { $oid: string } }[];
    expect(saved.map((r) => r._id.$oid)).toEqual(old);
    expect((await RecipeModel.find({ status: 'draft' }).lean()).map((r) => r.name).sort()).toEqual(NEW_DISHES);
    expect(await approved()).toEqual(['Our Dal']);
  });

  it('when the backup fails, nothing is written', async () => {
    const before = await everything();
    const file = path.join(backupRoot, 'a-file');
    await writeFile(file, '');
    await expect(previewAndUpdate(DATA, true, { ...options('yes'), backupRoot: file })).rejects.toThrow();
    expect(await everything()).toBe(before);
  });

  it('with nothing to change it does not ask', async () => {
    await previewAndUpdate(DATA, true, options('yes'));
    questions = [];
    expect(await previewAndUpdate(DATA, true, options('yes'))).toBe(false);
    expect(questions).toEqual([]);
    expect(await readdir(backupRoot)).toHaveLength(1);
  });

  it('corrects the regions of a home recipe only while it is draft', async () => {
    await previewAndUpdate(DATA, true, options('yes'));
    await RecipeModel.updateMany({ source: { $exists: true } }, { regions: ['gujarati'] });
    await RecipeModel.updateOne({ name: NEW_DISHES[0] }, { status: 'approved' });
    await previewAndUpdate(DATA, true, options('yes'));
    const regions = async (name: string) => (await RecipeModel.findOne({ name }).lean())!.regions;
    expect(await regions(NEW_DISHES[0]!)).toEqual(['gujarati']);
    expect(await regions(NEW_DISHES[1]!)).toEqual(['west_indian']);
  });
});

describe('approve-recipes', () => {
  beforeEach(async () => {
    await previewAndUpdate(DATA, true, options('yes'));
    [lines, questions] = [[], []];
    await rm(backupRoot, { recursive: true, force: true });
  });

  it('reads one name per line, without comments, empty lines and doubles', () => {
    expect(readList('\uFEFF# my list\r\nHome Dal (Dal)\r\n\r\n  Home Usal (Usal) \nHome Dal (Dal)\n')).toEqual(['Home Dal (Dal)', 'Home Usal (Usal)']);
  });

  it('the list of the owner has every home dish, and the 16 near-duplicates only as comments', async () => {
    const text = await readFile(new URL('../../data/approve-home-dishes.txt', import.meta.url), 'utf-8');
    const rows = await readDataFile<{ name: string; onlyIfPicked?: string }[]>('realRecipes');
    // The special dishes are new: they stay draft until the owner approves them, so they are comments too.
    const special = rows.filter((r) => r.onlyIfPicked).map((r) => r.name);
    expect(special).toHaveLength(6);
    const dishes = rows.filter((r) => !r.onlyIfPicked).map((r) => r.name);
    const duplicates = dishes.filter((name) => LEFT_OUT.home.includes(name.split(' (')[0]!));
    expect(duplicates).toHaveLength(16);
    expect(readList(text).sort()).toEqual(dishes.filter((name) => !duplicates.includes(name)).sort());
    expect(text.split(/\r?\n/)).toEqual(expect.arrayContaining([...duplicates, ...special].map((name) => `# ${name}`)));
  });

  it('approves only the dishes on the list, after "yes" and a backup', async () => {
    expect(await approveRecipes([NEW_DISHES[0]!, NEW_DISHES[2]!], true, options('yes'))).toBe(true);
    expect(await approved()).toEqual([NEW_DISHES[0], NEW_DISHES[2], 'Our Dal']);
    expect(lines).toEqual(expect.arrayContaining(['\nDatabase: test', 'Changes: 2']));
    expect((await readdir(backupRoot))[0]).toMatch(/before-approve-recipes$/);
  });

  it('a preview, or any answer but yes, approves nothing', async () => {
    const before = await everything();
    expect(await approveRecipes(NEW_DISHES, false, options('yes'))).toBe(false);
    expect(questions).toEqual([]);
    expect(await approveRecipes(NEW_DISHES, true, options('no'))).toBe(false);
    expect(await everything()).toBe(before);
  });

  it.each([
    ['a wrong name', ['Home Dal'], 'Home Dal: not found'], ['one of our dishes', ['Our Dal'], 'Our Dal: not a home recipe'], ['an empty list', [], 'The list is empty'],
  ])('%s: approves none, also not the right ones', async (_, names, problem) => {
    await expect(approveRecipes(names.length > 0 ? [NEW_DISHES[0]!, ...names] : [], true, options('yes'))).rejects.toThrow(problem);
    expect(questions).toEqual([]);
    expect(await approved()).toEqual(['Our Dal']);
  });

  it('refuses hidden and retired dishes, and skips approved ones', async () => {
    await RecipeModel.updateOne({ name: NEW_DISHES[0] }, { hidden: true });
    await RecipeModel.updateOne({ name: NEW_DISHES[1] }, { status: 'retired' });
    await RecipeModel.updateOne({ name: NEW_DISHES[2] }, { status: 'approved' });
    await expect(approveRecipes(NEW_DISHES, true, options('yes'))).rejects.toThrow(/Home Dal \(Dal\): hidden\n {2}Home Rajma \(Rajma\): retired, not draft/);
    expect(await approveRecipes([NEW_DISHES[2]!], true, options('yes'))).toBe(false);
    expect(lines.at(-1)).toBe('There is nothing to save.');
  });
});

describe('restore-backup', () => {
  it('puts everything back, and only on the database it came from', async () => {
    const before = await everything();
    await previewAndUpdate(DATA, true, options('yes'));
    const folder = path.join(backupRoot, (await readdir(backupRoot))[0]!);
    expect(await restoreBackup(folder, false, options('yes'))).toBe(false);
    expect(await RecipeModel.countDocuments()).toBe(4);
    expect(await restoreBackup(folder, true, options('yes'))).toBe(true);
    expect(await everything()).toBe(before);

    const manifest = path.join(folder, 'manifest.json');
    await writeFile(manifest, (await readFile(manifest, 'utf-8')).replace('"test"', '"other"'));
    await expect(restoreBackup(folder, true, options('yes'))).rejects.toThrow('This backup is of "other", not "test"');
  });
});

it('an error never shows the connection string', () => {
  const uri = 'mongodb+srv://mock-user:mock-pass@cluster0.abc12.mongodb.net/dev';
  for (const text of [`Cannot connect to ${uri}`, 'querySrv ENOTFOUND _mongodb._tcp.cluster0.abc12.mongodb.net', `bad ${uri}?retryWrites=true`]) {
    expect(safeMessage(new Error(text), uri)).not.toMatch(/mock-user|mock-pass|cluster0/);
  }
});
