import { useEffect, useRef, useState } from 'react';
import { Modal, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type { CurrentPlanResponse, PlanResponse } from '@eat2goal/shared';
import { describePlanError, redirectForPlanError, shownPlan, withPlan } from '../../lib/planService';
import { useBuildPlan } from '../../lib/useBuildPlan';
import { useAuthStore } from '../../stores/authStore';
import { text } from '../../theme/tokens';
import { Button } from '../Button';
import { Sheet } from '../grocery/Sheet';
import { FoodAtHome } from './FoodAtHome';
import { MakingWeek } from './MakingWeek';
import { PlanNotice } from './PlanNotice';
import { useHomeEstimate } from './UncheckedHomeCard';

interface RemakeSheetProps {
  current: CurrentPlanResponse;
  /** Ask for low-cost dishes. */
  cheaper?: boolean;
  /** A dish no longer fits the diet. The numbers did not change, so the title does not talk about them. */
  forDiet?: boolean;
  /** The user changed an answer in Profile, and not only the numbers. */
  forAnswers?: boolean;
  /** The user just checked the food at home, so it is not asked again. */
  forHome?: boolean;
  onDone: (plan: PlanResponse) => void;
  onClose: () => void;
}

const ORDER_WARNING = {
  placed: 'You already ordered groceries for this plan. A new plan may need different items.',
  open: 'You may have a grocery order for this plan. A new plan may need different items.',
};

/**
 * Asks before a new plan is made. When meals were eaten since the food at home was checked, it asks for that first: every
 * screen that offers a new plan uses this sheet. An approved plan is never replaced here: the new one waits as a draft. Mounted only while open. */
export function RemakeSheet({ current, cheaper = false, forDiet = false, forAnswers = false, forHome = false, onDone, onClose }: RemakeSheetProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const approved = current.status === 'approved';
  const remake = useBuildPlan(shownPlan(current), { ...(approved ? { replaceApproved: true } : {}), ...(cheaper ? { cheaper: true } : {}) }, (next) => {
    queryClient.setQueryData<CurrentPlanResponse | null>(['plan', userId], (now) => withPlan(now ?? current, next));
    onDone(next);
  });
  const redirect = redirectForPlanError(remake.error, 'build');
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);
  const estimate = useHomeEstimate(!forHome);
  const [home, setHome] = useState<'ask' | 'checked' | 'skipped'>(forHome ? 'checked' : 'ask');
  const [waiting, setWaiting] = useState(false);
  const lock = useRef(false);
  const confirm = async () => {
    if (lock.current) return;
    // A fast tap waits for the estimate. If that does not load, the new plan is not held up.
    if (home === 'ask' && estimate.isPending) {
      lock.current = true;
      setWaiting(true);
      const { data } = await estimate.refetch({ cancelRefetch: false });
      lock.current = false;
      setWaiting(false);
      if (data?.due) return;
    }
    remake.mutate();
  };
  const close = () => {
    if (!remake.isPending) onClose();
  };

  if (home === 'ask' && estimate.data?.due) {
    return (
      <Modal visible animationType="slide" onRequestClose={onClose}>
        <FoodAtHome onDone={() => setHome('checked')} onSkip={(unchecked) => setHome(unchecked ? 'skipped' : 'checked')} onBack={onClose} />
      </Modal>
    );
  }

  if (remake.isPending) {
    return (
      <Sheet title="Your new plan" onClose={close} testID="remake-sheet">
        <MakingWeek />
      </Sheet>
    );
  }

  return (
    <Sheet title={cheaper ? 'Make a cheaper plan?' : forDiet ? 'Make a new plan for your diet?' : forHome ? 'Make a new plan with your food at home?' : forAnswers ? 'Make a new plan with your new answers?' : 'Make a new plan with these numbers?'} onClose={close} testID="remake-sheet">
      <Text style={text.body}>
        {approved
          ? 'Your approved plan and grocery list stay active until you approve the new one.'
          : 'This replaces your draft, with any meals you swapped.'}
        {cheaper ? ' We pick low-cost dishes that still fit your targets, diet and allergies.' : ''}
      </Text>
      {approved ? <Text style={text.body}>{"The new plan starts tomorrow. Today's meals stay the same."}</Text> : null}
      {home === 'skipped' ? (
        <Text style={text.body} testID="remake-skipped">
          Your saved amounts at home are kept. The new grocery list may be wrong.
        </Text>
      ) : null}
      {approved && current.groceryOrder ? (
        <PlanNotice problem={{ title: 'Check your groceries', message: ORDER_WARNING[current.groceryOrder], offline: false }} />
      ) : null}
      {remake.error && !redirect ? <PlanNotice problem={describePlanError(remake.error, 'build')} /> : null}
      <Button title={remake.error ? 'Try again' : 'Make new plan'} onPress={() => void confirm()} loading={waiting} testID="remake-confirm" />
      <Button title="Not now" variant="secondary" onPress={close} testID="remake-cancel" />
    </Sheet>
  );
}
