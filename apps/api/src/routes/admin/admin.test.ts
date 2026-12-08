import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { PortionMeasureModel } from '../../models/PortionMeasure.js';
import { RecipeModel } from '../../models/Recipe.js';
import {
  clearMongoCollections,
  startMongoMemory,
  stopMongoMemory,
} from '../../test/mongoMemory.js';

const ADMIN_API_KEY = 'test-admin-key';

function buildTestApp() {
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'silent' }),
    isProduction: false,
    adminApiKey: ADMIN_API_KEY,
  });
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
  it('returns 401 on /admin/foods without an admin key', async () => {
    const app = buildTestApp();
    const response = await request(app).get('/api/v1/admin/foods');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 401 on /admin/recipes with the wrong admin key', async () => {
    const app = buildTestApp();
    const response = await request(app)
      .get('/api/v1/admin/recipes')
      .set('x-admin-api-key', 'wrong-key');
    expect(response.status).toBe(401);
  });

  it('returns 200 on /admin/foods with the correct admin key', async () => {
    const app = buildTestApp();
    const response = await request(app)
      .get('/api/v1/admin/foods')
      .set('x-admin-api-key', ADMIN_API_KEY);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ items: [], page: 1, pageSize: 20, total: 0 });
  });
});

describe('POST /admin/recipes/:id/approve', () => {
  it('changes a draft recipe to approved', async () => {
    const recipe = await seedOneDraftRecipe();
    const app = buildTestApp();

    const response = await request(app)
      .post(`/api/v1/admin/recipes/${recipe._id.toString()}/approve`)
      .set('x-admin-api-key', ADMIN_API_KEY);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('approved');

    const refetched = await RecipeModel.findById(recipe._id);
    expect(refetched?.status).toBe('approved');
  });

  it('returns 404 for an unknown recipe id', async () => {
    const app = buildTestApp();
    const response = await request(app)
      .post('/api/v1/admin/recipes/64b64b64b64b64b64b64b64b/approve')
      .set('x-admin-api-key', ADMIN_API_KEY);
    expect(response.status).toBe(404);
  });
});

describe('POST /admin/recipes/:id/retire', () => {
  it('changes an approved recipe to retired', async () => {
    const recipe = await seedOneDraftRecipe();
    recipe.status = 'approved';
    await recipe.save();
    const app = buildTestApp();

    const response = await request(app)
      .post(`/api/v1/admin/recipes/${recipe._id.toString()}/retire`)
      .set('x-admin-api-key', ADMIN_API_KEY);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('retired');
  });
});

describe('POST /admin/foods', () => {
  it('creates a food and returns it', async () => {
    const app = buildTestApp();

    const response = await request(app)
      .post('/api/v1/admin/foods')
      .set('x-admin-api-key', ADMIN_API_KEY)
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

    const response = await request(app)
      .post('/api/v1/admin/foods')
      .set('x-admin-api-key', ADMIN_API_KEY)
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

    const response = await request(app)
      .post('/api/v1/admin/recipes')
      .set('x-admin-api-key', ADMIN_API_KEY)
      .send({
        name: 'Paneer Snack',
        ingredients: [{ foodId: food._id.toString(), rawGrams: 200 }],
        mealTypes: ['snack'],
        regions: ['pan_indian'],
        styles: ['home'],
        servingMeasure: { portionMeasureId: portionMeasure._id.toString(), quantity: 1 },
      });

    expect(response.status).toBe(201);
    expect(response.body.computed.nutrition.kcal).toBe(530); // 265 * 2
    expect(response.body.computed.dietType).toBe('veg');
    expect(response.body.computed.allergens).toEqual(['milk']);
    expect(response.body.status).toBe('draft');
  });

  it('returns 400 when an ingredient references an unknown foodId', async () => {
    const portionMeasure = await PortionMeasureModel.create({
      name: '1 katori',
      grams: 150,
      measured: true,
    });
    const app = buildTestApp();

    const response = await request(app)
      .post('/api/v1/admin/recipes')
      .set('x-admin-api-key', ADMIN_API_KEY)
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

    const response = await request(app)
      .post('/api/v1/admin/recipes')
      .set('x-admin-api-key', ADMIN_API_KEY)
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

describe('admin CRUD for portion measures and grocery items', () => {
  it('creates and lists a portion measure', async () => {
    const app = buildTestApp();

    const createResponse = await request(app)
      .post('/api/v1/admin/portion-measures')
      .set('x-admin-api-key', ADMIN_API_KEY)
      .send({ name: '1 roti', grams: 40 });
    expect(createResponse.status).toBe(201);

    const listResponse = await request(app)
      .get('/api/v1/admin/portion-measures')
      .set('x-admin-api-key', ADMIN_API_KEY);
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

    const createResponse = await request(app)
      .post('/api/v1/admin/grocery-items')
      .set('x-admin-api-key', ADMIN_API_KEY)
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
      .set('x-admin-api-key', ADMIN_API_KEY);
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.total).toBe(1);
  });
});
