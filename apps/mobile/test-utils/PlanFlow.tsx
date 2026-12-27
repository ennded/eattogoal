import { useState } from 'react';
import PlanScreen from '../app/(app)/(tabs)/plan';
import PlanReviewScreen from '../app/(app)/plan-review';

let setReview: ((open: boolean) => void) | null = null;

/** The router calls that move between the Plan tab and the final list. Give them to the fake `useRouter`. */
export const planFlowRouter = {
  push: (to: unknown) => {
    if (to === '/plan-review') setReview?.(true);
  },
  back: () => setReview?.(false),
};

/** The Plan tab and the final list, one at a time, as the user moves between them. */
export function PlanFlow() {
  const [review, set] = useState(false);
  setReview = set;
  return review ? <PlanReviewScreen /> : <PlanScreen />;
}
