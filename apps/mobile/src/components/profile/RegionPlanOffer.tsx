import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { fetchCurrentPlan, shouldRetry } from '../../lib/planService';
import { useAuthStore } from '../../stores/authStore';
import { Button } from '../Button';
import { RemakeSheet } from '../plan/RemakeSheet';

/** After a new region: offers a plan with it. Nothing without a plan. */
export function RegionPlanOffer() {
  const router = useRouter();
  const userId = useAuthStore((s) => s.user?.id);
  const plan = useQuery({ queryKey: ['plan', userId], queryFn: fetchCurrentPlan, retry: shouldRetry });
  const [open, setOpen] = useState(false);
  if (!plan.data) return null;
  return (
    <>
      <Button title="Make a new plan now" variant="secondary" onPress={() => setOpen(true)} testID="region-new-plan" />
      {open ? <RemakeSheet current={plan.data} forAnswers onDone={() => router.navigate('/plan')} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
