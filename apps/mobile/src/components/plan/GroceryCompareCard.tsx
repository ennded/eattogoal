import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { compareTotals, fetchGroceryList, fetchGroceryPreview } from '../../lib/groceryService';
import { shouldRetry } from '../../lib/planService';
import { useAuthStore } from '../../stores/authStore';
import { Button } from '../Button';
import { InfoCard } from './InfoCard';

interface GroceryCompareCardProps {
  /** The approved plan, still active. */
  planId: string;
  /** The draft that waits to replace it. */
  draftId: string;
  intro: string;
  /** The buttons. */
  children: ReactNode;
}

/** A new draft waits next to the approved plan: the old and the new grocery total, before the user approves. */
export function GroceryCompareCard({ planId, draftId, intro, children }: GroceryCompareCardProps) {
  const userId = useAuthStore((s) => s.user?.id);
  // Both keys start with ['grocery', userId]: a change to the food at home or a swap loads the two totals again.
  const old = useQuery({ queryKey: ['grocery', userId, planId], queryFn: () => fetchGroceryList(planId), retry: shouldRetry });
  const next = useQuery({ queryKey: ['grocery', userId, 'preview', draftId], queryFn: () => fetchGroceryPreview(draftId), retry: shouldRetry });
  // While either one loads no totals are shown, so an old number is never compared to a new one.
  const loading = old.isFetching || next.isFetching;
  const failed = !loading && (old.isError || next.isError);

  let totals: string[] = [];
  if (loading) totals = ['Working out both grocery totals...'];
  else if (failed) totals = ["We couldn't work out the grocery totals right now."];
  else if (old.data && next.data) totals = compareTotals(old.data, next.data);

  return (
    <InfoCard title="Your approved plan is still active" lines={[intro, ...totals]} testID="plan-waiting">
      {failed ? (
        <Button
          title="Try again"
          variant="secondary"
          onPress={() => {
            void old.refetch();
            void next.refetch();
          }}
          testID="compare-retry"
        />
      ) : null}
      {children}
    </InfoCard>
  );
}
