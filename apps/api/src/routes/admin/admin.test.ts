import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { PortionMeasureModel } from '../../models/PortionMeasure.js';
import { RecipeModel } from '../../models/Recipe.js';
import { UserModel } from '../../models/User.js';
import {
  clearMongoCollections,
  startMongoMemory,
  stopMongoMemory,
} from '../../test/mongoMemory.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { signAccessToken } from '../auth/jwtUtils.js';

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';

function buildTestApp() {
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'silent' }),
    isProduction: false,
    jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c',
    smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
  });
}

async function adminToken() {
  const user = await UserModel.create({ phone: `+91660000${Date.now() % 10000}`, role: 'admin', tokenVersion: 0 });
  return signAccessToken(user._id.toString(), 'admin', JWT_SECRET);
}

async function seedOneDraftRecipe() {
  const food = await FoodModel.create({
    name: 'Rice',
    category: 'grain',
    per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: 0.4 },
    dietType: 'vegan',
  });
  const portionMeasure = await PortionMeasureModel.create({
    name: '1 katori',
    grams: 150,
    measured: true,
  });
  const recipe = await RecipeModel.create({
    name: 'Plain Rice',
    ingredients: [{ foodId: food._id, rawGrams: 150 }],
    mealTypes: ['lunch'],
    regions: ['pan_indian'],
    styles: ['home'],
    servingMeasure: { portionMeasureId: portionMeasure._id, quantity: 1 },
    status: 'draft',
    computed: {
      nutrition: { kcal: 195, protein: 4.1, carbs: 42, fat: 0.5, fibre: 0.6 },
      dietType: 'vegan',
      jainSafe: true,
      allergens: [],
      costPerServing: 0,
    },
  });
  return recipe;
}

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

describe('admin routes auth', () => {
  it('returns 401 on /admin/foods without a token', async () => {
    const app = buildTestApp();
    const response = await request(app).get('/api/v1/admin/foods');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 403 on /admin/foods with a user (non-admin) JWT', async () => {
    const app = buildTestApp();
    const user = await UserModel.create({ phone: '+916600000099', role: 'user', tokenVersion: 0 });
    const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);
    const response = await request(app)
      .get('/api/v1/admin/foods')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('returns 200 on /admin/foods with an admin JWT', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const response = await request(app)
      .get('/api/v1/admin/foods')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ items: [], page: 1, pageSize: 20, total: 0 });
  });
});

describe('POST /admin/recipes/:id/approve', () => {
  it('changes a draft recipe to approved', async () => {
    const recipe = await seedOneDraftRecipe();
    const app = buildTestApp();
    const token = await adminToken();

    const response = await request(app)
      .post(`/api/v1/admin/recipes/${recipe._id.toString()}/approve`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('approved');

    const refetched = await RecipeModel.findById(recipe._id);
    expect(refetched?.status).toBe('approved');
  });

  it('returns 404 for an unknown recipe id', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const response = await request(app)
      .post('/api/v1/admin/recipes/64b64b64b64b64b64b64b64b/approve')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(404);
  });
});

describe('POST /admin/recipes/:id/retire', () => {
  it('changes an approved recipe to retired', async () => {
    const recipe = await seedOneDraftRecipe();
    recipe.status = 'approved';
    await recipe.save();
    const app = buildTestApp();
    const token = await adminToken();

    const response = await request(app)
      .post(`/api/v1/admin/recipes/${recipe._id.toString()}/retire`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('retired');
  });
});

describe('POST /admin/foods', () => {
  it('creates a food and returns it', async () => {
    const app = buildTestApp();
    const token = await adminToken();

    const response = await request(app)
      .post('/api/v1/admin/foods')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Toor Dal',
        category: 'pulse',
        per100g: { kcal: 120, protein: 7, carbs: 20, fat: 0.4, fibre: 5 },
        dietType: 'vegan',
      });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ name: 'Toor Dal', dietType: 'vegan' });
    expect(typeof response.body.id).toBe('string');

    const saved = await FoodModel.findOne({ name: 'Toor Dal' });
    expect(saved).not.toBeNull();
  });

  it('returns 400 for an invalid body', async () => {
    const app = buildTestApp();
    const token = await adminToken();

    const response = await request(app)
      .post('/api/v1/admin/foods')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Missing Fields' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_BODY');
  });
});

describe('POST /admin/recipes', () => {
  it('creates a recipe and recalculates its nutrition from raw grams', async () => {
    const food = await FoodModel.create({
      name: 'Paneer',
      category: 'dairy',
      per100g: { kcal: 265, protein: 18, carbs: 1.2, fat: 20.8, fibre: 0 },
      dietType: 'veg',
      jainSafe: true,
      allergens: ['milk'],
    });
    const portionMeasure = await PortionMeasureModel.create({
      name: '1 katori',
      grams: 150,
      measured: true,
    });
    const app = buildTestApp();
    const token = await adminToken();

    const response = await request(app)
      .post('/api/v1/admin/recipes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Paneer Snack',
        seasonings: [{ id: 'hing', sure: false }],
        ingredients: [{ foodId: food._id.toString(), rawGrams: 200 }],
        mealTypes: ['snack'],
        regions: ['pan_indian'],
        styles: ['home'],
        servingMeasure: { portionMeasureId: portionMeasure._id.toString(), quantity: 1 },
      });

    expect(response.status).toBe(201);
    expect(response.body.computed.nutrition.kcal).toBe(530);
    expect(response.body.computed.dietType).toBe('veg');
    expect(response.body.computed.allergens).toEqual(['gluten', 'milk']); // hing may have wheat
    expect(response.body.seasonings).toEqual([{ id: 'hing', sure: false }]);
    expect(response.body.status).toBe('draft');
  });

  it('returns 400 when an ingredient references an unknown foodId', async () => {
    const portionMeasure = await PortionMeasureModel.create({
      name: '1 katori',
      grams: 150,
      measured: true,
    });
    const app = buildTestApp();
    const token = await adminToken();

    const response = await request(app)
      .post('/api/v1/admin/recipes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Ghost Recipe',
        ingredients: [{ foodId: '64b64b64b64b64b64b64b64b', rawGrams: 100 }],
        mealTypes: ['snack'],
        regions: ['pan_indian'],
        styles: ['home'],
        servingMeasure: { portionMeasureId: portionMeasure._id.toString(), quantity: 1 },
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('UNKNOWN_FOOD');
  });

  it('returns 400 for an invalid body (empty ingredients list)', async () => {
    const app = buildTestApp();
    const token = await adminToken();

    const response = await request(app)
      .post('/api/v1/admin/recipes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Empty Recipe',
        ingredients: [],
        mealTypes: ['snack'],
        regions: ['pan_indian'],
        styles: ['home'],
        servingMeasure: { portionMeasureId: '64b64b64b64b64b64b64b64b', quantity: 1 },
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_BODY');
  });
});

describe(':id param validation', () => {
  const INVALID_ID = 'not-an-id';
  const UNKNOWN_ID = '64b64b64b64b64b64b64b64b';

  it('returns 400 for a non-ObjectId :id on foods', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const res = await request(app)
      .get(`/api/v1/admin/foods/${INVALID_ID}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_ID');
  });

  it('returns 400 for a non-ObjectId :id on recipes', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const res = await request(app)
      .get(`/api/v1/admin/recipes/${INVALID_ID}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_ID');
  });

  it('returns 400 for a non-ObjectId :id on portion-measures', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const res = await request(app)
      .get(`/api/v1/admin/portion-measures/${INVALID_ID}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_ID');
  });

  it('returns 400 for a non-ObjectId :id on grocery-items', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const res = await request(app)
      .get(`/api/v1/admin/grocery-items/${INVALID_ID}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_ID');
  });

  it('returns 404 for a valid but unknown food id', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const res = await request(app)
      .get(`/api/v1/admin/foods/${UNKNOWN_ID}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  it('returns 404 for a valid but unknown recipe id', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const res = await request(app)
      .get(`/api/v1/admin/recipes/${UNKNOWN_ID}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  it('returns 404 for a valid but unknown portion-measure id', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const res = await request(app)
      .get(`/api/v1/admin/portion-measures/${UNKNOWN_ID}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  it('returns 404 for a valid but unknown grocery-item id', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const res = await request(app)
      .get(`/api/v1/admin/grocery-items/${UNKNOWN_ID}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });
});

describe('admin CRUD for portion measures and grocery items', () => {
  it('creates and lists a portion measure', async () => {
    const app = buildTestApp();
    const token = await adminToken();

    const createResponse = await request(app)
      .post('/api/v1/admin/portion-measures')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: '1 roti', grams: 40 });
    expect(createResponse.status).toBe(201);

    const listResponse = await request(app)
      .get('/api/v1/admin/portion-measures')
      .set('Authorization', `Bearer ${token}`);
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.total).toBe(1);
  });

  it('creates and lists a grocery item', async () => {
    const food = await FoodModel.create({
      name: 'Rice',
      category: 'grain',
      per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: 0.4 },
      dietType: 'vegan',
    });
    const app = buildTestApp();
    const token = await adminToken();

    const createResponse = await request(app)
      .post('/api/v1/admin/grocery-items')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Rice 5kg Pack',
        foodIds: [food._id.toString()],
        packSizes: [{ label: '5kg', grams: 5000 }],
        shelfLifeDays: 365,
        pricePer100g: 6,
      });
    expect(createResponse.status).toBe(201);

    const listResponse = await request(app)
      .get('/api/v1/admin/grocery-items')
      .set('Authorization', `Bearer ${token}`);
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.total).toBe(1);
  });

  it('saves priceSource: manual by default, and accepts mock', async () => {
    const app = buildTestApp();
    const token = await adminToken();
    const body = { name: 'Atta 5kg Pack', foodIds: [], packSizes: [{ label: '5kg', grams: 5000 }], shelfLifeDays: 180, pricePer100g: 5 };

    const plain = await request(app).post('/api/v1/admin/grocery-items').set('Authorization', `Bearer ${token}`).send(body);
    expect(plain.status).toBe(201);
    expect(plain.body.priceSource).toBe('manual');

    const mock = await request(app).post('/api/v1/admin/grocery-items').set('Authorization', `Bearer ${token}`).send({ ...body, name: 'Atta mock', priceSource: 'mock' });
    expect(mock.status).toBe(201);
    expect(mock.body.priceSource).toBe('mock');

    const bad = await request(app).post('/api/v1/admin/grocery-items').set('Authorization', `Bearer ${token}`).send({ ...body, name: 'Atta bad', priceSource: 'guess' });
    expect(bad.status).toBe(400);
  });
});

describe('PATCH /admin/foods/:id', () => {
  async function patchFood(id: string, body: object) {
    return request(buildTestApp())
      .patch(`/api/v1/admin/foods/${id}`)
      .set('Authorization', `Bearer ${await adminToken()}`)
      .send(body);
  }

  it('saves a density, and an edit without it keeps the saved value', async () => {
    const recipe = await seedOneDraftRecipe();
    const foodId = recipe.ingredients[0]!.foodId.toString();
    expect((await patchFood(foodId, { densityGPerMl: 1.03 })).body.densityGPerMl).toBe(1.03);
    const edited = await patchFood(foodId, { name: 'Renamed food' });
    expect(edited.body).toMatchObject({ name: 'Renamed food', densityGPerMl: 1.03 });
    expect((await patchFood(foodId, { densityGPerMl: 0 })).status).toBe(400);
  });

  it('saves the name users see, and the food name stays', async () => {
    const recipe = await seedOneDraftRecipe();
    const saved = await patchFood(recipe.ingredients[0]!.foodId.toString(), { displayName: 'Chawal (Rice)' });
    expect(saved.body).toMatchObject({ name: 'Rice', displayName: 'Chawal (Rice)' });
  });

  it('saves the estimated piece and bunch weights', async () => {
    const recipe = await seedOneDraftRecipe();
    const foodId = recipe.ingredients[0]!.foodId.toString();
    const saved = await patchFood(foodId, { gramsPerPiece: 110, gramsPerBunch: 240 });
    expect(saved.body).toMatchObject({ gramsPerPiece: 110, gramsPerBunch: 240 });
    expect((await patchFood(foodId, { gramsPerPiece: 0 })).status).toBe(400);
    expect((await patchFood(foodId, { ediblePart: 0.78 })).body).toMatchObject({ ediblePart: 0.78 });
    for (const ediblePart of [0, -1, 1.1]) expect((await patchFood(foodId, { ediblePart })).status).toBe(400);
  });

  it('recalculates the recipes that use the food, and keeps their status and raw grams', async () => {
    const recipe = await seedOneDraftRecipe();
    await RecipeModel.updateOne({ _id: recipe._id }, { status: 'approved' });
    const foodId = recipe.ingredients[0]!.foodId.toString();

    const response = await patchFood(foodId, {
      per100g: { kcal: 365, protein: 7.1, carbs: 80, fat: 0.7, fibre: 1.3 },
      yieldFactor: 2.8,
      allergens: ['gluten'],
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ yieldFactor: 2.8, per100g: { kcal: 365 } });

    const saved = await RecipeModel.findById(recipe._id);
    expect(saved?.computed.nutrition.kcal).toBe(548); // 150 g raw x 3.65
    // Its masala is not recorded, so it also counts as having mustard and sesame
    expect(saved?.computed.allergens).toEqual(['gluten', 'mustard', 'sesame']);
    expect(saved?.status).toBe('approved');
    expect(saved?.ingredients[0]?.rawGrams).toBe(150);
  });

  it('does not touch recipes without the food', async () => {
    const recipe = await seedOneDraftRecipe();
    const other = await FoodModel.create({ name: 'Curd', category: 'dairy', per100g: { kcal: 60, protein: 3.5, carbs: 4.7, fat: 3.3, fibre: 0 }, dietType: 'veg' });
    expect((await patchFood(other.id, { per100g: { kcal: 61, protein: 3.5, carbs: 4.7, fat: 3.3, fibre: 0 } })).status).toBe(200);
    expect((await RecipeModel.findById(recipe._id))?.computed.nutrition.kcal).toBe(195);
  });

  it('keeps the fields that are not sent, such as allergens', async () => {
    const food = await FoodModel.create({ name: 'Milk', localNames: ['Doodh'], category: 'dairy', per100g: { kcal: 61, protein: 3.2, carbs: 4.8, fat: 3.3, fibre: 0 }, dietType: 'veg', jainSafe: true, allergens: ['milk'], verified: true });
    const response = await patchFood(food.id, { name: 'Cow Milk' });
    expect(response.body).toMatchObject({ name: 'Cow Milk', localNames: ['Doodh'], jainSafe: true, allergens: ['milk'], verified: true });
  });

  it('still saves the food when a recipe points to a deleted measure', async () => {
    const recipe = await seedOneDraftRecipe();
    await PortionMeasureModel.deleteMany({});
    const response = await patchFood(recipe.ingredients[0]!.foodId.toString(), { yieldFactor: 3 });
    expect(response.status).toBe(200);
    expect((await RecipeModel.findById(recipe._id))?.computed.nutrition.kcal).toBe(195);
  });

  it('rejects a yield factor of 0', async () => {
    const recipe = await seedOneDraftRecipe();
    expect((await patchFood(recipe.ingredients[0]!.foodId.toString(), { yieldFactor: 0 })).status).toBe(400);
  });
});

describe('PATCH /admin/recipes/:id', () => {
  async function patchRecipe(id: string, body: object) {
    return request(buildTestApp())
      .patch(`/api/v1/admin/recipes/${id}`)
      .set('Authorization', `Bearer ${await adminToken()}`)
      .send(body);
  }

  it('changes only the fields that were sent, and goes back to draft for review', async () => {
    const recipe = await seedOneDraftRecipe();
    await RecipeModel.updateOne({ _id: recipe._id }, { status: 'approved', tags: ['quick', 'sample'] });
    const before = (await RecipeModel.findById(recipe._id))!.toObject();

    const response = await patchRecipe(recipe.id, { name: 'Steamed Rice' });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ name: 'Steamed Rice', tags: ['quick', 'sample'], status: 'draft' });

    const after = (await RecipeModel.findById(recipe._id))!.toObject();
    for (const field of ['tags', 'ingredients', 'mealTypes', 'regions', 'styles', 'servingMeasure'] as const) {
      expect(after[field], field).toEqual(before[field]);
    }
  });

  it('keeps the saved steps and cooking time when an edit does not send them', async () => {
    const recipe = await seedOneDraftRecipe();
    const saved = await patchRecipe(recipe.id, { steps: ['Wash the rice.', 'Boil for 15 minutes.'], cookMinutes: 20 });
    expect(saved.body).toMatchObject({ steps: ['Wash the rice.', 'Boil for 15 minutes.'], cookMinutes: 20 });

    const edited = await patchRecipe(recipe.id, { name: 'Plain Rice' });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ name: 'Plain Rice', steps: ['Wash the rice.', 'Boil for 15 minutes.'], cookMinutes: 20 });
    const stored = (await RecipeModel.findById(recipe._id).lean())!;
    expect([stored.steps, stored.cookMinutes]).toEqual([['Wash the rice.', 'Boil for 15 minutes.'], 20]);

    expect((await patchRecipe(recipe.id, { steps: [], cookMinutes: null })).body).toMatchObject({ steps: [], cookMinutes: null });
  });

  it('rejects more than 20 steps, a step over 500 characters, and a cooking time that is not 1 to 600 whole minutes', async () => {
    const recipe = await seedOneDraftRecipe();
    for (const body of [
      { steps: Array.from({ length: 21 }, () => 'Stir.') },
      { steps: ['x'.repeat(501)] },
      { cookMinutes: 0 },
      { cookMinutes: 601 },
      { cookMinutes: 10.5 },
    ]) {
      expect((await patchRecipe(recipe.id, body)).status, JSON.stringify(body).slice(0, 40)).toBe(400);
    }
  });

  it('still changes or clears the tags when they are sent', async () => {
    const recipe = await seedOneDraftRecipe();
    expect((await patchRecipe(recipe.id, { tags: ['new'] })).body.tags).toEqual(['new']);
    expect((await patchRecipe(recipe.id, { tags: [] })).body.tags).toEqual([]);
  });
});

describe('PATCH /admin/grocery-items/:id', () => {
  async function patchItem(id: string, body: object) {
    return request(buildTestApp())
      .patch(`/api/v1/admin/grocery-items/${id}`)
      .set('Authorization', `Bearer ${await adminToken()}`)
      .send(body);
  }
  const costOf = async (id: unknown) => (await RecipeModel.findById(id))!.computed.costPerServing;

  async function seedPrices() {
    const recipe = await seedOneDraftRecipe(); // 150 g rice
    const rice = recipe.ingredients[0]!.foodId;
    const curd = await FoodModel.create({ name: 'Curd', category: 'dairy', per100g: { kcal: 60, protein: 3.5, carbs: 4.7, fat: 3.3, fibre: 0 }, dietType: 'veg' });
    const pack = { packSizes: [{ label: '1kg', grams: 1000 }], shelfLifeDays: 30, priceSource: 'mock' as const };
    const riceItem = await GroceryItemModel.create({ ...pack, name: 'Rice pack', foodIds: [rice], pricePer100g: 6 });
    await GroceryItemModel.create({ ...pack, name: 'Curd pack', foodIds: [curd._id], pricePer100g: 7 });
    const base = recipe.toObject();
    const make = (name: string, ingredients: object[], cost: number) =>
      RecipeModel.create({ ...base, _id: undefined, name, ingredients, status: 'approved', computed: { ...base.computed, costPerServing: cost } });
    const curdRice = await make('Curd Rice', [{ foodId: rice, rawGrams: 100 }, { foodId: curd._id, rawGrams: 200 }], 20);
    const plainCurd = await make('Plain Curd', [{ foodId: curd._id, rawGrams: 100 }], 7);
    return { recipe, riceItem, rice, curd, curdRice, plainCurd };
  }

  it('a new price recalculates the cost of every recipe that uses the food, and only the cost', async () => {
    const { recipe, riceItem, rice, curdRice, plainCurd } = await seedPrices();
    const response = await patchItem(riceItem.id, { pricePer100g: 10 });
    expect(response.status).toBe(200);
    // Fields that were not sent stay
    expect(response.body).toMatchObject({ pricePer100g: 10, foodIds: [rice.toString()], priceSource: 'mock', name: 'Rice pack' });

    expect(await costOf(recipe._id)).toBe(15); // 150 g x 10
    expect(await costOf(curdRice._id)).toBe(24); // 100 g x 10 + 200 g x 7
    expect(await costOf(plainCurd._id)).toBe(7);

    const after = (await RecipeModel.findById(curdRice._id))!;
    expect(after.status).toBe('approved');
    expect(after.computed.nutrition.kcal).toBe(curdRice.computed.nutrition.kcal);
  });

  it('also recalculates when the item moves to another food', async () => {
    const { recipe, riceItem, curd } = await seedPrices();
    await patchItem(riceItem.id, { pricePer100g: 10 });
    await patchItem(riceItem.id, { foodIds: [curd.id] });
    expect(await costOf(recipe._id)).toBe(0); // no price for rice any more
  });
});
