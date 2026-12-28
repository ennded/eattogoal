import type { PantryEstimateResponse } from '@eat2goal/shared';

/** GET /pantry/estimate when there is nothing to check. */
export const NO_ESTIMATE: PantryEstimateResponse = { asOf: '2026-12-07T06:00:00.000Z', due: false, unchecked: false, items: [], fridge: [], notCounted: [] };
