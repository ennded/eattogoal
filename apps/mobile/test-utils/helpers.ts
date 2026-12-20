import type { User } from '@eat2goal/shared';

export const testUser: User = {
  id: 'u1',
  phone: '+919876543210',
  role: 'user',
  createdAt: '2026-01-01T00:00:00.000Z',
};

export function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

export function authBody(accessToken = 'access-1', refreshToken = 'refresh-1') {
  return { accessToken, refreshToken, user: testUser };
}

export function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** A profile as the API returns it. Pass overrides to remove or change fields. */
export function profileBody(overrides: Record<string, unknown> = {}) {
  return {
    mainGoal: 'lose',
    addOns: [],
    age: 27,
    sex: 'male',
    heightCm: 172,
    weightKg: 70,
    activityLevel: 'active',
    workoutDaysPerWeek: 3,
    dietType: 'veg',
    allergens: [],
    foodStyle: 'home',
    region: 'pan_indian',
    weeklyBudgetInr: 3000,
    householdSize: 2,
    treatMealsPerWeek: 1,
    healthEligible: true,
    dataProcessingConsent: true,
    aboutYouComplete: true,
    ...overrides,
  };
}
