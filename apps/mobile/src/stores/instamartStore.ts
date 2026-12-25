import { create } from 'zustand';
import type { CartPreview, FillResult } from '../lib/instamartService';

/**
 * The cart fill in progress: chosen address, preview, ticked "please check" items, and the result.
 * In memory only, never saved on the phone. lib/queryClient.ts clears it when the session ends or another user signs in.
 */
interface InstamartFlowState {
  addressId: string | null;
  preview: CartPreview | null;
  /** foodIds of the "please check" items the user ticked. They all start unticked. */
  ticked: string[];
  result: FillResult | null;
  /** The user is on the bill ("Review and pay"). */
  reviewing: boolean;
  /** The order just placed, and Swiggy's payment page for it. */
  order: { id: string; payUrl: string | null } | null;
  setAddress: (addressId: string) => void;
  setPreview: (preview: CartPreview) => void;
  toggle: (foodId: string) => void;
  setResult: (result: FillResult) => void;
  setReviewing: (reviewing: boolean) => void;
  setOrder: (order: { id: string; payUrl: string | null } | null) => void;
  /** Back to the address step: a new preview is needed (expired, or a new address). */
  dropPreview: () => void;
  reset: () => void;
}

const empty = { addressId: null, preview: null, ticked: [], result: null, reviewing: false, order: null };

export const useInstamartStore = create<InstamartFlowState>()((set) => ({
  ...empty,
  setAddress: (addressId) => set({ addressId }),
  setPreview: (preview) => set({ preview, ticked: [], result: null }),
  toggle: (foodId) =>
    set((s) => ({ ticked: s.ticked.includes(foodId) ? s.ticked.filter((id) => id !== foodId) : [...s.ticked, foodId] })),
  setResult: (result) => set({ result }),
  setReviewing: (reviewing) => set({ reviewing }),
  setOrder: (order) => set({ order }),
  dropPreview: () => set({ preview: null, ticked: [], result: null, reviewing: false, order: null }),
  reset: () => set(empty),
}));
