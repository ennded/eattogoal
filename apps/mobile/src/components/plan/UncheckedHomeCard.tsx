import { useQuery } from '@tanstack/react-query';
import { fetchEstimate } from '../../lib/groceryService';
import { shouldRetry } from '../../lib/planService';
import { useAuthStore } from '../../stores/authStore';
import { Button } from '../Button';
import { InfoCard } from './InfoCard';

/** Is there food at home to check? The key starts with ['grocery', userId], so saving food or approving a plan loads it again. */
export function useHomeEstimate(enabled: boolean) {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({ queryKey: ['grocery', userId, 'estimate'], queryFn: fetchEstimate, retry: shouldRetry, enabled });
}

/** A draft was made without checking the food at home, so its grocery list may be wrong. */
export function UncheckedHomeCard({ disabled, onCheck }: { disabled: boolean; onCheck: () => void }) {
  return (
    <InfoCard title="Food at home was not checked" lines={['So this grocery list may be wrong.']} testID="home-unchecked">
      <Button title="Check now" variant="secondary" onPress={onCheck} disabled={disabled} testID="home-check" />
    </InfoCard>
  );
}
