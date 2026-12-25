// Made-up Instamart answers, shaped like the API's (apps/api/src/services/instamart/service.ts). Mock data only.

export const PREVIEW_ID = '64b7f0c2a1b2c3d4e5f60718';
export const ATTA = '64b7f0c2a1b2c3d4e5f60001';
export const PANEER = '64b7f0c2a1b2c3d4e5f60002';
export const QUINOA = '64b7f0c2a1b2c3d4e5f60003';
export const SPINACH = '64b7f0c2a1b2c3d4e5f60004';
export const LINK_CODE = 'one-time-link-code-0123456789abcdef';

export const HOME = { id: 'addr-home', label: 'Home', addressLine: '12 Test Lane, Pune' };
export const WORK = { id: 'addr-work', label: 'Work', addressLine: '4 Sample Park, Pune' };

const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

export function previewBody(overrides: Record<string, unknown> = {}) {
  return {
    id: PREVIEW_ID,
    planId: '507f191e810c19729de860ea',
    expiresAt: inMinutes(15),
    lines: [
      {
        foodId: ATTA,
        name: 'Whole wheat atta',
        toBuyGrams: 2000,
        status: 'matched',
        choice: { spinId: 's1', skuId: 'k1', productName: 'Test Atta', packLabel: '1 kg', packGrams: 1000, count: 2, unitPriceInr: 60, totalInr: 120 },
        notes: [],
      },
      {
        foodId: PANEER,
        name: 'Paneer',
        toBuyGrams: 400,
        status: 'check',
        choice: { spinId: 's2', skuId: 'k2', productName: 'Test Malai Paneer', packLabel: '200 g', packGrams: 200, count: 2, unitPriceInr: 90.5, totalInr: 181 },
        notes: ['The pack is a different kind of paneer (malai). Check it is right.'],
      },
      { foodId: QUINOA, name: 'Quinoa', toBuyGrams: 300, status: 'not_available', choice: null, notes: ['Not found on Instamart near this address.'] },
      { foodId: SPINACH, name: 'Spinach', toBuyGrams: 500, status: 'could_not_check', choice: null, notes: ['Instamart did not answer for this item. Try again.'] },
    ],
    totalInr: 120,
    belowMinimum: false,
    minimumOrderInr: 99,
    counts: { matched: 1, check: 1, notAvailable: 1, couldNotCheck: 1 },
    ...overrides,
  };
}

export function fillBody(overrides: Record<string, unknown> = {}) {
  return {
    added: [{ name: 'Whole wheat atta', productName: 'Test Atta', count: 2 }],
    removed: [],
    reduced: [],
    notAdded: [
      { name: 'Paneer', status: 'check' },
      { name: 'Quinoa', status: 'not_available' },
      { name: 'Spinach', status: 'could_not_check' },
    ],
    previewTotalInr: 120,
    itemsTotalInr: 120,
    fees: [{ label: 'Delivery fee', amountInr: 25 }, { label: 'Handling fee', amountInr: 5 }],
    otherChargesInr: 30,
    toPayInr: 150,
    priceChanges: [],
    priceChanged: false,
    belowMinimum: false,
    minimumOrderInr: 99,
    warnings: [],
    message: 'Your Instamart cart is ready. Open the Swiggy app to check it and pay. Eat2Goal never places the order.',
    ...overrides,
  };
}

export const ORDER_ID = '64b7f0c2a1b2c3d4e5f60999';
export const BILL_ID = 'a'.repeat(64);

export function billBody(overrides: Record<string, unknown> = {}) {
  return {
    billId: BILL_ID,
    address: { label: 'Home', addressLine: '12 Test Lane, Pune' },
    items: [{ name: 'Test Atta', count: 2, totalInr: 120 }],
    itemsTotalInr: 120,
    fees: [{ label: 'Delivery fee', amountInr: 30 }],
    toPayInr: 150,
    warnings: [],
    payments: [
      { id: 'app:gpay://upi/', label: 'Google Pay', kind: 'upi' },
      { id: 'cash', label: 'Cash on delivery', kind: 'cash' },
    ],
    blockedReason: null,
    cancelHelp: 'To cancel an order, call Swiggy customer care on 080-67466729.',
    ...overrides,
  };
}

export function orderBody(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    status: 'placed',
    payment: 'cash',
    orderNumbers: ['TEST-1'],
    amountInr: 150,
    message: 'Instamart order placed successfully.',
    pollMs: 20,
    cancelHelp: 'To cancel an order, call Swiggy customer care on 080-67466729.',
    ...overrides,
  };
}
